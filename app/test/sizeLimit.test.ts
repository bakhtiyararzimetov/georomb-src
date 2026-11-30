// Опечатка в размере (лишняя цифра: 5002000 вместо 5000) не должна попадать в смету, PDF и раскрой.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, installStorage } from './helpers.ts';
installStorage();
const dom = installDom({ elemWidth: '5002000', elemHeight: '1200', elemQty: '1' }, { elemType: 'casement', elemSill: 'no', elemNet: 'no' });
const { S } = await import('../src/state.ts');
const { MAX_SIZE_MM, sizeLimitError } = await import('../src/model/sizeLimit.ts');
const { addElementItem } = await import('../src/features/elementForm.ts');
import type { Project } from '../src/types.ts';

test('обычные размеры, включая длинное остекление до 20 м, проходят', () => {
  assert.equal(sizeLimitError(1500, 1200), null);
  assert.equal(sizeLimitError(MAX_SIZE_MM, 2000), null);
  assert.equal(MAX_SIZE_MM, 20000);
});

test('ширина больше предела — понятное сообщение с введённым числом', () => {
  const msg = sizeLimitError(5002000, 1200);
  assert.ok(msg);
  assert.match(msg!, /Ширина/);
  assert.match(msg!, /5002000/);
  assert.match(msg!, /20 000 мм/);
});

test('высота больше предела — сообщение про высоту', () => {
  const msg = sizeLimitError(1000, 20001);
  assert.ok(msg);
  assert.match(msg!, /Высота/);
});

test('форма «Новый элемент» не добавляет окно 5002000 мм и показывает сообщение', () => {
  const p: Project = { id: 1, number: 1, name: 'T', date: '', elements: [] } as unknown as Project;
  S.projects = [p];
  S.currentProjectId = 1;
  S.editingElementId = null;
  addElementItem();
  assert.equal(p.elements.length, 0);
  assert.match(dom.toast(), /5002000/);
});

test('длина подоконника с лишней цифрой (150020 мм) тоже не принимается', () => {
  const p: Project = { id: 1, number: 1, name: 'T', date: '', elements: [] } as unknown as Project;
  S.projects = [p];
  S.currentProjectId = 1;
  S.editingElementId = null;
  dom.el('elemWidth').value = '1500';
  dom.el('elemSillLen').value = '150020';
  dom.setRadio('elemSill', 'yes');
  addElementItem();
  assert.equal(p.elements.length, 0);
  assert.match(dom.toast(), /150020/);
  dom.setRadio('elemSill', 'no');
});
