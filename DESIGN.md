# DESIGN.md: Tidy (v3)

## 1. Product and audience
Tidy cleans a Solana wallet: it shows which tokens are real, which are junk or lookalikes, and how much SOL comes back from closing their accounts, then builds one plan the owner approves in Phantom. Users are people new to crypto whose wallets filled with airdropped junk; the listing asks "could someone new to crypto use it without help?". Journeys: paste address, read verdicts, pick, review, approve. Stack: plain HTML/CSS/JS served by a small Node server, Three.js only for the hero. No webfonts, no UI framework. Target: WCAG AA, keyboard reachable, works at 390 px.

## 2. Brand personality
- **Calm about money**: big plain numbers, one accent for "money back". Never casino colors or confetti.
- **Straight talk**: every verdict has a one-line reason in plain words. Never "ATA", "lamports" or "mint" in primary copy.
- **Careful**: burning is amber, never pre-selected, typed confirmation, full list in review. Never a one-click "clean everything".
- **Honest about limits**: replay, unchecked tokens and estimates are labelled where they show. Never a number without its source.

## 3. Creative concept
**Night sweep**: deep ink background, one mint accent that only ever means "SOL coming back", tokens as small coloured chips that the hero scene sweeps into a coin. The animation is the product metaphor.

Directions considered:
1. Paper ledger (v1, dropped): calm but read as a form; too bare next to rivals.
2. Neon terminal (rejected): dense green-on-black, reads as a trading tool and scares newcomers.
3. Night sweep (chosen): dark suits the crypto audience; a single accent keeps money legible.

References studied (live pages, 2026-12-04, 1440 px or 800 px pane). Principles only; no copied identity.
| Product | What it does well | Principle taken | Rejected |
|---|---|---|---|
| revoke.cash | Direct competitor pattern (EVM approval cleanup): one promise in the headline, address search as the main action | Lead with the outcome, put the address field above the fold | Tweet-card social proof, yellow highlighter brand |
| sol-incinerator.com | Same job on Solana; a single "??? SOL" number before connecting | The reclaimable SOL figure is the hero of the results | Pixel-art game styling, connect-wallet-first flow (Tidy reads without connecting) |
| phantom.com | Friendly 3D objects around a soft card, rounded pills | Rounded, soft 3D objects make crypto feel safe | Pastel lilac identity, marketing-only hero with no product |
| jup.ag | Dense dark UI where one lime button is the only bright thing | One saturated accent reserved for the primary action | Sidebar-heavy trading layout |
| zerion.io | Real product screen as the hero image; big balance number in the UI | Show the real product state, big tabular number for money | Bright blue gradient and mascot illustration |
| linear.app | Near-black, restrained type, hairline borders, product shown in a frame | Hairline 1 px borders and quiet greys carry structure instead of shadows | Enterprise feature-grid density |
| raycast.com | One bold graphic behind a centred headline, compact nav in a framed bar | One strong visual moment per page, everything else quiet | Full-bleed red brand graphic |

## 4. Design principles (priority order)
1. Safety beats speed: nothing irreversible is pre-selected or one click away.
2. The SOL-back number is the loudest thing on the results screen.
3. Every figure has a source (CoinGecko call list) and every verdict a reason.
4. Say a thing once: a reason shared by many rows is written on the first row only; empty accounts are one-line rows.
5. Mint means money back; amber means permanent; coral means junk or fake. Colours never swap roles.
6. Mobile keeps the action in reach: sticky bottom sweep bar.

## 5. Typography system
System stack (`Segoe UI Variable Display`, `SF Pro Display`, `Segoe UI`, Inter, system-ui), no download. Mono (`ui-monospace`, Consolas) for addresses and the address field. Scale: h1 clamp(36-62 px) with `text-wrap: balance`, 0.035 em tight tracking; big SOL 60 px (34 px mobile); group titles 18 px; body 16 px; reasons 14 px; meta 12-13 px. Tabular numerals everywhere.

## 6. Color system
| Token | Value | Use |
|---|---|---|
| bg | #080B12 | page |
| panel / panel-2 | #0F1420 / #151C2E | cards, inputs, disabled buttons |
| line | rgba(255,255,255,.09) | all borders |
| text / muted | #EAF0FA / #9AA7BF | body / secondary (>= 7:1 on panel) |
| mint | #3DF5A7 | SOL back, primary action only |
| coral | #FF7A66 | junk, lookalike, errors; struck-through "claims $X" |
| amber | #FFC24B | burn group, BURN confirmation, replay label |
| blue | #7FB2FF | keep |

## 7. Layout and spacing
Container 1120 px, 24 px gutters (16 px under 560). Landing: two-column hero (text 1.2fr, scene 0.8fr), address field full width below, three steps. Results: main column + 340 px sticky sweep card; under 900 px a single column with a fixed bottom bar. Spacing steps 4/8/12/16/20/28/48.

## 8. Component language
Radius 14 (cards), 18 (address field), 20 (sweep card, dialog), 999 (pills, tags). Borders, not shadows, except the dialog. Primary button: mint fill, dark ink text; hover lighter; disabled turns panel-grey with muted text (never a faded mint that still looks clickable). Checkboxes 22 px custom; burn checkboxes turn amber. Tags: tinted pill per verdict. Dialog: native `<dialog>`, lists every token to be burned.

## 9. Iconography
One search glyph and the brand mark, drawn inline as SVG. Token avatars are generated discs (hue from the token address, two initials); empty accounts get a dashed ring with "0". Words over icons everywhere else.

## 10. Imagery and illustration direction
No photos or stock art. The only illustration is the Three.js hero: a mint coin with orbiting tokens (rings = empty accounts, coral shards = junk, blue discs = holdings) that spiral into the coin while a wallet is scanned. Decorative (`aria-hidden`), pauses when hidden, one still frame under reduced motion, hidden without WebGL.

## 11. Motion principles
Motion explains state: the scan vortex (scanning), number count-up 600 ms ease-out (new total), bar segments grow 700 ms, content rises 8 px on entry. Never animate on typing. All off under `prefers-reduced-motion`.

## 12. Responsive behavior
Tested at 1440x900, 768x1024, 390x844. Under 900 px: hero stacks, results one column, sweep card becomes a fixed bottom bar (number + button). Under 560 px: "Solana mainnet" pill hidden, scene 190 px tall so the address field stays near the fold, row amounts move under the name. Touch targets >= 44 px.

## 13. Accessibility requirements
AA contrast on all text; visible mint focus ring; every control is a native input/button/select; labels on inputs (visually hidden where the placeholder carries the meaning); status line is `role=status aria-live=polite`; dialog has `aria-labelledby`. Scene and avatars are `aria-hidden`.

## 14. Patterns to avoid (and kept on purpose)
Avoided: coloured glow shadows, eyebrow chips above the headline, gradient text, emoji, stock icons, repeated identical reasons on every row, a faded-but-bright disabled button, showing a lookalike's fake price as money. Kept on purpose: dark theme (audience fit), pills in the nav (they carry live status: replay, network, attribution).

## 15. Quality acceptance criteria and Senior Product Designer review
Criteria: no horizontal scroll at 390 px; address field visible without scrolling at 390x844; every list has an empty state; burn never pre-selected; replay labelled in nav and results; 0 console errors on landing and results.

**Review cycle 1 (2026-12-04, screenshots 1440/768/390 of landing and sample results)**
- (a) Remembered: the big mint "0.13625 SOL" and the coin the tokens fall into.
- (b) Eye first: desktop landing the headline (right), results the SOL number (right); mobile landing the 3D scene pushed the address field to y≈715 (wrong).
- (c) Unfinished: 67 identical "Empty account / Empty / Empty token account..." rows; "Review and sign" bright and clickable in replay where signing cannot work; headline orphan ("junk." alone on a line); receipt chips "c1…c5" meaningless to users; the lookalike row showed "$185,458,731.81" in bold as if it were money.
- (d) Cut or rework: repeated reasons; the receipt chips; the "Solana mainnet" pill on mobile (three pills wrapped to two rows).
- (e) Swappable: none of the colours (each has one meaning); the dot-grid background is the one decorative choice, kept faint.
- (f) Premium and competition-ready: not yet, because of (c).

Fixes: empty accounts are one-line rows (address + "+0.00149 SOL"); each distinct reason shown once per group; replay disables the button and says "Signing needs live mode"; disabled buttons turn grey; balanced headline; chips removed (sources stay in "Where this data comes from"); lookalike prices shown as struck-through "claims $185,458,732" in coral; mobile hides the network pill and shrinks the scene to 190 px.

**Review cycle 2 (2026-12-05, re-shot desktop and mobile results, junk group, landing)**
- (a)(b) Same memorable number; mobile address field now at y≈615, inside the first screen. Results lead with the replay note, then tiles, then the sweep card on the right.
- (c) Remaining: lookalike reasons still wrap to 3-4 lines on mobile (shortened the wording); the composition bar is mostly grey on this huge sample wallet (honest, but a smaller sample wallet would demo better).
- (d) Nothing else to cut.
- (e) None found.
- (f) Close. The open gap is content, not styling: the sample wallet has 4,347 accounts and 3,249 stay unchecked. A typical 50-200 account wallet would show the product at its best.

**Cycle 3 (2026-12-05): new sample wallet** (112 accounts: 5 empty, 99 junk or lookalike, 5 keep, 3 blocked, 0 unchecked). The composition bar now reads as the story (mostly coral junk), nothing is greyed out, and the junk group shows real reasons and sale estimates. Money now always shows two decimals (`$0.60`, not `$0.6`); a lookalike worth cents shows `claims $0.17` instead of `claims $0`. Screens re-shot at 1440/768/390.

Not verified: real Phantom approval screen; FPS on low-end GPUs; screen-reader pass (only semantics checked by reading the markup).
