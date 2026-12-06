import { describe, expect, it } from "vitest";
import { lpOwnership } from "./phase-five-analytics";

describe("lpOwnership", () => {
 it("computes a share only from valid current LP balances", () => {
  expect(lpOwnership(25, 100)).toBe(0.25);
  expect(lpOwnership(0, 100)).toBe(0);
 });
 it("returns unavailable for absent, inconsistent or non-finite balances", () => {
  for (const [shares, total] of [[null, 100], [1, null], [1, 0], [-1, 100], [101, 100], [Infinity, 100], [1, NaN]] as [number | null, number | null][]) expect(lpOwnership(shares, total)).toBeNull();
 });
});
