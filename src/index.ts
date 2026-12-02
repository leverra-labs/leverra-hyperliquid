// Hyperliquid exchange signing, same wire format as the official Python SDK (tests replay its vectors).
// Runs in the browser or Node; keys never leave the process. Orders are signed by a local agent key that the
// user's wallet approves once (approveAgent). Agents can trade but cannot withdraw.
import { encode } from "@msgpack/msgpack";
import { concat, keccak256, numberToHex, toBytes, zeroAddress, type Hex } from "viem";
import type { PrivateKeyAccount } from "viem/accounts";

export type Net = "mainnet" | "testnet";
export const API: Record<Net, string> = { mainnet: "https://api.hyperliquid.xyz", testnet: "https://api.hyperliquid-testnet.xyz" };

export type Tif = "Gtc" | "Ioc" | "Alo";
export type OrderType = { limit: { tif: Tif } } | { trigger: { isMarket: boolean; triggerPx: string; tpsl: "tp" | "sl" } };
export type OrderWire = { a: number; b: boolean; p: string; s: string; r: boolean; t: OrderType };
export type Action =
	| { type: "order"; orders: OrderWire[]; grouping: "na" | "normalTpsl" }
	| { type: "cancel"; cancels: { a: number; o: number }[] }
	| { type: "updateLeverage"; asset: number; isCross: boolean; leverage: number };

// Python SDK float_to_wire: 8 decimals, trailing zeros dropped.
export const toWire = (x: number) => {
	const s = x.toFixed(8).replace(/\.?0+$/, "");
	return s === "-0" ? "0" : s;
};

// Perp prices: at most 5 significant figures and (6 - szDecimals) decimals. Integers are always valid.
export const roundPx = (px: number, szDecimals: number) =>
	Number.isInteger(px) ? px : Number(Number(px.toPrecision(5)).toFixed(Math.max(0, 6 - szDecimals)));
export const roundSz = (sz: number, szDecimals: number) => Math.floor(sz * 10 ** szDecimals) / 10 ** szDecimals;

export const limitWire = (asset: number, isBuy: boolean, px: number, sz: number, szDecimals: number, reduceOnly: boolean, tif: Tif): OrderWire => ({
	a: asset,
	b: isBuy,
	p: toWire(roundPx(px, szDecimals)),
	s: toWire(roundSz(sz, szDecimals)),
	r: reduceOnly,
	t: { limit: { tif } },
});

// TP/SL: market trigger that closes `sz`. The limit price is only a slippage bound (10% through the trigger).
export const triggerWire = (asset: number, isBuy: boolean, triggerPx: number, sz: number, szDecimals: number, tpsl: "tp" | "sl"): OrderWire => ({
	a: asset,
	b: isBuy,
	p: toWire(roundPx(triggerPx * (isBuy ? 1.1 : 0.9), szDecimals)),
	s: toWire(roundSz(sz, szDecimals)),
	r: true,
	t: { trigger: { isMarket: true, triggerPx: toWire(roundPx(triggerPx, szDecimals)), tpsl } },
});

// Key order matters: the exchange re-encodes actions as type, orders, grouping before hashing.
export const orders = (wires: OrderWire[], grouping: "na" | "normalTpsl" = "na"): Action => ({ type: "order", orders: wires, grouping });

export const order = (asset: number, isBuy: boolean, px: number, sz: number, szDecimals: number, reduceOnly: boolean, tif: Tif): Action => ({
	type: "order",
	orders: [limitWire(asset, isBuy, px, sz, szDecimals, reduceOnly, tif)],
	grouping: "na",
});

export const cancel = (asset: number, oid: number): Action => ({ type: "cancel", cancels: [{ a: asset, o: oid }] });
export const updateLeverage = (asset: number, isCross: boolean, leverage: number): Action => ({ type: "updateLeverage", asset, isCross, leverage });

// connectionId = keccak(msgpack(action) ‖ nonce u64 BE ‖ 0x00, or 0x01 ‖ vault address when trading for a vault/sub-account)
export const actionHash = (action: object, nonce: number, vault?: Hex | null): Hex =>
	keccak256(concat([encode(action), toBytes(numberToHex(BigInt(nonce), { size: 8 })), vault ? concat([new Uint8Array([1]), toBytes(vault)]) : new Uint8Array([0])]));

const split = (sig: Hex) => ({ r: sig.slice(0, 66) as Hex, s: `0x${sig.slice(66, 130)}` as Hex, v: parseInt(sig.slice(130, 132), 16) });

export async function signL1(agent: PrivateKeyAccount, action: object, nonce: number, net: Net, vault?: Hex | null) {
	const sig = await agent.signTypedData({
		domain: { name: "Exchange", version: "1", chainId: 1337, verifyingContract: zeroAddress },
		types: { Agent: [{ name: "source", type: "string" }, { name: "connectionId", type: "bytes32" }] },
		primaryType: "Agent",
		message: { source: net === "mainnet" ? "a" : "b", connectionId: actionHash(action, nonce, vault) },
	});
	return split(sig);
}

// approveAgent is signed by the user's own wallet on whatever chain it is on (signatureChainId).
export function approveAgentTypedData(agentAddress: Hex, nonce: number, net: Net, chainId: number, agentName = "Leverra") {
	const action = {
		type: "approveAgent",
		signatureChainId: numberToHex(chainId),
		hyperliquidChain: net === "mainnet" ? "Mainnet" : "Testnet",
		agentAddress,
		agentName,
		nonce,
	};
	const typed = {
		domain: { name: "HyperliquidSignTransaction", version: "1", chainId, verifyingContract: zeroAddress },
		types: {
			"HyperliquidTransaction:ApproveAgent": [
				{ name: "hyperliquidChain", type: "string" },
				{ name: "agentAddress", type: "address" },
				{ name: "agentName", type: "string" },
				{ name: "nonce", type: "uint64" },
			],
		},
		primaryType: "HyperliquidTransaction:ApproveAgent" as const,
		message: { hyperliquidChain: action.hyperliquidChain, agentAddress, agentName, nonce: BigInt(nonce) },
	};
	return { action, typed };
}

export async function post<T = unknown>(net: Net, path: "info" | "exchange", body: unknown): Promise<T> {
	const r = await fetch(`${API[net]}/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
	const text = await r.text();
	let j: unknown;
	try {
		j = JSON.parse(text);
	} catch {
		throw new Error(text || `HTTP ${r.status}`);
	}
	if (!r.ok) throw new Error(text);
	return j as T;
}

// Exchange replies {status:"ok", response:{data:{statuses:[{error}|{filled}|{resting}]}}} or {status:"err", response:"msg"}.
export function exchangeError(res: { status: string; response: unknown }): string | null {
	if (res.status !== "ok") return String(res.response);
	const statuses = (res.response as { data?: { statuses?: unknown[] } })?.data?.statuses ?? [];
	const err = statuses.find((s): s is { error: string } => typeof s === "object" && s !== null && "error" in s);
	return err ? err.error : null;
}

// Nonces are millisecond timestamps; Hyperliquid rejects reused or stale ones.
export async function sendL1(agent: PrivateKeyAccount, action: Action, net: Net, vault: Hex | null = null) {
	const nonce = Date.now();
	const signature = await signL1(agent, action, nonce, net, vault);
	return post<{ status: string; response: unknown }>(net, "exchange", { action, nonce, signature, vaultAddress: vault });
}
