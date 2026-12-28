// Модель балконных и составных блоков: отдельные рамы + соединительные профили между ними.
import type {
  ActiveJointType, BlockAlign, BlockJoint, BlockJointLayout, BlockLayout, BlockPart, BlockPartLayout,
  BlockPartRole, JointType, Profile, Project, TreeNode, WinElement
} from '../types.ts';
import { OPENINGS, profileFor, visualProfile } from '../data/profiles.ts';
import { innerRectsOf, layoutVisual } from './layout.ts';
import { findNode, newLeaf, renumberTree, splitNode } from './tree.ts';
import { setElementSize } from './dims.ts';
import { DEFAULT_H, DEFAULT_W } from '../state.ts';
import { parseMm } from './layout.ts';

export const MIN_BLOCK_PARTS = 2;
export const MAX_BLOCK_PARTS = 5;

export const ACTIVE_JOINT_TYPES: readonly ActiveJointType[] = ['straight', 'corner90', 'bay135'];
export const JOINT_TYPES: readonly JointType[] = ['straight', 'corner90', 'bay135', 'none'];

export interface JointMeta {
  type: JointType;
  name: string;
  shortName: string;
  badge: string;
  desc: string;
  color: string;
  colorEnd: string;
  stroke: string;
  bgTint: string;
  cutRole?: 'jointStraight' | 'joint90' | 'joint135';
  estName?: string;
}

export const JOINT_META: Record<JointType, JointMeta> = {
  straight: {
    type: 'straight',
    name: 'Прямой соединитель',
    shortName: 'Прямой',
    badge: '180°',
    desc: 'Н-профиль для стыковки рам в одной плоскости',
    color: '#f59e0b',
    colorEnd: '#ea580c',
    stroke: '#b45309',
    bgTint: '#fff7ed',
    cutRole: 'jointStraight',
    estName: 'Соединитель прямой'
  },
  corner90: {
    type: 'corner90',
    name: 'Угловой соединитель 90°',
    shortName: 'Угол 90°',
    badge: '90°',
    desc: 'Угловой профиль для Г-образного балкона',
    color: '#3b82f6',
    colorEnd: '#1d4ed8',
    stroke: '#1e40af',
    bgTint: '#eff6ff',
    cutRole: 'joint90',
    estName: 'Соединитель 90°'
  },
  bay135: {
    type: 'bay135',
    name: 'Эркерный соединитель 135°',
    shortName: 'Эркер 135°',
    badge: '135°',
    desc: 'Эркерная труба для поворота остекления',
    color: '#8b5cf6',
    colorEnd: '#6d28d9',
    stroke: '#5b21b6',
    bgTint: '#f5f3ff',
    cutRole: 'joint135',
    estName: 'Соединитель 135°'
  },
  none: {
    type: 'none',
    name: 'Без соединителя',
    shortName: 'Без',
    badge: '—',
    desc: 'Стык без соединительного профиля (0 м)',
    color: '#94a3b8',
    colorEnd: '#64748b',
    stroke: '#64748b',
    bgTint: '#f8fafc'
  }
};

export const isJointType = (v: unknown): v is JointType =>
  v === 'straight' || v === 'corner90' || v === 'bay135' || v === 'none';

export const isBlockElement = (e: WinElement | null | undefined): e is WinElement & { parts: BlockPart[]; joints: BlockJoint[] } =>
  !!e && e.type === 'block' && Array.isArray(e.parts) && e.parts.length >= MIN_BLOCK_PARTS;

export function partY(part: Pick<BlockPart, 'height' | 'align'>, maxH: number): number {
  return part.align === 'bottom' ? Math.max(0, maxH - part.height) : 0;
}

/** Вертикальное перекрытие двух соседних рам в мм: верх и длина общего стыка. */
export function jointOverlap(left: BlockPart, right: BlockPart, maxH: number): { y: number; h: number } {
  const y0L = partY(left, maxH), y1L = y0L + left.height;
  const y0R = partY(right, maxH), y1R = y0R + right.height;
  const y = Math.max(y0L, y0R);
  const h = Math.max(0, Math.min(y1L, y1R) - y);
  return { y, h };
}

/** Длина соединителя между двумя соседними рамами в мм (0, если стык выключен). */
export function jointLengthMm(left: BlockPart, right: BlockPart, joint: BlockJoint, maxH: number): number {
  if(!joint || joint.type === 'none') return 0;
  return jointOverlap(left, right, maxH).h;
}

/** Приводит массивы parts/joints в порядок и синхронизирует габариты e.width / e.height. */
export function syncBlockBounds(e: WinElement): { W: number; H: number } {
  if(!Array.isArray(e.parts) || e.parts.length === 0) return { W: Number(e.width) || 0, H: Number(e.height) || 0 };
  if(!Array.isArray(e.joints)) e.joints = [];
  const needJoints = Math.max(0, e.parts.length - 1);
  while(e.joints.length < needJoints) e.joints.push({ type: 'straight' });
  if(e.joints.length > needJoints) e.joints.length = needJoints;
  const W = Math.round(e.parts.reduce((s, p) => s + (Number(p.width) || 0), 0));
  const H = Math.round(e.parts.reduce((m, p) => Math.max(m, Number(p.height) || 0), 0));
  e.width = W;
  e.height = H;
  return { W, H };
}

/** Временный однорамный WinElement для части блока — для расчёта геометрии, валидации и размеров. */
export function partAsElement(block: WinElement, part: BlockPart): WinElement {
  return {
    id: block.id,
    type: part.type === 'sliding' ? 'sliding' : 'casement',
    width: part.width,
    height: part.height,
    qty: 1,
    color: block.color,
    glass: block.glass,
    glassUnit: block.glassUnit,
    sill: false,
    net: !!block.net,
    root: part.root,
    history: [],
    redo: []
  };
}

/** Полная раскладка всех рам и стыков блока. visGapMm — визуальный зазор под полосу соединителя на чертеже. */
export function computeBlockLayout(
  e: WinElement,
  profile?: Profile,
  opts?: { visualGap?: boolean }
): BlockLayout {
  const prof = profile || profileFor(null);
  syncBlockBounds(e);
  const parts = e.parts || [];
  const joints = e.joints || [];
  const W = parts.reduce((s, p) => s + p.width, 0);
  const H = parts.reduce((m, p) => Math.max(m, p.height), 0);
  // Рамы в блоке стыкуются вплотную, без искусственного разрыва на чертеже
  const baseGap = opts?.visualGap === true ? Math.max(24, Math.round(Math.max(W, H) * 0.014)) : 0;

  const partLayouts: BlockPartLayout[] = [];
  const jointLayouts: BlockJointLayout[] = [];
  let cursorX = 0;

  parts.forEach((part, idx) => {
    const tmp = partAsElement(e, part);
    const { out: lay, real } = layoutVisual(tmp, prof);
    lay.hasSill = !!(e.sill && part.role === 'window');
    const y = partY(part, H);
    partLayouts.push({ index: idx, part, x: cursorX, y, w: part.width, h: part.height, layout: lay, innerRects: innerRectsOf(real) });
    cursorX += part.width;
    if(idx < parts.length - 1){
      const joint = joints[idx] || { type: 'straight' as JointType };
      const ov = jointOverlap(part, parts[idx + 1], H);
      const gap = opts?.visualGap === false ? 0 : (joint.type === 'none' ? Math.max(12, Math.round(baseGap * 0.55)) : baseGap);
      jointLayouts.push({
        index: idx,
        joint,
        x: cursorX,
        y: ov.y,
        w: gap,
        h: ov.h,
        lengthMm: joint.type === 'none' ? 0 : ov.h,
        leftIdx: idx,
        rightIdx: idx + 1
      });
      cursorX += gap;
    }
  });

  return {
    W,
    H,
    visualW: cursorX,
    parts: partLayouts,
    joints: jointLayouts,
    profile: prof,
    hasSill: !!e.sill
  };
}

/** Раскладка блока для чертежа (единый visualProfile на весь блок, чтобы толщины рам совпадали). */
export function blockLayoutForDrawing(
  e: WinElement,
  project: Project | null | undefined,
  opts?: { visualGap?: boolean }
): BlockLayout {
  syncBlockBounds(e);
  const W = Number(e.width) || 2000;
  const H = Number(e.height) || 2200;
  const prof = visualProfile(profileFor(project), W, H);
  return computeBlockLayout(e, prof, opts);
}

/** Найти узел дерева и индекс его рамы внутри блока. */
export function findNodeInBlock(e: WinElement, nid: number): { partIdx: number; node: TreeNode } | null {
  if(!isBlockElement(e)) return null;
  for(let i = 0; i < e.parts.length; i++){
    const found = findNode(e.parts[i].root, nid);
    if(found) return { partIdx: i, node: found };
  }
  return null;
}

/** Дефолтная длина подоконника для блока: сумма ширин оконных частей + напуск с двух сторон каждого окна. */
export function blockDefaultSillLenMm(e: WinElement, overhangMm = 20): number {
  if(!isBlockElement(e)) return (Number(e.width) || 0) + 2 * overhangMm;
  const windows = e.parts.filter(p => p.role === 'window');
  if(!windows.length) return (Number(e.width) || 0) + 2 * overhangMm;
  return Math.round(windows.reduce((sum, p) => sum + p.width + 2 * overhangMm, 0));
}

/** Человекопонятные названия частей блока по их ролям и положению. */
export function relabelBlockParts(parts: BlockPart[]): void {
  const winIdxs = parts.map((p, i) => p.role === 'window' ? i : -1).filter(i => i >= 0);
  const doorIdxs = parts.map((p, i) => p.role === 'door' ? i : -1).filter(i => i >= 0);
  parts.forEach((p, i) => {
    if(p.role === 'door'){
      if(doorIdxs.length === 1) p.label = 'Дверь';
      else if(doorIdxs.length === 2) p.label = i === doorIdxs[0] ? 'Левая дверь' : 'Правая дверь';
      else p.label = `Дверь ${doorIdxs.indexOf(i) + 1}`;
    }else{
      if(winIdxs.length === 1) p.label = 'Окно';
      else if(winIdxs.length === 2) p.label = i === winIdxs[0] ? 'Левое окно' : 'Правое окно';
      else p.label = `Окно ${winIdxs.indexOf(i) + 1}`;
    }
  });
}

/** Создаёт часть блока: при blank=true — чистая пустая рама для рисования с нуля, иначе стандартная дверь или окно. */
export function createBlockPart(role: BlockPartRole, width: number, height: number, align: BlockAlign = 'top', blank = false): BlockPart {
  const root = newLeaf();
  if(role === 'door' && !blank){
    root.opening = Object.assign({}, OPENINGS.doorRight);
    const inner = newLeaf();
    splitNode(inner, 'h', 2);
    inner.sizes = [Math.round(height * 0.62), Math.round(height * 0.38)];
    inner.children![1].fill = 'panelH';
    root.inner = inner;
  }
  return {
    id: 'p_' + Math.random().toString(36).slice(2, 8),
    label: role === 'door' ? 'Дверь' : 'Окно',
    role,
    type: 'casement',
    width: Math.max(200, Math.round(width)),
    height: Math.max(200, Math.round(height)),
    align,
    root
  };
}

/** Создаёт 2 чистые пустые рамы для рисования блока с нуля (через «Вручную» или «С нуля»). */
export function createBlankBlock(totalW = 2000, height = 1400): { parts: BlockPart[]; joints: BlockJoint[] } {
  const w = Math.max(400, Math.round(totalW));
  const h = Math.max(300, Math.round(height));
  const w1 = Math.round(w / 2);
  const w2 = w - w1;
  const parts = [
    createBlockPart('window', w1, h, 'top', true),
    createBlockPart('window', w2, h, 'top', true)
  ];
  relabelBlockParts(parts);
  return { parts, joints: [{ type: 'straight' }] };
}

function hasDoorOpening(node: TreeNode | null | undefined): boolean {
  if(!node) return false;
  if(node.kind === 'leaf') return node.opening?.type === 'Door' || hasDoorOpening(node.inner);
  return !!node.children?.some(c => hasDoorOpening(c));
}

/**
 * Бесшовно превращает обычное створное окно в блок, пристыковывая новую раму слева или справа
 * через прямой соединитель (100% сохраняет существующие створки, импосты и размеры).
 */
export function convertWindowToBlock(
  e: WinElement,
  side: 'left' | 'right',
  role: BlockPartRole,
  blank = false
): number | null {
  if(!e || e.type !== 'casement') return null;
  const curW = Math.max(200, Math.round(parseMm(e.width) || DEFAULT_W));
  const curH = Math.max(200, Math.round(parseMm(e.height) || DEFAULT_H));
  const curRoot = e.root || newLeaf();
  const curRole: BlockPartRole = hasDoorOpening(curRoot) ? 'door' : 'window';
  const existingPart: BlockPart = {
    id: 'p_' + Math.random().toString(36).slice(2, 8),
    label: curRole === 'door' ? 'Дверь' : 'Окно',
    role: curRole,
    type: 'casement',
    width: curW,
    height: curH,
    align: 'top',
    root: curRoot
  };
  const newW = role === 'door' ? 800 : Math.min(1200, Math.max(600, Math.round(curW * 0.75)));
  const newH = role === 'door' ? Math.max(2100, curH) : (curRole === 'door' ? Math.min(1400, curH) : curH);
  const added = createBlockPart(role, newW, newH, 'top', blank);

  e.type = 'block';
  e.parts = side === 'left' ? [added, existingPart] : [existingPart, added];
  e.joints = [{ type: 'straight' }];
  delete e.root;
  delete e.blockTemplate;
  relabelBlockParts(e.parts);
  syncBlockBounds(e);
  return side === 'left' ? 0 : 1;
}

/** Добавить новую раму к левому или правому краю блока (макс. MAX_BLOCK_PARTS). */
export function addBlockPartAt(
  e: WinElement,
  side: 'left' | 'right',
  role: BlockPartRole,
  blank = false
): number | null {
  if(!isBlockElement(e) || e.parts.length >= MAX_BLOCK_PARTS) return null;
  const edge = side === 'left' ? e.parts[0] : e.parts[e.parts.length - 1];
  const defaultWinH = e.parts.find(p => p.role === 'window')?.height ?? Math.min(1400, edge.height);
  const defaultDoorH = e.parts.find(p => p.role === 'door')?.height ?? Math.max(2100, edge.height);
  const part = createBlockPart(role, role === 'door' ? 800 : 800, role === 'door' ? defaultDoorH : defaultWinH, 'top', blank);
  if(side === 'left'){
    e.parts.unshift(part);
    e.joints.unshift({ type: 'straight' });
    relabelBlockParts(e.parts);
    syncBlockBounds(e);
    return 0;
  }
  e.parts.push(part);
  e.joints.push({ type: 'straight' });
  relabelBlockParts(e.parts);
  syncBlockBounds(e);
  return e.parts.length - 1;
}

/** Когда в блоке из 2 частей удаляют одну — аккуратно превращает оставшуюся часть обратно в обычное окно. */
export function unwrapBlockToWindow(e: WinElement, removePartIdx: number): boolean {
  if(!isBlockElement(e) || e.parts.length !== MIN_BLOCK_PARTS || !e.parts[removePartIdx]) return false;
  const keep = e.parts[removePartIdx === 0 ? 1 : 0];
  const out: WinElement = e;
  out.type = 'casement';
  out.width = keep.width;
  out.height = keep.height;
  out.root = keep.root;
  delete out.parts;
  delete out.joints;
  delete out.blockTemplate;
  return true;
}

/** Изменить ширину или высоту конкретной рамы блока (сохраняя заданные квоты импостов). */
export function updateBlockPartSize(e: WinElement, partIdx: number, axis: 'width' | 'height', value: number): boolean {
  if(!isBlockElement(e) || !e.parts[partIdx]) return false;
  const part = e.parts[partIdx];
  const tmp = partAsElement(e, part);
  if(!setElementSize(tmp, axis, value)) return false;
  part[axis] = Math.round(value);
  part.root = tmp.root!;
  syncBlockBounds(e);
  return true;
}

/** Переключить тип соединителя на стыке jointIdx. */
export function setBlockJointType(e: WinElement, jointIdx: number, type: JointType): boolean {
  if(!isBlockElement(e) || !e.joints[jointIdx]) return false;
  e.joints[jointIdx] = { type };
  return true;
}

/** Переключить выравнивание части (по верху / по низу). */
export function toggleBlockPartAlign(e: WinElement, partIdx: number): boolean {
  if(!isBlockElement(e) || !e.parts[partIdx]) return false;
  const p = e.parts[partIdx];
  p.align = p.align === 'bottom' ? 'top' : 'bottom';
  return true;
}

/** Добавить новую раму справа от текущей (макс. MAX_BLOCK_PARTS). */
export function addBlockPart(e: WinElement, role: BlockPartRole, afterIdx?: number): number | null {
  if(!isBlockElement(e) || e.parts.length >= MAX_BLOCK_PARTS) return null;
  const ref = e.parts[afterIdx != null && e.parts[afterIdx] ? afterIdx : e.parts.length - 1];
  const defaultWinH = e.parts.find(p => p.role === 'window')?.height ?? Math.min(1400, ref.height);
  const defaultDoorH = e.parts.find(p => p.role === 'door')?.height ?? Math.max(2100, ref.height);
  const part = createBlockPart(role, role === 'door' ? 800 : 800, role === 'door' ? defaultDoorH : defaultWinH, 'top');
  const insertAt = afterIdx != null ? Math.min(e.parts.length, afterIdx + 1) : e.parts.length;
  e.parts.splice(insertAt, 0, part);
  e.joints.splice(Math.max(0, insertAt - 1), 0, { type: 'straight' });
  relabelBlockParts(e.parts);
  syncBlockBounds(e);
  return insertAt;
}

/** Удалить раму из блока (мин. MIN_BLOCK_PARTS). */
export function removeBlockPart(e: WinElement, partIdx: number): boolean {
  if(!isBlockElement(e) || e.parts.length <= MIN_BLOCK_PARTS || !e.parts[partIdx]) return false;
  e.parts.splice(partIdx, 1);
  const jointToRemove = partIdx >= e.joints.length ? e.joints.length - 1 : partIdx;
  e.joints.splice(jointToRemove, 1);
  relabelBlockParts(e.parts);
  syncBlockBounds(e);
  return true;
}

/** Перенумеровать все узлы дерева внутри всех частей блока. */
export function renumberBlockTrees(e: WinElement): void {
  if(!Array.isArray(e.parts)) return;
  e.parts.forEach(p => renumberTree(p.root));
}
