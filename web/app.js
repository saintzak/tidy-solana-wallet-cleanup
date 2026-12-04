const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmt = (n, d = 2) => (n === null || n === undefined ? "n/a" : Number(n).toLocaleString("en-US", { maximumFractionDigits: d }));
const usd = (n, d = 2) => (n > 0 && n < 0.01 ? "<$0.01" : "$" +Number(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }));
const short = (s) => `${s.slice(0, 4)}...${s.slice(-4)}`;
const SHOW_MAX = 50;
const SAMPLE = "Gygj9QQby4j2jryqyqBHvLP7ctv2SaANgh4sCb69BUpA";
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const LABEL = { EMPTY: "Empty", KEEP: "Keep", SELL_DUST: "Small, sellable", NOT_WORTH_IT: "Not worth it", UNPRICED: "No market", SUSPECT: "Lookalike", BLOCKED: "Blocked", UNCHECKED: "Not judged", COLLECTIBLE: "Collectible" };
const FEE_LAMPORTS = 5000; // base fee per transaction (one signature)
let MODE = "live";
let S = null;

fetch("/api/status").then((r) => r.json()).then((s) => {
  MODE = s.mode;
  if (MODE === "replay") $("modepill").hidden = false;
}, () => {});

function setMsg(text, info = false) {
  $("msg").textContent = text;
  $("msg").className = info ? "info" : "";
}

$("sample").onclick = () => {
  $("address").value = SAMPLE;
  $("f").requestSubmit();
};

$("f").addEventListener("submit", async (e) => {
  e.preventDefault();
  const address = $("address").value.trim();
  const btn = $("f").querySelector(".cta");
  btn.disabled = true;
  document.body.classList.add("scanning");
  dispatchEvent(new Event("tidy:scan"));
  setMsg("");
  let secs = 0;
  $("out").hidden = false;
  $("out").innerHTML = '<div class="skel"><div class="sk t"></div><div class="sk"></div><div class="sk"></div></div><p class="note" id="elapsed">Scanning the wallet... 0s. Large wallets can take about a minute.</p>';
  const timer = setInterval(() => {
    const el = $("elapsed");
    if (el) el.textContent = `Scanning the wallet... ${++secs}s. Large wallets can take about a minute.`;
  }, 1000);
  try {
    const res = await fetch(`/api/analyze?address=${encodeURIComponent(address)}&currency=${$("currency").value}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Something went wrong");
    S = { data };
    document.body.classList.add("has-results");
    render();
  } catch (err) {
    $("out").hidden = true;
    setMsg(err.message);
  } finally {
    document.body.classList.remove("scanning");
    dispatchEvent(new Event("tidy:idle"));
    clearInterval(timer);
    btn.disabled = false;
  }
});

function hue(s) {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

function avatar(r) {
  if (r.verdict === "EMPTY") return '<span class="av empty" aria-hidden="true">0</span>';
  const t = (r.symbol || r.name || r.mint).replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase() || "?";
  const h = hue(r.mint);
  return `<span class="av" aria-hidden="true" style="background:linear-gradient(135deg,hsl(${h} 85% 68%),hsl(${(h + 55) % 360} 80% 58%))">${esc(t)}</span>`;
}

function itemHtml(r, checked, kind, showWhy = true) {
  if (r.verdict === "EMPTY") {
    // One reason for the whole group lives in its header; each row is just the account and what it returns.
    return `<li class="slim"><input class="cb" type="checkbox" data-pk="${esc(r.pubkey)}" data-k="${kind}" ${checked ? "checked" : ""} aria-label="Select empty account ${esc(short(r.pubkey))}">${avatar(r)}<div class="who"><div class="n"><span class="sym">${esc(short(r.pubkey))}</span>${r.program === "token-2022" ? '<span class="mini">Token-2022</span>' : ""}</div></div><div class="amt">+${fmt(r.reclaimLamports / 1e9, 5)} SOL</div></li>`;
  }
  const title = r.name || short(r.mint);
  const sym = r.symbol ? `<span class="sym">${esc(r.symbol)}</span>` : `<span class="sym">${esc(short(r.mint))}</span>`;
  const tags = [`<span class="tag t-${r.verdict}">${LABEL[r.verdict] ?? r.verdict}</span>`, r.thinLiquidity ? '<span class="tag t-NOT_WORTH_IT">Thin pools</span>' : "", r.program === "token-2022" ? '<span class="mini">Token-2022</span>' : ""].join("");
  const box = kind === "keep" || kind === "other" ? '<span class="nocb"></span>' : `<input class="cb" type="checkbox" data-pk="${esc(r.pubkey)}" data-k="${kind}" ${checked ? "checked" : ""} aria-label="Select ${esc(title)}">`;
  const has = r.valueUsd !== null && r.valueUsd !== undefined;
  // A lookalike's price is the scam's own claim: show it as a claim, never as money.
  const val = r.verdict === "SUSPECT" && has ? `<span class="claim">claims ${usd(r.valueUsd, r.valueUsd >= 100 ? 0 : 2)}</span>` : has ? usd(r.valueUsd) : "no price";
  const sub = r.netSellUsd !== null && r.netSellUsd !== undefined && r.verdict !== "KEEP" ? `sells for ~${usd(r.netSellUsd)}` : "";
  const why = showWhy ? `<p class="why">${esc(r.reason)}</p>` : "";
  return `<li>${box}${avatar(r)}<div class="who"><div class="n">${esc(title)} ${sym} ${tags}</div>${why}</div><div class="amt">${val}${sub ? `<small>${esc(sub)}</small>` : ""}</div></li>`;
}

function groupHtml({ cls, title, sub, rows, kind, checked, tools }) {
  if (!rows.length) return "";
  // Each distinct reason is written out once per group; later rows with the same reason stay compact.
  const said = new Set();
  const shown = rows.slice(0, SHOW_MAX).map((r) => {
    const first = !said.has(r.reason);
    said.add(r.reason);
    return itemHtml(r, checked, kind, first);
  }).join("");
  const more = rows.length > SHOW_MAX ? `<div class="more">Showing ${SHOW_MAX} of ${fmt(rows.length, 0)}.${tools ? " Select all applies to all of them." : kind === "burn" ? " Only the ones shown can be picked; scan again after this sweep for the rest." : ""}</div>` : "";
  const sw = tools ? `<label class="sw"><input type="checkbox" data-all="${kind}" ${checked ? "checked" : ""}> Select all</label>` : "";
  return `<section class="grp ${cls}"><header><h2>${esc(title)}<small>${fmt(rows.length, 0)}</small></h2>${sw}<p class="sub">${esc(sub)}</p></header><ul class="items">${shown}</ul>${more}</section>`;
}

function render() {
  const d = S.data;
  const s = d.summary;
  S.empty = d.rows.filter((r) => r.closable);
  S.burn = d.rows.filter((r) => r.burnable);
  S.sel = { close: new Set(S.empty.map((r) => r.pubkey)), burn: new Set() };
  const keep = d.rows.filter((r) => r.verdict === "KEEP" || r.verdict === "SELL_DUST");
  const other = d.rows.filter((r) => r.verdict === "BLOCKED" || r.verdict === "UNCHECKED" || r.verdict === "COLLECTIBLE");

  const seg = [["c-empty", S.empty.length, "Empty"], ["c-junk", S.burn.length, "Junk"], ["c-keep", keep.length, "Keep"], ["c-other", other.length, "Not judged or blocked"]];
  const bar = seg.filter((x) => x[1]).map((x) => `<i class="${x[0]}" style="flex:${x[1]}" title="${x[2]}: ${x[1]}"></i>`).join("");
  const legend = seg.filter((x) => x[1]).map((x) => `<span><i class="${x[0]}"></i>${x[2]} ${fmt(x[1], 0)}</span>`).join("");

  const tiles = `<div class="tiles"><div class="tile hot"><p class="k">Empty accounts</p><p class="v">${fmt(s.counts.EMPTY ?? 0, 0)}</p><p class="s">${fmt(s.safeReclaim.sol, 5)} SOL inside</p></div>
    <div class="tile"><p class="k">Junk tokens</p><p class="v">${fmt(S.burn.length, 0)}</p><p class="s">${fmt(s.optInReclaim.sol, 5)} SOL more if burned</p></div>
    <div class="tile"><p class="k">Real holdings</p><p class="v">${fmt(keep.length, 0)}</p><p class="s">never touched</p></div></div>`;
  const comp = `<div class="comp"><div class="bar-seg" role="img" aria-label="Wallet composition">${bar}</div><p class="legend">${legend}</p></div>`;
  const cov = d.coverage.notLookedUp ? `<p class="note">This wallet has ${fmt(d.coverage.accounts, 0)} token accounts. CoinGecko priced ${fmt(d.coverage.pricedChecked, 0)} holdings and Tidy looked up ${fmt(d.coverage.lookedUp, 0)} more tokens by address; ${fmt(d.coverage.notLookedUp, 0)} were not checked in this scan and can never be burned here.</p>` : "";
  const replay = d.mode === "replay" ? `<p class="replaynote"><b>Replay.</b> Recorded responses from real CoinGecko and Solana calls made on ${esc((d.receipts[0]?.fetchedAt ?? "").slice(0, 10))}, not live data.</p>` : "";
  const empty = d.rows.length ? "" : '<div class="comp"><p class="note">This wallet has no token accounts. Nothing to tidy.</p></div>';

  const groups = [
    groupHtml({ cls: "safe", title: "Safe to close", sub: "Empty token accounts. Closing them loses nothing and returns the SOL deposit.", rows: S.empty, kind: "close", checked: true, tools: true }),
    groupHtml({ cls: "burn", title: "Junk you may burn", sub: "No market, no real value, or a lookalike name. Burning is permanent, so nothing here is selected for you.", rows: S.burn, kind: "burn", checked: false, tools: false }),
    groupHtml({ cls: "keep", title: "Keep", sub: "Real holdings. Tidy never touches these.", rows: keep, kind: "keep" }),
    groupHtml({ cls: "other", title: "Not judged or blocked", sub: "Collectibles, frozen accounts, accounts only someone else can close, and tokens beyond what one scan checks.", rows: other, kind: "other" }),
  ].join("");

  const rc = d.receipts.map((r) => `<tr><td>${esc(r.id)}</td><td>${esc(r.endpoint.replace(/\/onchain\/wallets\/[^/]+/, "/onchain/wallets/{address}"))} ${esc(JSON.stringify(r.params))}</td><td>${esc(r.fetchedAt.replace("T", " ").slice(0, 19))} UTC</td><td class="h">${esc(r.bodySha256.slice(0, 16))}</td></tr>`).join("");
  const details = `<details class="src"><summary>Where this data comes from (${d.receipts.length} CoinGecko calls)</summary><p class="note">Every price and value above came from these CoinGecko API calls. Mode: ${esc(d.mode)}.</p><table class="rc"><thead><tr><th>Call</th><th>Endpoint</th><th>Fetched</th><th>Response hash</th></tr></thead><tbody>${rc}</tbody></table></details>`;

  $("out").innerHTML = `<div class="grid"><div>${replay}${tiles}${comp}${cov}${empty}${groups}${details}</div><aside class="sweep" id="bar" aria-label="Your sweep"></aside></div>`;
  $("out").hidden = false;
  $("out").onchange = onChange;
  S.lastSol = 0;
  updateBar();
}

function onChange(e) {
  const t = e.target;
  if (t.id === "bc") return; // leaving the BURN box must not rebuild the card under the pointer
  if (t.dataset.all) {
    const set = S.sel[t.dataset.all];
    set.clear();
    if (t.checked) (t.dataset.all === "close" ? S.empty : S.burn).forEach((r) => set.add(r.pubkey));
    $("out").querySelectorAll(`input[data-k="${t.dataset.all}"]`).forEach((c) => (c.checked = t.checked));
  } else if (t.dataset.pk) {
    const set = S.sel[t.dataset.k];
    t.checked ? set.add(t.dataset.pk) : set.delete(t.dataset.pk);
  }
  updateBar();
}

// Estimate only: the server splits by token program, so the real count can be one higher.
function feeText(nc, nb) {
  if (!nc && !nb) return "none";
  const txs = Math.ceil((nc / 18 + nb / 7) - 1e-9);
  const sol = (txs * FEE_LAMPORTS) / 1e9;
  const usd = S.data.solPrice.usd ? ` (~$${fmt(sol * S.data.solPrice.usd, 4)})` : "";
  return `~${fmt(sol, 6)} SOL${usd}`;
}

const lamportsOf = (list, set) => list.filter((r) => set.has(r.pubkey)).reduce((a, r) => a + r.reclaimLamports, 0);

function tween(el, from, to, draw) {
  if (reduced || from === to) return void (el.innerHTML = draw(to));
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / 600);
    el.innerHTML = draw(from + (to - from) * (1 - Math.pow(1 - k, 3)));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function updateBar() {
  const nc = S.sel.close.size;
  const nb = S.sel.burn.size;
  const bar = $("bar");
  const lam = lamportsOf(S.empty, S.sel.close) + lamportsOf(S.burn, S.sel.burn);
  const sol = lam / 1e9;
  const cur = S.data.currency.toUpperCase();
  const local = S.data.solPrice.local ? `about ${fmt(sol * S.data.solPrice.local, cur === "VND" ? 0 : 2)} ${cur}` : S.data.solPrice.usd ? `about $${fmt(sol * S.data.solPrice.usd)}` : "";
  const prevBurn = $("bc")?.value ?? "";
  bar.innerHTML = `<p class="k">You get back</p><div class="big" id="bignum"></div><p class="local">${esc(local)}</p>
    <dl><dt>Accounts to close</dt><dd>${fmt(nc, 0)}</dd><dt>Tokens to burn</dt><dd>${fmt(nb, 0)}</dd><dt>Network fee</dt><dd>${feeText(nc, nb)}</dd></dl>
    ${nb ? `<div class="burnbox"><label for="bc">Burning is permanent. Type BURN to confirm.</label><input type="text" id="bc" placeholder="BURN" autocomplete="off" value="${esc(prevBurn)}"></div>` : ""}
    <button class="cta" id="go" ${nc + nb && MODE !== "replay" ? "" : "disabled"}>${MODE === "replay" ? "Signing needs live mode" : "Review and sign"}</button>
    <p class="small">${MODE === "replay" ? "Replay shows recorded data only. Run Tidy with a CoinGecko key to dry-run and sign." : "You see a dry run before anything is sent."}</p>
    <p class="attr">Prices: <a href="https://www.coingecko.com/en/api/?utm_source=tidy&utm_medium=referral" target="_blank" rel="noopener">Powered by CoinGecko API</a></p>`;
  tween($("bignum"), S.lastSol ?? 0, sol, (v) => `${fmt(v, 5)}<small>SOL</small>`);
  S.lastSol = sol;
  $("go").onclick = review;
}

function provider() {
  return window.phantom?.solana?.isPhantom ? window.phantom.solana : window.solana?.isPhantom ? window.solana : null;
}

function dialog(html) {
  const dlg = $("dlg");
  dlg.innerHTML = html;
  if (!dlg.open) dlg.showModal();
  dlg.querySelector("[data-close]")?.addEventListener("click", () => dlg.close());
  return dlg;
}

async function review() {
  const nb = S.sel.burn.size;
  if (nb && $("bc")?.value.trim() !== "BURN") return setMsg("Type BURN in the box to confirm burning. Burning cannot be undone.");
  setMsg("");
  const p = provider();
  if (!p) return dialog('<h2 id="dlg-t">Phantom wallet needed</h2><p>Tidy signs with the Phantom browser extension. Install and unlock Phantom, then press Review and sign again. You can still scan any wallet without it.</p><div class="acts"><button class="ghost" data-close>Close</button></div>');
  try {
    const r = await p.connect();
    if (r.publicKey.toString() !== S.data.address) return dialog(`<h2 id="dlg-t">Different wallet connected</h2><p>Phantom is connected as <b>${esc(short(r.publicKey.toString()))}</b>, but you scanned <b>${esc(short(S.data.address))}</b>. Switch account in Phantom, or scan your own address.</p><div class="acts"><button class="ghost" data-close>Close</button></div>`);
  } catch {
    return setMsg("Wallet connection was cancelled.");
  }
  $("go").disabled = true;
  setMsg("Preparing and dry-running the transactions...", true);
  try {
    const res = await fetch("/api/plan", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address: S.data.address, close: [...S.sel.close], burn: [...S.sel.burn], confirmBurn: nb > 0 }) });
    const plan = await res.json();
    if (!res.ok) throw new Error(plan.error || "Could not prepare the transaction");
    S.plan = plan;
    const bad = plan.transactions.filter((t) => !t.simulation.ok).length;
    const good = plan.transactions.length - bad;
    const burnRows = S.burn.filter((r) => S.sel.burn.has(r.pubkey));
    const burnList = burnRows.length ? `<p>These ${fmt(burnRows.length, 0)} token${burnRows.length > 1 ? "s" : ""} will be burned for good:</p><ul class="burnlist">${burnRows.map((r) => `<li>${esc(r.name || short(r.mint))} <span class="sym">${esc(r.symbol || short(r.mint))}</span> <span class="mini">${LABEL[r.verdict]}</span></li>`).join("")}</ul>` : "";
    dialog(`<h2 id="dlg-t">Review your sweep</h2><p>${good} transaction${good === 1 ? "" : "s"} ready, closing ${fmt(plan.passedAccounts, 0)} accounts. You get back <b>${fmt(plan.passedReclaimLamports / 1e9, 5)} SOL</b>, minus ~${fmt((good * FEE_LAMPORTS) / 1e9, 6)} SOL in network fees.</p>
      ${burnList}
      <p class="${bad ? "bad" : "ok"}">${bad ? `${bad} transaction(s) failed the dry run and are left out. Nothing will be sent for them.` : "Dry run passed on the Solana network. Nothing has been sent yet."}</p>
      <p class="small">Phantom then asks you to approve ${good > 1 ? "the whole batch" : "it"}.</p>
      <div id="done"></div><div class="acts"><button class="ghost" data-close>Cancel</button><button class="cta" id="sign" ${bad === plan.transactions.length ? "disabled" : ""}>Sign in Phantom</button></div>`);
    $("sign").onclick = sign;
    setMsg("");
  } catch (err) {
    setMsg(err.message);
  } finally {
    $("go").disabled = false;
  }
}

async function sign() {
  const p = provider();
  const done = $("done");
  $("sign").disabled = true;
  const ready = S.plan.transactions.filter((t) => t.simulation.ok);
  const txs = ready.map((t) => window.solanaWeb3.Transaction.from(Uint8Array.from(atob(t.base64), (c) => c.charCodeAt(0))));
  const link = (sig, i) => `<p class="ok">Transaction ${i + 1} sent: <a href="https://solscan.io/tx/${esc(sig)}" target="_blank" rel="noopener">${esc(short(sig))}</a></p>`;
  const out = [];
  try {
    if (txs.length > 1 && typeof p.signAndSendAllTransactions === "function") {
      // One approval in Phantom for the whole sweep.
      const { signatures } = await p.signAndSendAllTransactions(txs);
      signatures.forEach((sig, i) => out.push(sig ? link(sig, i) : `<p class="bad">Transaction ${i + 1} was not sent.</p>`));
    } else {
      for (const [i, tx] of txs.entries()) {
        const { signature } = await p.signAndSendTransaction(tx);
        out.push(link(signature, i));
        done.innerHTML = out.join("");
      }
    }
  } catch (err) {
    out.push(`<p class="bad">Not sent (${esc(err.message || "cancelled")}). Scan again to refresh; a preview expires after about a minute.</p>`);
  }
  done.innerHTML = out.join("") + "<p>Scan the wallet again to see the result.</p>";
}
