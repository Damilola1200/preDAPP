export function selectMarketById<T>(markets: T[], marketId: string, getId: (market: T) => string): T | undefined {
  return marketId ? markets.find(market => getId(market) === marketId) : markets[0];
}
