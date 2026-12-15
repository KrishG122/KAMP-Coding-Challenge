import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyze, parseCsv, cleanOrders, summarize } from '../src/pipeline.js';

const sample = readFileSync(new URL('../data/kamp-live-orders-sample.csv', import.meta.url), 'utf8');
const HEADER = 'order_id,timestamp,buyer_id,product_id,product_name,qty,unit_price,discount,status';
const run = (lines, options) => {
  const cleaned = cleanOrders(parseCsv([HEADER, ...lines].join('\n')), options);
  return { cleaned, summary: summarize(cleaned) };
};
const codes = cleaned => cleaned.log.map(l => l.code);

test('sample: totals match the independent Python check', () => {
  const { summary } = analyze(sample);
  assert.equal(summary.totals.gmvCents, 4213045);
  assert.equal(summary.totals.orders, 1801);
  assert.equal(summary.blocks.length, 18);
  assert.equal(summary.blocks[0].gmvCents, 146850);
  assert.equal(summary.blocks[17].gmvCents, 242320);
  assert.equal(summary.blocks.reduce((s, b) => s + b.gmvCents, 0), summary.totals.gmvCents);
  assert.deepEqual(summary.top3.map(p => p.id), ['P101', 'P100', 'P103']);
});

test('sample: counting refunds swaps #2 and #3', () => {
  const { summary } = analyze(sample, { refunds: 'include' });
  assert.equal(summary.totals.gmvCents, 4471305);
  assert.deepEqual(summary.top3.map(p => p.id), ['P101', 'P103', 'P100']);
});

test('sample: every messy row is caught once', () => {
  const { cleaned } = analyze(sample);
  const byCode = Object.fromEntries(cleaned.log.map(l => [l.code, l.rows.map(r => r.orderId)]));
  assert.deepEqual(byCode.test_order, ['KO-TEST1']);
  assert.deepEqual(byCode.duplicate_exact, ['KO-10301']);
  assert.deepEqual(byCode.status_format, ['KO-10900']);
  assert.deepEqual(byCode.price_format, ['KO-10700']);
  assert.deepEqual(byCode.qty_blank_one, ['KO-11100']);
  assert.deepEqual(byCode.ts_format, ['KO-11300']);
  assert.equal(byCode.cancelled.length, 111);
  assert.equal(byCode.refunded_excluded.length, 88);
});

test('odd timestamp lands in the 8:40 block', () => {
  const { cleaned } = analyze(sample);
  const row = cleaned.rows.find(r => r.orderId === 'KO-11300');
  assert.equal(row.block, 10);
});

test('dropping blank quantities removes exactly that row', () => {
  const a = analyze(sample).summary.totals.gmvCents;
  const b = analyze(sample, { blankQty: 'drop' }).summary.totals.gmvCents;
  assert.equal(a - b, 600);
});

test('discount is per line, not per unit', () => {
  const { summary } = run(['KO-1,2026-11-14T19:00:00-05:00,B1,P1,Pens,3,10.00,4.50,completed']);
  assert.equal(summary.totals.gmvCents, 2550);
});

test('discount larger than the line is clamped', () => {
  const { cleaned, summary } = run(['KO-1,2026-11-14T19:00:00-05:00,B1,P1,Pens,1,10.00,12.00,completed']);
  assert.ok(codes(cleaned).includes('discount_over'));
  assert.equal(summary.totals.gmvCents, 0);
});

test('same ID, only status differs: later status wins', () => {
  const { cleaned, summary } = run([
    'KO-1,2026-11-14T19:00:00-05:00,B1,P1,Pens,1,10.00,0.00,completed',
    'KO-1,2026-11-14T19:00:00-05:00,B1,P1,Pens,1,10.00,0.00,refunded',
  ]);
  assert.ok(codes(cleaned).includes('status_update'));
  assert.equal(summary.totals.gmvCents, 0);
  assert.equal(summary.totals.refundedOrders, 1);
});

test('same ID, different order: first is kept, second set aside', () => {
  const { cleaned, summary } = run([
    'KO-1,2026-11-14T19:00:00-05:00,B1,P1,Pens,1,10.00,0.00,completed',
    'KO-1,2026-11-14T19:05:00-05:00,B2,P2,Paint,1,25.00,0.00,completed',
  ]);
  assert.ok(codes(cleaned).includes('duplicate_conflict'));
  assert.equal(summary.totals.gmvCents, 1000);
});

test('unreadable values are removed, not guessed', () => {
  const { cleaned, summary } = run([
    'KO-1,yesterday,B1,P1,Pens,1,10.00,0.00,completed',
    'KO-2,2026-11-14T19:00:00-05:00,B1,P1,Pens,-1,10.00,0.00,completed',
    'KO-3,2026-11-14T19:00:00-05:00,B1,P1,Pens,1,ten,0.00,completed',
    'KO-4,2026-11-14T19:00:00-05:00,B1,P1,Pens,1,10.00,0.00,shipped',
    'KO-5,2026-11-14T19:00:00-05:00,B1,P1,Pens,1,"1,000.00",0.00,Canceled',
  ]);
  assert.deepEqual(
    codes(cleaned).filter(c => ['ts_invalid', 'qty_invalid', 'money_invalid', 'status_unknown'].includes(c)).sort(),
    ['money_invalid', 'qty_invalid', 'status_unknown', 'ts_invalid'],
  );
  assert.equal(summary.totals.gmvCents, 0);
  assert.equal(summary.totals.cancelledCents, 100000);
});

test('UTC timestamps are moved into the stream timezone', () => {
  const { cleaned } = run([
    'KO-1,2026-11-14T19:00:00-05:00,B1,P1,Pens,1,10.00,0.00,completed',
    'KO-2,2026-11-14T00:15:00Z,B1,P1,Pens,1,10.00,0.00,completed',
    'KO-3,2026-11-15T00:25:00Z,B1,P1,Pens,1,10.00,0.00,completed',
  ]);
  const byId = Object.fromEntries(cleaned.rows.map(r => [r.orderId, r]));
  assert.equal(byId['KO-3'].block, 2);
  assert.equal(byId['KO-2'].excludedBy, 'outside_window');
  assert.equal(cleaned.stream.blockCount, 3);
});

test('quoted fields and CRLF line endings parse', () => {
  const rows = parseCsv('a,b\r\n"x, y","say ""hi"""\r\n');
  assert.deepEqual([rows[0].a, rows[0].b], ['x, y', 'say "hi"']);
});

test('a product name that disagrees with its ID takes the usual name', () => {
  const { cleaned, summary } = run([
    'KO-1,2026-11-14T19:00:00-05:00,B1,P1,Pens,1,10.00,0.00,completed',
    'KO-2,2026-11-14T19:01:00-05:00,B2,P1,Pens,1,10.00,0.00,completed',
    'KO-3,2026-11-14T19:02:00-05:00,B3,P1,pens!!,1,10.00,0.00,completed',
  ]);
  assert.ok(codes(cleaned).includes('name_mismatch'));
  assert.deepEqual(summary.products.map(p => [p.name, p.orders]), [['Pens', 3]]);
});
