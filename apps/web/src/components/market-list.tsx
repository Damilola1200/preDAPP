"use client";
import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiBaseUrl } from "@/lib/api-url";
import { filterMarkets, isSnapshot, spread, type Snapshot } from "@/lib/market-discovery";

const subscribeOnline = (callback: () => void) => { window.addEventListener("online", callback); window.addEventListener("offline", callback); return () => { window.removeEventListener("online", callback); window.removeEventListener("offline", callback); }; };
const onlineSnapshot = () => navigator.onLine;
const serverSnapshot = () => true;
const money = (value: number | null | undefined) => typeof value !== "number" || !Number.isFinite(value) ? "Data unavailable" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: value > 1_000_000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(value);
const probability = (value: number | null | undefined) => typeof value !== "number" || !Number.isFinite(value) ? "Data unavailable" : `${(value * 100).toFixed(1)}%`;
const date = (value: string | null | undefined) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString() : "Data unavailable";

export function MarketList({ compact = true }: { compact?: boolean }) {
 const [query, setQuery] = useState("");
 const [category, setCategory] = useState("all");
 const [venue, setVenue] = useState("all");
 const [status, setStatus] = useState("all");
 const [minVolume, setMinVolume] = useState("");
 const [minLiquidity, setMinLiquidity] = useState("");
 const [sort, setSort] = useState("volume");
 const online = useSyncExternalStore(subscribeOnline, onlineSnapshot, serverSnapshot);
 useEffect(() => { const handle = (event: Event) => setQuery((event as CustomEvent<string>).detail); window.addEventListener("market-search", handle); return () => window.removeEventListener("market-search", handle); }, []);
 const live = useQuery({ queryKey: ["markets", venue], networkMode: "always", retry: false, queryFn: async (): Promise<Snapshot> => {
  const params = new URLSearchParams({ venue, includeClosed: "true" });
  const response = await fetch(`${apiBaseUrl}/api/v1/markets?${params}`, { signal: AbortSignal.timeout(25_000) });
  if (!response.ok) throw new Error(`Market API returned HTTP ${response.status}.`);
  const data: unknown = await response.json();
  if (!isSnapshot(data)) throw new Error("Market API returned an unexpected response.");
  return data;
 }, refetchInterval: 60_000, staleTime: 30_000 });
 const markets = live.data?.markets ?? [];
 const categories = useMemo(() => [...new Set(markets.flatMap(m => [...(m.category ? [m.category] : []), ...m.tags]))].sort(), [markets]);
 const filtered = useMemo(() => filterMarkets(markets, { query, category, status, minVolume, minLiquidity, sort }), [markets, query, category, status, minVolume, minLiquidity, sort]);
 if (!online && !live.data) return <div className="empty-row" role="status"><span className="source-badge error">OFFLINE</span><p>Your browser is offline. Reconnect and try again.</p><button className="retry-button" onClick={() => void live.refetch()}>Retry</button></div>;
 if (live.isPending) return <div className="empty-row" role="status">Loading public market data…</div>;
 // if (!live.data) return <div className="empty-row" role="alert"><span className="source-badge error">LIVE DATA UNAVAILABLE</span><p>{live.error?.name === "TimeoutError" ? "The market request timed out." : live.error?.message ?? "Could not load the market API."}</p><button className="retry-button" onClick={() => void live.refetch()}>Retry</button></div>;
 if (!live.data) {
  const notConfigured = apiBaseUrl.includes("api-not-configured.invalid");
  const reason = notConfigured ? "NEXT_PUBLIC_API_URL is not set for this deployment, so the site has no API to call. Set it to your Railway API URL and redeploy." : live.error?.name === "TimeoutError" ? "The market request timed out." : live.error instanceof TypeError ? "The browser could not reach the API (network error or CORS: check WEB_ORIGIN on the API matches this site's origin exactly)." : live.error?.message ?? "Could not load the market API.";
  return <div className="empty-row" role="alert"><span className="source-badge error">LIVE DATA UNAVAILABLE</span><p>{reason}</p><button className="retry-button" onClick={() => void live.refetch()}>Retry</button></div>;
 }
 const snapshot = live.data;
 return <>
  <div className="source-line"><span className={`source-badge ${snapshot.stale || !online ? "error" : "live"}`}>{!online ? "OFFLINE · CACHED DATA" : snapshot.stale ? "STALE DATA" : "PUBLIC DATA"} · {snapshot.venueName.toUpperCase()}</span><span className="freshness">Snapshot {date(snapshot.fetchedAt)}</span>{snapshot.sources?.map(source => <span className={`freshness ${source.error ? "market-warning" : ""}`} key={source.venue}>{source.venueName}: {source.error ? `Data unavailable (${source.error})` : source.stale ? "stale" : "current"}</span>)}{(live.isError || snapshot.error || !online) && <button className="retry-button" onClick={() => void live.refetch()}>Retry</button>}</div>
  {snapshot.error && <div className="empty-row" role="status">Some source data is unavailable: {snapshot.error}</div>}
  {!compact && <div className="market-filters">
   <label>Venue <select value={venue} onChange={event => { setVenue(event.target.value); setCategory("all"); }}><option value="all">All venues</option><option value="polymarket">Polymarket</option><option value="predict">PREDICT · Devnet</option></select></label>
   <label>Category <select value={category} onChange={event => setCategory(event.target.value)}><option value="all">All categories</option>{categories.map(value => <option key={value} value={value}>{value}</option>)}</select></label>
   <label>Status <select value={status} onChange={event => setStatus(event.target.value)}><option value="all">All available</option><option value="open">Open</option><option value="closed">Closed or inactive</option></select></label>
   <label>Minimum volume (USD) <input type="number" min="0" step="any" value={minVolume} onChange={event => setMinVolume(event.target.value)} /></label>
   <label>Minimum liquidity (USD) <input type="number" min="0" step="any" value={minLiquidity} onChange={event => setMinLiquidity(event.target.value)} /></label>
   <label>Sort by <select value={sort} onChange={event => setSort(event.target.value)}><option value="volume">Volume</option><option value="liquidity">Liquidity</option><option value="newest">Newest</option><option value="closing">Closing date</option></select></label>
   <span>{filtered.length} in this snapshot · Venue results are limited; unavailable values are excluded from minimum filters and sorted last.</span>
  </div>}
  {filtered.length === 0 ? <div className="empty-row">{snapshot.error && markets.length === 0 ? "Data unavailable. The source did not return markets; retry when it is available." : markets.length === 0 ? "No markets are available in this snapshot." : "No markets match these filters. Try another search or filter."}</div> : filtered.slice(0, compact ? 8 : 100).map(m => {
   const source = snapshot.sources?.find(item => item.venue === m.venue);
   const isStale = !online || !!source?.stale || !!source?.error || Date.now() - Date.parse(m.observedAt) > 120_000;
   const yes = m.outcomes.find(o => o.name.toLowerCase() === "yes");
   const no = m.outcomes.find(o => o.name.toLowerCase() === "no");
   const bookSpread = spread(yes);
   return <article className="market" key={`${m.venue}:${m.id}`}>
    <div className="market-top"><span className="category">{m.tags[0]?.slice(0, 1).toUpperCase() ?? "◈"}</span><div className="market-copy"><Link className="market-title market-anchor" href={`/markets/${m.venue}/${encodeURIComponent(m.id)}`}>{m.question}</Link><div className="market-meta">{m.category ?? (m.tags.slice(0, 2).join(" · ") || "Uncategorized")} · {m.venueName} · {m.active && !m.closed ? "Open" : "Closed or inactive"} · {isStale ? "Stale data" : "Current snapshot"}{m.venueUrl && <> · <a href={m.venueUrl} target="_blank" rel="noreferrer">Original venue ↗</a></>}{m.active && !m.closed && (m.venue === "predict" || m.venue === "polymarket") && <> · <Link href={`/trade?venue=${encodeURIComponent(m.venue)}&market=${encodeURIComponent(m.id)}${m.venue === "predict" ? "#predict-buy" : ""}`}>{m.venue === "predict" ? "Review Devnet buy" : "Plan read-only trade"}</Link></>}</div></div></div>
    <div className="market-row"><span className="volume">Volume {money(m.volume)} · Liquidity {money(m.liquidity)} · YES spread {bookSpread === null ? "Data unavailable" : `${(bookSpread * 100).toFixed(2)}¢`} · Closes {date(m.expiresAt)} · Source updated {date(m.sourceUpdatedAt)}</span><div className="outcomes"><span className="outcome">YES&nbsp; {probability(yes?.probability)}</span><span className="outcome no">NO&nbsp; {probability(no?.probability)}</span></div></div>
   </article>;
  })}
 </>;
}
