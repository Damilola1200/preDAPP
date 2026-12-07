import { describe, expect, it } from "vitest";
import { selectMarketById } from "./market-selection";

describe("market selection", () => {
  const markets = [{ id: "first" }, { id: "selected" }];
  const id = (market: { id: string }) => market.id;

  it("selects the requested market, not the first market", () => {
    expect(selectMarketById(markets, "selected", id)).toEqual({ id: "selected" });
  });

  it("does not fall back to another market when a requested market is missing", () => {
    expect(selectMarketById(markets, "missing", id)).toBeUndefined();
  });

  it("uses the first market only when no specific market was requested", () => {
    expect(selectMarketById(markets, "", id)).toEqual({ id: "first" });
    expect(selectMarketById([], "missing", id)).toBeUndefined();
  });
});
