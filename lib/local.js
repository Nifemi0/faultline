// What an app needs to reach a pool on the local chain (`npm run demo`) or on BSC testnet.
// The local addresses are those of Zama's mock contracts, which the Hardhat plugin always puts in the same place.
import { defineFhevmChain } from "@fhevm/sdk/chains";

export const LOCAL_RPC = "http://127.0.0.1:4245";
export const TESTNET_RPC = "https://bsc-testnet.bnbchain.org";
/** Zama's test tokens on BSC testnet, from zama-ai/protocol-registry. cUSDC wraps USDC. */
export const TESTNET_TOKENS = { cUSDC: "0xbD875FBC6048461f703691793049Da082CeF9e78", USDC: "0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC" };

export const LOCAL_FHEVM = defineFhevmChain({
  id: 31337,
  fhevm: {
    contracts: {
      acl: { address: "0x50157CFfD6bBFA2DECe204a89ec419c23ef5755D" },
      inputVerifier: { address: "0x36772142b74871f255CbD7A3e89B401d3e45825f" },
      kmsVerifier: { address: "0x901F8942346f7AB3a01F6D7613119Bca447Bb030" },
      protocolConfig: { address: "0x44aA028fd264C76BF4A8f8B4d8A5272f6AE25CAc" },
    },
    relayerUrl: LOCAL_RPC, // required by the type, never contacted in mock mode
    gateway: {
      id: 100733346448153,
      contracts: {
        decryption: { address: "0xEaaA2FC6BC259dF015Aa7Dc8e59e0B67df622721" },
        inputVerification: { address: "0x6189F6c0c3E40B4a3c72ec86262295D78d845297" },
      },
    },
  },
});
