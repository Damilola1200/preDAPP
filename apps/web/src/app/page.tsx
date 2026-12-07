import { MarketList } from "@/components/market-list";

function Metric({ label, value, foot }: { label: string; value: string; foot: string }) {
  return <article className="card metric"><div className="metric-label">{label}</div><div className="metric-value">{value}</div><div className="metric-foot">{foot}</div></article>;
}

export default function Home() {
  return <main className="main">
        <div className="page-heading"><div><p className="eyebrow">MARKET OVERVIEW</p><h1 className="title">Good morning, trader</h1><p className="sub">A clearer view of what the world thinks will happen.</p></div><span className="demo-tag"><i className="dot" /> LIVE DATA STATUS</span></div>
        <section className="cards" aria-label="Market summary">
          <Metric label="Markets tracked" value="Data unavailable" foot="The live market feed is currently unavailable." />
          <Metric label="24h volume" value="Data unavailable" foot="No verified volume snapshot is available." />
          <Metric label="Open interest" value="Data unavailable" foot="No verified portfolio aggregation is available." />
          <Metric label="Opportunities" value="Unavailable" foot="Cross-venue comparisons are disabled." />
        </section>
        <section className="content-grid">
          <div className="panel"><div className="panel-head"><div><h2 className="panel-title">Trending markets</h2><div className="panel-note">What people are predicting right now</div></div><a className="text-link" href="/markets">Explore all →</a></div><MarketList /><div className="footer-note">Read-only public market data · Venue availability is shown above</div></div>
          <div style={{ display: "flex", flexDirection: "column", gap: 15 }}>
            <div className="panel"><div className="panel-head"><div><h2 className="panel-title">Market momentum</h2><div className="panel-note">Historical data unavailable</div></div></div><div className="empty-row">A verified historical probability series is not connected to this overview.</div></div>
            <div className="panel"><div className="panel-head"><div><h2 className="panel-title">Cross-venue comparisons</h2><div className="panel-note">Data unavailable</div></div><a className="text-link" href="/arbitrage-opportunities">Learn more →</a></div>
              <div className="empty-row">Comparisons are disabled until market outcomes and economic environments can be verified.</div>
            </div>
          </div>
        </section>
  </main>;
}
