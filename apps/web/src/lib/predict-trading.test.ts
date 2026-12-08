import { Keypair } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { decodeSwapInstruction, matchesReviewedSwap, parseVerifiedSwap, predictTradeErrorMessage, swapDirection, SWAP_DISCRIMINATOR } from "./predict-trading";

const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function encodeBase58(bytes: number[]) {
  let value = bytes.reduce((number, byte) => number * 256n + BigInt(byte), 0n);
  let encoded = "";
  while (value > 0n) {
    const digit = Number(value % 58n);
    encoded = alphabet[digit] + encoded;
    value /= 58n;
  }
  for (const byte of bytes) {
    if (byte !== 0) break;
    encoded = `1${encoded}`;
  }
  return encoded || "1";
}
function encodedSwap(variant: number, input: bigint, min: bigint) {
  const bytes = [...SWAP_DISCRIMINATOR, variant];
  for (let index = 0; index < 8; index += 1) bytes.push(Number((input >> BigInt(index * 8)) & 255n));
  for (let index = 0; index < 8; index += 1) bytes.push(Number((min >> BigInt(index * 8)) & 255n));
  return encodeBase58(bytes);
}

const keys = Array.from({ length: 11 }, () => Keypair.generate().publicKey);
const programId = keys[0]!.toBase58();
const market = keys[1]!.toBase58();
const inputRaw = 2_500_000n;
const minRaw = 1_200_000n;

function transaction({ variant = 0, err = null }: { variant?: number; err?: unknown } = {}) {
  const instruction = { programId: keys[0]!, accounts: keys, data: encodedSwap(variant, inputRaw, minRaw) };
  return {
    transaction: { message: { accountKeys: keys, instructions: [instruction] } },
    meta: {
      err,
      fee: 5000,
      preTokenBalances: [
        { accountIndex: 7, uiTokenAmount: { amount: "100" } },
        { accountIndex: 9, uiTokenAmount: { amount: "5" } },
        { accountIndex: 10, uiTokenAmount: { amount: "10" } },
      ],
      postTokenBalances: [
        { accountIndex: 7, uiTokenAmount: { amount: "1200100" } },
        { accountIndex: 9, uiTokenAmount: { amount: "25005" } },
        { accountIndex: 10, uiTokenAmount: { amount: "35010" } },
      ],
    },
    blockTime: 1_800_000_000,
  };
}

describe("PREDICT trade transaction decoding", () => {
  it("maps only supported YES/NO buy and sell directions", () => {
    expect(swapDirection("BUY", "yes")).toBe("usdcToYes");
    expect(swapDirection("BUY", "no")).toBe("usdcToNo");
    expect(swapDirection("SELL", "yes")).toBe("yesToUsdc");
    expect(swapDirection("SELL", "no")).toBe("noToUsdc");
  });

  it("decodes the official Anchor swap discriminator, direction, and raw limits", () => {
    expect(decodeSwapInstruction(encodedSwap(2, inputRaw, minRaw))).toEqual({ direction: "yesToUsdc", amountInRaw: inputRaw, minimumOutputRaw: minRaw });
    expect(decodeSwapInstruction(encodeBase58([1, 2, 3]))).toBeNull();
    expect(decodeSwapInstruction(encodedSwap(5, inputRaw, minRaw))).toBeNull();
  });

  it("builds a receipt only from a matching PREDICT swap instruction and transaction metadata", () => {
    const parsed = parseVerifiedSwap(transaction() as never, "signature", programId);
    expect(parsed).toMatchObject({
      signature: "signature",
      market,
      direction: "usdcToYes",
      amountInRaw: inputRaw,
      minimumOutputRaw: minRaw,
      outputRaw: 1_200_000n,
      protocolFeeRaw: 60_000n,
      networkFeeLamports: 5000,
      blockTime: 1_800_000_000,
      status: "confirmed",
    });
    expect(parseVerifiedSwap(transaction() as never, "signature", keys[2]!.toBase58())).toBeNull();
    expect(matchesReviewedSwap(parsed!, { market, action: "BUY", outcome: "yes", amountRaw: Number(inputRaw), minimumOutputRaw: Number(minRaw) })).toBe(true);
    expect(matchesReviewedSwap(parsed!, { market, action: "BUY", outcome: "no", amountRaw: Number(inputRaw), minimumOutputRaw: Number(minRaw) })).toBe(false);
    expect(parseVerifiedSwap(transaction({ err: { InstructionError: [0, "Custom"] } }) as never, "failed", programId)?.status).toBe("failed");
  });

  it("explains wallet rejection, insufficient funds, slippage, expiry, and RPC failures", () => {
    expect(predictTradeErrorMessage({ code: 4001, message: "User rejected" })).toContain("Wallet request rejected");
    expect(predictTradeErrorMessage(new Error("Insufficient funds for transaction"))).toContain("Insufficient Devnet");
    expect(predictTradeErrorMessage(new Error("SlippageExceeded 6007"))).toContain("slippage limit");
    expect(predictTradeErrorMessage(new Error("Block height exceeded"))).toContain("expired");
    expect(predictTradeErrorMessage(new Error("RPC request failed: timeout"))).toContain("Devnet RPC is temporarily unavailable");
  });
});
