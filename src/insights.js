// Turns the summary into a short note for the host. Every sentence is
// computed from the data, so the note stays honest on the next export too.

import { money, clock } from './pipeline.js';

const pct = (x, digits = 0) => `${(x * 100).toFixed(digits)}%`;

export function hostNote(cleaned, summary) {
  const { blocks, products, totals, promo, buyers } = summary;
  const { blockMs } = cleaned.stream;
  const span = (from, to) => `${clock(blocks[from].startLocal)}–${clock(blocks[to].startLocal + blockMs)}`;
  const notes = [];
  if (!totals.orders) return notes;

  const avgBlock = totals.gmvCents / blocks.length;
  const peak = blocks.reduce((a, b) => (b.gmvCents > a.gmvCents ? b : a));
  const peakTop = products.reduce((a, p) => (p.byBlock[peak.index] > (a?.byBlock[peak.index] ?? -1) ? p : a), null);
  notes.push({
    title: `Best 10 minutes: ${span(peak.index, peak.index)}`,
    body: `${money(peak.gmvCents, { whole: true })}, ${pct(peak.gmvCents / avgBlock - 1)} above an average block. ` +
      `${peakTop.name} led it with ${money(peakTop.byBlock[peak.index], { whole: true })}.`,
  });

  if (promo) {
    const lift = promo.outsideAvgGmvCents ? promo.insideAvgGmvCents / promo.outsideAvgGmvCents - 1 : 0;
    notes.push({
      title: `The discount window was the strongest stretch: ${span(promo.from, promo.to)}`,
      body: `${pct(promo.insideShare)} of orders used a discount here, against ${pct(promo.outsideShare)} the rest of the night. ` +
        `Blocks in this window averaged ${pct(lift)} more GMV and cost ${money(promo.discountCents, { whole: true })} in discounts. ` +
        `Worth running again.`,
    });
  }

  // Slowest three-block stretch, skipping the opening block while viewers arrive.
  let slow = null;
  for (let i = 1; i + 2 < blocks.length; i++) {
    const sum = blocks[i].gmvCents + blocks[i + 1].gmvCents + blocks[i + 2].gmvCents;
    if (!slow || sum < slow.sum) slow = { from: i, to: i + 2, sum };
  }
  if (slow) {
    const avg = slow.sum / 3;
    notes.push({
      title: `Slowest stretch: ${span(slow.from, slow.to)}`,
      body: `${money(avg, { whole: true })} per block, ${pct(1 - avg / avgBlock)} under the night's average. ` +
        (promo && slow.from > promo.to && slow.from - promo.to <= 3
          ? `It starts ${(slow.from - promo.to - 1) * blockMs / 60000 || 'right'}${slow.from - promo.to > 1 ? ' minutes' : ''} after the discount window closed. A second, shorter one here could keep the momentum.`
          : 'This is the gap to plan a drop or giveaway for.'),
    });
  }

  const ranked = products.filter(p => p.orders >= 10);
  if (ranked.length > 1) {
    const top = ranked[0];
    const bigTicket = [...ranked].sort((a, b) => b.gmvCents / b.orders - a.gmvCents / a.orders)[0];
    notes.push({
      title: `Lead with ${top.name}`,
      body: `${pct(top.share)} of GMV on its own, ${money(top.gmvCents, { whole: true })} from ${top.orders.toLocaleString()} orders.` +
        (bigTicket.id !== top.id
          ? ` ${bigTicket.name} brings the most per order (${money(bigTicket.gmvCents / bigTicket.orders)}) and only had ${bigTicket.orders} orders. A longer demo could pay off.`
          : ''),
    });

    const watch = (key, title, tail) => {
      const rate = p => (p.allOrders ? p[key] / p.allOrders : 0);
      const overall = totals[key] / totals.validRows;
      const worst = products.filter(p => p.allOrders >= 20).sort((a, b) => rate(b) - rate(a))[0];
      if (worst && rate(worst) >= overall * 1.5) {
        notes.push({
          title: title(worst),
          body: `${pct(rate(worst), 1)} of its orders were ${key === 'refundedOrders' ? 'refunded' : 'cancelled'}, against ${pct(overall, 1)} across the stream. ${tail}`,
        });
      }
    };
    watch('cancelledOrders', p => `People back out of ${p.name}`, 'Worth checking the price shown on screen, shipping cost, or stock for it.');
    watch('refundedOrders', p => `Check ${p.name} before pushing it again`, 'Something about it is not matching what people saw on stream.');
  }

  if (buyers.count) {
    notes.push({
      title: 'Repeat buyers carry the night',
      body: `${pct(buyers.repeat / buyers.count)} of buyers ordered more than once, and they brought in ${pct(buyers.repeatGmvCents / totals.gmvCents)} of GMV. ` +
        'A thank-you or early access for them is cheap and well aimed.',
    });
  }

  return notes;
}
