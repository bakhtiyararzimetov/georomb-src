// Схема окна на экране элемента должна целиком помещаться: и по ширине, и по высоте экрана.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitShapeWidth } from '../src/render/shapeFit.ts';

test('широкое окно 5000×2000 занимает всю доступную ширину', () => {
  assert.equal(fitShapeWidth(350, 500, 5000, 2000), 350);
});

test('высокое окно 500×2000 сужается, чтобы влезть по высоте', () => {
  // по высоте 500 px → ширина 500 · 500/2000 = 125 px
  assert.equal(fitShapeWidth(350, 500, 500, 2000), 125);
});

test('окно 1000×2000 тоже не выходит за экран по высоте', () => {
  const w = fitShapeWidth(350, 500, 1000, 2000);
  assert.equal(w, 250);
  assert.ok(w * 2000 / 1000 <= 500);
});

test('нулевые и битые размеры не ломают расчёт — берётся вся ширина', () => {
  assert.equal(fitShapeWidth(350, 500, 0, 2000), 350);
  assert.equal(fitShapeWidth(350, 500, 1000, 0), 350);
  assert.equal(fitShapeWidth(350, 0, 1000, 2000), 350);
});
