// The build is what the config says it is, and small enough to deploy.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { it } from "node:test";
import { artifacts, config } from "hardhat";

it("the bytecode comes from the pinned compiler", async () => {
  const read = async (path: string) => JSON.parse(await readFile(path, "utf8"));
  const pinned = (await read("package.json")).devDependencies.solc;
  assert.match(pinned, /^\d+\.\d+\.\d+$/, "an exact version, not a range");
  assert.equal((await read("node_modules/solc/package.json")).version, pinned);
  for (const { version } of (config.solidity.profiles.default as any).compilers) assert.equal(version, pinned);
  const { buildInfoId, deployedBytecode } = await artifacts.readArtifact("Faultline");
  const { solcVersion, solcLongVersion } = await read((await artifacts.getBuildInfoPath(buildInfoId!))!);
  assert.equal(solcVersion, pinned);
  assert.ok(solcLongVersion.startsWith(`${pinned}+commit.`), solcLongVersion);
  // The compiler signs its work: the last bytes hold its version, after the CBOR key "solc".
  const [, stamp] = deployedBytecode.match(/64736f6c6343([0-9a-f]{6})0033$/)!;
  assert.equal(stamp.match(/../g)!.map((b) => parseInt(b, 16)).join("."), pinned);
  assert.ok((deployedBytecode.length - 2) / 2 <= 24_576, "the size limit of a contract");
});
