// Tidy server: serves web/ and one JSON endpoint. The CoinGecko key stays here, never in the browser.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createCgClient, CgError } from "./cg.mjs";
import { createRpc } from "./rpc.mjs";
import { analyzeWallet, InputError } from "./analyze.mjs";
import { planCleanup } from "./plan.mjs";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const WEB = join(ROOT, "web");
const MODE = ["live", "record", "replay"].includes(process.env.TIDY_MODE) ? process.env.TIDY_MODE : "live";
const PORT = Number(process.env.PORT) || 5177;
const RECORDINGS = join(ROOT, "recordings");
const REPLAY_ONLY = "Replay mode only has the two recorded sample wallets (USD, EUR or VND). Run Tidy in live mode to scan other wallets.";
const TYPES = {  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".json": "application/json" };

function send(res, status, body, type = "application/json") {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff" });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

async function handleAnalyze(url, res) {
  const address = url.searchParams.get("address") ?? "";
  const currency = url.searchParams.get("currency") ?? "usd";
  const cg = createCgClient({ key: process.env.COINGECKO_API_KEY, plan: process.env.COINGECKO_PLAN, mode: MODE, dir: RECORDINGS });
  const rpc = createRpc({ url: process.env.SOLANA_RPC_URL || undefined, mode: MODE, dir: RECORDINGS });
  try {
    send(res, 200, await analyzeWallet({ address, currency, cg, rpc }));
  } catch (e) {
    if (e instanceof InputError) return send(res, 400, { error: e.message });
    if (MODE === "replay" && (!(e instanceof CgError) || e.code === "NOT_RECORDED")) return send(res, 503, { error: REPLAY_ONLY });
    if (e instanceof CgError) {
      const status = e.code === "NO_KEY" || e.code === "NOT_RECORDED" ? 503 : 502;
      return send(res, status, { error: e.message });
    }
    console.error("analyze failed:", e.message); // message only: never the request headers
    send(res, 502, { error: "Could not read the wallet right now. Try again in a moment." });
  }
}

async function handleStatic(url, res) {
  let rel;
  try {
    rel = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname).replace(/^\/+/, "");
  } catch {
    return send(res, 400, "Bad request", "text/plain");
  }
  const file = normalize(join(WEB, rel));
  if (!file.startsWith(WEB + sep)) return send(res, 403, "Forbidden", "text/plain");
  try {
    send(res, 200, await readFile(file), TYPES[extname(file)] ?? "application/octet-stream");
  } catch {
    send(res, 404, "Not found", "text/plain");
  }
}

async function readJson(req, limit = 64 * 1024) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new InputError("Request too large.");
    chunks.push(c);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    throw new InputError("Body must be JSON.");
  }
}

async function handlePlan(req, res) {
  if (MODE === "replay") return send(res, 503, { error: "Building transactions needs live mode (replay is read-only)." });
  const cg = createCgClient({ key: process.env.COINGECKO_API_KEY, plan: process.env.COINGECKO_PLAN, mode: MODE, dir: RECORDINGS });
  const rpc = createRpc({ url: process.env.SOLANA_RPC_URL || undefined, mode: MODE, dir: RECORDINGS });
  try {
    const b = await readJson(req);
    send(res, 200, await planCleanup({ address: b.address, close: b.close, burn: b.burn, confirmBurn: b.confirmBurn, cg, rpc }));
  } catch (e) {
    if (e instanceof InputError) return send(res, 400, { error: e.message, refused: e.refused ?? [] });
    if (e instanceof CgError) return send(res, 502, { error: e.message });
    console.error("plan failed:", e.message);
    send(res, 502, { error: "Could not prepare the transaction right now. Try again in a moment." });
  }
}

const server = createServer((req, res) => {
  let url;
  try {
    url = new URL(req.url, "http://localhost");
  } catch {
    return send(res, 400, { error: "Bad request" });
  }
  if (req.method === "POST" && url.pathname === "/api/plan") return void handlePlan(req, res);
  if (url.pathname === "/vendor/web3.js") return void readFile(join(ROOT, "node_modules/@solana/web3.js/lib/index.iife.min.js")).then((b) => send(res, 200, b, TYPES[".js"]), () => send(res, 404, "Not found", "text/plain"));
  if (url.pathname.startsWith("/vendor/three/")) {
    const f = url.pathname.slice("/vendor/three/".length);
    if (!/^three.(module|core).js$/.test(f)) return send(res, 404, "Not found", "text/plain");
    return void readFile(join(ROOT, "node_modules/three/build", f)).then((b) => send(res, 200, b, TYPES[".js"]), () => send(res, 404, "Not found", "text/plain"));
  }
  if (req.method !== "GET") return send(res, 405, { error: "GET or POST /api/plan only" });
  if (url.pathname === "/api/analyze") return void handleAnalyze(url, res);
  if (url.pathname === "/api/status") return send(res, 200, { mode: MODE, keyConfigured: Boolean(process.env.COINGECKO_API_KEY) });
  void handleStatic(url, res);
});
server.listen(PORT, "127.0.0.1", () => console.log(`Tidy on http://127.0.0.1:${PORT} (mode: ${MODE})`));
