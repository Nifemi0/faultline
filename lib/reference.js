// Plaintext model of Faultline.sol, written from the specification and not from the contract's
// arithmetic. The tests compare every decrypted contract output with it.
export function reference({ members, cap, minReveal = 3 }) {
  // Exposure per dependency, recomputed from scratch.
  const usersOf = (id, upTo) => members.slice(0, upTo).map((m, i) => (m.ids.includes(id) ? i : -1)).filter((i) => i >= 0);
  const advance = [];
  members.forEach((m, j) => {
    const wanted = m.requested <= cap / 2n ? m.requested : 0n;
    const fits = m.ids.every((id) => usersOf(id, j).reduce((s, i) => s + advance[i], 0n) + wanted <= cap);
    advance.push(fits ? wanted : 0n);
  });
  const all = [...new Set(members.flatMap((m) => m.ids))];
  const loss = (id) => usersOf(id, members.length).reduce((s, i) => s + advance[i], 0n);
  const max = (xs) => xs.reduce((a, b) => (b > a ? b : a), 0n);
  const worstCount = max(all.map((id) => BigInt(usersOf(id, members.length).length)));
  const shown = worstCount >= BigInt(minReveal);
  return {
    advance,
    exposures: all.map(loss),
    report: { lent: advance.reduce((a, b) => a + b, 0n), worstLoss: shown ? max(all.map(loss)) : 0n, worstCount: shown ? worstCount : 0n },
    drill(member, slot) {
      const id = members[member].ids[slot];
      const hit = members.map((m) => m.ids.includes(id));
      const count = BigInt(hit.filter(Boolean).length);
      const ok = count >= BigInt(minReveal);
      return { hit, collapsed: ok ? count : 0n, loss: ok ? loss(id) : 0n };
    },
  };
}
