"use client";

import { useCallback, useEffect, useState } from "react";
import { getAddress } from "viem";
import { useWallet } from "@/components/wallet/WalletProvider";
import type { Pair, SpendLimit } from "@/lib/credits";
import { signInMessage } from "@/lib/signin";

export type Ledger = { asset: "eth" | "usdg"; pair: Pair; balance: string; worthMicro: number; unlockAt: number; epoch: number; chargedMicro: number; openMicro: number; usedMicro: number; limit: SpendLimit | null };
export type Status = {
  chatOpen: boolean;
  /** Credit can be used for messages now. Without it the page takes no top-ups. */
  payOpen: boolean;
  signInOpen: boolean;
  creditsLive: boolean;
  freePerDay: number;
  freeLeft: number;
  address: string | null;
  ledgers: { eth: Ledger; usdg: Ledger } | null;
  last: { micro: number; prompt: number; completion: number; missing?: boolean } | null;
  /** Messages charged without a usage report, newest first. */
  missing: { at: number; micro: number }[];
};

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init });
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !body) throw new Error(body?.error ?? "The site did not answer.");
  return body;
}
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** What this browser may use: free messages left, and for a signed-in wallet its credit. Signed in counts only for the connected wallet. */
export function useAccount() {
  const { address, signText } = useWallet();
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    try {
      setStatus(await call<Status>("/api/credits"));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The site did not answer.");
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(refresh, 0);
    return () => clearTimeout(t);
  }, [refresh, address]);

  const signIn = useCallback(async () => {
    if (!address) throw new Error("Connect a wallet first.");
    const { nonce, issuedAt } = await call<{ nonce: string; issuedAt: string }>("/api/session?nonce=1");
    const signature = await signText(signInMessage({ host: window.location.host, address: getAddress(address), nonce, issuedAt }));
    await call("/api/session", json("POST", { address: getAddress(address), nonce, issuedAt, signature }));
    await refresh();
  }, [address, signText, refresh]);
  const signOut = useCallback(async () => {
    await call("/api/session", { method: "DELETE" });
    await refresh();
  }, [refresh]);
  const saveLimit = useCallback(async (limit: SpendLimit, signature: string) => {
    await call("/api/credits/limit", json("POST", { limit, signature }));
    await refresh();
  }, [refresh]);

  const signedIn = Boolean(address && status?.address && status.address === address.toLowerCase());
  return { status, error, refresh, signIn, signOut, saveLimit, signedIn };
}
