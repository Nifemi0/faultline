// How much do a pool's few drills give away? Prints the exact odds for a lender that plays perfectly, then
// checks the row for three drills by playing it out on slots made by the real slotsFor().
//   npm run odds            TRIALS=200000 npm run odds
import { newSalt, slotsFor, toId } from "../lib/ids.js";
import { odds } from "../lib/odds.js";

const TRIALS = Number(process.env.TRIALS ?? 20_000);
const GOALS = ["sure", "guess", "figure"];
const POOL = "0x00000000000000000000000000000000000000aa";
const SHARED = "port:nlrtm";
const want = toId(SHARED, POOL);
const pct = (x) => `${(100 * x).toFixed(1)}%`.padStart(8);

/** One pool: a random group, slots as suppliers really submit them, and the lender's best play. */
function play({ groups, best, beliefs, HIT, start }, n, drills, goal) {
  const group = groups[Math.floor(Math.random() * groups.length)];
  const slots = start.map((_, i) => slotsFor(group.includes(i) ? [SHARED] : [], { pool: POOL, supplier: POOL, salt: newSalt() }));
  let state = start;
  for (let left = drills; left > 0; left--) {
    const { drill } = best(state, left);
    if (drill < 0) break;
    const tried = state[drill];
    state = state.map((x, i) => (i === drill ? (slots[i][tried] === want ? HIT : x + 1) : x));
  }
  if (goal === "figure") return state.includes(HIT);
  const p = beliefs(state);
  const top = Math.max(...p);
  const right = groups[p.indexOf(top)] === group;
  return goal === "sure" ? top > 1 - 1e-9 : right;
}

for (const [n, g] of [[5, 3], [5, 4], [6, 3], [8, 3], [8, 4]]) {
  console.log(`\n${n} suppliers, one dependency behind ${g} of them\n   drills    sure of the group    best guess right    at least one figure`);
  const games = GOALS.map((goal) => odds(n, g, goal));
  for (const drills of [0, 1, 2, 3, 4, 5, 12]) console.log(`${String(drills).padStart(9)}${games.map((x) => pct(x.best(x.start, drills).chance).padStart(18)).join("  ")}`);
  const played = games.map((game, k) => { let won = 0; for (let t = 0; t < TRIALS; t++) if (play(game, n, 3, GOALS[k])) won++; return won / TRIALS; });
  console.log(`3, played${played.map((x) => pct(x).padStart(18)).join("  ")}   (${TRIALS} pools)`);
}
