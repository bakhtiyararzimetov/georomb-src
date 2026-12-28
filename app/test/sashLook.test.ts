// Вид створок на чертеже: дверь и окно одной толщины; смета — по настоящему профилю.
import test from 'node:test';
import assert from 'node:assert/strict';
import { OPENINGS, PROFILE_SYSTEMS, profileFor, sashBand, visualProfile } from '../src/data/profiles.ts';
import { elementGeometry } from '../src/model/pricing.ts';
import { layoutForDrawing } from '../src/model/layout.ts';
import { buildSvg } from '../src/render/svg.ts';
import { blockLayoutForDrawing, createBlockPart } from '../src/model/block.ts';
import { buildBlockSvg } from '../src/render/blockSvg.ts';
import type { WinElement } from '../src/types.ts';

const el = (tag: string, w: number, h: number): WinElement => ({
  id: 1, type: 'casement', width: w, height: h, qty: 1, color: null, glass: null, sill: false, net: false,
  root: { nid: 1, kind: 'leaf', fill: 'glass', opening: { ...OPENINGS[tag] } }, history: [], redo: []
} as unknown as WinElement);

test('чертёж: створка двери той же толщины, что у окна — в маленьком и большом элементе', () => {
  for(const mat of ['pvc', 'alu'] as const) for(const [w, h] of [[900, 2100], [2600, 2200], [6000, 3000], [0, 0]]){
    const v = visualProfile(profileFor({ type: mat }), w, h);
    assert.equal(sashBand(v, OPENINGS.doorLeft), sashBand(v, OPENINGS.TurnLeft));
  }
});

test('расчёт не меняется: настоящий профиль двери 65 / 59 мм, стекло двери меньше, чем у окна', () => {
  assert.equal(PROFILE_SYSTEMS.pvc.dSash, 65);
  assert.equal(PROFILE_SYSTEMS.alu.dSash, 59);
  assert.equal(profileFor(null).dSash, 65);
  const door = elementGeometry(el('doorLeft', 900, 2100), 'pvc'), win = elementGeometry(el('TurnLeft', 900, 2100), 'pvc');
  assert.equal(win.glasses[0].w - door.glasses[0].w, 60);
});

test('выбранная створка: синяя заливка и тонкая рамка', () => {
  const e = el('doorLeft', 900, 2100);
  const svg = buildSvg(900, 2100, layoutForDrawing(e, null), 1);
  assert.match(svg, /class="leaf-selected" fill="rgba\(26,86,219,0\.26\)" stroke="#1a56db" stroke-width="1"/);
  assert.doesNotMatch(buildSvg(900, 2100, layoutForDrawing(e, null), null), /leaf-selected/);
});

test('рисование не меняет сохранённые размеры; цифры блока — по настоящему профилю', () => {
  const door = createBlockPart('door', 800, 2200);
  const e = { id: 1, type: 'block', width: 2000, height: 2200, qty: 1, color: null, glass: null,
    parts: [door, createBlockPart('window', 1200, 1400)], joints: [{ type: 'straight' }], history: [], redo: [] } as unknown as WinElement;
  elementGeometry(e, 'pvc');
  const before = door.root.inner!.sizes!.slice();
  const { svg } = buildBlockSvg(blockLayoutForDrawing(e, null), { mode: 'editor' });
  door.root.inner!.sizes!.forEach((v, i) => assert.ok(Math.abs(v - before[i]) < 1e-6));
  // рама 45 − нахлёст 8 + полоса створки 85 = 122 мм сверху до переплёта
  assert.ok(svg.includes('>' + Math.round(122 + before[0]) + '<'), 'ось переплёта от верха рамы');
});
