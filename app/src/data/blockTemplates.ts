// Готовые схемы балконных и угловых блоков (вкладка «Блоки»).
import { S } from '../state.ts';
import type { BlockJoint, BlockPart, JointType, Opening, TreeNode, WinElement } from '../types.ts';
import { OPENINGS } from './profiles.ts';
import { newLeaf, renumberElement, splitNode } from '../model/tree.ts';
import { syncBlockBounds } from '../model/block.ts';

export interface BlockTemplate {
  id: string;
  name: string;
  subtitle: string;
  build: () => { parts: BlockPart[]; joints: BlockJoint[] };
}

const op = (tag: string): Opening => Object.assign({}, OPENINGS[tag]);

function fixedWindow(id: string, label: string, width: number, height: number): BlockPart {
  return { id, label, role: 'window', type: 'casement', width, height, align: 'top', root: newLeaf() };
}

function openWindow(id: string, label: string, width: number, height: number, openingTag: string): BlockPart {
  const root = newLeaf();
  root.opening = op(openingTag);
  return { id, label, role: 'window', type: 'casement', width, height, align: 'top', root };
}

function split2Window(
  id: string,
  label: string,
  width: number,
  height: number,
  leftOpening: string | null,
  rightOpening: string | null
): BlockPart {
  const root = newLeaf();
  splitNode(root, 'v', 2);
  if(leftOpening) root.children![0].opening = op(leftOpening);
  if(rightOpening) root.children![1].opening = op(rightOpening);
  return { id, label, role: 'window', type: 'casement', width, height, align: 'top', root };
}

function balconyDoor(id: string, label: string, width: number, height: number, hinge: 'left' | 'right' = 'left'): BlockPart {
  const root = newLeaf();
  root.opening = op(hinge === 'left' ? 'doorLeft' : 'doorRight');
  const inner = newLeaf();
  splitNode(inner, 'h', 2);
  inner.sizes = [Math.round(height * 0.62), Math.round(height * 0.38)];
  inner.children![1].fill = 'panelH';
  root.inner = inner;
  return { id, label, role: 'door', type: 'casement', width, height, align: 'top', root };
}

function withTransom(base: BlockPart, transomMm = 480): BlockPart {
  const outer = newLeaf();
  splitNode(outer, 'h', 2);
  // точные размеры в мм — горизонтальный импост фрамуги совпадает до миллиметра у двери и окна
  const topH = Math.max(250, Math.min(Math.round(base.height * 0.4), Math.round(transomMm)));
  outer.sizes = [topH, Math.max(300, base.height - topH)];
  const lower: TreeNode = base.root;
  outer.children![1] = lower;
  return { ...base, root: outer };
}

const jointsOf = (...types: JointType[]): BlockJoint[] => types.map(type => ({ type }));

export const BLOCK_TEMPLATES: BlockTemplate[] = [
  {
    id: 'blk_door_left',
    name: 'Дверь слева',
    subtitle: 'Дверь + окно',
    build: () => ({
      parts: [
        balconyDoor('door', 'Дверь', 800, 2200, 'right'),
        openWindow('right', 'Окно', 1200, 1400, 'tiltTurnRight')
      ],
      joints: jointsOf('straight')
    })
  },
  {
    id: 'blk_door_right',
    name: 'Дверь справа',
    subtitle: 'Окно + дверь',
    build: () => ({
      parts: [
        openWindow('left', 'Окно', 1200, 1400, 'tiltTurnLeft'),
        balconyDoor('door', 'Дверь', 800, 2200, 'left')
      ],
      joints: jointsOf('straight')
    })
  },
  {
    id: 'blk_door_center',
    name: 'Дверь в середине',
    subtitle: 'Окно + дверь + окно',
    build: () => ({
      parts: [
        fixedWindow('left', 'Левое окно', 600, 1400),
        balconyDoor('door', 'Дверь', 800, 2200, 'right'),
        openWindow('right', 'Правое окно', 1200, 1400, 'tiltTurnRight')
      ],
      joints: jointsOf('straight', 'straight')
    })
  },
  {
    id: 'blk_door_left_2',
    name: 'Дверь слева, окно из 2',
    subtitle: 'Дверь + 2-створчатое',
    build: () => ({
      parts: [
        balconyDoor('door', 'Дверь', 800, 2200, 'right'),
        split2Window('right', 'Окно', 1400, 1400, null, 'tiltTurnRight')
      ],
      joints: jointsOf('straight')
    })
  },
  {
    id: 'blk_door_right_2',
    name: 'Дверь справа, окно из 2',
    subtitle: '2-створчатое + дверь',
    build: () => ({
      parts: [
        split2Window('left', 'Окно', 1400, 1400, 'tiltTurnLeft', null),
        balconyDoor('door', 'Дверь', 800, 2200, 'left')
      ],
      joints: jointsOf('straight')
    })
  },
  {
    id: 'blk_center_both_open',
    name: 'Середина, оба открываются',
    subtitle: 'Два п/о окна + дверь',
    build: () => ({
      parts: [
        openWindow('left', 'Левое окно', 700, 1400, 'tiltTurnLeft'),
        balconyDoor('door', 'Дверь', 800, 2200, 'right'),
        openWindow('right', 'Правое окно', 700, 1400, 'tiltTurnRight')
      ],
      joints: jointsOf('straight', 'straight')
    })
  },
  {
    id: 'blk_center_wide_2',
    name: 'Центр, два широких окна',
    subtitle: '2 ч. + дверь + 2 ч.',
    build: () => ({
      parts: [
        split2Window('left', 'Левое окно', 1200, 1400, 'tiltTurnLeft', null),
        balconyDoor('door', 'Дверь', 800, 2200, 'right'),
        split2Window('right', 'Правое окно', 1200, 1400, null, 'tiltTurnRight')
      ],
      joints: jointsOf('straight', 'straight')
    })
  },
  {
    id: 'blk_door_transom',
    name: 'Блок с фрамугой',
    subtitle: 'Дверь + окно с фрамугой',
    build: () => ({
      parts: [
        withTransom(balconyDoor('door', 'Дверь', 800, 2400, 'right'), 480),
        withTransom(split2Window('right', 'Окно', 1300, 1600, null, 'tiltTurnRight'), 480)
      ],
      joints: jointsOf('straight')
    })
  },
  {
    id: 'blk_corner_90',
    name: 'Угловой блок 90°',
    subtitle: 'Два окна через угол 90°',
    build: () => ({
      parts: [
        split2Window('left', 'Левое окно', 1300, 1400, 'tiltTurnLeft', null),
        split2Window('right', 'Правое окно', 1300, 1400, null, 'tiltTurnRight')
      ],
      joints: jointsOf('corner90')
    })
  }
];

const BLOCK_BY_ID = new Map<string, BlockTemplate>(BLOCK_TEMPLATES.map(t => [t.id, t]));

export function findBlockTemplate(id: string | null | undefined): BlockTemplate | undefined {
  return id ? BLOCK_BY_ID.get(id) : undefined;
}

export function blockTemplateTitle(e: WinElement): string {
  const tpl = findBlockTemplate(e.blockTemplate);
  if(tpl) return tpl.name;
  const n = e.parts?.length || 0;
  return n ? `Блок (${n} ч.)` : 'Блок';
}

export function buildBlockElement(
  tpl: BlockTemplate,
  opts?: { color?: string | null; glass?: string; glassUnit?: string }
): WinElement {
  const { parts, joints } = tpl.build();
  const el: WinElement = {
    id: S.nextElemId++,
    type: 'block',
    width: 0,
    height: 0,
    qty: 1,
    color: opts && opts.color !== undefined ? opts.color : null,
    parts,
    joints,
    blockTemplate: tpl.id,
    history: [],
    redo: []
  };
  if(opts?.glass) el.glass = opts.glass;
  if(opts?.glassUnit) el.glassUnit = opts.glassUnit;
  syncBlockBounds(el);
  renumberElement(el);
  return el;
}
