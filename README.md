# KAMP coding challenge: one live stream, one pile of orders

A 3-hour live shopping stream, about 2,000 order rows, and three questions: GMV per 10-minute block, the top 3 products, and what to do with the messy rows. The answers are below. The dashboard is the creative part.

**Dashboard:** run it locally (`npm start`, then open http://localhost:4173). There are no dependencies and no build step.

## 1. GMV per 10-minute block

GMV here means sales after discounts. Cancelled orders are left out. Refunded orders are left out by default; the reason is in part 3. Times are ET (the export's own timezone, UTC−5).

| Block (ET) | GMV | Orders |
|---|---:|---:|
| 7:00 – 7:10 PM | $1,468.50 | 63 |
| 7:10 – 7:20 PM | $2,308.90 | 110 |
| 7:20 – 7:30 PM | $2,341.65 | 95 |
| 7:30 – 7:40 PM | $3,113.05 | 118 |
| 7:40 – 7:50 PM | $2,687.60 | 105 |
| 7:50 – 8:00 PM | $2,364.10 | 103 |
| 8:00 – 8:10 PM | $2,306.35 | 105 |
| 8:10 – 8:20 PM | $2,681.25 | 107 |
| 8:20 – 8:30 PM | $2,747.70 | 116 |
| 8:30 – 8:40 PM | $3,219.55 | 152 |
| 8:40 – 8:50 PM | $3,086.10 | 137 |
| 8:50 – 9:00 PM | $2,010.80 | 87 |
| 9:00 – 9:10 PM | $2,060.20 | 76 |
| 9:10 – 9:20 PM | $1,804.45 | 83 |
| 9:20 – 9:30 PM | $1,486.60 | 77 |
| 9:30 – 9:40 PM | $1,896.45 | 91 |
| 9:40 – 9:50 PM | $2,124.00 | 79 |
| 9:50 – 10:00 PM | $2,423.20 | 97 |
| **Total** | **$42,130.45** | **1,801** |

If refunded orders are counted instead, the total is $44,713.05. The dashboard has a switch for this.

## 2. Top 3 products by GMV

1. **Watercolor Pan Kit**: $12,142.20 (28.8% of GMV)
2. **Glitter Gel Pen Set (24 ct)**: $6,299.40 (15.0%)
3. **Mini Easel Bundle**: $6,286.60 (14.9%)

#2 and #3 are only $12.80 apart, and the refund decision changes their order. Count refunds, and Mini Easel Bundle moves to #2 at $6,932.60, because it had $646 refunded against the gel pens' $367. Since the ranking depends on that call, the dashboard shows it next to the podium.

## 3. How I handled the messy rows

| What I found | Rows | What I did | Why |
|---|---:|---|---|
| Test order `KO-TEST1` ("TEST ORDER do not ship", buyer B0000, 18:41, before the stream) | 1 | Removed | Not a sale. |
| `KO-10301` appears twice, identical in every field | 1 | Kept one copy | An export glitch, not a second purchase. A reused ID with *different* details would be set aside for a person to check. |
| Cancelled orders | 111 | Not in GMV | Never paid for. Tracked separately as checkout drop-off ($2,519.90). |
| Refunded orders | 88 | Not in GMV (switchable) | The money went back. Leaving them out makes GMV what the brand actually keeps. Many platforms report live GMV with refunds included, so that view is one click away. |
| Status `" Completed "` (`KO-10900`) | 1 | Trimmed and lower-cased, kept | Obviously "completed". Dropping it would lose a real $19 sale. |
| Price `$6.00` (`KO-10700`) | 1 | Stripped the `$`, kept | Same price, different formatting. |
| Blank quantity (`KO-11100`) | 1 | Counted as 1 (switchable) | A placed order has at least one unit, and 69% of orders are for exactly one. The total at stake is $6. |
| Timestamp `11/14/2026 08:47 PM` (`KO-11300`) | 1 | Parsed in the stream's timezone, kept | No seconds or offset, but the minute is enough to place it in the 8:40 block, and the order IDs on either side are from 8:47 PM. |

The discount column is a total per line, not per unit: every discount is exactly 0%, 10%, 15% or 25% of qty × price. GMV is computed as `qty × unit_price − discount`, in whole cents to avoid floating-point drift.

The pipeline also handles problems this file doesn't have, because the next export might: unreadable values (set aside, never guessed), a discount bigger than the line (capped), a product name that doesn't match its ID (the ID wins), a later row that only changes an order's status (the latest status wins), and stray orders hours away from the stream (excluded, so they can't stretch the block window). Each case has a test.

## The dashboard

`index.html`, plain HTML/CSS/JS with hand-drawn SVG charts.

- **Judgment calls bar.** Switch refunds and blank quantities between my default and the alternative. Every number, chart and note on the page recalculates.
- **Note to the host.** Five or six short points, generated from the data rather than written by hand: the best 10 minutes, the discount window (8:30–8:50 PM, when 29% of orders used a discount against 12% the rest of the night, and blocks averaged 38% more GMV), the slowest stretch to plan for, which product to lead with, which product people back out of, and how much repeat buyers matter (52% of buyers, 73% of GMV).
- **GMV every 10 minutes**, with the discount window marked, plus the same numbers as a table.
- **Top 3 and all products**, with a warning when the ranking depends on the refund call.
- **What sold when.** A product × block heatmap, shaded per product (when did each product have its moment) or on one scale (which products carried the night).
- **Discounts.** The share of discounted orders per block, the window against the rest of the night, and the 10/15/25% tiers.
- **Money that didn't stick.** Cancellations and refunds per block and per product, with rates well above average flagged.
- **Buyers.** Orders per buyer and first-time buyers per block.
- **Cleaning log.** Every rule that touched a row, the money in those rows, the decision and the reason. Open a rule to see the exact order IDs and line numbers.
- **Load another export.** Drop any CSV with the same columns onto the page. Everything above reruns, and the cleaned files can be downloaded.

## The automation

The same cleaning code runs from the command line, so this can happen after every stream without opening a browser:

```bash
node scripts/report.mjs path/to/export.csv            # writes ./report
node scripts/report.mjs export.csv --include-refunds  # the other call
```

It writes `report.md` (the tables above plus the host note), `gmv_by_block.csv`, `products.csv`, and `orders_clean.csv`. The last one has every original row, the line number, whether it counted, and which rule excluded or flagged it. The output for the sample is committed in [`report/`](report/).

## Checking the numbers

- `npm test` runs 12 tests on the pipeline: the sample's totals, every messy row being caught exactly once, and synthetic edge cases.
- `npm run verify` is a separate Python script written without the JavaScript pipeline. It reaches the same $42,130.45, the same value in all 18 blocks to the cent, and the same top 3, in both refund modes.

## Layout

```
index.html, styles.css    the dashboard
src/pipeline.js           parsing, cleaning rules, aggregation (browser + Node)
src/insights.js           the note to the host
src/charts.js             SVG column chart, heatmap, tooltip
src/app.js                dashboard rendering and controls
scripts/report.mjs        command-line report
scripts/verify.py         independent check
scripts/serve.mjs         local static server
test/                     node:test suite
data/                     the sample export
report/                   CLI output for the sample
```

Requires Node 18+ and nothing else. Python 3 is only needed for `npm run verify`.

## AI use

- **What AI wrote:** _(fill in)_
- **What I wrote:** _(fill in)_
- **One thing I checked or fixed:** _(fill in)_
