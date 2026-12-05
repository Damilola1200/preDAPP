export type Outcome = { name: string; probability: number | null; bestBid: number | null; bestAsk: number | null; bookObservedAt: string | null };
export type Market = { id: string; venue: string; venueName: string; venueUrl: string | null; question: string; description: string | null; observedAt: string; sourceUpdatedAt?: string | null; createdAt?: string | null; expiresAt?: string | null; category: string | null; tags: string[]; outcomes: Outcome[]; active: boolean; closed: boolean; volume: number | null; volume24h: number | null; liquidity: number | null };
export type Source = { venue: string; venueName: string; fetchedAt: string; stale: boolean; error: string | null };
export type Snapshot = { venue: string; venueName: string; fetchedAt: string; stale: boolean; error: string | null; markets: Market[]; sources?: Source[] };
export type Filters = { query: string; category: string; status: string; minVolume: string; minLiquidity: string; sort: string };

export function isSnapshot(value: unknown): value is Snapshot {
 if (!value || typeof value !== "object") return false;
 const snapshot = value as Record<string, unknown>;
 return typeof snapshot.venueName === "string" && typeof snapshot.fetchedAt === "string" && typeof snapshot.stale === "boolean" && (snapshot.sources === undefined || (Array.isArray(snapshot.sources) && snapshot.sources.every((source: unknown) => !!source && typeof source === "object" && typeof (source as Record<string, unknown>).venue === "string" && typeof (source as Record<string, unknown>).venueName === "string" && typeof (source as Record<string, unknown>).stale === "boolean"))) && Array.isArray(snapshot.markets) && snapshot.markets.every((value: unknown) => {
  if (!value || typeof value !== "object") return false;
  const market = value as Record<string, unknown>;
  return typeof market.id === "string" && typeof market.venue === "string" && typeof market.venueName === "string" && typeof market.question === "string" && typeof market.observedAt === "string" && typeof market.active === "boolean" && typeof market.closed === "boolean" && Array.isArray(market.tags) && market.tags.every((tag: unknown) => typeof tag === "string") && Array.isArray(market.outcomes) && market.outcomes.every((outcome: unknown) => !!outcome && typeof outcome === "object" && typeof (outcome as Record<string, unknown>).name === "string");
 });
}

const time = (value: string | null | undefined) => { const n = value ? Date.parse(value) : NaN; return Number.isFinite(n) ? n : null; };
function compareNullable(a: number | null | undefined, b: number | null | undefined, ascending = false) {
 const left = typeof a === "number" && Number.isFinite(a) ? a : null;
 const right = typeof b === "number" && Number.isFinite(b) ? b : null;
 if (left === null) return right === null ? 0 : 1;
 if (right === null) return -1;
 return ascending ? left - right : right - left;
}
export function filterMarkets(markets: Market[], filters: Filters): Market[] {
 const search = filters.query.trim().toLocaleLowerCase();
 const volume = filters.minVolume === "" ? null : Number(filters.minVolume);
 const liquidity = filters.minLiquidity === "" ? null : Number(filters.minLiquidity);
 return markets.filter(m => `${m.question} ${m.description ?? ""} ${m.tags.join(" ")}`.toLocaleLowerCase().includes(search)
  && (filters.category === "all" || m.category === filters.category || m.tags.includes(filters.category))
  && (filters.status === "all" || (filters.status === "open" ? m.active && !m.closed : !m.active || m.closed))
  && (volume === null || !Number.isFinite(volume) || (m.volume !== null && m.volume >= volume))
  && (liquidity === null || !Number.isFinite(liquidity) || (m.liquidity !== null && m.liquidity >= liquidity)))
  .sort((a, b) => filters.sort === "volume" ? compareNullable(a.volume, b.volume) : filters.sort === "liquidity" ? compareNullable(a.liquidity, b.liquidity) : filters.sort === "newest" ? compareNullable(time(a.createdAt), time(b.createdAt)) : compareNullable(time(a.expiresAt), time(b.expiresAt), true));
}
export function spread(outcome: Outcome | undefined): number | null {
 if (!outcome || typeof outcome.bestAsk !== "number" || typeof outcome.bestBid !== "number" || !Number.isFinite(outcome.bestAsk) || !Number.isFinite(outcome.bestBid) || outcome.bestAsk < outcome.bestBid) return null;
 return outcome.bestAsk - outcome.bestBid;
}
