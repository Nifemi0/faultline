// Turns a named dependency into the 64-bit identifier that gets encrypted. Runs in the browser and in
// Node. Two suppliers match only if they reach the same canonical string, so the rules are strict and
// anything ambiguous is rejected instead of guessed.
import { encodePacked, keccak256 } from "viem";

/** Known spellings of the same thing. A shared, versioned file; changing it changes the version. */
export const VERSION = "faultline/v1";
export const ALIASES = {
  "cloud:amazon web services/us-east-1": "cloud:aws/us-east-1",
  "cloud:amazon/us-east-1": "cloud:aws/us-east-1",
  "cloud:aws/n. virginia": "cloud:aws/us-east-1",
  "cloud:google cloud/europe-west1": "cloud:gcp/europe-west1",
};

const lei = (v) => {
  if (!/^[0-9a-z]{18}[0-9]{2}$/.test(v)) return false;
  const digits = [...v].map((c) => parseInt(c, 36).toString()).join("");
  return BigInt(digits) % 97n === 1n;
};
const gln = (v) => {
  if (!/^\d{13}$/.test(v)) return false;
  const d = [...v].map(Number);
  const sum = d.slice(0, 12).reduce((s, x, i) => s + x * (i % 2 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === d[12];
};

const SCHEMES = {
  lei: { hint: "20-character Legal Entity Identifier", ok: lei, squeeze: true },
  gln: { hint: "13-digit GS1 location number", ok: gln, squeeze: true },
  cloud: { hint: "provider/region", ok: (v) => /^[^/]+\/[^/]+$/.test(v) },
  port: { hint: "5-letter UN/LOCODE", ok: (v) => /^[a-z]{2}[a-z2-9]{3}$/.test(v), squeeze: true },
};

/** "GLN: 4012345-000009 " -> "gln:4012345000009". Throws when the text cannot be made unambiguous. */
export function canonicalize(text) {
  const t = String(text).normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");
  const at = t.indexOf(":");
  const scheme = t.slice(0, Math.max(at, 0)).trim();
  const rule = Object.hasOwn(SCHEMES, scheme) ? SCHEMES[scheme] : undefined;
  if (!rule) throw new Error(`Start with a scheme: ${Object.keys(SCHEMES).map((s) => s + ":").join(", ")}`);
  let value = t.slice(at + 1).trim().replace(/\s*\/\s*/g, "/");
  if (rule.squeeze) value = value.replace(/[\s.-]/g, "");
  const full = `${scheme}:${value}`;
  const canonical = Object.hasOwn(ALIASES, full) ? ALIASES[full] : full;
  if (!rule.ok(canonical.slice(scheme.length + 1))) throw new Error(`Not a valid ${scheme}: expected ${rule.hint}`);
  return canonical;
}

/** Bound to one pool, so identifiers from two pools cannot be compared. The salt is public: it does
 *  not stop someone who can already decrypt an identifier from guessing the name behind it. */
export function toId(text, pool) {
  const h = keccak256(encodePacked(["string", "address", "string"], [VERSION, pool, canonicalize(text)]));
  return BigInt(h.slice(0, 18));
}

/** Random stand-in for an unused slot, so every supplier submits the same number. */
export function filler() {
  return crypto.getRandomValues(new BigUint64Array(1))[0];
}

export function slotsFor(names, pool, slots = 4) {
  const ids = [...new Set(names.map((n) => toId(n, pool)))];
  if (ids.length > slots) throw new Error(`At most ${slots} dependencies`);
  while (ids.length < slots) ids.push(filler());
  return ids;
}
