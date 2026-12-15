# Stream report: kamp-live-orders-sample.csv

GMV is sales after discounts. Cancelled orders are left out, and refunded orders are left out. Times are ET.

**GMV $42,130.45** from 1,801 orders, 2,586 units, 1,010 buyers.

## GMV by 10-minute block

| Block | GMV | Orders |
|---|---:|---:|
| 7:00 PM – 7:10 PM | $1,468.50 | 63 |
| 7:10 PM – 7:20 PM | $2,308.90 | 110 |
| 7:20 PM – 7:30 PM | $2,341.65 | 95 |
| 7:30 PM – 7:40 PM | $3,113.05 | 118 |
| 7:40 PM – 7:50 PM | $2,687.60 | 105 |
| 7:50 PM – 8:00 PM | $2,364.10 | 103 |
| 8:00 PM – 8:10 PM | $2,306.35 | 105 |
| 8:10 PM – 8:20 PM | $2,681.25 | 107 |
| 8:20 PM – 8:30 PM | $2,747.70 | 116 |
| 8:30 PM – 8:40 PM | $3,219.55 | 152 |
| 8:40 PM – 8:50 PM | $3,086.10 | 137 |
| 8:50 PM – 9:00 PM | $2,010.80 | 87 |
| 9:00 PM – 9:10 PM | $2,060.20 | 76 |
| 9:10 PM – 9:20 PM | $1,804.45 | 83 |
| 9:20 PM – 9:30 PM | $1,486.60 | 77 |
| 9:30 PM – 9:40 PM | $1,896.45 | 91 |
| 9:40 PM – 9:50 PM | $2,124.00 | 79 |
| 9:50 PM – 10:00 PM | $2,423.20 | 97 |
| **Total** | **$42,130.45** | **1801** |

## Top 3 products by GMV

1. Watercolor Pan Kit: $12,142.20 (28.8% of GMV, 440 units)
2. Glitter Gel Pen Set (24 ct): $6,299.40 (15.0% of GMV, 533 units)
3. Mini Easel Bundle: $6,286.60 (14.9% of GMV, 187 units)

## How the messy rows were handled

| Issue | Rows | Value | What I did | Why |
|---|---:|---:|---|---|
| Test order (KO-TEST1) | 1 | $12.00 | Removed | Labelled as a test in the product name or order ID. It was never a real sale. |
| Exact duplicate row (KO-10301) | 1 | $16.00 | Removed the extra copy | Every field matches an earlier row, including the order ID. That is an export glitch, not a second purchase. |
| Status with stray spaces or capitals (KO-10900) | 1 | $19.00 | Normalized, kept | " Completed " is clearly "completed". Dropping it would lose a real sale. |
| Cancelled orders | 111 | $2,519.90 | Not counted in GMV | The buyer never paid, so there was no sale. They are tracked separately as checkout drop-off. |
| Refunded orders | 88 | $2,582.60 | Not counted in GMV | The money went back to the buyer. Leaving them out keeps GMV equal to what the brand actually keeps. Switch to "include" to see GMV as it stood when the stream ended. |
| Price written with a currency symbol (KO-10700) | 1 | $6.00 | Stripped "$", kept | "$6.00" and "6.00" are the same price. Only the formatting is different. |
| Blank quantity (KO-11100) | 1 | $6.00 | Counted as 1 | A placed order has at least one unit, and 69% of orders with a quantity are for exactly one. The most this can be off by is a few units of one product. |
| Timestamp in a different format (KO-11300) | 1 | $6.00 | Parsed, kept | Missing seconds or a timezone. It is read in the stream's own timezone. Only the 10-minute block matters, and the minute is enough to place it. |

## Note to the host

**Best 10 minutes: 8:30 PM–8:40 PM.** $3,220, 38% above an average block. Watercolor Pan Kit led it with $836.

**The discount window was the strongest stretch: 8:30 PM–8:50 PM.** 29% of orders used a discount here, against 12% the rest of the night. Blocks in this window averaged 38% more GMV and cost $396 in discounts. Worth running again.

**Slowest stretch: 9:10 PM–9:40 PM.** $1,729 per block, 26% under the night's average. It starts 20 minutes after the discount window closed. A second, shorter one here could keep the momentum.

**Lead with Watercolor Pan Kit.** 29% of GMV on its own, $12,142 from 312 orders. Mini Easel Bundle brings the most per order ($49.50) and only had 127 orders. A longer demo could pay off.

**People back out of Embroidery Starter Kit.** 10.2% of its orders were cancelled, against 5.5% across the stream. Worth checking the price shown on screen, shipping cost, or stock for it.

**Repeat buyers carry the night.** 52% of buyers ordered more than once, and they brought in 73% of GMV. A thank-you or early access for them is cheap and well aimed.
