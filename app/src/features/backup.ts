// Экспорт / импорт проектов (резервная копия). Формат файла прежний ("window-projects-backup", version 1),
// поэтому старые бэкапы импортируются, а новые открываются старой версией приложения.
// Импортируемому файлу не доверяем: каждое поле проверяется и пересобирается.
import { S } from '../state.ts';
import type { BlockJoint, BlockPart, Divider, GlassUnit, OpeningType, PriceSettings, Project, TreeNode, WinElement, Edge, WorkKey } from '../types.ts';
import { $, $input, escapeHtml, showToast } from '../ui/dom.ts';
import { GLASS_TYPES } from '../data/glass.ts';
import { COLOR_OPTIONS } from '../data/colors.ts';
import { SLIDING_TEMPLATES } from '../data/profiles.ts';
import { ACTIVE_JOINT_TYPES, MAX_BLOCK_PARTS, MIN_BLOCK_PARTS, isJointType, syncBlockBounds } from '../model/block.ts';
import { importMyTemplates, listMyTemplates } from '../model/templateStore.ts';
import { GLASS_UNIT_MAX_LEN, PRICE_DEFAULTS, SILL_WIDTHS, calcElement, clonePriceDefaults, isWasteMode, persistPriceSettings } from '../model/pricing.ts';
import { deliverFile, deliverFiles, safeFileName } from '../platform/share.ts';
import { onDataChanged, saveProjects, withoutHistory } from '../storage.ts';
import { nativePlugins } from '../platform/capacitor.ts';
import { ID_ALPHABET } from '../../../shared/license.ts';
import { BACKUP_DIR, backupsNewestFirst, createAutoBackup, createBackupTarget, projectFingerprint, type FolderApi } from './autoBackup.ts';
import { openConfirm } from '../ui/dialogs.ts';
import { adoptBackupCode, isUnlocked, onUnlock, storedLicenseCode } from './license.ts';
import { rerenderList } from './projects.ts';
import { catalogSaveOff } from './catalog.ts';
import { WH_NO_COLOR, WarehouseMatcher, saveWarehouse, whNormalizeRemnant, wh } from './warehouse.ts';
import { cuttingSettingsAreUntouched, normalizeCuttingSettings, saveCuttingSettings } from './cutting.ts';

const BACKUP_FORMAT = 'window-projects-backup';

// ids — необязательный список проектов; без него — все
export function buildBackup(ids?: number[]) {
  const src = Array.isArray(ids) ? S.projects.filter(p => ids.includes(p.id)) : S.projects;
  const clean = JSON.parse(JSON.stringify(src, withoutHistory)) as Project[];
  const myTpls = Array.isArray(ids) ? [] : listMyTemplates();
  return { format:BACKUP_FORMAT, version:1, exportedAt:new Date().toISOString(), projects:clean, priceSettings:S.prices,
           catalogOff:[...S.catalogOff],
           warehouse:{ kerfThickness:wh.matcher.kerfThickness, remnants:S.warehouseRemnants },
           cuttingSettings:S.cutting,
           ...(myTpls.length ? { templates:myTpls } : {}),
           // только в полной копии (автокопия, «все проекты»): выборочный экспорт отправляют клиентам и коллегам.
           // Код привязан к ID устройства, после переустановки ID тот же (license.ts)
           ...(Array.isArray(ids) ? {} : { licenseCode:storedLicenseCode() }) };
}

// ===== Автокопия в «Documents/GeoRomb» (переживает удаление приложения) =====
export const BACKUP_PATH_HINT = 'Documents → ' + BACKUP_DIR;
const BACKUP_TAG_KEY = 'iwd.backupTag.v1', BACKUP_DECLINED_KEY = 'iwd.backupDeclined.v1';
const declinedFlag = {
  get: (): boolean => { try{ return localStorage.getItem(BACKUP_DECLINED_KEY) === '1'; }catch{ return false; } },
  set: (): void => { try{ localStorage.setItem(BACKUP_DECLINED_KEY, '1'); }catch{ /* без сохранения */ } }
};
function backupTag(): string {
  let t: string | null = null;
  try{ t = localStorage.getItem(BACKUP_TAG_KEY); }catch{ /* нет хранилища */ }
  if(!t || !/^[A-Z2-9]{4}$/.test(t)){
    const r = new Uint8Array(4);
    crypto.getRandomValues(r);
    t = Array.from(r, x => ID_ALPHABET[x % ID_ALPHABET.length]).join('');
    try{ localStorage.setItem(BACKUP_TAG_KEY, t); }catch{ /* без сохранения */ }
  }
  return t;
}
// Выбранная папка копий (FolderAccess): если есть — копии пишутся туда, иначе — в Documents/GeoRomb
const FOLDER_ASKED_KEY = 'iwd.backupFolderAsked.v1';
let target: ReturnType<typeof createBackupTarget> | null = null;
let autoBackup: { schedule(): void; flush(): Promise<boolean> } | null = null;
let picking = false;                                     // системный выбор папки уже открыт (двойное нажатие)
const folderApi = (): FolderApi | null => nativePlugins()?.FolderAccess || null;
const folderName = (): string | null => target ? target.folder() : null;

function showBackupPlace(): void {
  const f = folderName();
  const where = f ? 'папка «' + f + '»' : 'папка ' + BACKUP_PATH_HINT;
  const sub = document.getElementById('exportRowSub');
  if(sub) sub.textContent = 'Сохранить в файл. Автокопия: ' + where;
  const isub = document.getElementById('importRowSub');
  if(isub) isub.textContent = f ? 'Из файла (автокопии — в папке «' + f + '»)' : 'Из файла или автокопии: ' + BACKUP_PATH_HINT + ', самый новый файл';
  const fsub = document.getElementById('folderRowSub');
  if(fsub) fsub.textContent = f ? 'Сейчас: «' + f + '». Нажмите, чтобы выбрать другую' : 'Не выбрана — копии в ' + BACKUP_PATH_HINT;
  const hint = document.getElementById('licenseRestoreHint');
  if(hint){
    hint.textContent = folderApi()
      ? 'Переустановили приложение? Нажмите и выберите папку с копиями (GeoRomb) — приложение само возьмёт самую свежую.'
      : 'Переустановили приложение? Копия проектов лежит в памяти телефона: ' + BACKUP_PATH_HINT + ' — выберите самый новый файл.';
    hint.hidden = false;
  }
}

/** Только в нативном приложении: копия через 3 с после изменений и сразу при сворачивании. */
export function initAutoBackup(): void {
  const plugins = nativePlugins();
  if(!plugins || !plugins.Filesystem) return;
  const fa = folderApi();
  target = createBackupTarget(plugins.Filesystem, fa, f => {
    showToast('Папка «' + f + '» недоступна — копия сохранена в ' + BACKUP_PATH_HINT + '. Выберите папку заново: Настройки → Папка для копий', 7000);
  });
  const ab = createAutoBackup({
    fs: target.fs, tag: backupTag(), getJson: () => JSON.stringify(buildBackup(), null, 1),
    canRun: isUnlocked,                                  // не поверх экрана активации
    declined: { get: () => !folderName() && declinedFlag.get(), set: declinedFlag.set },
    beforeAsk: () => showToast('Разрешите доступ к памяти — туда сохраняется копия проектов', 4000)
  });
  autoBackup = ab;
  onDataChanged(ab.schedule);
  onUnlock(() => { void ab.flush(); void target!.ready.then(offerBackupFolder); });
  if(plugins.App) plugins.App.addListener('pause', () => { void ab.flush(); });
  const row = document.getElementById('folderRow');
  if(row && fa) row.hidden = false;
  showBackupPlace();
  void target.ready.then(showBackupPlace);
  ab.schedule();                                         // первая копия сразу после запуска
}

// один раз после активации: предложить отдельную папку (её видно в памяти телефона, и после переустановки
// проекты возвращаются выбором этой папки)
function offerBackupFolder(): void {
  if(!folderApi() || folderName()) return;
  try{ if(localStorage.getItem(FOLDER_ASKED_KEY)) return; localStorage.setItem(FOLDER_ASKED_KEY, '1'); }catch{ return; }
  setTimeout(() => {
    if(folderName()) return;
    openConfirm('Где хранить копию проектов? Выберите или создайте папку GeoRomb в памяти телефона — она останется, даже если удалить приложение.',
      () => { void chooseBackupFolder(); }, 'Выбрать папку');
  }, 800);
}

// системный выбор папки; null — отменили или выбор уже открыт
async function pickFolder(fa: FolderApi): Promise<string | null> {
  if(picking) return null;
  picking = true;
  try{
    const name = (await fa.pick()).name || 'GeoRomb';
    if(target) target.setFolder(name);
    showBackupPlace();
    return name;
  }catch{ return null; }
  finally{ picking = false; }
}

/** Выбор папки для копий (настройки или предложение после активации). */
export async function chooseBackupFolder(): Promise<void> {
  const fa = folderApi();
  if(!fa) return;
  const name = await pickFolder(fa);
  if(!name) return;
  if(autoBackup){ autoBackup.schedule(); void autoBackup.flush(); }
  showToast('Копии проектов сохраняются в папку «' + name + '»');
}

const looksLikeBackup = (text: string): boolean => {
  try{ const d = JSON.parse(text) as Raw | null; return !!d && d.format === BACKUP_FORMAT && Array.isArray(d.projects); }
  catch{ return false; }
};

/** «Восстановить из копии»: выбрать папку с копиями — импортируется самая свежая целая. Без плагина — выбор файла. */
export async function restoreFromCopy(): Promise<void> {
  const fa = folderApi();
  if(!fa){ importProjects(); return; }
  const name = await pickFolder(fa);
  if(!name) return;
  try{
    const files = backupsNewestFirst((await fa.list()).files);
    if(!files.length){
      showToast('В папке «' + name + '» нет копий GeoRomb (файлы georomb-backup-…). Выберите папку GeoRomb или Documents → GeoRomb', 6000);
      return;
    }
    // свежая копия могла оборваться (приложение закрыли во время записи) — берём первую целую
    for(const f of files){
      let text: string;
      try{ text = (await fa.read({ name: f })).data; }catch(err){ console.error(err); continue; }
      if(looksLikeBackup(text)){ await importBackupText(text); return; }
    }
    showToast('Копии в папке «' + name + '» повреждены — восстановить не получилось');
  }catch(err){
    console.error(err);
    showToast('Не удалось прочитать копию из папки «' + name + '»');
  }
}

/** Имена файлов экспорта: название проекта; одинаковые — «Иванов (2).json». */
export function exportFileNames(projects: { name: string }[]): string[] {
  const used = new Set<string>();
  return projects.map(p => {
    const base = safeFileName(String(p.name || ''), 'Проект');
    let name = base + '.json';
    for(let k = 2; used.has(name.toLowerCase()); k++) name = base + ' (' + k + ').json';
    used.add(name.toLowerCase());
    return name;
  });
}

async function exportProjects(ids?: number[]): Promise<void> {
  const n = Array.isArray(ids) ? ids.length : S.projects.length;
  if(n === 0){ showToast('Нет проектов для экспорта'); return; }
  // выбранные проекты — каждый своим файлом с названием проекта: при импорте сразу видно, что где
  if(Array.isArray(ids)){
    try{
      const list = S.projects.filter(p => ids.includes(p.id));
      const names = exportFileNames(list);
      const files = list.map((p, i) => ({ name: names[i], blob: new Blob([JSON.stringify(buildBackup([p.id]), null, 1)], { type:'application/json' }) }));
      const how = await deliverFiles(files, list.length === 1 ? list[0].name : 'Проекты: ' + list.length);
      if(how === 'download') showToast(files.length === 1 ? 'Файл сохранён: ' + files[0].name : 'Сохранено файлов: ' + files.length);
    }catch(err){
      console.error(err);
      showToast('Не удалось сохранить файл');
    }
    return;
  }
  try{
    const blob = new Blob([JSON.stringify(buildBackup(ids), null, 1)], { type:'application/json' });
    const d = new Date(), z = (x: number) => String(x).padStart(2, '0');
    const name = 'projects-' + d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + '.json';
    const how = await deliverFile(blob, name, 'Проекты');
    if(how === 'download') showToast('Файл сохранён: ' + name);
  }catch(err){
    console.error(err);
    showToast('Не удалось сохранить файл');
  }
}

// ===== Выбор проектов перед экспортом =====
let exportSelected = new Set<number>();
export function openExportPicker(): void {
  if(S.projects.length === 0){ showToast('Нет проектов для экспорта'); return; }
  exportSelected = new Set();
  renderExportPicker();
  $('exportPickBackdrop').classList.add('open');
}
function renderExportPicker(): void {
  $('exportPickList').innerHTML = S.projects.map(p => `
      <button class="color-opt${exportSelected.has(p.id) ? ' selected' : ''}" onclick="toggleExportSelect(${p.id})">
        <span class="avatar" style="width:34px;height:34px;font-size:var(--fs-sm)">${escapeHtml(String(p.number != null ? p.number : p.id))}</span>
        <span>${escapeHtml(p.name)}</span>
        <span class="check">✓</span>
      </button>`).join('');
  const confirmBtn = $('exportPickConfirm') as HTMLButtonElement;
  confirmBtn.textContent = 'Экспортировать (' + exportSelected.size + ')';
  confirmBtn.disabled = exportSelected.size === 0;
  $('exportPickAllBtn').textContent = (exportSelected.size === S.projects.length) ? 'Снять все' : 'Выбрать все';
}
export function toggleExportSelect(id: number): void {
  if(exportSelected.has(id)) exportSelected.delete(id); else exportSelected.add(id);
  renderExportPicker();
}
export function exportPickToggleAll(): void {
  exportSelected = (exportSelected.size === S.projects.length) ? new Set() : new Set(S.projects.map(p => p.id));
  renderExportPicker();
}
export function closeExportPicker(): void { $('exportPickBackdrop').classList.remove('open'); }
export async function confirmExportSelected(): Promise<void> {
  if(exportSelected.size === 0) return;
  const ids = [...exportSelected];
  closeExportPicker();
  await exportProjects(ids);
}

// --- проверка и пересборка данных файла ---
const IMPORT_MAX_PROJECTS = 5000, IMPORT_MAX_ELEMENTS = 500, IMPORT_MAX_NODES = 300, IMPORT_MAX_DEPTH = 12;
// импостов в одной цепочке: витрина может быть из многих полей (инструмент MV1, flattenSameDir) — лишь бы узлов ≤ IMPORT_MAX_NODES
const IMPORT_MAX_CHILDREN = 100;
const safeText = (v: unknown, max: number, def?: string): string => {
  // убираем только то, из чего собирается разметка, и управляющие символы (кроме переносов строк и табуляции); & и кавычки — обычные символы названий («ООО "Окна & Двери"»),
  // при выводе их экранирует escapeHtml
  const t = (typeof v === 'string' || typeof v === 'number') ? String(v).replace(/[<>`\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max) : '';
  return t || (def || '');
};
const safeNum = (v: unknown, min: number, max: number): number | null => { const n = Number(v); return (isFinite(n) && n >= min && n <= max) ? n : null; };
type Raw = Record<string, unknown>;

function cleanNode(n: unknown, depth: number, counter: { n: number }): TreeNode {
  const src = n as Raw | null;
  if(!src || typeof src !== 'object' || depth > IMPORT_MAX_DEPTH || ++counter.n > IMPORT_MAX_NODES) throw new Error('bad node');
  const out: TreeNode = { nid: S.nextNodeId++, kind:'leaf' };
  if(src.kind === 'branch'){
    const children = src.children;
    if(!Array.isArray(children) || children.length < 2 || children.length > IMPORT_MAX_CHILDREN) throw new Error('bad branch');
    out.kind = 'branch';
    out.dir = (src.dir === 'h') ? 'h' : 'v';
    out.children = children.map(c => cleanNode(c, depth + 1, counter));
    const sizes = src.sizes;
    out.sizes = (Array.isArray(sizes) && sizes.length === children.length && sizes.every(x => safeNum(x, 0.001, 100000) !== null))
                ? sizes.map(Number) : null;
  }else{
    out.fill = (src.fill === 'panelV' || src.fill === 'panelH') ? src.fill : 'glass';
    out.opening = null;
    const op = src.opening as Raw | null | undefined;
    if(op && typeof op === 'object'){
      const t = op.type as OpeningType;
      if(['Turn','Tilt','TiltTurn','Door','Sliding','FixSliding'].includes(t)){
        out.opening = { type:t };
        if(['left','right','bottom'].includes(op.hinge as string)) out.opening.hinge = op.hinge as Edge;
      }
    }
    if(src.inner) out.inner = cleanNode(src.inner, depth + 1, counter);
  }
  if(Array.isArray(src.dividers)) out.dividers = src.dividers.filter((x): x is Divider => x === 'cap' || x === 'adapter');
  return out;
}
function cleanElement(e: unknown, project: Project): WinElement | null {
  const src = e as Raw | null;
  if(!src || typeof src !== 'object') return null;
  const type = (src.type === 'sliding' || src.type === 'casement' || src.type === 'sill' || src.type === 'block') ? src.type : null;
  const width = safeNum(src.width, 1, 100000), height = safeNum(src.height, 1, 100000), qty = safeNum(src.qty, 0.001, 100000);
  if(!type || width === null || height === null || qty === null) return null;
  const el: WinElement = { id: S.nextElemId++, type, width, height, qty, color: null, history: [], redo: [] };
  const col = safeText(src.color, 40);
  if(col && /^[A-Za-z0-9_-]+$/.test(col)) el.color = col;     // код каталога (ral9016, oak_golden…)
  const gl = safeText(src.glass, 20);
  if(gl && GLASS_TYPES.some(g => g.code === gl)) el.glass = gl;
  if(typeof src.glassUnit === 'string' && type !== 'sill'){
    const gu = safeText(src.glassUnit, GLASS_UNIT_MAX_LEN);
    if(gu) el.glassUnit = gu;
  }
  if(typeof src.slidingTemplate === 'string' && SLIDING_TEMPLATES[src.slidingTemplate]) el.slidingTemplate = src.slidingTemplate;
  if(src.net === true) el.net = true;
  // подоконник под окном (длина в метрах, ширина полки в см)
  if(src.sill === true && type !== 'sill'){            // у отдельного подоконника своего нет
    const len = safeNum(src.sillLen, 0.001, 100), w = safeNum(src.sillWidth, 1, 200);
    if(len !== null){ el.sill = true; el.sillLen = len; el.sillWidth = (w !== null && SILL_WIDTHS.includes(w)) ? w : 20; }
  }
  try{
    if(type === 'block'){
      if(!Array.isArray(src.parts) || src.parts.length < MIN_BLOCK_PARTS || src.parts.length > MAX_BLOCK_PARTS) return null;
      const counter = { n: 0 };
      const cleanParts: BlockPart[] = [];
      for(let i = 0; i < src.parts.length; i++){
        const rp = src.parts[i] as Raw | null;
        if(!rp || typeof rp !== 'object') return null;
        const pw = safeNum(rp.width, 1, 100000), ph = safeNum(rp.height, 1, 100000);
        if(pw === null || ph === null) return null;
        const root = rp.root ? cleanNode(rp.root, 0, counter) : { nid: S.nextNodeId++, kind: 'leaf' as const, fill: 'glass' as const, opening: null };
        cleanParts.push({
          id: safeText(rp.id, 30, 'p_' + i),
          label: safeText(rp.label, 40, rp.role === 'door' ? 'Дверь' : 'Окно'),
          role: rp.role === 'door' ? 'door' : 'window',
          type: rp.type === 'sliding' ? 'sliding' : 'casement',
          width: Math.round(pw),
          height: Math.round(ph),
          align: rp.align === 'bottom' ? 'bottom' : 'top',
          root
        });
      }
      const rawJoints = Array.isArray(src.joints) ? src.joints : [];
      const cleanJoints: BlockJoint[] = [];
      for(let i = 0; i < cleanParts.length - 1; i++){
        const rj = rawJoints[i] as Raw | null | undefined;
        cleanJoints.push({ type: rj && isJointType(rj.type) ? rj.type : 'straight' });
      }
      el.parts = cleanParts;
      el.joints = cleanJoints;
      const bt = safeText(src.blockTemplate, 40);
      if(bt && /^[A-Za-z0-9_-]+$/.test(bt)) el.blockTemplate = bt;
      syncBlockBounds(el);
    }else if(src.root){
      el.root = cleanNode(src.root, 0, { n:0 });
    }
    calcElement(el, project);                 // расчёт должен пройти без ошибок — иначе элемент не берём
  }catch{ return null; }
  return el;
}
function cleanPrices(src: unknown): PriceSettings {
  const out = clonePriceDefaults();
  const s = src as Partial<PriceSettings> | null;
  if(!s || typeof s !== 'object') return out;
  const n = (v: unknown) => { const x = Number(v); return (isFinite(x) && x >= 0 && x <= 1e9) ? x : 0; };
  (['pvc','alu'] as const).forEach(m => {
    (Object.keys(out.profile[m]) as (keyof PriceSettings['profile']['pvc'])[]).forEach(k => { out.profile[m][k] = n(s.profile && s.profile[m] && s.profile[m][k]); });
    ACTIVE_JOINT_TYPES.forEach(k => { out.connector[m][k] = n(s.connector && s.connector[m] && s.connector[m][k]); });
  });
  (Object.keys(out.accessory) as (keyof PriceSettings['accessory'])[]).forEach(k => { out.accessory[k] = n(s.accessory && s.accessory[k]); });
  (['pvc','alu'] as const).forEach(k => { out.panel[k] = n(s.panel && s.panel[k]); });
  out.glass = n(s.glass);
  if(s.sill && typeof s.sill === 'object') SILL_WIDTHS.forEach(w => { out.sill[w] = n((s.sill as Record<number, unknown>)[w]); });
  out.reinf = n(s.reinf);
  out.net = n(s.net);
  if(s.waste && typeof s.waste === 'object'){
    if(isWasteMode(s.waste.mode)) out.waste.mode = s.waste.mode;
    out.waste.percent = Math.min(100, n(s.waste.percent));
  }
  out.tax = Math.min(100, n(s.tax));
  out.currency = safeText(s.currency, 8, PRICE_DEFAULTS.currency);
  out.decimals = Math.min(4, Math.floor(n(s.decimals)));
  if(s.glassByType && typeof s.glassByType === 'object')
    GLASS_TYPES.forEach(g => { const v = n((s.glassByType as Record<string, unknown>)[g.code]); if(v > 0) out.glassByType[g.code] = v; });
  if(Array.isArray(s.glassUnits)){
    const units: GlassUnit[] = [];
    const seen = new Set<string>();
    for(const item of (s.glassUnits as unknown[]).slice(0, 200)){
      if(!item || typeof item !== 'object') continue;
      const r = item as Raw;
      if(typeof r.name !== 'string') continue;
      const name = safeText(r.name, GLASS_UNIT_MAX_LEN);
      if(!name || seen.has(name)) continue;
      seen.add(name);
      const price = (typeof r.price === 'number' || typeof r.price === 'string') ? n(r.price) : 0;
      units.push({ name, price });
    }
    if(units.length) out.glassUnits = units;
  }
  out.bead = n(s.bead);
  out.seal = n(s.seal);
  if(s.colorPct && typeof s.colorPct === 'object'){
    out.colorPct.colored = Math.min(100, n(s.colorPct.colored));
    out.colorPct.laminated = Math.min(100, n(s.colorPct.laminated));
  }
  if(s.works && typeof s.works === 'object') WORK_KEYS.forEach(k => { out.works[k] = n((s.works as Record<string, unknown>)[k]); });
  return out;
}
const WORK_KEYS: WorkKey[] = ['install', 'dismantle', 'slopes', 'delivery'];
// смета проекта: скидка, аванс, включённые работы — только известные поля и разумные значения
function cleanEstimateFields(src: Raw, project: Project): void {
  const d = src.discount as Raw | undefined;
  if(d && typeof d === 'object' && (d.mode === 'sum' || d.mode === 'pct')){
    const v = safeNum(d.value, 0, d.mode === 'pct' ? 100 : 1e12);
    if(v !== null) project.discount = { mode: d.mode, value: v };
  }
  const adv = safeNum(src.advance, 0, 1e12);
  if(adv !== null && src.advance !== undefined && src.advance !== null) project.advance = adv;
  const w = src.works as Raw | undefined;
  if(w && typeof w === 'object'){
    const on: Partial<Record<WorkKey, boolean>> = {};
    WORK_KEYS.forEach(k => { if(w[k] === true) on[k] = true; });
    if(Object.keys(on).length) project.works = on;
  }
}
function pricesAreUntouched(): boolean {
  const s = S.prices, zero = (o: object) => Object.values(o).every(v => !v);
  return zero(s.profile.pvc) && zero(s.profile.alu)
      && (!s.connector || (zero(s.connector.pvc) && zero(s.connector.alu)))
      && zero(s.accessory) && zero(s.panel) && !s.glass && !s.tax
      && !s.reinf && !s.net && zero(s.glassByType) && !(s.glassUnits && s.glassUnits.length) && !s.bead && !s.seal && zero(s.colorPct) && zero(s.works);
}

export function importProjects(): void { $input('importFile').click(); }
export async function importProjectsFromFile(input: HTMLInputElement): Promise<void> {
  const files = input.files ? Array.from(input.files as ArrayLike<File>) : [];
  input.value = '';                                     // чтобы тот же файл можно было выбрать снова
  if(!files.length) return;
  if(files.length === 1){
    const r = await readAndImport(files[0]);
    showToast(r.error || importMessage(r));
    return;
  }
  // несколько файлов: по очереди, одно общее сообщение
  const total: ImportResult = { added: 0, skipped: 0, dups: 0, notes: [] };
  const failed: string[] = [];
  for(const f of files){
    const r = await readAndImport(f);
    if(r.error){ failed.push((f.name || 'файл') + ' — ' + r.error.replace(/\.$/, '')); continue; }
    total.added += r.added; total.skipped += r.skipped; total.dups += r.dups;
    r.notes.forEach(n => { if(!total.notes.includes(n)) total.notes.push(n); });
  }
  const ok = files.length - failed.length;
  showToast((ok ? importMessage(total) + ' Файлов: ' + ok + '.' : 'Ни один файл не импортирован.')
    + (failed.length ? ' Не прочитаны: ' + failed.join('; ') + '.' : ''), 7000);
}
async function readAndImport(file: File): Promise<ImportResult> {
  if(file.size > 30 * 1024 * 1024) return { added: 0, skipped: 0, dups: 0, notes: [], error: 'Файл слишком большой' };
  let text: string;
  try{ text = await file.text(); }catch(err){ console.error(err); return { added: 0, skipped: 0, dups: 0, notes: [], error: 'Не удалось прочитать файл' }; }
  return importBackupData(text);
}

interface ImportResult { added: number; skipped: number; dups: number; notes: string[]; error?: string; }
function importMessage(r: ImportResult): string {
  return 'Импортировано проектов: ' + r.added + (r.skipped ? ' (пропущено элементов: ' + r.skipped + ')' : '')
    + (r.dups ? ', уже были: ' + r.dups : '') + '.' + r.notes.map(n => ' ' + n).join('');
}
/** Импорт содержимого файла копии с сообщением (копия из папки, один файл). */
async function importBackupText(text: string): Promise<void> {
  const r = await importBackupData(text);
  showToast(r.error || importMessage(r), r.error && r.error.length > 60 ? 6000 : undefined);
}
/** Разбор и импорт файла копии без сообщений: что добавлено или почему нет. */
async function importBackupData(text: string): Promise<ImportResult> {
  const fail = (error: string): ImportResult => ({ added: 0, skipped: 0, dups: 0, notes: [], error });
  try{
    if(text.length > 30 * 1024 * 1024) return fail('Файл слишком большой');
    const data = JSON.parse(text) as Raw | null;
    if(!data || data.format !== BACKUP_FORMAT || !Array.isArray(data.projects)) return fail('Это не файл резервной копии проектов');

    const before = { projects: S.projects, nextId: S.nextId, nextElemId: S.nextElemId, nextNodeId: S.nextNodeId };   // для отката
    const used = new Set(S.projects.map(p => Number(p.number)));
    const have = new Set(S.projects.map(projectFingerprint));   // повторный импорт той же копии не дублирует проекты
    let added = 0, skipped = 0, dups = 0;
    const fresh: Project[] = [];
    const overLimit = Math.max(0, (data.projects as unknown[]).length - IMPORT_MAX_PROJECTS);
    (data.projects as unknown[]).slice(0, IMPORT_MAX_PROJECTS).forEach(raw => {
      const src = raw as Raw | null;
      if(!src || typeof src !== 'object') return;
      let number = Number(src.number);
      if(!(Number.isInteger(number) && number > 0 && number < 1e9) || used.has(number)) number = Math.max(0, ...used) + 1;
      used.add(number);
      const project: Project = {
        id: S.nextId++, number,
        name: safeText(src.name, 200, 'Проект ' + number),
        date: safeText(src.date, 40, ''),
        type: (src.type === 'alu') ? 'alu' : 'pvc',
        phone: safeText(src.phone, 60), address: safeText(src.address, 200), description: safeText(src.description, 1000),
        elements: []
      };
      const dc = safeText(src.defaultColor, 40);
      if(dc) project.defaultColor = dc;
      const dg = safeText(src.defaultGlass, 40);
      if(dg && GLASS_TYPES.some(g => g.code === dg)) project.defaultGlass = dg;
      if(typeof src.defaultGlassUnit === 'string'){
        const dgu = safeText(src.defaultGlassUnit, GLASS_UNIT_MAX_LEN);
        if(dgu) project.defaultGlassUnit = dgu;
      }
      cleanEstimateFields(src, project);
      (Array.isArray(src.elements) ? src.elements.slice(0, IMPORT_MAX_ELEMENTS) : []).forEach(e => {
        const el = cleanElement(e, project);
        if(el) project.elements.push(el); else skipped++;
      });
      const fp = projectFingerprint(project);
      if(have.has(fp)){ dups++; return; }
      have.add(fp);
      fresh.push(project);
      added++;
    });
    if(added === 0 && !dups) return fail('В файле нет проектов');
    S.projects = fresh.concat(S.projects);               // импортированные — сверху
    // сначала проекты: не сохранились (память заполнена) — возвращаем всё как было, цены и склад не трогаем
    if(!saveProjects(true)){
      Object.assign(S, before);
      rerenderList();
      return fail('Проекты не сохранены: память телефона заполнена. Удалите старые проекты и повторите импорт.');
    }
    const notes: string[] = [];
    if(data.priceSettings && pricesAreUntouched()){
      S.prices = cleanPrices(data.priceSettings);
      persistPriceSettings();
      notes.push('Цены загружены.');
    }
    // отключённые цвета — только если на этом устройстве ничего ещё не отключали
    if(Array.isArray(data.catalogOff) && S.catalogOff.size === 0){
      const off = data.catalogOff.filter((x): x is string => typeof x === 'string').slice(0, 2000);
      if(off.length){ S.catalogOff = new Set(off); catalogSaveOff(); }
    }
    // склад — только если на этом устройстве он ещё пуст
    const whData = data.warehouse as Raw | undefined;
    if(whData && typeof whData === 'object' && Array.isArray(whData.remnants) && S.warehouseRemnants.length === 0){
      const kerf = Number(whData.kerfThickness) > 0 ? Number(whData.kerfThickness) : 5;
      const cleanRemnants = (whData.remnants as unknown[]).slice(0, 2000).flatMap(raw => {
        const r = raw as Raw | null;
        if(!r || typeof r !== 'object') return [];
        const color = safeText(r.color, 60) || WH_NO_COLOR;
        const lengthMm = safeNum(r.lengthMm, 1, 100000), qty = safeNum(r.qty, 1, 100000);
        if(lengthMm === null || qty === null) return [];
        return [whNormalizeRemnant({ id: S.whNextId++, material: r.material === 'alu' ? 'alu' : 'pvc', role: String(r.role || ''), color,
                                     lengthMm: Math.round(lengthMm), qty: Math.round(qty) })];
      });
      if(cleanRemnants.length){
        S.warehouseRemnants = cleanRemnants;
        wh.matcher = new WarehouseMatcher(kerf);
        saveWarehouse();
        notes.push('Склад загружен.');
      }
    }
    // настройки раскроя — только если ещё не менялись
    if(data.cuttingSettings && typeof data.cuttingSettings === 'object' && cuttingSettingsAreUntouched()){
      S.cutting = normalizeCuttingSettings(data.cuttingSettings);
      saveCuttingSettings(S.cutting);
      notes.push('Настройки раскроя загружены.');
    }
    // свои заготовки окон — проверяем тем же cleanElement, без повторов
    if(Array.isArray(data.templates)){
      const tmpProj: Project = { id: 0, name: '', date: '', type: 'pvc', elements: [] };
      const tr = importMyTemplates(data.templates, rawEl => {
        const src = rawEl as Raw | null;
        if(!src || typeof src !== 'object' || src.type === 'sill') return null;
        const col = typeof src.color === 'string' ? src.color : '';
        tmpProj.type = (col && COLOR_OPTIONS.alu.some(c => c.code === col) && !COLOR_OPTIONS.pvc.some(c => c.code === col)) ? 'alu' : 'pvc';
        return cleanElement(src, tmpProj);
      });
      if(tr.added > 0) notes.push('Заготовок загружено: ' + tr.added + '.');
    }
    rerenderList();
    if(await adoptBackupCode(data.licenseCode)) notes.push('Активация восстановлена.');
    if(overLimit) notes.push('Пропущено проектов сверх ' + IMPORT_MAX_PROJECTS + ': ' + overLimit + '.');
    return { added, skipped, dups, notes };
  }catch(err){
    console.error(err);
    return fail('Не удалось прочитать файл');
  }
}
