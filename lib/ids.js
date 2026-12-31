// Turns a named dependency into the 64-bit identifier that gets encrypted, and a checked list of names
// into the hash the verifier publishes. Runs in the browser and in Node. Two suppliers match only if
// they reach the same canonical string, so the rules are strict and anything ambiguous is rejected
// instead of guessed.
import { bytesToHex, encodeAbiParameters, encodePacked, keccak256 } from "viem";
import { COUNTRIES, PROVIDERS, REGIONS } from "./regions.js";

/** Rules, aliases and region lists together. A shared, versioned file; changing it changes the version. */
export const VERSION = "faultline/v2";
/** Every supplier submits this many numbers, so nobody can count the real ones. */
export const SLOTS = 4;
export const ALIASES = {
  "cloud:aws/n. virginia": "cloud:aws/us-east-1",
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
/** Only the country and the shape. A wrong place in the right country is for the verifier to catch. */
const port = (v) => {
  if (!/^[a-z]{2}[a-z2-9]{3}$/.test(v)) return false;
  if (!COUNTRIES.has(v.slice(0, 2))) throw new Error(`No country has the code "${v.slice(0, 2).toUpperCase()}"`);
  return true;
};

const bare = (s) => s.replace(/[^a-z0-9]/g, "");
const PROVIDER = new Map(Object.entries(PROVIDERS).flatMap(([name, also]) => [name, ...also].map((n) => [n, name])));
/** Brings the provider to one name. Azure prints its regions with spaces ("West Europe"); nobody else does. */
const cloudName = (v) => {
  const at = v.indexOf("/");
  const provider = PROVIDER.get(v.slice(0, at));
  if (!provider) return v;
  const region = v.slice(at + 1);
  return `${provider}/${provider === "azure" ? region.replace(/ /g, "") : region}`;
};
/** Free text is refused here: a mistyped region would silently miss a shared dependency. */
const cloud = (v) => {
  if (!/^[^/]+\/[^/]+$/.test(v)) return false;
  const [provider, region] = v.split("/");
  if (!Object.hasOwn(REGIONS, provider)) throw new Error(`Unknown cloud provider "${provider}". Known: ${Object.keys(REGIONS).join(", ")}`);
  if (REGIONS[provider].has(region)) return true;
  const near = [...REGIONS[provider]].find((r) => bare(r) === bare(region));
  throw new Error(`${provider} has no region "${region}"${near ? `. Did you mean ${near}?` : ""}`);
};

const SCHEMES = {
  lei: { hint: "20-character Legal Entity Identifier", ok: lei, squeeze: true },
  gln: { hint: "13-digit GS1 location number", ok: gln, squeeze: true },
  cloud: { hint: "provider/region", ok: cloud, name: cloudName },
  port: { hint: "5-letter UN/LOCODE", ok: port, squeeze: true },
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
  if (rule.name) value = rule.name(value);
  const full = `${scheme}:${value}`;
  const canonical = Object.hasOwn(ALIASES, full) ? ALIASES[full] : full;
  if (!rule.ok(canonical.slice(scheme.length + 1))) throw new Error(`Not a valid ${scheme}: expected ${rule.hint}`);
  return canonical;
}

/** Bound to one pool, so identifiers from two pools cannot be compared. The pool address is public: it
 *  does not stop someone who can already decrypt an identifier from guessing the name behind it. */
export function toId(text, pool) {
  const h = keccak256(encodePacked(["string", "address", "string"], [VERSION, pool, canonicalize(text)]));
  return BigInt(h.slice(0, 18));
}

const proper = (salt) => {
  if (!/^0x[0-9a-f]{64}$/i.test(salt ?? "") || BigInt(salt) === 0n) throw new Error("This needs the verifier's random 32-byte salt");
  return salt;
};

/** 32 random bytes. The verifier makes one for each supplier and hands it to that supplier before it seals
 *  its list, and to nobody else: never on chain, never in a log. With the salt, anyone can test guesses at
 *  the names. It must not come from the supplier, which could try salts until a filler matched a guess. */
export function newSalt() {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
}

const stamp = ({ pool, supplier, salt }) => keccak256(encodePacked(["string", "address", "address", "bytes32"], [`${VERSION}/code`, pool, supplier, proper(salt)])).slice(2, 10);
/** The salt as a text that a verifier can hand over. It ends in a check that belongs to one supplier in one
 *  pool, because a list sealed with the wrong salt cannot be explained and cannot be sent again. */
export const writeCode = (whose) => `fl2-${proper(whose.salt).slice(2).toLowerCase()}-${stamp(whose)}`;
/** The salt inside a code. Throws if the code is damaged or meant for somebody else. */
export function readCode(text, { pool, supplier }) {
  const [, hex, check] = /^fl2-([0-9a-f]{64})-([0-9a-f]{8})$/.exec(String(text).trim().toLowerCase()) ?? [];
  if (!hex) throw new Error("This is not a whole private code. It starts with fl2- and has 77 characters");
  const salt = `0x${hex}`;
  if (stamp({ pool, supplier, salt }) !== check) throw new Error("This private code is for another supplier or another pool");
  return salt;
}

/** The number for the i-th unused slot. It looks random to everybody without the salt. The verifier can work
 *  it out, so it can tell an unused slot from a name that the supplier did not mention. */
export function filler({ pool, supplier, salt }, i) {
  const h = keccak256(encodePacked(["string", "address", "address", "bytes32", "uint256"], [`${VERSION}/filler`, pool, supplier, proper(salt), BigInt(i)]));
  return BigInt(h.slice(0, 18));
}

/** Exactly the numbers that belong to a list of names: one for each name, then fillers. */
function expected(names, whose) {
  const ids = [...new Set(names.map((n) => toId(n, whose.pool)))];
  if (ids.length > SLOTS) throw new Error(`At most ${SLOTS} dependencies`);
  return [...ids, ...Array.from({ length: SLOTS - ids.length }, (_, i) => filler(whose, i))];
}

/** What a supplier encrypts: its identifiers and the fillers in random order. Drills name a slot by its
 *  position, so the position must say nothing about which slots are real.
 *  `whose` is { pool, supplier, salt }, with the salt that the verifier gave this supplier. */
export function slotsFor(names, whose) {
  const at = crypto.getRandomValues(new BigUint64Array(SLOTS));
  return expected(names, whose).map((id, i) => ({ id, at: at[i] })).sort((a, b) => (a.at < b.at ? -1 : 1)).map((x) => x.id);
}

/** The verifier's check, before it calls `attest`. `seen` is what it decrypted, `names` is what the documents
 *  say. `missing` lists names that were not submitted. `unexplained` counts numbers that are neither a listed
 *  name nor a filler: a name the supplier did not mention, perhaps a guess about somebody else. Attest only if
 *  `ok`. The contract cannot do this check, because it never sees the names. */
export function checkSlots(seen, names, whose) {
  const left = seen.map(BigInt), wanted = expected(names, whose);
  const absent = wanted.filter((id) => { const i = left.indexOf(id); if (i >= 0) left.splice(i, 1); return i < 0; });
  const missing = [...new Set(names.map(canonicalize))].filter((n) => absent.includes(toId(n, whose.pool)));
  return { ok: !absent.length && !left.length, missing, unexplained: left.length };
}

/** What the verifier publishes with `attest`: a commitment to the canonical names it checked, bound to one
 *  supplier in one pool. The salt is what keeps the names private, so there is no way to leave it out. */
export function evidenceHash({ chainId, pool, supplier, salt, names }) {
  return keccak256(encodeAbiParameters(
    [{ type: "uint256" }, { type: "address" }, { type: "address" }, { type: "bytes32" }, { type: "string" }],
    [BigInt(chainId), pool, supplier, proper(salt), names.join("\n")],
  ));
}

/** The roster hash that belongs to a list of members, worked out here instead of taken from the chain. A
 *  supplier compares it with `rosterHash()` before it agrees, so that nobody can slip a member in unseen. */
export function rosterHashOf({ chainId, pool, members }) {
  const [address, uint256, bytes32] = [{ type: "address" }, { type: "uint256" }, { type: "bytes32" }];
  return members.reduce(
    (hash, member) => keccak256(encodeAbiParameters([bytes32, address], [hash, member])),
    keccak256(encodeAbiParameters([address, uint256], [pool, BigInt(chainId)])),
  );
}
