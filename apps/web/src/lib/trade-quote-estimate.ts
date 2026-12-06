export type AskLevel = { price: number; size: number };

export type BudgetEstimate = {
  shares: number;
  spent: number;
  unspent: number;
};

export function estimateSharesForBudget(asks: AskLevel[], budget: number): BudgetEstimate {
  if (!Number.isFinite(budget) || budget <= 0) {
    return { shares: 0, spent: 0, unspent: 0 };
  }

  let shares = 0;
  let spent = 0;
  let unspent = budget;
  const levels = [...asks]
    .filter(level => Number.isFinite(level.price) && level.price > 0 && Number.isFinite(level.size) && level.size > 0)
    .sort((a, b) => a.price - b.price);

  for (const level of levels) {
    if (unspent <= 0) break;
    const filledAtLevel = Math.min(level.size, unspent / level.price);
    const levelSpend = filledAtLevel * level.price;
    shares += filledAtLevel;
    spent += levelSpend;
    unspent = Math.max(0, unspent - levelSpend);
  }

  return {
    shares: Number(shares.toFixed(10)),
    spent: Number(spent.toFixed(10)),
    unspent: Number(unspent.toFixed(10)),
  };
}
