// Названия: стекло в таблице PDF без серии (иначе «Голубой (Plani…»), фурнитура — как в PDF, пункт настроек — «Цены».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installDom, installStorage } from './helpers.ts';
installStorage(); installDom();
const { pdfGlassLabel } = await import('../src/render/drawingSvg.ts');
const { ACC_PARTS } = await import('../src/model/pricing.ts');
const { pdfLineName, setPdfLang } = await import('../src/features/pdfI18n.ts');
import type { WinElement } from '../src/types.ts';

const el = (glass?: string): WinElement => ({ id: 1, type: 'casement', width: 1000, height: 1000, qty: 1, color: null, glass, history: [], redo: [] });

test('стекло в PDF — без серии в скобках', () => {
  assert.equal(pdfGlassLabel(el('azur')), 'Голубой');
  assert.equal(pdfGlassLabel(el('darkgrey')), 'Тёмно-серый');
});

test('фурнитура в смете называется как створки в PDF', () => {
  const label = (k: string) => ACC_PARTS.find(a => a[0] === k)![1];
  assert.equal(label('Turn'), 'Поворотная');
  assert.equal(label('TiltTurn'), 'Поворотно-откидная');
  assert.equal(label('Tilt'), 'Откидная');
});

test('новые названия фурнитуры переводятся в PDF на узбекский', () => {
  setPdfLang('uz');
  assert.equal(pdfLineName('Поворотно-откидная'), 'Burilib-qiya');
  assert.equal(pdfLineName('Поворотная'), 'Buriladigan');
  assert.equal(pdfLineName('Откидная'), 'Qiya');
  setPdfLang('ru');
});

test('пункт настроек называется «Цены», а не «Ценовое урегулирование»', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(!html.includes('Ценовое урегулирование'));
  assert.match(html, /<span class="menu-title">Цены<\/span>/);
});
