// Plaintext model of Faultline.sol, written from the specification and not from the contract's
// arithmetic. The tests make the same moves on both and compare every value.
const DAY = 86_400;
const sum = (xs) => xs.reduce((a, b) => a + b, 0n);
const min = (a, b) => (a < b ? a : b);
const max = (a, b) => (a > b ? a : b);

export function reference(cap) {
  const members = [];
  let free = 0n, incoming = 0n, peakLoss = 0n, peakCount = 0n, released = false;
  let batch = new Set(), due = Infinity; // when a batch that stays too small may be released
  const users = (id) => members.filter((m) => m.ids.includes(id));
  // `seen` is an advance as the covenant, drills and reports see it: a repayment counts once it is released.
  const behind = (id) => sum(users(id).map((m) => m.seen));

  return {
    members,
    books: () => ({ rows: members.map(({ advance, due, owed, drawn, seen }) => ({ advance, due, owed, drawn, seen })), free, incoming }),
    /** Every dependency anyone named, with the money behind it. */
    exposures: () => [...new Set(members.flatMap((m) => m.ids))].map(behind),

    join({ ids, requested }) {
      const wanted = requested <= cap / 2n ? requested : 0n;
      const advance = ids.every((id) => behind(id) + wanted <= cap) ? wanted : 0n;
      members.push({ ids, advance, due: advance, owed: 0n, drawn: 0n, seen: advance });
      for (const id of ids) if (users(id).length >= 3) {
        if (!released) peakLoss = max(peakLoss, behind(id)); // stands still once repayments come back
        peakCount = max(peakCount, BigInt(users(id).length));
      }
    },
    report: () => ({ lent: sum(members.map((m) => m.seen)), peakLoss, peakCount }),
    /** A slot number past the last member means the identifier 0. */
    drill(target) {
      const id = members[Math.floor(target / 4)]?.ids[target % 4] ?? 0n;
      const shown = users(id).length >= 3;
      return { hit: members.map((m) => shown && m.ids.includes(id)), collapsed: shown ? BigInt(users(id).length) : 0n, loss: shown ? behind(id) : 0n };
    },

    fund(amount) { free += amount; },
    /** Money moves in full or not at all. */
    withdraw(amount) {
      const sent = amount <= free ? amount : 0n;
      free -= sent;
      return sent;
    },
    settle() {
      const total = sum(members.map((m) => m.due));
      if (total > free) return;
      free -= total;
      for (const m of members) { m.owed += m.due; m.due = 0n; }
    },
    claim(i) {
      const m = members[i], sent = m.owed;
      m.owed = 0n;
      m.drawn += sent;
      return sent;
    },
    repay(i, amount, wallet, now) {
      const m = members[i], asked = min(amount, m.drawn), sent = asked <= wallet ? asked : 0n;
      m.drawn -= sent;
      m.advance -= sent;
      incoming += sent;
      if (!batch.has(i)) { batch.add(i); due = now + 30 * DAY; }
      return sent;
    },
    mayRelease: (now) => batch.size >= 3 || now >= due,
    release() {
      released = true;
      free += incoming;
      incoming = 0n;
      for (const m of members) m.seen = m.advance;
      batch = new Set();
      due = Infinity;
    },
    lapse(i, now) {
      const m = members[i];
      incoming += m.owed;
      m.advance -= m.owed;
      m.owed = 0n;
      due = now + 30 * DAY;
    },
  };
}
