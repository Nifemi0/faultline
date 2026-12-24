// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint8, euint64, externalEuint8, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";

/// @title Faultline
/// @notice A supplier-advance pool with one covenant: no single hidden dependency may carry more than
///         `cap` of the pool's money. Suppliers submit their dependencies encrypted. The contract finds
///         shared dependencies on ciphertext, sizes each advance against the covenant, and lets the
///         lender run a limited number of "fail this dependency" drills.
///
/// What is public: member addresses, order, timing, `cap`, that a drill happened.
/// What is never decryptable by anyone but its owner (and the verifier, if the owner opens it):
///         dependency identifiers. Every member submits exactly SLOTS of them, so the count is hidden.
contract Faultline is ZamaBscConfig {
    uint256 public constant SLOTS = 4;
    uint256 public constant MAX_MEMBERS = 8;
    /// Nothing is computed on a pool smaller than this.
    uint256 public constant MIN_COHORT = 5;
    /// Slots checked per `assessNext` call. All four at once passes Zama's 20M HCU limit from the
    /// seventh member on, so the work is split in two.
    uint256 public constant SLOTS_PER_STEP = 2;
    /// Drill and report figures about fewer suppliers than this read as zero.
    uint64 public constant MIN_REVEAL = 3;

    /// Each member's weight packs its advance (low 56 bits) and a 1 (bit 56), so that one encrypted
    /// sum yields both the money and the number of suppliers behind a dependency.
    uint64 private constant ONE = uint64(1) << 56;
    uint64 private constant MONEY = ONE - 1;
    uint64 private constant MAX_CAP = uint64(1) << 52;

    struct Member {
        euint64[4] ids;
        euint64 requested;
        euint64 advance;
        euint64 weight;
        bytes32 consent;
        bytes32 evidence;
        bool submitted;
        bool opened;
        bool paid;
    }

    struct Drill {
        euint64 collapsed;
        euint64 loss;
        uint32 members;
    }

    struct Report {
        euint64 lent;
        euint64 worstLoss;
        euint64 worstCount;
        uint32 members;
    }

    address public immutable lender;
    /// Admits members and checks their evidence. Must be independent of the lender; see README.
    address public immutable verifier;
    IERC7984 public immutable token;
    uint64 public immutable cap;

    /// Lifetime budget, visible to suppliers before they submit anything.
    uint256 public drillsLeft;
    uint256 public assessed;
    bytes32 public rosterHash;
    bytes32 public reportedFor;

    address[] private _roster;
    bytes32[] private _hashes;
    mapping(address => Member) private _m;
    mapping(address => bool) public nominated;
    mapping(address => uint256) private _seat; // index + 1
    mapping(uint256 => mapping(address => ebool)) private _hit;
    Drill[] private _drills;
    Report[] private _reports;
    euint64 private _worstLoss;
    euint64 private _worstOthers;

    // Progress of the member currently being assessed.
    uint256 public nextSlot;
    euint64 private _carried;
    euint64 private _others;

    event Nominated(address indexed supplier);
    event RosterChanged(bytes32 indexed rosterHash, uint256 size, address supplier, bool added);
    event Consented(address indexed supplier, bytes32 indexed rosterHash);
    event Submitted(address indexed supplier);
    event Assessed(address indexed supplier, uint256 index);
    event Opened(address indexed supplier);
    event Attested(address indexed supplier, bytes32 evidence);
    event Drilled(uint256 indexed id, uint256 drillsLeft);
    event Reported(uint256 indexed id);
    event Funded();
    event Withdrawn();
    event Claimed(address indexed supplier);
    event Repaid(address indexed supplier);

    error NotLender();
    error NotVerifier();
    error NotMember();
    error LenderCannotVerify();
    error BadCap();
    error NotNominated();
    error AlreadyMember();
    error RosterFull();
    error StaleRoster();
    error AlreadySubmitted();
    error CohortTooSmall();
    error CohortIncomplete(address waitingFor);
    error NothingToAssess();
    error AssessmentPending();
    error DrillBudgetSpent();
    error AlreadyReported();
    error NotOpened();
    error NotAttested();
    error AlreadyPaid();
    error NotPaid();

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
        lender = msg.sender;
        verifier = verifier_;
        token = token_;
        cap = cap_;
        drillsLeft = drillBudget;
        rosterHash = keccak256(abi.encode(address(this), block.chainid));
    }

    // ------------------------------------------------------------------ roster and consent

    /// The lender proposes, the verifier admits. Neither can add a member alone.
    function nominate(address supplier) external onlyLender {
        if (supplier == lender || supplier == verifier) revert LenderCannotVerify();
        nominated[supplier] = true;
        emit Nominated(supplier);
    }

    function admit(address supplier) external onlyVerifier {
        if (!nominated[supplier]) revert NotNominated();
        if (_seat[supplier] != 0) revert AlreadyMember();
        if (_roster.length == MAX_MEMBERS) revert RosterFull();
        _hashes.push(rosterHash);
        rosterHash = keccak256(abi.encode(rosterHash, supplier));
        _roster.push(supplier);
        _seat[supplier] = _roster.length;
        emit RosterChanged(rosterHash, _roster.length, supplier, true);
    }

    /// Removes the newest member if it has not been assessed. The roster hash returns to its earlier
    /// value, so consents already given to that roster count again and one holdout cannot freeze a pool.
    function removeLast() external {
        if (msg.sender != lender && msg.sender != verifier) revert NotLender();
        if (_roster.length == assessed) revert NothingToAssess();
        address supplier = _roster[_roster.length - 1];
        _roster.pop();
        nextSlot = 0;
        rosterHash = _hashes[_hashes.length - 1];
        _hashes.pop();
        delete _seat[supplier];
        delete _m[supplier];
        delete nominated[supplier];
        emit RosterChanged(rosterHash, _roster.length, supplier, false);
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

    /// @param ids exactly SLOTS encrypted identifiers; unused slots hold random numbers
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
        for (uint256 b; b < SLOTS; ++b) {
            euint64 id = FHE.fromExternal(ids[b], proof);
            FHE.allowThis(id);
            FHE.allow(id, msg.sender);
            m.ids[b] = id;
        }
        m.requested = FHE.fromExternal(requested, proof);
        FHE.allowThis(m.requested);
        emit Submitted(msg.sender);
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
        _requireFullConsent();

        Member storage m = _m[_roster[j]];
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

        // Clamping first also rules out overflow in the sum below.
        euint64 ticket = FHE.select(FHE.le(m.requested, cap / 2), m.requested, FHE.asEuint64(0));
        if (j == 0) {
            m.advance = ticket;
            _worstLoss = ticket;
            _worstOthers = FHE.asEuint64(0);
        } else {
            m.advance = FHE.select(FHE.le(FHE.add(_carried, ticket), cap), ticket, FHE.asEuint64(0));
            _worstLoss = FHE.max(_worstLoss, FHE.add(_carried, m.advance));
            _worstOthers = FHE.max(_worstOthers, _others);
        }
        FHE.allowThis(_worstLoss);
        FHE.allowThis(_worstOthers);
        FHE.allowThis(m.advance);
        FHE.allow(m.advance, _roster[j]);
        _setWeight(m);
        emit Assessed(_roster[j], j);
    }

    /// Over the member's slots so far: the most money, and the most earlier members, behind any one.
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
            _carried = b == 0 ? money : FHE.max(_carried, money);
            _others = b == 0 ? count : FHE.max(_others, count);
        }
        FHE.allowThis(_carried);
        FHE.allowThis(_others);
    }

    function _uses(Member storage p, euint64 id) private returns (ebool hit) {
        hit = FHE.or(
            FHE.or(FHE.eq(p.ids[0], id), FHE.eq(p.ids[1], id)),
            FHE.or(FHE.eq(p.ids[2], id), FHE.eq(p.ids[3], id))
        );
    }

    function _setWeight(Member storage m) private {
        m.weight = FHE.add(m.advance, ONE);
        FHE.allowThis(m.weight);
    }

    function _requireFullConsent() private view {
        for (uint256 i; i < _roster.length; ++i) {
            Member storage m = _m[_roster[i]];
            if (!m.submitted || m.consent != rosterHash) revert CohortIncomplete(_roster[i]);
        }
    }

    // ------------------------------------------------------------------ what the lender may learn

    /// Fails one submitted dependency. `target` is an encrypted slot number (member * SLOTS + slot), so
    /// observers and suppliers do not learn which was picked. There is deliberately no way to pass in
    /// a guessed identifier. The lender gets two figures; each member can read only its own outcome.
    function drill(externalEuint8 target, bytes calldata proof) external onlyLender returns (uint256 id) {
        _requireSettled();
        if (drillsLeft == 0) revert DrillBudgetSpent();
        --drillsLeft;
        id = _drills.length;

        euint64 failed = _pick(FHE.fromExternal(target, proof));
        euint64 zero = FHE.asEuint64(0);
        euint64 sum;
        for (uint256 i; i < _roster.length; ++i) {
            Member storage m = _m[_roster[i]];
            ebool hit = _uses(m, failed);
            FHE.allowThis(hit);
            FHE.allow(hit, _roster[i]);
            _hit[id][_roster[i]] = hit;
            euint64 part = FHE.select(hit, m.weight, zero);
            sum = i == 0 ? part : FHE.add(sum, part);
        }
        euint64 count = FHE.shr(sum, 56);
        ebool enough = FHE.ge(count, MIN_REVEAL);
        Drill memory d = Drill({
            collapsed: FHE.select(enough, count, zero),
            loss: FHE.select(enough, FHE.and(sum, MONEY), zero),
            members: uint32(_roster.length)
        });
        _toLender(d.collapsed);
        _toLender(d.loss);
        _drills.push(d);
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
    function report() external onlyLender returns (uint256 id) {
        _requireSettled();
        if (reportedFor == rosterHash) revert AlreadyReported();
        reportedFor = rosterHash;
        id = _reports.length;
        euint64 zero = FHE.asEuint64(0);
        euint64 sum = _m[_roster[0]].weight;
        for (uint256 i = 1; i < _roster.length; ++i) sum = FHE.add(sum, _m[_roster[i]].weight);
        ebool enough = FHE.ge(_worstOthers, MIN_REVEAL - 1);
        Report memory r = Report({
            lent: FHE.and(sum, MONEY),
            worstLoss: FHE.select(enough, _worstLoss, zero),
            worstCount: FHE.select(enough, FHE.add(_worstOthers, uint64(1)), zero),
            members: uint32(_roster.length)
        });
        _toLender(r.lent);
        _toLender(r.worstLoss);
        _toLender(r.worstCount);
        _reports.push(r);
        emit Reported(id);
    }

    function _requireSettled() private view {
        if (_roster.length < MIN_COHORT) revert CohortTooSmall();
        if (assessed != _roster.length) revert AssessmentPending();
    }

    function _toLender(euint64 v) private {
        FHE.allowThis(v);
        FHE.allow(v, lender);
    }

    // ------------------------------------------------------------------ evidence

    /// A supplier lets the verifier decrypt the identifiers it actually submitted.
    function openToVerifier() external onlyMember {
        Member storage m = _m[msg.sender];
        if (!m.submitted) revert NotOpened();
        m.opened = true;
        for (uint256 b; b < SLOTS; ++b) FHE.allow(m.ids[b], verifier);
        emit Opened(msg.sender);
    }

    /// The verifier has compared the opened identifiers with documents and records their hash.
    function attest(address supplier, bytes32 evidence) external onlyVerifier {
        if (!_m[supplier].opened) revert NotOpened();
        _m[supplier].evidence = evidence;
        emit Attested(supplier, evidence);
    }

    // ------------------------------------------------------------------ money

    /// The caller must first make this contract an operator on the token.
    function fund(externalEuint64 amount, bytes calldata proof) external onlyLender {
        _pull(FHE.fromExternal(amount, proof));
        emit Funded();
    }

    function withdraw(externalEuint64 amount, bytes calldata proof) external onlyLender {
        _push(lender, FHE.fromExternal(amount, proof));
        emit Withdrawn();
    }

    /// Pays the covenant-approved advance. If the pool is short the token moves zero, and zero is
    /// what gets recorded.
    function claim() external onlyMember {
        Member storage m = _m[msg.sender];
        if (_seat[msg.sender] > assessed) revert AssessmentPending();
        if (m.evidence == bytes32(0)) revert NotAttested();
        if (m.paid) revert AlreadyPaid();
        m.paid = true;
        _setAdvance(m, _push(msg.sender, m.advance));
        emit Claimed(msg.sender);
    }

    function repay(externalEuint64 amount, bytes calldata proof) external onlyMember {
        Member storage m = _m[msg.sender];
        if (!m.paid) revert NotPaid();
        euint64 sent = _pull(FHE.min(FHE.fromExternal(amount, proof), m.advance));
        _setAdvance(m, FHE.sub(m.advance, sent));
        emit Repaid(msg.sender);
    }

    function _setAdvance(Member storage m, euint64 v) private {
        m.advance = v;
        FHE.allowThis(v);
        FHE.allow(v, msg.sender);
        _setWeight(m);
    }

    function _pull(euint64 amount) private returns (euint64) {
        FHE.allowTransient(amount, address(token));
        return token.confidentialTransferFrom(msg.sender, address(this), amount);
    }

    function _push(address to, euint64 amount) private returns (euint64) {
        FHE.allowTransient(amount, address(token));
        return token.confidentialTransfer(to, amount);
    }

    // ------------------------------------------------------------------ views (handles, not values)

    function roster() external view returns (address[] memory) {
        return _roster;
    }

    function memberStatus(address a)
        external
        view
        returns (bool submitted, bool consented, bool isAssessed, bool opened, bool attested, bool paid)
    {
        Member storage m = _m[a];
        return (
            m.submitted,
            m.consent == rosterHash,
            _seat[a] != 0 && _seat[a] <= assessed,
            m.opened,
            m.evidence != bytes32(0),
            m.paid
        );
    }

    function idHandles(address a) external view returns (euint64[4] memory) {
        return _m[a].ids;
    }

    function advanceHandle(address a) external view returns (euint64) {
        return _m[a].advance;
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
