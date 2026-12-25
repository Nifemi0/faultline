// Deploys one pool. BSC testnet: npm run deploy:bsc (needs BSC_TESTNET_PRIVATE_KEY and VERIFIER).
// Rehearsal on the local chain: npm run deploy:local
import { network } from "hardhat";
import { isAddress } from "viem";

const CUSDC_BSC_TESTNET = "0xbD875FBC6048461f703691793049Da082CeF9e78"; // zama-ai/protocol-registry
const CAP = 200_000_000000n;
const DRILLS = 3n; // the most the contract allows; see "How much three drills give away" in README.md

const { viem } = await network.create();
const pub = await viem.getPublicClient();
const id = await pub.getChainId();
const [lender, second] = await viem.getWalletClients();
if (id !== 97 && id !== 31337) throw new Error(`Refusing to deploy on chain ${id}`);

const verifier = process.env.VERIFIER ?? (id === 31337 ? second.account.address : "");
if (!isAddress(verifier)) throw new Error("Set VERIFIER to an address that is not the deployer");
const token = id === 97 ? CUSDC_BSC_TESTNET : (await viem.deployContract("MockCUSDC")).address;
if (!(await pub.getCode({ address: token }))) throw new Error(`No token at ${token}`);

const args = [verifier, token, CAP, DRILLS] as const;
const pool = await viem.deployContract("Faultline", args as any);
console.log(`Faultline on chain ${id}: ${pool.address}\nlender ${lender.account.address}\nverifier ${verifier}\ntoken ${token}`);
console.log(`terms: cap ${CAP}, ${DRILLS} drills in all`);
if (id === 97) console.log(`\nVerify source:\nnpx hardhat verify --network bscTestnet ${pool.address} ${args.join(" ")}`);
