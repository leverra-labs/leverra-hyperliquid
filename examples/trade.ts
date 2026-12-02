// Approve an agent once, then trade with it. Testnet by default; fund the account at app.hyperliquid-testnet.xyz first.
// USER_KEY=0x... node --experimental-strip-types examples/trade.ts
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

import { approveAgentTypedData, exchangeError, limitWire, orders, post, sendL1, triggerWire, type Net } from "../src/index.ts";

const net: Net = "testnet";
const user = privateKeyToAccount(process.env.USER_KEY as `0x${string}`); // in a browser this is the user's wallet
const agent = privateKeyToAccount(generatePrivateKey()); // keep this one locally; it can trade, never withdraw

// 1. The user's wallet approves the agent (any chain id works; it is only the signing domain).
const nonce = Date.now();
const { action, typed } = approveAgentTypedData(agent.address, nonce, net, 421614);
const s = await user.signTypedData(typed);
const signature = { r: s.slice(0, 66), s: `0x${s.slice(66, 130)}`, v: parseInt(s.slice(130, 132), 16) };
console.log("approve:", await post(net, "exchange", { action, nonce, signature, vaultAddress: null }));

// 2. Asset index and size decimals come from the meta endpoint.
const meta = await post<{ universe: { name: string; szDecimals: number }[] }>(net, "info", { type: "meta" });
const asset = meta.universe.findIndex((u) => u.name === "BTC");
const { szDecimals } = meta.universe[asset]!;
const mids = await post<Record<string, string>>(net, "info", { type: "allMids" });
const mid = Number(mids.BTC);

// 3. Market buy (IOC limit 5% through the mid) with a take profit and stop loss in one group.
const size = 12 / mid; // a little above the $10 minimum
const res = await sendL1(agent, orders([
  limitWire(asset, true, mid * 1.05, size, szDecimals, false, "Ioc"),
  triggerWire(asset, false, mid * 1.03, size, szDecimals, "tp"),
  triggerWire(asset, false, mid * 0.97, size, szDecimals, "sl"),
], "normalTpsl"), net);
console.log("order:", JSON.stringify(res), exchangeError(res) ?? "ok");
