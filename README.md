# DeepDip — a dip-buying bot for the 24-hour cbBTC race

![make.fun bounty](https://make.fun/badge/btc-race-24h-20261201-1800.svg)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/sendycrypto67-lgtm/btc-race-24h-20261201-1800/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/sendycrypto67-lgtm/btc-race-24h-20261201-1800/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800)

Entry for [btc-race-24h-20261201-1800](https://make.fun/bounty/btc-race-24h-20261201-1800)
— "Race a BTC trading bot live for 24 hours". Pot $100, 50 paid places.
The bot trades Coinbase Wrapped BTC (cbBTC) against USDC on 1-minute bars,
starting from $1,000 of paper money. Long only, deterministic, no network,
no wall clock, no randomness.

## The strategy in one paragraph

Buy the dip only after it proves it can bounce, then keep most of the cash
back for a second, much deeper dip, and hold to the end. A $1 insurance
round trip on the first two bars guarantees the race bar of at least one
trade. A dip is a close 150 bps under the trailing 4-hour high; the bot
buys 30% of its cash when the close then climbs 50 bps above the trailing
2-hour low. If the close later falls 250 bps under that entry, the bot
spends the rest of its cash. There is no profit target and no stop-loss:
every exit rule tested sold the bottom on choppy days and cost more than
it saved.

## Measured results

Dev window (30 Nov 18:00 – 1 Dec 18:00 UTC, +2.87% drift), official
grade-local: **net PnL +$11.19, 3 trades, max drawdown 0.60%, fees $0.25**.
The dev gate needs > $0; this clears it with $11 to spare, and still
clears it at double fees (+$10.94).

Out of sample — 21 separate 24-hour blocks of Coinbase BTC-USD 1-minute
bars, 10–30 Nov 2026 (a deliberately bearish set: mean daily drift
-1.09%, 12 of 21 days down), replayed with the exact harness fill maths:
**mean +$2.51, median +$0.96, 13 of 21 days positive, best day +$66.89,
worst day -$42.87, worst max drawdown 4.95%** (cap 25%).

For comparison on the same 21 days: buy-and-hold averages -$14.71
(worst -$70.82); a DipScale-style clone (half at a 200 bp dip, half on the
bounce, 3% crash guard) averages -$2.34. The single biggest difference
from the previous race's entries is that this bot carries no guard at all:
the guard sells the bottom on choppy days. The edge is small and the race
window is one unseen day, so no result is promised: the design simply
loses less than the field on falling days and catches the recovery when
one comes.

## Files

- `main.ts` — the bot (Node 22, erasable TypeScript, standard library only
  plus the vendored shim). Every parameter is documented in its header,
  with the measurements behind it and the alternatives that were rejected.
- `vendor/makefun-bars.ts` — byte-identical copy of the kit's
  `sdk/makefun-bars.ts` shim, as the kit instructs.
- `LICENSE` — MIT.

## Grade locally

From the unpacked kit directory:

```sh
node cli/makefun.mjs grade-local --kit . --bot /path/to/this/repo --driver process
```
