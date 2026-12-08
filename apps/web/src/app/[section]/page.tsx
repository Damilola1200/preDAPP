import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { MarketsPage } from "@/components/markets-page";
import { TradePage } from "@/components/trade-page";
import { PortfolioPage } from "@/components/portfolio-page";
import { PredictPmAmmConsole } from "@/components/predict-pm-amm-console";
import { PredictTradingPanel } from "@/components/predict-trading-panel";
import { OpportunitiesPage } from "@/components/opportunities-page";
import { SettingsPage } from "@/components/settings-page";
import { PhaseFiveMarketAnalytics } from "@/components/phase-five-market-analytics";
import { PhaseFivePoolAnalytics } from "@/components/phase-five-pool-analytics";
const sections: Record<string, { title: string; description: string }> = {
 markets: { title: "Markets", description: "Unified market discovery will be added in Step 2." },
 trade: { title: "Trade", description: "Quote simulation and supported execution are planned for Step 3." },
 "arbitrage-opportunities": { title: "Arbitrage Opportunities", description: "Conservative cross-venue comparison with executable opportunities gated off." },
 portfolio: { title: "Portfolio", description: "Reconciled positions and portfolio accounting are planned for Step 3." },
 analytics: { title: "Analytics", description: "PREDICT Devnet pool and session probability analytics." },
 liquidity: { title: "Liquidity", description: "PREDICT Devnet liquidity positions, deposits, withdrawals, and claims." },
 "developers-api": { title: "Developers / API", description: "API documentation is available at /api/docs when the backend is running." },
 settings: { title: "Settings", description: "Manage browser-local account and trading preferences." },
};
export function generateStaticParams() { return Object.keys(sections).map(section => ({ section })); }
export default async function SectionPage({ params }: { params: Promise<{ section: string }> }) {
 const { section } = await params; if (section === 'markets') return <MarketsPage />; if (section === 'trade') return <><Suspense fallback={<div className="empty-row">Loading trade planner…</div>}><TradePage /></Suspense><section className="trade-system-intro trade-system-b" aria-labelledby="predict-system-heading"><div><p className="eyebrow">SYSTEM B · SOLANA DEVNET</p><h2 id="predict-system-heading">PREDICT PM-AMM integration</h2><p>PREDICT trades are wallet-signed on Solana Devnet only. Polymarket remains read-only; execution is unsupported.</p></div><span className="source-badge mock">DEVNET ONLY</span></section><Suspense fallback={<div className="empty-row">Loading Devnet trade controls…</div>}><PredictTradingPanel /></Suspense></>; if (section === 'portfolio') return <PortfolioPage />; if (section === 'liquidity') return <><Suspense fallback={<div className="empty-row">Loading Devnet controls…</div>}><PredictPmAmmConsole mode="liquidity" /></Suspense><PhaseFivePoolAnalytics /></>; if (section === 'analytics') return <><PhaseFiveMarketAnalytics /><Suspense fallback={<div className="empty-row">Loading Devnet analytics…</div>}><PredictPmAmmConsole mode="analytics" /></Suspense></>; if (section === 'arbitrage-opportunities') return <OpportunitiesPage />; if (section === 'settings') return <SettingsPage />; const content = sections[section]; if (!content) notFound();
 return <main className="main"><p className="eyebrow">WORKSPACE</p><h1 className="title">{content.title}</h1><section className="panel" style={{marginTop:24,padding:24}}><span className="demo-tag">FOUNDATION PLACEHOLDER</span><p className="sub" style={{marginTop:16}}>{content.description}</p><Link className="text-link" href="/">← Back to Explore</Link></section></main>;
}
