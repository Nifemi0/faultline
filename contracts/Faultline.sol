// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint8, euint64, externalEuint8, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";

/// @title Faultline
/// @notice A supplier-advance pool with one covenant: no single hidden dependency may carry more than
///         `cap` of the pool's money. Suppliers submit their dependencies encrypted and show a verifier
///         the documents behind them. The contract finds shared dependencies on ciphertext, sizes each
///         advance against the covenant, and lets the lender run a few "fail this dependency" drills.
///
///         Order: nominate, admit, submit, openToVerifier, attest, assessNext, then drill, report and
///         settle, then claim, repay and releaseRepayments.
///
/// What is public: member addresses, order, timing, `cap`, salted evidence hashes, and that a drill,
///         settlement, collection or repayment happened. Never a name and never an amount.
/// Who can read the identifiers: their owner and the verifier. Every member submits exactly SLOTS of
///         them, so the number of real ones is hidden from everyone but those two.
/// Who can read the amounts: each supplier its own. The lender reads the report and drill figures. By
///         withdrawing and funding it can also measure its own free money, so that balance only ever
///         moves by totals: one settlement, or one batch of repayments.
contract Faultline is ZamaBscConfig, ReentrancyGuardTransient {
    uint256 public constant SLOTS = 4;
    uint256 public constant MAX_MEMBERS = 8;
    /// Nothing is computed on a pool smaller than this.
    uint256 public constant MIN_COHORT = 5;
    /// Slots checked per `assessNext` call. All four at once passes Zama's 20M HCU limit from the
    /// seventh member on, so the work is split in two.
    uint256 public constant SLOTS_PER_STEP = 2;
    /// Drill and report figures about fewer suppliers than this read as zero, for everybody.
    uint64 public constant MIN_REVEAL = 3;
    /// No pool gets more drills than this. Each drill that returns a figure tells the lender that the
    /// owner of the drilled slot is in the group; see README for how far three drills get it.
    uint256 public constant MAX_DRILLS = 3;
    /// Repayments reach the lender together: once this many suppliers have repaid,
    uint256 public constant REPAY_BATCH = 3;
    /// or once nobody new has joined the batch for this long.
    uint256 public constant REPAY_MAX_WAIT = 30 days;
    /// How long money waits for a supplier before the lender may send it back; see `lapse`.
    uint256 public constant COLLECT_WINDOW = 90 days;

    /// Each member's weight packs its advance (low 56 bits) and a 1 (bit 56), so that one encrypted
    /// sum yields both the money and the number of suppliers behind a dependency.
    uint64 private constant ONE = uint64(1) << 56;
    uint64 private constant MONEY = ONE - 1;
    uint64 private constant MAX_CAP = uint64(1) << 52;

    struct Member {
        euint64[4] ids;
        euint64 requested;
        /// What the covenant approved and has not come back: always `due + owed + drawn`.
        euint64 advance;
        euint64 due; // approved, not yet set aside
        euint64 owed; // set aside, waiting to be collected
        euint64 drawn; // collected, not yet repaid
        /// `advance` as the covenant, drills and reports see it. It falls only when a batch of
        /// repayments is released, so none of them can show one repayment on its own.
        euint64 weight;
        bytes32 consent;
        bytes32 evidence;
        uint64 batch; // the last repayment batch it took part in
        bool submitted;
        bool opened;
        bool claimed;
    }

    struct Drill {
        euint64 collapsed;
        euint64 loss;
        uint32 members;
    }

    struct Report {
        euint64 lent;
        euint64 peakLoss;
        euint64 peakCount;
        uint32 members;
    }

    address public immutable lender;
    /// Admits members and checks their evidence. Must be independent of the lender; see README.
    address public immutable verifier;
    IERC7984 public immutable token;
    uint64 public immutable cap;

    /// Lifetime budget, visible to suppliers before they submit anything. The first release of
    /// repayments ends it early; see `releaseRepayments`.
    uint256 public drillsLeft;
    uint256 public assessed;
    bytes32 public rosterHash;
    bytes32 public reportedFor;

    address[] private _roster;
    mapping(address => Member) private _m;
    mapping(address => bool) public nominated;
    mapping(address => uint256) private _seat; // index + 1
    mapping(uint256 => mapping(address => ebool)) private _hit;
    Drill[] private _drills;
    Report[] private _reports;
    euint64 private _peakLoss;
    euint64 private _peakOthers;

    // Progress of the member currently being assessed.
    uint256 public nextSlot;
    euint64 private _carried;
    euint64 private _crowded;
    euint64 private _others;

    // The pool's money: `_free + _incoming +` every member's `owed` is never more than the pool holds.
    euint64 private _free; // the lender may withdraw it, or a settlement may use it
    euint64 private _incoming; // repaid, not yet released

    /// The repayment batch now open, how many suppliers are in it, and when it may be released even if
    /// they stay too few (zero while it is empty).
    uint64 public batch = 1;
    uint256 public repayers;
    uint256 public releaseAfter;
    /// The last settlement that could have set money aside, zero before the first. `COLLECT_WINDOW`
    /// counts from here.
    uint256 public settledAt;
    bool private _funded;
    bool private _unsettled; // money or members have come since then

    event Nominated(address indexed supplier);
    event NominationWithdrawn(address indexed supplier);
    event RosterChanged(bytes32 indexed rosterHash, uint256 size, address supplier, bool added);
    event Consented(address indexed supplier, bytes32 indexed rosterHash);
    event Submitted(address indexed supplier);
    event Opened(address indexed supplier);
    event Attested(address indexed supplier, bytes32 evidence);
    event Assessed(address indexed supplier, uint256 index);
    event Drilled(uint256 indexed id, uint256 drillsLeft);
    event Reported(uint256 indexed id);
    event Funded();
    event Withdrawn();
    event Settled();
    event Claimed(address indexed supplier);
    event Repaid(address indexed supplier);
    event RepaymentsReleased();
    event Lapsed(address indexed supplier);

    error NotLender();
    error NotVerifier();
    error NotMember();
    error LenderCannotVerify();
    error BadCap();
    error BadDrillBudget();
    error NotNominated();
    error AlreadyMember();
    error RosterFull();
    error StaleRoster();
    error AlreadySubmitted();
    error NotSubmitted();
    error NotOpened();
    error EmptyEvidence();
    error AlreadyAssessed();
    error CohortTooSmall();
    error CohortIncomplete(address waitingFor);
    error EvidenceMissing(address waitingFor);
    error NothingToAssess();
    error AssessmentPending();
    error DrillBudgetSpent();
    error AlreadyReported();
    error NotClaimed();
    error BatchTooSmall();
    error TooEarly();

    modifier onlyLender() {
        if (msg.sender != lender) revert NotLender();
        _;
    }

    modifier onlyVerifier() {
        if (msg.sender != verifier) revert NotVerifier();
        _;
    }

    modifier onlyMember() {
        if (_seat[msg.sender] == 0) revert NotMember();
        _;
    }

    constructor(address verifier_, IERC7984 token_, uint64 cap_, uint256 drillBudget) {
        if (verifier_ == msg.sender || verifier_ == address(0)) revert LenderCannotVerify();
        if (cap_ < 2 || cap_ > MAX_CAP) revert BadCap();
        if (drillBudget > MAX_DRILLS) revert BadDrillBudget();
        lender = msg.sender;
        verifier = verifier_;
        token = token_;
        cap = cap_;
        drillsLeft = drillBudget;
        rosterHash = _hashRoster();
        _free = _keep(FHE.asEuint64(0));
        _incoming = _keep(FHE.asEuint64(0));
    }

    // ------------------------------------------------------------------ roster and consent

    /// The lender proposes, the verifier admits. Neither can add a member alone.
    function nominate(address supplier) external onlyLender {
        if (supplier == lender || supplier == verifier) revert LenderCannotVerify();
        nominated[supplier] = true;
        emit Nominated(supplier);
    }

    /// The lender changes its mind before the verifier has admitted the supplier.
    function withdrawNomination(address supplier) external onlyLender {
        if (_seat[supplier] != 0) revert AlreadyMember();
        if (!nominated[supplier]) revert NotNominated();
        delete nominated[supplier];
        emit NominationWithdrawn(supplier);
    }

    function admit(address supplier) external onlyVerifier {
        if (!nominated[supplier]) revert NotNominated();
        if (_seat[supplier] != 0) revert AlreadyMember();
        if (_roster.length == MAX_MEMBERS) revert RosterFull();
        _roster.push(supplier);
        _seat[supplier] = _roster.length;
        rosterHash = _hashRoster();
        emit RosterChanged(rosterHash, _roster.length, supplier, true);
    }

    /// Removes a member that has not been assessed, for example because its documents did not check out.
    /// Those who stay must agree to the shorter list, but do not have to submit again. The verifier keeps
    /// read access to anything the member had already opened to it.
    function remove(address supplier) public {
        if (msg.sender != lender && msg.sender != verifier) revert NotLender();
        uint256 seat = _seat[supplier];
        if (seat == 0) revert NotMember();
        if (seat <= assessed) revert AlreadyAssessed();
        for (uint256 i = seat; i < _roster.length; ++i) {
            _roster[i - 1] = _roster[i];
            _seat[_roster[i]] = i;
        }
        _roster.pop();
        delete _seat[supplier];
        delete _m[supplier];
        delete nominated[supplier];
        nextSlot = 0;
        rosterHash = _hashRoster();
        emit RosterChanged(rosterHash, _roster.length, supplier, false);
    }

    /// Removes the newest member. The roster hash is back at its earlier value, so an agreement to that
    /// list which nobody has replaced counts again, and one holdout cannot freeze a pool.
    function removeLast() external {
        if (_roster.length == 0) revert NotMember();
        remove(_roster[_roster.length - 1]);
    }

    /// Depends on nothing but this pool and the members in their order.
    function _hashRoster() private view returns (bytes32 h) {
        h = keccak256(abi.encode(address(this), block.chainid));
        for (uint256 i; i < _roster.length; ++i) h = keccak256(abi.encode(h, _roster[i]));
    }

    /// A member agrees to be analysed together with exactly this roster.
    function consent(bytes32 seenRoster) external onlyMember {
        _consent(seenRoster);
    }

    function _consent(bytes32 seenRoster) private {
        if (seenRoster != rosterHash) revert StaleRoster();
        _m[msg.sender].consent = seenRoster;
        emit Consented(msg.sender, seenRoster);
    }

    // ------------------------------------------------------------------ encrypted submission

    /// @param ids exactly SLOTS encrypted identifiers in random order; unused slots hold random numbers
    /// @param requested encrypted advance. Above `cap / 2` it is treated as zero.
    function submit(
        externalEuint64[4] calldata ids,
        externalEuint64 requested,
        bytes calldata proof,
        bytes32 seenRoster
    ) external onlyMember {
        Member storage m = _m[msg.sender];
        if (m.submitted) revert AlreadySubmitted();
        _consent(seenRoster);
        m.submitted = true;
        for (uint256 b; b < SLOTS; ++b) m.ids[b] = _give(FHE.fromExternal(ids[b], proof), msg.sender);
        m.requested = _keep(FHE.fromExternal(requested, proof));
        emit Submitted(msg.sender);
    }

    // ------------------------------------------------------------------ evidence

    /// A supplier lets the verifier decrypt the identifiers it actually submitted. This is for good.
    function openToVerifier() external onlyMember {
        Member storage m = _m[msg.sender];
        if (!m.submitted) revert NotSubmitted();
        m.opened = true;
        for (uint256 b; b < SLOTS; ++b) FHE.allow(m.ids[b], verifier);
        emit Opened(msg.sender);
    }

    /// The verifier has compared the opened identifiers with documents and records a hash of what it
    /// saw. Nobody is assessed before this, so testing a guess about others takes false documents.
    /// @param evidence MUST be salted, because it is public and names are easy to guess: hash a random
    ///        32-byte salt together with the chain, this pool, the supplier and the names. The salt goes
    ///        to that supplier and nowhere else. `evidenceHash` in lib/ids.js does it.
    function attest(address supplier, bytes32 evidence) external onlyVerifier {
        if (evidence == bytes32(0)) revert EmptyEvidence();
        if (!_m[supplier].opened) revert NotOpened();
        if (_seat[supplier] <= assessed) revert AlreadyAssessed();
        _m[supplier].evidence = evidence;
        emit Attested(supplier, evidence);
    }

    // ------------------------------------------------------------------ the covenant

    /// Moves the assessment on by one step: the first member takes one call, every other member two.
    /// Anyone may call; the order is the roster order. By induction the covenant holds for every
    /// dependency after every member: only totals of the new member's own dependencies change, and
    /// each of those is checked.
    function assessNext() external {
        uint256 n = _roster.length;
        uint256 j = assessed;
        if (n < MIN_COHORT) revert CohortTooSmall();
        if (j == n) revert NothingToAssess();
        _requireReady();

        address supplier = _roster[j];
        Member storage m = _m[supplier];
        if (j != 0) {
            uint256 from = nextSlot;
            _scanSlots(m, j, from);
            if (from + SLOTS_PER_STEP < SLOTS) {
                nextSlot = from + SLOTS_PER_STEP;
                return;
            }
            nextSlot = 0;
        }
        assessed = j + 1;

        euint64 zero = FHE.asEuint64(0);
        // Clamping first also rules out overflow in the sum below.
        euint64 advance = FHE.select(FHE.le(m.requested, cap / 2), m.requested, zero);
        if (j == 0) {
            _peakLoss = zero;
            _peakOthers = zero;
        } else {
            advance = FHE.select(FHE.le(FHE.add(_carried, advance), cap), advance, zero);
            if (batch == 1) {
                euint64 loss = FHE.select(FHE.ge(_others, MIN_REVEAL - 1), FHE.add(_crowded, advance), zero);
                _peakLoss = FHE.max(_peakLoss, loss);
            }
            _peakOthers = FHE.max(_peakOthers, _others);
        }
        _keep(_peakLoss);
        _keep(_peakOthers);
        m.advance = _give(advance, supplier);
        m.due = advance;
        m.owed = _give(zero, supplier);
        m.drawn = zero;
        _setWeight(m);
        _unsettled = true;
        emit Assessed(supplier, j);
    }

    /// Over the member's slots so far: the most money behind any one, the most money behind any one
    /// that will have MIN_REVEAL users, and the most earlier members behind any one.
    function _scanSlots(Member storage m, uint256 j, uint256 from) private {
        euint64 zero = FHE.asEuint64(0);
        for (uint256 b = from; b < from + SLOTS_PER_STEP; ++b) {
            euint64 sum;
            for (uint256 i; i < j; ++i) {
                Member storage p = _m[_roster[i]];
                euint64 part = FHE.select(_uses(p, m.ids[b]), p.weight, zero);
                sum = i == 0 ? part : FHE.add(sum, part);
            }
            euint64 money = FHE.and(sum, MONEY);
            euint64 count = FHE.shr(sum, 56);
            euint64 crowded = FHE.select(FHE.ge(count, MIN_REVEAL - 1), money, zero);
            _carried = b == 0 ? money : FHE.max(_carried, money);
            _crowded = b == 0 ? crowded : FHE.max(_crowded, crowded);
            _others = b == 0 ? count : FHE.max(_others, count);
        }
        _keep(_carried);
        _keep(_crowded);
        _keep(_others);
    }

    function _uses(Member storage p, euint64 id) private returns (ebool hit) {
        hit = FHE.or(
            FHE.or(FHE.eq(p.ids[0], id), FHE.eq(p.ids[1], id)),
            FHE.or(FHE.eq(p.ids[2], id), FHE.eq(p.ids[3], id))
        );
    }

    function _setWeight(Member storage m) private {
        m.weight = _keep(FHE.add(m.advance, ONE));
    }

    function _requireReady() private view {
        for (uint256 i; i < _roster.length; ++i) {
            Member storage m = _m[_roster[i]];
            if (!m.submitted || m.consent != rosterHash) revert CohortIncomplete(_roster[i]);
            if (m.evidence == bytes32(0)) revert EvidenceMissing(_roster[i]);
        }
    }

    // ------------------------------------------------------------------ what the lender may learn

    /// Fails one submitted dependency. `target` is an encrypted slot number (member * SLOTS + slot), so
    /// observers and suppliers do not learn which was picked. There is deliberately no way to pass in
    /// a guessed identifier. The lender gets two figures, and each member can read whether it falls
    /// itself. All of it stays zero below MIN_REVEAL: otherwise one supplier that works with the lender
    /// could tell it from its own outcome that the two of them share the dependency in that slot.
    function drill(externalEuint8 target, bytes calldata proof) external onlyLender returns (uint256 id) {
        _requireAssessed();
        if (drillsLeft == 0) revert DrillBudgetSpent();
        --drillsLeft;
        id = _drills.length;

        uint256 n = _roster.length;
        euint64 failed = _pick(FHE.fromExternal(target, proof));
        euint64 zero = FHE.asEuint64(0);
        euint64 sum;
        ebool[] memory uses = new ebool[](n);
        for (uint256 i; i < n; ++i) {
            Member storage m = _m[_roster[i]];
            uses[i] = _uses(m, failed);
            euint64 part = FHE.select(uses[i], m.weight, zero);
            sum = i == 0 ? part : FHE.add(sum, part);
        }
        euint64 count = FHE.shr(sum, 56);
        ebool enough = FHE.ge(count, MIN_REVEAL);
        for (uint256 i; i < n; ++i) {
            ebool hit = FHE.and(uses[i], enough);
            FHE.allowThis(hit);
            FHE.allow(hit, _roster[i]);
            _hit[id][_roster[i]] = hit;
        }
        _drills.push(
            Drill({
                collapsed: _give(FHE.select(enough, count, zero), lender),
                loss: _give(FHE.select(enough, FHE.and(sum, MONEY), zero), lender),
                members: uint32(n)
            })
        );
        emit Drilled(id, drillsLeft);
    }

    function _pick(euint8 target) private returns (euint64 failed) {
        failed = FHE.asEuint64(0);
        for (uint256 i; i < _roster.length; ++i) {
            for (uint256 b; b < SLOTS; ++b) {
                failed = FHE.select(FHE.eq(target, uint8(i * SLOTS + b)), _m[_roster[i]].ids[b], failed);
            }
        }
    }

    /// Pool-level figures, at most once per roster. Taking two reports around one admission still
    /// reveals the new member's advance by subtraction; see README.
    ///  - lent: approved and not come back. A repayment counts as lent until its batch is released.
    ///  - peakLoss, peakCount: the most money, and the most suppliers, ever found behind one dependency
    ///    at an assessment. Only dependencies with MIN_REVEAL users count, and the two figures may come
    ///    from different ones. They are historical peaks: repayments do not lower them, and after the
    ///    first release of repayments peakLoss stands still.
    function report() external onlyLender returns (uint256 id) {
        _requireAssessed();
        if (reportedFor == rosterHash) revert AlreadyReported();
        reportedFor = rosterHash;
        id = _reports.length;
        euint64 sum = _m[_roster[0]].weight;
        for (uint256 i = 1; i < _roster.length; ++i) sum = FHE.add(sum, _m[_roster[i]].weight);
        euint64 count = FHE.add(_peakOthers, uint64(1));
        _reports.push(
            Report({
                lent: _give(FHE.and(sum, MONEY), lender),
                peakLoss: _give(_peakLoss, lender),
                peakCount: _give(FHE.select(FHE.ge(count, MIN_REVEAL), count, FHE.asEuint64(0)), lender),
                members: uint32(_roster.length)
            })
        );
        emit Reported(id);
    }

    function _requireAssessed() private view {
        if (_roster.length < MIN_COHORT) revert CohortTooSmall();
        if (assessed != _roster.length) revert AssessmentPending();
    }

    // ------------------------------------------------------------------ money

    /// The caller must first make this contract an operator on the token. Money sent to the contract in
    /// any other way is not counted and cannot be taken out again.
    function fund(externalEuint64 amount, bytes calldata proof) external onlyLender nonReentrant {
        _free = _keep(FHE.add(_free, _pull(FHE.fromExternal(amount, proof))));
        _funded = true;
        _unsettled = true;
        emit Funded();
    }

    /// Sends the amount if that much is free, otherwise zero. Money set aside for suppliers and
    /// repayments that are not released yet are out of reach.
    function withdraw(externalEuint64 amount, bytes calldata proof) external onlyLender nonReentrant {
        euint64 asked = FHE.fromExternal(amount, proof);
        euint64 sent = _push(lender, FHE.select(FHE.le(asked, _free), asked, FHE.asEuint64(0)));
        _free = _keep(FHE.sub(_free, sent));
        emit Withdrawn();
    }

    /// Sets aside every approved advance that still waits for it, all or nothing. Anyone may call, and
    /// call again if the pool was short: nobody is told which it was, but each supplier can read what
    /// it is `owed`. This is the only step where advances change what the lender can withdraw, so the
    /// lender learns their total. The first settlement covers at least MIN_COHORT suppliers. A later one
    /// covers only those who joined since; see README.
    function settle() external nonReentrant {
        _requireAssessed();
        uint256 n = _roster.length;
        euint64 zero = FHE.asEuint64(0);
        euint64 total = _m[_roster[0]].due;
        for (uint256 i = 1; i < n; ++i) total = FHE.add(total, _m[_roster[i]].due);
        ebool enough = FHE.le(total, _free);
        _free = _keep(FHE.sub(_free, FHE.select(enough, total, zero)));
        for (uint256 i; i < n; ++i) {
            address supplier = _roster[i];
            Member storage m = _m[supplier];
            m.owed = _give(FHE.add(m.owed, FHE.select(enough, m.due, zero)), supplier);
            m.due = _give(FHE.select(enough, zero, m.due), supplier);
        }
        if (_funded && _unsettled) {
            _unsettled = false;
            settledAt = block.timestamp;
        }
        emit Settled();
    }

    /// Collects whatever is set aside for the caller, which may be nothing: a refused supplier, or one
    /// that comes before the money, looks the same from outside. It can be called again.
    function claim() external onlyMember nonReentrant {
        if (_seat[msg.sender] > assessed) revert AssessmentPending();
        Member storage m = _m[msg.sender];
        m.claimed = true;
        euint64 sent = _push(msg.sender, m.owed);
        m.owed = _give(FHE.sub(m.owed, sent), msg.sender);
        m.drawn = _give(FHE.add(m.drawn, sent), msg.sender);
        emit Claimed(msg.sender);
    }

    /// Takes at most what the caller has drawn. The money joins a batch and reaches the lender with it.
    /// Nobody can have collected anything before the first settlement of a funded pool. Without that
    /// check three suppliers could end the drills with empty repayments before the lender pays in.
    function repay(externalEuint64 amount, bytes calldata proof) external onlyMember nonReentrant {
        Member storage m = _m[msg.sender];
        if (!m.claimed || settledAt == 0) revert NotClaimed();
        euint64 sent = _pull(FHE.min(FHE.fromExternal(amount, proof), m.drawn));
        m.drawn = _give(FHE.sub(m.drawn, sent), msg.sender);
        m.advance = _give(FHE.sub(m.advance, sent), msg.sender);
        _incoming = _keep(FHE.add(_incoming, sent));
        if (m.batch != batch) {
            m.batch = batch;
            ++repayers;
            releaseAfter = block.timestamp + REPAY_MAX_WAIT;
        }
        emit Repaid(msg.sender);
    }

    /// Hands a batch of repayments to the lender and lowers the weights, which makes room under the
    /// covenant. Anyone may call, once REPAY_BATCH suppliers are in the batch or nobody new has joined it
    /// for REPAY_MAX_WAIT. Each newcomer restarts the wait: otherwise one early token repayment by a
    /// friend of the lender would leave the next supplier's amount bare at once.
    ///
    /// The first release ends the drills and freezes `peakLoss`. Two figures about one dependency, one
    /// from before and one from after, would show how much of the batch came from the suppliers behind
    /// it, and that can be a single one. A lender should drill before it funds the pool.
    function releaseRepayments() external nonReentrant {
        if (repayers < REPAY_BATCH && (releaseAfter == 0 || block.timestamp < releaseAfter)) revert BatchTooSmall();
        _free = _keep(FHE.add(_free, _incoming));
        _incoming = _keep(FHE.asEuint64(0));
        for (uint256 i; i < assessed; ++i) _setWeight(_m[_roster[i]]);
        ++batch;
        repayers = 0;
        releaseAfter = 0;
        drillsLeft = 0;
        _unsettled = true;
        emit RepaymentsReleased();
    }

    /// Money a supplier has not collected within COLLECT_WINDOW of the last settlement goes back, so it
    /// is not locked here for good. It takes the road of a repayment but does not count as a repayer.
    function lapse(address supplier) external onlyLender nonReentrant {
        if (_seat[supplier] == 0) revert NotMember();
        if (_seat[supplier] > assessed) revert AssessmentPending();
        if (settledAt == 0 || block.timestamp < settledAt + COLLECT_WINDOW) revert TooEarly();
        Member storage m = _m[supplier];
        _incoming = _keep(FHE.add(_incoming, m.owed));
        m.advance = _give(FHE.sub(m.advance, m.owed), supplier);
        m.owed = _give(FHE.asEuint64(0), supplier);
        releaseAfter = block.timestamp + REPAY_MAX_WAIT;
        emit Lapsed(supplier);
    }

    function _pull(euint64 amount) private returns (euint64) {
        FHE.allowTransient(amount, address(token));
        return token.confidentialTransferFrom(msg.sender, address(this), amount);
    }

    function _push(address to, euint64 amount) private returns (euint64) {
        FHE.allowTransient(amount, address(token));
        return token.confidentialTransfer(to, amount);
    }

    // ------------------------------------------------------------------ access to stored values

    /// Readable by nobody. The contract can go on computing with it.
    function _keep(euint64 v) private returns (euint64) {
        return FHE.allowThis(v);
    }

    /// Readable by one account.
    function _give(euint64 v, address to) private returns (euint64) {
        FHE.allow(v, to);
        return FHE.allowThis(v);
    }

    // ------------------------------------------------------------------ views (handles, not values)

    function roster() external view returns (address[] memory) {
        return _roster;
    }

    function memberStatus(address a)
        external
        view
        returns (bool submitted, bool consented, bool isAssessed, bool opened, bool attested, bool claimed)
    {
        Member storage m = _m[a];
        return (
            m.submitted,
            m.consent == rosterHash,
            _seat[a] != 0 && _seat[a] <= assessed,
            m.opened,
            m.evidence != bytes32(0),
            m.claimed
        );
    }

    function idHandles(address a) external view returns (euint64[4] memory) {
        return _m[a].ids;
    }

    function advanceHandle(address a) external view returns (euint64) {
        return _m[a].advance;
    }

    function dueHandle(address a) external view returns (euint64) {
        return _m[a].due;
    }

    function owedHandle(address a) external view returns (euint64) {
        return _m[a].owed;
    }

    function drawnHandle(address a) external view returns (euint64) {
        return _m[a].drawn;
    }

    function hitHandle(uint256 drillId, address a) external view returns (ebool) {
        return _hit[drillId][a];
    }

    function drillCount() external view returns (uint256) {
        return _drills.length;
    }

    function drillAt(uint256 id) external view returns (Drill memory) {
        return _drills[id];
    }

    function reportCount() external view returns (uint256) {
        return _reports.length;
    }

    function reportAt(uint256 id) external view returns (Report memory) {
        return _reports[id];
    }
}
