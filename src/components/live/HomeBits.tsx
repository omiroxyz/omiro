"use client";

import { useEffect, useState } from "react";
import { MARKUP_BPS, MODEL, priceIn, priceOut } from "@/config/limits";
import { ChatBox } from "@/components/live/ChatBox";
import { rpcMany } from "@/lib/client";
import { decodeFeed, feedCall } from "@/lib/credits";

/** Today's price of the open model, from the provider's own list plus our markup. Falls back to the price written in this code. */
export function LivePrice() {
  const [p, setP] = useState<{ in: number; out: number; at: number } | null>(null);
  useEffect(() => {
    fetch("/api/models").then((r) => (r.ok ? r.json() : null)).then((m: { rows: { id: string; inUsd: number; outUsd: number }[]; at: number } | null) => {
      const row = m?.rows.find((x) => x.id === MODEL.id);
      if (m && row) setP({ in: (row.inUsd * (10_000 + MARKUP_BPS)) / 10_000, out: (row.outUsd * (10_000 + MARKUP_BPS)) / 10_000, at: m.at });
    }).catch(() => undefined);
  }, []);
  return (
    <>
      <div className="duo-num" data-testid="live-price">${(p?.in ?? priceIn()).toFixed(2)} in, ${(p?.out ?? priceOut()).toFixed(2)} out</div>
      <span>per million tokens{p ? `, provider's list read ${new Date(p.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : ", list of 26 Dec 2026"}</span>
    </>
  );
}

const PLAIN = ["What should I check before I sign a token approval?", "Explain slippage with a $500 swap as the example.", "I was asked to send ETH to unlock a prize. What is wrong with that?"];

/** Example questions. The first two are filled with the chain's own numbers of this minute; without an answer from the chain they are left out. */
export function useExamples() {
  const [live, setLive] = useState<string[]>([]);
  useEffect(() => {
    rpcMany([feedCall, { method: "eth_getBlockByNumber", params: ["latest", false] }]).then(([feed, block]) => {
      const price = Number(decodeFeed(feed).price) / 1e8;
      const gwei = Number((block as { baseFeePerGas?: string }).baseFeePerGas ?? 0) / 1e9;
      if (!(price > 0)) return;
      const eth = price.toLocaleString("en-US", { maximumFractionDigits: 0 });
      setLive([
        `ETH is at $${eth}. I hold 3 ETH and need $2,000 in March. What are my options and their risks?`,
        ...(gwei > 0 ? [`The base fee is ${gwei.toFixed(3)} gwei and ETH is $${eth}. What does a transfer of 21,000 gas cost me?`] : []),
      ]);
    }).catch(() => undefined);
  }, []);
  return [...live, ...PLAIN].slice(0, 4);
}

export function HomeChat() {
  return <ChatBox examples={useExamples().slice(0, 3)} />;
}
export function FullChat() {
  return <ChatBox full examples={useExamples()} />;
}
