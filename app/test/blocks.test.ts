// Блоки из нескольких рам и линейные соединители: геометрия, смета, раскрой, шаблоны, бэкапы, SVG.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, installStorage } from './helpers.ts';
installStorage();
const dom = installDom();
const { S } = await import('../src/state.ts');
const { BLOCK_TEMPLATES, buildBlockElement, findBlockTemplate } = await import('../src/data/blockTemplates.ts');
const {
  MAX_BLOCK_PARTS, MIN_BLOCK_PARTS, addBlockPart, addBlockPartAt, blockDefaultSillLenMm, computeBlockLayout,
  convertWindowToBlock, createBlankBlock, findNodeInBlock, isBlockElement, jointLengthMm, jointOverlap,
  removeBlockPart, setBlockJointType, toggleBlockPartAlign, unwrapBlockToWindow, updateBlockPartSize
} = await import('../src/model/block.ts');
const { setBlockNodeSizeSynced } = await import('../src/model/dims.ts');
const { calcElement, calcProject, clonePriceDefaults, elementGeometry } = await import('../src/model/pricing.ts');
const { beginChange, finishChange, isElementValid, restoreSnapshot, snapshotElement } = await import('../src/model/history.ts');
const { maxElementNodeId, renumberElement } = await import('../src/model/tree.ts');
const { extractCuttingGroups, loadCuttingSettings } = await import('../src/features/cutting.ts');
const { collectPanes } = await import('../src/features/glassList.ts');
const { importProjectsFromFile } = await import('../src/features/backup.ts');
const { listMyTemplates, resetTemplateStoreCache, saveMyTemplate, templateFingerprint } = await import('../src/model/templateStore.ts');
const { withoutHistory } = await import('../src/storage.ts');
const { buildBlockSvg } = await import('../src/render/blockSvg.ts');
const { blockDrawingSvg } = await import('../src/render/drawingSvg.ts');
import type { Project, TreeNode, WinElement } from '../src/types.ts';
console.error = () => {};

function collectNids(node: TreeNode | null | undefined, out: number[] = []): number[] {
  if(!node) return out;
  out.push(node.nid);
  if(node.kind === 'branch' && node.children) node.children.forEach(c => collectNids(c, out));
  if(node.inner) collectNids(node.inner, out);
  return out;
}

const makeProject = (elements: WinElement[], type: 'pvc' | 'alu' = 'pvc', color: string | null = null): Project => ({
  id: 1, number: 1, name: 'Балкон', date: '28 дек', type, color, elements
});

function makePrices() {
  const p = clonePriceDefaults();
  p.profile.pvc = { frame: 1000, mullion: 800, wSash: 900, dSash: 1200, slidFrame: 1100, slidSash: 950 };
  p.profile.alu = { frame: 1500, mullion: 1200, wSash: 1400, dSash: 1700, slidFrame: 1600, slidSash: 1300 };
  p.connector.pvc = { straight: 500, corner90: 900, bay135: 1100 };
  p.connector.alu = { straight: 750, corner90: 1350, bay135: 1650 };
  p.glass = 600;
  p.accessory.Turn = 3000;
  p.accessory.TiltTurn = 4500;
  p.colorPct = { colored: 15, laminated: 25 };
  p.tax = 10;
  return p;
}

beforeEach(() => {
  installStorage();
  S.projects = []; S.nextId = 1; S.nextElemId = 1; S.nextNodeId = 1;
  S.prices = makePrices();
  S.cutting = loadCuttingSettings();
  S.catalogOff = new Set();
  S.warehouseRemnants = [];
  dom.el('toast').textContent = '';
});

test('все 9 шаблонов блоков валидны для ПВХ и алюминия и имеют уникальные nid', () => {
  assert.equal(BLOCK_TEMPLATES.length, 9);
  const ids = new Set(BLOCK_TEMPLATES.map(t => t.id));
  assert.equal(ids.size, BLOCK_TEMPLATES.length, 'ID шаблонов должны быть уникальными');

  for(const mat of ['pvc', 'alu'] as const){
    const proj = makeProject([], mat);
    for(const tpl of BLOCK_TEMPLATES){
      const el = buildBlockElement(tpl, 1);
      assert.ok(isBlockElement(el), tpl.id);
      assert.equal(el.joints.length, el.parts.length - 1, tpl.id);
      assert.equal(isElementValid(el, proj), true, `${tpl.id} (${mat}) должен быть валидным`);

      const allNids = el.parts.flatMap(p => collectNids(p.root));
      assert.equal(new Set(allNids).size, allNids.length, `дубликаты nid в ${tpl.id}`);
      assert.equal(maxElementNodeId(el), Math.max(...allNids));

      const g = elementGeometry(el, mat);
      assert.ok(g.W > 0 && g.H > 0, tpl.id);
      assert.ok(g.area > 0, tpl.id);
      assert.ok(g.frameLen > 0, tpl.id);
      assert.ok(g.jointLen > 0, `${tpl.id} должен иметь ненулевой соединитель`);
    }
  }
});

test('блок «Дверь в середине» (600×1400 | 800×2200 | 1200×1400): точная площадь, 3 отдельные рамы и 2.8 м соединителя', () => {
  const tpl = findBlockTemplate('blk_door_center')!;
  assert.ok(tpl);
  const el = buildBlockElement(tpl, 1);
  const g = elementGeometry(el, 'pvc');

  assert.equal(g.W, 2600);
  assert.equal(g.H, 2200);
  // 0.6×1.4 + 0.8×2.2 + 1.2×1.4 = 0.84 + 1.76 + 1.68 = 4.28 м² (а не 2.6×2.2 = 5.72)
  assert.ok(Math.abs(g.area - 4.28) < 1e-6, `ожидалось 4.28 м², получено ${g.area}`);
  // 3 отдельные рамы × 4 бруска = 12 деталей рамы
  assert.equal(g.pieces.frame.length, 12);
  // два прямых соединителя по min(1400, 2200) = 1400 мм → 2.8 м
  assert.deepEqual(g.pieces.jointStraight, [1400, 1400]);
  assert.equal(g.pieces.joint90.length, 0);
  assert.equal(g.pieces.joint135.length, 0);
  assert.ok(Math.abs(g.jointLen - 2.8) < 1e-9);
  assert.ok(Math.abs((g.jointsByType.straight || 0) - 2.8) < 1e-9);
  // дверь (sashDoorLen) + оконная створка справа (sashWinLen)
  assert.ok(g.sashDoorLen > 0, 'должна учитываться дверная створка');
  assert.ok(g.sashWinLen > 0, 'должна учитываться оконная створка');
  // подоконник по умолчанию: для каждого окна +2×20 мм напуск → (600+40) + (1200+40) = 1880 мм
  assert.equal(blockDefaultSillLenMm(el), 1880);
});

test('перекрытие стыка: выравнивание по верху, по низу и разноуровневые части', () => {
  const tpl = findBlockTemplate('blk_door_center')!;
  const el = buildBlockElement(tpl, 1);
  // обе части по верху (0..1400 и 0..2200) → стык 1400 мм
  assert.equal(jointLengthMm(el.parts[0], el.parts[1], { type: 'straight' }, 2200), 1400);
  assert.deepEqual(jointOverlap(el.parts[0], el.parts[1], 2200), { y: 0, h: 1400 });

  // левое окно опускаем вниз (800..2200) рядом с дверью (0..2200) → всё равно 1400 мм
  toggleBlockPartAlign(el, 0);
  assert.equal(el.parts[0].align, 'bottom');
  assert.deepEqual(jointOverlap(el.parts[0], el.parts[1], 2200), { y: 800, h: 1400 });

  // левое окно 1000 мм по верху (0..1000), средняя часть 1400 мм по низу (800..2200) → пересечение 800..1000 = 200 мм
  el.parts[0].align = 'top';
  el.parts[0].height = 1000;
  el.parts[1].align = 'bottom';
  el.parts[1].height = 1400;
  assert.deepEqual(jointOverlap(el.parts[0], el.parts[1], 2200), { y: 800, h: 200 });

  // без пересечения (0..800 и 1400..2200) → 0 мм
  el.parts[0].height = 800;
  el.parts[1].height = 800;
  assert.equal(jointLengthMm(el.parts[0], el.parts[1], { type: 'straight' }, 2200), 0);
  // тип 'none' всегда даёт 0 мм
  assert.equal(jointLengthMm(el.parts[1], el.parts[2], { type: 'none' }, 2200), 0);
});

test('переключение типов соединителя (180° / 90° / 135° / нет) в смете, цветовой наценке и алюминии', () => {
  const el = buildBlockElement(findBlockTemplate('blk_door_center')!, 1);
  // стык 0 → 90°, стык 1 → 135°
  assert.equal(setBlockJointType(el, 0, 'corner90'), true);
  assert.equal(setBlockJointType(el, 1, 'bay135'), true);

  const pvcProj = makeProject([el], 'pvc');
  const ec = calcElement(el, pvcProj);
  // 1.4 × 900 + 1.4 × 1100 = 1260 + 1540 = 2800
  assert.equal(ec.jointCost, 2800);
  const pc = calcProject(pvcProj);
  assert.ok(Math.abs(pc.totals.jointLen - 2.8) < 1e-9);
  assert.equal(pc.lines.find(l => l.name === 'Соединитель 90°')?.sum, 1260);
  assert.equal(pc.lines.find(l => l.name === 'Соединитель 135°')?.sum, 1540);
  assert.equal(pc.lines.find(l => l.name === 'Соединитель прямой'), undefined);

  // ламинация «Золотой дуб» (+25%) включает соединители в базу наценки
  const coloredEl: WinElement = { ...el, color: 'oak_golden' };
  const coloredCalc = calcElement(coloredEl, makeProject([coloredEl], 'pvc'));
  assert.equal(coloredCalc.color, 'laminated');
  const expectedColor = Math.round((coloredCalc.profileCost + coloredCalc.jointCost) * 0.25);
  assert.ok(Math.abs(coloredCalc.colorCost - expectedColor) <= 1, 'ламинация должна учитывать профиль + соединители');
  const coloredProjCalc = calcProject(makeProject([coloredEl], 'pvc'));
  assert.ok(coloredProjCalc.lines.some(l => l.name.startsWith('Доплата: ламинация')));

  // алюминиевый проект берёт цены из connector.alu
  const aluCalc = calcElement(el, makeProject([el], 'alu'));
  // 1.4 × 1350 + 1.4 × 1650 = 1890 + 2310 = 4200
  assert.equal(aluCalc.jointCost, 4200);

  // отключаем оба стыка → длина 0, стоимость 0, строк соединителей нет
  setBlockJointType(el, 0, 'none');
  setBlockJointType(el, 1, 'none');
  const noneCalc = calcProject(makeProject([el], 'pvc'));
  assert.equal(noneCalc.totals.jointLen, 0);
  assert.equal(noneCalc.items[0].jointCost, 0);
  assert.ok(!noneCalc.lines.some(l => l.name.startsWith('Соединитель')));
});

test('раскрой (extractCuttingGroups), отходы по хлыстам и список стёкол (collectPanes) для блока', () => {
  const el = buildBlockElement(findBlockTemplate('blk_door_center')!, 1);
  setBlockJointType(el, 1, 'corner90');
  const proj = makeProject([el], 'pvc');

  const groups = extractCuttingGroups(proj);
  const roles = groups.map(g => g.role);
  assert.ok(roles.includes('frame'), 'должна быть группа Рама');
  assert.ok(roles.includes('jointStraight'), 'должна быть группа Соединитель прямой');
  assert.ok(roles.includes('joint90'), 'должна быть группа Соединитель 90°');
  assert.ok(!roles.includes('joint135'), '135° не должен появляться, если не выбран');
  const gStraight = groups.find(g => g.role === 'jointStraight')!;
  assert.deepEqual(gStraight.pieces, [{ lengthMm: 1400, count: 1 }]);

  // отходы «по полной длине хлыста»
  S.prices.waste = { mode: 'full', percent: 0 };
  const pc = calcProject(proj);
  assert.ok(pc.waste && pc.waste.bars > 0 && pc.waste.cost >= 0);

  // стёкла и сетки собираются со всех 3 частей блока
  const panes = collectPanes(proj);
  assert.ok(panes.glass.length > 0);
  // в blk_door_center: левое стекло (1) + дверь со стеклом и панелью (1 стекло) + правое окно с 1 створкой (1 стекло) = 3 стекла
  const totalPanes = panes.glass.reduce((s, g) => s + g.count, 0);
  assert.equal(totalPanes, 3, `ожидалось 3 стекла в блоке, получено ${totalPanes}`);
});

test('редактирование блока: ресайз, добавление/удаление частей, лимиты 2..5 и Undo/Redo через снапшот', () => {
  const el = buildBlockElement(findBlockTemplate('blk_door_left')!, 1);
  const proj = makeProject([el], 'pvc');
  S.projects = [proj];
  assert.equal(el.parts.length, 2);
  assert.equal(el.width, 2000);

  // изменяем ширину и высоту части с сохранением снапшота
  const tok = beginChange(el);
  assert.equal(updateBlockPartSize(el, 1, 'width', 1500), true);
  assert.equal(updateBlockPartSize(el, 1, 'height', 1600), true);
  assert.equal(finishChange(el, tok), true);
  assert.equal(el.width, 2300);
  assert.equal(elementGeometry(el, 'pvc').jointLen, 1.6);

  // откат по снапшоту полностью восстанавливает части и размеры
  const snapAfterResize = snapshotElement(el);
  restoreSnapshot(el, el.history.pop()!);
  assert.equal(el.width, 2000);
  assert.equal(el.parts[1].width, 1200);
  assert.equal(el.parts[1].height, 1400);
  restoreSnapshot(el, snapAfterResize);
  assert.equal(el.width, 2300);

  // добавление частей до MAX_BLOCK_PARTS (5) и защита от превышения
  while(el.parts.length < MAX_BLOCK_PARTS){
    const idx = addBlockPart(el, 'window');
    assert.ok(idx !== null && idx >= 0);
  }
  assert.equal(el.parts.length, MAX_BLOCK_PARTS);
  assert.equal(el.joints.length, MAX_BLOCK_PARTS - 1);
  assert.equal(addBlockPart(el, 'window'), null, 'нельзя добавить больше 5 частей');

  // findNodeInBlock находит узел в любой части
  const lastNid = el.parts[4].root.nid;
  assert.equal(findNodeInBlock(el, lastNid)?.partIdx, 4);

  // удаление частей до MIN_BLOCK_PARTS (2) и защита от удаления ниже минимума
  while(el.parts.length > MIN_BLOCK_PARTS){
    assert.equal(removeBlockPart(el, el.parts.length - 1), true);
  }
  assert.equal(el.parts.length, MIN_BLOCK_PARTS);
  assert.equal(el.joints.length, 1);
  assert.equal(removeBlockPart(el, 0), false, 'в блоке не может быть меньше 2 частей');

  // перенумерация при копировании не конфликтует с исходным блоком
  const copy = JSON.parse(JSON.stringify(el)) as WinElement;
  renumberElement(copy);
  const origNids = new Set(el.parts.flatMap(p => collectNids(p.root)));
  const copyNids = copy.parts!.flatMap(p => collectNids(p.root));
  assert.ok(copyNids.every(n => !origNids.has(n)), 'копия должна получить новые уникальные nid');
});

test('бэкап (экспорт/импорт) и «Мои шаблоны» для блоков + совместимость со старыми бэкапами', async () => {
  // сбрасываем цены в дефолтные, чтобы импорт бэкапа подхватил цены соединителей из файла
  S.prices = clonePriceDefaults();
  const el = buildBlockElement(findBlockTemplate('blk_corner_90')!, 1);
  el.joints[0].type = 'bay135';
  const proj = makeProject([el], 'pvc');
  const backupPrices = clonePriceDefaults();
  backupPrices.connector.pvc.bay135 = 2222;
  const payload = JSON.stringify({
    format: 'window-projects-backup',
    version: 1,
    projects: [proj],
    priceSettings: backupPrices
  }, withoutHistory);

  const fileInput = (text: string) => ({ value: 'x', files: [{ size: text.length, text: async () => text }] }) as unknown as HTMLInputElement;
  await importProjectsFromFile(fileInput(payload));

  assert.equal(S.projects.length, 1);
  const imported = S.projects[0].elements[0];
  assert.ok(isBlockElement(imported));
  assert.equal(imported.parts.length, 2);
  assert.equal(imported.joints[0].type, 'bay135');
  assert.equal(S.prices.connector.pvc.bay135, 2222);

  // битый блок (1 часть) отклоняется безопасно
  const brokenPayload = JSON.stringify({
    format: 'window-projects-backup',
    version: 1,
    projects: [{
      name: 'Битый', type: 'pvc',
      elements: [{ id: 1, type: 'block', width: 1000, height: 1400, qty: 1, parts: [el.parts[0]], joints: [] }]
    }]
  });
  await importProjectsFromFile(fileInput(brokenPayload));
  assert.match(dom.toast(), /пропущено элементов: 1/);

  // сохранение блока в «Мои» и отпечаток (разные типы стыка дают разный отпечаток)
  resetTemplateStoreCache();
  const saved = saveMyTemplate('Мой угловой', el);
  assert.equal(saved.ok, true);
  assert.equal(listMyTemplates().length, 1);
  const elStraight = JSON.parse(JSON.stringify(el)) as WinElement;
  elStraight.joints![0].type = 'straight';
  assert.notEqual(
    templateFingerprint({ name: 'Мой угловой', el }),
    templateFingerprint({ name: 'Мой угловой', el: elStraight })
  );
});

test('SVG-рендер блока (editor, thumb, pdf) генерирует корректную разметку и уникальные gradient ID', () => {
  const el = buildBlockElement(findBlockTemplate('blk_door_center')!, 1);
  const lay = computeBlockLayout(el);
  const res1 = buildBlockSvg(lay, { mode: 'editor', selectedPartIdx: 2, selectedJointIdx: 0 });
  const res2 = buildBlockSvg(lay, { mode: 'editor', selectedPartIdx: 0, selectedJointIdx: null });

  assert.ok(res1.svg.startsWith('<svg ') && res1.svg.endsWith('</svg>'));
  assert.ok(res1.vbW > 0 && res1.vbH > 0);
  assert.ok(res1.svg.includes('data-part-idx="0"') && res1.svg.includes('data-part-idx="2"'));
  assert.ok(res1.svg.includes('data-joint-idx="0"') && res1.svg.includes('data-joint-idx="1"'));
  assert.ok(res1.svg.includes('data-block-dim-part="0"'));
  assert.ok(res1.svg.includes('2600'), 'общая ширина должна отображаться');

  // два вызова buildBlockSvg дают разные ID градиентов (без конфликтов в DOM)
  const id1 = res1.svg.match(/id="(jGrad_[^"]+)"/)?.[1];
  const id2 = res2.svg.match(/id="(jGrad_[^"]+)"/)?.[1];
  assert.ok(id1 && id2 && id1 !== id2, `ожидались разные ID градиентов: ${id1} vs ${id2}`);

  const thumb = buildBlockSvg(lay, { mode: 'thumb' });
  const draw = blockDrawingSvg(lay, 800, 600, 1.5, true);
  assert.ok(thumb.svg.includes('<svg') && draw.svg.includes('<svg') && draw.w > 0 && draw.h > 0);
  // рамы стыкуются вплотную: visualW === W
  assert.equal(lay.visualW, lay.W);
  // пропорциональный вектор в editor и thumb (без non-scaling-stroke на контуре профиля — не слипается при уменьшении)
  assert.ok(!res1.svg.includes('vector-effect:non-scaling-stroke'), 'редактор блока должен использовать пропорциональный контур');
  assert.ok(!thumb.svg.includes('vector-effect:non-scaling-stroke'), 'миниатюра блока должна использовать пропорциональный контур');
  // боковые поля viewBox с запасом для размерных цепочек с обеих сторон
  assert.ok(res1.vbX <= -Math.max(175, Math.max(lay.visualW, lay.H) * 0.1), 'левое поле viewBox должно вмещать высоту с запасом');
  assert.ok(res1.vbX + res1.vbW >= lay.visualW + Math.max(175, Math.max(lay.visualW, lay.H) * 0.1), 'правое поле viewBox должно вмещать высоты с запасом');
});

test('рисование блока с нуля: конвертация обычного окна ↔ блок, правка импостов внутри блока и Undo/Redo', () => {
  // 1. Обычное 2-створчатое окно 1450×1400 (700 | 750) — как на скрине пользователя
  const win: WinElement = {
    id: 1, type: 'casement', width: 1450, height: 1400, qty: 1, color: null, glass: 'azur', history: [], redo: [],
    root: {
      nid: 1, kind: 'branch', dir: 'v', sizes: [700, 750],
      children: [
        { nid: 2, kind: 'leaf', fill: 'glass', opening: { type: 'TiltTurn', hinge: 'left' } },
        { nid: 3, kind: 'leaf', fill: 'glass', opening: { type: 'Turn', hinge: 'right' } }
      ]
    }
  };
  const proj = makeProject([win], 'pvc');
  S.projects = [proj];

  // Пристыковываем дверь слева — обычное окно бесшовно становится блоком из 2 рам
  const tok1 = beginChange(win);
  const newIdx = convertWindowToBlock(win, 'left', 'door', false);
  assert.equal(newIdx, 0);
  assert.equal(finishChange(win, tok1), true);
  assert.ok(isBlockElement(win));
  assert.equal(win.parts.length, 2);
  assert.equal(win.parts[0].role, 'door');
  assert.equal(win.parts[1].width, 1450);
  assert.deepEqual(win.parts[1].root.sizes, [700, 750]);
  assert.equal(win.width, 800 + 1450);

  // В SVG блока рисуются внутренние размеры импостов (700 | 750) и ступенька под окном (700 мм при двери 2100 и окне 1400)
  const lay = computeBlockLayout(win);
  const ed = buildBlockSvg(lay, { mode: 'editor', selectedPartIdx: 1 });
  assert.ok(ed.svg.includes('data-block-node-part="1"'), 'внутренние размеры импостов должны быть кликабельными');
  assert.ok(ed.svg.includes('>700<') && ed.svg.includes('>750<'));

  // Правка внутреннего импоста внутри части блока: 700 → 650 (вторая створка автоматически 750 → 800)
  const tok2 = beginChange(win);
  assert.equal(setBlockNodeSizeSynced(win, 1, [{ nid: 1, index: 0 }], 650), true);
  assert.equal(finishChange(win, tok2), true);
  assert.deepEqual(win.parts[1].root.sizes, [650, 800]);

  // Добавление ещё одного пустого окна слева и справа (до 4 частей)
  assert.equal(addBlockPartAt(win, 'left', 'window', true), 0);
  assert.equal(addBlockPartAt(win, 'right', 'window', true), 3);
  assert.equal(win.parts.length, 4);
  assert.equal(win.joints.length, 3);

  // Откат по снапшотам возвращает сначала 2-рамный блок, а затем — исходное обычное окно!
  restoreSnapshot(win, win.history.pop()!); // до правки импоста
  assert.deepEqual(win.parts[1].root.sizes, [700, 750]);
  restoreSnapshot(win, win.history.pop()!); // до конвертации в блок
  assert.equal(win.type, 'casement');
  assert.equal(win.width, 1450);
  assert.equal(win.parts, undefined);
  assert.deepEqual(win.root?.sizes, [700, 750]);

  // Пустой блок с нуля (createBlankBlock) и разъединение обратно в окно (unwrapBlockToWindow)
  const blank = createBlankBlock(2000, 1400);
  const bEl: WinElement = {
    id: 2, type: 'block', width: 2000, height: 1400, qty: 1, color: null, glass: 'azur',
    parts: blank.parts, joints: blank.joints, history: [], redo: []
  };
  assert.equal(bEl.parts!.length, 2);
  assert.equal(bEl.parts![0].width, 1000);
  assert.equal(unwrapBlockToWindow(bEl, 1), true);
  assert.equal(bEl.type, 'casement');
  assert.equal(bEl.width, 1000);
  assert.equal(bEl.parts, undefined);
});

test('пропорциональное сжатие SVG: большое окно сохраняет эталонный контур, а миниатюры и широкие окна сжимаются пропорционально', async () => {
  const { layoutForDrawing } = await import('../src/model/layout.ts');
  const { buildSvg } = await import('../src/render/svg.ts');
  const { elementThumbSvg } = await import('../src/features/projects.ts');

  const win: WinElement = {
    id: 10, type: 'casement', width: 1300, height: 1400, qty: 1, color: null, glass: 'azur', history: [], redo: [],
    root: {
      nid: 1, kind: 'branch', dir: 'v', sizes: [650, 650],
      children: [
        { nid: 2, kind: 'leaf', fill: 'glass', opening: null },
        { nid: 3, kind: 'leaf', fill: 'glass', opening: { type: 'TiltTurn', hinge: 'right' } }
      ]
    }
  };
  const proj = makeProject([win], 'pvc');
  const normalOut = layoutForDrawing(win, proj);
  const normalSvg = buildSvg(normalOut.W, normalOut.H, normalOut);
  assert.ok(normalSvg.includes('vector-effect:non-scaling-stroke'), 'обычное большое окно в редакторе сохраняет тонкий non-scaling контур');

  const thumbSvg = elementThumbSvg(win, proj, 'ScaleTest');
  assert.ok(!thumbSvg.includes('vector-effect:non-scaling-stroke'), 'миниатюра карточки использует пропорциональный контур');

  const wideWin: WinElement = { ...win, id: 11, width: 3000 };
  const wideOut = layoutForDrawing(wideWin, proj);
  const wideSvg = buildSvg(wideOut.W, wideOut.H, wideOut);
  assert.ok(!wideSvg.includes('vector-effect:non-scaling-stroke'), 'очень широкое окно (>2200 мм) автоматически использует пропорциональный контур');
});
