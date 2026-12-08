"use client";

import { AnchorProvider, type Wallet } from "@anchor-lang/core";
import { decodeName, PmAmmClient, PROTOCOL_DAO, solscanTxUrl, type MarketAccount } from "@pm-amm/sdk";
import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddress } from "@solana/spl-token";
import { ComputeBudgetProgram, PublicKey, Transaction } from "@solana/web3.js";
import { useAnchorWallet, useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { WalletConnectButton } from "@/components/wallet-connect-button";
import { apiBaseUrl } from "@/lib/api-url";
import { PREDICT_DEVNET_COLLATERAL_MINT, PREDICT_PROGRAM_ID } from "@/lib/predict-constants";
import { minimumOutputFromSimulation, predictMarketMetrics } from "@/lib/predict-pm-amm";
import { matchesReviewedSwap, parseVerifiedSwap, predictTradeErrorMessage, swapDirection, type ParsedSwapTransaction, type TradeAction, type TradeOutcome, type VerifiedSwapRecord } from "@/lib/predict-trading";

export type MarketRow = { publicKey: PublicKey; account: MarketAccount };
type RpcHealth = { network: "devnet" | "mainnet"; configured: boolean; devnetVerified?: boolean; transactionRelayEnabled?: boolean; http: string; websocket: string };
type SwapQuote = { market: string; outcome: TradeOutcome; action: TradeAction; amountRaw: number; outputRaw: number; minimumOutputRaw: number; protocolFeeRaw: number; networkFeeLamports: number | null; price: number; slippageBps: number; createdAt: number };
type Receipt = { label: string; status: "pending" | "confirmed" | "failed"; signature: string | null; message: string; quote: SwapQuote; verified?: VerifiedSwapRecord | null };

const api = apiBaseUrl;
const programId = new PublicKey(PREDICT_PROGRAM_ID);
const collateralMint = new PublicKey(PREDICT_DEVNET_COLLATERAL_MINT);
const MAX_ACTION_AMOUNT = 100;
const QUOTE_LIFETIME_MS = 15_000;
const money = (raw: number | bigint | null | undefined) => raw == null || !Number.isFinite(Number(raw)) ? "Unavailable" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(Number(raw) / 1_000_000);
const tokenAmount = (data: Uint8Array | string[]) => {
  const bytes = data instanceof Uint8Array ? data : Uint8Array.from(atob(data[0] ?? ""), character => character.charCodeAt(0));
  if (bytes.byteLength < 72) throw new Error("Devnet returned incomplete token-account data.");
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getBigUint64(64, true);
};
const accountName = (account: MarketAccount) => decodeName(account.name).trim() || `PREDICT #${account.marketId.toString()}`;

async function fetchRecentSwaps(connection: ReturnType<typeof useConnection>["connection"], owner: PublicKey): Promise<VerifiedSwapRecord[]> {
  const signatures = await connection.getSignaturesForAddress(owner, { limit: 25 }, "confirmed");
  const records: VerifiedSwapRecord[] = [];
  for (let start = 0; start < signatures.length; start += 5) {
    const page = signatures.slice(start, start + 5);
    const transactions = await Promise.all(page.map(async item => {
      try {
        return { item, transaction: await connection.getParsedTransaction(item.signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }) };
      } catch {
        return { item, transaction: null };
      }
    }));
    for (const { item, transaction } of transactions) {
      if (!transaction) continue;
      const record = parseVerifiedSwap(transaction as unknown as ParsedSwapTransaction, item.signature, PREDICT_PROGRAM_ID, item.err);
      if (record) records.push(record);
    }
  }
  return records;
}

function rawFromAccountInfo(info: Awaited<ReturnType<ReturnType<typeof useConnection>["connection"]["getAccountInfo"]>>) {
  if (!info) return 0n;
  return tokenAmount(info.data);
}

export function PredictTradingPanel() {
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();
  const anchorWallet = useAnchorWallet();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const requestedMarket = searchParams.get("venue") === "predict" ? searchParams.get("market") : null;
  const [marketAddress, setMarketAddress] = useState(requestedMarket ? requestedMarket.slice(0, 257) : "");
  const [outcome, setOutcome] = useState<TradeOutcome>("yes");
  const [action, setAction] = useState<TradeAction>("BUY");
  const [amount, setAmount] = useState("5");
  const [slippageBps, setSlippageBps] = useState("100");
  const [maxSpend, setMaxSpend] = useState("25");
  const [paused, setPaused] = useState(true);
  const [clockNow, setClockNow] = useState(Date.now());
  const [quote, setQuote] = useState<SwapQuote | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [quoteBusy, setQuoteBusy] = useState(false);
  const [sendBusy, setSendBusy] = useState(false);

  const health = useQuery({ queryKey: ["solana-rpc-health"], queryFn: async () => {
    const response = await fetch(`${api}/api/v1/solana/rpc/health`);
    if (!response.ok) throw new Error("Solana RPC health is unavailable.");
    return response.json() as Promise<RpcHealth>;
  }, refetchInterval: 30_000, retry: false });
  const networkReady = Boolean(health.data?.configured && health.data.network === "devnet" && health.data.devnetVerified);
  const transactionReady = Boolean(networkReady && health.data?.transactionRelayEnabled && publicKey && anchorWallet && !paused);
  const client = useMemo(() => {
    if (!networkReady || !anchorWallet) return null;
    const provider = new AnchorProvider(connection, anchorWallet as Wallet, { commitment: "confirmed", preflightCommitment: "confirmed" });
    return PmAmmClient.fromProvider(provider, programId, collateralMint, { commitment: "confirmed" });
  }, [connection, anchorWallet, networkReady]);
  const markets = useQuery({ queryKey: ["predict-trade-markets"], enabled: Boolean(networkReady), queryFn: async () => {
    const readClient = PmAmmClient.readOnly(connection, programId, collateralMint, { commitment: "confirmed" });
    return await readClient.fetchAllMarkets(443) as MarketRow[];
  }, refetchInterval: () => typeof document !== "undefined" && document.hidden ? false : 30_000, staleTime: 20_000, retry: 1 });
  const rows = markets.data ?? [];
  const selected = rows.find(row => row.publicKey.toBase58() === marketAddress) ?? (marketAddress ? undefined : rows[0]);
  const selectedId = selected?.publicKey.toBase58() ?? "";
  const metrics = selected ? predictMarketMetrics(selected.account) : null;
  const numericAmount = Number(amount);
  const numericMaxSpend = Number(maxSpend);
  const amountRaw = Number.isFinite(numericAmount) ? Math.floor(numericAmount * 1_000_000) : 0;
  const amountValid = Number.isFinite(numericAmount) && numericAmount > 0 && numericAmount <= MAX_ACTION_AMOUNT && (action === "SELL" || (Number.isFinite(numericMaxSpend) && numericMaxSpend >= 0.1 && numericMaxSpend <= MAX_ACTION_AMOUNT && numericAmount <= numericMaxSpend));
  const quoteCurrent = Boolean(quote && quote.market === selectedId && quote.outcome === outcome && quote.action === action && quote.amountRaw === amountRaw && quote.slippageBps === Number(slippageBps) && clockNow - quote.createdAt < QUOTE_LIFETIME_MS);

  // CHANGED: swaps were paused by default, so the confirm button stayed disabled until the user found the checkbox.
  // useEffect(() => { setPaused(window.localStorage.getItem("predict-devnet-paused") !== "false"); }, []);
  // Devnet-only test collateral: start unpaused unless the user explicitly paused swaps before.
  useEffect(() => { setPaused(window.localStorage.getItem("predict-devnet-paused") === "true"); }, []);
  useEffect(() => { const timer = window.setInterval(() => setClockNow(Date.now()), 1_000); return () => window.clearInterval(timer); }, []);
  useEffect(() => { setQuote(null); }, [selectedId, outcome, action, amount, slippageBps]);

  async function prepareQuote() {
    if (!anchorWallet || !client || !selected || !amountValid || Number(slippageBps) > 300 || !metrics?.isOpen) return;
    setQuoteBusy(true);
    setQuote(null);
    setNotice("Simulating the exact PREDICT Devnet swap. No transaction is submitted during this step.");
    try {
      const fresh = await client.fetchMarket(selected.publicKey);
      if (!fresh || fresh.resolved || fresh.endTs.toNumber() <= Math.floor(Date.now() / 1000)) throw new Error("Market is closed or expired. Select an open market.");
      const result = await simulateSwap(client, connection, { publicKey: selected.publicKey, account: fresh }, outcome, action, amountRaw, anchorWallet.publicKey);
      const minimumOutputRaw = minimumOutputFromSimulation(result.outputRaw, Number(slippageBps));
      if (minimumOutputRaw === null) throw new Error("Devnet did not return a safe positive output for this trade.");
      const normalizedInput = action === "BUY" ? amountRaw : amountRaw;
      const price = action === "BUY" ? normalizedInput / result.outputRaw : result.outputRaw / normalizedInput;
      setQuote({ market: selectedId, outcome, action, amountRaw: normalizedInput, outputRaw: result.outputRaw, minimumOutputRaw, protocolFeeRaw: result.protocolFeeRaw, networkFeeLamports: result.networkFeeLamports, price, slippageBps: Number(slippageBps), createdAt: Date.now() });
      setNotice("Simulation ready. Review the market, fees, min-output limit, and payout before confirming in your wallet.");
    } catch (error) {
      setNotice(predictTradeErrorMessage(error));
    } finally {
      setQuoteBusy(false);
    }
  }

  async function sendSwap(reviewed: SwapQuote) {
    if (!client || !anchorWallet || !publicKey || !selected || !quoteCurrent || !transactionReady) return;
    setSendBusy(true);
    setNotice(null);
    setReceipt({ label: `${reviewed.action} ${reviewed.outcome.toUpperCase()}`, status: "pending", signature: null, message: "Awaiting wallet approval.", quote: reviewed });
    let signature: string | null = null;
    try {
      const fresh = await client.fetchMarket(selected.publicKey);
      if (!fresh || fresh.resolved || fresh.endTs.toNumber() <= Math.floor(Date.now() / 1000)) throw new Error("Market expired or resolved. Refresh the quote before signing.");
      if (Date.now() - reviewed.createdAt >= QUOTE_LIFETIME_MS) throw new Error("Quote expired. Prepare a fresh quote before signing.");
      const current = await simulateSwap(client, connection, { publicKey: selected.publicKey, account: fresh }, reviewed.outcome, reviewed.action, reviewed.amountRaw, publicKey);
      if (current.outputRaw < reviewed.minimumOutputRaw) throw new Error("Slippage limit exceeded. Refresh the quote before signing.");
      const ixs = await buildSwapInstructions(client, connection, { publicKey: selected.publicKey, account: fresh }, reviewed.outcome, reviewed.action, reviewed.amountRaw, reviewed.minimumOutputRaw, publicKey);
      const latest = await connection.getLatestBlockhash("confirmed");
      const transaction = new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }), ...ixs);
      transaction.feePayer = publicKey;
      transaction.recentBlockhash = latest.blockhash;
      signature = await sendTransaction(transaction, connection, { preflightCommitment: "confirmed", maxRetries: 3 });
      setReceipt(currentReceipt => currentReceipt ? { ...currentReceipt, signature, message: "Transaction submitted to Solana Devnet; awaiting confirmation." } : currentReceipt);
      const confirmation = await connection.confirmTransaction({ signature, blockhash: latest.blockhash, lastValidBlockHeight: latest.lastValidBlockHeight }, "confirmed");
      if (confirmation.value.err) throw new Error("Solana confirmed the transaction as failed.");
      const status = await connection.getSignatureStatuses([signature], { searchTransactionHistory: true });
      const confirmedStatus = status.value[0];
      if (!confirmedStatus || confirmedStatus.err || !["confirmed", "finalized"].includes(confirmedStatus.confirmationStatus ?? "")) {
        setReceipt(currentReceipt => currentReceipt ? { ...currentReceipt, status: "pending", message: "The transaction was submitted, but the RPC has not yet returned a confirmed status. Check the signature before retrying." } : currentReceipt);
        return;
      }
      const confirmedTransaction = await connection.getParsedTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
      if (!confirmedTransaction || confirmedTransaction.meta?.err) {
        setReceipt(currentReceipt => currentReceipt ? { ...currentReceipt, status: "pending", message: "Signature status is confirmed, but transaction details are not yet available from the RPC." } : currentReceipt);
        return;
      }
      const verified = parseVerifiedSwap(confirmedTransaction as unknown as ParsedSwapTransaction, signature, PREDICT_PROGRAM_ID);
      if (!verified || verified.status !== "confirmed" || !matchesReviewedSwap(verified, reviewed)) throw new Error("Confirmed transaction did not match the reviewed PREDICT market, direction, amount, and minimum output.");
      setReceipt(currentReceipt => currentReceipt ? { ...currentReceipt, status: "confirmed", verified, message: "Confirmed on Solana Devnet. Receipt details below are read from the confirmed transaction." } : currentReceipt);
      setQuote(null);
      setNotice(null);
      await Promise.all([markets.refetch(), queryClient.invalidateQueries({ queryKey: ["predict-verified-swaps", publicKey.toBase58()] }), queryClient.invalidateQueries({ queryKey: ["predict-portfolio"] })]);
    } catch (error) {
      const message = predictTradeErrorMessage(error);
      if (signature) {
        try {
          const status = await connection.getSignatureStatuses([signature], { searchTransactionHistory: true });
          const onChain = status.value[0];
          if (onChain?.err) {
            setReceipt(currentReceipt => currentReceipt ? { ...currentReceipt, status: "failed", message: "Solana confirmed this transaction as failed. No trade was executed." } : currentReceipt);
          } else if (onChain?.confirmationStatus === "confirmed" || onChain?.confirmationStatus === "finalized") {
            setReceipt(currentReceipt => currentReceipt ? { ...currentReceipt, status: "pending", message: "Confirmation was returned, but transaction details could not be verified. Check the on-chain signature." } : currentReceipt);
          } else {
            setReceipt(currentReceipt => currentReceipt ? { ...currentReceipt, status: "pending", message: `${message} The signature was submitted; verify it before attempting another swap.` } : currentReceipt);
          }
        } catch {
          setReceipt(currentReceipt => currentReceipt ? { ...currentReceipt, status: "pending", message: "RPC status is unavailable after submission. This transaction may still confirm; check its signature before retrying." } : currentReceipt);
        }
      } else {
        setReceipt(currentReceipt => currentReceipt ? { ...currentReceipt, status: "failed", message } : currentReceipt);
      }
    } finally {
      setSendBusy(false);
    }
  }

  async function refreshReceiptStatus() {
    if (!receipt?.signature) return;
    try {
      const status = await connection.getSignatureStatuses([receipt.signature], { searchTransactionHistory: true });
      const value = status.value[0];
      if (!value) { setReceipt({ ...receipt, status: "pending", message: "No confirmed status is available yet. The transaction has not been marked successful." }); return; }
      if (value.err) { setReceipt({ ...receipt, status: "failed", message: "Solana confirmed this transaction as failed. No trade was executed." }); return; }
      if (value.confirmationStatus === "confirmed" || value.confirmationStatus === "finalized") {
        const tx = await connection.getParsedTransaction(receipt.signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
        const verified = tx ? parseVerifiedSwap(tx as unknown as ParsedSwapTransaction, receipt.signature, PREDICT_PROGRAM_ID) : null;
        if (verified?.status === "confirmed" && matchesReviewedSwap(verified, receipt.quote)) setReceipt({ ...receipt, status: "confirmed", verified, message: "Confirmed on Solana Devnet. Receipt details are linked to the on-chain transaction." });
      }
    } catch {
      setReceipt({ ...receipt, status: "pending", message: "Devnet RPC could not refresh the status. The transaction remains unconfirmed in this screen." });
    }
  }

  const selectedName = selected ? accountName(selected.account) : "Select a PREDICT market";
  const receiptMarket = receipt ? rows.find(row => row.publicKey.toBase58() === receipt.quote.market) : undefined;
  const receiptMarketName = receiptMarket ? accountName(receiptMarket.account) : receipt?.quote.market ?? selectedName;
  const expectedOutput = quote ? Number(quote.outputRaw) / 1_000_000 : 0;
  const receivedLabel = quote?.action === "BUY" ? `${expectedOutput.toFixed(6)} ${quote.outcome.toUpperCase()} tokens` : `${money(quote?.outputRaw)} mUSDC`;
  const expectedPayout = quote?.action === "BUY" ? money(quote.outputRaw) : "Not applicable after selling; this exits the position";

  return <section className="predict-trading-panel" aria-labelledby="predict-trading-heading">
    <div className="trade-system-intro trade-system-b"><div><p className="eyebrow">SUPPORTED EXECUTION · SOLANA DEVNET</p><h2 id="predict-trading-heading">PREDICT PM-AMM swap desk</h2><p>Real wallet-signed YES/NO swaps through the official SDK and Devnet program. No Mainnet or real-money route.</p></div><span className="source-badge live">DEVNET ONLY</span></div>
    <div className="predict-risk-banner"><b>Protocol and network limits</b><span>PREDICT documents centralized resolution, a single-key upgrade authority, and no independent audit. Trades use mock mUSDC on Devnet only; the fee estimate and output come from an unsigned on-chain simulation and can change before confirmation.</span></div>
    <section className="panel predict-control" aria-label="Devnet connection and controls">
      <div><h3 className="panel-title">Wallet, cluster, and trade gate</h3><div className="panel-note">Wallet signatures are required for every transaction. Mainnet execution is not available here.</div></div>
      <div className="predict-control-row"><WalletConnectButton /><label className="predict-pause"><input type="checkbox" checked={paused} onChange={event => { setPaused(event.target.checked); window.localStorage.setItem("predict-devnet-paused", event.target.checked ? "true" : "false"); }} /> Emergency stop: pause swaps</label><span className={`source-badge ${networkReady ? "live" : health.isPending ? "mock" : "error"}`}>{health.data?.network ?? "RPC"} · {networkReady ? "DEVNET VERIFIED" : health.isPending ? "CHECKING RPC" : "DEVNET NOT READY"}</span><span className={`source-badge ${transactionReady ? "live" : "mock"}`}>{transactionReady ? "SWAPS ENABLED" : "SWAPS PAUSED"}</span></div>
      {health.data && <p className="panel-note">HTTP {health.data.http} · WebSocket {health.data.websocket} · signed Devnet relay {health.data.transactionRelayEnabled ? "enabled" : "disabled"}</p>}
      {health.isError && <p className="market-warning" role="alert">{health.error.message}</p>}
      {!networkReady && <p className="market-warning" role="status">Configure the backend Devnet HTTP and WebSocket endpoints. The RPC must pass genesis-hash verification before PREDICT data or trades are enabled.</p>}
      <div className="predict-risk-limits"><label>Maximum BUY spend in mUSDC<input type="number" min="0.1" max={MAX_ACTION_AMOUNT} step="0.1" value={maxSpend} onChange={event => setMaxSpend(event.target.value)} /></label><span>Trade amount cap: {MAX_ACTION_AMOUNT} mUSDC or outcome tokens · slippage cap: 3% · quote expires in 15 seconds.</span></div>
    </section>
    <div className="predict-swap-grid">
      <section className="panel predict-swap-form" aria-label="PREDICT swap details">
        <div className="trade-step"><span>1</span><div><b>Choose a market</b><small>Markets and pool state are fetched from verified Devnet accounts</small></div></div>
        {markets.isPending && <div className="empty-row" role="status">Reading PREDICT markets from Devnet…</div>}
        {markets.isError && <div className="empty-row" role="alert">Market accounts are unavailable. <button type="button" className="retry-button" onClick={() => void markets.refetch()}>Retry</button></div>}
        {markets.data?.length === 0 && <div className="empty-row">No current PREDICT Devnet markets were found.</div>}
        {rows.length > 0 && <label className="predict-field">Market<select value={selectedId} onChange={event => setMarketAddress(event.target.value)}>{rows.map(row => <option key={row.publicKey.toBase58()} value={row.publicKey.toBase58()}>{accountName(row.account)}</option>)}</select></label>}
        <div className="trade-divider" />
        <div className="trade-step"><span>2</span><div><b>Set the trade</b><small>BUY uses mUSDC; SELL uses your outcome tokens</small></div></div>
        <div className="trade-side-switch" aria-label="Trade action"><button type="button" className={action === "BUY" ? "active buy" : ""} aria-pressed={action === "BUY"} onClick={() => setAction("BUY")}>Buy</button><button type="button" className={action === "SELL" ? "active sell" : ""} aria-pressed={action === "SELL"} onClick={() => setAction("SELL")}>Sell</button></div>
        <div className="predict-form-row"><label className="predict-field">Outcome<select value={outcome} onChange={event => setOutcome(event.target.value as TradeOutcome)}><option value="yes">YES</option><option value="no">NO</option></select></label><label className="predict-field">{action === "BUY" ? "mUSDC input" : `${outcome.toUpperCase()} tokens to sell`}<input type="number" min="0.01" max={MAX_ACTION_AMOUNT} step="0.01" value={amount} onChange={event => setAmount(event.target.value)} /></label><label className="predict-field">Slippage<select value={slippageBps} onChange={event => setSlippageBps(event.target.value)}><option value="50">0.5%</option><option value="100">1%</option><option value="200">2%</option><option value="300">3%</option></select></label></div>
        <div className="trade-size-presets">{["1", "5", "10", "25"].map(value => <button type="button" key={value} className={amount === value ? "active" : ""} onClick={() => setAmount(value)}>{action === "BUY" ? `${value} mUSDC` : `${value} tokens`}</button>)}</div>
        <p className="trade-helper">{action === "BUY" ? "The mUSDC spend cap applies to each BUY. Your wallet also needs Devnet SOL for network fees and token-account rent." : "SELL requires enough YES/NO tokens in the connected wallet. Proceeds are returned as Devnet mUSDC."}</p>
        {selected && metrics && <div className="predict-chain-liquidity"><div><span>YES reserve · modeled current state</span><b>{metrics.reserveYes.toFixed(4)}</b></div><div><span>NO reserve · modeled current state</span><b>{metrics.reserveNo.toFixed(4)}</b></div><div><span>Pool value · model estimate</span><b>{money(Math.round((metrics.liquidityValue ?? 0) * 1_000_000))}</b></div><div><span>Market state</span><b>{selected.account.resolved ? "Resolved" : metrics.isOpen ? "Open" : "Expired"}</b></div></div>}
        <button type="button" className="simulate-button predict-quote-action" disabled={!anchorWallet || !client || !selected || !metrics?.isOpen || !amountValid || Number(slippageBps) > 300 || quoteBusy || markets.isFetching || Boolean(receipt?.status === "pending" && receipt.signature)} onClick={() => void prepareQuote()}>{quoteBusy ? "Simulating Devnet swap…" : "Get exact Devnet quote"}</button>
        {notice && <p className="predict-trade-notice" role="status">{notice}</p>}
      </section>
      <aside className="panel predict-trade-summary" aria-label="Trade quote summary">
        <p className="eyebrow">ON-CHAIN LIQUIDITY · PREDICT</p><h3>Trade summary</h3>
        <div className="trade-summary-line"><span>Market</span><b>{selectedName}</b></div>
        <div className="trade-summary-line"><span>Outcome</span><b>{outcome.toUpperCase()}</b></div>
        <div className="trade-summary-line"><span>Action</span><b>{action}</b></div>
        <div className="trade-summary-line"><span>Amount</span><b>{action === "BUY" ? money(amountRaw) : `${Number.isFinite(numericAmount) ? numericAmount.toFixed(6) : "0"} ${outcome.toUpperCase()}`}</b></div>
        <div className="trade-summary-line"><span>Execution support</span><b>PREDICT Devnet only</b></div>
        <div className="trade-summary-callout"><b>Polymarket execution unsupported</b><p>Polymarket public order-book data is read-only in this app. Its official API is not used to submit orders. No Polymarket trades are simulated as completed.</p></div>
      </aside>
    </div>
    {quote && <section className="panel predict-confirmation" aria-labelledby="predict-confirmation-heading" aria-live="polite">
      <div className="panel-head"><div><p className="eyebrow">STEP 3 · CONFIRM BEFORE SIGNING</p><h3 id="predict-confirmation-heading" className="panel-title">Review PREDICT Devnet trade</h3><p className="panel-note">Simulation only until the wallet signs and Solana confirms the transaction.</p></div><span className="source-badge mock">QUOTE · {quoteCurrent ? `${Math.max(0, Math.ceil((QUOTE_LIFETIME_MS - (clockNow - quote.createdAt)) / 1000))}S LEFT` : "EXPIRED"}</span></div>
      <dl className="predict-confirmation-grid"><div><dt>Market</dt><dd>{selectedName}</dd></div><div><dt>Outcome / action</dt><dd>{quote.action} {quote.outcome.toUpperCase()}</dd></div><div><dt>{quote.action === "BUY" ? "mUSDC input" : "Tokens sold"}</dt><dd>{quote.action === "BUY" ? money(quote.amountRaw) : `${(quote.amountRaw / 1_000_000).toFixed(6)} ${quote.outcome.toUpperCase()}`}</dd></div><div><dt>Simulated output</dt><dd>{receivedLabel}</dd></div><div><dt>Average price</dt><dd>{money(Math.round(quote.price * 1_000_000))} per {quote.action === "BUY" ? "token" : "token sold"}</dd></div><div><dt>PREDICT protocol fee</dt><dd>{money(quote.protocolFeeRaw)} mUSDC · verified from simulation</dd></div><div><dt>Solana network fee</dt><dd>{quote.networkFeeLamports == null ? "Unavailable" : `${(quote.networkFeeLamports / 1_000_000_000).toFixed(6)} SOL (estimate)`}</dd></div><div><dt>Minimum output</dt><dd>{quote.action === "BUY" ? `${(quote.minimumOutputRaw / 1_000_000).toFixed(6)} ${quote.outcome.toUpperCase()}` : money(quote.minimumOutputRaw)}</dd></div><div><dt>Expected payout if outcome wins</dt><dd>{expectedPayout}</dd></div></dl>
      <p className="predict-trade-notice">The price, output, protocol fee, and network fee are estimates from the current unsigned Devnet simulation. A winning YES/NO token redeems for 1 mUSDC only after market resolution, according to protocol rules.</p>
      <div className="predict-confirmation-actions"><button type="button" className="retry-button" onClick={() => setQuote(null)}>Edit quote</button><button type="button" className="simulate-button" disabled={!transactionReady || !quoteCurrent || sendBusy || markets.isFetching || Boolean(receipt?.status === "pending" && receipt.signature)} onClick={() => void sendSwap(quote)}>{sendBusy ? "Waiting for wallet / confirmation…" : "Confirm and sign in wallet"}</button></div>
      {/* {!transactionReady && <p className="market-warning" role="status">Connect a wallet, verify Devnet, enable the Devnet relay, and unpause swaps before signing.</p>} */}
      {!transactionReady && <p className="market-warning" role="status">Cannot sign yet: {[!publicKey || !anchorWallet ? "connect a wallet" : null, !networkReady ? "the API has not verified a Devnet RPC (check SOLANA_RPC_URL / SOLANA_WS_URL on the API)" : null, networkReady && !health.data?.transactionRelayEnabled ? "the API relay is off (set SOLANA_DEVNET_TRANSACTIONS=true on the API)" : null, paused ? "swaps are paused (untick Emergency stop)" : null].filter(Boolean).join("; ")}.</p>}
    </section>}
    {receipt && <section className={`panel predict-receipt ${receipt.status}`} aria-labelledby="predict-receipt-heading" aria-live="polite"><div className="panel-head"><div><p className="eyebrow">EXECUTION RECEIPT · DEVNET</p><h3 id="predict-receipt-heading" className="panel-title">{receipt.status === "confirmed" ? "Trade confirmed on-chain" : receipt.status === "failed" ? "Trade failed" : "Trade pending confirmation"}</h3><p className="panel-note">{receipt.message}</p></div><span className={`source-badge ${receipt.status === "confirmed" ? "live" : receipt.status === "failed" ? "error" : "mock"}`}>{receipt.status.toUpperCase()}</span></div>
      {receipt.signature && <div className="predict-receipt-signature"><span>Solana transaction signature</span><code>{receipt.signature}</code><a href={solscanTxUrl(receipt.signature, "devnet")} target="_blank" rel="noreferrer">Open on Solscan Devnet ↗</a></div>}
      <dl className="predict-confirmation-grid"><div><dt>Market</dt><dd>{receiptMarketName}</dd></div><div><dt>Action</dt><dd>{receipt.label}</dd></div><div><dt>On-chain input</dt><dd>{receipt.verified ? receipt.quote.action === "BUY" ? money(receipt.verified.amountInRaw) : `${(Number(receipt.verified.amountInRaw) / 1_000_000).toFixed(6)} ${receipt.quote.outcome.toUpperCase()}` : receipt.quote.action === "BUY" ? money(receipt.quote.amountRaw) : `${(receipt.quote.amountRaw / 1_000_000).toFixed(6)} ${receipt.quote.outcome.toUpperCase()}`}</dd></div><div><dt>On-chain output</dt><dd>{receipt.verified ? receipt.quote.action === "BUY" ? `${(Number(receipt.verified.outputRaw) / 1_000_000).toFixed(6)} ${receipt.quote.outcome.toUpperCase()}` : money(receipt.verified.outputRaw) : receipt.quote.action === "BUY" ? `${(receipt.quote.outputRaw / 1_000_000).toFixed(6)} ${receipt.quote.outcome.toUpperCase()}` : money(receipt.quote.outputRaw)}</dd></div><div><dt>Verified protocol fee</dt><dd>{receipt.verified ? `${money(receipt.verified.protocolFeeRaw)} mUSDC` : "Pending confirmation"}</dd></div><div><dt>Verified network fee</dt><dd>{receipt.verified ? `${receipt.verified.networkFeeLamports.toLocaleString()} lamports` : "Pending confirmation"}</dd></div></dl>
      {receipt.signature && receipt.status === "pending" && <button type="button" className="retry-button" onClick={() => void refreshReceiptStatus()}>Refresh transaction status</button>}
      {receipt.status === "confirmed" && <p className="panel-note">Success is shown only after Devnet reports a confirmed signature and the transaction contains a verified PREDICT swap instruction.</p>}
    </section>}
    <PredictVerifiedTradeHistory owner={publicKey} networkReady={networkReady} rows={rows} />
  </section>;
}

export function PredictVerifiedTradeHistory({ owner, networkReady, rows = [] }: { owner: PublicKey | null; networkReady: boolean; rows?: MarketRow[] }) {
  const { connection } = useConnection();
  const history = useQuery({ queryKey: ["predict-verified-swaps", owner?.toBase58()], enabled: Boolean(owner && networkReady), queryFn: () => fetchRecentSwaps(connection, owner!), refetchInterval: 60_000, staleTime: 30_000, retry: 1 });
  const nameForMarket = (market: string) => {
    const row = rows.find(item => item.publicKey.toBase58() === market);
    return row ? accountName(row.account) : market;
  };
  return <section id="predict-history" className="panel predict-history" aria-labelledby="predict-history-heading"><div className="panel-head"><div><h3 id="predict-history-heading" className="panel-title">Verified PREDICT trade history</h3><p className="panel-note">Wallet signatures matched to Devnet transactions that invoke the PREDICT swap instruction; failed attempts are marked separately.</p></div><button type="button" className="retry-button" disabled={!owner || history.isFetching} onClick={() => void history.refetch()}>Refresh</button></div>
    {!owner ? <div className="empty-row">Connect a wallet to read its Devnet swap history.</div> : !networkReady ? <div className="empty-row" role="status">Verified Devnet RPC required before reading transaction history.</div> : history.isPending ? <div className="empty-row" role="status">Checking wallet transactions on confirmed Devnet commitment…</div> : history.isError ? <div className="empty-row" role="alert">History could not be verified from Devnet. {history.error.message}</div> : history.data.length === 0 ? <div className="empty-row">No PREDICT swap transactions were found in the latest wallet signatures.</div> : <div className="predict-history-list">{history.data.map(item => <article className="predict-history-row" key={item.signature}><div><b>{item.direction === "usdcToYes" ? "BUY YES" : item.direction === "usdcToNo" ? "BUY NO" : item.direction === "yesToUsdc" ? "SELL YES" : "SELL NO"}</b><span>{nameForMarket(item.market)}</span><small>{item.blockTime ? new Date(item.blockTime * 1000).toLocaleString() : "Timestamp unavailable"}</small></div><div><b>{item.status === "failed" ? "No fill" : `${formatRawUnits(item.outputRaw)} ${item.direction === "usdcToYes" ? "YES" : item.direction === "usdcToNo" ? "NO" : "mUSDC"} output`}</b><span>Input {formatRawUnits(item.amountInRaw)} {item.direction === "usdcToYes" || item.direction === "usdcToNo" ? "mUSDC" : item.direction === "yesToUsdc" ? "YES" : "NO"} · protocol fee {formatRawUnits(item.protocolFeeRaw)} mUSDC · network fee {item.networkFeeLamports.toLocaleString()} lamports</span><span className={`source-badge ${item.status === "confirmed" ? "live" : "error"}`}>{item.status.toUpperCase()}</span></div><a href={solscanTxUrl(item.signature, "devnet")} target="_blank" rel="noreferrer">Solscan Devnet ↗</a></article>)}</div>}
  </section>;
}

function formatRawUnits(raw: bigint) {
  const negative = raw < 0n;
  const absolute = negative ? -raw : raw;
  const whole = absolute / 1_000_000n;
  const fraction = (absolute % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole.toLocaleString()}${fraction ? `.${fraction}` : ""}`;
}

async function buildSwapInstructions(client: PmAmmClient, connection: ReturnType<typeof useConnection>["connection"], market: MarketRow, outcome: TradeOutcome, action: TradeAction, amountRaw: number, minimumOutputRaw: number, payer: PublicKey) {
  const { accounts, instructions } = await buildSwapContext(client, connection, market, payer);
  const ix = await client.ix.swap({ signer: payer, market: market.publicKey, direction: swapDirection(action, outcome), amountIn: amountRaw, minOutput: minimumOutputRaw, creatorAuthority: market.account.authority, collateralMint });
  return [...instructions, ix];
}

async function simulateSwap(client: PmAmmClient, connection: ReturnType<typeof useConnection>["connection"], market: MarketRow, outcome: TradeOutcome, action: TradeAction, amountRaw: number, payer: PublicKey) {
  const { accounts, instructions } = await buildSwapContext(client, connection, market, payer);
  const collateralAta = accounts[0]!.address;
  const outcomeAta = outcome === "yes" ? accounts[1]!.address : accounts[2]!.address;
  const inputAta = action === "BUY" ? collateralAta : outcomeAta;
  const outputAta = action === "BUY" ? outcomeAta : collateralAta;
  const inputInfo = action === "BUY" ? accounts[0]!.info : outcome === "yes" ? accounts[1]!.info : accounts[2]!.info;
  if (rawFromAccountInfo(inputInfo) < BigInt(amountRaw)) throw new Error(action === "BUY" ? "Insufficient mUSDC balance for this BUY." : `Insufficient ${outcome.toUpperCase()} token balance for this SELL.`);
  const beforeOutputInfo = action === "BUY" ? accounts[outcome === "yes" ? 1 : 2]!.info : accounts[0]!.info;
  const beforeOutput = rawFromAccountInfo(beforeOutputInfo);
  const feeAccounts = [accounts[3]!, ...(accounts[4] ? [accounts[4]] : [])];
  const beforeFees = feeAccounts.map(account => rawFromAccountInfo(account.info));
  const swapIx = await client.ix.swap({ signer: payer, market: market.publicKey, direction: swapDirection(action, outcome), amountIn: amountRaw, minOutput: 0, creatorAuthority: market.account.authority, collateralMint });
  const latest = await connection.getLatestBlockhash("confirmed");
  const transaction = new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }), ...instructions, swapIx);
  transaction.feePayer = payer;
  transaction.recentBlockhash = latest.blockhash;
  const feeForMessage = await connection.getFeeForMessage(transaction.compileMessage(), "confirmed");
  const simulation = await connection.simulateTransaction(transaction, undefined, [outputAta, ...feeAccounts.map(account => account.address)]);
  if (simulation.value.err) throw new Error(simulation.value.logs?.slice(-4).join(" ") || "PREDICT Devnet could not simulate this swap.");
  const simulatedAccounts = simulation.value.accounts ?? [];
  const outputInfo = simulatedAccounts[0];
  if (!outputInfo) throw new Error("Devnet did not return the simulated output token balance.");
  const outputRaw = tokenAmount(outputInfo.data) - beforeOutput;
  if (outputRaw <= 0n || outputRaw > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("Devnet did not simulate a positive, safe swap output.");
  const afterFees = feeAccounts.map((_, index) => simulatedAccounts[index + 1] ? tokenAmount(simulatedAccounts[index + 1]!.data) : beforeFees[index]!);
  const protocolFeeRaw = afterFees.reduce((total, value, index) => total + (value > beforeFees[index]! ? value - beforeFees[index]! : 0n), 0n);
  if (protocolFeeRaw <= 0n) throw new Error("Devnet did not return verifiable PREDICT fee-account changes.");
  return { outputRaw: Number(outputRaw), protocolFeeRaw: Number(protocolFeeRaw), networkFeeLamports: feeForMessage.value };
}

async function buildSwapContext(client: PmAmmClient, connection: ReturnType<typeof useConnection>["connection"], market: MarketRow, payer: PublicKey) {
  const authority = market.account.authority;
  const collateralAta = await getAssociatedTokenAddress(collateralMint, payer);
  const yesAta = await getAssociatedTokenAddress(market.account.yesMint, payer);
  const noAta = await getAssociatedTokenAddress(market.account.noMint, payer);
  const daoAta = await getAssociatedTokenAddress(collateralMint, PROTOCOL_DAO, true);
  const specs = [
    { address: collateralAta, owner: payer, mint: collateralMint },
    { address: yesAta, owner: payer, mint: market.account.yesMint },
    { address: noAta, owner: payer, mint: market.account.noMint },
    { address: daoAta, owner: PROTOCOL_DAO, mint: collateralMint },
    ...(!authority.equals(payer) ? [{ address: await getAssociatedTokenAddress(collateralMint, authority, true), owner: authority, mint: collateralMint }] : []),
  ];
  const accounts = await Promise.all(specs.map(async spec => ({ ...spec, info: await connection.getAccountInfo(spec.address, "confirmed") })));
  const instructions = accounts.filter(account => !account.info).map(account => createAssociatedTokenAccountIdempotentInstruction(payer, account.address, account.owner, account.mint));
  return { accounts, instructions };
}
