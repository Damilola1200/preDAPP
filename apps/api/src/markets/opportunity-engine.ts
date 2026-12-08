import { AggregatedMarket, MarketSnapshot } from './market.types';
import { compareMarkets, MarketMatch } from './canonical-registry';

export type OpportunityStatus = 'statistical' | 'potential-executable' | 'verified-executable' | 'suppressed';
export interface OpportunityCandidate {
  left: { venue: string; marketId: string; question: string; probability: number | null; liquidity: number | null };
  right: { venue: string; marketId: string; question: string; probability: number | null; liquidity: number | null };
  classification: MarketMatch['classification'];
  confidence: number;
  probabilityDifference: number | null;
  status: OpportunityStatus;
  executable: false;
  reasons: string[];
}

function sourceProblems(venue: AggregatedMarket['venue'], sources: MarketSnapshot[], now: number): string[] {
  const matching = sources.filter(source => source.venue === venue);
  if (matching.length !== 1) return [`${venue}: source snapshot is missing or ambiguous.`];
  const source = matching[0]!;
  const fetchedAt = Date.parse(source.fetchedAt);
  const expiresAt = Date.parse(source.expiresAt);
  const problems: string[] = [];
  if (source.stale || source.error) problems.push(`${venue}: source is stale or unavailable.`);
  if (!Number.isFinite(fetchedAt) || !Number.isFinite(expiresAt) || fetchedAt > now || expiresAt <= now || expiresAt <= fetchedAt) {
    problems.push(`${venue}: source freshness cannot be verified.`);
  }
  return problems;
}

/** Heuristic matches are review candidates only; no approved outcome mappings or comparable environments exist yet. */
export function buildOpportunityReport(leftMarkets: AggregatedMarket[], rightMarkets: AggregatedMarket[], sources: MarketSnapshot[] = []) {
  const now = Date.now();
  const availabilityReasons = [
    'Comparisons are disabled: reviewed market and outcome mappings are not available.',
    'Polymarket and PREDICT Devnet do not have verified comparable economic environments.',
    ...sourceProblems('polymarket', sources, now),
    ...sourceProblems('predict', sources, now),
  ];
  const candidates: OpportunityCandidate[] = [];
  // Informational only: Yes-probabilities side by side. Not verified equivalent, not executable, not arbitrage.
  const yesProbability = (market: AggregatedMarket) => market.outcomes.find(outcome => outcome.name.toLowerCase() === 'yes')?.probability ?? null;
  const comparisons: { left: { venue: string; marketId: string; question: string; probability: number | null }; right: { venue: string; marketId: string; question: string; probability: number | null }; classification: MarketMatch['classification']; confidence: number; probabilityGap: number | null; executable: false; note: string }[] = [];
  for (const left of leftMarkets) for (const right of rightMarkets) {
    if (left.venue === right.venue) continue;
    const match = compareMarkets(left, right);
    if (match.classification === 'non-equivalent') continue;
    const matchReasons = match.classification === 'similar-but-different' ? match.reasons : ['Automated classification only; equivalence is not reviewed or verified.'];
    const reasons = [...availabilityReasons, ...matchReasons];
    if (!left.active || left.closed || !right.active || right.closed) reasons.push('At least one market is inactive or closed.');
    {
      const leftYes = yesProbability(left); const rightYes = yesProbability(right);
      comparisons.push({ left: { venue: left.venueName, marketId: left.id, question: left.question, probability: leftYes }, right: { venue: right.venueName, marketId: right.id, question: right.question, probability: rightYes }, classification: match.classification, confidence: match.confidence, probabilityGap: leftYes === null || rightYes === null ? null : Math.abs(leftYes - rightYes), executable: false, note: 'Unreviewed lookalike. Devnet test assets are not comparable to real-money markets.' });
    }
    candidates.push({
      left: { venue: left.venueName, marketId: left.id, question: left.question, probability: null, liquidity: null },
      right: { venue: right.venueName, marketId: right.id, question: right.question, probability: null, liquidity: null },
      classification: match.classification, confidence: match.confidence, probabilityDifference: null, status: 'suppressed', executable: false, reasons,
    });
  }
  return {
    generatedAt: new Date(now).toISOString(),
    opportunities: [] as OpportunityCandidate[],
    suppressed: candidates.slice(0, 100),
    comparisons: comparisons.slice(0, 100),
    counts: { statistical: 0, potentialExecutable: 0, verifiedExecutable: 0, suppressed: candidates.length },
    executableOpportunitiesEnabled: false,
    availabilityReasons,
    sources: sources.map(({ venue, venueName, fetchedAt, stale, error }) => ({ venue, venueName, fetchedAt, stale, error })),
    notice: 'Comparison candidates are unreviewed and are not opportunities. Cross-venue prices, settlement terms, execution routes, and costs have not been verified.',
  };
}
