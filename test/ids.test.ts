import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { encodeAbiParameters, keccak256 } from "viem";
import { canonicalize, checkSlots, evidenceHash, filler, newSalt, readCode, slotsFor, toId, writeCode } from "../lib/ids.js";
import { odds } from "../lib/odds.js";
import { COUNTRIES, PROVIDERS, REGIONS } from "../lib/regions.js";

const A = "0x00000000000000000000000000000000000000aa";
const B = "0x00000000000000000000000000000000000000bb";

describe("identifiers", () => {
  it("maps spellings of one thing to one identifier", () => {
    for (const same of [
      ["cloud:aws/us-east-1", " Cloud: AWS / us-east-1", "cloud:Amazon Web Services/us-east-1", "ｃｌｏｕｄ:aws/US-EAST-1", "cloud:amazon/N. Virginia"],
      ["cloud:azure/westeurope", "cloud:Microsoft Azure / West Europe"],
      ["cloud:gcp/europe-west1", "Cloud: Google Cloud / europe-west1"],
      ["gln:4012345000009", "GLN: 4012345-000009", "gln:40 12345 00000 9"],
      ["port:nlrtm", "port:NL RTM"],
    ]) {
      assert.equal(new Set(same.map((s) => toId(s, A))).size, 1);
      assert.equal(canonicalize(same.at(-1)), same[0]);
    }
  });
  it("rejects what it cannot make unambiguous", () => {
    for (const bad of ["TSMC", "gln:4012345000008", "lei:5493001KJTIIGC8Y1R13", "cloud:aws", "cloud:/", "cloud:aws/", "cloud:aws/us-east-1/a", "port:rotterdam", "", "constructor:x"]) assert.throws(() => canonicalize(bad), Error, bad);
  });
  it("accepts a valid LEI", () => assert.equal(canonicalize("LEI:5493001KJTIIGC8Y1R12"), "lei:5493001kjtiigc8y1r12"));
  it("gives different identifiers in different pools", () => assert.notEqual(toId("port:NLRTM", A), toId("port:NLRTM", B)));
});

describe("cloud regions and ports", () => {
  it("refuses a mistyped region instead of silently missing a shared dependency", () => {
    for (const [typed, meant] of [["aws/us-east1", "us-east-1"], ["aws/useast-1", "us-east-1"], ["gcp/europe-west-1", "europe-west1"], ["azure/west-europe", "westeurope"], ["hetzner/fsn-1", "fsn1"]])
      assert.throws(() => canonicalize(`cloud:${typed}`), new RegExp(`Did you mean ${meant}\\?`), typed);
    assert.throws(() => canonicalize("cloud:aws/moon-1"), /aws has no region "moon-1"$/);
    assert.throws(() => canonicalize("cloud:aws/europe-west1"), /aws has no region/, "another provider's region");
    assert.throws(() => canonicalize("cloud:my secret supplier/plant 7"), /Unknown cloud provider "my secret supplier"\. Known: aws, azure, gcp/);
    for (const inherited of ["cloud:constructor/x", "cloud:aws/constructor"]) assert.throws(() => canonicalize(inherited));
  });
  it("takes every listed region of every provider, under each of the provider's names", () => {
    let n = 0;
    for (const [name, also] of Object.entries(PROVIDERS)) for (const region of (REGIONS as any)[name]) for (const alias of [name, ...also]) { assert.equal(canonicalize(`cloud:${alias}/${region}`), `cloud:${name}/${region}`); n++; }
    assert.deepEqual(Object.keys(PROVIDERS).sort(), Object.keys(REGIONS).sort());
    assert.ok(n > 500);
  });
  it("refuses a port in a country that does not exist, but cannot know whether the place does", () => {
    for (const bad of ["port:zzzzz", "port:ukfxt", "port:nl0tm", "port:nlrt"]) assert.throws(() => canonicalize(bad), Error, bad);
    assert.equal(canonicalize("port:NLZZZ"), "port:nlzzz");
    const names = new Intl.DisplayNames("en", { type: "region", fallback: "none" });
    assert.deepEqual([...COUNTRIES].filter((c) => !names.of(c.toUpperCase())), ["xz"], "international waters, a UN/LOCODE extra");
  });
});

describe("slots", () => {
  const whose = { pool: A, supplier: B, salt: `0x${"5a".repeat(32)}` };
  it("pads to four with fillers and removes duplicates", () => {
    const x = slotsFor(["port:NLRTM", "port:nl rtm"], whose);
    assert.equal(x.length, 4);
    assert.equal(new Set(x).size, 4);
    assert.equal(x.filter((id: bigint) => id === toId("port:NLRTM", A)).length, 1);
    assert.throws(() => slotsFor(["port:nlrtm", "port:defra", "port:sgsin", "port:jpyok", "port:nglos"], whose), /At most 4/);
  });
  it("makes fillers that differ by slot, supplier, pool and salt, and none without a proper salt", () => {
    const all = [filler(whose, 0), filler(whose, 1), filler({ ...whose, supplier: A }, 0), filler({ ...whose, pool: B }, 0), filler({ ...whose, salt: newSalt() }, 0)];
    assert.equal(new Set(all).size, 5);
    assert.equal(filler(whose, 0), filler({ ...whose }, 0), "the verifier gets the same number");
    for (const salt of [undefined, "", "0x1234", `0x${"0".repeat(64)}`]) assert.throws(() => slotsFor([], { ...whose, salt } as any), /random 32-byte salt/);
  });
  it("hands the salt over as a code that fits one supplier in one pool only", () => {
    const code = writeCode(whose);
    assert.equal(code.length, 77);
    assert.equal(readCode(`  ${code.toUpperCase()}\n`, whose), whose.salt);
    for (const other of [{ pool: B, supplier: B }, { pool: A, supplier: A }]) assert.throws(() => readCode(code, other), /another supplier or another pool/);
    assert.throws(() => readCode(code.replace("5a5a", "5a5b"), whose), /another supplier or another pool/);
    for (const bad of ["", undefined, whose.salt, code.slice(0, -1), `${code}0`]) assert.throws(() => readCode(bad as any, whose), /not a whole private code/);
  });
  it("puts a real name in every position equally often", () => {
    const [id, at] = [toId("port:NLRTM", A), [0, 0, 0, 0]];
    for (let n = 0; n < 4000; n++) at[slotsFor(["port:NLRTM"], whose).indexOf(id)]++;
    // 1000 each, give or take 27. Six times that is one false alarm in a hundred million runs.
    for (const n of at) assert.ok(Math.abs(n - 1000) < 165, `positions ${at}`);
  });
  it("lets the verifier explain every number, or say what is wrong", () => {
    const names = ["port:NLRTM", "cloud:aws/us-east-1"], good = slotsFor(names, whose), swap = (from: bigint, to: bigint) => good.map((x: bigint) => (x === from ? to : x));
    const fine = { ok: true, missing: [], unexplained: 0 };
    assert.deepEqual(checkSlots(good, names, whose), fine);
    assert.deepEqual(checkSlots(good, ["cloud:AWS / us-east-1", "port:nl rtm", "port:nlrtm"], whose), fine, "in any order and spelling");
    assert.deepEqual(checkSlots(slotsFor([], whose), [], whose), fine, "nothing to declare");
    const guess = toId("port:DEHAM", A);
    assert.deepEqual(checkSlots(swap(filler(whose, 1), guess), names, whose), { ok: false, missing: [], unexplained: 1 }, "a guess among the fillers");
    assert.deepEqual(checkSlots(swap(toId(names[0], A), guess), names, whose), { ok: false, missing: ["port:nlrtm"], unexplained: 1 }, "a name swapped for another");
    assert.deepEqual(checkSlots(swap(filler(whose, 1), filler(whose, 2)), names, whose), { ok: false, missing: [], unexplained: 1 }, "a filler too many hides a name left out");
    assert.deepEqual(checkSlots(swap(filler(whose, 1), filler(whose, 0)), names, whose), { ok: false, missing: [], unexplained: 1 }, "the same filler twice");
    assert.equal(checkSlots(good, names, { ...whose, salt: newSalt() }).ok, false, "a salt the verifier did not give");
    assert.equal(checkSlots(good.slice(0, 3), names, whose).ok, false);
    assert.equal(checkSlots([...good, guess], names, whose).ok, false);
  });
});

describe("evidence", () => {
  const base = { chainId: 97, pool: A, supplier: B, salt: `0x${"5a".repeat(32)}`, names: ["cloud:aws/us-east-1", "port:nlrtm"] };
  it("is a hash of the chain, the pool, the supplier, the salt and the names", () => {
    const plain = encodeAbiParameters([{ type: "uint256" }, { type: "address" }, { type: "address" }, { type: "bytes32" }, { type: "string" }], [97n, A, B, base.salt as any, "cloud:aws/us-east-1\nport:nlrtm"]);
    assert.equal(evidenceHash(base), keccak256(plain));
    const others = [{ chainId: 31337 }, { pool: B }, { supplier: A }, { salt: `0x${"5b".repeat(32)}` }, { names: ["cloud:aws/us-east-1"] }];
    assert.equal(new Set([base, ...others.map((o) => ({ ...base, ...o }))].map(evidenceHash)).size, 6);
  });
  it("hides that two suppliers named the same things", () => {
    assert.notEqual(evidenceHash({ ...base, salt: newSalt() }), evidenceHash({ ...base, supplier: A, salt: newSalt() }));
    assert.notEqual(evidenceHash({ ...base, salt: newSalt() }), evidenceHash({ ...base, salt: newSalt() }), "nor that one supplier named them twice");
  });
  it("cannot be made without a proper salt", () => {
    for (const salt of [undefined, null, "", "0x", "0x1234", `0x${"0".repeat(64)}`, "5a".repeat(32)]) assert.throws(() => evidenceHash({ ...base, salt } as any), /random 32-byte salt/, String(salt));
    assert.match(newSalt(), /^0x[0-9a-f]{64}$/);
    assert.notEqual(newSalt(), newSalt());
  });
});

describe("the odds of a drill, as quoted in the README", () => {
  const chance = (n: number, g: number, goal: string, drills: number) => { const x = odds(n, g, goal); return x.best(x.start, drills).chance; };
  const pct = (...args: Parameters<typeof chance>) => Math.round(1000 * chance(...args)) / 10;
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-12, `${a} is not ${b}`);
  it("agrees with odds worked out by hand", () => {
    near(chance(5, 3, "guess", 0), 1 / 10); // one of ten possible groups of three
    near(chance(5, 3, "figure", 3), (3 / 5) * (3 / 4)); // three of the four slots of one supplier
    near(chance(5, 3, "sure", 3), (1 / 10) * (1 / 4) ** 3); // the right three suppliers, and the right slot of each
    near(chance(5, 4, "sure", 3), 0); // three hits still leave two groups of four
  });
  it("says how much three drills give away, and how much twelve did", () => {
    assert.deepEqual([pct(5, 3, "sure", 3), pct(5, 3, "guess", 3), pct(5, 3, "figure", 3)], [0.2, 19.5, 45]);
    assert.deepEqual([pct(5, 3, "sure", 12), pct(5, 3, "guess", 12), pct(5, 3, "figure", 12)], [71.9, 90.6, 100]);
  });
});
