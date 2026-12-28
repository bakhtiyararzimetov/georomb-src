// Хранилище готовых схем в localStorage: последние размеры по схемам и заготовки «Мои».
import type { WinElement } from '../types.ts';
import { notifyDataChanged, withoutHistory } from '../storage.ts';

export const TEMPLATE_STORAGE_KEY = 'iwd.templates.v1';
export const MAX_MY_TEMPLATES = 100;
export const MAX_SIZES_PER_SCHEME = 4;
export const MAX_TEMPLATE_NAME_LEN = 40;

export interface SavedTemplate {
  id: string;
  name: string;
  el: WinElement;
}

export interface TemplateStoreData {
  sizes: Record<string, [number, number][]>;
  mine: SavedTemplate[];
}

const DEFAULT_TEMPLATE_NAME = 'Заготовка';
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const FINGERPRINT_SKIP = new Set(['id', 'nid', 'history', 'redo', 'qty']);

let cache: TemplateStoreData | null = null;
let idSeq = 0;

const emptyStore = (): TemplateStoreData => ({ sizes: {}, mine: [] });
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isValidSize = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;
const isAllowedType = (t: unknown): t is 'casement' | 'sliding' | 'block' => t === 'casement' || t === 'sliding' || t === 'block';

function cloneEl(el: WinElement): WinElement | null {
  try{
    const copy = JSON.parse(JSON.stringify(el, withoutHistory)) as unknown;
    if(!isRecord(copy)) return null;
    const out = copy as unknown as WinElement;
    out.history = [];
    out.redo = [];
    return out;
  }catch{
    return null;
  }
}

function cloneSaved(item: SavedTemplate): SavedTemplate {
  return { id: item.id, name: item.name, el: cloneEl(item.el) ?? ({ ...item.el, history: [], redo: [] }) };
}

function nextTemplateId(mine: SavedTemplate[]): string {
  const used = new Set(mine.map(t => t.id));
  let id = '';
  do{
    idSeq += 1;
    id = `my_${Date.now().toString(36)}_${idSeq.toString(36)}`;
  }while(used.has(id));
  return id;
}

/** Очищает имя заготовки: убирает разметку, обратные кавычки и управляющие символы, режет до 40 знаков. */
export function sanitizeTemplateName(name: string, fallback: string): string {
  // однострочное название: убираем также \t, \n, \r
  const cleaned = String(name ?? '')
    .replace(/[<>\`\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, MAX_TEMPLATE_NAME_LEN)
    .trim();
  return cleaned || fallback;
}

function sanitizeSizes(raw: unknown): Record<string, [number, number][]> {
  const out: Record<string, [number, number][]> = {};
  if(!isRecord(raw)) return out;
  for(const [schemeId, list] of Object.entries(raw)){
    if(!schemeId || FORBIDDEN_KEYS.has(schemeId) || !Array.isArray(list)) continue;
    const clean: [number, number][] = [];
    for(const pair of list){
      if(!Array.isArray(pair) || pair.length !== 2) continue;
      const [w, h] = pair;
      if(!isValidSize(w) || !isValidSize(h)) continue;
      if(clean.some(([pw, ph]) => pw === w && ph === h)) continue;
      clean.push([w, h]);
      if(clean.length >= MAX_SIZES_PER_SCHEME) break;
    }
    if(clean.length) out[schemeId] = clean;
  }
  return out;
}

function sanitizeMine(raw: unknown): SavedTemplate[] {
  if(!Array.isArray(raw)) return [];
  const out: SavedTemplate[] = [];
  const seenIds = new Set<string>();
  for(const entry of raw){
    if(!isRecord(entry)) continue;
    const id = typeof entry.id === 'string' ? entry.id.trim() : '';
    if(!id || seenIds.has(id)) continue;
    if(!isRecord(entry.el) || !isAllowedType(entry.el.type)) continue;
    const el = cloneEl(entry.el as unknown as WinElement);
    if(!el) continue;
    seenIds.add(id);
    out.push({
      id,
      name: sanitizeTemplateName(typeof entry.name === 'string' ? entry.name : '', DEFAULT_TEMPLATE_NAME),
      el
    });
    if(out.length >= MAX_MY_TEMPLATES) break;
  }
  return out;
}

function canonicalize(v: unknown, key?: string): unknown {
  if((key === 'width' || key === 'height') && typeof v === 'string'){
    const n = Number(v);
    if(Number.isFinite(n)) return n;
  }
  if(Array.isArray(v)) return v.map(x => canonicalize(x));
  if(isRecord(v)){
    const out: Record<string, unknown> = {};
    for(const k of Object.keys(v).sort()){
      if(FINGERPRINT_SKIP.has(k) || v[k] === undefined) continue;
      out[k] = canonicalize(v[k], k);
    }
    return out;
  }
  return v;
}

/** Стабильный отпечаток заготовки для защиты от дублей при импорте (без id, nid, qty и истории). */
export function templateFingerprint(item: { name: string; el: WinElement }): string {
  const el = item.el;
  const payload = {
    name: sanitizeTemplateName(item.name, ''),
    el: {
      type: el.type,
      width: el.width,
      height: el.height,
      color: el.color ?? null,
      glass: el.glass,
      glassUnit: el.glassUnit,
      sill: el.sill ? true : undefined,
      sillLen: el.sillLen,
      sillWidth: el.sillWidth,
      net: el.net ? true : undefined,
      slidingTemplate: el.slidingTemplate ?? null,
      blockTemplate: el.blockTemplate,
      parts: el.parts,
      joints: el.joints,
      dimG: el.dimG,
      root: el.root ?? null
    }
  };
  return JSON.stringify(canonicalize(payload));
}

export function resetTemplateStoreCache(): void {
  cache = null;
}

export function loadTemplateStore(): TemplateStoreData {
  if(cache) return cache;
  try{
    const raw = localStorage.getItem(TEMPLATE_STORAGE_KEY);
    if(!raw){
      cache = emptyStore();
      return cache;
    }
    const parsed = JSON.parse(raw) as unknown;
    cache = isRecord(parsed)
      ? { sizes: sanitizeSizes(parsed.sizes), mine: sanitizeMine(parsed.mine) }
      : emptyStore();
  }catch{
    cache = emptyStore();
  }
  return cache;
}

/** false — сохранить не удалось (переполнение или хранилище недоступно); исключения не бросаются. */
export function saveTemplateStore(data: TemplateStoreData): boolean {
  try{
    localStorage.setItem(TEMPLATE_STORAGE_KEY, JSON.stringify(data, withoutHistory));
    cache = data;
    return true;
  }catch{
    return false;
  }
}

// «Мои» входят в резервную копию, поэтому их изменение запускает автокопию
function saveMine(mine: SavedTemplate[]): boolean {
  if(!saveTemplateStore({ ...loadTemplateStore(), mine })) return false;
  notifyDataChanged();
  return true;
}

export function getSchemeSizes(schemeId: string): [number, number][] {
  const list = loadTemplateStore().sizes[schemeId];
  return list ? list.map(([w, h]) => [w, h]) : [];
}

export function getLastSchemeSize(schemeId: string, fallback: [number, number]): [number, number] {
  const list = loadTemplateStore().sizes[schemeId];
  return list && list.length ? [list[0][0], list[0][1]] : [fallback[0], fallback[1]];
}

export function rememberSchemeSize(schemeId: string, w: number, h: number): [number, number][] {
  if(!schemeId || FORBIDDEN_KEYS.has(schemeId) || !isValidSize(w) || !isValidSize(h)){
    return getSchemeSizes(schemeId);
  }
  const store = loadTemplateStore();
  const prev = store.sizes[schemeId] || [];
  const pair: [number, number] = [w, h];
  const next: [number, number][] = [pair, ...prev.filter(([pw, ph]) => pw !== w || ph !== h)].slice(0, MAX_SIZES_PER_SCHEME);
  saveTemplateStore({ ...store, sizes: { ...store.sizes, [schemeId]: next } });
  return next.map(([nw, nh]) => [nw, nh]);
}

export function listMyTemplates(): SavedTemplate[] {
  return loadTemplateStore().mine.map(cloneSaved);
}

export function getMyTemplate(id: string): SavedTemplate | undefined {
  const found = loadTemplateStore().mine.find(t => t.id === id);
  return found ? cloneSaved(found) : undefined;
}

export function saveMyTemplate(
  name: string,
  el: WinElement
): { ok: true; item: SavedTemplate } | { ok: false; error: string } {
  if(!isRecord(el) || !isAllowedType(el.type)){
    return { ok: false, error: 'Этот элемент нельзя сохранить как заготовку.' };
  }
  const store = loadTemplateStore();
  if(store.mine.length >= MAX_MY_TEMPLATES){
    return { ok: false, error: `Можно сохранить не больше ${MAX_MY_TEMPLATES} заготовок.` };
  }
  const copy = cloneEl(el);
  if(!copy){
    return { ok: false, error: 'Не удалось подготовить заготовку для сохранения.' };
  }
  const item: SavedTemplate = {
    id: nextTemplateId(store.mine),
    name: sanitizeTemplateName(name, DEFAULT_TEMPLATE_NAME),
    el: copy
  };
  if(!saveMine([...store.mine, item])){
    return { ok: false, error: 'Не удалось сохранить заготовку: память телефона заполнена.' };
  }
  return { ok: true, item: cloneSaved(item) };
}

export function renameMyTemplate(id: string, name: string): boolean {
  const store = loadTemplateStore();
  const idx = store.mine.findIndex(t => t.id === id);
  if(idx < 0) return false;
  const next = store.mine.slice();
  next[idx] = { ...next[idx], name: sanitizeTemplateName(name, DEFAULT_TEMPLATE_NAME) };
  return saveMine(next);
}

export function deleteMyTemplate(id: string): boolean {
  const store = loadTemplateStore();
  const next = store.mine.filter(t => t.id !== id);
  if(next.length === store.mine.length) return false;
  return saveMine(next);
}

export function importMyTemplates(
  raw: unknown,
  cleanEl: (el: unknown) => WinElement | null
): { added: number; skipped: number } {
  if(!Array.isArray(raw)) return { added: 0, skipped: 0 };
  const store = loadTemplateStore();
  const nextMine = store.mine.slice();
  const seen = new Set(nextMine.map(templateFingerprint));
  let added = 0;
  let skipped = 0;
  for(const entry of raw){
    if(nextMine.length >= MAX_MY_TEMPLATES || !isRecord(entry) || !('el' in entry)){
      skipped += 1;
      continue;
    }
    let cleaned: WinElement | null = null;
    try{ cleaned = cleanEl(entry.el); }catch{ cleaned = null; }
    if(!cleaned || !isAllowedType(cleaned.type)){
      skipped += 1;
      continue;
    }
    const copy = cloneEl(cleaned);
    if(!copy){
      skipped += 1;
      continue;
    }
    const name = sanitizeTemplateName(typeof entry.name === 'string' ? entry.name : '', DEFAULT_TEMPLATE_NAME);
    const fp = templateFingerprint({ name, el: copy });
    if(seen.has(fp)){
      skipped += 1;
      continue;
    }
    seen.add(fp);
    nextMine.push({ id: nextTemplateId(nextMine), name, el: copy });
    added += 1;
  }
  if(added > 0 && !saveTemplateStore({ ...store, mine: nextMine })){
    return { added: 0, skipped: raw.length };
  }
  return { added, skipped };
}
