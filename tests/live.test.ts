// Live check against the real exchange, no funds needed: for an unknown signer Hyperliquid's error names the
// address it recovered, so a fresh random key must come back in the reply. Run: pnpm test:live
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { describe, expect, it } from "vitest";

import { approveAgentTypedData, cancel, limitWire, orders, post, sendL1, triggerWire, updateLeverage, type Net } from "../src/index.js";

const agent = privateKeyToAccount(generatePrivateKey());
const recovered = (r: unknown, addr: string) => expect(JSON.stringify(r).toLowerCase()).toContain(addr.slice(2).toLowerCase());

describe.each(["testnet", "mainnet"] as Net[])("%s", (net) => {
  it("recovers our signer for order, TP/SL group, cancel and leverage", async () => {
    for (const action of [
      orders([limitWire(0, true, 50000, 0.001, 5, false, "Gtc")]),
      orders([limitWire(0, true, 50000, 0.001, 5, false, "Gtc"), triggerWire(0, false, 55000, 0.001, 5, "tp"), triggerWire(0, false, 45000.5, 0.001, 5, "sl")], "normalTpsl"),
      cancel(0, 1),
      updateLeverage(0, true, 10),
    ]) recovered(await sendL1(agent, action, net), agent.address);
  }, 30_000);

  it("recovers the user for approveAgent", async () => {
    const user = privateKeyToAccount(generatePrivateKey());
    const nonce = Date.now();
    const { action, typed } = approveAgentTypedData(agent.address, nonce, net, 421614);
    const s = await user.signTypedData(typed);
    const signature = { r: s.slice(0, 66), s: `0x${s.slice(66, 130)}`, v: parseInt(s.slice(130, 132), 16) };
    recovered(await post(net, "exchange", { action, nonce, signature, vaultAddress: null }), user.address);
  }, 30_000);
});
