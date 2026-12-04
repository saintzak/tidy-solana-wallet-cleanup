// Records real CoinGecko + Solana responses for the replay sample. Needs COINGECKO_API_KEY in the environment.
// Usage: npm run record -- [address] [currency ...]
import { createCgClient } from "../server/cg.mjs";
import { createRpc } from "../server/rpc.mjs";
import { analyzeWallet } from "../server/analyze.mjs";

const [address = "Gygj9QQby4j2jryqyqBHvLP7ctv2SaANgh4sCb69BUpA", ...rest] = process.argv.slice(2);
const currencies = rest.length ? rest : ["usd", "vnd", "eur"];
const dir = new URL("../recordings", import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1");

for (const currency of currencies) {
  const t0 = Date.now();
  const cg = createCgClient({ key: process.env.COINGECKO_API_KEY, plan: process.env.COINGECKO_PLAN, mode: "record", dir });
  const timed = { ...cg, get: async (p, q) => { const t = Date.now(); const r = await cg.get(p, q); console.log(`  ${r.id} ${Date.now() - t}ms ${p.slice(0, 60)}`); return r; }, receipts: cg.receipts, mode: cg.mode };
  const rpc = createRpc({ url: process.env.SOLANA_RPC_URL || undefined, mode: "record", dir });
  const r = await analyzeWallet({ address, currency, cg: timed, rpc });
  console.log(currency, `${Date.now() - t0}ms`, JSON.stringify(r.coverage), JSON.stringify(r.summary.counts));
}
