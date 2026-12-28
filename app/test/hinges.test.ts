// Петли, линии открывания, подсветка выбранного поля и обработчики overlay в SVG.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Layout, Opening, Rect, WinElement } from '../src/types.ts';
import { sashBand } from '../src/data/profiles.ts';
import { computeLayout, layoutForDrawing } from '../src/model/layout.ts';
import * as svgMod from '../src/render/svg.ts';
import {
  HINGE_INSET_MM, buildSvg, edgePoint, handleAnchor, hingeLayout
} from '../src/render/svg.ts';

function makeWindow(opening: Opening | null, W = 900, H = 1200): WinElement {
  return {
    id: 1, type: 'casement', width: W, height: H, qty: 1, color: null, history: [], redo: [],
    root: { nid: 1, kind: 'leaf', fill: 'glass', opening }
  };
}

function makeInnerWindow(): WinElement {
  return {
    id: 2, type: 'casement', width: 1000, height: 1400, qty: 1, color: null, history: [], redo: [],
    root: {
      nid: 1, kind: 'leaf', fill: 'glass', opening: { type: 'Turn', hinge: 'left' },
      inner: {
        nid: 2, kind: 'branch', dir: 'h', sizes: null, children: [
          { nid: 3, kind: 'leaf', fill: 'glass' },
          { nid: 4, kind: 'leaf', fill: 'glass' }
        ]
      }
    }
  };
}

function makeSlidingWindow(): WinElement {
  return {
    id: 3, type: 'sliding', width: 1800, height: 1500, qty: 1, color: null, history: [], redo: [],
    root: {
      nid: 1, kind: 'branch', dir: 'v', sizes: null, dividers: ['cap'], children: [
        { nid: 2, kind: 'leaf', fill: 'glass', opening: { type: 'Sliding', hinge: 'left' } },
        { nid: 3, kind: 'leaf', fill: 'glass', opening: { type: 'FixSliding' } }
      ]
    }
  };
}

function openLinePaths(svg: string): string[] {
  return [...svg.matchAll(/<path d="([^"]+)" fill="none" stroke="#0000ff"[^>]*\/>/g)].map(m => m[1]);
}

function parseRectAttrs(tag: string): Rect {
  const get = (name: string) => Number(tag.match(new RegExp(`${name}="([^"]+)"`))?.[1]);
  return { x: get('x'), y: get('y'), w: get('width'), h: get('height') };
}

function assertHingesFit(edgeLen: number, ts: number[], len: number): void {
  const spans = ts.map(t => [t * edgeLen - len / 2, t * edgeLen + len / 2] as const).sort((a, b) => a[0] - b[0]);
  for (const [a, b] of spans) {
    assert.ok(a >= -1e-6, `петля выходит за начало кромки: ${a} < 0`);
    assert.ok(b <= edgeLen + 1e-6, `петля выходит за конец кромки: ${b} > ${edgeLen}`);
  }
  for (let i = 1; i < spans.length; i++) {
    assert.ok(spans[i][0] > spans[i - 1][1], `петли перекрываются: ${spans[i - 1][1]} >= ${spans[i][0]}`);
  }
}

test('HINGE_T удалён, HINGE_INSET_MM равен 120', () => {
  assert.equal('HINGE_T' in svgMod, false);
  assert.equal(HINGE_INSET_MM, 120);
});

test('hingeLayout: обычное окно (1200 мм, 2 петли) — постоянный отступ 120 мм', () => {
  const a = hingeLayout(1200, 2, 128);
  const b = hingeLayout(1800, 2, 128);
  assert.equal(a.ts.length, 2);
  assert.equal(b.ts.length, 2);
  assert.equal(a.len, 128);
  assert.equal(b.len, 128);
  const distA = a.ts[0] * 1200;
  const distB = b.ts[0] * 1800;
  assert.ok(Math.abs(distA - 120) < 1e-6, `ожидалось 120 мм, получено ${distA}`);
  assert.ok(Math.abs(distB - 120) < 1e-6, `ожидалось 120 мм, получено ${distB}`);
  assert.ok(Math.abs((1 - a.ts[1]) * 1200 - 120) < 1e-6);
  assert.ok(Math.abs((1 - b.ts[1]) * 1800 - 120) < 1e-6);
  assertHingesFit(1200, a.ts, a.len);
  assertHingesFit(1800, b.ts, b.len);
});

test('hingeLayout: высокая дверь (2000 мм, 3 петли) — средняя ровно по центру', () => {
  const res = hingeLayout(2000, 3, 128);
  assert.equal(res.ts.length, 3);
  assert.equal(res.ts[1], 0.5);
  assert.ok(Math.abs(res.ts[0] * 2000 - 120) < 1e-6);
  assert.ok(Math.abs((1 - res.ts[2]) * 2000 - 120) < 1e-6);
  assertHingesFit(2000, res.ts, res.len);
});

test('hingeLayout: маленькая створка (250 мм, 2 петли) — без наложения и выхода за край', () => {
  const res = hingeLayout(250, 2, 128);
  assert.equal(res.ts.length, 2);
  assert.ok(res.len < 128 && res.len > 0);
  assertHingesFit(250, res.ts, res.len);
});

test('hingeLayout: маленькая дверь (320 мм, 3 петли) — без наложения и выхода за край', () => {
  const res = hingeLayout(320, 3, 128);
  assert.equal(res.ts.length, 3);
  assert.equal(res.ts[1], 0.5);
  assert.ok(res.len < 128 && res.len > 0);
  assertHingesFit(320, res.ts, res.len);
});

test('hingeLayout: edgeLen <= 0 возвращает безопасные значения по умолчанию', () => {
  assert.deepEqual(hingeLayout(0, 2, 128), { ts: [0.2, 0.8], len: 128 });
  assert.deepEqual(hingeLayout(0, 3, 110), { ts: [0.2, 0.5, 0.8], len: 110 });
  assert.deepEqual(hingeLayout(-100, 2, 60), { ts: [0.2, 0.8], len: 60 });
});

test('buildSvg: у окон высотой 1200 и 1800 мм петли в SVG имеют одинаковый отступ 120 мм от углов створки', () => {
  const hingeCentersY = (svg: string): number[] =>
    [...svg.matchAll(/<g transform="translate\([^ ]+ ([^)]+)\) scale\(([^ ]+) ([^)]+)\)">/g)]
      .filter(m => Math.abs(Number(m[2]) - 16 / 12) < 1e-3) // HINGE_V имеет ширину 12, рисуется с T = 16 * k (при k = 1)
      .map(m => Number(m[1]) + (Number(m[3]) * 100) / 2);

  const out1 = computeLayout(makeWindow({ type: 'Turn', hinge: 'left' }, 900, 1200), null);
  const out2 = computeLayout(makeWindow({ type: 'Turn', hinge: 'left' }, 900, 1800), null);
  const r1 = out1.leaves[0].rect, r2 = out2.leaves[0].rect;
  const ys1 = hingeCentersY(buildSvg(out1.W, out1.H, out1));
  const ys2 = hingeCentersY(buildSvg(out2.W, out2.H, out2));
  assert.equal(ys1.length, 2);
  assert.equal(ys2.length, 2);
  assert.ok(Math.abs((ys1[0] - r1.y) - HINGE_INSET_MM) < 1e-6);
  assert.ok(Math.abs((r1.y + r1.h - ys1[1]) - HINGE_INSET_MM) < 1e-6);
  assert.ok(Math.abs((ys2[0] - r2.y) - HINGE_INSET_MM) < 1e-6);
  assert.ok(Math.abs((r2.y + r2.h - ys2[1]) - HINGE_INSET_MM) < 1e-6);
});

test('buildSvg: поворотная слева — линии из углов (r.x, r.y) и (r.x, r.y + r.h) к ручке', () => {
  const out = layoutForDrawing(makeWindow({ type: 'Turn', hinge: 'left' }), null);
  const r = out.leaves[0].rect;
  const band = sashBand(out.profile, out.leaves[0].node.opening);
  const [hx, hy] = handleAnchor(r, 'left', band / 2);
  const svg = buildSvg(out.W, out.H, out);
  const paths = openLinePaths(svg);
  assert.equal(paths.length, 1);
  assert.equal(paths[0], `M${r.x} ${r.y} L${hx} ${hy} M${r.x} ${r.y + r.h} L${hx} ${hy}`);
});

test('buildSvg: откидная — линии из нижних углов к середине верха', () => {
  const out = layoutForDrawing(makeWindow({ type: 'Tilt', hinge: 'left' }), null);
  const r = out.leaves[0].rect;
  const band = sashBand(out.profile, out.leaves[0].node.opening);
  const [hx, hy] = handleAnchor(r, 'bottom', band / 2);
  const [x1, y1] = edgePoint(r, 'bottom', 0);
  const [x2, y2] = edgePoint(r, 'bottom', 1);
  const svg = buildSvg(out.W, out.H, out);
  const paths = openLinePaths(svg);
  assert.equal(paths.length, 1);
  assert.equal(x1, r.x);
  assert.equal(y1, r.y + r.h);
  assert.equal(x2, r.x + r.w);
  assert.equal(y2, r.y + r.h);
  assert.equal(hx, r.x + r.w / 2);
  assert.equal(paths[0], `M${x1} ${y1} L${hx} ${hy} M${x2} ${y2} L${hx} ${hy}`);
});

test('buildSvg: поворотно-откидная — оба набора линий из точных углов', () => {
  const out = layoutForDrawing(makeWindow({ type: 'TiltTurn', hinge: 'left' }), null);
  const r = out.leaves[0].rect;
  const band = sashBand(out.profile, out.leaves[0].node.opening);
  const [thx, thy] = handleAnchor(r, 'left', band / 2);
  const [khx, khy] = handleAnchor(r, 'bottom', band / 2);
  const svg = buildSvg(out.W, out.H, out);
  const paths = openLinePaths(svg);
  assert.equal(paths.length, 2);
  assert.equal(paths[0], `M${r.x} ${r.y} L${thx} ${thy} M${r.x} ${r.y + r.h} L${thx} ${thy}`);
  assert.equal(paths[1], `M${r.x} ${r.y + r.h} L${khx} ${khy} M${r.x + r.w} ${r.y + r.h} L${khx} ${khy}`);
});

test('buildSvg: дверь — линии из углов со стороны петель сходятся в одной точке ручки', () => {
  const out = layoutForDrawing(makeWindow({ type: 'Door', hinge: 'right' }, 900, 2100), null);
  const r = out.leaves[0].rect;
  const band = sashBand(out.profile, out.leaves[0].node.opening);
  const [hx, hy] = handleAnchor(r, 'right', band / 2);
  const svg = buildSvg(out.W, out.H, out);
  const paths = openLinePaths(svg);
  assert.equal(paths.length, 1);
  assert.equal(paths[0], `M${r.x + r.w} ${r.y} L${hx} ${hy} M${r.x + r.w} ${r.y + r.h} L${hx} ${hy}`);
});

test('buildSvg: без selectedNid нет подсветки leaf-selected', () => {
  const out = layoutForDrawing(makeWindow({ type: 'Turn', hinge: 'left' }), null);
  const svg = buildSvg(out.W, out.H, out);
  assert.ok(!svg.includes('leaf-selected'));
  const slidingOut: Layout = computeLayout(makeSlidingWindow(), null);
  assert.ok(!buildSvg(slidingOut.W, slidingOut.H, slidingOut).includes('leaf-selected'));
});

test('buildSvg: selectedNid подсвечивает обычное поле, внутреннее поле и раздвижную створку', () => {
  const winOut = layoutForDrawing(makeWindow({ type: 'Turn', hinge: 'left' }), null);
  const winSvg = buildSvg(winOut.W, winOut.H, winOut, 1);
  const winSel = winSvg.match(/<rect [^>]*class="leaf-selected"[^>]*\/>/);
  assert.ok(winSel, 'должен быть прямоугольник leaf-selected');
  assert.deepEqual(parseRectAttrs(winSel[0]), winOut.leaves[0].rect);
  assert.ok(winSel[0].includes('pointer-events="none"'));

  const innerOut = layoutForDrawing(makeInnerWindow(), null);
  const innerLeaf = innerOut.leaves[0].inner!.leaves[1];
  const innerSvg = buildSvg(innerOut.W, innerOut.H, innerOut, innerLeaf.node.nid);
  const innerSel = innerSvg.match(/<rect [^>]*class="leaf-selected"[^>]*\/>/);
  assert.ok(innerSel, 'должна подсвечиваться ячейка внутри створки');
  assert.deepEqual(parseRectAttrs(innerSel[0]), innerLeaf.rect);
  assert.notDeepEqual(parseRectAttrs(innerSel[0]), innerOut.leaves[0].rect);

  const slidingOut = layoutForDrawing(makeSlidingWindow(), null);
  const mov = slidingOut.leaves.find(l => l.node.nid === 2)!;
  const slidingSvg = buildSvg(slidingOut.W, slidingOut.H, slidingOut, 2);
  const slidingSel = slidingSvg.match(/<rect [^>]*class="leaf-selected"[^>]*\/>/);
  assert.ok(slidingSel, 'должна подсвечиваться раздвижная створка');
  const sr = parseRectAttrs(slidingSel[0]);
  const fx = slidingOut.frameT, fy = slidingOut.frameT;
  const expected: Rect = {
    x: Math.max(mov.rect.x, fx),
    y: Math.max(mov.rect.y, fy),
    w: Math.min(mov.rect.x + mov.rect.w, slidingOut.W - fx) - Math.max(mov.rect.x, fx),
    h: Math.min(mov.rect.y + mov.rect.h, slidingOut.H - fy) - Math.max(mov.rect.y, fy)
  };
  assert.deepEqual(sr, expected);
});

test('overlaySvg: содержит data-nid и не содержит onclick', () => {
  const out = layoutForDrawing(makeWindow({ type: 'Turn', hinge: 'left' }), null);
  const svg = buildSvg(out.W, out.H, out);
  assert.ok(svg.includes('data-nid="1"'));
  assert.ok(!svg.includes('onclick='));

  const slidingOut = layoutForDrawing(makeSlidingWindow(), null);
  const slidingSvg = buildSvg(slidingOut.W, slidingOut.H, slidingOut);
  assert.ok(slidingSvg.includes('data-nid="2"'));
  assert.ok(!slidingSvg.includes('onclick='));
});
