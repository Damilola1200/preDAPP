import { AggregatedMarket, MarketSnapshot } from './market.types';
import { buildOpportunityReport } from './opportunity-engine';

function market(venue: 'polymarket' | 'predict', id: string, probability: number, overrides: Partial<AggregatedMarket> = {}): AggregatedMarket {
  return {
    id, eventId: null, venue, venueName: venue, venueUrl: null, question: 'Will Bitcoin close above $100,000 on Dec 31 2030?',
    description: 'Resolves against official exchange closing price.', category: 'Crypto', tags: [],
    outcomes: [
      { name: 'Yes', probability, assetId: null, bestBid: null, bestAsk: null, depth: null, bookObservedAt: null, bookLevelsObservedAt: null, bids: [], asks: [] },
      { name: 'No', probability: 1 - probability, assetId: null, bestBid: null, bestAsk: null, depth: null, bookObservedAt: null, bookLevelsObservedAt: null, bids: [], asks: [] },
    ],
    resolutionCriteria: 'Resolves against official exchange closing price.', resolutionSource: 'Official exchange closing price',
    expiresAt: '2030-12-31T23:59:00Z', active: true, closed: false, volume: null, volume24h: null, liquidity: 500,
    feesEnabled: false, feeSchedule: null, sourceUpdatedAt: null, observedAt: new Date().toISOString(), dataSource: venue === 'predict' ? 'predict' : 'gamma',
    ...overrides,
  };
}

function snapshot(venue: 'polymarket' | 'predict', overrides: Partial<MarketSnapshot> = {}): MarketSnapshot {
  return { venue, venueName: venue, sourceUrl: 'test', fetchedAt: new Date(Date.now() - 1_000).toISOString(), expiresAt: new Date(Date.now() + 30_000).toISOString(), stale: false, realtime: false, lastStreamAt: null, error: null, markets: [], ...overrides };
}

describe('buildOpportunityReport', () => {
  const left = market('polymarket', 'p', 0.35);
  const right = market('predict', 's', 0.6);

  it('suppresses even exact heuristic matches across Polymarket and PREDICT Devnet without exposing price data', () => {
    const report = buildOpportunityReport([left], [right], [snapshot('polymarket'), snapshot('predict')]);
    expect(report.counts).toMatchObject({ statistical: 0, potentialExecutable: 0, verifiedExecutable: 0, suppressed: 1 });
    expect(report.opportunities).toEqual([]);
    expect(report.suppressed[0]).toMatchObject({ classification: 'exact-equivalent', status: 'suppressed', executable: false, probabilityDifference: null, left: { probability: null, liquidity: null }, right: { probability: null, liquidity: null } });
    expect(report.suppressed[0]!.reasons.join(' ')).toContain('economic environments');
    expect(report.suppressed[0]!.reasons.join(' ')).toContain('reviewed market and outcome mappings');
  });

  it.each([
    ['stale', { stale: true }, 'stale or unavailable'],
    ['failed', { error: 'upstream failed' }, 'stale or unavailable'],
    ['expired', { expiresAt: '2000-01-01T00:00:00Z' }, 'freshness cannot be verified'],
    ['invalid time', { fetchedAt: 'invalid' }, 'freshness cannot be verified'],
    ['future time', { fetchedAt: '2999-01-01T00:00:00Z' }, 'freshness cannot be verified'],
  ])('suppresses a %s source', (_label, overrides, reason) => {
    const report = buildOpportunityReport([left], [right], [snapshot('polymarket', overrides), snapshot('predict')]);
    expect(report.opportunities).toEqual([]);
    expect(report.suppressed[0]!.probabilityDifference).toBeNull();
    expect(report.availabilityReasons.join(' ')).toContain(reason);
  });

  it('fails closed for missing and ambiguous sources, including when there are no candidates', () => {
    const missing = buildOpportunityReport([], [], []);
    expect(missing.availabilityReasons.join(' ')).toContain('source snapshot is missing or ambiguous');
    const duplicate = buildOpportunityReport([left], [right], [snapshot('polymarket'), snapshot('polymarket'), snapshot('predict')]);
    expect(duplicate.availabilityReasons.join(' ')).toContain('polymarket: source snapshot is missing or ambiguous');
    expect(duplicate.opportunities).toEqual([]);
  });

  it('suppresses uncertain outcome and settlement matches without choosing the first outcome', () => {
    const uncertain = market('predict', 's', 0.6, { resolutionCriteria: null, resolutionSource: null, outcomes: [{ ...right.outcomes[0]!, name: 'Up' }] });
    const report = buildOpportunityReport([left], [uncertain], [snapshot('polymarket'), snapshot('predict')]);
    expect(report.opportunities).toEqual([]);
    expect(report.suppressed[0]).toMatchObject({ classification: 'similar-but-different', status: 'suppressed', probabilityDifference: null, right: { probability: null } });
    expect(report.suppressed[0]!.reasons.join(' ')).toContain('Outcome definitions differ');
  });

  it('suppresses closed markets even with fresh sources', () => {
    const report = buildOpportunityReport([left], [{ ...right, active: false, closed: true }], [snapshot('polymarket'), snapshot('predict')]);
    expect(report.opportunities).toEqual([]);
    expect(report.suppressed[0]!.reasons.join(' ')).toContain('inactive or closed');
  });
});
