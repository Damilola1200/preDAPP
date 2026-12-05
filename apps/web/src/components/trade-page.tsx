"use client";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { apiBaseUrl } from "@/lib/api-url";

type Outcome = { name: string; probability: number | null; bids: { price: number; size: number }[]; asks: { price: number; size: number }[]; bookLevelsObservedAt: string | null };
type Market = { id: string; question: string; venueName: string; outcomes: Outcome[] };
type Snapshot = { markets: Market[] };
type Quote = { outcome: string; side: "BUY" | "SELL"; requestedShares: number; filledShares: number; remainingShares: number; complete: boolean; status: string; stale: boolean; asOf: string | null; bestPrice: number | null; averagePrice: number | null; slippagePerShare: number | null; slippagePercent: number | null; grossVenueAmount: number; feeStatus: string; estimatedVenueFee: number | null; estimatedVenueTotal: number | null; networkCost: number | null; allInComplete: boolean; executable: boolean; notice: string };
const api = apiBaseUrl;
const money = (value: number | null) => value === null ? "Unavailable" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(value);

export function TradePage() {
 const [marketId, setMarketId] = useState(""); const [outcomeIndex, setOutcomeIndex] = useState(0); const [side, setSide] = useState<"BUY" | "SELL">("BUY"); const [shares, setShares] = useState("10");
 const marketsQuery = useQuery({ queryKey: ["trade-markets", "polymarket"], queryFn: async () => { const response = await fetch(`${api}/api/v1/markets?venue=polymarket`); if (!response.ok) throw new Error("Live market data is unavailable."); return response.json() as Promise<Snapshot>; }, staleTime: 15_000, refetchInterval: 30_000 });
 const markets = marketsQuery.data?.markets ?? [];
 const selectedMarket = useMemo(() => markets.find(m => m.id === marketId) ?? markets[0], [markets, marketId]);
 const selectedIndex = selectedMarket ? Math.min(outcomeIndex, Math.max(0, selectedMarket.outcomes.length - 1)) : 0;
 const selectedOutcome = selectedMarket?.outcomes[selectedIndex];
 const numericShares = Number(shares);
 const sharesValid = Number.isFinite(numericShares) && numericShares > 0 && numericShares <= 100000;
 const topPrice = selectedOutcome ? (side === "BUY" ? selectedOutcome.asks[0]?.price : selectedOutcome.bids[0]?.price) : undefined;
 const quoteMutation = useMutation({ mutationFn: async () => {
   if (!selectedMarket) throw new Error("Select a live market first.");
   if (!sharesValid) throw new Error("Enter a share amount greater than zero and no more than 100,000.");
   const response = await fetch(`${api}/api/v1/markets/polymarket/${encodeURIComponent(selectedMarket.id)}/quote`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ outcomeIndex: selectedIndex, side, shares: numericShares }) });
   const result = await response.json(); if (!response.ok) throw new Error(result.message ?? `Quote request failed (${response.status}).`); return result as Quote;
 } });
 const resetQuote = () => quoteMutation.reset();

 return <main className="main trade-experience">
   <div className="trade-intro"><div><p className="eyebrow">NORTHSTAR · TRADE DESK</p><h1 className="title">Plan a trade</h1><p className="sub">Choose a market, select an outcome, set your size and review the order-book estimate.</p></div><span className="trade-mode-pill"><span /> Simulation mode</span></div>
   <div className="trade-warning"><b>Read-only simulation</b><span>Northstar can estimate order-book execution, but it cannot place or cancel Polymarket orders. No real-money trade will be submitted here.</span></div>
   <div className="trade-layout">
     <section className="panel trade-builder">
       <div className="trade-step"><span>1</span><div><b>Choose a market</b><small>Pick the event you want to evaluate</small></div></div>
       {marketsQuery.isPending && <div className="empty-row">Loading live markets…</div>}
       {marketsQuery.isError && <div className="empty-row source-badge error">{marketsQuery.error.message}</div>}
       {!marketsQuery.isPending && !marketsQuery.isError && markets.length === 0 && <div className="empty-row">No live markets are currently available.</div>}
       {selectedMarket && <label className="trade-field">Market<select value={selectedMarket.id} onChange={event => { setMarketId(event.target.value); setOutcomeIndex(0); resetQuote(); }}>{markets.map(m => <option key={m.id} value={m.id}>{m.question}</option>)}</select></label>}
       {selectedMarket && <>
         <div className="trade-divider" />
         <div className="trade-step"><span>2</span><div><b>Choose your outcome</b><small>Select the result you want to price</small></div></div>
         <div className="trade-outcome-options">{selectedMarket.outcomes.map((outcome, index) => <button type="button" key={`${outcome.name}:${index}`} className={selectedIndex === index ? "trade-outcome-option selected" : "trade-outcome-option"} onClick={() => { setOutcomeIndex(index); resetQuote(); }}><span>{outcome.name}</span><b>{outcome.probability === null ? "—" : `${(outcome.probability * 100).toFixed(1)}%`}</b><small>Market probability</small></button>)}</div>
         <div className="trade-divider" />
         <div className="trade-step"><span>3</span><div><b>Set your trade size</b><small>Choose a side and enter the number of shares</small></div></div>
         <div className="trade-side-switch"><button type="button" className={side === "BUY" ? "active buy" : ""} onClick={() => { setSide("BUY"); resetQuote(); }}>Buy</button><button type="button" className={side === "SELL" ? "active sell" : ""} onClick={() => { setSide("SELL"); resetQuote(); }}>Sell</button></div>
         <label className="trade-field">Number of shares<input type="number" min="0.000001" max="100000" step="any" inputMode="decimal" value={shares} onChange={event => { setShares(event.target.value); resetQuote(); }} aria-describedby="shares-help" /></label>
         <div className="trade-size-presets">{["5","10","25","50","100"].map(value => <button type="button" key={value} className={shares === value ? "active" : ""} onClick={() => { setShares(value); resetQuote(); }}>{value}</button>)}</div>
         <p id="shares-help" className="trade-helper">Enter a value from 0.000001 to 100,000 shares. This is a simulation size, not an order.</p>
         <div className="trade-market-snapshot"><div><span>Venue</span><b>{selectedMarket.venueName}</b></div><div><span>Best {side === "BUY" ? "ask" : "bid"}</span><b>{topPrice === undefined ? "Unavailable" : `${(topPrice * 100).toFixed(2)}¢`}</b></div><div><span>Order book updated</span><b>{selectedOutcome?.bookLevelsObservedAt ? new Date(selectedOutcome.bookLevelsObservedAt).toLocaleTimeString() : "Unavailable"}</b></div></div>
         <button className="simulate-button trade-review-button" disabled={!selectedMarket || !selectedOutcome || !sharesValid || quoteMutation.isPending || marketsQuery.isPending} onClick={() => quoteMutation.mutate()}>{quoteMutation.isPending ? "Preparing estimate…" : "Review trade estimate"}<span>→</span></button>
         <p className="trade-helper">Next: Northstar reads the visible order book and shows estimated fill, price impact and fees where available.</p>
       </>}
     </section>
     <aside className="trade-summary-column">
       <section className="panel trade-summary-card"><div className="trade-summary-heading"><div><p className="eyebrow">YOUR TRADE</p><h2>Order summary</h2></div><span className="trade-summary-icon">↗</span></div>
         <div className="trade-summary-line"><span>Market</span><b>{selectedMarket ? selectedMarket.question : "Choose a market"}</b></div>
         <div className="trade-summary-line"><span>Outcome</span><b>{selectedOutcome?.name ?? "—"}</b></div>
         <div className="trade-summary-line"><span>Action</span><b className={side === "BUY" ? "trade-buy-text" : "trade-sell-text"}>{side}</b></div>
         <div className="trade-summary-line"><span>Size</span><b>{sharesValid ? `${numericShares.toLocaleString()} shares` : "Enter a valid size"}</b></div>
         <div className="trade-summary-callout"><b>What happens next?</b><p>Review a simulated estimate before deciding what to do elsewhere. This screen does not connect to a live order-submission flow.</p></div>
       </section>
       <section className="trade-guidance"><b>Understanding the price</b><p>Prices are shown in cents. A 60¢ probability proxy means the market currently prices that outcome at around 60% — it is not a guarantee.</p></section>
     </aside>
   </div>
   {quoteMutation.isError && <section className="panel quote-result trade-quote-error"><span className="source-badge error">ESTIMATE UNAVAILABLE</span><p>{quoteMutation.error.message}</p></section>}
   {quoteMutation.data && <section className="panel quote-result trade-execution-preview"><div className="panel-head"><div><p className="eyebrow">STEP 4 · REVIEW</p><h2 className="panel-title">Execution estimate</h2><div className="panel-note">Polymarket · {quoteMutation.data.status.toUpperCase()} · {quoteMutation.data.stale ? "Stale order book" : "Fresh order book"}</div></div><span className="source-badge mock">SIMULATED ONLY</span></div>
     <div className="quote-metrics"><div><span>Requested / filled</span><b>{quoteMutation.data.requestedShares} / {quoteMutation.data.filledShares} shares</b></div><div><span>Average price</span><b>{quoteMutation.data.averagePrice === null ? "Unavailable" : `${(quoteMutation.data.averagePrice * 100).toFixed(2)}¢`}</b></div><div><span>Gross venue amount</span><b>{money(quoteMutation.data.grossVenueAmount)}</b></div><div><span>Estimated venue fee</span><b>{quoteMutation.data.feeStatus === "unknown" ? "Unknown" : money(quoteMutation.data.estimatedVenueFee)}</b></div><div><span>Estimated venue total</span><b>{money(quoteMutation.data.estimatedVenueTotal)}</b></div><div><span>Slippage vs. top price</span><b>{quoteMutation.data.slippagePercent === null ? "Unavailable" : `${(quoteMutation.data.slippagePercent * 100).toFixed(3)}%`}</b></div><div><span>Network cost</span><b>Unavailable</b></div><div><span>Venue</span><b>Polymarket only</b></div></div>
     {!quoteMutation.data.complete && <p className="detail-copy">Insufficient displayed depth for the full requested size. Remaining shares: {quoteMutation.data.remainingShares}.</p>}
     <p className="detail-copy">{quoteMutation.data.notice} All-in cost is incomplete because network/execution costs are unavailable. This estimate is not guaranteed and cannot be submitted from Northstar.</p>
     <div className="trade-preview-footer"><span>Estimate only · No wallet signature or order submission</span><button className="retry-button" onClick={() => { quoteMutation.reset(); }}>Adjust trade</button></div>
   </section>}
 </main>;
}
