# Tidy

Your Solana wallet fills up with airdropped junk. Tidy shows which tokens are real, which are junk or lookalikes, and how much SOL you get back by closing the accounts. You review one plan and sign it yourself.

Built for the Coingecko "Long Tail" hackathon, Consumer Apps track. Built from 1 Dec 2026; this is a new project.

![Tidy landing page](docs/home-desktop.png)

![Scan result with the sweep card](docs/shot-desktop.png)

<img src="docs/shot-mobile.png" alt="Tidy on a phone" width="260">

## What it does

1. Paste any Solana wallet address (reading needs no wallet connection).
2. Tidy reads the wallet's token accounts from Solana and asks CoinGecko what each token is worth and how deep its pools are.
3. Every token gets a plain-language verdict:
   - **Empty**: no tokens inside. Closing returns the SOL rent deposit. Pre-selected.
   - **Keep**: a real holding. Never touched.
   - **Junk you may burn**: no trading pool in CoinGecko's onchain data, would sell for under $1 after price impact, or a lookalike (for example an unlisted token calling itself ETH). Never pre-selected; burning needs you to type BURN, and the review lists every token that will be burned.
   - **Not judged or blocked**: NFTs and other whole-number tokens (never judged), frozen accounts, accounts someone else can close, and tokens beyond what one scan checks.
4. Tidy builds the transactions, dry-runs them on the Solana network, shows the result, and asks Phantom to approve the batch. Nothing is sent before that.

## Run it

Needs Node 22 or newer.

```powershell
npm install
copy .env.example .env      # then put your CoinGecko key in COINGECKO_API_KEY
npm run dev                 # http://127.0.0.1:5177
```

No key? Replay mode uses responses recorded from real CoinGecko and Solana calls on 2026-12-04. The page says so in the top bar and above the results:

```powershell
$env:TIDY_MODE="replay"; npm run dev
```

In replay mode press **Try a public wallet** (`Gygj9QQby4j2jryqyqBHvLP7ctv2SaANgh4sCb69BUpA`, 112 token accounts: 5 empty, 99 junk or lookalike, 5 real holdings). A second recorded wallet, `5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9` (4,347 accounts, the "Ethereum" lookalike below), also replays. Currencies: USD, EUR or VND. Replay is read-only: dry-runs and signing need live mode. `npm run record -- <address>` records a wallet with your key.

Tests: `npm test` (offline, no key needed).

## How Coingecko API is used

CoinGecko decides what happens to each token. The key stays on the server; the browser never sees it.

| Endpoint | Used for |
|---|---|
| `GET /onchain/wallets/{address}/balances?networks=solana` | Price, value and total pool reserve per token, paged (Analyst plan or higher) |
| `GET /onchain/networks/solana/tokens/multi/{addresses}` | Up to 50 tokens per call (200 per scan) that the wallet call did not return: price, pool reserve and listing, so "no market" is CoinGecko's answer rather than a gap |
| `GET /simple/price?ids=solana&vs_currencies=...` | SOL price in USD or your currency, to show what the reclaimed SOL is worth |

How it drives the product:
- Each account's value is its own amount times the CoinGecko price. That value and the token's pool reserve give an estimated sale value after price impact (constant-product approximation, `src/core/classify.mjs`). That decides **sell it**, **not worth selling**, or **burnable**.
- A token that is not a listed CoinGecko coin but wears a major symbol, or claims an implausible value, is flagged as a lookalike instead of trusted. In a real wallet we checked, an unlisted token named "Ethereum" showed a value of $185 million.
- "Where this data comes from" lists every CoinGecko call behind the figures: endpoint, parameters, time and response hash.
- Client: retries on 429/5xx, switches host once if the key type is wrong, never logs the key.

Attribution: "Powered by CoinGecko API" with a link, next to the data and in the footer, per the attribution guide.

## How Solana is used

- **Token accounts** are read with `getTokenAccountsByOwner` for both the Token and Token-2022 programs. The real rent deposit of each account is taken from the account itself.
- **Closing and burning** use the SPL Token `CloseAccount` and `Burn` instructions (`@solana/spl-token`). Rent returns to the owner's wallet. Accounts with a balance are burned first, then closed, in the same transaction.
- **Dry run**: each transaction is simulated with `simulateTransaction` before the wallet is asked to sign.
- **Signing** happens in the Phantom extension (`signAndSendAllTransactions`, one approval for the batch; one at a time if the wallet lacks it). The connected wallet must match the checked address. Tidy never sees a private key. Not yet tried with a real wallet.
- Token-2022 accounts go in their own transactions, so one that cannot close does not block ordinary accounts.
- `node scripts/mainnet-dryrun.mjs` builds close and burn+close transactions for real accounts of a public wallet and has a mainnet RPC simulate them. No key, no funds, nothing sent. Runs on 2026-12-04/05: large wallet, 10 real accounts (8 empty, 2 burned first) in one transaction, no error, owner balance +18,735,349 lamports = 18,740,349 rent minus the 5,000 lamport fee; sample wallet, 7 accounts (5 empty, 2 burned first), no error, +14,443,960 lamports = 14,448,960 rent minus 5,000.
- The server re-runs the analysis and re-checks every pick: it refuses Keep tokens, collectibles, accounts that are not this wallet's, and burns the request does not mark as confirmed (the typed BURN check itself happens in the page).

## Limits (read these)

- Estimates, not quotes and not financial advice. Burning is permanent.
- One scan checks the 500 holdings CoinGecko prices for the wallet plus 200 more tokens by address. Anything beyond that is "not judged" and cannot be burned.
- NFTs and other whole-number tokens are never judged or burned.
- A token with no trading pool can still be a receipt from an app (staking, liquidity, a vault). The page says to withdraw those in their app; burning stays your choice.
- Selling is out of scope: Tidy shows what a token would fetch, it does not swap.
- Only Phantom is wired for signing. Token-2022 accounts with unusual extensions may fail the dry run; Tidy then sends nothing for them.
- The default public Solana RPC is rate limited; set `SOLANA_RPC_URL` for big wallets.
- Not affiliated with or endorsed by CoinGecko.

## Layout

`src/core/classify.mjs` pure verdict logic · `server/cg.mjs` CoinGecko client · `server/rpc.mjs` Solana reads · `server/analyze.mjs` join · `server/plan.mjs` + `server/txbuild.mjs` transactions · `web/` the page (plain JS, plus a small Three.js hero scene in `web/scene.js`) · `scripts/record-sample.mjs` re-records the replay sample · `scripts/mainnet-dryrun.mjs` proof that the transactions run on the real Token programs (simulation only, no keys, nothing sent) · `test/` unit tests.

License: MIT.

Built by [@JayM9x](https://x.com/JayM9x).
