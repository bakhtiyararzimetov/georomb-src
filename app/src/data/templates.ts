// Готовые схемы окон и дверей: популярные, все сетки (без створок) и раздвижные.
import { S } from '../state.ts';
import type { Opening, WinElement } from '../types.ts';
import { OPENINGS, SLIDING_TEMPLATES } from './profiles.ts';
import { applySlidingTemplate, ensureRoot, newLeaf, splitNode } from '../model/tree.ts';

export type TemplateTab = 'popular' | 'all' | 'sliding';

export interface WindowTemplate {
  id: string;
  tab: TemplateTab;
  name: string;
  w: number;
  h: number;
  panes: number;
  isDoor?: boolean;
  build: (e: WinElement) => void;
}

const openingOf = (tag: string): Opening => Object.assign({}, OPENINGS[tag]);
const kids = (e: WinElement) => e.root!.children!;
const allWidth = (maxCols: number): number => Math.min(4200, Math.max(900, maxCols * 650));

// ── Популярные (12): со створками и типовыми габаритами ──
export const POPULAR_TEMPLATES: WindowTemplate[] = [
  { id: 'pop_po', tab: 'popular', name: 'Одна створка', w: 700, h: 1400, panes: 1, build: e => {
    e.root!.opening = openingOf('tiltTurnRight');
  }},
  { id: 'pop_f_po', tab: 'popular', name: 'Глухая + створка', w: 1300, h: 1400, panes: 2, build: e => {
    splitNode(e.root!, 'v', 2);
    kids(e)[1].opening = openingOf('tiltTurnRight');
  }},
  { id: 'pop_po_f', tab: 'popular', name: 'Створка + глухая', w: 1300, h: 1400, panes: 2, build: e => {
    splitNode(e.root!, 'v', 2);
    kids(e)[0].opening = openingOf('tiltTurnLeft');
  }},
  { id: 'pop_po_p', tab: 'popular', name: 'Две створки', w: 1400, h: 1400, panes: 2, build: e => {
    splitNode(e.root!, 'v', 2);
    kids(e)[0].opening = openingOf('tiltTurnLeft');
    kids(e)[1].opening = openingOf('turnRight');
  }},
  { id: 'pop_f_po_f', tab: 'popular', name: 'Створка в центре', w: 2000, h: 1400, panes: 3, build: e => {
    splitNode(e.root!, 'v', 3);
    kids(e)[1].opening = openingOf('tiltTurnRight');
  }},
  { id: 'pop_po_f_po', tab: 'popular', name: 'Створки по краям', w: 2100, h: 1400, panes: 3, build: e => {
    splitNode(e.root!, 'v', 3);
    kids(e)[0].opening = openingOf('tiltTurnLeft');
    kids(e)[2].opening = openingOf('tiltTurnRight');
  }},
  { id: 'pop_fr_f_po', tab: 'popular', name: 'С фрамугой', w: 1400, h: 1700, panes: 3, build: e => {
    splitNode(e.root!, 'h', 2);
    e.root!.sizes = [0.25, 0.75];
    splitNode(kids(e)[1], 'v', 2);
    kids(e)[1].children![1].opening = openingOf('tiltTurnRight');
  }},
  { id: 'pop_fr_f_po_f', tab: 'popular', name: 'С фрамугой, 3 части', w: 2000, h: 1700, panes: 4, build: e => {
    splitNode(e.root!, 'h', 2);
    e.root!.sizes = [0.25, 0.75];
    splitNode(kids(e)[1], 'v', 3);
    kids(e)[1].children![1].opening = openingOf('tiltTurnRight');
  }},
  { id: 'pop_door', tab: 'popular', name: 'Дверь', w: 900, h: 2100, panes: 2, isDoor: true, build: e => {
    const sash = e.root!;
    sash.opening = openingOf('doorRight');
    const inner = newLeaf();
    splitNode(inner, 'h', 2);
    inner.sizes = [1200, 656];
    inner.children![1].fill = 'panelH';
    sash.inner = inner;
  }},
  { id: 'pop_door_panel', tab: 'popular', name: 'Дверь глухая', w: 900, h: 2100, panes: 1, isDoor: true, build: e => {
    e.root!.opening = openingOf('doorRight');
    e.root!.fill = 'panelH';
  }},
  { id: 'pop_f_door', tab: 'popular', name: 'Окно + дверь', w: 1500, h: 2100, panes: 2, isDoor: true, build: e => {
    splitNode(e.root!, 'v', 2);
    e.root!.sizes = [600, 900];
    kids(e)[1].opening = openingOf('doorRight');
  }},
  { id: 'pop_fixed', tab: 'popular', name: 'Глухое', w: 900, h: 1200, panes: 1, build: () => {} }
];

// ── Все схемы (51): глухие сетки без створок ──
const cols = (n: number): WindowTemplate => ({
  id: 'all_c' + n,
  tab: 'all',
  name: 'C' + n,
  w: allWidth(n),
  h: 1400,
  panes: n,
  build: e => { if(n > 1) splitNode(e.root!, 'v', n); }
});

const stack = (n: number): WindowTemplate => ({
  id: 'all_r' + n,
  tab: 'all',
  name: 'R' + n,
  w: 900,
  h: 1400,
  panes: n,
  build: e => { if(n > 1) splitNode(e.root!, 'h', n); }
});

const rows = (counts: number[]): WindowTemplate => {
  const maxCols = Math.max(...counts);
  const sizes = counts.length === 3 ? [0.22, 0.56, 0.22] : (counts[0] > counts[1] ? [0.75, 0.25] : [0.25, 0.75]);
  return {
    id: 'all_' + counts.join('_'),
    tab: 'all',
    name: counts.join('/'),
    w: allWidth(maxCols),
    h: counts.length === 3 ? 2000 : 1700,
    panes: counts.reduce((sum, c) => sum + c, 0),
    build: e => {
      splitNode(e.root!, 'h', counts.length);
      e.root!.sizes = sizes.slice();
      counts.forEach((c, i) => { if(c > 1) splitNode(kids(e)[i], 'v', c); });
    }
  };
};

const colStack = (spec: number[]): WindowTemplate => {
  const tags = spec.map(r => (r > 1 ? 'R' + r : '1'));
  return {
    id: 'all_c_' + tags.map(t => t.toLowerCase()).join('_'),
    tab: 'all',
    name: 'C(' + tags.join(',') + ')',
    w: allWidth(spec.length),
    h: 1400,
    panes: spec.reduce((sum, r) => sum + r, 0),
    build: e => {
      splitNode(e.root!, 'v', spec.length);
      spec.forEach((r, i) => { if(r > 1) splitNode(kids(e)[i], 'h', r); });
    }
  };
};

export const ALL_TEMPLATES: WindowTemplate[] = [
  cols(1), cols(2), cols(3), stack(2), stack(3), cols(4),
  rows([1, 2]), rows([2, 2]), rows([1, 3]), rows([3, 3]), rows([2, 3]),
  colStack([2, 1]), colStack([1, 2]), colStack([1, 2, 1]), colStack([2, 1, 1]),
  colStack([1, 1, 2]), colStack([2, 1, 2]), colStack([3, 1]), colStack([1, 3]), colStack([3, 1, 3]),
  rows([2, 1]), rows([3, 1]), rows([4, 1]),
  stack(4),
  rows([1, 2, 1]), rows([2, 2, 2]), rows([1, 3, 1]), rows([3, 3, 3]),
  rows([1, 4]), rows([2, 4]), rows([3, 4]), rows([4, 4]), rows([4, 4, 4]), rows([1, 4, 1]),
  cols(5), cols(6), cols(7),
  rows([5, 1]), rows([5, 2]), rows([5, 3]),
  rows([1, 5]), rows([3, 5]), rows([5, 5]), rows([5, 5, 5]), rows([1, 5, 1]),
  rows([1, 6]), rows([6, 6]), rows([6, 6, 6]), rows([1, 6, 1]),
  rows([1, 7]), rows([1, 7, 1])
];

// ── Раздвижные (10): все шаблоны SLIDING_TEMPLATES ──
const SLIDING_SIZES: Record<number, [number, number]> = {
  2: [1600, 1400],
  3: [2100, 1400],
  4: [2800, 1500]
};
const SLIDING_NAMES: Record<string, string> = {
  sliding_2_a: '2 ч. (Л / Г)',
  sliding_2_b: '2 ч. (Г / П)',
  sliding_2_c: '2 ч. (Л / П)',
  sliding_3_a: '3 ч. (Л / Г / П)',
  sliding_3_f: '3 ч. (Л / Г / Г)',
  sliding_3_g: '3 ч. (Г / Г / П)',
  sliding_3_h: '3 ч. (Г / Л / Г)',
  sliding_3_i: '3 ч. (Г / П / Г)',
  sliding_4_a: '4 ч. (Г / П / Л / Г)',
  sliding_4_b: '4 ч. (Л / П / Л / П)'
};

export const SLIDING_TEMPLATE_ITEMS: WindowTemplate[] = Object.entries(SLIDING_TEMPLATES).map(([key, def]) => {
  const panes = def.cells.length;
  const [w, h] = SLIDING_SIZES[panes] || [2100, 1400];
  return {
    id: key,
    tab: 'sliding' as const,
    name: SLIDING_NAMES[key] || `Раздвижная (${panes})`,
    w,
    h,
    panes,
    build: e => applySlidingTemplate(e, key)
  };
});

export const ALL_PRESET_TEMPLATES: WindowTemplate[] = [
  ...POPULAR_TEMPLATES,
  ...ALL_TEMPLATES,
  ...SLIDING_TEMPLATE_ITEMS
];

const PRESET_BY_ID = new Map<string, WindowTemplate>(ALL_PRESET_TEMPLATES.map(t => [t.id, t]));

export function findPresetTemplate(id: string): WindowTemplate | undefined {
  return PRESET_BY_ID.get(id);
}

export function templatesForTab(tab: TemplateTab): WindowTemplate[] {
  if(tab === 'popular') return POPULAR_TEMPLATES;
  if(tab === 'all') return ALL_TEMPLATES;
  return SLIDING_TEMPLATE_ITEMS;
}

/** Создаёт новый WinElement по готовому шаблону с независимым деревом делений. */
export function buildTemplateElement(
  tpl: WindowTemplate,
  w: number,
  h: number,
  opts?: { color?: string | null; glass?: string; glassUnit?: string }
): WinElement {
  const e: WinElement = {
    id: S.nextElemId++,
    type: tpl.tab === 'sliding' ? 'sliding' : 'casement',
    width: w,
    height: h,
    qty: 1,
    color: opts && opts.color !== undefined ? opts.color : null,
    history: [],
    redo: []
  };
  if(opts?.glass) e.glass = opts.glass;
  if(opts?.glassUnit) e.glassUnit = opts.glassUnit;
  ensureRoot(e);
  tpl.build(e);
  return e;
}

/** Типовые размеры для полоски быстрого выбора (включая исходный, без повторов). */
export function typicalSizesForTemplate(
  tpl: { tab: 'popular' | 'all' | 'sliding' | 'mine'; w: number; h: number; isDoor?: boolean }
): [number, number][] {
  const raw: [number, number][] = tpl.isDoor
    ? [[tpl.w, tpl.h], [800, 2000], [900, 2100], [1000, 2100], [1500, 2100], [1600, 2100]]
    : tpl.tab === 'sliding'
      ? [[tpl.w, tpl.h], [1600, 1400], [2000, 1400], [2100, 1400], [2400, 1500], [2800, 1500]]
      : [
          [tpl.w, tpl.h],
          [Math.max(500, tpl.w - 200), tpl.h],
          [tpl.w + 200, tpl.h],
          [tpl.w, Math.max(500, tpl.h - 200)],
          [tpl.w, tpl.h + 200],
          [1200, 1400],
          [1400, 1400]
        ];
  const seen = new Set<string>();
  const out: [number, number][] = [];
  for(const [w, h] of raw){
    if(!(Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0)) continue;
    const key = `${w}x${h}`;
    if(seen.has(key)) continue;
    seen.add(key);
    out.push([w, h]);
  }
  return out;
}
