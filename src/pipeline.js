// Cleaning and aggregation for a live-stream order export.
// Runs unchanged in the browser and in Node. All money is integer cents.

export const DEFAULT_OPTIONS = {
  refunds: 'exclude',     // 'exclude' | 'include'
  blankQty: 'one',        // 'one' | 'drop'
  blockMinutes: 10,
};

export const RULES = {
  test_order: {
    label: 'Test order',
    action: 'Removed',
    why: 'Labelled as a test in the product name or order ID. It was never a real sale.',
  },
  duplicate_exact: {
    label: 'Exact duplicate row',
    action: 'Removed the extra copy',
    why: 'Every field matches an earlier row, including the order ID. That is an export glitch, not a second purchase.',
  },
  duplicate_conflict: {
    label: 'Order ID reused with different details',
    action: 'Kept the first row',
    why: 'Two different orders cannot share an ID. The first row is kept and the later one is set aside for a human to check.',
  },
  status_update: {
    label: 'Same order, later status',
    action: 'Used the latest status',
    why: 'The rows only differ by status, so the later row reads as an update to the same order.',
  },
  status_format: {
    label: 'Status with stray spaces or capitals',
    action: 'Normalized, kept',
    why: '" Completed " is clearly "completed". Dropping it would lose a real sale.',
  },
  status_unknown: {
    label: 'Unrecognized status',
    action: 'Removed',
    why: 'Only completed, cancelled and refunded have a known meaning. Anything else is left out rather than guessed.',
  },
  cancelled: {
    label: 'Cancelled orders',
    action: 'Not counted in GMV',
    why: 'The buyer never paid, so there was no sale. They are tracked separately as checkout drop-off.',
  },
  refunded_excluded: {
    label: 'Refunded orders',
    action: 'Not counted in GMV',
    why: 'The money went back to the buyer. Leaving them out keeps GMV equal to what the brand actually keeps. Switch to "include" to see GMV as it stood when the stream ended.',
  },
  refunded_included: {
    label: 'Refunded orders',
    action: 'Counted in GMV',
    why: 'Counted as sales made during the stream, the way many platforms report live GMV. Refunds are still shown separately.',
  },
  price_format: {
    label: 'Price written with a currency symbol',
    action: 'Stripped "$", kept',
    why: '"$6.00" and "6.00" are the same price. Only the formatting is different.',
  },
  money_invalid: {
    label: 'Price or discount not readable',
    action: 'Removed',
    why: 'A line with no usable price cannot be valued.',
  },
  qty_blank_one: {
    label: 'Blank quantity',
    action: 'Counted as 1',
    why: 'A placed order has at least one unit, and {qtyOneShare} of orders with a quantity are for exactly one. The most this can be off by is a few units of one product.',
  },
  qty_blank_drop: {
    label: 'Blank quantity',
    action: 'Removed',
    why: 'Strict reading: with no quantity there is no way to value the line.',
  },
  qty_invalid: {
    label: 'Quantity not a positive whole number',
    action: 'Removed',
    why: 'Zero, negative or fractional units do not describe a real order.',
  },
  ts_format: {
    label: 'Timestamp in a different format',
    action: 'Parsed, kept',
    why: 'Missing seconds or a timezone. It is read in the stream\'s own timezone. Only the 10-minute block matters, and the minute is enough to place it.',
  },
  ts_invalid: {
    label: 'Timestamp not readable',
    action: 'Removed',
    why: 'Without a time there is no way to place the order in a 10-minute block.',
  },
  name_mismatch: {
    label: 'Product name differs from its ID',
    action: 'Used the standard name for that ID',
    why: 'The product ID is more reliable than free text. Every row for an ID gets that ID\'s most common name.',
  },
  discount_over: {
    label: 'Discount below zero or above the line total',
    action: 'Clamped between $0 and the line total',
    why: 'A line cannot be worth less than zero.',
  },
  outside_window: {
    label: 'Order outside the stream window',
    action: 'Removed',
    why: 'Placed before the stream started or after it ended, so it does not belong to any block.',
  },
};

const MONEY_RE = /^-?\d+(\.\d+)?$/;
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/;
const US_RE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})[ ,]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?$/;

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let i = 0;
  if (text.charCodeAt(0) === 0xfeff) i = 1;
  for (; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      rows.push(row); row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  const nonEmpty = rows.filter(r => r.some(v => v.trim() !== ''));
  if (!nonEmpty.length) return [];
  const header = nonEmpty[0].map(h => h.trim().toLowerCase());
  return nonEmpty.slice(1).map((r, idx) => {
    const obj = { _line: idx + 2 };
    header.forEach((h, j) => { obj[h] = r[j] ?? ''; });
    return obj;
  });
}

function parseMoney(raw) {
  const s = String(raw ?? '').trim();
  const stripped = s.replace(/[$,\s]/g, '');
  if (stripped === '' || !MONEY_RE.test(stripped)) return { ok: false, blank: stripped === '' };
  return { ok: true, cents: Math.round(parseFloat(stripped) * 100), reformatted: stripped !== s };
}

function parseOffset(tz) {
  if (!tz) return null;
  if (tz === 'Z') return 0;
  const m = tz.match(/^([+-])(\d{2}):?(\d{2})$/);
  const mins = parseInt(m[2], 10) * 60 + parseInt(m[3], 10);
  return m[1] === '-' ? -mins : mins;
}

// Returns wall-clock parts plus the offset if the string carried one.
function parseTimestamp(raw) {
  const s = String(raw ?? '').trim();
  let m = s.match(ISO_RE);
  if (m) {
    return {
      ok: true, standard: true,
      wall: Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)),
      offset: parseOffset(m[7]),
      hasSeconds: m[6] !== undefined,
    };
  }
  m = s.match(US_RE);
  if (m) {
    let hour = +m[4];
    const ampm = m[7] && m[7].toUpperCase();
    if (ampm === 'PM' && hour < 12) hour += 12;
    if (ampm === 'AM' && hour === 12) hour = 0;
    return {
      ok: true, standard: false,
      wall: Date.UTC(+m[3], +m[1] - 1, +m[2], hour, +m[5], +(m[6] || 0)),
      offset: null,
      hasSeconds: m[6] !== undefined,
    };
  }
  return { ok: false };
}

function mode(values) {
  const counts = new Map();
  let best = null;
  let bestN = 0;
  for (const v of values) {
    const n = (counts.get(v) || 0) + 1;
    counts.set(v, n);
    if (n > bestN) { best = v; bestN = n; }
  }
  return best;
}

const isTest = r => /\btest\b/i.test(r.product_name) || /test/i.test(r.order_id);

export function cleanOrders(rawRows, options = {}) {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const flagged = new Map(); // rule -> rows
  const flag = (code, row) => {
    if (!flagged.has(code)) flagged.set(code, []);
    flagged.get(code).push(row);
    row.flags.push(code);
  };
  const drop = (code, row) => {
    flag(code, row);
    if (!row.excludedBy) row.excludedBy = code;
  };

  const rows = rawRows.map(r => ({
    line: r._line,
    raw: r,
    orderId: String(r.order_id ?? '').trim(),
    buyerId: String(r.buyer_id ?? '').trim(),
    productId: String(r.product_id ?? '').trim(),
    productName: String(r.product_name ?? '').trim(),
    flags: [],
    excludedBy: null,
  }));

  // Timestamps first: rows without an offset borrow the export's usual one.
  const parsedTs = rows.map(r => parseTimestamp(r.raw.timestamp));
  const streamOffset = mode(parsedTs.filter(p => p.ok && p.offset !== null).map(p => p.offset)) ?? 0;

  rows.forEach((row, i) => {
    const r = row.raw;
    const ts = parsedTs[i];
    if (isTest(r)) drop('test_order', row);

    if (!ts.ok) drop('ts_invalid', row);
    else {
      const offset = ts.offset ?? streamOffset;
      row.epoch = ts.wall - offset * 60000;
      row.localMs = row.epoch + streamOffset * 60000;
      if (!ts.standard || ts.offset === null) flag('ts_format', row);
    }

    const statusRaw = String(r.status ?? '');
    const status = statusRaw.trim().toLowerCase().replace(/^canceled$/, 'cancelled');
    row.status = status;
    if (!['completed', 'cancelled', 'refunded'].includes(status)) drop('status_unknown', row);
    else if (statusRaw !== status) flag('status_format', row);

    const price = parseMoney(r.unit_price);
    const disc = parseMoney(r.discount);
    if (!price.ok || (!disc.ok && !disc.blank)) drop('money_invalid', row);
    else {
      row.unitCents = price.cents;
      row.discountCents = disc.ok ? disc.cents : 0;
      if (price.reformatted || disc.reformatted) flag('price_format', row);
    }

    const qtyRaw = String(r.qty ?? '').trim();
    if (qtyRaw === '') {
      if (opts.blankQty === 'drop') drop('qty_blank_drop', row);
      else { row.qty = 1; flag('qty_blank_one', row); }
    } else if (!/^\d+$/.test(qtyRaw) || +qtyRaw <= 0) drop('qty_invalid', row);
    else row.qty = +qtyRaw;
  });

  // Duplicates. Compare on normalized values so "$6.00" and "6.00" match.
  const signature = row => [row.orderId, row.epoch, row.buyerId, row.productId, row.qty, row.unitCents, row.discountCents].join('|');
  const firstById = new Map();
  for (const row of rows) {
    if (row.excludedBy === 'test_order' || !row.orderId) continue;
    const first = firstById.get(row.orderId);
    if (!first) { firstById.set(row.orderId, row); continue; }
    if (signature(first) === signature(row)) {
      if (first.status === row.status) drop('duplicate_exact', row);
      else {
        first.status = row.status;
        flag('status_update', first);
        drop('status_update', row);
      }
    } else drop('duplicate_conflict', row);
  }

  // Product names: the ID wins.
  const namesById = new Map();
  for (const row of rows) {
    if (row.excludedBy) continue;
    if (!namesById.has(row.productId)) namesById.set(row.productId, []);
    namesById.get(row.productId).push(row.productName);
  }
  const canonical = new Map([...namesById].map(([id, names]) => [id, mode(names)]));
  for (const row of rows) {
    const name = canonical.get(row.productId);
    if (name && !row.excludedBy && row.productName !== name) flag('name_mismatch', row);
    if (name && !row.excludedBy) row.productName = name;
  }

  // Line value.
  for (const row of rows) {
    if (row.unitCents === undefined || row.qty === undefined) continue;
    const subtotal = row.qty * row.unitCents;
    if (row.discountCents > subtotal || row.discountCents < 0) {
      flag('discount_over', row);
      row.discountCents = Math.min(Math.max(row.discountCents, 0), subtotal);
    }
    row.subtotalCents = subtotal;
    row.valueCents = subtotal - row.discountCents;
  }

  // Stream window: the largest run of orders with no gap over 30 minutes.
  // A stray order hours away would otherwise stretch the window around it.
  const blockMs = opts.blockMinutes * 60000;
  const timed = rows.filter(r => !r.excludedBy && r.localMs !== undefined);
  const times = timed.map(r => r.localMs).sort((x, y) => x - y);
  let run = { from: 0, to: -1 };
  for (let i = 0, from = 0; i < times.length; i++) {
    if (i > 0 && times[i] - times[i - 1] > 30 * 60000) from = i;
    if (i - from > run.to - run.from) run = { from, to: i };
  }
  const firstLocal = times.length ? times[run.from] : 0;
  const lastLocal = times.length ? times[run.to] : 0;
  const startLocal = opts.streamStart !== undefined ? opts.streamStart : Math.floor(firstLocal / blockMs) * blockMs;
  const blockCount = opts.blockCount ?? Math.max(1, Math.floor((lastLocal - startLocal) / blockMs) + 1);
  for (const row of timed) {
    const b = Math.floor((row.localMs - startLocal) / blockMs);
    if (b < 0 || b >= blockCount) drop('outside_window', row);
    else row.block = b;
  }

  // Status decides what counts as a sale.
  for (const row of rows) {
    if (row.excludedBy) continue;
    if (row.status === 'cancelled') flag('cancelled', row);
    if (row.status === 'refunded') flag(opts.refunds === 'include' ? 'refunded_included' : 'refunded_excluded', row);
    row.counted = row.status === 'completed' || (row.status === 'refunded' && opts.refunds === 'include');
  }

  const withQty = rows.filter(r => /^\d+$/.test(String(r.raw.qty ?? '').trim()));
  const qtyOneShare = withQty.length ? Math.round((withQty.filter(r => +r.raw.qty.trim() === 1).length / withQty.length) * 100) + '%' : 'most';

  const log = Object.keys(RULES)
    .filter(code => flagged.has(code))
    .map(code => {
      const affected = flagged.get(code);
      return {
        code,
        ...RULES[code],
        why: RULES[code].why.replace('{qtyOneShare}', qtyOneShare),
        count: affected.length,
        valueCents: affected.reduce((s, r) => s + (r.valueCents || 0), 0),
        rows: affected.map(r => ({ line: r.line, orderId: r.orderId, status: r.status, valueCents: r.valueCents ?? null })),
      };
    });

  return {
    options: opts,
    rows,
    valid: rows.filter(r => !r.excludedBy),
    log,
    stream: { offsetMinutes: streamOffset, startLocal, blockMs, blockCount },
  };
}

export function summarize(cleaned) {
  const { valid, stream } = cleaned;
  const counted = valid.filter(r => r.counted);
  const blocks = Array.from({ length: stream.blockCount }, (_, i) => ({
    index: i,
    startLocal: stream.startLocal + i * stream.blockMs,
    gmvCents: 0, orders: 0, units: 0, discountCents: 0, discountedOrders: 0,
    cancelledCents: 0, cancelledOrders: 0, refundedCents: 0, refundedOrders: 0,
    allOrders: 0, newBuyers: 0,
  }));

  const products = new Map();
  const product = row => {
    if (!products.has(row.productId)) {
      products.set(row.productId, {
        id: row.productId, name: row.productName, unitCents: row.unitCents,
        gmvCents: 0, orders: 0, units: 0, discountCents: 0,
        cancelledOrders: 0, cancelledCents: 0, refundedOrders: 0, refundedCents: 0, allOrders: 0,
        byBlock: new Array(stream.blockCount).fill(0),
      });
    }
    return products.get(row.productId);
  };

  const seenBuyers = new Set();
  const byTime = [...valid].sort((a, b) => a.epoch - b.epoch || a.line - b.line);
  for (const row of byTime) {
    const b = blocks[row.block];
    const p = product(row);
    b.allOrders++; p.allOrders++;
    if (!seenBuyers.has(row.buyerId)) { seenBuyers.add(row.buyerId); b.newBuyers++; }
    if (row.status === 'cancelled') {
      b.cancelledOrders++; b.cancelledCents += row.valueCents;
      p.cancelledOrders++; p.cancelledCents += row.valueCents;
    }
    if (row.status === 'refunded') {
      b.refundedOrders++; b.refundedCents += row.valueCents;
      p.refundedOrders++; p.refundedCents += row.valueCents;
    }
    if (!row.counted) continue;
    b.gmvCents += row.valueCents; b.orders++; b.units += row.qty; b.discountCents += row.discountCents;
    if (row.discountCents > 0) b.discountedOrders++;
    p.gmvCents += row.valueCents; p.orders++; p.units += row.qty; p.discountCents += row.discountCents;
    p.byBlock[row.block] += row.valueCents;
  }

  const totalGmv = counted.reduce((s, r) => s + r.valueCents, 0);
  const productList = [...products.values()]
    .map(p => ({ ...p, share: totalGmv ? p.gmvCents / totalGmv : 0 }))
    .sort((a, b) => b.gmvCents - a.gmvCents || a.id.localeCompare(b.id));

  // Buyers, on counted orders.
  const buyerOrders = new Map();
  const buyerGmv = new Map();
  for (const r of counted) {
    buyerOrders.set(r.buyerId, (buyerOrders.get(r.buyerId) || 0) + 1);
    buyerGmv.set(r.buyerId, (buyerGmv.get(r.buyerId) || 0) + r.valueCents);
  }
  const histogram = new Map();
  for (const n of buyerOrders.values()) histogram.set(n, (histogram.get(n) || 0) + 1);
  const repeatBuyers = [...buyerOrders.values()].filter(n => n > 1).length;
  const repeatGmv = [...buyerOrders].filter(([, n]) => n > 1).reduce((s, [id]) => s + buyerGmv.get(id), 0);

  const totals = {
    gmvCents: totalGmv,
    orders: counted.length,
    units: counted.reduce((s, r) => s + r.qty, 0),
    discountCents: counted.reduce((s, r) => s + r.discountCents, 0),
    listCents: counted.reduce((s, r) => s + r.subtotalCents, 0),
    buyers: buyerOrders.size,
    cancelledOrders: valid.filter(r => r.status === 'cancelled').length,
    cancelledCents: valid.filter(r => r.status === 'cancelled').reduce((s, r) => s + r.valueCents, 0),
    refundedOrders: valid.filter(r => r.status === 'refunded').length,
    refundedCents: valid.filter(r => r.status === 'refunded').reduce((s, r) => s + r.valueCents, 0),
    validRows: valid.length,
    rawRows: cleaned.rows.length,
  };
  totals.aovCents = totals.orders ? Math.round(totals.gmvCents / totals.orders) : 0;

  return {
    totals,
    blocks,
    products: productList,
    top3: productList.slice(0, 3),
    buyers: {
      count: buyerOrders.size,
      repeat: repeatBuyers,
      repeatGmvCents: repeatGmv,
      histogram: [...histogram].sort((a, b) => a[0] - b[0]).map(([orders, buyers]) => ({ orders, buyers })),
    },
    promo: findPromo(blocks),
  };
}

// A promo window is a run of blocks where the share of discounted orders is
// at least double the stream's typical (median) share.
export function findPromo(blocks) {
  const shares = blocks.map(b => (b.orders ? b.discountedOrders / b.orders : 0));
  const sorted = [...shares].sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
  const hot = shares.map(s => median > 0 && s >= median * 2);
  let best = null;
  for (let i = 0; i < hot.length; i++) {
    if (!hot[i]) continue;
    let j = i;
    while (j + 1 < hot.length && hot[j + 1]) j++;
    if (!best || j - i > best.to - best.from) best = { from: i, to: j };
    i = j;
  }
  if (!best) return null;
  const inside = blocks.slice(best.from, best.to + 1);
  // Leave out the opening block, while viewers are still arriving.
  const outside = blocks.filter((_, i) => i < best.from || i > best.to).slice(best.from > 0 ? 1 : 0);
  const avg = list => (list.length ? list.reduce((s, b) => s + b.gmvCents, 0) / list.length : 0);
  const share = list => {
    const o = list.reduce((s, b) => s + b.orders, 0);
    return o ? list.reduce((s, b) => s + b.discountedOrders, 0) / o : 0;
  };
  return {
    ...best,
    medianShare: median,
    insideShare: share(inside),
    outsideShare: share(outside),
    insideAvgGmvCents: avg(inside),
    outsideAvgGmvCents: avg(outside),
    discountCents: inside.reduce((s, b) => s + b.discountCents, 0),
  };
}

export function analyze(text, options) {
  const cleaned = cleanOrders(parseCsv(text), options);
  return { cleaned, summary: summarize(cleaned) };
}

// ---------- formatting shared by the dashboard and the CLI ----------

export function money(cents, { whole = false } = {}) {
  const v = cents / 100;
  return v.toLocaleString('en-US', {
    style: 'currency', currency: 'USD',
    minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2,
  });
}

export function clock(localMs, { suffix = true } = {}) {
  const d = new Date(localMs);
  let h = d.getUTCHours();
  const m = String(d.getUTCMinutes()).padStart(2, '0');
  const pm = h >= 12;
  h = h % 12 || 12;
  return suffix ? `${h}:${m} ${pm ? 'PM' : 'AM'}` : `${h}:${m}`;
}

export function blockLabel(block, blockMs) {
  return `${clock(block.startLocal, { suffix: false })}–${clock(block.startLocal + blockMs)}`;
}

export function tzLabel(offsetMinutes) {
  if (offsetMinutes === -300) return 'ET';
  if (offsetMinutes === -360) return 'CT';
  if (offsetMinutes === -420) return 'MT';
  if (offsetMinutes === -480) return 'PT';
  const sign = offsetMinutes < 0 ? '-' : '+';
  const a = Math.abs(offsetMinutes);
  return `UTC${sign}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`;
}

const csvCell = v => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (header, rows) => [header, ...rows].map(r => r.map(csvCell).join(',')).join('\n') + '\n';

export function exports(cleaned, summary) {
  const { stream } = cleaned;
  const cents = c => (c / 100).toFixed(2);
  return {
    'gmv_by_block.csv': toCsv(
      ['block_start', 'block_end', 'gmv', 'orders', 'units', 'discounts', 'cancelled_orders', 'refunded_orders'],
      summary.blocks.map(b => [
        clock(b.startLocal), clock(b.startLocal + stream.blockMs), cents(b.gmvCents), b.orders, b.units,
        cents(b.discountCents), b.cancelledOrders, b.refundedOrders,
      ]),
    ),
    'products.csv': toCsv(
      ['rank', 'product_id', 'product_name', 'gmv', 'share', 'orders', 'units', 'cancelled_orders', 'refunded_orders'],
      summary.products.map((p, i) => [
        i + 1, p.id, p.name, cents(p.gmvCents), (p.share * 100).toFixed(1) + '%', p.orders, p.units, p.cancelledOrders, p.refundedOrders,
      ]),
    ),
    'orders_clean.csv': toCsv(
      ['line', 'order_id', 'timestamp_local', 'block', 'buyer_id', 'product_id', 'product_name', 'qty', 'unit_price', 'discount', 'line_value', 'status', 'counted_in_gmv', 'excluded_by', 'flags'],
      cleaned.rows.map(r => [
        r.line, r.orderId, r.localMs !== undefined ? new Date(r.localMs).toISOString().slice(0, 19).replace('T', ' ') : '',
        r.block ?? '', r.buyerId, r.productId, r.productName, r.qty ?? '',
        r.unitCents !== undefined ? cents(r.unitCents) : '', r.discountCents !== undefined ? cents(r.discountCents) : '',
        r.valueCents !== undefined ? cents(r.valueCents) : '', r.status, r.counted ? 'yes' : 'no', r.excludedBy ?? '', r.flags.join(' '),
      ]),
    ),
  };
}
