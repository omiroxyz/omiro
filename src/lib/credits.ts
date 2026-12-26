import { decodeFunctionResult, encodeFunctionData, parseAbi, type Hex } from "viem";
import { CHAIN, isAddress } from "@/config/brand";
import { ETH, ETH_USD_FEED, USDG } from "@/config/contracts";

/* OmiroCredits as the site uses it: its ABI, the signed limit, and pure helpers shared by the pages, the server and the tests. */

export const CREDITS_ABI = parseAbi([
  "struct Account { uint128 balance; uint64 unlockAt; uint32 epoch; uint64 spentUsd; }",
  "struct SpendLimit { address user; address asset; uint32 epoch; uint64 maxUsd; uint64 validUntil; address operator; address payee; }",
  "function depositEth() payable",
  "function depositUsdg(uint256 amount)",
  "function requestWithdrawal(address asset)",
  "function cancelWithdrawal(address asset)",
  "function withdraw(address asset, address to)",
  "function charge(SpendLimit limit, uint64 spentUsd, bytes signature)",
  "function collect(address asset)",
  "function accountOf(address user, address asset) view returns (Account)",
  "function limitDigest(SpendLimit l) view returns (bytes32)",
  "function ethPrice() view returns (uint256)",
  "function depositsOpen() view returns (bool)",
  "function totalCredit(address asset) view returns (uint256)",
  "function earned(address asset) view returns (uint256)",
  "function owner() view returns (address)",
  "function operator() view returns (address)",
  "function payee() view returns (address)",
  "function USDG() view returns (address)",
  "function ETH_USD() view returns (address)",
  "error NotOwner()", "error NotOperator()", "error ZeroAddress()", "error ZeroAmount()", "error UnknownAsset()", "error DepositsClosed()",
  "error OverWalletCap()", "error OverTotalCap()", "error WrongAmountReceived()", "error WithdrawalPending()", "error NoWithdrawalRequested()",
  "error StillWaiting()", "error BadPrice()", "error WrongEpoch()", "error LimitExpired()", "error LimitTooLong()", "error OverSignedLimit()",
  "error NothingNew()", "error BadSignature()", "error PaymentFailed()", "error WrongPair()",
]);
export const ERC20_ABI = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
]);
export const FEED_ABI = parseAbi(["function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)"]);

export type AssetName = "eth" | "usdg";
export const ASSETS = {
  eth: { name: "ETH", address: ETH, decimals: 18, cap: 20_000_000_000_000_000n },
  usdg: { name: "USDG", address: USDG, decimals: 6, cap: 30_000_000n },
} as const;
export const isAsset = (v: unknown): v is AssetName => v === "eth" || v === "usdg";

export type Account = { balance: bigint; unlockAt: number; epoch: number; spentUsd: number };
/** Who may use a limit, and the only address a charge under it can pay. Both are part of what is signed. */
export type Pair = { operator: `0x${string}`; payee: `0x${string}` };
export type SpendLimit = { user: `0x${string}`; asset: AssetName; epoch: number; maxUsd: number; validUntil: number } & Pair;
export const samePair = (a: Pair, b: Pair) => a.operator.toLowerCase() === b.operator.toLowerCase() && a.payee.toLowerCase() === b.payee.toLowerCase();

/** The typed data a wallet shows and signs. `maxUsd` is the total of the whole period, in millionths of a dollar. */
export function limitTypedData(limit: SpendLimit, contract: `0x${string}`) {
  return {
    domain: { name: "OmiroCredits", version: "1", chainId: CHAIN.id, verifyingContract: contract },
    primaryType: "SpendLimit" as const,
    types: {
      SpendLimit: [
        { name: "user", type: "address" },
        { name: "asset", type: "address" },
        { name: "epoch", type: "uint32" },
        { name: "maxUsd", type: "uint64" },
        { name: "validUntil", type: "uint64" },
        { name: "operator", type: "address" },
        { name: "payee", type: "address" },
      ],
    },
    message: { user: limit.user, asset: ASSETS[limit.asset].address, epoch: limit.epoch, maxUsd: BigInt(limit.maxUsd), validUntil: BigInt(limit.validUntil), operator: limit.operator, payee: limit.payee },
  };
}

/** The JSON form of the typed data for eth_signTypedData_v4: wallets want the domain type spelled out and numbers as strings. */
export function limitForWallet(limit: SpendLimit, contract: `0x${string}`) {
  const t = limitTypedData(limit, contract);
  return JSON.stringify({
    ...t,
    types: { EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" }, { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" }], ...t.types },
    message: { ...t.message, maxUsd: String(limit.maxUsd), validUntil: String(limit.validUntil) },
  });
}

/** The limit as the contract takes it. */
export const limitArg = (l: SpendLimit) => ({ user: l.user, asset: ASSETS[l.asset].address, epoch: l.epoch, maxUsd: BigInt(l.maxUsd), validUntil: BigInt(l.validUntil), operator: l.operator, payee: l.payee });

/** Reads a limit out of untrusted JSON; null unless every field has the right form. */
export function parseLimit(v: unknown): SpendLimit | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  const int = (x: unknown, max: number): x is number => typeof x === "number" && Number.isSafeInteger(x) && x >= 0 && x <= max;
  if (!isAddress(o.user) || !isAsset(o.asset) || !int(o.epoch, 0xffffffff) || !int(o.maxUsd, 1e12) || !int(o.validUntil, 1e11) || !isAddress(o.operator) || !isAddress(o.payee)) return null;
  return { user: o.user.toLowerCase() as `0x${string}`, asset: o.asset, epoch: o.epoch, maxUsd: o.maxUsd, validUntil: o.validUntil, operator: o.operator.toLowerCase() as `0x${string}`, payee: o.payee.toLowerCase() as `0x${string}` };
}

/** Value of a balance in millionths of a dollar, rounded down. `price` has 8 decimals; USDG counts as one dollar. */
export const worthMicro = (asset: AssetName, amount: bigint, price: bigint) => Number(asset === "eth" ? (amount * price) / 10n ** 20n : amount);

export const accountCall = (contract: string, user: string, asset: AssetName) => ({
  method: "eth_call",
  params: [{ to: contract, data: encodeFunctionData({ abi: CREDITS_ABI, functionName: "accountOf", args: [user as `0x${string}`, ASSETS[asset].address] }) }, "latest"],
});
export function decodeAccount(data: unknown): Account {
  const a = decodeFunctionResult({ abi: CREDITS_ABI, functionName: "accountOf", data: data as Hex });
  return { balance: a.balance, unlockAt: Number(a.unlockAt), epoch: a.epoch, spentUsd: Number(a.spentUsd) };
}
export const pairCalls = (contract: string) =>
  (["operator", "payee"] as const).map((functionName) => ({ method: "eth_call", params: [{ to: contract, data: encodeFunctionData({ abi: CREDITS_ABI, functionName }) }, "latest"] }));
/** Two answers of pairCalls. Throws when one is missing. */
export function decodePair(operator: unknown, payee: unknown): Pair {
  const one = (data: unknown, functionName: "operator" | "payee") => decodeFunctionResult({ abi: CREDITS_ABI, functionName, data: data as Hex }).toLowerCase() as `0x${string}`;
  return { operator: one(operator, "operator"), payee: one(payee, "payee") };
}
export const feedCall = { method: "eth_call", params: [{ to: ETH_USD_FEED, data: "0xfeaf968c" }, "latest"] };
export function decodeFeed(data: unknown): { price: bigint; updatedAt: number } {
  const r = decodeFunctionResult({ abi: FEED_ABI, functionName: "latestRoundData", data: data as Hex });
  return { price: r[1], updatedAt: Number(r[3]) };
}

/** Plain words for every refusal of the contract. */
export const REFUSALS: Record<string, string> = {
  DepositsClosed: "New deposits are paused. Withdrawals are not.",
  OverWalletCap: "This would lift your credit above the limit for one wallet.",
  OverTotalCap: "The contract is full: all wallets together have reached its limit. Try again later.",
  WithdrawalPending: "A withdrawal is waiting for this asset. Take it out or cancel it first.",
  NoWithdrawalRequested: "Ask for the withdrawal first.",
  StillWaiting: "The one-hour wait is not over yet.",
  ZeroAmount: "Enter an amount above zero.",
  WrongAmountReceived: "The token did not arrive in full, so the deposit was refused.",
  PaymentFailed: "The receiving address refused the payment. Name another address.",
  BadPrice: "The ETH price feed is out of date, so ETH cannot be charged right now.",
};
