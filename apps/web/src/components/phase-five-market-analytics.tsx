"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { apiBaseUrl } from "@/lib/api-url";
import { isSnapshot, spread, type Snapshot } from "@/lib/market-discovery";
import styles from "./phase-five-analytics.module.css";

type History = { fetchedAt: string; points: { timestamp: string; price: number }[]; error: string | null };
const money = (value: number | null | undefined) => typeof value === "number" && Number.isFinite(value) ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 2 }).format(value) : "Unavailable";
const probability = (value: number | null | undefined) => typeof value === "number" && Number.isFinite(value) ? `${(value * 100).toFixed(2)}%` : "Unavailable";
const date = (value: string | null | undefined) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString() : "Unavailable";

export function PhaseFiveMarketAnalytics() {
 const [selectedKey, setSelectedKey] = useState("");
 const [outcomeIndex, setOutcomeIndex] = useState(0);
 const [interval, setInterval] = useState("1d");
 const markets = useQuery({ queryKey: ["phase-five-markets"], queryFn: async (): Promise<Snapshot> => {
  const response = await fetch(`${apiBaseUrl}/api/v1/markets?venue=all&includeClosed=true`, { signal: AbortSignal.timeout(25_000) });
  if (!response.ok) throw new Error(`Market API returned HTTP ${response.status}.`);
  const data: unknown = await response.json();
  if (!isSnapshot(data)) throw new Error("Market API returned an unexpected response.");
  return data;
 }, retry: false, refetchInterval: 60_000 });
 const rows = markets.data?.markets ?? [];
 const selected = rows.find(m => `${m.venue}:${m.id}` === selectedKey) ?? rows[0];
 const selectedOutcome = selected?.outcomes[outcomeIndex];
 const history = useQuery({ queryKey: ["phase-five-history", selected?.venue, selected?.id, outcomeIndex, interval], enabled: Boolean(selected && selectedOutcome), retry: false, queryFn: async (): Promise<History> => {
  const response = await fetch(`${apiBaseUrl}/api/v1/markets/${encodeURIComponent(selected!.venue)}/${encodeURIComponent(selected!.id)}/history?outcome=${outcomeIndex}&interval=${interval}`, { signal: AbortSignal.timeout(25_000) });
  if (response.status === 404) throw new Error("This venue does not provide indexed history for this market.");
  if (!response.ok) throw new Error(`History request failed (HTTP ${response.status}).`);
  return response.json() as Promise<History>;
 }, refetchInterval: 300_000 });
 const source = markets.data?.sources?.find(item => item.venue === selected?.venue);
 const bidAskSpread = spread(selectedOutcome);
 return <main className={`main ${styles.section}`}>
  <div className={styles.heading}><div><p className="eyebrow">READ-ONLY · PUBLIC DATA</p><h2 className="title">Market data &amp; history</h2><p className="sub">Inspect one market at a time. Outcome prices are probability proxies, not executable quotes.</p></div><button className="retry-button" disabled={markets.isFetching} onClick={() => void markets.refetch()}>Refresh market data</button></div>
  <section className={`panel ${styles.panel}`}>
   {markets.isPending && <p role="status">Loading market snapshot…</p>}
   {markets.isError && <p role="alert">Market data unavailable: {markets.error.message}</p>}
   {markets.data && <><p className={styles.note}>Snapshot {date(markets.data.fetchedAt)} · {markets.data.stale ? "Stale" : "Current"} · Limited to markets returned by the connected sources, not the full universe.</p>{markets.data.error && <p role="status" className={styles.warning}>Some source data is unavailable: {markets.data.error}</p>}{rows.length === 0 && <p>No markets were returned in this snapshot.</p>}</>}
   {selected && <><div className={styles.controls}><label>Market<select value={`${selected.venue}:${selected.id}`} onChange={event => { setSelectedKey(event.target.value); setOutcomeIndex(0); }}>{rows.map(m => <option key={`${m.venue}:${m.id}`} value={`${m.venue}:${m.id}`}>{m.venueName} · {m.question}</option>)}</select></label><label>Outcome<select value={outcomeIndex} onChange={event => setOutcomeIndex(Number(event.target.value))}>{selected.outcomes.map((outcome, index) => <option value={index} key={`${outcome.name}:${index}`}>{outcome.name}</option>)}</select></label></div>
    <p className={styles.note}>{selected.venueName} · {selected.active && !selected.closed ? "Open" : "Closed or inactive"} · Observed {date(selected.observedAt)} · Source {source?.error ? "unavailable or cached" : source?.stale ? "stale" : source ? "current" : "status unavailable"}</p>
    <div className={styles.metrics}><div><span>Outcome probability</span><strong>{probability(selectedOutcome?.probability)}</strong></div><div><span>24h volume</span><strong>{money(selected.volume24h)}</strong></div><div><span>Reported liquidity</span><strong>{money(selected.liquidity)}</strong></div><div><span>Bid / ask spread</span><strong>{bidAskSpread === null ? "Unavailable" : `${(bidAskSpread * 100).toFixed(2)}¢`}</strong></div></div>
    <p className={styles.note}>PREDICT liquidity is a modeled pool value; Polymarket liquidity is venue-reported. They are not directly comparable. Volume and order-book fields are unavailable where the venue does not publish them.</p>
    <div className={styles.historyHeader}><div><h3>Historical observations</h3><p className={styles.note}>Venue-provided outcome prices; missing history is not inferred.</p></div><label>Window<select value={interval} onChange={event => setInterval(event.target.value)}><option value="1d">1 day</option><option value="1w">1 week</option><option value="1m">1 month</option><option value="max">All available</option></select></label></div>
    {!selectedOutcome ? <p>No outcome is available for this market.</p> : history.isPending ? <p role="status">Loading history…</p> : history.isError ? <p role="status">History unavailable: {history.error.message}</p> : history.data?.error ? <p role="status">History unavailable: {history.data.error}</p> : !history.data?.points.length ? <p>No observations returned for this window.</p> : <><p className={styles.note}>{history.data.points.length} observations · fetched {date(history.data.fetchedAt)} · showing the latest 10</p><div className={styles.tableWrap}><table><thead><tr><th scope="col">Observed</th><th scope="col">Outcome price</th></tr></thead><tbody>{history.data.points.slice(-10).reverse().map((point, index) => <tr key={`${point.timestamp}:${index}`}><td>{date(point.timestamp)}</td><td>{probability(point.price)}</td></tr>)}</tbody></table></div></>}
    <Link className="text-link" href={`/markets/${selected.venue}/${encodeURIComponent(selected.id)}`}>View market details →</Link>
   </>}
  </section>
 </main>;
}
