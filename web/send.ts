// One signature, one transaction. A public RPC can take a transaction and then lose the answer. Signing
// again at that point would send it twice, and a second `drill` spends the budget for good. So a
// transaction is signed once, every retry repeats that same signed transaction, which a chain can
// include only once, and the receipt decides what happened.
import { keccak256, type Hex } from "viem";

export type Net<R> = {
  broadcast: (raw: Hex) => Promise<unknown>;
  /** The receipt, or undefined while there is none. */
  receipt: (hash: Hex) => Promise<R | undefined>;
  /** Waits, longer for a higher number. */
  pause: (n: number) => Promise<unknown>;
};

const HAS_IT = /already known|already imported|known transaction/i;
const PASSED = /nonce too low|nonce has already been used|lower than the current nonce/i;

export async function sendOnce<R>(raw: Hex, { broadcast, receipt, pause }: Net<R>, { rounds = 6, looks = 30 } = {}): Promise<R> {
  const hash = keccak256(raw);
  let refusal: any;
  for (let round = 1; round <= rounds; round++) {
    let said = "";
    try { await broadcast(raw); refusal = undefined; } catch (e: any) { refusal = e; said = `${e?.message} ${e?.details}`; }
    const passed = PASSED.test(said);
    // An error can arrive after the transaction did, so one look is worth it even then.
    for (let n = 0; n < (!refusal || passed || HAS_IT.test(said) ? looks : 1); n++) {
      const found = await receipt(hash);
      if (found) return found;
      await pause(1);
    }
    if (passed) throw new Error("Another transaction from this account seems to have gone first, and this one has no receipt. Try again.");
    await pause(round);
  }
  throw refusal ?? new Error(`No receipt yet for ${hash}. It may still go through: look it up before trying again.`);
}
