import { describe, expect, it } from "vitest";
import { estimateSharesForBudget } from "./trade-quote-estimate";

describe("estimateSharesForBudget", () => {
  it("walks asks from the lowest price using the entered budget", () => {
    expect(estimateSharesForBudget([
      { price: 0.6, size: 5 },
      { price: 0.5, size: 4 },
    ], 4)).toEqual({ shares: 7.3333333333, spent: 4, unspent: 0 });
  });

  it("reports budget that exceeds visible ask depth", () => {
    expect(estimateSharesForBudget([{ price: 0.4, size: 2 }], 2)).toEqual({
      shares: 2,
      spent: 0.8,
      unspent: 1.2,
    });
  });

  it("returns no estimate for invalid budgets or unusable levels", () => {
    expect(estimateSharesForBudget([{ price: 0, size: 10 }], 10)).toEqual({
      shares: 0,
      spent: 0,
      unspent: 10,
    });
    expect(estimateSharesForBudget([{ price: 0.5, size: 10 }], Number.NaN)).toEqual({
      shares: 0,
      spent: 0,
      unspent: 0,
    });
  });
});
