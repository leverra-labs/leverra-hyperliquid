# Changelog

## v0.1.0 · 2026-12-02

- First release, extracted from the Leverra terminal (dapp.leverra.app), where it signs every order.
- L1 actions: `signL1`, `sendL1`, `actionHash` (msgpack + nonce + vault flag), with optional `vault` for vault and sub-account trading.
- Order wires: `limitWire` (Gtc / Ioc / Alo), `triggerWire` (TP/SL as reduce-only market triggers), `orders(wires, "na" | "normalTpsl")`, plus `cancel` and `updateLeverage`.
- Number formatting that matches the exchange: `toWire` (Python SDK `float_to_wire`), `roundPx` (5 significant figures, 6 − szDecimals decimals), `roundSz`.
- `approveAgentTypedData`: the EIP-712 payload the user's wallet signs once to approve an agent key.
- `post` for `/info` and `/exchange`, `exchangeError` to pull the first error out of either reply shape.
- Tests replay the official Python SDK signing vectors (L1, vault, limit order, trigger order on mainnet and testnet). `pnpm test:live` signs real actions with a throwaway key and checks the exchange recovers that signer; CI runs it on every push.
