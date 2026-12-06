"use client";

import { decodeName, i80f48ToNumber, PmAmmClient, type MarketAccount } from "@pm-amm/sdk";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useQuery } from "@tanstack/react-query";
import { SolanaRpcStatus } from "@/components/solana-rpc-status";
import { WalletConnectButton } from "@/components/wallet-connect-button";
import { PREDICT_DEVNET_COLLATERAL_MINT, PREDICT_PROGRAM_ID } from "@/lib/predict-constants";
import { predictMarketMetrics } from "@/lib/predict-pm-amm";
import { apiBaseUrl } from "@/lib/api-url";

 type RpcHealth = { network: "devnet" | "mainnet"; configured: boolean; http: string; websocket: string; devnetVerified?: boolean };
 type TokenBalance = { raw: bigint; decimals: number };
 type Position = { key: string; market: string; name: string; side: "YES" | "NO" | "LP"; size: string; currentPrice: string; status: string };
 type PortfolioData = { collateralBalance: string; positions: Position[] };
 type MarketRow = { publicKey: PublicKey; account: MarketAccount };

const api = apiBaseUrl;
const programId = new PublicKey(PREDICT_PROGRAM_ID);
const collateralMint = new PublicKey(PREDICT_DEVNET_COLLATERAL_MINT);
const unavailable = "Data unavailable";

function formattedUnits(raw: bigint, decimals: number, maximumFractionDigits = 6) {
 return new Intl.NumberFormat("en-US", { maximumFractionDigits, minimumFractionDigits: 0 }).format(Number(raw) / 10 ** decimals);
}

function accountName(account: MarketAccount) {
 return decodeName(account.name).trim() || `PREDICT #${account.marketId.toString()}`;
}

async function getTokenBalances(connection: ReturnType<typeof useConnection>["connection"], owner: PublicKey) {
 const response = await connection.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_PROGRAM_ID }, "confirmed");
 const balances = new Map<string, TokenBalance>();
 for (const { account } of response.value) {
  const parsed = account.data.parsed?.info?.tokenAmount;
  if (!parsed?.amount || !Number.isInteger(parsed.decimals)) continue;
  const key = account.data.parsed.info.mint as string;
  const previous = balances.get(key);
  balances.set(key, { raw: (previous?.raw ?? 0n) + BigInt(parsed.amount), decimals: parsed.decimals });
 }
 return balances;
}

function marketStatus(account: MarketAccount) {
 if (account.resolved) return `Resolved · ${account.winningSide === 1 ? "YES" : account.winningSide === 2 ? "NO" : "outcome unavailable"} won`;
 if (account.endTs.toNumber() <= Math.floor(Date.now() / 1000)) return "Ended · unresolved";
 return "Open";
}

export function PortfolioPage() {
 const { connected, publicKey } = useWallet();
 const { connection } = useConnection();
 const health = useQuery({
  queryKey: ["solana-rpc-health"],
  queryFn: async () => {
   const response = await fetch(`${api}/api/v1/solana/rpc/health`);
   if (!response.ok) throw new Error("RPC health unavailable.");
   return response.json() as Promise<RpcHealth>;
  },
  refetchInterval: 30_000,
  retry: false,
 });
 const networkReady = Boolean(health.data?.configured && health.data.network === "devnet" && health.data.devnetVerified);
 const balance = useQuery({
  queryKey: ["solana-balance", publicKey?.toBase58()],
  enabled: connected && Boolean(publicKey) && Boolean(health.data?.configured),
  queryFn: async () => {
   const response = await fetch(`${api}/api/v1/solana/rpc`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getBalance", params: [publicKey!.toBase58(), { commitment: "confirmed" }] }),
   });
   const payload = await response.json();
   if (!response.ok || payload.error || !Number.isFinite(payload.result?.value)) throw new Error("Could not read the Devnet wallet balance.");
   return Number(payload.result.value) / 1_000_000_000;
  },
  refetchInterval: 30_000,
 });
 const portfolio = useQuery({
  queryKey: ["predict-portfolio", publicKey?.toBase58(), health.data?.network],
  enabled: Boolean(connected && publicKey && networkReady),
  queryFn: async (): Promise<PortfolioData> => {
   const client = PmAmmClient.readOnly(connection, programId, collateralMint, { commitment: "confirmed" });
   const [markets, tokenBalances, collateralSupply] = await Promise.all([
    client.fetchAllMarkets(443),
    getTokenBalances(connection, publicKey!),
    connection.getTokenSupply(collateralMint, "confirmed"),
   ]);
   const marketRows = markets as MarketRow[];
   const collateralMints = [...new Set(marketRows.map(row => row.account.collateralMint.toBase58()))];
   const [collateralSupplies, lpPositions] = await Promise.all([
    Promise.all(collateralMints.map(mint => connection.getTokenSupply(new PublicKey(mint), "confirmed"))),
    Promise.all(marketRows.map(row => client.fetchLpPosition(row.publicKey, publicKey!))),
   ]);
   const decimalsByMint = new Map<string, number>();
   collateralMints.forEach((mint, index) => {
    const supply = collateralSupplies[index];
    if (!supply) throw new Error("Could not read collateral token decimals from Devnet.");
    decimalsByMint.set(mint, supply.value.decimals);
   });
   const positions: Position[] = [];
   const collateralBalance = tokenBalances.get(collateralMint.toBase58());
   const collateralDecimals = collateralSupply.value.decimals;

   for (const [index, row] of marketRows.entries()) {
    const { account } = row;
    const metrics = predictMarketMetrics(account);
    const yes = tokenBalances.get(account.yesMint.toBase58());
    const no = tokenBalances.get(account.noMint.toBase58());
    const name = accountName(account);
    const status = marketStatus(account);
    const yesPrice = metrics.priceYes;
    if (yes && yes.raw > 0n) positions.push({
     key: `${row.publicKey.toBase58()}-yes`, market: row.publicKey.toBase58(), name, side: "YES",
     size: `${formattedUnits(yes.raw, yes.decimals)} YES`,
     currentPrice: yesPrice == null ? unavailable : `${(yesPrice * 100).toFixed(2)}%`, status,
    });
    if (no && no.raw > 0n) positions.push({
     key: `${row.publicKey.toBase58()}-no`, market: row.publicKey.toBase58(), name, side: "NO",
     size: `${formattedUnits(no.raw, no.decimals)} NO`,
     currentPrice: yesPrice == null ? unavailable : `${((1 - yesPrice) * 100).toFixed(2)}%`, status,
    });
    const lp = lpPositions[index];
    if (lp && !lp.shares.isZero()) positions.push({
     key: `${row.publicKey.toBase58()}-lp`, market: row.publicKey.toBase58(), name, side: "LP",
     size: `${i80f48ToNumber(lp.shares).toFixed(6)} LP shares · ${formattedUnits(BigInt(lp.collateralDeposited.toString()), decimalsByMint.get(account.collateralMint.toBase58()) ?? collateralDecimals)} collateral deposited`,
     currentPrice: yesPrice == null ? unavailable : `${(yesPrice * 100).toFixed(2)}% YES`, status,
    });
   }
   return { collateralBalance: collateralBalance ? formattedUnits(collateralBalance.raw, collateralBalance.decimals) : "0", positions };
  },
  refetchInterval: 30_000,
  staleTime: 15_000,
  retry: 1,
 });
 const refresh = () => {
  void balance.refetch();
  void portfolio.refetch();
 };

 return <main className="main">
  <p className="eyebrow">VERIFIED SOLANA DATA</p>
  <h1 className="title">Portfolio</h1>
  <p className="sub">Public wallet balances and PREDICT PM-AMM positions read from confirmed Devnet accounts. No cross-chain positions are inferred.</p>
  <div className="portfolio-grid">
   <section className="panel portfolio-panel" aria-labelledby="portfolio-wallet-heading">
    <div className="panel-head"><div><h2 id="portfolio-wallet-heading" className="panel-title">Connected Solana wallet</h2><div className="panel-note">Read-only account view</div></div><WalletConnectButton /></div>
    {connected && publicKey ? <div className="portfolio-wallet">
     <span>{publicKey.toBase58()}</span>
     <div className="detail-stats">
      <div><span>Network</span><b>{health.data?.network === "devnet" ? "Solana Devnet" : health.data?.network === "mainnet" ? "Solana Mainnet" : "Checking"}</b></div>
      <div><span>SOL balance</span><b>{!connected ? "Connect wallet" : balance.isPending ? "Checking…" : balance.isError ? unavailable : `${balance.data!.toFixed(5)} SOL`}</b></div>
      <div><span>PREDICT collateral</span><b>{!connected || !networkReady || portfolio.isError ? unavailable : portfolio.isPending ? "Checking…" : `${portfolio.data!.collateralBalance} USDC`}</b></div>
     </div>
     {balance.isError && <p className="market-warning" role="alert">{balance.error.message}</p>}
     {health.isError && <p className="market-warning" role="alert">RPC status unavailable. Wallet data will not be treated as verified.</p>}
    </div> : <div className="empty-row">Connect a Solana wallet to view its public address and verified account data.</div>}
   </section>
   <section className="panel portfolio-panel" aria-labelledby="portfolio-metrics-heading">
    <div className="panel-head"><div><h2 id="portfolio-metrics-heading" className="panel-title">Account metrics</h2><div className="panel-note">Unsupported values are not estimated</div></div><button type="button" className="retry-button" onClick={refresh} disabled={!connected || balance.isFetching || portfolio.isFetching}>Refresh</button></div>
    <dl className="portfolio-unavailable-list">
     <div><dt>Average entry price</dt><dd>{unavailable} — swap history is not indexed.</dd></div>
     <div><dt>Unrealised P&amp;L</dt><dd>{unavailable} — no verified cost basis is available.</dd></div>
     <div><dt>Realised P&amp;L</dt><dd>{unavailable} — transaction history is not reconciled.</dd></div>
     <div><dt>Claimable winnings</dt><dd>{unavailable} — no read-only claim preview is exposed.</dd></div>
    </dl>
   </section>
  </div>
  <section className="panel portfolio-panel" aria-labelledby="positions-heading">
   <div className="panel-head"><div><h2 id="positions-heading" className="panel-title">Verified PREDICT positions</h2><div className="panel-note">Outcome-token balances and LP accounts fetched directly from confirmed Devnet RPC</div></div><span className="source-badge live">ON-CHAIN DATA</span></div>
   {!connected ? <div className="empty-row">Connect a wallet to check for verified PREDICT positions.</div>
    : !networkReady ? <div className="empty-row" role={health.isError ? "alert" : "status"}>{health.isError ? "Data unavailable — RPC readiness could not be verified." : "Waiting for verified Solana Devnet RPC readiness. Mainnet and unverified networks are not queried for PREDICT positions."}</div>
    : portfolio.isPending ? <div className="empty-row" role="status">Reading Devnet market and wallet token accounts…</div>
    : portfolio.isError ? <div className="empty-row" role="alert">Data unavailable — {portfolio.error.message}<button type="button" className="retry-button" onClick={() => void portfolio.refetch()}>Retry</button></div>
    : portfolio.data.positions.length === 0 ? <div className="empty-row">No PREDICT outcome-token or liquidity-provider positions were found for this wallet on Devnet.</div>
    : <div className="portfolio-positions">{portfolio.data.positions.map(position => <article className="portfolio-position" key={position.key}>
      <div className="portfolio-position-title"><div><h3>{position.name}</h3><span>{position.side} · {position.status}</span></div><span className="portfolio-size">{position.size}</span></div>
      <dl className="portfolio-position-data"><div><dt>{position.side === "LP" ? "Current YES price" : "Current side price"}</dt><dd>{position.currentPrice}</dd></div><div><dt>Entry / P&amp;L</dt><dd>{unavailable} — no indexed cost basis.</dd></div><div><dt>Market account</dt><dd><a href={`https://explorer.solana.com/address/${position.market}?cluster=devnet`} target="_blank" rel="noreferrer">{position.market}</a></dd></div></dl>
     </article>)}</div>}
  </section>
  <section className="portfolio-grid portfolio-report-grid">
   <section className="panel portfolio-panel" aria-labelledby="history-heading"><div className="panel-head"><div><h2 id="history-heading" className="panel-title">Transaction history</h2><div className="panel-note">Confirmed signatures only</div></div></div><div className="empty-row">{unavailable} — an indexer is needed to attribute past wallet transactions to PREDICT positions. No signatures are fabricated or inferred.</div></section>
   <section className="panel portfolio-panel" aria-labelledby="unsupported-heading"><div className="panel-head"><div><h2 id="unsupported-heading" className="panel-title">Unsupported venues</h2><div className="panel-note">Separate chain, separate account</div></div><span className="source-badge mock">NOT SUPPORTED</span></div><div className="empty-row">Polymarket positions are not available from this Solana wallet. Polymarket runs on a different chain and is not connected to this portfolio.</div></section>
  </section>
  <section className="panel portfolio-panel"><div className="panel-head"><div><h2 className="panel-title">Solana RPC status</h2><div className="panel-note">Provider URLs remain server-side</div></div></div><div className="rpc-status-wrap"><SolanaRpcStatus /></div></section>
 </main>;
}
