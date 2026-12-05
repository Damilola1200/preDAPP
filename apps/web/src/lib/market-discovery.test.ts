import { describe, expect, it } from "vitest";
import { filterMarkets, isSnapshot, spread, type Market, type Filters } from "./market-discovery";

const base: Market = { id: "1", venue: "polymarket", venueName: "Polymarket", venueUrl: null, question: "Will rain fall?", description: null, observedAt: "2026-01-01T00:00:00Z", category: "Weather", tags: [], outcomes: [], active: true, closed: false, volume: 10, volume24h: null, liquidity: 20 };
const filters: Filters = { query: "", category: "all", status: "all", minVolume: "", minLiquidity: "", sort: "volume" };
const markets: Market[] = [base, { ...base, id: "2", question: "Will snow fall?", category: "Climate", volume: null, liquidity: 40, active: false, closed: true, createdAt: "2026-02-01T00:00:00Z", expiresAt: "2026-04-01T00:00:00Z" }, { ...base, id: "3", volume: 100, createdAt: "2026-03-01T00:00:00Z", expiresAt: "2026-03-01T00:00:00Z" }];

describe("market discovery", () => {
 it("filters by search, category, status, volume and liquidity", () => {
  expect(filterMarkets(markets, { ...filters, query: "RAIN", category: "Weather", status: "open", minVolume: "50", minLiquidity: "10" }).map(m => m.id)).toEqual(["3"]);
  expect(filterMarkets(markets, { ...filters, status: "closed" }).map(m => m.id)).toEqual(["2"]);
  expect(filterMarkets(markets, { ...filters, minVolume: "1" }).map(m => m.id)).not.toContain("2");
 });
 it("sorts known values and dates ahead of missing data", () => {
  expect(filterMarkets(markets, filters).map(m => m.id)).toEqual(["3", "1", "2"]);
  expect(filterMarkets(markets, { ...filters, sort: "liquidity" }).map(m => m.id)[0]).toBe("2");
  expect(filterMarkets(markets, { ...filters, sort: "newest" }).map(m => m.id)).toEqual(["3", "2", "1"]);
  expect(filterMarkets(markets, { ...filters, sort: "closing" }).map(m => m.id)).toEqual(["3", "2", "1"]);
 });
 it("validates responses and never invents a spread", () => {
  expect(isSnapshot({ markets: [] })).toBe(false);
  expect(isSnapshot({ venueName: "Polymarket", fetchedAt: "now", stale: false, markets: [base] })).toBe(true);
  expect(spread({ name: "Yes", probability: null, bestBid: 0.4, bestAsk: 0.5, bookObservedAt: null })).toBeCloseTo(0.1);
  expect(spread({ name: "Yes", probability: null, bestBid: null, bestAsk: 0.5, bookObservedAt: null })).toBeNull();
 });
});
