// История изменений элемента (снимки JSON) и проверка допустимости, как в старом проекте.
import type { BlockJoint, BlockPart, ElementType, Project, TreeNode, WinElement } from '../types.ts';
import { insetRect, computeLayout, quadOk, parseMm } from './layout.ts';
import { isBlockElement, partAsElement, syncBlockBounds } from './block.ts';
import { profileFor, sashInset, sashProfile } from '../data/profiles.ts';
import { getCurrentProject, saveProjects } from '../storage.ts';
import { showToast } from '../ui/dom.ts';

export const MIN_CELL = 1;     // минимальный размер ячейки вдоль оси, мм (в старом проекте минимума нет — только стекло > 0)
export const INVALID_ELEMENT_MSG = 'Текущий элемент недопустимый';

export function resetHistory(e: WinElement | null | undefined): void { if(e){ e.history = []; e.redo = []; } }

interface ElementSnap {
  type?: ElementType;
  width: number | string;
  height: number | string;
  root: TreeNode | null | undefined;
  tpl: string | null;
  glassUnit?: string;
  parts?: BlockPart[];
  joints?: BlockJoint[];
  blockTemplate?: string;
}

export function snapshotElement(e: WinElement): string {
  const s: ElementSnap = { type:e.type, width:e.width, height:e.height, root:e.root, tpl:e.slidingTemplate || null };
  if(e.glassUnit) s.glassUnit = e.glassUnit;
  if(e.type === 'block' && Array.isArray(e.parts)){
    s.parts = e.parts;
    s.joints = e.joints || [];
    if(e.blockTemplate) s.blockTemplate = e.blockTemplate;
  }
  return JSON.stringify(s);
}
export function restoreSnapshot(e: WinElement, str: string): void {
  const s = JSON.parse(str) as ElementSnap;
  if(s.type) e.type = s.type;
  e.width = s.width; e.height = s.height; e.root = s.root ?? null; e.slidingTemplate = s.tpl || null;
  if(s.glassUnit) e.glassUnit = s.glassUnit; else delete e.glassUnit;
  if(e.type === 'block' && Array.isArray(s.parts)){
    e.parts = s.parts;
    e.joints = s.joints || [];
    if(s.blockTemplate) e.blockTemplate = s.blockTemplate; else delete e.blockTemplate;
    syncBlockBounds(e);
  }else{
    delete e.parts;
    delete e.joints;
    delete e.blockTemplate;
  }
}
/** Стеклопакет переименован: старое название в снимках «Отменить»/«Вернуть» тоже заменяется, иначе отмена вернула бы его. */
export function renameGlassUnitInHistory(e: WinElement, oldName: string, newName: string): void {
  const fix = (str: string): string => {
    const s = JSON.parse(str) as { glassUnit?: string };
    if(s.glassUnit !== oldName) return str;
    s.glassUnit = newName;
    return JSON.stringify(s);
  };
  if(e.history) e.history = e.history.map(fix);
  if(e.redo) e.redo = e.redo.map(fix);
}
export interface ChangeToken { snap: string; }
export function beginChange(e: WinElement): ChangeToken {
  if(!Array.isArray(e.history)) e.history = [];
  if(!Array.isArray(e.redo))    e.redo = [];
  return { snap: snapshotElement(e) };
}
// true — изменение принято; false — элемент стал недопустимым, откат к снимку и тост
export function finishChange(e: WinElement, tok: ChangeToken, skipValidation?: boolean): boolean {
  if(!skipValidation && !isElementValid(e)){
    restoreSnapshot(e, tok.snap);
    showToast(INVALID_ELEMENT_MSG);
    return false;
  }
  if(snapshotElement(e) === tok.snap) return true;   // ничего не изменилось
  e.history.push(tok.snap);
  e.redo = [];                                       // новое действие обнуляет «вернуть»
  saveProjects();
  return true;
}

// Допустимость (project — для сервера API; по умолчанию текущий проект): у каждого стекла после рамы, створки и штапика ширина и высота > 0, квоты делений ≥ MIN_CELL.
export function isElementValid(e: WinElement, project?: Project | null): boolean {
  if(e.type === 'sill'){
    const w = parseMm(e.width), h = parseMm(e.height);
    return w > 0 && h > 0;
  }
  if(e.type === 'block'){
    if(!isBlockElement(e)) return false;
    syncBlockBounds(e);
    return e.parts.every(p => p.width > 0 && p.height > 0 && isElementValid(partAsElement(e, p), project));
  }
  try{
    const prof = profileFor(project !== undefined ? project : getCurrentProject());
    const out = computeLayout(e, prof);
    const sliding = (e.type === 'sliding');
    const bead = prof.bead;
    const fin = (r: { x: number; y: number; w: number; h: number } | undefined) => !!r && isFinite(r.x) && isFinite(r.y) && isFinite(r.w) && isFinite(r.h);
    const glassOk = (cell: { x: number; y: number; w: number; h: number }) => { const g = insetRect(cell, bead); return fin(g) && g.w > 0 && g.h > 0; };
    const cellOk  = (c: { x: number; y: number; w: number; h: number }) => fin(c) && c.w >= MIN_CELL && c.h >= MIN_CELL;

    if(!(out.inner.w > 0 && out.inner.h > 0)) return false;
    const quotasOk = (node: TreeNode | null | undefined): boolean => {
      if(!node) return true;
      if(node.kind === 'leaf') return node.inner ? quotasOk(node.inner) : true;
      if(node.sizes && node.sizes.some(x => !(x >= MIN_CELL - 1e-6))) return false;
      return node.children!.every(quotasOk);
    };
    if(!quotasOk(e.root)) return false;

    return out.leaves.every(l => {
      const n = l.node;
      const cell = l.cell || l.rect;
      if(l.quad && !quadOk(l.quad)) return false;
      if(!cellOk(cell)) return false;
      if(!n.opening) return glassOk(cell);
      if(sliding) return glassOk(insetRect(l.rect, sashProfile(prof, n.opening)));
      if(l.inner) return l.inner.leaves.every(il => cellOk(il.rect) && glassOk(il.rect));
      return glassOk(insetRect(cell, sashInset(prof, n.opening)));
    });
  }catch{
    return false;
  }
}
