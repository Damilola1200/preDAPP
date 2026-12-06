# Phase 6: Aggregator foundation — design only

**Status:** Proposal for review; not implemented. No new venue, comparison UI, opportunity detection, trading route, schema migration, or production capability is introduced in this phase. Execution remains limited by the existing Devnet and safety controls.

## Existing system and constraints

- `apps/api/src/markets/market.types.ts` defines a read-only venue adapter, `AggregatedMarket`, outcome asset IDs, timestamps, and nullable market data. `VenueId` is currently a fixed union; an extensible venue registry is a proposed future change.
- `polymarket.adapter.ts` reads Polymarket Gamma and CLOB data; it preserves the Gamma market ID and outcome token or position IDs. Its quote simulator walks a snapshot of the order book, but network cost is unknown and it is explicitly non-executable.
- `predict-pm-amm.adapter.ts` reads PREDICT on Solana Devnet, preserving the market account public key and outcome mint addresses. Its account normalization reports resolution criteria and source as unavailable. Its Devnet collateral and prices are not equivalent to real-money markets.
- `canonical-registry.ts` offers heuristic classifications based on text, outcomes, expiry and source. This is not proof of legal or economic equivalence, even when the current code calls a pair `exact-equivalent`.
- The existing `GET /api/v1/markets/opportunities` endpoint compares Polymarket and PREDICT snapshots using that heuristic. The engine does **not** itself enforce network/economic-environment compatibility or exclude stale source snapshots before making statistical candidates. The existing opportunities page can display candidates; the home page also labels existing comparisons as mock (`apps/web/src/components/opportunities-page.tsx`, `apps/web/src/app/page.tsx`). These are pre-existing limitations, not validated opportunities. No behavior is changed here because this phase is design only; do not treat the current endpoint or UI as implementing this proposal. A separate approved fix is required before presenting comparisons under these rules.
- The Prisma schema already has `Venue`, `Market`, `Outcome`, `CanonicalEvent`, and `PriceHistory`; `Market` has a unique `(venueId, externalId)`. It does not contain the review, environment, provenance and per-field freshness model described below. This document does not assert that the existing schema or adapter output is already sufficient.

## Proposed identity and representation

Keep raw, venue-specific records distinct from reviewed canonical definitions. Never replace or discard the original identity.

| Proposed record | Required identity and fields | Notes |
| --- | --- | --- |
| Venue | stable internal ID, display name, official source and supported capabilities | The venue name is shown on every market and quote. Capability is scoped by environment and operation. |
| Venue environment | venue ID, chain/network or off-chain environment, test/live designation, collateral asset identifier and denomination | Include chain ID/genesis where applicable, and token contract/mint plus decimals. A ticker alone is not identity. Devnet is isolated from production. |
| Venue market | `(venue ID, environment ID, original market ID)`, original event ID if supplied, source URL, original question, status, market and settlement rules, expiry and source timestamps | Preserve original data and version/hash with retrieval time and provenance; absent fields remain unknown. Extend the existing `(venueId, externalId)` uniqueness to include environment after an approved migration; keep existing IDs and links stable. |
| Venue outcome | parent venue market key, original outcome ID/asset ID, original label, payout and settlement details | Preserve venue order only for presentation; no index-based identity or automatic YES/NO assumption. |
| Canonical event and outcome | internal stable IDs, structured event definition, explicit outcome semantics and versioned rules | A canonical ID is a reviewed grouping, not a replacement for original IDs. No implicit equivalence from sharing a name. |
| Match assessment | candidate venue-market/outcome IDs, classification, evidence, conflicts, reviewer, decision time, rule/source versions, review status | Keep candidates separate from approved mappings; changes to material rules invalidate review and trigger re-review. Record who approved/rejected and why. |
| Observation / quote | venue, environment, market and outcome IDs, side, size, units, source, observed and received times, validity, status, available levels or curve, fees and cost completeness | Preserve data as reported. Store decimal quantities or integer base units, never binary floating-point as financial truth. Each component has separate freshness. |

### Outcome and market equivalence

1. Generate **candidates only** using normalized text and structured attributes; similarity scores identify work for review, not an equivalence guarantee.
2. Compare the underlying event and entity, condition and direction, measurement, threshold and unit, time window and timezone, expiry versus resolution time, official source, rules including postponements/cancellations/voids/disputes, payout, outcome coverage, collateral, settlement finality and venue jurisdiction/terms. Missing or conflicting material facts prevent approval.
3. Map each source outcome to a canonical outcome only after its payout semantics are established. Labels such as YES/NO or reversed ordering are not sufficient. Preserve original labels and IDs alongside the mapping. Treat multi-outcome/exhaustiveness and mutually exclusive outcomes explicitly; do not assume complementary payoffs.
4. Retain `exact-equivalent`, `probable-equivalent`, `similar-but-different`, and `non-equivalent` as assessment categories, but distinguish automated classification from a versioned, authorized human-reviewed approval. Probable, incomplete, conflicting, or unreviewed matches stay flagged for review and are excluded from opportunity calculations. Even machine-classified exact pairs require evidence and approval.
5. Revoke or expire approvals if any material source rule, outcome, settlement source or market status changes; retain the audit history. Reviewer authorization and audit access must be designed before implementation.

## Proposed comparison model

A comparison request specifies a reviewed canonical event and outcome/payoff relationship, desired side(s), quantity in clearly defined units, as-of time, and permitted environments. Display each venue's source, market ID, original outcome, side, currency/asset, timestamp and completeness next to its observations. A midpoint, last trade, or probability is indicative only and is never substituted for an executable bid/ask.

For an order-book leg, estimate a requested quantity by walking the appropriate fresh asks for a buy or bids for a sell, respecting sizes, minimum order size, increments and price bounds. Record filled/unfilled quantity, level-by-level gross amount and volume-weighted average price. Insufficient depth is partial, not a fully available quote. For an AMM leg, use a venue-supported quote for the same quantity and direction, with its source block/slot, reserves and fee terms; a displayed pool value is not executable order depth. Do not use the current PREDICT Devnet price as a real-money quote.

For each fully covered leg, calculate:

- **Buy estimated total:** gross cost + venue fees + applicable network, routing, conversion and settlement costs.
- **Sell estimated net proceeds:** gross proceeds − venue fees − applicable network, routing, conversion and settlement costs.
- **Price impact:** difference between the size-weighted fill price and an explicitly identified same-side best available price or venue-specified no-impact benchmark; show units and benchmark. Slippage limits and actual execution can differ from this estimate.
- Compare like quantities and payout units only. Record collateral denomination and any verified conversion rate, its source and freshness; if conversion or any material fee/cost is unavailable, mark all-in comparison unavailable rather than assume zero. In particular, a venue's aggregate liquidity figure is not proof of the depth available at a requested price.

For a multi-leg opportunity, compute net cash flows and worst-case settlement payouts across **every possible outcome**, using a verified payoff model, fees, collateral requirements and rounding. Negative or uncertain payoff in any state means no risk-free profit claim. Independent settlement, leg failure, price changes, partial fills, custody, liquidity withdrawal and network/conversion risks remain; even a positive calculation is not a guarantee. No automatic trading or transaction relay is proposed.

## Freshness and exclusion policy

- Each datum carries its own source observation time, receipt time, source/environment ID, validity or expiry, and error/status. Reject invalid, future-skewed, missing, expired, inconsistent or unparseable timestamps. Freshness thresholds are venue-, data-type- and purpose-specific configuration, to be justified and approved before implementation; do not infer execution freshness from a metadata fetch or a heartbeat.
- Re-check the actual book levels or AMM quote, fee schedule, market status, conversion rate and settlement information independently. WebSocket best-bid updates do not refresh older depth levels. A fresh metadata snapshot does not validate a stale book.
- Suppress comparisons if either venue is in an incompatible economic environment or denomination, the market is closed/suspended/resolved, the source has failed or its data is stale, the quote is partial for the requested size, material costs or settlement terms are unknown, identifiers or outcome mappings are unverified, or data cannot be attributed to a real source. Do not compare Devnet/test assets to real-money/mainnet prices.
- Missing data is `unavailable` with a reason, not zero or an inferred estimate. Retained stale data may be shown only as clearly dated historical/reference information, not used for current opportunity calculations.
- Compute eligibility at evaluation time and revalidate immediately before any separately approved execution. Source updates, expiry, permission changes or route failures invalidate prior eligibility.

## Opportunity categories

- **Estimated opportunity:** A non-executing, time-stamped calculation from real, fresh, economically comparable data and reviewed outcome mappings, with size, costs, coverage and remaining uncertainty explicitly disclosed. It is neither an order nor a guarantee. If inputs are incomplete, suppress the opportunity and explain what is unavailable rather than fabricate an estimate.
- **Executable opportunity:** A higher future eligibility label, not a promise of execution or profit. In addition to the estimated criteria, both legs must have verified available liquidity for the specified size, current valid executable quotes, supported and enabled execution routes for the user's actual accounts and jurisdiction, verified costs/collateral and settlement compatibility, and current permission and risk checks. Each leg must be authorized explicitly by the user; there is no assumption of atomicity, and partial fills or changing prices can invalidate the calculation. Never label a price difference executable based on public indicative prices alone.

No executable opportunity is currently established by this design. Existing `statistical`, `potential-executable`, and `verified-executable` code statuses are not interchangeable with these proposed labels and need a separately reviewed migration before use.

## Preconditions before shipping

1. Approval of the design, subsequent implementation scope, model changes and any infrastructure; no migration is part of this phase.
2. At least one additional genuine venue integration with verified API capabilities and terms; production-equivalent data on both sides, with compatible economic environments and settlement assets. PREDICT Devnet is not a substitute for a second real-money venue. No Mainnet execution is enabled by this proposal.
3. Required venue API credentials and authorized accounts where the provider requires them, kept server-side; documented public-data access, rate limits, network/RPC or indexer access where appropriate. Do not assume credentials or endpoints exist.
4. Reliable structured resolution rules and source provenance, a reviewer workflow, approved mappings, per-field freshness, depth/quote and fee data, supported currency conversions, audit trail, and monitoring for source changes and outages.
5. For any future executable classification: verified execution routes on both venues; user authorization, eligibility and jurisdiction controls; complete fees, liquidity and capital checks; reconciliation, partial-fill and failure handling; security review and explicit approval. No cross-venue atomicity may be assumed.
6. Automated tests for semantic conflicts, unknown fields, changed rules, environment isolation, stale depth, incomplete fills, fee/decimal rounding, cost uncertainty, eligibility revocation and authorization; independently verified live-data behavior before launch.

## Phase report

- **Problems discovered:** Existing statistical opportunity generation does not enforce matching environments or source freshness; the existing UI includes an opportunities page and a separately labeled mock comparison. Market rules needed for matching are absent from normalized PREDICT accounts. See source paths above. This phase does not fix them.
- **Files changed:** This document only. No protected code or existing tests modified; no dependency added.
- **Fixed features:** None. **New features:** Design proposal only. Comparison and executable opportunity designs are **not implemented**; the existing Polymarket quote is **simulation-only**; existing venue discovery is **read-only**; existing PREDICT transaction capability remains outside this phase and its live behavior is **unverified here**.
- **Baseline automated checks:** `pnpm test` passed (47 tests: 17 web, 30 API); `pnpm lint` passed; `pnpm build` passed. Build emitted a native bigint binding fallback warning and used pure JavaScript. No live venue, manual browser, or transaction test was run for this document-only phase.
- **Remaining limitations:** Existing comparison UI/endpoint and home-page mock content remain unchanged. No second production-equivalent venue or verified cross-venue execution is established. Additional infrastructure/credentials are described above; their availability has not been verified in this phase.
- **Next step:** Review this design and separately approve any remediation of the pre-existing comparison surfaces or a future read-only real-data comparison view. Do not advance to Phase 7 automatically.
