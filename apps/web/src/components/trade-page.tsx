"use client";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { apiBaseUrl } from "@/lib/api-url";
import { estimateSharesForBudget } from "@/lib/trade-quote-estimate";
import { selectMarketById } from "@/lib/market-selection";

type Outcome = { name: string; probability: number | null; bids: { price: number; size: number }[]; asks: { price: number; size: number }[]; bookLevelsObservedAt: string | null };
type Market = { id: string; question: string; venueName: string; outcomes: Outcome[] };
type Snapshot = { markets: Market[] };
type Quote = { outcome: string; side: "BUY" | "SELL"; requestedShares: number; filledShares: number; remainingShares: number; complete: boolean; status: string; stale: boolean; asOf: string | null; bestPrice: number | null; averagePrice: number | null; slippagePerShare: number | null; slippagePercent: number | null; grossVenueAmount: number; feeStatus: string; estimatedVenueFee: number | null; estimatedVenueTotal: number | null; networkCost: number | null; allInComplete: boolean; executable: boolean; notice: string };
const api = apiBaseUrl;
const money = (value: number | null) => value === null ? "Data unavailable" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(value);

export function TradePage() {
 const searchParams = useSearchParams();
 const requestedMarket = searchParams.get("venue") === "polymarket" ? searchParams.get("market") : null;
 const [marketId, setMarketId] = useState(requestedMarket ? requestedMarket.slice(0, 257) : ""); const [outcomeIndex, setOutcomeIndex] = useState(0); const [side, setSide] = useState<"BUY" | "SELL">("BUY"); const [tradeAmount, setTradeAmount] = useState("10");
 const marketsQuery = useQuery({ queryKey: ["trade-markets", "polymarket"], queryFn: async () => { const response = await fetch(`${api}/api/v1/markets?venue=polymarket`); if (!response.ok) throw new Error("Live market data is unavailable."); return response.json() as Promise<Snapshot>; }, staleTime: 15_000, refetchInterval: 30_000 });
 const markets = marketsQuery.data?.markets ?? [];
 const selectedMarket = useMemo(() => selectMarketById(markets, marketId, market => market.id), [markets, marketId]);
 const selectedIndex = selectedMarket ? Math.min(outcomeIndex, Math.max(0, selectedMarket.outcomes.length - 1)) : 0;
 const selectedOutcome = selectedMarket?.outcomes[selectedIndex];
 const numericTradeAmount = Number(tradeAmount);
 const sharesValid = Number.isFinite(numericTradeAmount) && numericTradeAmount > 0 && numericTradeAmount <= 100000;
 const budgetEstimate = useMemo(() => estimateSharesForBudget(
   side === "BUY" && sharesValid ? selectedOutcome?.asks ?? [] : [],
   side === "BUY" && sharesValid ? numericTradeAmount : 0,
 ), [selectedOutcome, side, sharesValid, numericTradeAmount]);
 const numericShares = side === "BUY" ? budgetEstimate.shares : numericTradeAmount;
 const quoteSharesValid = Number.isFinite(numericShares) && numericShares > 0 && numericShares <= 100000;
 const visibleDepth = selectedOutcome ? (side === "BUY" ? selectedOutcome.asks : selectedOutcome.bids).reduce((total, level) => total + level.size, 0) : 0;
 const topPrice = selectedOutcome ? (side === "BUY" ? selectedOutcome.asks[0]?.price : selectedOutcome.bids[0]?.price) : undefined;
 const quoteMutation = useMutation({ mutationFn: async () => {
   if (!selectedMarket) throw new Error("Select a live market first.");
   if (!quoteSharesValid) throw new Error(side === "BUY" ? "No usable live ask depth is available for this budget." : "Enter a share amount greater than zero and no more than 100,000.");
   const response = await fetch(`${api}/api/v1/markets/polymarket/${encodeURIComponent(selectedMarket.id)}/quote`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ outcomeIndex: selectedIndex, side, shares: numericShares }) });
   const result = await response.json(); if (!response.ok) throw new Error(result.message ?? `Quote request failed (${response.status}).`); return result as Quote;
 } });
 const resetQuote = () => quoteMutation.reset();
 const applyPreset = (value: string) => { setTradeAmount(value); resetQuote(); };

 return <main className="main trade-experience">
   <div className="trade-intro"><div><p className="eyebrow">NORTHSTAR · TRADE DESK</p><h1 className="title">Plan a trade</h1><p className="sub">Compare read-only Polymarket order-book planning with the separate PREDICT Devnet integration below.</p></div><span className="trade-mode-pill"><span /> Read-only · Simulation only</span></div>
   <section className="trade-system-intro" aria-labelledby="polymarket-heading"><div><p className="eyebrow">SYSTEM A · POLYMARKET</p><h2 id="polymarket-heading">Order-book data &amp; read-only execution planning</h2></div><span className="source-badge mock">NO ORDER SUBMISSION</span></section>
   <div className="trade-warning"><b>Read-only · Simulation only</b><span>Northstar estimates fills from public Polymarket order-book data. It cannot place or cancel Polymarket orders, and no wallet signature or real-money trade occurs in this flow.</span></div>
   <div className="trade-layout">
     <section className="panel trade-builder">
       <div className="trade-step"><span>1</span><div><b>Choose a market</b><small>Pick a live event to evaluate</small></div></div>
       {marketsQuery.isPending && <div className="empty-row" role="status">Loading live markets…</div>}
       {marketsQuery.isError && <div className="empty-row source-badge error" role="alert">{marketsQuery.error.message}<button type="button" className="retry-button" onClick={() => marketsQuery.refetch()} disabled={marketsQuery.isFetching}>Retry markets</button></div>}
       {!marketsQuery.isPending && !marketsQuery.isError && markets.length === 0 && <div className="empty-row">No live markets are currently available.</div>}
       {markets.length > 0 && <label className="trade-field">Market<select value={selectedMarket?.id ?? ""} onChange={event => { setMarketId(event.target.value); setOutcomeIndex(0); resetQuote(); }}>{!selectedMarket && <option value="" disabled>Selected market unavailable — choose another</option>}{markets.map(m => <option key={m.id} value={m.id}>{m.question}</option>)}</select></label>}
       {marketId && !selectedMarket && !marketsQuery.isPending && <p className="market-warning" role="status">The selected Polymarket market is unavailable in this snapshot. Choose another market to continue.</p>}
       {selectedMarket && <>
         <div className="trade-divider" />
         <div className="trade-step"><span>2</span><div><b>Select an outcome</b><small>Choose a visible outcome price to plan a BUY</small></div></div>
         <div className="trade-outcome-options">{selectedMarket.outcomes.map((outcome, index) => <button type="button" key={`${outcome.name}:${index}`} className={side === "BUY" && selectedIndex === index ? "trade-outcome-option selected" : "trade-outcome-option"} aria-pressed={side === "BUY" && selectedIndex === index} onClick={() => { setOutcomeIndex(index); setSide("BUY"); resetQuote(); }}><span>BUY {outcome.name.toUpperCase()}</span><b>{outcome.probability === null ? "Data unavailable" : `${(outcome.probability * 100).toFixed(1)}%`}</b><small><InfoTerm label="YES/NO probability" description="The venue-reported outcome probability. It is a market price signal, not a guarantee." /></small></button>)}</div>
         <div className="trade-divider" />
         <div className="trade-step"><span>3</span><div><b>Set your trade size</b><small>Enter a budget to BUY or shares to SELL</small></div></div>
         <div className="trade-side-switch" aria-label="Read-only planning side"><button type="button" className={side === "BUY" ? "active buy" : ""} aria-pressed={side === "BUY"} onClick={() => { setSide("BUY"); resetQuote(); }}>Buy</button><button type="button" className={side === "SELL" ? "active sell" : ""} aria-pressed={side === "SELL"} onClick={() => { setSide("SELL"); resetQuote(); }}>Sell</button></div>
         <label className="trade-field">{side === "BUY" ? "Investment amount (USD)" : "Number of shares to sell"}<input type="number" min={side === "BUY" ? "0.01" : "0.000001"} max="100000" step="any" inputMode="decimal" value={tradeAmount} onChange={event => { setTradeAmount(event.target.value); resetQuote(); }} aria-describedby="trade-amount-help" /></label>
         <div className="trade-size-presets">{["5","10","25","50","100"].map(value => <button type="button" key={value} className={tradeAmount === value ? "active" : ""} onClick={() => applyPreset(value)}>{side === "BUY" ? `$${value}` : value}</button>)}</div>
         <p id="trade-amount-help" className="trade-helper">{side === "BUY" ? "Estimated shares use the visible ask levels and exclude fees. The server refreshes the order book for the estimate; this is not an order." : "Enter a value from 0.000001 to 100,000 shares. This is a simulation size, not an order."}</p>
         {side === "BUY" && <p className="trade-budget-estimate"><InfoTerm label="Shares estimate" description="Calculated by walking the live ask levels with your entered budget. Venue fees are not deducted here." /> <b>{quoteSharesValid ? `${numericShares.toLocaleString(undefined, { maximumFractionDigits: 6 })} shares` : "Data unavailable — no visible ask depth"}</b>{budgetEstimate.unspent > 0.000001 && <span className="trade-budget-unspent">Visible asks leave {money(budgetEstimate.unspent)} of the budget unpriced.</span>}</p>}
         <div className="trade-market-snapshot"><div><span>Venue</span><b>{selectedMarket.venueName}</b></div><div><span>Best {side === "BUY" ? "ask" : "bid"}</span><b>{topPrice === undefined ? "Data unavailable" : `${(topPrice * 100).toFixed(2)}¢`}</b></div><div><span>Visible {side === "BUY" ? "ask" : "bid"} depth</span><b>{visibleDepth > 0 ? `${visibleDepth.toLocaleString()} shares` : "Data unavailable"}</b></div><div><span>Order book updated</span><b>{selectedOutcome?.bookLevelsObservedAt ? new Date(selectedOutcome.bookLevelsObservedAt).toLocaleTimeString() : "Data unavailable"}</b></div></div>
         <button className="simulate-button trade-review-button" disabled={!selectedMarket || !selectedOutcome || !quoteSharesValid || quoteMutation.isPending || marketsQuery.isPending} onClick={() => quoteMutation.mutate()}>{quoteMutation.isPending ? "Preparing read-only estimate…" : "Review simulated estimate"}<span aria-hidden="true">→</span></button>
         <p className="trade-helper">The quote endpoint refreshes public order-book data. It never submits an order.</p>
       </>}
     </section>
     <aside className="trade-summary-column">
       <section className="panel trade-summary-card"><div className="trade-summary-heading"><div><p className="eyebrow">READ-ONLY PLAN</p><h2>Order-book summary</h2></div><span className="trade-summary-icon" aria-hidden="true">↗</span></div>
         <div className="trade-summary-line"><span>Market</span><b>{selectedMarket ? selectedMarket.question : "Choose a market"}</b></div>
         <div className="trade-summary-line"><span>Outcome</span><b>{selectedOutcome?.name ?? "Data unavailable"}</b></div>
         <div className="trade-summary-line"><span>Action</span><b className={side === "BUY" ? "trade-buy-text" : "trade-sell-text"}>{side}</b></div>
         <div className="trade-summary-line"><span>{side === "BUY" ? "Budget" : "Requested shares"}</span><b>{sharesValid ? side === "BUY" ? money(numericTradeAmount) : `${numericTradeAmount.toLocaleString()} shares` : "Enter a valid amount"}</b></div>
         <div className="trade-summary-line"><span>Estimate status</span><b>Simulation only · not executable here</b></div>
         <div className="trade-summary-callout"><b>What happens next?</b><p>This screen reads public market data and displays an estimate only. It does not connect to a Polymarket order-submission flow.</p></div>
       </section>
       <section className="trade-guidance"><b>Price terminology</b><p>Probability is an implied market price, not certainty. Entry price is the estimated average fill price from visible levels; it can change before any action elsewhere.</p></section>
     </aside>
   </div>
   {quoteMutation.isError && <section className="panel quote-result trade-quote-error" role="alert"><span className="source-badge error">ESTIMATE UNAVAILABLE</span><p>{quoteMutation.error.message}</p><button className="retry-button" onClick={() => quoteMutation.mutate()}>Retry estimate</button></section>}
   {quoteMutation.data && <section className="panel quote-result trade-execution-preview" aria-live="polite"><div className="panel-head"><div><p className="eyebrow">STEP 4 · READ-ONLY REVIEW</p><h2 className="panel-title">Order-book estimate</h2><div className="panel-note">Polymarket · {quoteMutation.data.status.toUpperCase()} · {quoteMutation.data.stale ? "Stale order book" : "Fresh order book"}</div></div><span className="source-badge mock">SIMULATION ONLY</span></div>
     <div className="quote-metrics trade-estimate-grid">
       <Estimate label="Estimated shares" description="The quote's requested and filled shares based on refreshed displayed order-book levels.">{quoteMutation.data.requestedShares.toLocaleString()} requested · {quoteMutation.data.filledShares.toLocaleString()} filled</Estimate>
       <Estimate label="Entry price" description="Estimated average price per filled share from the refreshed order book.">{quoteMutation.data.averagePrice === null ? "Data unavailable" : `${(quoteMutation.data.averagePrice * 100).toFixed(2)}¢ per share`}</Estimate>
       <Estimate label="Estimated payout" description="A payout requires verified settlement terms; this quote endpoint returns order-book execution estimates only.">Data unavailable — settlement terms not returned</Estimate>
       <Estimate label="Potential profit / loss" description="Profit or loss needs a verified payout amount and complete costs; neither is guaranteed by this read-only quote.">Data unavailable — payout terms are not included</Estimate>
       <Estimate label="Estimated fees" description="Fees are sourced from the quote response. Unknown fees are not treated as zero.">{quoteMutation.data.feeStatus === "unknown" ? "Data unavailable — venue fee schedule unknown" : money(quoteMutation.data.estimatedVenueFee)}</Estimate>
       <Estimate label="Price impact" description="This quote compares its average fill price to the best available order-book price.">{quoteMutation.data.slippagePerShare === null ? "Data unavailable" : `${(quoteMutation.data.slippagePerShare * 100).toFixed(3)}¢ per share`}</Estimate>
       <Estimate label="Slippage" description="The quote's estimated average-price difference versus its best visible price; it can change as the order book updates.">{quoteMutation.data.slippagePercent === null ? "Data unavailable" : `${(quoteMutation.data.slippagePercent * 100).toFixed(3)}%`}</Estimate>
       <Estimate label="Liquidity" description="Available shares shown at the refreshed order-book levels for this outcome.">{quoteMutation.data.complete ? "Visible depth covers this estimate" : `${quoteMutation.data.filledShares.toLocaleString()} shares filled · ${quoteMutation.data.remainingShares.toLocaleString()} unfilled`}</Estimate>
       <Estimate label="Estimated venue cost" description="Venue total from the quote response. Network and execution costs are not supplied.">{money(quoteMutation.data.estimatedVenueTotal)}</Estimate>
       <Estimate label="Network costs" description="The order-book planning flow does not submit a transaction and does not return network costs.">Data unavailable — read-only venue quote</Estimate>
     </div>
     {(quoteMutation.data.stale || !quoteMutation.data.complete || quoteMutation.data.status === "unavailable") && <p className="trade-liquidity-warning" role="status"><b>Liquidity / freshness warning</b> {quoteMutation.data.stale ? "The returned order book is stale or has no observed timestamp. " : ""}{!quoteMutation.data.complete ? `Displayed depth did not cover the full request; ${quoteMutation.data.remainingShares.toLocaleString()} shares remain unfilled. ` : ""}{quoteMutation.data.status === "unavailable" ? "The venue did not provide usable book levels." : ""}</p>}
     <p className="detail-copy">{quoteMutation.data.notice} All-in costs are incomplete because network and execution costs are unavailable. This estimate cannot be submitted from Northstar.</p>
     <div className="trade-preview-footer"><span>Read-only estimate · No wallet signature or order submission</span><button className="retry-button" onClick={() => { quoteMutation.reset(); }}>Adjust plan</button></div>
   </section>}
 </main>;
}

function InfoTerm({ label, description }: { label: string; description: string }) {
 return <span className="trade-info-term">{label} <abbr title={description} aria-label={`${label}: ${description}`} tabIndex={0}>?</abbr></span>;
}

function Estimate({ label, description, children }: { label: string; description: string; children: React.ReactNode }) {
 return <div><InfoTerm label={label} description={description} /><b>{children}</b></div>;
}
