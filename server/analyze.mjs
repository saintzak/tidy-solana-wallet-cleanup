// Join Solana token accounts with CoinGecko market data, classify, summarise. One call = one report.
import { classifyAccount, summarize } from "../src/core/classify.mjs";
import { isAddress } from "./rpc.mjs";

const MAX_PAGES = 5; // 500 priced holdings from the wallet balances call; documented limit
const PAGE_SIZE = 100;
const LOOKUP_CHUNK = 50; // tokens/multi accepts up to 50 addresses per call (Analyst plan and up)
const MAX_LOOKUP = 200; // at most 4 extra calls per scan for tokens the balances call did not return
const LAMPORTS = 1e9;

export class InputError extends Error {}

// Value of this one account (not the wallet's whole holding of the mint).
function accountValueUsd(acct, priceUsd) {
  const p = Number(priceUsd);
  if (priceUsd === null || priceUsd === undefined || !Number.isFinite(p)) return null;
  const amount = Number(BigInt(acct.amountRaw)) / 10 ** Number(acct.decimals || 0);
  return amount * p;
}

const marketFrom = (acct, m) => ({ priceUsd: m.price_usd, valueUsd: accountValueUsd(acct, m.price_usd), coinId: m.coingecko_coin_id, reserveUsd: m.total_reserve_in_usd, symbol: m.symbol, name: m.name });

export async function analyzeWallet({ address, currency = "usd", cg, rpc, opts = {} }) {
  if (!isAddress(address)) throw new InputError("That does not look like a Solana address (32-44 base58 characters).");
  const cur = String(currency).toLowerCase();
  if (!/^[a-z]{3,5}$/.test(cur)) throw new InputError("Unsupported currency code.");

  const accounts = await rpc.tokenAccounts(address);

  // 1. Wallet balances: CoinGecko prices what it knows about this wallet, highest value first, pages of 100.
  const byMint = new Map();
  let totalHoldings = null;
  let lastPageFull = false;
  if (accounts.length) {
    for (let page = 1; page <= MAX_PAGES; page++) {
      const { id, body } = await cg.get(`/onchain/wallets/${address}/balances`, { networks: "solana", token_type: "non_native", per_page: PAGE_SIZE, page });
      const a = body?.data?.attributes ?? {};
      const reported = Number(a.total_holdings);
      totalHoldings = Number.isFinite(reported) && a.total_holdings !== null && a.total_holdings !== undefined ? reported : null;
      const rows = a.balances ?? [];
      for (const b of rows) byMint.set(b.address, { ...b, receipt: id });
      lastPageFull = rows.length >= PAGE_SIZE;
      if (!rows.length) break;
      if (totalHoldings !== null ? byMint.size >= totalHoldings : !lastPageFull) break;
    }
  }
  // Without a reported total, a full last page means there may be more.
  const partial = totalHoldings !== null ? totalHoldings > byMint.size : lastPageFull;

  // 2. Token lookup: tokens with a balance that the wallet call did not return get looked up by address,
  //    so "no market" is CoinGecko's answer, not a gap in what we fetched.
  const needLookup = [...new Set(accounts.filter((x) => !byMint.has(x.mint) && !/^0+$/.test(x.amountRaw) && Number(x.decimals) > 0 && !x.frozen).map((x) => x.mint))];
  const lookedUp = new Set(needLookup.slice(0, MAX_LOOKUP));
  const found = new Map();
  const chunks = [];
  for (let i = 0; i < lookedUp.size; i += LOOKUP_CHUNK) chunks.push([...lookedUp].slice(i, i + LOOKUP_CHUNK));
  for (const chunk of chunks) {
    const { id, body } = await cg.get(`/onchain/networks/solana/tokens/multi/${chunk.join(",")}`, {});
    for (const t of body?.data ?? []) {
      const at = t.attributes ?? {};
      if (at.address) found.set(at.address, { ...at, receipt: id });
    }
  }

  const priceCall = await cg.get("/simple/price", { ids: "solana", vs_currencies: cur === "usd" ? "usd" : `usd,${cur}` });
  const sol = priceCall.body?.solana ?? {};
  const solUsd = Number(sol.usd) || null;
  const solLocal = Number(sol[cur]) || null;

  const rows = accounts.map((acct) => {
    const m = byMint.get(acct.mint) ?? found.get(acct.mint) ?? null;
    const market = m ? marketFrom(acct, m) : null;
    let r = classifyAccount(acct, market, opts);
    // Not in the wallet call and not looked up (over the lookup cap): "not judged", never "worthless".
    if (!m && r.verdict === "UNPRICED" && !lookedUp.has(acct.mint)) {
      r = { ...r, verdict: "UNCHECKED", burnable: false, needsBurn: false, reclaimLamports: 0, reason: "This wallet has more tokens than Tidy checks in one scan. Not judged." };
    }
    return { ...r, symbol: market?.symbol ?? null, name: market?.name ?? null, decimals: acct.decimals, amountRaw: acct.amountRaw, program: acct.program, receipt: m?.receipt ?? null };
  });
  rows.sort((a, b) => (b.valueUsd ?? -1) - (a.valueUsd ?? -1));

  const s = summarize(rows);
  const toSol = (l) => Number(l) / LAMPORTS;
  const money = (lamports) => ({ lamports, sol: toSol(lamports), usd: solUsd ? toSol(lamports) * solUsd : null, local: solLocal ? toSol(lamports) * solLocal : null });

  return {
    address,
    currency: cur,
    generatedAt: new Date().toISOString(),
    mode: cg.mode,
    coverage: { accounts: accounts.length, pricedChecked: byMint.size, totalHoldingsReportedByCoinGecko: totalHoldings, lookedUp: lookedUp.size, foundByLookup: found.size, notLookedUp: needLookup.length - lookedUp.size, partial },
    solPrice: { usd: solUsd, local: solLocal, receipt: priceCall.id },
    summary: { counts: s.counts, safeReclaim: money(s.safeReclaimLamports), optInReclaim: money(s.optInReclaimLamports) },
    rows,
    receipts: cg.receipts.map(({ id, endpoint, params, fetchedAt, status, bodySha256, source }) => ({ id, endpoint, params, fetchedAt, status, bodySha256, source })),
  };
}
