// Экран готовых схем окон («Новое окно»), добавление в один клик, полоска размеров, свои заготовки («Мои»).
import type { Project, TreeNode, WinElement } from '../types.ts';
import { $, $input, escapeHtml, isOpen, showToast, vibrate } from '../ui/dom.ts';
import { openConfirm } from '../ui/dialogs.ts';
import { colorsForProject, findColor, projectMat } from '../data/colors.ts';
import { GLASS_NEW_DEFAULT, findGlass } from '../data/glass.ts';
import {
  buildTemplateElement, findPresetTemplate, templatesForTab, typicalSizesForTemplate
} from '../data/templates.ts';
import { BLOCK_TEMPLATES, buildBlockElement, findBlockTemplate } from '../data/blockTemplates.ts';
import { JOINT_META, createBlankBlock, isBlockElement, jointLengthMm, syncBlockBounds } from '../model/block.ts';
import { fmtNum } from '../model/pricing.ts';
type TemplateTab = 'popular' | 'all' | 'blocks' | 'sliding' | 'mine';
import {
  MAX_SIZES_PER_SCHEME, MAX_TEMPLATE_NAME_LEN, deleteMyTemplate, getLastSchemeSize, getMyTemplate, getSchemeSizes,
  listMyTemplates, rememberSchemeSize, renameMyTemplate, sanitizeTemplateName, saveMyTemplate
} from '../model/templateStore.ts';
import { ensureRoot, renumberElement, renumberTree } from '../model/tree.ts';
import { parseMm } from '../model/layout.ts';
import { sizeLimitError } from '../model/sizeLimit.ts';
import { INVALID_ELEMENT_MSG, beginChange, finishChange, isElementValid, restoreSnapshot } from '../model/history.ts';
import { setElementSize } from '../model/dims.ts';
import { currentElement, getCurrentProject, saveProjects } from '../storage.ts';
import { createProjectElement, openElementForm } from './elementForm.ts';
import { closeElementView, openElementView, renderElementView } from './elementView.ts';
import { elementThumbSvg, renderCanvas } from './projects.ts';

const VALID_TABS: TemplateTab[] = ['popular', 'all', 'blocks', 'sliding', 'mine'];
let currentTab: TemplateTab = 'popular';

// Кэш миниатюр SVG и готового HTML вкладок (51 схема строится один раз на открытие вкладки)
const svgCache = new Map<string, string>();
const tabHtmlCache = new Map<string, string>();
let lastTabBuildMs = 0;

interface ActiveSizeBar {
  elemId: number;
  schemeId: string;
  defaultSize: [number, number];
  isDoor: boolean;
  tab: TemplateTab;
  chips: [number, number][];
}
let activeBar: ActiveSizeBar | null = null;

// Состояние диалога сохранения/переименования и меню долгого нажатия «Мои»
let nameDialogMode: { kind: 'save' } | { kind: 'rename'; id: string } | null = null;
let mineMenuId: string | null = null;
let pressTimer: ReturnType<typeof setTimeout> | null = null;
let pressStart: { x: number; y: number } | null = null;
let pressFired = false;
let pointerDown = false;
let guard = false;
let guardUntil = 0;
const menuBlocked = () => guard || Date.now() < guardUntil;
const armGuard = () => { if(pointerDown) guard = true; else guardUntil = Date.now() + 350; };

export const getLastTabBuildMs = (): number => lastTabBuildMs;
export function resetTemplateCaches(): void {
  svgCache.clear();
  tabHtmlCache.clear();
  activeBar = null;
  currentTab = 'popular';
  nameDialogMode = null;
  mineMenuId = null;
  lastTabBuildMs = 0;
}

const fmtDim = (w: number, h: number): string => `${Math.round(w)} × ${Math.round(h)}`;

// Цвет, стекло и стеклопакет для новой схемы — как в форме элемента
function resolvePresetStyle(project: Project): { color: string | null; glass: string; glassUnit: string } {
  const glass = findGlass(project.defaultGlass || GLASS_NEW_DEFAULT).code;
  const glassUnit = (project.defaultGlassUnit || '').trim();
  const defCol = project.defaultColor && findColor(project, project.defaultColor) ? project.defaultColor : null;
  const color = defCol || (colorsForProject(project)[0]?.code ?? null);
  return { color, glass, glassUnit };
}

// Для «Мои»: цвет из заготовки, если доступен в материале проекта, иначе цвет по умолчанию проекта
function resolveMineColor(project: Project, savedColor: string | null | undefined): string | null {
  if(savedColor && findColor(project, savedColor)) return savedColor;
  if(project.defaultColor && findColor(project, project.defaultColor)) return project.defaultColor;
  return colorsForProject(project)[0]?.code ?? null;
}

function updateTabButtons(): void {
  document.querySelectorAll<HTMLElement>('#templateScreen .tpl-tab').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === currentTab);
  });
}

function presetSvg(tplId: string, project: Project, w: number, h: number, color: string | null, glass: string): string {
  const key = `${tplId}|${w}x${h}|${projectMat(project)}|${color || ''}|${glass}`;
  let svg = svgCache.get(key);
  if(!svg){
    const tpl = findPresetTemplate(tplId);
    if(!tpl) return '';
    const sample = buildTemplateElement(tpl, w, h, { color, glass });
    svg = elementThumbSvg(sample, project, 'Tpl_' + tplId);
    svgCache.set(key, svg);
  }
  return svg;
}

function blockPresetSvg(tplId: string, project: Project, color: string | null, glass: string): { svg: string; w: number; h: number; jointM: number; jointBadge: string } {
  const tpl = findBlockTemplate(tplId);
  if(!tpl) return { svg: '', w: 0, h: 0, jointM: 0, jointBadge: '' };
  const sample = buildBlockElement(tpl, { color, glass });
  const key = `blk|${tplId}|${projectMat(project)}|${color || ''}|${glass}`;
  let svg = svgCache.get(key);
  if(!svg){
    svg = elementThumbSvg(sample, project, 'TplBlk_' + tplId);
    svgCache.set(key, svg);
  }
  const { W, H } = syncBlockBounds(sample);
  const parts = sample.parts || [], joints = sample.joints || [];
  let jMm = 0;
  let badge = '180°';
  for(let i = 0; i < parts.length - 1; i++){
    const jt = joints[i];
    jMm += jointLengthMm(parts[i], parts[i + 1], jt, H);
    if(jt && jt.type !== 'straight' && jt.type !== 'none') badge = JOINT_META[jt.type].badge;
  }
  return { svg, w: W, h: H, jointM: jMm / 1000, jointBadge: badge };
}

function renderTemplateTab(): void {
  const body = $('templateBody');
  const project = getCurrentProject();
  if(!project){
    body.innerHTML = '<div class="tpl-empty">Сначала откройте проект.</div>';
    return;
  }
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const style = resolvePresetStyle(project);
  if(currentTab === 'mine'){
    const mine = listMyTemplates();
    if(!mine.length){
      body.innerHTML = '<div class="tpl-empty">Пока нет своих заготовок.<br>Откройте нужное окно и нажмите «⋮» → «Сохранить как заготовку».</div>';
    }else{
      body.innerHTML = `<div class="tpl-grid">` + mine.map((item, idx) => {
        const clone = JSON.parse(JSON.stringify(item.el)) as WinElement;
        clone.color = resolveMineColor(project, clone.color);
        clone.glass = findGlass(clone.glass).code;
        if(isBlockElement(clone)) syncBlockBounds(clone);
        const [w, h] = isBlockElement(clone)
          ? [Math.round(Number(clone.width) || 0), Math.round(Number(clone.height) || 0)]
          : getLastSchemeSize(item.id, [Math.round(parseMm(item.el.width) || 0), Math.round(parseMm(item.el.height) || 0)]);
        if(!isBlockElement(clone)){ clone.width = w; clone.height = h; }
        const svg = elementThumbSvg(clone, project, 'TplMine_' + idx);
        return `<button class="tpl-card" data-tpl="${escapeHtml(item.id)}"><span class="tpl-pic">${svg}</span><span class="tpl-name">${escapeHtml(item.name)}</span><span class="tpl-size">${fmtDim(w, h)}</span></button>`;
      }).join('') + `</div>`;
    }
    lastTabBuildMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    return;
  }

  if(currentTab === 'blocks'){
    const cacheKey = `blocks|${projectMat(project)}|${style.color || ''}|${style.glass}`;
    let html = tabHtmlCache.get(cacheKey);
    if(!html){
      html = `<div class="tpl-blocks-intro">
          <button type="button" class="tpl-blank-block-btn" data-tpl="__blank_block__">
            <span class="tpl-blank-ico">+</span>
            <span class="tpl-blank-copy">
              <b>Собрать блок с нуля</b>
              <small>Пустые рамы · свои размеры, створки и соединители</small>
            </span>
          </button>
        </div>
        <div class="tpl-grid tpl-grid-blocks">` + BLOCK_TEMPLATES.map(tpl => {
        const info = blockPresetSvg(tpl.id, project, style.color, style.glass);
        const isCorner = info.jointBadge !== '180°';
        const jChip = info.jointM > 0
          ? `<span class="tpl-joint-pill${isCorner ? ' corner' : ''}">${isCorner ? escapeHtml(info.jointBadge) + ' · ' : '| '}${fmtNum(info.jointM, 1)} м</span>`
          : '';
        return `<button class="tpl-card tpl-block-card" data-tpl="${escapeHtml(tpl.id)}">
          <span class="tpl-pic tpl-block-pic">${info.svg}</span>
          <span class="tpl-block-title">${escapeHtml(tpl.name)}</span>
          <span class="tpl-block-sub">${escapeHtml(tpl.subtitle)}</span>
          <span class="tpl-block-foot"><span class="tpl-size">${fmtDim(info.w, info.h)}</span>${jChip}</span>
        </button>`;
      }).join('') + `</div>`;
      tabHtmlCache.set(cacheKey, html);
    }
    body.innerHTML = html;
    lastTabBuildMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    return;
  }

  const cacheKey = `${currentTab}|${projectMat(project)}|${style.color || ''}|${style.glass}`;
  let html = tabHtmlCache.get(cacheKey);
  if(!html){
    const list = templatesForTab(currentTab);
    const showName = currentTab === 'popular';
    html = `<div class="tpl-grid">` + list.map(tpl => {
      const [w, h] = getLastSchemeSize(tpl.id, [tpl.w, tpl.h]);
      const svg = presetSvg(tpl.id, project, w, h, style.color, style.glass);
      return `<button class="tpl-card" data-tpl="${escapeHtml(tpl.id)}"><span class="tpl-pic">${svg}</span>${showName ? `<span class="tpl-name">${escapeHtml(tpl.name)}</span>` : ''}<span class="tpl-size">${fmtDim(w, h)}</span></button>`;
    }).join('') + `</div>`;
    tabHtmlCache.set(cacheKey, html);
  }
  body.innerHTML = html;
  lastTabBuildMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
}

export function openTemplateScreen(): void {
  if(!getCurrentProject()) return;
  currentTab = 'popular';
  updateTabButtons();
  renderTemplateTab();
  const body = document.getElementById('templateBody');
  if(body) body.scrollTop = 0;
  $('templateScreen').classList.add('open');
}

export function closeTemplateScreen(): void {
  $('templateScreen').classList.remove('open');
}

export function openManualFromTemplates(): void {
  closeTemplateScreen();
  openElementForm();
}

export function setTemplateTab(tab: TemplateTab): void {
  if(!VALID_TABS.includes(tab)) return;
  currentTab = tab;
  updateTabButtons();
  renderTemplateTab();
  const body = document.getElementById('templateBody');
  if(body) body.scrollTop = 0;
}

// Сбор до 4 частых размеров: сначала последние размеры мастера, потом типовые, без повторов
function buildSizeChips(schemeId: string, defaultSize: [number, number], isDoor: boolean, tab: TemplateTab): [number, number][] {
  const seen = new Set<string>();
  const out: [number, number][] = [];
  const push = (w: number, h: number) => {
    const rw = Math.round(w), rh = Math.round(h);
    if(!(rw > 0 && rh > 0)) return;
    const k = `${rw}x${rh}`;
    if(seen.has(k) || out.length >= MAX_SIZES_PER_SCHEME) return;
    seen.add(k);
    out.push([rw, rh]);
  };
  for(const [w, h] of getSchemeSizes(schemeId)) push(w, h);
  const baseTab = tab === 'blocks' ? 'popular' : tab;
  for(const [w, h] of typicalSizesForTemplate({ tab: baseTab, w: defaultSize[0], h: defaultSize[1], isDoor })) push(w, h);
  return out;
}

function renderSizeBar(e: WinElement): void {
  const bar = $('tplSizeBar');
  if(!activeBar){
    bar.classList.remove('open');
    return;
  }
  const curW = Math.round(parseMm(e.width) || activeBar.defaultSize[0]);
  const curH = Math.round(parseMm(e.height) || activeBar.defaultSize[1]);
  activeBar.chips = buildSizeChips(activeBar.schemeId, activeBar.defaultSize, activeBar.isDoor, activeBar.tab);
  const curEl = bar.querySelector('.tpl-cur');
  if(curEl) curEl.textContent = fmtDim(curW, curH);
  const sizesEl = bar.querySelector('.tpl-sizes');
  if(sizesEl){
    sizesEl.innerHTML = activeBar.chips.map(([w, h], i) => {
      const act = (w === curW && h === curH) ? ' active' : '';
      return `<button class="tpl-chip${act}" data-chip-idx="${i}">${fmtDim(w, h)}</button>`;
    }).join('');
  }
  bar.classList.add('open');
}

function showTemplateSizeBar(e: WinElement, schemeId: string, defaultSize: [number, number], isDoor: boolean, tab: TemplateTab): void {
  activeBar = { elemId: e.id, schemeId, defaultSize, isDoor, tab, chips: [] };
  renderElementView();         // рисует и полоску: масштаб схемы — с её учётом
}

/** Перерисовка экрана элемента: полоска показывает размер после «Отменить» и пропадает, если открыто другое окно или элемент стал блоком. */
export function syncTemplateSizeBar(): void {
  if(!activeBar) return;
  const e = currentElement();
  if(!e || e.id !== activeBar.elemId || isBlockElement(e)){ hideTemplateSizeBar(); return; }
  renderSizeBar(e);
}

/** «×»: полоска убрана — схема снова занимает всю высоту. */
export function closeTemplateSizeBar(): void {
  hideTemplateSizeBar();
  renderElementView();
}

export function hideTemplateSizeBar(): void {
  activeBar = null;
  const bar = document.getElementById('tplSizeBar');
  if(bar) bar.classList.remove('open');
}

export function pickTemplate(tplId: string): void {
  const project = getCurrentProject();
  if(!project) return;

  if(tplId === '__blank_block__'){
    const style = resolvePresetStyle(project);
    const { parts, joints } = createBlankBlock(2000, 1400);
    const created = createProjectElement(project, {
      type: 'block',
      width: 2000,
      height: 1400,
      qty: 1,
      color: style.color,
      glass: style.glass,
      glassUnit: style.glassUnit || undefined,
      parts,
      joints
    });
    renumberElement(created);
    saveProjects();
    renderCanvas();
    closeTemplateScreen();
    openElementView(created.id);
    return;
  }

  const blockPreset = findBlockTemplate(tplId);
  if(blockPreset){
    const style = resolvePresetStyle(project);
    const sample = buildBlockElement(blockPreset, style);
    if(!isElementValid(sample, project)){
      showToast(INVALID_ELEMENT_MSG);
      return;
    }
    const created = createProjectElement(project, {
      type: 'block',
      width: Number(sample.width) || 2000,
      height: Number(sample.height) || 2200,
      qty: 1,
      color: style.color,
      glass: style.glass,
      glassUnit: style.glassUnit,
      parts: sample.parts,
      joints: sample.joints,
      blockTemplate: blockPreset.id
    });
    saveProjects();
    renderCanvas();
    closeTemplateScreen();
    openElementView(created.id);
    return;
  }

  const preset = findPresetTemplate(tplId);
  if(preset){
    const style = resolvePresetStyle(project);
    let [w, h] = getLastSchemeSize(preset.id, [preset.w, preset.h]);
    let sample = buildTemplateElement(preset, w, h, style);
    if(sizeLimitError(w, h) || !isElementValid(sample, project)){
      w = preset.w; h = preset.h;
      sample = buildTemplateElement(preset, w, h, style);
      if(sizeLimitError(w, h) || !isElementValid(sample, project)){
        showToast(INVALID_ELEMENT_MSG);
        return;
      }
    }
    renumberTree(sample.root);
    const created = createProjectElement(project, {
      type: sample.type, width: w, height: h, qty: 1,
      color: style.color, glass: style.glass, glassUnit: style.glassUnit,
      root: sample.root, slidingTemplate: sample.slidingTemplate || null
    });
    saveProjects();
    renderCanvas();
    closeTemplateScreen();
    openElementView(created.id);
    showTemplateSizeBar(created, preset.id, [preset.w, preset.h], !!preset.isDoor, preset.tab);
    return;
  }

  const saved = getMyTemplate(tplId);
  if(!saved) return;
  const src = JSON.parse(JSON.stringify(saved.el)) as WinElement;
  const color = resolveMineColor(project, src.color);
  const glass = findGlass(src.glass).code;
  const glassUnit = src.type === 'sill' ? '' : (src.glassUnit || '').trim();
  if(isBlockElement(src)){
    syncBlockBounds(src);
    renumberElement(src);
    const created = createProjectElement(project, {
      type: 'block',
      width: Number(src.width) || 2000,
      height: Number(src.height) || 2200,
      qty: 1,
      color, glass, glassUnit,
      sill: !!src.sill, sillLen: src.sillLen || 0, sillWidth: src.sillWidth || 0,
      net: !!src.net,
      parts: src.parts,
      joints: src.joints,
      blockTemplate: src.blockTemplate
    });
    saveProjects();
    renderCanvas();
    closeTemplateScreen();
    openElementView(created.id);
    return;
  }
  const defW = Math.round(parseMm(src.width) || 1300);
  const defH = Math.round(parseMm(src.height) || 1400);
  let [w, h] = getLastSchemeSize(saved.id, [defW, defH]);
  const rootCopy = src.root ? JSON.parse(JSON.stringify(src.root)) as TreeNode : null;
  if(rootCopy) renumberTree(rootCopy);

  const probe: WinElement = {
    id: 0, type: src.type, width: w, height: h, qty: 1, color, glass,
    root: rootCopy, slidingTemplate: src.slidingTemplate || null, history: [], redo: []
  };
  if(sizeLimitError(w, h) || !isElementValid(probe, project)){
    w = defW; h = defH;
    probe.width = w; probe.height = h;
    if(sizeLimitError(w, h) || !isElementValid(probe, project)){
      showToast(INVALID_ELEMENT_MSG);
      return;
    }
  }
  const created = createProjectElement(project, {
    type: src.type, width: w, height: h, qty: 1,
    color, glass, glassUnit,
    sill: !!src.sill, sillLen: src.sillLen || 0, sillWidth: src.sillWidth || 0,
    net: !!src.net,
    root: rootCopy, slidingTemplate: src.slidingTemplate || null
  });
  saveProjects();
  renderCanvas();
  closeTemplateScreen();
  openElementView(created.id);
  showTemplateSizeBar(created, saved.id, [defW, defH], false, 'mine');
}

export function applyTemplateSize(w: number, h: number): void {
  const bar = activeBar;
  const e = currentElement();
  if(!bar || !e || e.id !== bar.elemId) return;
  const tooBig = sizeLimitError(w, h);
  if(tooBig){ showToast(tooBig, 4000); return; }
  ensureRoot(e);
  const tok = beginChange(e);
  let ok = true;
  for(const [which, v] of [['width', w], ['height', h]] as const){
    if(parseMm(e[which]) === v) continue;
    if(!setElementSize(e, which, v)){ ok = false; break; }
  }
  if(!ok){
    restoreSnapshot(e, tok.snap);
    return;
  }
  if(!finishChange(e, tok)) return;
  rememberSchemeSize(bar.schemeId, w, h);
  tabHtmlCache.clear();
  renderElementView();
  renderCanvas();
}

export function removeTemplateElement(): void {
  const bar = activeBar;
  const project = getCurrentProject();
  if(!bar || !project) return;
  const idx = project.elements.findIndex(el => el.id === bar.elemId);
  hideTemplateSizeBar();
  if(idx === -1) return;
  project.elements.splice(idx, 1);
  saveProjects();
  closeElementView();
  renderCanvas();
  showToast('Элемент убран');
}

/** Вызывается из elementView.saveDimension(): запоминает размер схемы, пока открыта полоска. */
export function onElementSizeEdited(e: WinElement): void {
  if(!activeBar || e.id !== activeBar.elemId) return;
  const w = parseMm(e.width), h = parseMm(e.height);
  if(w > 0 && h > 0){
    rememberSchemeSize(activeBar.schemeId, Math.round(w), Math.round(h));
    tabHtmlCache.clear();
    renderSizeBar(e);
  }
}

// ===== «Мои»: сохранить, переименовать, удалить =====
export function openSaveAsTemplate(): void {
  const backdrop = document.getElementById('elementMenuBackdrop');
  if(backdrop) backdrop.classList.remove('open');
  const e = currentElement();
  if(!e || e.type === 'sill') return;
  const defName = fmtDim(parseMm(e.width) || 0, parseMm(e.height) || 0);
  nameDialogMode = { kind: 'save' };
  $('tplNameTitle').textContent = 'Сохранить как заготовку';
  const inp = $input('tplNameInput');
  inp.value = defName;
  inp.placeholder = defName;
  inp.maxLength = MAX_TEMPLATE_NAME_LEN;
  $('tplNameBackdrop').classList.add('open');
  setTimeout(() => inp.select(), 60);
}

export function openRenameTemplate(id: string): void {
  const item = getMyTemplate(id);
  if(!item) return;
  nameDialogMode = { kind: 'rename', id };
  $('tplNameTitle').textContent = 'Переименовать заготовку';
  const inp = $input('tplNameInput');
  inp.value = item.name;
  inp.placeholder = fmtDim(parseMm(item.el.width) || 0, parseMm(item.el.height) || 0);
  inp.maxLength = MAX_TEMPLATE_NAME_LEN;
  $('tplNameBackdrop').classList.add('open');
  setTimeout(() => inp.select(), 60);
}

export function closeTemplateNameDialog(): void {
  $('tplNameBackdrop').classList.remove('open');
  nameDialogMode = null;
}

export function saveTemplateNameDialog(): void {
  const mode = nameDialogMode;
  if(!mode){ closeTemplateNameDialog(); return; }
  const rawName = $input('tplNameInput').value;
  if(mode.kind === 'save'){
    const e = currentElement();
    if(!e || e.type === 'sill'){ closeTemplateNameDialog(); return; }
    const defName = fmtDim(parseMm(e.width) || 0, parseMm(e.height) || 0);
    const res = saveMyTemplate(sanitizeTemplateName(rawName, defName), e);
    closeTemplateNameDialog();
    if(!res.ok){ showToast(res.error, 4000); return; }
    showToast('Сохранено в «Мои»');
    if(isOpen('templateScreen') && currentTab === 'mine') renderTemplateTab();
    return;
  }
  const item = getMyTemplate(mode.id);
  if(item){
    const defName = fmtDim(parseMm(item.el.width) || 0, parseMm(item.el.height) || 0);
    renameMyTemplate(mode.id, sanitizeTemplateName(rawName, defName));
    showToast('Название обновлено');
  }
  closeTemplateNameDialog();
  if(isOpen('templateScreen') && currentTab === 'mine') renderTemplateTab();
}

export function openMineMenu(id: string): void {
  if(!getMyTemplate(id)) return;
  mineMenuId = id;
  armGuard();
  $('tplMineMenuBackdrop').classList.add('open');
  vibrate(12);
}

export function closeMineMenu(): void {
  mineMenuId = null;
  $('tplMineMenuBackdrop').classList.remove('open');
}

export function mineMenuBackdropClick(ev: Event): void {
  if(ev.target !== ev.currentTarget || menuBlocked()) return;
  closeMineMenu();
}

export function mineMenuAction(action: 'rename' | 'delete'): void {
  if(menuBlocked()) return;
  const id = mineMenuId;
  closeMineMenu();
  if(!id) return;
  const item = getMyTemplate(id);
  if(!item) return;
  if(action === 'rename'){
    openRenameTemplate(id);
    return;
  }
  openConfirm('Удалить заготовку «' + item.name + '»?', () => {
    deleteMyTemplate(id);
    if(isOpen('templateScreen') && currentTab === 'mine') renderTemplateTab();
    showToast('Заготовка удалена');
  });
}

// ===== Инициализация делегированных обработчиков =====
export function initTemplates(): void {
  const tabs = document.querySelector('#templateScreen .tpl-tabs');
  if(tabs){
    tabs.addEventListener('click', ev => {
      const btn = (ev.target instanceof Element) ? ev.target.closest<HTMLElement>('.tpl-tab') : null;
      const tab = btn?.dataset.tab as TemplateTab | undefined;
      if(tab) setTemplateTab(tab);
    });
  }

  const body = $('templateBody');
  const cancelPress = () => { if(pressTimer) clearTimeout(pressTimer); pressTimer = null; pressStart = null; };
  const cardOf = (t: EventTarget | null) => (t instanceof Element) ? t.closest<HTMLElement>('[data-tpl]') : null;

  body.addEventListener('pointerdown', ev => {
    pressFired = false;
    if(currentTab !== 'mine') return;
    if(ev.pointerType === 'mouse' && ev.button !== 0) return;
    const card = cardOf(ev.target);
    const id = card?.dataset.tpl;
    if(!id) return;
    cancelPress();
    pressStart = { x: ev.clientX, y: ev.clientY };
    pressTimer = setTimeout(() => { pressTimer = null; pressFired = true; openMineMenu(id); }, 500);
  });
  body.addEventListener('pointermove', ev => {
    if(!pressStart) return;
    if(Math.abs(ev.clientX - pressStart.x) > 10 || Math.abs(ev.clientY - pressStart.y) > 10) cancelPress();
  });
  body.addEventListener('click', ev => {
    if(pressFired){ ev.stopPropagation(); ev.preventDefault(); return; }
    const card = cardOf(ev.target);
    const id = card?.dataset.tpl;
    if(id) pickTemplate(id);
  });
  body.addEventListener('contextmenu', ev => {
    if(currentTab !== 'mine') return;
    const card = cardOf(ev.target);
    const id = card?.dataset.tpl;
    if(!id) return;
    ev.preventDefault();
    pressFired = true;
    openMineMenu(id);
  });

  const bar = $('tplSizeBar');
  bar.addEventListener('click', ev => {
    const chip = (ev.target instanceof Element) ? ev.target.closest<HTMLElement>('.tpl-chip') : null;
    if(!chip || !activeBar) return;
    const idx = parseInt(chip.dataset.chipIdx || '', 10);
    const sz = activeBar.chips[idx];
    if(sz) applyTemplateSize(sz[0], sz[1]);
  });

  $input('tplNameInput').addEventListener('keydown', ev => {
    if(ev.key === 'Enter'){ saveTemplateNameDialog(); ev.preventDefault(); }
  });

  document.addEventListener('pointerdown', () => { pointerDown = true; }, true);
  (['pointerup', 'pointercancel'] as const).forEach(type => document.addEventListener(type, () => {
    pointerDown = false;
    if(guard){ guard = false; guardUntil = Date.now() + 350; }
    cancelPress();
    if(pressFired) setTimeout(() => { pressFired = false; }, 400);
  }));
}
