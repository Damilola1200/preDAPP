import type { Metadata } from "next";
import Link from "next/link";
import styles from "./guide.module.css";

export const metadata: Metadata = {
  title: "Beginner guide | Northstar",
  description: "Learn the basics of prediction markets and Northstar's read-only and Devnet experiences.",
};

const terms = [
  ["Outcome", "A possible result defined by a market. Read the market rules to understand exactly what each outcome means."],
  ["Probability", "A market price can reflect the market's implied likelihood of an outcome. It is not a guarantee or a forecast of the final result."],
  ["Share", "A unit associated with an outcome. Its possible payout and settlement conditions depend on the venue and market rules."],
  ["Bid and ask", "A bid is an offer to buy; an ask is an offer to sell. Available prices and quantities can change."],
  ["Liquidity", "The availability of orders or assets to trade. Limited liquidity can make a trade harder or more expensive to complete."],
  ["Price impact", "The difference between a size-weighted estimated fill price and a stated reference price. Larger trades can move through multiple price levels."],
  ["Slippage", "The difference between an expected price and the price achieved. The actual result may change before a transaction completes."],
  ["Fees", "Charges that may apply to a trade, network transaction or settlement. When fees are unavailable, the total cost is incomplete."],
  ["Resolution", "The process used to determine a market's outcome. Read its source, criteria, resolver and dispute rules before participating."],
  ["Devnet", "A Solana test network. Devnet assets and prices are not equivalent to real-money assets or production prices."],
] as const;

export default function GuidePage() {
  return <main className={`main ${styles.guide}`}>
    <header className={styles.intro}>
      <p className="eyebrow">NORTHSTAR · LEARNING</p>
      <h1 className="title">A beginner&apos;s guide to prediction markets</h1>
      <p>Learn what a market represents, how to read a price, and what Northstar can and cannot do.</p>
    </header>

    <section className={styles.notice} aria-labelledby="before-you-start">
      <h2 id="before-you-start">Before you start</h2>
      <p>Market prices can change, and you can lose funds when trading on a real venue. This guide is educational, not financial advice. Check each market&apos;s rules, fees and resolution source yourself.</p>
    </section>

    <section className={styles.section} aria-labelledby="how-it-works">
      <div><p className="eyebrow">THE BASICS</p><h2 id="how-it-works">How a prediction market works</h2></div>
      <div className={styles.steps}>
        <article><h3>Read the question</h3><p>A market describes an event and its possible outcomes. Review the resolution criteria and timing; similar questions on different venues may not settle the same way.</p></article>
        <article><h3>Understand the price</h3><p>An outcome price can suggest an implied probability, but it is not certainty. Check the bid, ask and available quantity rather than relying on one displayed price.</p></article>
        <article><h3>Know what you risk</h3><p>Settlement depends on the market rules. Fees, network costs, changing prices and insufficient liquidity can affect the result.</p></article>
      </div>
    </section>

    <section className={styles.section} aria-labelledby="northstar-modes">
      <div><p className="eyebrow">IN THIS APP</p><h2 id="northstar-modes">Two different experiences</h2></div>
      <div className={styles.modes}>
        <article className="panel"><span className={styles.badge}>READ-ONLY · SIMULATION</span><h3>Polymarket planning</h3><p>Northstar displays public market data and estimates fills from order-book levels. This does not place or cancel a Polymarket order.</p></article>
        <article className="panel"><span className={styles.badge}>SOLANA DEVNET</span><h3>PREDICT PM-AMM</h3><p>Devnet is a test environment. Quotes can be simulated; any supported transaction requires an explicit wallet signature and the existing safety checks.</p></article>
      </div>
    </section>

    <section className={styles.section} aria-labelledby="glossary">
      <div><p className="eyebrow">REFERENCE</p><h2 id="glossary">Trading glossary</h2><p>Plain-language definitions for common terms.</p></div>
      <dl className={styles.glossary}>{terms.map(([term, definition]) => <div key={term}><dt>{term}</dt><dd>{definition}</dd></div>)}</dl>
    </section>
    <div className={styles.links}><Link href="/markets">Explore markets <span aria-hidden="true">→</span></Link><Link href="/trade">Open trade planning <span aria-hidden="true">→</span></Link></div>
  </main>;
}
