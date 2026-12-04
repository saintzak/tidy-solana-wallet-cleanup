# RESEARCH.md — overlap with the Builder Kit "Wallet interface" recipe

Source read (read-only, nothing executed): `hackathon-kits/long-tail-builder-kit/site/recipes/consumer-wallet/README.md` and a grep of `app.js` in github.com/cg-growth/content, 2026-12-04.

## What the recipe is
A read-only wallet view: total value, allocation bar, per-token price/24h/value, PnL per token, a safety badge (GT Score, mint/freeze authority, top-10 holders, honeypot), tokenized-stock flags, 7-day chart. Data: wallet balances, wallet PnL, tokens/multi, token info, RWA issuers, OHLCV. It states that the page never asks Phantom to sign anything. A grep of its `app.js` found no close/burn/rent/reclaim/sign logic; "dust" appears only as a count of holdings under $1.

## Overlap with Tidy
- Same CoinGecko balances endpoint (`networks=solana`) and the idea of flagging thin or low-liquidity tokens.
- Tidy does not use PnL, OHLCV, RWA or logos, and has no portfolio view, chart or allocation view.

## What Tidy adds that the recipe does not do
- Reads Solana token accounts directly (the CoinGecko balances call does not list empty or unpriced accounts) and computes the real rent deposit per account.
- Turns CoinGecko data into an action: close/burn verdicts, estimated sale value after price impact, lookalike detection by comparing symbol with CoinGecko's coin listing.
- Builds, dry-runs and signs close/burn transactions (Phantom), with server-side re-validation.
- Verified: dry-run on real Token programs (`scripts/mainnet-dryrun.mjs`).

## Verdict and remaining risk
Not a reskin: different job (act, not view), different Solana usage (token program instructions, not read-only connect). Residual risk: a judge may see "balances + safety" as the recipe's idea. Mitigation in the demo and README: lead with reclaimed SOL and the signed transaction, not with holdings.

## CoinGecko's role, deepened (2026-12-05)
Built: tokens the wallet call does not return are looked up with `/onchain/networks/solana/tokens/multi/{addresses}` (50 per call, 200 per scan), so "no market" is CoinGecko's answer, not a gap. Verified live on the sample wallet: 4 calls, HTTP 200, 172 of 200 tokens found. The recipe does not use this endpoint.

Still an idea (not built): `/onchain/networks/solana/tokens/{address}/info` for SUSPECT rows to show GT Score / honeypot flags. About one call per suspect row; not yet called by Tidy.
