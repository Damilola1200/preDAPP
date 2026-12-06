"use client";

import { decodeName, i80f48ToNumber, PmAmmClient } from "@pm-amm/sdk";
import { PublicKey } from "@solana/web3.js";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { apiBaseUrl } from "@/lib/api-url";
import { PREDICT_DEVNET_COLLATERAL_MINT, PREDICT_PROGRAM_ID } from "@/lib/predict-constants";
import { predictMarketMetrics } from "@/lib/predict-pm-amm";
import { lpOwnership } from "@/lib/phase-five-analytics";
import styles from "./phase-five-analytics.module.css";

type Health = { network: string; configured: boolean; devnetVerified?: boolean };
const number = (value: number | null | undefined, digits = 4) => typeof value === "number" && Number.isFinite(value) ? new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(value) : "Unavailable";
const money = (value: number | null | undefined) => typeof value === "number" && Number.isFinite(value) ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(value) : "Unavailable";

export function PhaseFivePoolAnalytics() {
 const { connection } = useConnection();
 const { publicKey } = useWallet();
 const [marketId, setMarketId] = useState("");
 const health = useQuery({ queryKey: ["solana-rpc-health"], queryFn: async (): Promise<Health> => { const response = await fetch(`${apiBaseUrl}/api/v1/solana/rpc/health`); if (!response.ok) throw new Error("Solana RPC health unavailable."); return response.json(); }, refetchInterval: 30_000, retry: false });
 const ready = Boolean(health.data?.configured && health.data.network === "devnet" && health.data.devnetVerified);
 const client = useMemo(() => ready ? PmAmmClient.readOnly(connection, new PublicKey(PREDICT_PROGRAM_ID), new PublicKey(PREDICT_DEVNET_COLLATERAL_MINT), { commitment: "confirmed" }) : null, [connection, ready]);
 const markets = useQuery({ queryKey: ["phase-five-predict-markets"], enabled: Boolean(client), queryFn: () => client!.fetchAllMarkets(443), refetchInterval: 30_000, retry: false });
 const rows = markets.data ?? [];
 const selected = rows.find(row => row.publicKey.toBase58() === marketId) ?? rows[0];
 const selectedId = selected?.publicKey.toBase58();
 const position = useQuery({ queryKey: ["phase-five-lp", selectedId, publicKey?.toBase58()], enabled: Boolean(client && selected && publicKey), queryFn: () => client!.fetchLpPosition(selected!.publicKey, publicKey!), retry: false, refetchInterval: 30_000 });
 const metrics = selected ? predictMarketMetrics(selected.account) : null;
 const totalShares = selected ? i80f48ToNumber(selected.account.totalLpShares) : null;
 const shares = position.data ? i80f48ToNumber(position.data.shares) : null;
 const ownership = lpOwnership(shares, totalShares);
 return <main className={`main ${styles.section}`}><div className={styles.heading}><div><p className="eyebrow">READ-ONLY · DEVNET</p><h2 className="title">Pool &amp; LP details</h2><p className="sub">Additional on-chain measurements. This selector is independent of the transaction controls above.</p></div><button className="retry-button" onClick={() => { void health.refetch(); if (client) void markets.refetch(); if (client && selected && publicKey) void position.refetch(); }} disabled={health.isFetching || markets.isFetching}>Refresh readings</button></div>
  <section className={`panel ${styles.panel}`}>
   {!ready && <p role="status">Verified Devnet RPC required. {health.isError ? "The RPC health check is unavailable." : health.isPending ? "Checking RPC health…" : "The configured RPC is not verified for Devnet."}</p>}
   {ready && markets.isPending && <p role="status">Reading PREDICT market accounts…</p>}{markets.isError && <p role="alert">Pool data unavailable: {markets.error.message}</p>}{markets.data?.length === 0 && <p>No PREDICT markets found on the configured Devnet program.</p>}
   {ready && selected && metrics && <><div className={styles.controls}><label>Pool<select value={selectedId} onChange={event => setMarketId(event.target.value)}>{rows.map(row => <option value={row.publicKey.toBase58()} key={row.publicKey.toBase58()}>{decodeName(row.account.name).trim() || `PREDICT #${row.account.marketId.toString()}`}</option>)}</select></label></div><p className={styles.note}>PREDICT PM-AMM account · observed {markets.dataUpdatedAt ? new Date(markets.dataUpdatedAt).toLocaleString() : "Unavailable"} · {metrics.isOpen ? "Open" : selected.account.resolved ? "Resolved" : "Expired or inactive"}</p>
    <div className={styles.metrics}><div><span>Modeled pool value</span><strong>{money(metrics.liquidityValue)}</strong></div><div><span>YES reserve · rescaled</span><strong>{number(metrics.reserveYes)}</strong></div><div><span>NO reserve · rescaled</span><strong>{number(metrics.reserveNo)}</strong></div><div><span>Total LP shares</span><strong>{number(totalShares, 6)}</strong></div><div><span>Modeled daily LVR</span><strong>{money(metrics.expectedDailyLvr)}</strong></div><div><span>Your LP shares</span><strong>{!publicKey ? "Connect wallet" : position.isPending ? "Reading…" : position.isError ? "Unavailable" : position.data ? number(shares, 6) : "No position found"}</strong></div><div><span>Share of total LP</span><strong>{ownership === null ? "Unavailable" : `${(ownership * 100).toFixed(4)}%`}</strong></div><div><span>Fee income / APY</span><strong>Unavailable</strong></div></div>
    {position.isError && <p role="status">LP position read failed. Retry before interpreting this position as empty.</p>}
    <p className={styles.note}>Reserves are rescaled from the stored account using the protocol model; modeled value and LVR are estimates, not withdrawable balances or returns. Share percentage is based on current on-chain LP shares, not a valuation. Fee income, APY, cost basis and realized profit are unavailable without verified accounting and history.</p>
   </>}
   <div className={styles.risk}><strong>Liquidity risk</strong><p>LPs can lose value as prices change or markets resolve. Withdrawals may return outcome tokens, not cash. PREDICT describes centralized resolution, a single-key upgrade authority and no independent audit. Devnet assets are for testing only; no metric is a yield guarantee.</p></div>
  </section></main>;
}
