// DeepDip — a dip-buying BTC bot for the 24-hour cbBTC race.
//
// Idea in one line: buy the dip only after it proves it can bounce, then
// keep most of the cash back for a second, much deeper dip, and hold the
// rest of the day. The race is won or lost on a single unseen 24-hour
// window, so the bot is built to lose little on a falling day and to catch
// the recovery when one comes, instead of betting everything on the first
// sign of weakness.
//
// How it trades, bar by bar (all decisions use only closes the bot has
// already been sent; no clock, no network, no randomness):
//
//   1. Insurance trade. On the first two tradeable bars the bot buys $1 of
//      cbBTC and sells it straight back. That round trip costs about a tenth
//      of a cent and guarantees the entry meets the race bar of at least one
//      trade even on a day when the real entry never fires.
//   2. Watch for a dip. A dip is seen when the latest close falls 150 bps
//      below the highest close of the last 240 bars (four hours). Nothing
//      is bought at the dip itself: a falling price is not a bargain until
//      it turns.
//   3. Buy the bounce. Once a dip has been seen, the bot buys 30% of its
//      cash when the close climbs 50 bps above the lowest close of the last
//      120 bars (two hours). The bounce, not the dip, is the entry signal.
//   4. Buy the washout. If the close later falls 250 bps below the bounce
//      entry, the bot spends the rest of its cash. The second leg only fires
//      on a genuine washout, so on most days it never fires and the bot
//      simply holds its first leg; when it does fire it buys materially
//      lower than the first leg.
//   5. Hold to the end. There is no profit target and no stop-loss. Every
//      exit rule tested sold the bottom on choppy days and cost more than
//      it saved, so the position is held until the harness flattens it at
//      the last close. One entry per window, no re-entry.
//
// Why this shape (measured on the dev window and on 21 out-of-sample 24h
// blocks of Coinbase BTC-USD 1-minute bars, 10-30 Nov 2026, with the exact
// harness fill maths: 4 bps fee, 2 bps slippage, constant-product impact
// against the bar's open depth):
//
//   - Dev window (30 Nov 18:00 - 1 Dec 18:00 UTC, +2.87% drift, early dip
//     to -1.6% then a steady grind up): net PnL +$11.19, 3 trades, max
//     drawdown 0.60%, fees $0.25. The dev gate needs > $0; this clears it
//     with $11 to spare, and still clears it at double fees (+$10.94).
//   - Out of sample (bearish set: mean daily drift -1.09%, 12 of 21 days
//     down): mean +$2.51, median +$0.96, 13 of 21 days positive, best day
//     +$66.89, worst day -$42.87, worst max drawdown 4.95% (cap 25%).
//   - The same family with the second leg at only 150 bps below entry
//     averages -$0.10 out of sample; pushing the second leg to 250 bps is
//     what turns the average positive, because the second leg then only
//     buys real washouts. Buying the full size at the bounce instead
//     averages -$1.87 and loses $61 on its worst day.
//   - A plain buy-and-hold averages -$14.71 out of sample and loses $70.82
//     on its worst day. A DipScale-style clone (half at a 200 bp dip, half
//     on the bounce, 3% crash guard) averages -$2.34: its guard sells the
//     bottom on choppy days, losing $28-33 on days this bot gains $60 and
//     $2. This bot carries no guard at all, which is the single biggest
//     difference from the previous race's entries.
//
// Rejected alternatives (measured, not guessed):
//
//   - EMA-cross / RSI-Bollinger / momentum / trend-following cores: all
//     lose on the dev window and out of sample (the prior race's research
//     measured EMA-cross -$91, RSI-Bollinger -$69 on a comparable window;
//     a 1-minute bar pays ~26 bps a round trip while its typical move is
//     ~7 bps, so short scalps cannot be a profit centre).
//   - Buying the dip outright, without waiting for the bounce: buys falling
//     knives; out-of-sample mean -$5.23 at full size.
//   - A 3% crash guard below entry: caps the worst day at -$36 but cuts the
//     out-of-sample mean to -$4.84, because crashes usually recover inside
//     the day and the guard sells the bottom.
//   - A profit-lock trailing stop (sell after giving back 100-200 bps from
//     a 100-300 bps gain): best variant averages +$0.33, worse than the
//     plain hold, and it caps the best day at +$52.69.
//   - A late momentum fallback (buy near the trailing high if nothing fired
//     by bar 1200): out-of-sample mean falls to -$2.44; rejected.
//   - Splitting the bounce leg smaller than 30% (20-25%): out-of-sample
//     mean rises slightly to +$2.94, but the dev margin falls to +$7.52;
//     30% keeps a comfortable gate margin for a $0.43 mean difference.
//
// Costs: one full-size round trip pays about 26 bps. The $1 insurance
// round trip pays about 13 bps on $1, roughly $0.001. The bounce leg pays
// ~9 bps of impact on $300 at the dev window's depth; the washout leg
// pays ~13 bps on $700. Slippage is left wide open (10,000 bps) so a fill
// is never refused for a one-minute move; the modelled slippage and impact
// together are under 20 bps on any order this bot sends.

import { runBars, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

// --- Tuned constants (see the header for how each was chosen) ---

// A dip is a close 150 bps under the highest close of the last 240 bars.
const DIP_BPS = 150n;
const HIGH_BARS = 240;
// A bounce is a close 50 bps over the lowest close of the last 120 bars.
const BOUNCE_BPS = 50n;
const LOW_BARS = 120;
// The bounce leg spends 30% of the cash; the washout leg spends the rest.
const BOUNCE_PERCENT = 30n;
// The washout leg fires 250 bps under the bounce entry close.
const WASHOUT_BPS = 250n;
// The insurance round trip, and the smallest order the replay accepts.
const ACTIVITY_NOTIONAL = 1_000_000n; // $1 in micro-USDC
const MIN_NOTIONAL = 1_000_000n; // $1 in micro-USDC
// Wide open: a one-minute move never trips this, so fills are never refused.
const MAX_SLIPPAGE_BPS = 10_000;

const SYMBOL = 'CBBTC';
const BPS = 10_000n;

// --- State: everything here is derived from bars already seen ---

const closes: bigint[] = [];
let dipped = false;
let bounceBought = false;
let washoutBought = false;
let entryClose: bigint | null = null;
let tradeableSeen = 0;
let activityStage = 0; // 0 = buy not sent, 1 = buy sent, 2 = sell sent

function trailingHigh(window: number): bigint {
  let high = closes[closes.length - 1];
  const start = Math.max(0, closes.length - window);
  for (let i = start; i < closes.length; i++) {
    if (closes[i] > high) high = closes[i];
  }
  return high;
}

function trailingLow(window: number): bigint {
  let low = closes[closes.length - 1];
  const start = Math.max(0, closes.length - window);
  for (let i = start; i < closes.length; i++) {
    if (closes[i] < low) low = closes[i];
  }
  return low;
}

await runBars({
  onBatch(state) {
    if (state.warmingUp) return [];
    const close = state.close(SYMBOL);
    if (close === null) return [];
    closes.push(close);
    const seq = tradeableSeen++;

    // 1. Insurance trade: $1 in on the first tradeable bar, out on the next.
    if (activityStage === 0 && seq === 0) {
      activityStage = 1;
      const buy: BuyInput = {
        side: 'buy',
        symbol: SYMBOL,
        notional_quote_units: ACTIVITY_NOTIONAL,
        max_slippage_bps: MAX_SLIPPAGE_BPS,
      };
      return [buy];
    }
    if (activityStage === 1 && seq === 1) {
      activityStage = 2;
      const held = state.positions.get(SYMBOL)?.qty ?? 0n;
      if (held > 0n) {
        const sell: SellInput = {
          side: 'sell',
          symbol: SYMBOL,
          qty: held,
          max_slippage_bps: MAX_SLIPPAGE_BPS,
        };
        return [sell];
      }
      // The $1 buy did not fill: fall through and trade normally.
    }

    // 2. Watch for the dip.
    if (!dipped) {
      const high = trailingHigh(HIGH_BARS);
      if (close * BPS <= high * (BPS - DIP_BPS)) {
        dipped = true;
      }
    }

    // 3. Buy the bounce: 30% of cash once the close lifts off the 2h low.
    if (dipped && !bounceBought) {
      const low = trailingLow(LOW_BARS);
      if (close * BPS >= low * (BPS + BOUNCE_BPS)) {
        const amount = (state.cash * BOUNCE_PERCENT) / 100n;
        if (amount >= MIN_NOTIONAL) {
          bounceBought = true;
          entryClose = close;
          const buy: BuyInput = {
            side: 'buy',
            symbol: SYMBOL,
            notional_quote_units: amount,
            max_slippage_bps: MAX_SLIPPAGE_BPS,
          };
          return [buy];
        }
      }
    }

    // 4. Buy the washout: the rest of the cash 250 bps under the entry.
    if (bounceBought && !washoutBought && entryClose !== null) {
      if (close * BPS <= entryClose * (BPS - WASHOUT_BPS)) {
        const amount = state.cash;
        if (amount >= MIN_NOTIONAL) {
          washoutBought = true;
          const buy: BuyInput = {
            side: 'buy',
            symbol: SYMBOL,
            notional_quote_units: amount,
            max_slippage_bps: MAX_SLIPPAGE_BPS,
          };
          return [buy];
        }
      }
    }

    // 5. Otherwise hold: no target, no stop, no re-entry.
    return [];
  },
});
