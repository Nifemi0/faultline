import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { canonicalize, filler, slotsFor, toId } from "../lib/ids.js";

const A = "0x00000000000000000000000000000000000000aa";
const B = "0x00000000000000000000000000000000000000bb";

describe("identifiers", () => {
  it("maps spellings of one thing to one identifier", () => {
    const same = ["cloud:aws/us-east-1", " Cloud: AWS / us-east-1", "cloud:Amazon Web Services/us-east-1", "ｃｌｏｕｄ:aws/US-EAST-1"];
    assert.equal(new Set(same.map((s) => toId(s, A))).size, 1);
    assert.equal(canonicalize("GLN: 4012345-000009"), "gln:4012345000009");
  });
  it("rejects what it cannot make unambiguous", () => {
    for (const bad of ["TSMC", "gln:4012345000008", "lei:5493001KJTIIGC8Y1R13", "cloud:aws", "port:rotterdam", "", "constructor:x"]) assert.throws(() => canonicalize(bad), Error, bad);
  });
  it("accepts a valid LEI", () => assert.equal(canonicalize("LEI:5493001KJTIIGC8Y1R12"), "lei:5493001kjtiigc8y1r12"));
  it("gives different identifiers in different pools", () => assert.notEqual(toId("port:NLRTM", A), toId("port:NLRTM", B)));
  it("pads to four with random values and removes duplicates", () => {
    const x = slotsFor(["port:NLRTM", "port:nl rtm"], A);
    assert.equal(x.length, 4);
    assert.equal(new Set(x).size, 4);
    assert.notEqual(filler(), filler());
  });
});
