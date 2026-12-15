import { analyze, parseCsv, money, clock, tzLabel, exports } from './pipeline.js';
import { hostNote } from './insights.js';
import { columnChart, heatmap } from './charts.js';

const SAMPLE = 'data/kamp-live-orders-sample.csv';
const REQUIRED = ['order_id', 'timestamp', 'product_id', 'qty', 'unit_price', 'discount', 'status'];

const state = {
  text: null,
  fileName: null,
  options: { refunds: 'exclude', blankQty: 'one' },
  heatScale: 'row',
};
let current = null;
let charts = [];

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const whole = c => money(c, { whole: true });
const int = n => n.toLocaleString('en-US');
const pct = (x, d = 0) => `${(x * 100).toFixed(d)}%`;
const row = (k, v) => `<div class="row"><span>${k}</span><span>${v}</span></div>`;
const axisMoney = v => (v >= 10000 ? `$${v / 1000}K` : `$${int(v)}`);

// ---------- loading ----------

async function boot() {
  bindControls();
  try {
    const res = await fetch(SAMPLE);
    if (!res.ok) throw new Error(res.statusText);
    load(await res.text(), SAMPLE.split('/').pop());
  } catch {
    showBanner('Could not load the sample export. Open this page through a local server (<code>npm start</code>), or drop the CSV onto the page.');
    $('stream-source').textContent = 'No export loaded yet.';
  }
}

function load(text, fileName) {
  const rows = parseCsv(text);
  const columns = rows.length ? Object.keys(rows[0]) : [];
  const missing = REQUIRED.filter(c => !columns.includes(c));
  if (!rows.length || missing.length) {
    showBanner(`<strong>${esc(fileName)}</strong> doesn't look like an order export. Missing column${missing.length === 1 ? '' : 's'}: ${missing.map(esc).join(', ') || 'all of them'}.`);
    return;
  }
  if (!analyze(text, state.options).summary.totals.validRows) {
    showBanner(`<strong>${esc(fileName)}</strong> has the right columns but no rows that could be read as orders.`);
    return;
  }
  hideBanner();
  state.text = text;
  state.fileName = fileName;
  render();
}

function showBanner(html) {
  $('banner').innerHTML = html;
  $('banner').hidden = false;
}
function hideBanner() { $('banner').hidden = true; }

function bindControls() {
  document.querySelectorAll('input[name="refunds"], input[name="blankQty"]').forEach(input => {
    input.addEventListener('change', () => {
      state.options[input.name] = input.value;
      if (state.text) render();
    });
  });
  document.querySelectorAll('input[name="heatScale"]').forEach(input => {
    input.addEventListener('change', () => {
      state.heatScale = input.value;
      if (current) drawHeatmap();
    });
  });

  const readFile = file => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => load(String(reader.result), file.name);
    reader.readAsText(file);
  };
  $('file-input').addEventListener('change', e => { readFile(e.target.files[0]); e.target.value = ''; });

  let depth = 0;
  window.addEventListener('dragenter', e => { e.preventDefault(); depth++; document.body.classList.add('dragging'); });
  window.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; document.body.classList.remove('dragging'); } });
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('drop', e => {
    e.preventDefault();
    depth = 0;
    document.body.classList.remove('dragging');
    readFile(e.dataTransfer.files[0]);
  });

  let frame;
  new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => charts.forEach(draw => draw()));
  }).observe($('main'));
}

// ---------- render ----------

function render() {
  const { cleaned, summary } = analyze(state.text, state.options);
  current = { cleaned, summary, tz: tzLabel(cleaned.stream.offsetMinutes) };
  charts = [];
  renderHeader();
  renderHeadline();
  renderNote();
  renderBlocks();
  renderProducts();
  renderHeatmap();
  renderDiscounts();
  renderLeakage();
  renderBuyers();
  renderCleaning();
  renderDownloads();
  charts.forEach(draw => draw());
}

const span = (a, b) => `${clock(a, { suffix: false })}–${clock(b)}`;
const blockSpan = b => span(b.startLocal, b.startLocal + current.cleaned.stream.blockMs);

function renderHeader() {
  const { cleaned, summary, tz } = current;
  const { startLocal, blockMs, blockCount } = cleaned.stream;
  const date = new Date(startLocal).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const minutes = (blockCount * blockMs) / 60000;
  const length = minutes % 60 === 0 ? `${minutes / 60} hour${minutes === 60 ? '' : 's'}` : `${minutes} minutes`;
  $('stream-when').textContent = `${date} · ${span(startLocal, startLocal + blockCount * blockMs)} ${tz}`;
  $('stream-source').innerHTML =
    `${length} of live selling, read from <strong>${esc(state.fileName)}</strong>: ` +
    `${int(summary.totals.rawRows)} rows in, ${int(summary.totals.orders)} orders counted toward GMV.`;
}

function renderHeadline() {
  const { totals } = current.summary;
  const refundsCounted = state.options.refunds === 'include';
  $('hero-gmv').textContent = money(totals.gmvCents);
  $('hero-sub').textContent =
    `Sales after ${whole(totals.discountCents)} in discounts. Cancelled orders left out, refunds ${refundsCounted ? 'counted' : 'left out'}.`;
  const tiles = [
    ['Orders counted', int(totals.orders), `${int(totals.units)} units`],
    ['Average order', money(totals.aovCents), 'after discounts'],
    ['Buyers', int(totals.buyers), `${(totals.orders / Math.max(1, totals.buyers)).toFixed(2)} orders each`],
    ['Discounts given', whole(totals.discountCents), `${pct(totals.discountCents / Math.max(1, totals.listCents), 1)} off list price`],
    ['GMV per minute', whole(totals.gmvCents / ((current.cleaned.stream.blockCount * current.cleaned.stream.blockMs) / 60000)), 'across the stream'],
    ['Peak block', whole(Math.max(...current.summary.blocks.map(b => b.gmvCents))), blockSpan(current.summary.blocks.reduce((a, b) => (b.gmvCents > a.gmvCents ? b : a)))],
    ['Cancelled', whole(totals.cancelledCents), `${int(totals.cancelledOrders)} orders, never paid`],
    ['Refunded', whole(totals.refundedCents), `${int(totals.refundedOrders)} orders, ${refundsCounted ? 'counted in GMV' : 'not in GMV'}`],
  ];
  $('tiles').innerHTML = tiles
    .map(([label, value, sub]) => `<div class="tile"><dt>${label}</dt><dd>${value}<span class="sub">${esc(sub)}</span></dd></div>`)
    .join('');
}

function renderNote() {
  const notes = hostNote(current.cleaned, current.summary);
  $('note').innerHTML = notes.map(n => `<li><strong>${esc(n.title)}</strong><p>${esc(n.body)}</p></li>`).join('');
}

function blockTip(b) {
  const top = current.summary.products
    .map(p => ({ name: p.name, v: p.byBlock[b.index] }))
    .sort((x, y) => y.v - x.v)[0];
  return () =>
    `<b>${blockSpan(b)} ${current.tz}</b>` +
    row('GMV', money(b.gmvCents)) +
    row('Orders', int(b.orders)) +
    row('Average order', b.orders ? money(b.gmvCents / b.orders) : '–') +
    row('With a discount', `${int(b.discountedOrders)}`) +
    (top && top.v ? row('Top product', esc(top.name)) : '');
}

const promoBand = () => {
  const p = current.summary.promo;
  return p ? { from: p.from, to: p.to, label: 'Discount window' } : null;
};

function renderBlocks() {
  const { summary } = current;
  const avg = summary.totals.gmvCents / summary.blocks.length / 100;
  $('blocks-sub').textContent =
    `Sales after discounts per 10-minute block, ${current.tz}. Average block: ${money(avg * 100, { whole: true })}. Hover a column for the breakdown.`;

  charts.push(() =>
    columnChart($('chart-blocks'), {
      data: summary.blocks.map(b => ({ tick: clock(b.startLocal, { suffix: false }), values: [b.gmvCents / 100], tip: blockTip(b) })),
      series: [{ name: 'GMV', color: 'var(--series-1)' }],
      height: 290,
      yFormat: axisMoney,
      labelMax: true,
      labelFormat: v => money(v * 100, { whole: true }),
      reference: { value: avg, label: 'average' },
      band: promoBand(),
      xTickEvery: 3,
      ariaLabel: `GMV per 10-minute block, ${summary.blocks.length} blocks. The table below lists every value.`,
      minWidth: 560,
    }),
  );

  const peak = Math.max(...summary.blocks.map(b => b.gmvCents));
  $('table-blocks').innerHTML =
    `<thead><tr><th>Block (${current.tz})</th><th class="num">GMV</th><th class="num">Orders</th><th class="num">Avg order</th><th class="num">Discounted</th></tr></thead>` +
    '<tbody>' +
    summary.blocks
      .map(b => `<tr${b.gmvCents === peak ? ' class="peak"' : ''}>
        <td>${blockSpan(b)}</td>
        <td class="num">${money(b.gmvCents)}</td>
        <td class="num">${int(b.orders)}</td>
        <td class="num">${b.orders ? money(b.gmvCents / b.orders) : '–'}</td>
        <td class="num">${int(b.discountedOrders)}</td>
      </tr>`)
      .join('') +
    '</tbody>' +
    `<tfoot><tr><td>Total</td><td class="num">${money(summary.totals.gmvCents)}</td><td class="num">${int(summary.totals.orders)}</td>` +
    `<td class="num">${money(summary.totals.aovCents)}</td><td class="num">${int(summary.blocks.reduce((s, b) => s + b.discountedOrders, 0))}</td></tr></tfoot>`;
}

function renderProducts() {
  const { summary } = current;
  $('top-sub').textContent = `Out of ${summary.products.length} products. Together the top 3 made ${pct(summary.top3.reduce((s, p) => s + p.share, 0))} of GMV.`;
  $('podium').innerHTML = summary.top3
    .map((p, i) => `<li>
      <span class="rank">${i + 1}</span>
      <span class="name">${esc(p.name)}</span>
      <span class="amount">${money(p.gmvCents)}</span>
      <span class="meta">${pct(p.share, 1)} of GMV · ${int(p.units)} units in ${int(p.orders)} orders · ${money(p.unitCents)} each</span>
    </li>`)
    .join('');

  // Would the other refund call change the podium?
  const other = state.options.refunds === 'include' ? 'exclude' : 'include';
  const alt = analyze(state.text, { ...state.options, refunds: other }).summary;
  const note = $('rank-sensitivity');
  const same = alt.top3.map(p => p.id).join() === summary.top3.map(p => p.id).join();
  if (same) note.hidden = true;
  else {
    const moved = alt.top3.find((p, i) => summary.top3[i]?.id !== p.id);
    const byId = Object.fromEntries(summary.products.map(p => [p.id, p]));
    const gap = summary.top3[1] && summary.top3[2] ? summary.top3[1].gmvCents - summary.top3[2].gmvCents : 0;
    note.hidden = false;
    note.innerHTML =
      `The order of the top 3 depends on the refund call. ` +
      `${other === 'include' ? 'Counting' : 'Leaving out'} refunds puts <strong>${esc(moved.name)}</strong> at #${alt.top3.indexOf(moved) + 1}` +
      ` (${money(byId[moved.id]?.refundedCents ?? 0, { whole: true })} of its orders were refunded).` +
      (gap ? ` Right now #2 and #3 are ${money(gap)} apart.` : '');
  }

  const max = summary.products[0]?.gmvCents || 1;
  $('ranks').innerHTML = summary.products
    .map((p, i) => `<li class="${i < 3 ? 'top' : ''}">
      <span class="name">${esc(p.name)}</span>
      <span><span class="bar" style="width:${(p.gmvCents / max) * 100}%; display:block"></span></span>
      <span class="val">${whole(p.gmvCents)}</span>
    </li>`)
    .join('');
}

function renderHeatmap() {
  charts.push(drawHeatmap);
}

function drawHeatmap() {
  const { summary } = current;
  const scale = state.heatScale;
  const globalMax = Math.max(1, ...summary.products.flatMap(p => p.byBlock));
  const steps = 7;
  const colorFor = (v, max) => (v <= 0 ? 'var(--heat-0)' : `var(--heat-${Math.min(steps, Math.ceil((v / max) * steps))})`);
  const blockTotals = summary.blocks.map(b => b.gmvCents);

  $('heat-sub').textContent =
    scale === 'row'
      ? 'GMV by product and block. Each row is shaded against its own best block, so you can see when each product had its moment.'
      : 'GMV by product and block, all on one scale. Shows which products carried the stream.';

  heatmap($('chart-heat'), {
    rows: summary.products.map(p => ({ name: p.name, values: p.byBlock, max: Math.max(1, ...p.byBlock), product: p })),
    columns: summary.blocks.map(b => clock(b.startLocal, { suffix: false })),
    color: (v, r) => colorFor(v, scale === 'row' ? r.max : globalMax),
    tip: (r, c) => () =>
      `<b>${esc(r.name)}</b>` +
      row('Block', `${blockSpan(summary.blocks[c])}`) +
      row('GMV', money(r.values[c])) +
      row('Share of block', blockTotals[c] ? pct(r.values[c] / blockTotals[c]) : '–') +
      row(scale === 'row' ? 'Of its best block' : 'Of the top cell', pct(r.values[c] / (scale === 'row' ? r.max : globalMax))),
    ariaLabel: 'Heatmap of GMV by product and 10-minute block.',
  });

  const top = scale === 'row' ? 'its best block' : whole(globalMax);
  $('heat-legend').innerHTML =
    `<span>$0</span><span class="steps">${['0', ...Array.from({ length: steps }, (_, i) => String(i + 1))].map(i => `<i style="background:var(--heat-${i})"></i>`).join('')}</span><span>${top}</span>`;
}

function renderDiscounts() {
  const { summary, cleaned } = current;
  const promo = summary.promo;
  const shares = summary.blocks.map(b => (b.orders ? b.discountedOrders / b.orders : 0));
  const median = [...shares].sort((a, b) => a - b)[Math.floor(shares.length / 2)];

  charts.push(() =>
    columnChart($('chart-discount'), {
      data: summary.blocks.map((b, i) => ({
        tick: clock(b.startLocal, { suffix: false }),
        values: [shares[i] * 100],
        tip: () =>
          `<b>${blockSpan(b)} ${current.tz}</b>` +
          row('Orders with a discount', `${int(b.discountedOrders)} of ${int(b.orders)}`) +
          row('Share', pct(shares[i])) +
          row('Discount given', money(b.discountCents)),
      })),
      series: [{ name: 'Discounted share', color: 'var(--series-1)' }],
      height: 330,
      yFormat: v => `${Math.round(v)}%`,
      labelMax: true,
      labelFormat: v => `${Math.round(v)}%`,
      reference: { value: median * 100, label: `typical block, ${pct(median)}` },
      band: promoBand(),
      xTickEvery: 3,
      ariaLabel: 'Share of orders with a discount, per 10-minute block.',
      minWidth: 460,
    }),
  );

  if (promo) {
    const blocks = summary.blocks;
    const inside = blocks.slice(promo.from, promo.to + 1);
    // Same baseline as findPromo: the opening block is left out while viewers arrive.
    const rest = blocks.filter((_, i) => i < promo.from || i > promo.to).slice(promo.from > 0 ? 1 : 0);
    const aov = list => {
      const o = list.reduce((s, b) => s + b.orders, 0);
      return o ? list.reduce((s, b) => s + b.gmvCents, 0) / o : 0;
    };
    const ordersPer = list => list.reduce((s, b) => s + b.orders, 0) / Math.max(1, list.length);
    $('promo-sub').textContent =
      `${span(blocks[promo.from].startLocal, blocks[promo.to].startLocal + cleaned.stream.blockMs)}: blocks where at least twice the usual share of orders used a discount. ` +
      `"Rest" leaves out the first block, while viewers were still arriving.`;
    const lines = [
      ['Orders with a discount', pct(promo.insideShare), pct(promo.outsideShare)],
      ['GMV per block', whole(promo.insideAvgGmvCents), whole(promo.outsideAvgGmvCents)],
      ['Orders per block', ordersPer(inside).toFixed(0), ordersPer(rest).toFixed(0)],
      ['Average order', money(aov(inside)), money(aov(rest))],
      ['Discount given per block', whole(promo.discountCents / inside.length), whole(rest.reduce((s, b) => s + b.discountCents, 0) / Math.max(1, rest.length))],
    ];
    $('promo-compare').innerHTML =
      '<span class="h"></span><span class="h v">Window</span><span class="h v">Rest</span>' +
      lines.map(([k, a, b]) => `<dt>${k}</dt><dd>${a}</dd><dd>${b}</dd>`).join('');
  } else {
    $('promo-sub').textContent = 'No block stood out: discounts were spread evenly through the stream.';
    $('promo-compare').innerHTML = '';
  }

  // Discount size as a share of the line, rounded to the nearest 5%.
  const tiers = new Map();
  for (const r of cleaned.valid) {
    if (!r.counted || !r.subtotalCents) continue;
    const t = Math.round((r.discountCents / r.subtotalCents) * 20) * 5;
    const cur = tiers.get(t) || { orders: 0, cents: 0, gmv: 0 };
    cur.orders++; cur.cents += r.discountCents; cur.gmv += r.valueCents;
    tiers.set(t, cur);
  }
  $('table-tiers').innerHTML =
    '<thead><tr><th>Discount</th><th class="num">Orders</th><th class="num">Given</th><th class="num">GMV</th></tr></thead><tbody>' +
    [...tiers]
      .sort((a, b) => a[0] - b[0])
      .map(([t, v]) => `<tr><td>${t === 0 ? 'None' : `${t}% off`}</td><td class="num">${int(v.orders)}</td><td class="num">${whole(v.cents)}</td><td class="num">${whole(v.gmv)}</td></tr>`)
      .join('') +
    '</tbody>';
}

function renderLeakage() {
  const { summary } = current;
  const { totals } = summary;
  $('leak-sub').textContent =
    `${int(totals.cancelledOrders)} cancelled orders (${whole(totals.cancelledCents)}) and ${int(totals.refundedOrders)} refunded (${whole(totals.refundedCents)}), at their order value. ` +
    `Together that is worth ${pct((totals.cancelledCents + totals.refundedCents) / Math.max(1, totals.gmvCents), 1)} of GMV.`;
  $('leak-legend').innerHTML = '<span><i style="background:var(--series-2)"></i>Cancelled</span><span><i style="background:var(--series-3)"></i>Refunded</span>';

  charts.push(() =>
    columnChart($('chart-leak'), {
      data: summary.blocks.map(b => ({
        tick: clock(b.startLocal, { suffix: false }),
        values: [b.cancelledCents / 100, b.refundedCents / 100],
        tip: () =>
          `<b>${blockSpan(b)} ${current.tz}</b>` +
          row('<i class="key" style="background:var(--series-2)"></i>Cancelled', `${int(b.cancelledOrders)} · ${money(b.cancelledCents)}`) +
          row('<i class="key" style="background:var(--series-3)"></i>Refunded', `${int(b.refundedOrders)} · ${money(b.refundedCents)}`) +
          row('Placed this block', int(b.allOrders)),
      })),
      series: [{ name: 'Cancelled', color: 'var(--series-2)' }, { name: 'Refunded', color: 'var(--series-3)' }],
      height: 220,
      yFormat: axisMoney,
      xTickEvery: 3,
      ariaLabel: 'Cancelled and refunded order value per block. The table below lists them by product.',
      minWidth: 560,
    }),
  );

  const overallCancel = totals.cancelledOrders / Math.max(1, totals.validRows);
  const overallRefund = totals.refundedOrders / Math.max(1, totals.validRows);
  const rate = (n, d, overall) => {
    const r = d ? n / d : 0;
    return `${pct(r, 1)}${d >= 20 && r >= overall * 1.5 ? '<span class="flag-high">high</span>' : ''}`;
  };
  $('table-leak').innerHTML =
    '<thead><tr><th>Product</th><th class="num">Orders placed</th><th class="num">Cancelled</th><th class="num">Cancel rate</th><th class="num">Refunded</th><th class="num">Refund rate</th><th class="num">Value refunded</th></tr></thead><tbody>' +
    summary.products
      .map(p => `<tr>
        <td>${esc(p.name)}</td>
        <td class="num">${int(p.allOrders)}</td>
        <td class="num">${int(p.cancelledOrders)}</td>
        <td class="num">${rate(p.cancelledOrders, p.allOrders, overallCancel)}</td>
        <td class="num">${int(p.refundedOrders)}</td>
        <td class="num">${rate(p.refundedOrders, p.allOrders, overallRefund)}</td>
        <td class="num">${money(p.refundedCents)}</td>
      </tr>`)
      .join('') +
    `</tbody><tfoot><tr><td>All products</td><td class="num">${int(totals.validRows)}</td><td class="num">${int(totals.cancelledOrders)}</td>` +
    `<td class="num">${pct(overallCancel, 1)}</td><td class="num">${int(totals.refundedOrders)}</td><td class="num">${pct(overallRefund, 1)}</td><td class="num">${money(totals.refundedCents)}</td></tr></tfoot>`;
}

function renderBuyers() {
  const { summary } = current;
  const { buyers, totals } = summary;
  $('buyers-sub').textContent =
    `${int(buyers.count)} buyers with a counted order. ${pct(buyers.repeat / Math.max(1, buyers.count))} came back for a second order or more, ` +
    `and they account for ${pct(buyers.repeatGmvCents / Math.max(1, totals.gmvCents))} of GMV.`;

  charts.push(() =>
    columnChart($('chart-buyers'), {
      data: buyers.histogram.map(h => ({
        tick: `${h.orders}`,
        values: [h.buyers],
        tip: () => `<b>${h.orders} order${h.orders === 1 ? '' : 's'}</b>` + row('Buyers', int(h.buyers)) + row('Share of buyers', pct(h.buyers / buyers.count)),
      })),
      series: [{ name: 'Buyers', color: 'var(--series-1)' }],
      height: 220,
      yFormat: v => int(v),
      labelMax: true,
      ariaLabel: 'Number of buyers by how many orders they placed.',
    }),
  );

  charts.push(() =>
    columnChart($('chart-new'), {
      data: summary.blocks.map(b => ({
        tick: clock(b.startLocal, { suffix: false }),
        values: [b.newBuyers],
        tip: () => `<b>${blockSpan(b)} ${current.tz}</b>` + row('First-time buyers', int(b.newBuyers)) + row('All orders placed', int(b.allOrders)),
      })),
      series: [{ name: 'First-time buyers', color: 'var(--series-1)' }],
      height: 220,
      yFormat: v => int(v),
      xTickEvery: 6,
      ariaLabel: 'Buyers placing their first order, per 10-minute block.',
    }),
  );
}

const SWITCHABLE = { refunded_excluded: 'refunds', refunded_included: 'refunds', qty_blank_one: 'blank quantity', qty_blank_drop: 'blank quantity' };

function renderCleaning() {
  const { cleaned, summary } = current;
  const removed = cleaned.rows.filter(r => r.excludedBy).length;
  const cancelled = summary.totals.cancelledOrders;
  const refunded = summary.totals.refundedOrders;
  const refundsOut = state.options.refunds === 'exclude';
  const steps = [
    [int(summary.totals.rawRows), 'rows in the file'],
    [`−${int(removed)}`, `not real orders (${[...new Set(cleaned.rows.filter(r => r.excludedBy).map(r => r.excludedBy))].map(c => cleaned.log.find(l => l.code === c)?.label.toLowerCase()).join(', ') || 'none'})`],
    [`−${int(cancelled)}`, 'cancelled, never paid'],
  ];
  if (refundsOut) steps.push([`−${int(refunded)}`, 'refunded']);
  steps.push([int(summary.totals.orders), 'orders counted in GMV']);
  $('ledger').innerHTML = steps.map(([n, l], i) => `<li${i === steps.length - 1 ? ' class="final"' : ''}><b>${n}</b><span>${esc(l)}</span></li>`).join('');

  $('table-rules').innerHTML =
    '<thead><tr><th>Issue</th><th class="num">Rows</th><th class="num">Value in those rows</th><th>What I did</th><th>Why</th></tr></thead><tbody>' +
    cleaned.log
      .map(l => {
        const shown = l.rows.slice(0, 400);
        const ids = shown.map(r => `${esc(r.orderId || '(no id)')} <span class="muted">line ${r.line}</span>`).join(' · ');
        const more = l.rows.length > shown.length ? ` · and ${int(l.rows.length - shown.length)} more` : '';
        return `<tr>
          <td><details><summary>${esc(l.label)}</summary><div class="ids">${ids}${more}</div></details></td>
          <td class="num">${int(l.count)}</td>
          <td class="num">${money(l.valueCents)}</td>
          <td class="action">${esc(l.action)}${SWITCHABLE[l.code] ? `<span class="switch">Switch "${SWITCHABLE[l.code]}" above to change</span>` : ''}</td>
          <td>${esc(l.why)}</td>
        </tr>`;
      })
      .join('') +
    '</tbody>';
}

function renderDownloads() {
  const files = exports(current.cleaned, current.summary);
  const base = (state.fileName || 'export').replace(/\.csv$/i, '');
  $('downloads').innerHTML = Object.keys(files).map(name => `<button type="button" data-file="${name}">${name}</button>`).join('');
  $('downloads').querySelectorAll('button').forEach(btn => {
    btn.addEventListener('click', () => {
      const blob = new Blob([files[btn.dataset.file]], { type: 'text/csv' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${base}-${btn.dataset.file}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
  });
}

boot();
