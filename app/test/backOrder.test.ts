import { test } from 'node:test';
import assert from 'node:assert/strict';
import { topScreenId } from '../src/ui/backOrder.ts';

// Порядок в разметке index.html: project → element → elementView → priceEstimate → priceSetting → … → pdfPreview
test('«Назад» на расчёте закрывает расчёт, а не проект под ним', () => {
  assert.equal(topScreenId([
    { id: 'projectScreen', z: 15 }, { id: 'priceEstimateScreen', z: 15 }
  ]), 'priceEstimateScreen');
});
test('цены поверх расчёта закрываются первыми', () => {
  assert.equal(topScreenId([
    { id: 'projectScreen', z: 15 }, { id: 'priceEstimateScreen', z: 15 }, { id: 'priceSettingScreen', z: 15 }
  ]), 'priceSettingScreen');
});
test('форма с большим z-index выше экрана, стоящего в разметке позже', () => {
  assert.equal(topScreenId([
    { id: 'projectScreen', z: 15 }, { id: 'elementScreen', z: 16 }, { id: 'elementViewScreen', z: 15 }
  ]), 'elementScreen');
});
test('ничего не открыто — null', () => assert.equal(topScreenId([]), null));
