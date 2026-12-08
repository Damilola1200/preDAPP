import type { PublicKey } from "@solana/web3.js";

export type TradeAction = "BUY" | "SELL";
export type TradeOutcome = "yes" | "no";
export type PredictSwapDirection = "usdcToYes" | "usdcToNo" | "yesToUsdc" | "noToUsdc";

export const SWAP_DISCRIMINATOR = [248, 198, 158, 145, 225, 117, 135, 200] as const;
const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function swapDirection(action: TradeAction, outcome: TradeOutcome): PredictSwapDirection {
  if (action === "BUY") return outcome === "yes" ? "usdcToYes" : "usdcToNo";
  return outcome === "yes" ? "yesToUsdc" : "noToUsdc";
}

export function matchesReviewedSwap(
  record: Pick<VerifiedSwapRecord, "market" | "direction" | "amountInRaw" | "minimumOutputRaw">,
  quote: { market: string; action: TradeAction; outcome: TradeOutcome; amountRaw: number; minimumOutputRaw: number },
) {
  return record.market === quote.market
    && record.direction === swapDirection(quote.action, quote.outcome)
    && record.amountInRaw === BigInt(quote.amountRaw)
    && record.minimumOutputRaw === BigInt(quote.minimumOutputRaw);
}

export function decodeSwapInstruction(data: string) {
  const bytes = decodeBase58(data);
  if (bytes.length < 25 || !SWAP_DISCRIMINATOR.every((byte, index) => bytes[index] === byte)) return null;
  const variant = bytes[8];
  if (variant === undefined || variant > 3) return null;
  let amountInRaw = 0n;
  let minimumOutputRaw = 0n;
  for (let index = 0; index < 8; index += 1) {
    amountInRaw |= BigInt(bytes[9 + index] ?? 0) << BigInt(index * 8);
    minimumOutputRaw |= BigInt(bytes[17 + index] ?? 0) << BigInt(index * 8);
  }
  const directions: PredictSwapDirection[] = ["usdcToYes", "usdcToNo", "yesToUsdc", "noToUsdc"];
  return { direction: directions[variant]!, amountInRaw, minimumOutputRaw };
}

function decodeBase58(value: string): number[] {
  if (!value || value.length > 256) return [];
  let number = 0n;
  for (const character of value) {
    const digit = BASE58_ALPHABET.indexOf(character);
    if (digit < 0) return [];
    number = number * 58n + BigInt(digit);
  }
  const decoded: number[] = [];
  while (number > 0n) {
    decoded.unshift(Number(number & 255n));
    number >>= 8n;
  }
  for (let index = 0; index < value.length && value[index] === "1"; index += 1) decoded.unshift(0);
  return decoded;
}

type TokenBalance = { accountIndex: number; uiTokenAmount: { amount: string } };
type InstructionLike = { programId?: PublicKey | string; data?: string; accounts?: (PublicKey | string)[] };
type AccountKeyLike = PublicKey | { pubkey: PublicKey | string };
export type ParsedSwapTransaction = {
  transaction: { message: { accountKeys: AccountKeyLike[]; instructions: InstructionLike[] } };
  meta: { err: unknown | null; fee: number; preTokenBalances?: TokenBalance[] | null; postTokenBalances?: TokenBalance[] | null } | null;
  blockTime: number | null;
};

export type VerifiedSwapRecord = {
  signature: string;
  market: string;
  direction: PredictSwapDirection;
  amountInRaw: bigint;
  minimumOutputRaw: bigint;
  outputRaw: bigint;
  protocolFeeRaw: bigint;
  networkFeeLamports: number;
  blockTime: number | null;
  status: "confirmed" | "failed";
};

export function parseVerifiedSwap(
  transaction: ParsedSwapTransaction,
  signature: string,
  programId: string,
  signatureError: unknown | null = null,
): VerifiedSwapRecord | null {
  const meta = transaction.meta;
  if (!meta) return null;
  const keys = transaction.transaction.message.accountKeys.map(accountKeyString);
  const instructions = transaction.transaction.message.instructions;
  for (const instruction of instructions) {
    if (accountKeyString(instruction.programId) !== programId || !instruction.data || !instruction.accounts) continue;
    const decoded = decodeSwapInstruction(instruction.data);
    if (!decoded) continue;
    const accounts = instruction.accounts.map(accountKeyString);
    const market = accounts[1];
    if (!market) continue;
    const outputAddress = decoded.direction === "usdcToYes" ? accounts[7]
      : decoded.direction === "usdcToNo" ? accounts[8]
        : accounts[6];
    const daoAddress = accounts[9];
    const creatorAddress = accounts[10];
    const outputIndex = outputAddress ? keys.indexOf(outputAddress) : -1;
    const daoIndex = daoAddress ? keys.indexOf(daoAddress) : -1;
    const creatorIndex = creatorAddress ? keys.indexOf(creatorAddress) : -1;
    const outputDelta = outputIndex >= 0 ? tokenBalanceDelta(meta.preTokenBalances, meta.postTokenBalances, outputIndex) : 0n;
    const protocolFeeRaw = (daoIndex >= 0 ? positive(tokenBalanceDelta(meta.preTokenBalances, meta.postTokenBalances, daoIndex)) : 0n)
      + (creatorIndex >= 0 ? positive(tokenBalanceDelta(meta.preTokenBalances, meta.postTokenBalances, creatorIndex)) : 0n);
    const failed = Boolean(signatureError || meta.err);
    return {
      signature,
      market,
      direction: decoded.direction,
      amountInRaw: decoded.amountInRaw,
      minimumOutputRaw: decoded.minimumOutputRaw,
      outputRaw: failed ? 0n : positive(outputDelta),
      protocolFeeRaw,
      networkFeeLamports: meta.fee,
      blockTime: transaction.blockTime,
      status: failed ? "failed" : "confirmed",
    };
  }
  return null;
}

function accountKeyString(value: PublicKey | string | AccountKeyLike | undefined): string {
  if (!value) return "";
  if (typeof value === "string") return value;
  if ("pubkey" in value) return accountKeyString(value.pubkey);
  return value.toBase58();
}

function tokenBalanceDelta(before: TokenBalance[] | null | undefined, after: TokenBalance[] | null | undefined, accountIndex: number) {
  const amount = (balances: TokenBalance[] | null | undefined) => {
    const raw = balances?.find(balance => balance.accountIndex === accountIndex)?.uiTokenAmount.amount;
    return raw ? BigInt(raw) : 0n;
  };
  return amount(after) - amount(before);
}

function positive(value: bigint) {
  return value > 0n ? value : 0n;
}

export function predictTradeErrorMessage(error: unknown) {
  const value = error as { code?: number; message?: string };
  const message = value?.message ?? "The Devnet swap could not be completed.";
  if (value?.code === 4001 || /user rejected|rejected the request|declined/i.test(message)) return "Wallet request rejected. No successful trade was recorded.";
  if (/insufficient funds|insufficient balance|not enough/i.test(message)) return "Insufficient Devnet SOL or mUSDC/outcome-token balance for this swap and its account rent.";
  if (/slippage|minimum output|6007/i.test(message)) return "The market moved beyond your slippage limit. Refresh the quote before trying again.";
  if (/expired|blockhash not found|block height exceeded/i.test(message)) return "The quote or transaction blockhash expired. Prepare a fresh quote before signing.";
  if (/429|timeout|fetch failed|network|gateway|rpc request failed/i.test(message)) return "Devnet RPC is temporarily unavailable. Check the transaction status before retrying.";
  return message;
}
