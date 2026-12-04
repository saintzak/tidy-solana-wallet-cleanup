// Pure classification of one SPL token account. No network, no I/O.
// Inputs: the account as read from Solana RPC, and the matching CoinGecko balance row (or null).
// Every verdict carries a plain-language reason, so the UI never shows a bare label.

export const DEFAULTS = {
  keepUsd: 10, // at or above this value the token is a real holding
  worthItUsd: 1, // below keep: worth selling only if the net proceeds reach this
  suspectUsd: 1_000_000, // an unlisted token claiming more than this is not believable
  thinRatio: 0.9, // net/value below this means the pool is thin for this position
};

// Symbols that scam tokens like to copy. Used only together with "not listed on CoinGecko".
export const MAJOR_SYMBOLS = new Set(["SOL", "ETH", "BTC", "WBTC", "USDC", "USDT", "BNB", "XRP", "DOGE", "JUP", "BONK", "WIF", "JTO", "PYTH", "RAY"]);

const num = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * Expected USD received when selling `valueUsd` into a pool with total reserve `reserveUsd`.
 * Constant-product approximation with half of the reserve on the token side:
 * received = V * (R/2) / (R/2 + V). An estimate, not a quote.
 */
export function expectedSellUsd(valueUsd, reserveUsd) {
  const v = num(valueUsd);
  const r = num(reserveUsd);
  if (v === null || r === null || v <= 0 || r <= 0) return 0;
  const side = r / 2;
  return (v * side) / (side + v);
}

const isZero = (raw) => typeof raw === "string" && /^0+$/.test(raw);

export function classifyAccount(acct, market, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const lamports = Number.isFinite(Number(acct.lamports)) ? Number(acct.lamports) : 0;
  const base = { pubkey: acct.pubkey, mint: acct.mint, closable: false, burnable: false, needsBurn: false, reclaimLamports: 0, valueUsd: null, netSellUsd: null, thinLiquidity: false };

  if (acct.frozen) {
    return { ...base, verdict: "BLOCKED", reason: "This account is frozen by the token issuer, so it cannot be closed." };
  }
  if (acct.closeAuthority && acct.owner && acct.closeAuthority !== acct.owner) {
    return { ...base, verdict: "BLOCKED", reason: "Someone else holds the right to close this account, so you cannot close it." };
  }
  if (isZero(acct.amountRaw)) {
    return { ...base, verdict: "EMPTY", closable: true, reclaimLamports: lamports, reason: "Empty token account. Closing it returns its rent deposit to you." };
  }
  // Whole, indivisible tokens are usually NFTs or tickets. A missing price says nothing about their worth.
  if (Number(acct.decimals) === 0) {
    return { ...base, verdict: "COLLECTIBLE", reason: "Looks like an NFT or collectible. Tidy does not judge these; manage it in your wallet or a marketplace." };
  }

  const price = market ? num(market.priceUsd) : null;
  const value = market ? num(market.valueUsd) : null;
  if (!market || price === null || value === null) {
    return { ...base, verdict: "UNPRICED", burnable: true, needsBurn: true, reclaimLamports: lamports, reason: "CoinGecko's onchain data shows no trading pool for this token, so there is nowhere to sell it. If it came from an app (staking, liquidity, a vault), withdraw it there instead of burning." };
  }

  const symbol = String(market.symbol || "").toUpperCase();
  const unlisted = !market.coinId;
  if (unlisted && (MAJOR_SYMBOLS.has(symbol) || value > o.suspectUsd)) {
    const why = MAJOR_SYMBOLS.has(symbol) ? `Calls itself ${symbol}, but it is not the token CoinGecko lists under that name.` : "Not a listed coin, yet it shows a value this large.";
    return { ...base, verdict: "SUSPECT", burnable: true, needsBurn: true, reclaimLamports: lamports, valueUsd: value, reason: `${why} Treat it as a lookalike; its price cannot be trusted.` };
  }

  const reserve = num(market.reserveUsd);
  if (reserve === null || reserve <= 0) {
    // Pool depth unknown: no sale estimate, so never call a listed coin worthless.
    const common = { ...base, valueUsd: value };
    if (!unlisted || value >= o.worthItUsd) {
      return { ...common, verdict: "KEEP", reason: "Has a price, but CoinGecko reports no pool depth, so Tidy will not suggest burning it." };
    }
    return { ...common, verdict: "NOT_WORTH_IT", burnable: true, needsBurn: true, reclaimLamports: lamports, reason: `Unlisted, worth under $${o.worthItUsd}, and no pool depth reported. Burning and closing it returns the rent deposit.` };
  }

  const net = expectedSellUsd(value, reserve);
  const thin = value > 0 && net / value < o.thinRatio;
  const common = { ...base, valueUsd: value, netSellUsd: net, thinLiquidity: thin };

  if (value >= o.keepUsd) {
    return { ...common, verdict: "KEEP", reason: thin ? "A real holding, but the pools are thin: selling all of it at once would cost you noticeably." : "A real holding worth keeping." };
  }
  if (net >= o.worthItUsd) {
    return { ...common, verdict: "SELL_DUST", reason: "Small but sellable: you would receive about this much after price impact." };
  }
  return { ...common, verdict: "NOT_WORTH_IT", burnable: true, needsBurn: true, reclaimLamports: lamports, reason: `Selling it would bring in under $${o.worthItUsd} after price impact. Burning and closing it returns the rent deposit instead.` };
}

export function summarize(rows) {
  const counts = {};
  let safe = 0n;
  let optIn = 0n;
  for (const r of rows) {
    counts[r.verdict] = (counts[r.verdict] || 0) + 1;
    if (r.closable) safe += BigInt(r.reclaimLamports);
    else if (r.burnable) optIn += BigInt(r.reclaimLamports);
  }
  return { counts, safeReclaimLamports: safe.toString(), optInReclaimLamports: optIn.toString() };
}
