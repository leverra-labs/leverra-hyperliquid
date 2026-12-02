# leverra-hyperliquid

A small Hyperliquid exchange signer in TypeScript. It covers agent-key approval, market and limit orders, TP/SL groups, leverage, cancels and vault trading.

- About 130 lines, two dependencies: `viem` and `@msgpack/msgpack`.
- Works in the browser or Node, and keys never leave the process.
- It signs every order in the [Leverra terminal](https://dapp.leverra.app), straight from the browser to `api.hyperliquid.xyz`.

[Leverra](https://leverra.app) is a permissionless on-chain prop firm for perps, with open partner capital pools. Leverra never holds the capital.

## Why trust the signatures

- **Official vectors:** the unit tests replay the signing vectors from the official [hyperliquid-python-sdk](https://github.com/hyperliquid-dex/hyperliquid-python-sdk) on mainnet and testnet: plain L1 action, vault action, limit order and trigger order. The `r`, `s` and `v` values match exactly.
- **Live check:** `pnpm test:live` signs real actions with a throwaway key: an order, a TP/SL group, a cancel, a leverage change and `approveAgent`. For an unknown signer the exchange names the address it recovered, so the test checks that address is ours. It needs no funds or secrets, and CI runs it on every push.

## Install

```sh
npm install github:leverra-labs/leverra-hyperliquid#v0.1.0 viem @msgpack/msgpack
```

## Use

```ts
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { approveAgentTypedData, limitWire, orders, post, sendL1, triggerWire } from "leverra-hyperliquid";

const agent = privateKeyToAccount(generatePrivateKey()); // stays local; can trade, cannot withdraw

// 1. Once: the user's wallet approves the agent.
const nonce = Date.now();
const { action, typed } = approveAgentTypedData(agent.address, nonce, "mainnet", 42161); // the wallet's current chain id
const sig = await wallet.signTypedData(typed); // viem WalletClient, or eth_signTypedData_v4
const signature = { r: sig.slice(0, 66), s: `0x${sig.slice(66, 130)}`, v: parseInt(sig.slice(130, 132), 16) };
await post("mainnet", "exchange", { action, nonce, signature, vaultAddress: null });

// 2. Trade with the agent: market buy + take profit + stop loss as one group.
await sendL1(agent, orders([
  limitWire(asset, true, mid * 1.05, size, szDecimals, false, "Ioc"),
  triggerWire(asset, false, mid * 1.03, size, szDecimals, "tp"),
  triggerWire(asset, false, mid * 0.97, size, szDecimals, "sl"),
], "normalTpsl"), "mainnet");
```

A full runnable version is in [`examples/trade.ts`](examples/trade.ts). It runs on testnet by default.

| Export | Does |
|---|---|
| `limitWire(asset, isBuy, px, sz, szDecimals, reduceOnly, tif)` | limit order wire, price and size rounded to exchange rules |
| `triggerWire(asset, isBuy, triggerPx, sz, szDecimals, "tp" \| "sl")` | reduce-only market trigger, with the limit price 10% through as a slippage bound |
| `orders(wires, grouping)` | order action, keys in the order the exchange hashes them |
| `cancel(asset, oid)`, `updateLeverage(asset, isCross, lev)` | the other actions the terminal sends |
| `signL1(agent, action, nonce, net, vault?)` | EIP-712 "Agent" signature over `actionHash` |
| `sendL1(agent, action, net, vault?)` | sign with a millisecond nonce and POST to `/exchange` |
| `approveAgentTypedData(agent, nonce, net, chainId, name?)` | the payload the user's wallet signs once |
| `post(net, "info" \| "exchange", body)` | thin fetch wrapper with readable errors |
| `exchangeError(reply)` | first error in either reply shape, or `null` |
| `toWire`, `roundPx`, `roundSz` | number formatting the exchange accepts |

## Notes

- **Asset ids:** an asset id is its index in `{"type":"meta"}`. `szDecimals` comes from the same list.
- **Price rounding:** prices may have at most 5 significant figures and `6 − szDecimals` decimals. `roundPx` does that, and integers always pass.
- **Market orders:** Hyperliquid has no true market order. Send an IOC limit order through the book, as the example does.
- **Minimum size:** the exchange's minimum order value applies (currently $10 on most markets). Read it from the error message, not from this library.

## Status

| | |
|---|---|
| Hyperliquid perps signing (orders, TP/SL, leverage, cancel, agents, vaults) | Live in dapp.leverra.app |
| Builder-fee field | In progress |
| HyperCore / HyperEVM routing for partner pools | In progress |

## Development

```sh
pnpm install
pnpm test        # unit tests + Python SDK vectors
pnpm test:live   # signs against the real exchange with a throwaway key
pnpm typecheck
pnpm build
```

Apache-2.0. Security reports: see [SECURITY.md](SECURITY.md).
