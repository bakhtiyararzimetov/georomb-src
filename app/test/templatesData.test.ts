// Готовые схемы окон (данные): состав наборов, уникальность id, размеры, пропорции, допустимость и расчёт для ПВХ и алюминия.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, installStorage } from './helpers.ts';

installStorage();
installDom();

const { S } = await import('../src/state.ts');
const { clonePriceDefaults, calcElement } = await import('../src/model/pricing.ts');
const { loadCuttingSettings } = await import('../src/features/cutting.ts');
const { computeLayout } = await import('../src/model/layout.ts');
const { isElementValid } = await import('../src/model/history.ts');
const { profileFor, SLIDING_TEMPLATES } = await import('../src/data/profiles.ts');
const {
  ALL_TEMPLATES,
  POPULAR_TEMPLATES,
  SLIDING_TEMPLATE_ITEMS,
  ALL_PRESET_TEMPLATES,
  findPresetTemplate,
  templatesForTab,
  buildTemplateElement,
  typicalSizesForTemplate
} = await import('../src/data/templates.ts');
import type { Layout, OpeningType, Project } from '../src/types.ts';

const proj = (type: 'pvc' | 'alu'): Project => ({ id: 1, number: 1, name: 'Тест', date: '1 мая', type, elements: [] });

/** Число частей в раскладке; для двери с переплётом считаем внутренние ячейки. */
const countPanes = (out: Layout): number =>
  out.leaves.reduce((sum, l) => sum + (l.inner ? l.inner.leaves.length : 1), 0);

/** Доли высот рядов корневой горизонтальной ветки после раскладки. */
function rowRatios(out: Layout, rootSizes: number[] | null | undefined): number[] {
  assert.ok(rootSizes && rootSizes.length >= 2, 'ожидается вертикальное деление на ряды');
  const total = rootSizes.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(total - out.H) < 1e-3, `сумма квот ${total} должна совпадать с высотой ${out.H}`);
  return rootSizes.map(s => s / total);
}

const calcAllWidth = (maxCols: number): number => Math.min(4200, Math.max(900, maxCols * 650));

// Все 51 схема вкладки «Все схемы»: [id, число стёкол, maxCols, высота].
const EXPECTED_ALL: ReadonlyArray<readonly [string, number, number, number]> = [
  ['all_c1', 1, 1, 1400],
  ['all_c2', 2, 2, 1400],
  ['all_c3', 3, 3, 1400],
  ['all_r2', 2, 1, 1400],
  ['all_r3', 3, 1, 1400],
  ['all_c4', 4, 4, 1400],
  ['all_1_2', 3, 2, 1700],
  ['all_2_2', 4, 2, 1700],
  ['all_1_3', 4, 3, 1700],
  ['all_3_3', 6, 3, 1700],
  ['all_2_3', 5, 3, 1700],
  ['all_c_r2_1', 3, 2, 1400],
  ['all_c_1_r2', 3, 2, 1400],
  ['all_c_1_r2_1', 4, 3, 1400],
  ['all_c_r2_1_1', 4, 3, 1400],
  ['all_c_1_1_r2', 4, 3, 1400],
  ['all_c_r2_1_r2', 5, 3, 1400],
  ['all_c_r3_1', 4, 2, 1400],
  ['all_c_1_r3', 4, 2, 1400],
  ['all_c_r3_1_r3', 7, 3, 1400],
  ['all_2_1', 3, 2, 1700],
  ['all_3_1', 4, 3, 1700],
  ['all_4_1', 5, 4, 1700],
  ['all_r4', 4, 1, 1400],
  ['all_1_2_1', 4, 2, 2000],
  ['all_2_2_2', 6, 2, 2000],
  ['all_1_3_1', 5, 3, 2000],
  ['all_3_3_3', 9, 3, 2000],
  ['all_1_4', 5, 4, 1700],
  ['all_2_4', 6, 4, 1700],
  ['all_3_4', 7, 4, 1700],
  ['all_4_4', 8, 4, 1700],
  ['all_4_4_4', 12, 4, 2000],
  ['all_1_4_1', 6, 4, 2000],
  ['all_c5', 5, 5, 1400],
  ['all_c6', 6, 6, 1400],
  ['all_c7', 7, 7, 1400],
  ['all_5_1', 6, 5, 1700],
  ['all_5_2', 7, 5, 1700],
  ['all_5_3', 8, 5, 1700],
  ['all_1_5', 6, 5, 1700],
  ['all_3_5', 8, 5, 1700],
  ['all_5_5', 10, 5, 1700],
  ['all_5_5_5', 15, 5, 2000],
  ['all_1_5_1', 7, 5, 2000],
  ['all_1_6', 7, 6, 1700],
  ['all_6_6', 12, 6, 1700],
  ['all_6_6_6', 18, 6, 2000],
  ['all_1_6_1', 8, 6, 2000],
  ['all_1_7', 8, 7, 1700],
  ['all_1_7_1', 9, 7, 2000]
];

function installNonZeroPrices(): void {
  const ps = clonePriceDefaults();
  ps.profile.pvc = { frame: 1000, mullion: 800, wSash: 1100, dSash: 1600, slidFrame: 1200, slidSash: 1150 };
  ps.profile.alu = { frame: 1800, mullion: 1400, wSash: 1900, dSash: 2600, slidFrame: 2100, slidSash: 2000 };
  ps.accessory = { Turn: 5000, TiltTurn: 8000, Tilt: 4500, Door: 15000, Sliding: 6000 };
  ps.glass = 4500;
  ps.panel = { pvc: 3500, alu: 5500 };
  ps.reinf = 400;
  ps.bead = 150;
  ps.seal = 80;
  S.prices = ps;
}

beforeEach(() => {
  installStorage();
  S.projects = []; S.nextId = 1; S.nextElemId = 1; S.nextNodeId = 1;
  S.prices = clonePriceDefaults();
  S.cutting = loadCuttingSettings();
});

test('размеры наборов шаблонов: 12 популярных, 51 все схемы, 10 раздвижных, всего 73', () => {
  assert.equal(POPULAR_TEMPLATES.length, 12);
  assert.equal(ALL_TEMPLATES.length, 51);
  assert.equal(SLIDING_TEMPLATE_ITEMS.length, 10);
  assert.equal(ALL_PRESET_TEMPLATES.length, 73);
  assert.ok(POPULAR_TEMPLATES.every(t => t.tab === 'popular'));
  assert.ok(ALL_TEMPLATES.every(t => t.tab === 'all'));
  assert.ok(SLIDING_TEMPLATE_ITEMS.every(t => t.tab === 'sliding'));
  const combinedIds = [...POPULAR_TEMPLATES, ...ALL_TEMPLATES, ...SLIDING_TEMPLATE_ITEMS].map(t => t.id);
  assert.deepEqual(ALL_PRESET_TEMPLATES.map(t => t.id), combinedIds);
});

test('все id пресетов уникальны и безопасны для HTML-атрибутов и градиентов', () => {
  const seen = new Set<string>();
  for(const tpl of ALL_PRESET_TEMPLATES){
    assert.match(tpl.id, /^[a-z0-9_]+$/, `недопустимый id: ${tpl.id}`);
    assert.ok(!seen.has(tpl.id), `повтор id: ${tpl.id}`);
    seen.add(tpl.id);
    assert.ok(typeof tpl.name === 'string' && tpl.name.trim().length > 0, `пустое имя: ${tpl.id}`);
  }
  assert.equal(seen.size, 73);
});

test('все 51 схема «Все схемы»: точные id, число стёкол, размеры по формуле и ноль открываний', () => {
  assert.equal(EXPECTED_ALL.length, 51);
  assert.deepEqual(ALL_TEMPLATES.map(t => t.id).sort(), EXPECTED_ALL.map(([id]) => id).sort());
  const prof = profileFor(proj('pvc'));

  for(const [id, panes, maxCols, h] of EXPECTED_ALL){
    const tpl = findPresetTemplate(id);
    assert.ok(tpl, `не найден шаблон ${id}`);
    assert.equal(tpl.w, calcAllWidth(maxCols), `ширина ${id}`);
    assert.equal(tpl.h, h, `высота ${id}`);
    assert.equal(tpl.panes, panes, `panes ${id}`);

    const el = buildTemplateElement(tpl, tpl.w, tpl.h);
    assert.equal(el.type, 'casement', id);
    const out = computeLayout(el, prof);
    assert.equal(out.leaves.length, panes, `число ячеек в раскладке ${id}`);
    assert.equal(countPanes(out), panes, `число частей ${id}`);
    for(const l of out.leaves){
      assert.ok(!l.node.opening, `у ${id} не должно быть открываний`);
      assert.ok(!l.node.inner, `у ${id} не должно быть переплёта в створке`);
      assert.equal(l.node.fill, 'glass', `заполнение ${id}`);
    }
  }
});

test('контрольные размеры и число ячеек крупных и граничных «Всех схем»', () => {
  const prof = profileFor(proj('pvc'));
  const checks: ReadonlyArray<readonly [string, number, number, number]> = [
    ['all_c1', 900, 1400, 1],
    ['all_c7', 4200, 1400, 7],
    ['all_1_2', 1300, 1700, 3],
    ['all_2_1', 1300, 1700, 3],
    ['all_r4', 900, 1400, 4],
    ['all_1_7', 4200, 1700, 8],
    ['all_1_7_1', 4200, 2000, 9],
    ['all_6_6_6', 3900, 2000, 18],
    ['all_5_5_5', 3250, 2000, 15],
    ['all_4_4_4', 2600, 2000, 12],
    ['all_3_3_3', 1950, 2000, 9],
    ['all_c_r3_1_r3', 1950, 1400, 7]
  ];
  for(const [id, w, h, leaves] of checks){
    const tpl = findPresetTemplate(id);
    assert.ok(tpl, id);
    assert.deepEqual([tpl.w, tpl.h], [w, h], `габариты ${id}`);
    const out = computeLayout(buildTemplateElement(tpl, tpl.w, tpl.h), prof);
    assert.equal(out.leaves.length, leaves, `ячейки ${id}`);
  }
});

test('пропорции рядов «Всех схем»: верхняя фрамуга 25%, нижний ряд 25%, три ряда 22/56/22%, R2–R4 равные', () => {
  const prof = profileFor(proj('pvc'));
  const expected: ReadonlyArray<readonly [string, number[]]> = [
    ['all_1_2', [0.25, 0.75]],
    ['all_2_1', [0.75, 0.25]],
    ['all_5_2', [0.75, 0.25]],
    ['all_1_2_1', [0.22, 0.56, 0.22]],
    ['all_r2', [0.5, 0.5]],
    ['all_r3', [1 / 3, 1 / 3, 1 / 3]],
    ['all_r4', [0.25, 0.25, 0.25, 0.25]]
  ];
  for(const [id, want] of expected){
    const tpl = findPresetTemplate(id);
    assert.ok(tpl, id);
    const el = buildTemplateElement(tpl, tpl.w, tpl.h);
    const out = computeLayout(el, prof);
    assert.equal(el.root?.dir, 'h', `корневое направление ${id}`);
    const got = rowRatios(out, el.root?.sizes);
    assert.equal(got.length, want.length, `число рядов ${id}`);
    for(let i = 0; i < want.length; i++){
      assert.ok(Math.abs(got[i] - want[i]) < 0.015, `${id} ряд ${i}: получили ${got[i].toFixed(3)}, ожидали ${want[i].toFixed(3)}`);
    }
  }
});

test('все 12 «Популярных» схем: размеры, створки, двери и число частей', () => {
  const prof = profileFor(proj('pvc'));
  const spec: ReadonlyArray<{ w: number; h: number; openings: (OpeningType | null)[]; isDoor?: boolean; panes?: number }> = [
    { w: 700, h: 1400, openings: ['TiltTurn'], panes: 1 },
    { w: 1300, h: 1400, openings: [null, 'TiltTurn'], panes: 2 },
    { w: 1300, h: 1400, openings: ['TiltTurn', null], panes: 2 },
    { w: 1400, h: 1400, openings: ['TiltTurn', 'Turn'], panes: 2 },
    { w: 2000, h: 1400, openings: [null, 'TiltTurn', null], panes: 3 },
    { w: 2100, h: 1400, openings: ['TiltTurn', null, 'TiltTurn'], panes: 3 },
    { w: 1400, h: 1700, openings: [null, null, 'TiltTurn'], panes: 3 },
    { w: 2000, h: 1700, openings: [null, null, 'TiltTurn', null], panes: 4 },
    { w: 900, h: 2100, openings: ['Door'], isDoor: true, panes: 2 },
    { w: 900, h: 2100, openings: ['Door'], isDoor: true, panes: 1 },
    { w: 1500, h: 2100, openings: [null, 'Door'], isDoor: true },
    { w: 900, h: 1200, openings: [null], panes: 1 }
  ];
  assert.equal(POPULAR_TEMPLATES.length, spec.length);
  spec.forEach((s, idx) => {
    const tpl = POPULAR_TEMPLATES[idx];
    assert.deepEqual([tpl.w, tpl.h], [s.w, s.h], `габариты популярной #${idx} (${tpl.id})`);
    const out = computeLayout(buildTemplateElement(tpl, tpl.w, tpl.h), prof);
    assert.deepEqual(out.leaves.map(l => l.node.opening?.type ?? null), s.openings, `открывания ${tpl.id}`);
    const panes = countPanes(out);
    assert.equal(tpl.panes, panes, `panes ${tpl.id}`);
    if(s.panes !== undefined) assert.equal(panes, s.panes, `число частей ${tpl.id}`);
    if(s.isDoor) assert.equal(tpl.isDoor, true, `isDoor ${tpl.id}`);
  });

  // Дверь со стеклом сверху и панелью снизу (№8) и глухая панельная дверь (№9)
  const glassDoor = computeLayout(buildTemplateElement(POPULAR_TEMPLATES[8], 900, 2100), prof);
  assert.ok(glassDoor.leaves[0].inner, 'у двери №8 должен быть внутренний переплёт');
  assert.equal(glassDoor.leaves[0].inner!.leaves.length, 2);
  assert.equal(glassDoor.leaves[0].inner!.leaves[0].node.fill, 'glass');
  assert.match(glassDoor.leaves[0].inner!.leaves[1].node.fill ?? '', /^panel[VH]$/);

  const solidDoor = computeLayout(buildTemplateElement(POPULAR_TEMPLATES[9], 900, 2100), prof);
  assert.ok(!solidDoor.leaves[0].inner, 'у глухой двери не должно быть внутреннего переплёта');
  assert.match(solidDoor.leaves[0].node.fill ?? '', /^panel[VH]$/);

  // Глухое окно (№11)
  const fixed = computeLayout(buildTemplateElement(POPULAR_TEMPLATES[11], 900, 1200), prof);
  assert.equal(fixed.leaves[0].node.fill, 'glass');
});

test('все 10 «Раздвижных» схем совпадают с ключами SLIDING_TEMPLATES и имеют правильные размеры', () => {
  const prof = profileFor(proj('pvc'));
  const expectedSizes: Record<number, [number, number]> = {
    2: [1600, 1400],
    3: [2100, 1400],
    4: [2800, 1500]
  };
  const usedKeys = new Set<string>();
  for(const tpl of SLIDING_TEMPLATE_ITEMS){
    const el = buildTemplateElement(tpl, tpl.w, tpl.h);
    assert.equal(el.type, 'sliding', tpl.id);
    const key = el.slidingTemplate;
    assert.ok(key && key in SLIDING_TEMPLATES, `неизвестный ключ ${key} для ${tpl.id}`);
    usedKeys.add(key);

    const def = SLIDING_TEMPLATES[key];
    assert.deepEqual([tpl.w, tpl.h], expectedSizes[def.cells.length], `габариты ${key}`);
    const out = computeLayout(el, prof);
    assert.equal(out.leaves.length, def.cells.length, `створки ${key}`);
    assert.equal(tpl.panes, def.cells.length, `panes ${key}`);
    assert.deepEqual(el.root?.dividers, def.dividers, `разделители ${key}`);
    assert.deepEqual(out.leaves.map(l => ({ type: l.node.opening?.type, hinge: l.node.opening?.hinge })),
      def.cells.map(c => ({ type: c.type, hinge: c.hinge })), `ячейки ${key}`);
  }
  assert.deepEqual([...usedKeys].sort(), Object.keys(SLIDING_TEMPLATES).sort());
});

test('все 73 шаблона допустимы и считаются для ПВХ и алюминия с ненулевыми ценами', () => {
  installNonZeroPrices();
  for(const mat of ['pvc', 'alu'] as const){
    const p = proj(mat);
    for(const tpl of ALL_PRESET_TEMPLATES){
      const el = buildTemplateElement(tpl, tpl.w, tpl.h);
      assert.equal(isElementValid(el, p), true, `недопустимый шаблон ${tpl.id} (${mat})`);
      const cost = calcElement(el, p);
      assert.ok(Number.isFinite(cost.g.area) && cost.g.area > 0, `площадь ${tpl.id} (${mat})`);
      assert.ok(Number.isFinite(cost.total) && cost.total > 0, `стоимость ${tpl.id} (${mat})`);
      assert.ok(cost.g.glassArea + cost.g.panelArea > 0, `заполнение ${tpl.id} (${mat})`);
    }
  }
});

test('buildTemplateElement применяет цвет, стекло и стеклопакет и создаёт независимые деревья', () => {
  const tpl = POPULAR_TEMPLATES[1];
  const a = buildTemplateElement(tpl, 1350, 1450, { color: 'ral7016', glass: 'bronze', glassUnit: '4-16-4' });
  assert.equal(a.width, 1350);
  assert.equal(a.height, 1450);
  assert.equal(a.qty, 1);
  assert.equal(a.color, 'ral7016');
  assert.equal(a.glass, 'bronze');
  assert.equal(a.glassUnit, '4-16-4');
  assert.ok(!a.sill && !a.net);
  assert.deepEqual([a.history, a.redo], [[], []]);

  const b = buildTemplateElement(tpl, tpl.w, tpl.h);
  assert.equal(b.color, null);
  assert.equal(b.glassUnit, undefined);
  assert.notEqual(a.root, b.root);
});

test('findPresetTemplate, templatesForTab и typicalSizesForTemplate работают корректно', () => {
  assert.deepEqual(templatesForTab('popular').map(t => t.id), POPULAR_TEMPLATES.map(t => t.id));
  assert.deepEqual(templatesForTab('all').map(t => t.id), ALL_TEMPLATES.map(t => t.id));
  assert.deepEqual(templatesForTab('sliding').map(t => t.id), SLIDING_TEMPLATE_ITEMS.map(t => t.id));

  for(const tpl of ALL_PRESET_TEMPLATES){
    assert.equal(findPresetTemplate(tpl.id), tpl);
    const sizes = typicalSizesForTemplate(tpl);
    assert.ok(sizes.length > 0, `пустые типовые размеры ${tpl.id}`);
    const keys = sizes.map(([w, h]) => `${w}x${h}`);
    assert.equal(new Set(keys).size, sizes.length, `дубли типовых размеров ${tpl.id}`);
    assert.ok(sizes.every(([w, h]) => Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0), tpl.id);
    assert.ok(keys.includes(`${tpl.w}x${tpl.h}`), `собственный размер отсутствует у ${tpl.id}`);
  }
  assert.equal(findPresetTemplate('nonexistent_template'), undefined);

  for(const mine of [
    { tab: 'mine' as const, w: 1250, h: 1450 },
    { tab: 'mine' as const, w: 900, h: 2100, isDoor: true }
  ]){
    const sizes = typicalSizesForTemplate(mine);
    const keys = sizes.map(([w, h]) => `${w}x${h}`);
    assert.equal(new Set(keys).size, sizes.length);
    assert.ok(sizes.every(([w, h]) => w > 0 && h > 0));
    assert.ok(keys.includes(`${mine.w}x${mine.h}`));
  }
});
