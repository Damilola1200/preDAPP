"use client";
import { useQuery } from "@tanstack/react-query";
import { apiBaseUrl } from "@/lib/api-url";

// type Report = { availabilityReasons?: string[]; sources: { venueName: string; stale: boolean; error: string | null }[]; notice: string };
type Side = { venue: string; marketId: string; question: string; probability: number | null };
type Comparison = { left: Side; right: Side; classification: string; confidence: number; probabilityGap: number | null; note: string };
type Report = { availabilityReasons?: string[]; sources: { venueName: string; stale: boolean; error: string | null }[]; notice: string; comparisons?: Comparison[] };
const pct = (value: number | null) => value === null ? "n/a" : `${(value * 100).toFixed(1)}%`;
const api = apiBaseUrl;

export function OpportunitiesPage() {
 const report = useQuery({ queryKey: ["opportunities"], queryFn: async () => { const response = await fetch(`${api}/api/v1/markets/opportunities`); if (!response.ok) throw new Error(`Opportunity service returned HTTP ${response.status}`); return response.json() as Promise<Report>; }, staleTime: 30_000, refetchInterval: 30_000 });
 const data = report.data;
 return <main className="main"><p className="eyebrow">CROSS-VENUE MARKET COMPARISON</p><h1 className="title">Cross-venue comparisons</h1><p className="sub">Data unavailable. Similar market wording does not establish equivalent outcomes or settlement.</p>
   <div className="trade-warning"><b>Comparisons and executable opportunities are disabled</b><span>PREDICT uses Devnet test assets; these cannot be compared to real-money markets. Cross-venue orders would not be atomic.</span></div>
   <section className="panel opportunity-list"><div className="panel-head"><div><h2 className="panel-title">Why comparisons are unavailable</h2><div className="panel-note">No price gaps or opportunity claims are displayed.</div></div><button className="retry-button" onClick={() => void report.refetch()}>Refresh</button></div>
     <ul>{(data?.availabilityReasons ?? ['Reviewed outcome mappings and comparable economic environments are not available.']).map(reason => <li key={reason}>{reason}</li>)}</ul>
     {report.isPending && <p role="status">Checking source availability…</p>}
     {report.isError && <p role="status">Source status unavailable: {report.error.message}</p>}
   </section>
   {data?.comparisons && data.comparisons.length > 0 && <section className="panel opportunity-list"><div className="panel-head"><div><h2 className="panel-title">Lookalike market pairs (informational)</h2><div className="panel-note">Yes-probabilities side by side. Unreviewed, not equivalent, not executable, and not arbitrage.</div></div></div><ul>{data.comparisons.map(c => <li key={`${c.left.venue}:${c.left.marketId}:${c.right.venue}:${c.right.marketId}`}><b>{c.left.venue}</b> {c.left.question} · Yes {pct(c.left.probability)} <br /><b>{c.right.venue}</b> {c.right.question} · Yes {pct(c.right.probability)} <br />Gap {pct(c.probabilityGap)} · {c.classification} · {c.note}</li>)}</ul></section>}
   {data && <><p className="panel-note opportunity-freshness">{data.sources.map(source => `${source.venueName}: ${source.error ?? (source.stale ? "stale" : "no error reported")}`).join(" · ")}</p><p className="detail-copy">{data.notice}</p></>}
 </main>;
}
