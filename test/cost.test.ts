// What a full pool costs. Zama allows 20M HCU (compute units) and 5M depth per transaction, BSC 16.8M gas.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CAP, DAY, GAS_CAP, T, only, world } from "../lib/world.js";

describe("cost", () => {
  it("leaves a quarter of every limit unused in every call of a full pool of eight", async () => {
    const w = await world();
    const { s } = w;
    const p = await w.pool();
    await p.join(Array.from({ length: 5 }, () => ({ ids: only(777n), requested: T / 4n })));
    await p.drill(0);
    await p.join(Array.from({ length: 3 }, () => ({ ids: only(777n), requested: T / 4n })));
    await p.report();
    await p.drill(31);
    await p.fund(8n * CAP);
    await p.settle();
    for (const x of p.members) await p.claim(x);
    for (const x of p.members) await p.repay(x, T);
    await p.release();
    await p.withdraw(CAP);
    await w.wait(91 * DAY);
    await p.lapse(s[0]);

    const worst = new Map<string, (typeof w.hcu)[number]>();
    for (const h of w.hcu) if (h.hcu >= (worst.get(h.label)?.hcu ?? 0)) worst.set(h.label, h);
    for (const h of [...worst.values()].sort((a, b) => a.label.localeCompare(b.label)))
      console.log(`      ${h.label.padEnd(22)} HCU ${String(h.hcu).padStart(9)} (${((h.hcu / 2e7) * 100).toFixed(1).padStart(4)}%)  depth ${String(h.depth).padStart(8)}  mock gas ${String(h.gas).padStart(8)}`);
    assert.equal(worst.size, 21, "a call is missing from the table");
    for (const h of w.hcu) assert.ok(h.hcu <= 15_000_000 && h.depth <= 3_750_000 && h.gas <= (GAS_CAP * 3n) / 4n, h.label);
  });
});
