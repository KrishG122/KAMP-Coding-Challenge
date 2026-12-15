#!/usr/bin/env node
// Same pipeline as the dashboard, for running after every stream.
//
//   node scripts/report.mjs <export.csv> [--out dir] [--include-refunds] [--drop-blank-qty]
//
// Writes to ./report by default: gmv_by_block.csv, products.csv, orders_clean.csv and report.md.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, basename } from 'node:path';
import { analyze, exports, money, clock, tzLabel } from '../src/pipeline.js';
import { hostNote } from '../src/insights.js';

const args = process.argv.slice(2);
const input = args.find(a => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--out');
if (!input) {
  console.error('usage: node scripts/report.mjs <export.csv> [--out dir] [--include-refunds] [--drop-blank-qty]');
  process.exit(1);
}
const outDir = args.includes('--out') ? args[args.indexOf('--out') + 1] : 'report';
const options = {
  refunds: args.includes('--include-refunds') ? 'include' : 'exclude',
  blankQty: args.includes('--drop-blank-qty') ? 'drop' : 'one',
};

const { cleaned, summary } = analyze(readFileSync(input, 'utf8'), options);
const { totals, blocks, top3 } = summary;
if (!totals.validRows) {
  console.error(`No readable orders in ${input}. Check the cleaning log in the dashboard for why each row was set aside.`);
  process.exit(1);
}
const { blockMs, offsetMinutes } = cleaned.stream;
const tz = tzLabel(offsetMinutes);

const md = [];
md.push(`# Stream report: ${basename(input)}`, '');
md.push(`GMV is sales after discounts. Cancelled orders are left out, and refunded orders are ${options.refunds === 'include' ? 'counted' : 'left out'}. Times are ${tz}.`, '');
md.push(`**GMV ${money(totals.gmvCents)}** from ${totals.orders.toLocaleString()} orders, ${totals.units.toLocaleString()} units, ${totals.buyers.toLocaleString()} buyers.`, '');
md.push('## GMV by 10-minute block', '', '| Block | GMV | Orders |', '|---|---:|---:|');
for (const b of blocks) md.push(`| ${clock(b.startLocal)} – ${clock(b.startLocal + blockMs)} | ${money(b.gmvCents)} | ${b.orders} |`);
md.push(`| **Total** | **${money(totals.gmvCents)}** | **${totals.orders}** |`, '');
md.push('## Top 3 products by GMV', '');
top3.forEach((p, i) => md.push(`${i + 1}. ${p.name}: ${money(p.gmvCents)} (${(p.share * 100).toFixed(1)}% of GMV, ${p.units} units)`));
md.push('', '## How the messy rows were handled', '', '| Issue | Rows | Value | What I did | Why |', '|---|---:|---:|---|---|');
for (const l of cleaned.log) {
  const ids = l.rows.length <= 3 ? ` (${l.rows.map(r => r.orderId).join(', ')})` : '';
  md.push(`| ${l.label}${ids} | ${l.count} | ${money(l.valueCents)} | ${l.action} | ${l.why} |`);
}
md.push('', '## Note to the host', '');
for (const n of hostNote(cleaned, summary)) md.push(`**${n.title}.** ${n.body}`, '');

mkdirSync(outDir, { recursive: true });
for (const [name, body] of Object.entries(exports(cleaned, summary))) writeFileSync(join(outDir, name), body);
writeFileSync(join(outDir, 'report.md'), md.join('\n'));

console.log(`GMV ${money(totals.gmvCents)} across ${blocks.length} blocks. Top: ${top3.map(p => p.name).join(', ')}.`);
console.log(`Wrote ${outDir}/report.md, gmv_by_block.csv, products.csv, orders_clean.csv`);
