import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyAccount, expectedSellUsd, summarize } from "../src/core/classify.mjs";

const acct = (o = {}) => ({ pubkey: "ACC", mint: "MINT", amountRaw: "1000000", decimals: 6, frozen: false, lamports: 2039280, ...o });
const mkt = (o = {}) => ({ priceUsd: 1, valueUsd: 5, coinId: "some-coin", reserveUsd: 1_000_000, symbol: "ABC", name: "Abc", ...o });

test("expectedSellUsd: constant-product, half the reserve per side (hand-computed)", () => {
  // V=1000, R=200000 -> side 100000 -> 1000 * 100000/101000 = 990.099...
  assert.ok(Math.abs(expectedSellUsd(1000, 200000) - 990.0990099) < 1e-6);
  assert.equal(expectedSellUsd(1000, 0), 0);
  assert.equal(expectedSellUsd(1000, null), 0);
  assert.equal(expectedSellUsd(0, 5000), 0);
});

test("empty account is closable and reclaims its own lamports", () => {
  const r = classifyAccount(acct({ amountRaw: "0", lamports: 2039280 }), null);
  assert.equal(r.verdict, "EMPTY");
  assert.equal(r.closable, true);
  assert.equal(r.reclaimLamports, 2039280);
  assert.equal(r.needsBurn, false);
});

test("empty wins over missing market data", () => {
  assert.equal(classifyAccount(acct({ amountRaw: "0" }), mkt({ priceUsd: null })).verdict, "EMPTY");
});

test("frozen account is blocked and never closable", () => {
  const r = classifyAccount(acct({ frozen: true, amountRaw: "0" }), null);
  assert.equal(r.verdict, "BLOCKED");
  assert.equal(r.closable, false);
  assert.equal(r.reclaimLamports, 0);
});

test("close authority held by someone else -> BLOCKED; held by owner -> still closable", () => {
  assert.equal(classifyAccount(acct({ amountRaw: "0", owner: "ME", closeAuthority: "OTHER" }), null).verdict, "BLOCKED");
  assert.equal(classifyAccount(acct({ amountRaw: "0", owner: "ME", closeAuthority: "ME" }), null).verdict, "EMPTY");
});

test("no market row or null price -> UNPRICED, burnable (opt-in), needs burn", () => {
  for (const m of [null, mkt({ priceUsd: null, valueUsd: null })]) {
    const r = classifyAccount(acct(), m);
    assert.equal(r.verdict, "UNPRICED");
    assert.equal(r.closable, false);
    assert.equal(r.burnable, true);
    assert.equal(r.needsBurn, true);
  }
});

test("value at or above keep threshold -> KEEP, not closable or burnable", () => {
  const r = classifyAccount(acct(), mkt({ valueUsd: 10 }), { keepUsd: 10 });
  assert.equal(r.verdict, "KEEP");
  assert.equal(r.burnable, false);
});

test("thin liquidity on a KEEP row is flagged", () => {
  // V=500, R=1000 -> side 500 -> net 250 = 50% of value
  const r = classifyAccount(acct(), mkt({ valueUsd: 500, reserveUsd: 1000 }));
  assert.equal(r.verdict, "KEEP");
  assert.equal(r.thinLiquidity, true);
});

test("dust whose net sell value >= worthIt threshold -> SELL_DUST", () => {
  const r = classifyAccount(acct(), mkt({ valueUsd: 3, reserveUsd: 1_000_000 }), { keepUsd: 10, worthItUsd: 1 });
  assert.equal(r.verdict, "SELL_DUST");
  assert.ok(r.netSellUsd > 2.9 && r.netSellUsd < 3);
});

test("boundary: net exactly equal to worthIt is SELL_DUST, just below is NOT_WORTH_IT", () => {
  // choose R huge so net ~= V; V=1.0 with worthIt 1 -> net slightly < 1 -> NOT_WORTH_IT
  assert.equal(classifyAccount(acct(), mkt({ valueUsd: 1, reserveUsd: 1e12 }), { worthItUsd: 1 }).verdict, "NOT_WORTH_IT");
  assert.equal(classifyAccount(acct(), mkt({ valueUsd: 1.0001, reserveUsd: 1e12 }), { worthItUsd: 1 }).verdict, "SELL_DUST");
});

test("tiny value -> NOT_WORTH_IT and burnable", () => {
  const r = classifyAccount(acct(), mkt({ valueUsd: 0.02 }));
  assert.equal(r.verdict, "NOT_WORTH_IT");
  assert.equal(r.burnable, true);
});

test("unlisted token wearing a major symbol is SUSPECT even with a huge fake price", () => {
  const r = classifyAccount(acct(), mkt({ coinId: null, symbol: "ETH", name: "Ethereum", valueUsd: 185_000_000, reserveUsd: 101_000_000 }));
  assert.equal(r.verdict, "SUSPECT");
  assert.equal(r.burnable, true);
  assert.match(r.reason, /ETH/);
});

test("unlisted token with implausibly large value is SUSPECT", () => {
  assert.equal(classifyAccount(acct(), mkt({ coinId: null, symbol: "ZZZ", valueUsd: 5_000_000 })).verdict, "SUSPECT");
});

test("listed token with a major-looking symbol is not suspect", () => {
  assert.equal(classifyAccount(acct(), mkt({ coinId: "ethereum", symbol: "ETH", valueUsd: 50 })).verdict, "KEEP");
});

test("garbage input does not throw", () => {
  assert.equal(classifyAccount(acct({ amountRaw: "abc" }), null).verdict, "UNPRICED");
  assert.equal(classifyAccount(acct(), mkt({ valueUsd: "NaN", priceUsd: "x" })).verdict, "UNPRICED");
});

test("whole, indivisible token (decimals 0) is a COLLECTIBLE, never burnable, priced or not", () => {
  for (const m of [null, mkt({ valueUsd: 0.01 })]) {
    const r = classifyAccount(acct({ decimals: 0, amountRaw: "1" }), m);
    assert.equal(r.verdict, "COLLECTIBLE");
    assert.equal(r.burnable, false);
    assert.equal(r.closable, false);
  }
});

test("listed coin with unknown pool depth is never burnable, even when tiny", () => {
  for (const reserveUsd of [null, 0, undefined]) {
    const r = classifyAccount(acct(), mkt({ valueUsd: 0.5, reserveUsd }));
    assert.equal(r.verdict, "KEEP");
    assert.equal(r.burnable, false);
  }
});

test("unlisted token with unknown pool depth: burnable only under the worth-it threshold", () => {
  assert.equal(classifyAccount(acct(), mkt({ coinId: null, valueUsd: 0.2, reserveUsd: null })).burnable, true);
  assert.equal(classifyAccount(acct(), mkt({ coinId: null, valueUsd: 4, reserveUsd: null })).verdict, "KEEP");
});

test("summarize totals lamports of selected closable accounts only", () => {
  const rows = [
    { verdict: "EMPTY", closable: true, burnable: false, reclaimLamports: 2039280 },
    { verdict: "EMPTY", closable: true, burnable: false, reclaimLamports: 2039280 },
    { verdict: "NOT_WORTH_IT", closable: false, burnable: true, reclaimLamports: 2039280 },
    { verdict: "KEEP", closable: false, burnable: false, reclaimLamports: 0 },
  ];
  const s = summarize(rows);
  assert.equal(s.safeReclaimLamports, 4078560n.toString());
  assert.equal(s.optInReclaimLamports, 2039280n.toString());
  assert.equal(s.counts.EMPTY, 2);
});
