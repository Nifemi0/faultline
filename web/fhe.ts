// Zama's encryption client, for the demo and for the pool app: the mock on a local chain, the real relayer on BSC testnet.
import { createPublicClient, http } from "viem";
import { sepolia as sepoliaViem } from "viem/chains";
import { bscTestnet, sepolia } from "@fhevm/sdk/chains";
import { createFhevmClient, setFhevmRuntimeConfig } from "@fhevm/sdk/viem";
import { createFhevmCleartextClient } from "@fhevm/sdk/viem/cleartext";
import { LOCAL_FHEVM } from "../lib/local.js";

const SEPOLIA = "https://ethereum-sepolia-rpc.publicnode.com";
export async function encryption(pub: any, isMock: boolean): Promise<any> {
  setFhevmRuntimeConfig({});
  const fhe: any = isMock
    ? createFhevmCleartextClient({ publicClient: pub, chain: LOCAL_FHEVM as any })
    : createFhevmClient({
      publicClient: pub, chain: bscTestnet,
      // Zama records its public key on Ethereum, so the SDK checks the key it downloads against Sepolia.
      options: { keyVerification: { chain: sepolia, client: createPublicClient({ chain: sepoliaViem, transport: http(SEPOLIA) }) as any } },
    });
  await fhe.ready;
  return fhe;
}
