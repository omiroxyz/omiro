"use client";

import { useEffect, useState } from "react";
import { MARKUP_BPS, MODEL } from "@/config/limits";

type Row = { id: string; name: string; context: number | null; inUsd: number; outUsd: number; images: boolean };
/** The provider's own list, read now. OMIRO opens one of these models; the rest are shown for comparison and marked closed. */
export function ModelList() {
  const [data, setData] = useState<{ rows: Row[]; at: number } | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    fetch("/api/models").then((r) => (r.ok ? r.json() : Promise.reject(new Error()))).then(setData).catch(() => setError(true));
  }, []);
  const rows = data?.rows ?? [{ id: MODEL.id, name: MODEL.name, context: MODEL.contextTokens, inUsd: MODEL.inUsd, outUsd: MODEL.outUsd, images: false }];
  const sorted = [...rows].sort((a, b) => Number(b.id === MODEL.id) - Number(a.id === MODEL.id));
  return (
    <>
      <p className="note" style={{ marginBottom: 14 }} data-testid="models-state">{data ? `${rows.length} chat models on the provider's list, read ${new Date(data.at).toLocaleTimeString("en-GB")}.` : error ? "The provider's list cannot be read right now. Shown is the open model with its price of 26 Dec 2026." : "Reading the provider's list."}</p>
      <div className="model-list">
        {sorted.map((m) => {
          const on = m.id === MODEL.id;
          const f = on ? (10_000 + MARKUP_BPS) / 10_000 : 1;
          return (
            <div key={m.id} className={`model-row ${on ? "is-open-model" : ""}`} data-testid="model">
              <div><b>{m.name || m.id}</b><br /><code>{m.id}</code><small>{m.context ? `Reads up to ${m.context >= 1e6 ? `${Math.round(m.context / 1e5) / 10}M` : `${Math.round(m.context / 1000)}K`} tokens` : "Reading length not stated"}{m.images ? ", images too" : ", text only"}</small></div>
              <span className={`state ${on ? "on" : ""}`}>{on ? "Open here" : "Not open here"}</span>
              <dl><div><dt>In</dt><dd>${(m.inUsd * f).toFixed(2)}</dd></div><div><dt>Out</dt><dd>${(m.outUsd * f).toFixed(2)}</dd></div></dl>
            </div>
          );
        })}
      </div>
    </>
  );
}
