import { privateKeyToAccount } from "viem/accounts";
import { recoverTypedDataAddress, zeroAddress, type Hex } from "viem";
import { describe, expect, it } from "vitest";

import { actionHash, approveAgentTypedData, cancel, exchangeError, limitWire, orders, roundPx, roundSz, signL1, toWire, triggerWire, updateLeverage, type OrderWire } from "../src/index.js";

// Vectors from hyperliquid-python-sdk tests/signing_test.py (same key, actions and nonce 0).
const wallet = privateKeyToAccount("0x0123456789012345678901234567890123456789012345678901234567890123");
const big = (h: string) => BigInt(h);
const same = (sig: { r: Hex; s: Hex; v: number }, r: string, s: string, v: number) => {
  expect(big(sig.r)).toBe(big(r));
  expect(big(sig.s)).toBe(big(s));
  expect(sig.v).toBe(v);
};

describe("Python SDK vectors", () => {
  const dummy = { type: "dummy", num: 100_000_000_000 }; // float_to_int_for_hashing(1000)
  it("signs an L1 action", async () => {
    same(await signL1(wallet, dummy, 0, "mainnet"), "0x53749d5b30552aeb2fca34b530185976545bb22d0b3ce6f62e31be961a59298", "0x755c40ba9bf05223521753995abb2f73ab3229be8ec921f350cb447e384d8ed8", 27);
    same(await signL1(wallet, dummy, 0, "testnet"), "0x542af61ef1f429707e3c76c5293c80d01f74ef853e34b76efffcb57e574f9510", "0x17b8b32f086e8cdede991f1e2c529f5dd5297cbe8128500e00cbaf766204a613", 28);
  });
  it("signs for a vault", async () => {
    const vault = "0x1719884eb866cb12b2287399b15f7db5e7d775ea";
    same(await signL1(wallet, dummy, 0, "mainnet", vault), "0x3c548db75e479f8012acf3000ca3a6b05606bc2ec0c29c50c515066a326239", "0x4d402be7396ce74fbba3795769cda45aec00dc3125a984f2a9f23177b190da2c", 28);
    same(await signL1(wallet, dummy, 0, "testnet", vault), "0xe281d2fb5c6e25ca01601f878e4d69c965bb598b88fac58e475dd1f5e56c362b", "0x7ddad27e9a238d045c035bc606349d075d5c5cd00a6cd1da23ab5c39d4ef0f60", 27);
  });
  it("signs a limit order", async () => {
    const action = orders([limitWire(1, true, 100, 100, 4, false, "Gtc")]);
    same(await signL1(wallet, action, 0, "mainnet"), "0xd65369825a9df5d80099e513cce430311d7d26ddf477f5b3a33d2806b100d78e", "0x2b54116ff64054968aa237c20ca9ff68000f977c93289157748a3162b6ea940e", 28);
    same(await signL1(wallet, action, 0, "testnet"), "0x82b2ba28e76b3d761093aaded1b1cdad4960b3af30212b343fb2e6cdfa4e3d54", "0x6b53878fc99d26047f4d7e8c90eb98955a109f44209163f52d8dc4278cbbd9f5", 27);
  });
  it("signs a trigger (stop loss) order", async () => {
    const w: OrderWire = { a: 1, b: true, p: "100", s: "100", r: false, t: { trigger: { isMarket: true, triggerPx: "103", tpsl: "sl" } } };
    same(await signL1(wallet, orders([w]), 0, "mainnet"), "0x98343f2b5ae8e26bb2587daad3863bc70d8792b09af1841b6fdd530a2065a3f9", "0x6b5bb6bb0633b710aa22b721dd9dee6d083646a5f8e581a20b545be6c1feb405", 27);
    same(await signL1(wallet, orders([w]), 0, "testnet"), "0x971c554d917c44e0e1b6cc45d8f9404f32172a9d3b3566262347d0302896a2e4", "0x206257b104788f80450f8e786c329daa589aa0b32ba96948201ae556d5637eac", 28);
  });
});

describe("wire helpers", () => {
  it("formats numbers like float_to_wire", () => {
    expect(toWire(1)).toBe("1");
    expect(toWire(0.1 + 0.2)).toBe("0.3");
    expect(toWire(-0)).toBe("0");
    expect(toWire(123.456789123)).toBe("123.45678912");
  });
  it("rounds prices to 5 significant figures and 6 - szDecimals decimals", () => {
    expect(roundPx(60123.456, 5)).toBe(60123);
    expect(roundPx(1.234567, 2)).toBe(1.2346);
    expect(roundPx(0.000123456, 0)).toBe(0.000123);
    expect(roundPx(60000, 5)).toBe(60000);
    expect(roundSz(0.123456, 3)).toBe(0.123);
  });
  it("builds TP/SL as reduce-only market triggers with a 10% slippage bound", () => {
    expect(triggerWire(0, false, 50000, 0.01, 5, "sl")).toEqual({ a: 0, b: false, p: "45000", s: "0.01", r: true, t: { trigger: { isMarket: true, triggerPx: "50000", tpsl: "sl" } } });
    expect(Object.keys(orders([], "normalTpsl"))).toEqual(["type", "orders", "grouping"]);
  });
  it("builds cancel and leverage actions in exchange key order", () => {
    expect(cancel(3, 42)).toEqual({ type: "cancel", cancels: [{ a: 3, o: 42 }] });
    expect(Object.keys(updateLeverage(0, true, 10))).toEqual(["type", "asset", "isCross", "leverage"]);
  });
  it("changes the hash with the vault flag", () => {
    const a = cancel(0, 1);
    expect(actionHash(a, 1)).not.toBe(actionHash(a, 1, "0x1719884eb866cb12b2287399b15f7db5e7d775ea"));
    expect(actionHash(a, 1, null)).toBe(actionHash(a, 1));
  });
});

describe("approveAgent", () => {
  it("is signed by the user wallet on its own chain", async () => {
    const agent = "0x00000000000000000000000000000000000000a1";
    const { action, typed } = approveAgentTypedData(agent, 1700000000000, "mainnet", 42161);
    expect(action).toMatchObject({ type: "approveAgent", signatureChainId: "0xa4b1", hyperliquidChain: "Mainnet", agentAddress: agent, agentName: "Leverra" });
    expect(typed.domain).toEqual({ name: "HyperliquidSignTransaction", version: "1", chainId: 42161, verifyingContract: zeroAddress });
    const sig = await wallet.signTypedData(typed);
    expect(await recoverTypedDataAddress({ ...typed, signature: sig })).toBe(wallet.address);
  });
});

describe("exchangeError", () => {
  it("finds errors in either reply shape", () => {
    expect(exchangeError({ status: "err", response: "User or API Wallet 0xabc does not exist." })).toMatch(/does not exist/);
    expect(exchangeError({ status: "ok", response: { data: { statuses: [{ resting: { oid: 1 } }, { error: "Order must have minimum value of $10." }] } } })).toMatch(/minimum/);
    expect(exchangeError({ status: "ok", response: { data: { statuses: [{ filled: { oid: 1 } }] } } })).toBeNull();
  });
});
