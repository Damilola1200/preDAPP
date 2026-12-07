import { describe, expect, it } from "vitest";
import type { MarketAccount } from "@pm-amm/sdk";
import { isWithinPredictSwapCap, minimumOutputFromSimulation, predictMarketMetrics, predictSwapDirection, simulationAccountInstructions } from "./predict-pm-amm";
import { Keypair } from "@solana/web3.js";

it("creates missing outcome accounts with their own mints and avoids duplicates", () => {
 const payer = Keypair.generate().publicKey;
 const collateral = Keypair.generate().publicKey;
 const yes = Keypair.generate().publicKey;
 const no = Keypair.generate().publicKey;
 const collateralAta = Keypair.generate().publicKey;
 const yesAta = Keypair.generate().publicKey;
 const noAta = Keypair.generate().publicKey;
 const instructions = simulationAccountInstructions(payer, [
   { address: collateralAta, owner: payer, mint: collateral, exists: true },
   { address: yesAta, owner: payer, mint: yes, exists: false },
   { address: noAta, owner: payer, mint: no, exists: false },
   { address: yesAta, owner: payer, mint: yes, exists: false },
 ]);
 expect(instructions).toHaveLength(2);
 expect(instructions[0]?.keys[1]?.pubkey.equals(yesAta)).toBe(true);
 expect(instructions[0]?.keys[3]?.pubkey.equals(yes)).toBe(true);
 expect(instructions[1]?.keys[1]?.pubkey.equals(noAta)).toBe(true);
 expect(instructions[1]?.keys[3]?.pubkey.equals(no)).toBe(true);
});

const scale = 2n ** 48n;
const bn = (value: number | bigint) => ({ toNumber: () => Number(value), toString: () => String(value) });
function account(overrides: Partial<MarketAccount> = {}): MarketAccount {
 const fixture = {
   endTs: bn(1_900_000_000), lastAccrualTs: bn(1_800_000_000), lZero: bn(10n * scale),
   reserveYes: bn(5n * scale), reserveNo: bn(5n * scale), resolved: false, winningSide: 0,
   marketId: bn(1),
 } as unknown as MarketAccount;
 return Object.assign(fixture, overrides);
}

describe("PREDICT trade directions", () => {
 it("caps buy input and sell proceeds in USDC", () => {
   expect(isWithinPredictSwapCap("buy", 10, 8, 10)).toBe(true);
   expect(isWithinPredictSwapCap("buy", 10.01, 8, 10)).toBe(false);
   expect(isWithinPredictSwapCap("sell", 80, 9.9, 10)).toBe(true);
   expect(isWithinPredictSwapCap("sell", 80, 10.01, 10)).toBe(false);
   expect(isWithinPredictSwapCap("sell", 0, 1, 10)).toBe(false);
 });
 it("maps buys and sells to the matching SDK swap directions", () => {
   expect(predictSwapDirection("buy", "yes")).toBe("usdcToYes");
   expect(predictSwapDirection("buy", "no")).toBe("usdcToNo");
   expect(predictSwapDirection("sell", "yes")).toBe("yesToUsdc");
   expect(predictSwapDirection("sell", "no")).toBe("noToUsdc");
 });
});

describe("PREDICT pm-AMM analytics and quote guard", () => {
 it("rescales reserves to the current dynamic-liquidity state", () => {
   const metrics = predictMarketMetrics(account(), 1_850_000_000);
   expect(metrics.priceYes).toBeCloseTo(0.5, 4);
   expect(metrics.remainingSecs).toBe(50_000_000);
   expect(metrics.lEff).toBeGreaterThan(0);
   expect(metrics.liquidityValue).toBeGreaterThan(0);
   expect(metrics.isOpen).toBe(true);
 });
 it("applies the capped minimum output to an exact simulation result", () => {
   expect(minimumOutputFromSimulation(1_000_000, 100)).toBe(990_000);
   expect(minimumOutputFromSimulation(1_000_000, 300)).toBe(970_000);
   expect(minimumOutputFromSimulation(1_000_000, 301)).toBeNull();
 });
 it("fails closed for invalid simulation output, slippage, and expired markets", () => {
   expect(minimumOutputFromSimulation(0, 100)).toBeNull();
   expect(minimumOutputFromSimulation(Number.MAX_SAFE_INTEGER + 1, 100)).toBeNull();
   expect(minimumOutputFromSimulation(1_000_000, 301)).toBeNull();
   expect(predictMarketMetrics(account({ endTs: bn(1_800_000_000) }), 1_850_000_000).isOpen).toBe(false);
 });
});
