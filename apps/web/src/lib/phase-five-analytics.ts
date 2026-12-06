export function lpOwnership(shares: number | null, totalShares: number | null): number | null {
 if (shares === null || totalShares === null || !Number.isFinite(shares) || !Number.isFinite(totalShares) || totalShares <= 0 || shares < 0 || shares > totalShares) return null;
 return shares / totalShares;
}
