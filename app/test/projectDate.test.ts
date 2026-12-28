// Даты проектов: местный формат ДД.ММ.ГГГГ вместо «Сегодня», подстановка текущей даты в PDF.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, installStorage } from './helpers.ts';

installStorage();
const dom = installDom();
const { S } = await import('../src/state.ts');
const { formatLocalDate, pdfProjectDate } = await import('../src/features/autoBackup.ts');
const { closeNewProject, copyProject, render, saveProjectForm } = await import('../src/features/projects.ts');
const { addExampleProject } = await import('../src/features/examples.ts');

const DATE_RE = /^\d{2}\.\d{2}\.\d{4}$/;

beforeEach(() => {
  installStorage();
  S.projects = []; S.nextId = 1; S.nextElemId = 1; S.nextNodeId = 1;
  dom.el('toast').textContent = '';
  closeNewProject();
});

test('formatLocalDate: местная дата ДД.ММ.ГГГГ с ведущими нулями (полночь, конец года)', () => {
  assert.equal(formatLocalDate(new Date(2025, 0, 5, 0, 0, 0)), '05.01.2025');
  assert.equal(formatLocalDate(new Date(2025, 11, 31, 23, 59, 59)), '31.12.2025');
  assert.equal(formatLocalDate(new Date(2026, 9, 8, 12, 0, 0)), '08.10.2026');
});

test('pdfProjectDate: подставляет текущую дату вместо пустой или «Сегодня», прочие сохраняет', () => {
  const now = new Date(2026, 3, 7, 9, 15, 0);
  for(const empty of ['Сегодня', 'сегодня', '  СеГоДнЯ  ', '', '  ', undefined, null]){
    assert.equal(pdfProjectDate(empty, now), '07.04.2026', String(empty));
  }
  assert.equal(pdfProjectDate('05.11.2025', now), '05.11.2025');
  assert.equal(pdfProjectDate('  05.11.2025  ', now), '05.11.2025');
  assert.equal(pdfProjectDate('1 мая', now), '1 мая');
});

test('новый проект, копия и примеры получают дату ДД.ММ.ГГГГ, а не «Сегодня»', () => {
  const before = formatLocalDate();
  dom.el('projectNumber').value = '1';
  dom.el('newProjectName').value = 'Тест';
  dom.el('projectPhone').value = '';
  dom.el('projectAddress').value = '';
  dom.el('projectDescription').value = '';
  dom.setRadio('projType', 'pvc');
  saveProjectForm();
  const after1 = formatLocalDate();
  assert.equal(S.projects.length, 1);
  const created = S.projects[0];
  assert.match(created.date, DATE_RE);
  assert.notEqual(created.date, 'Сегодня');
  assert.ok(created.date === before || created.date === after1);

  created.date = '01.02.2024';
  const beforeCopy = formatLocalDate();
  copyProject(created.id);
  const afterCopy = formatLocalDate();
  const copy = S.projects[0];
  assert.equal(created.date, '01.02.2024', 'дата исходного проекта не меняется');
  assert.match(copy.date, DATE_RE);
  assert.notEqual(copy.date, 'Сегодня');
  assert.ok(copy.date === beforeCopy || copy.date === afterCopy);

  const beforeEx = formatLocalDate();
  addExampleProject();
  const afterEx = formatLocalDate();
  const ex = S.projects[0];
  assert.equal(ex.name, 'Пример проекта');
  assert.match(ex.date, DATE_RE);
  assert.notEqual(ex.date, 'Сегодня');
  assert.ok(ex.date === beforeEx || ex.date === afterEx);
});

test('render не показывает «Сегодня» в project-meta у старых проектов, но не переписывает p.date', () => {
  S.projects = [
    { id: 1, number: 1, name: 'Старый', date: 'Сегодня', type: 'pvc', elements: [] },
    { id: 2, number: 2, name: 'Новый', date: '28.12.2026', type: 'pvc', elements: [] },
    { id: 3, number: 3, name: 'Старый2', date: '  сегодня  ', type: 'pvc', elements: [] }
  ];
  render();
  const html = dom.el('list').innerHTML;
  assert.ok(!/сегодня/i.test(html), 'слово «Сегодня» не должно отображаться в списке: ' + html);
  assert.ok(html.includes('28.12.2026'));
  assert.equal(S.projects[0].date, 'Сегодня', 'сохранённые данные не меняются');
  assert.equal(S.projects[2].date, '  сегодня  ', 'сохранённые данные не меняются');
});
