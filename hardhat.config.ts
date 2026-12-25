import path from "node:path";
import fhevmPlugin from "@fhevm/hardhat-plugin-v3";
import hardhatToolboxViemPlugin from "@nomicfoundation/hardhat-toolbox-viem";
import { configVariable, defineConfig } from "hardhat/config";

// The compiler comes from the npm package `solc` (solc-js), so no download from
// binaries.soliditylang.org is needed. The number below has to be the version that package.json pins;
// test/build.test.ts checks what the bytecode was really built with.
const solc = path.resolve(import.meta.dirname, "node_modules/solc/soljson.js");

export default defineConfig({
  plugins: [hardhatToolboxViemPlugin, fhevmPlugin],
  solidity: {
    version: "0.8.39",
    path: solc,
    settings: {
      evmVersion: "cancun",
      viaIR: true,
      optimizer: { enabled: true, runs: 200 },
      // Lets the tests find private values in storage. It does not change the bytecode.
      outputSelection: { "*": { "*": ["storageLayout"] } },
    },
  },
  networks: {
    // The mock does its arithmetic inside EVM storage, so its gas is higher than on a real
    // coprocessor chain. This network lifts the gas cap so that HCU limits are what we measure.
    hcuOnly: { type: "edr-simulated", chainType: "l1", transactionGasCap: 200_000_000n, blockGasLimit: 400_000_000n },
    localhost: { type: "http", chainType: "l1", chainId: 31337, url: "http://127.0.0.1:4245" },
    // Used only by `npm run deploy:bsc`. Nothing in this repo runs it for you.
    bscTestnet: {
      type: "http",
      chainType: "l1",
      chainId: 97,
      url: "https://bsc-testnet.bnbchain.org",
      gasPrice: 100_000_000n, // the network refuses a smaller tip
      accounts: [configVariable("BSC_TESTNET_PRIVATE_KEY")],
    },
  },
  verify: { etherscan: { apiKey: configVariable("ETHERSCAN_API_KEY") } },
});
