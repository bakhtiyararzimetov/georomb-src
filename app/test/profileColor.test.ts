// Подпись цвета профиля: название и код RAL/EURAS без повторов, ламинация с артикулом.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installStorage } from './helpers.ts';

installStorage();
const { COLOR_OPTIONS, formatColorLabel } = await import('../src/data/colors.ts');

test('formatColorLabel: без цвета возвращает пустую строку', () => {
  assert.equal(formatColorLabel(null), '');
  assert.equal(formatColorLabel(undefined), '');
});

test('formatColorLabel: все цвета ПВХ и алюминия содержат имя и не дублируют код RAL/EURAS', () => {
  const all = [...COLOR_OPTIONS.pvc, ...COLOR_OPTIONS.alu];
  assert.ok(all.length > 0);
  for(const c of all){
    const label = formatColorLabel(c);
    assert.ok(label.includes(c.name), `${c.code}: должно содержать имя «${c.name}», получено «${label}»`);
    const rals = label.match(/\bRAL\s+\d+\b/gi) || [];
    const euras = label.match(/\bEURAS\s+C-\d+\b/gi) || [];
    assert.ok(rals.length <= 1, `${c.code}: дублируется код RAL в «${label}»`);
    assert.ok(euras.length <= 1, `${c.code}: дублируется код EURAS в «${label}»`);
  }
});

test('formatColorLabel: ламинация и алюминий сохраняют описание из ral без повтора кода', () => {
  const pvc = (code: string) => COLOR_OPTIONS.pvc.find(c => c.code === code)!;
  const alu = (code: string) => COLOR_OPTIONS.alu.find(c => c.code === code)!;
  assert.equal(formatColorLabel(pvc('ral9016')), 'Белый (RAL 9016)');
  assert.equal(formatColorLabel(pvc('oak_golden')), 'Золотой дуб — Renolit S30.30.11.0031 (≈RAL 8011)');
  assert.equal(formatColorLabel(pvc('wenge')), 'Венге (требует уточнения артикула)');
  assert.equal(formatColorLabel(alu('ral9016a')), 'Белый (RAL 9016), порошок, глянец/мат');
  assert.equal(formatColorLabel(alu('ral9005a')), 'Чёрный матовый (RAL 9005 Matt), порошок, структура');
  assert.equal(formatColorLabel(alu('euras_c0')), 'Серебро, анодир. (EURAS C-0), анодирование');
});
