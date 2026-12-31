// The visitor's own wallet. Wallets announce themselves to the page (EIP-6963); older ones only leave
// `window.ethereum`. The page never sees a key: it asks, and the wallet asks its owner.
import { createWalletClient, custom, getAddress, type Hex } from "viem";

export type Provider = { request: (q: { method: string; params?: unknown }) => Promise<any>; on?: (event: string, f: (x: any) => void) => void };
export type Found = { id: string; name: string; icon?: string; provider: Provider };

/** Wallets in this browser. `changed` is called whenever another one turns up. */
export function wallets(changed: () => void) {
  const found: Found[] = [];
  addEventListener("eip6963:announceProvider", ((e: CustomEvent) => {
    const { info, provider } = e.detail ?? {};
    if (!info?.uuid || !provider || found.some((w) => w.provider === provider)) return;
    // Only pictures that are part of the announcement: one from the web would tell its host who is here.
    found.push({ id: String(info.rdns || info.uuid), name: String(info.name || "Wallet"), icon: /^data:image\//.test(info.icon) ? info.icon : undefined, provider });
    queueMicrotask(changed); // a wallet may answer at once, while the page is still being set up
  }) as EventListener);
  dispatchEvent(new Event("eip6963:requestProvider"));
  setTimeout(() => {
    const old = (window as any).ethereum;
    if (old && !found.length) { found.push({ id: "window.ethereum", name: "Browser wallet", provider: old }); changed(); }
  }, 400);
  return found;
}

const code = (e: any): number | undefined => { for (let x = e, n = 0; x && n < 8; x = x.cause ?? x.data?.originalError, n++) if (typeof x.code === "number") return x.code; };
/** Whether the person said no in the wallet. */
export const declined = (e: any) => {
  for (let x = e, n = 0; x && n < 8; x = x.cause ?? x.data?.originalError, n++) if (x.code === 4001 || x.code === "ACTION_REJECTED" || x.name === "UserRejectedRequestError") return true;
  return /user (rejected|denied|cancell?ed)/i.test(e?.message ?? "");
};

export async function accountOf(w: Found, ask: boolean): Promise<Hex | undefined> {
  const [first] = (await w.provider.request({ method: ask ? "eth_requestAccounts" : "eth_accounts" })) ?? [];
  return first && getAddress(first);
}
/** Moves the wallet to the chain, adding it first if the wallet does not know it. */
export async function useChain(w: Found, chain: any) {
  const id = `0x${chain.id.toString(16)}`, here = async () => Number(await w.provider.request({ method: "eth_chainId" })) === chain.id;
  if (await here()) return;
  const move = () => w.provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: id }] });
  try { await move(); } catch (e: any) {
    if (declined(e) || (code(e) !== 4902 && !/unrecognized chain|not been added/i.test(e?.message ?? ""))) throw e;
    await w.provider.request({ method: "wallet_addEthereumChain", params: [{ chainId: id, chainName: chain.name, nativeCurrency: chain.nativeCurrency, rpcUrls: chain.rpcUrls.default.http, ...(chain.blockExplorers && { blockExplorerUrls: [chain.blockExplorers.default.url] }) }] });
    if (!(await here())) await move();
  }
  if (!(await here())) throw new Error(`The wallet is still on another network. Choose ${chain.name} in it, then try again.`);
}
export const signer = (w: Found, account: Hex, chain: any) => createWalletClient({ account, chain, transport: custom(w.provider as any, { retryCount: 0 }) }); // never ask a person twice
