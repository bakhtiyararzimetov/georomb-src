// После установки инструмента синее выделение гаснет, но следующий инструмент попадает в ту же ячейку.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, installStorage } from './helpers.ts';

installStorage();
const dom = installDom();
(globalThis as unknown as { getComputedStyle: unknown }).getComputedStyle = () => ({ paddingLeft: '0', paddingRight: '0', paddingTop: '0', paddingBottom: '0', getPropertyValue: () => '0' });
const { S } = await import('../src/state.ts');
const { applyTool, openElementView, selectNode } = await import('../src/features/elementView.ts');
const { newLeaf, splitNode } = await import('../src/model/tree.ts');
const { createBlockPart } = await import('../src/model/block.ts');
const { clonePriceDefaults } = await import('../src/model/pricing.ts');
const { loadCuttingSettings } = await import('../src/features/cutting.ts');
import type { Project, WinElement } from '../src/types.ts';

const open = (e: Partial<WinElement>): WinElement => {
  const el = { id: 1, type: 'casement', width: 1400, height: 1400, qty: 1, color: null, glass: null, history: [], redo: [], ...e } as WinElement;
  S.projects = [{ id: 1, number: 1, name: 'Т', date: '', type: 'pvc', elements: [el] } as Project];
  S.currentProjectId = 1;
  openElementView(1);
  return el;
};
const scheme = () => dom.el('elemShape').innerHTML;
beforeEach(() => { S.nextNodeId = 1; S.selectedNid = null; S.selectionApplied = false; S.prices = clonePriceDefaults(); S.cutting = loadCuttingSettings(); });

test('окно из двух частей: створка и панель идут в выбранную ячейку, выделение после каждой гаснет', () => {
  const root = newLeaf(); splitNode(root, 'v', 2);
  const el = open({ root });
  const right = root.children![1];
  selectNode(right.nid);
  assert.match(scheme(), /leaf-selected/);
  applyTool('TurnLeft');
  assert.doesNotMatch(scheme(), /leaf-selected/);
  applyTool('horizontalPanel');
  assert.doesNotMatch(scheme(), /leaf-selected/);
  assert.equal(right.opening?.type, 'Turn');
  assert.equal(right.fill, 'panelH');
  assert.equal(el.root!.children![0].opening ?? null, null, 'левая ячейка не тронута');

  selectNode(right.nid);
  assert.match(scheme(), /leaf-selected/, 'одно нажатие выделяет снова');
  selectNode(right.nid);
  assert.doesNotMatch(scheme(), /leaf-selected/, 'второе — снимает');
});

test('блок: после установки створки нет ни заливки, ни рамки части; нажатие возвращает', () => {
  const parts = [createBlockPart('window', 600, 1400, 'top', true), createBlockPart('window', 1200, 1400, 'top', true)];
  open({ type: 'block', width: 1800, parts, joints: [{ type: 'straight' }] });
  const nid = parts[1].root.nid;
  selectNode(nid);
  assert.match(scheme(), /leaf-selected/);
  assert.match(scheme(), /stroke-opacity="0\.72"/);
  applyTool('TurnLeft');
  assert.equal(parts[1].root.opening?.type, 'Turn');
  assert.doesNotMatch(scheme(), /leaf-selected|stroke-opacity="0\.72"/);
  selectNode(nid);
  assert.match(scheme(), /leaf-selected/);
});
