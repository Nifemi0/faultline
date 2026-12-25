// How far a lender gets with its drills, played as well as possible. Exact, by working through every
// position of the game: `n` suppliers with SLOTS slots each in random order, one dependency behind `g` of
// them. A drill names one slot of one supplier. It returns a figure when that slot is the shared one.
// The lender is assumed to know `g` from the start, which is more than it really does.
const SLOTS = 4;
const HIT = SLOTS + 1; // a supplier known to be in the group; otherwise the number of slots tried in vain

/** `goal`: "sure" = knows the exact group, "guess" = its best guess at the group is right, "figure" = at
 *  least one drill returned a figure. `best(state, drills)` gives the chance and the supplier to drill. */
export function odds(n, g, goal) {
  const groups = [];
  (function choose(from, group) {
    if (group.length === g) groups.push(group);
    else for (let i = from; i < n; i++) choose(i + 1, [...group, i]);
  })(0, []);

  /** How likely each group is after what the drills have shown. */
  const beliefs = (state) => {
    const weights = groups.map((group) => state.reduce((p, x, i) => p * (group.includes(i) ? (x === HIT ? 1 : SLOTS - x) / SLOTS : x === HIT ? 0 : 1), 1));
    const all = weights.reduce((a, b) => a + b, 0);
    return weights.map((x) => x / all);
  };
  const known = new Map();
  function best(state, drills) {
    const key = `${state}|${drills}`;
    if (known.has(key)) return known.get(key);
    const p = beliefs(state);
    const top = Math.max(...p);
    let result = { chance: goal === "guess" ? top : Number(goal === "sure" ? top > 1 - 1e-9 : state.includes(HIT)), drill: -1 };
    for (let i = 0; drills > 0 && i < n; i++) {
      if (state[i] >= SLOTS || state.slice(0, i).includes(state[i])) continue; // two alike suppliers are one choice
      const hit = groups.reduce((sum, group, k) => sum + (group.includes(i) ? p[k] / (SLOTS - state[i]) : 0), 0);
      const after = (x) => best(state.map((y, k) => (k === i ? x : y)), drills - 1).chance;
      const chance = (hit > 0 ? hit * after(HIT) : 0) + (hit < 1 ? (1 - hit) * after(state[i] + 1) : 0);
      if (chance > result.chance + 1e-12) result = { chance, drill: i };
    }
    known.set(key, result);
    return result;
  }
  return { groups, beliefs, best, HIT, start: Array(n).fill(0) };
}
