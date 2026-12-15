// Small SVG chart helpers. Drawn at the container's real pixel width so
// text stays a readable size; redrawn when the container resizes.

const NS = 'http://www.w3.org/2000/svg';

export function el(tag, attrs = {}, parent) {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) node.setAttribute(k, v);
  if (parent) parent.appendChild(node);
  return node;
}

function text(parent, x, y, content, attrs = {}) {
  const t = el('text', { x, y, ...attrs }, parent);
  t.textContent = content;
  return t;
}

export function niceTicks(max, count = 4) {
  if (max <= 0) return [0, 1];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw);
  const ticks = [];
  for (let v = 0; v <= max + step * 0.001; v += step) ticks.push(v);
  if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + step);
  return ticks;
}

// Column with a 4px rounded data end and a square baseline.
function columnPath(x, y, w, h, r = 4) {
  if (h <= 0) return '';
  const rr = Math.min(r, h, w / 2);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}

// ---------- tooltip ----------

let tipNode;
export const tooltip = {
  show(html, event) {
    if (!tipNode) {
      tipNode = document.createElement('div');
      tipNode.className = 'tip';
      tipNode.setAttribute('role', 'status');
      document.body.appendChild(tipNode);
    }
    tipNode.innerHTML = html;
    tipNode.style.opacity = '1';
    const pad = 14;
    const { innerWidth: vw, innerHeight: vh } = window;
    const r = tipNode.getBoundingClientRect();
    let x = event.clientX + pad;
    let y = event.clientY + pad;
    if (x + r.width > vw - 8) x = event.clientX - r.width - pad;
    if (y + r.height > vh - 8) y = event.clientY - r.height - pad;
    tipNode.style.transform = `translate(${Math.max(8, x)}px, ${Math.max(8, y)}px)`;
  },
  hide() {
    if (tipNode) tipNode.style.opacity = '0';
  },
};

function bindHover(target, html, onEnter, onLeave) {
  target.addEventListener('pointermove', e => tooltip.show(html(), e));
  target.addEventListener('pointerenter', () => onEnter && onEnter());
  target.addEventListener('pointerleave', () => { tooltip.hide(); onLeave && onLeave(); });
}

// ---------- column chart (single or stacked) ----------
//
// data:   [{ tick, values: [n, ...], tip: () => html }]
// series: [{ name, color }]

export function columnChart(container, opts) {
  const {
    data, series, height = 260, yFormat = String, band, reference, labelMax, labelFormat = yFormat,
    ariaLabel, xTickEvery = 1, minWidth = 0,
  } = opts;
  container.replaceChildren();
  const width = Math.max(container.clientWidth, minWidth);
  const m = { top: band ? 46 : 26, right: 12, bottom: 28, left: 52 };
  const w = width - m.left - m.right;
  const h = height - m.top - m.bottom;
  const svg = el('svg', { width, height, viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': ariaLabel }, container);

  const totals = data.map(d => d.values.reduce((a, b) => a + b, 0));
  const ticks = niceTicks(Math.max(...totals, reference?.value ?? 0));
  const yMax = ticks[ticks.length - 1];
  const y = v => m.top + h - (v / yMax) * h;
  const bandW = w / data.length;
  const barW = Math.min(24, bandW - 2);

  if (band) {
    const x0 = m.left + band.from * bandW;
    el('rect', { x: x0, y: 4, width: (band.to - band.from + 1) * bandW, height: h + m.top - 4, class: 'band' }, svg);
    text(svg, x0 + 6, 18, band.label, { class: 'band-label' });
  }

  for (const t of ticks) {
    el('line', { x1: m.left, x2: m.left + w, y1: y(t), y2: y(t), class: t === 0 ? 'axis' : 'grid' }, svg);
    text(svg, m.left - 8, y(t) + 4, yFormat(t), { class: 'tick', 'text-anchor': 'end' });
  }

  const maxIndex = totals.indexOf(Math.max(...totals));
  data.forEach((d, i) => {
    const cx = m.left + i * bandW + bandW / 2;
    const g = el('g', { class: 'col' }, svg);
    const hover = el('rect', { x: m.left + i * bandW, y: m.top, width: bandW, height: h, class: 'hover-band' }, g);
    let base = 0;
    const visible = d.values.map((v, s) => (v > 0 ? s : -1)).filter(s => s >= 0);
    const topSeries = visible[visible.length - 1];
    d.values.forEach((v, s) => {
      if (v <= 0) return;
      const yTop = y(base + v);
      const yBottom = y(base) - (base > 0 ? 2 : 0); // 2px surface gap between stacked segments
      const hh = yBottom - yTop;
      if (hh > 0) {
        const path = s === topSeries ? columnPath(cx - barW / 2, yTop, barW, hh) : `M${cx - barW / 2},${yTop}h${barW}v${hh}h${-barW}Z`;
        el('path', { d: path, fill: series[s].color }, g);
      }
      base += v;
    });
    if (i % xTickEvery === 0) text(svg, cx, m.top + h + 18, d.tick, { class: 'tick', 'text-anchor': 'middle' });
    if (labelMax && i === maxIndex) text(svg, cx, y(totals[i]) - 6, labelFormat(totals[i]), { class: 'value-label', 'text-anchor': 'middle' });
    bindHover(hover, d.tip, () => g.classList.add('on'), () => g.classList.remove('on'));
  });

  if (reference) {
    el('line', { x1: m.left, x2: m.left + w, y1: y(reference.value), y2: y(reference.value), class: 'reference' }, svg);
    text(svg, m.left + w, y(reference.value) - 6, reference.label, { class: 'reference-label', 'text-anchor': 'end' });
  }
}

// ---------- heatmap ----------
//
// rows: [{ name, values: [n, ...] }], color(v, row) -> css color

export function heatmap(container, { rows, columns, color, tip, ariaLabel, xTickEvery = 3 }) {
  container.replaceChildren();
  const width = container.clientWidth;
  const labelW = Math.min(190, Math.max(120, width * 0.22));
  const m = { top: 4, right: 4, bottom: 26, left: labelW };
  const cellH = 30;
  const height = m.top + rows.length * cellH + m.bottom;
  const svg = el('svg', { width, height, viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': ariaLabel }, container);
  const cellW = (width - m.left - m.right) / columns.length;

  rows.forEach((row, r) => {
    const yy = m.top + r * cellH;
    text(svg, m.left - 10, yy + cellH / 2 + 4, row.name, { class: 'row-label', 'text-anchor': 'end' });
    row.values.forEach((v, c) => {
      const cell = el('rect', {
        x: m.left + c * cellW + 1, y: yy + 1, width: Math.max(0, cellW - 2), height: cellH - 2, rx: 3,
        fill: color(v, row), class: 'cell',
      }, svg);
      bindHover(cell, () => tip(row, c), () => cell.classList.add('on'), () => cell.classList.remove('on'));
    });
  });
  columns.forEach((label, c) => {
    if (c % xTickEvery === 0) text(svg, m.left + c * cellW + 2, height - 8, label, { class: 'tick' });
  });
}
