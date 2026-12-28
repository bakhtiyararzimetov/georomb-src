// Тесты двойного тапа в предпросмотре PDF: без ложного срабатывания на свайп/pinch/долгое касание
// и с подавлением последующего dblclick, чтобы масштаб переключался ровно один раз.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDoubleTapRecognizer, DOUBLE_TAP_MOVE_PX, DOUBLE_TAP_DIST_PX } from '../src/ui/doubleTap.ts';

test('два коротких касания рядом без сдвига распознаются как двойной тап и подавляют dblclick', () => {
  let now = 1000;
  const r = createDoubleTapRecognizer(() => now);
  r.start(1, 120, 240);
  now = 1060;
  assert.equal(r.end(122, 241), null);
  now = 1220;
  r.start(1, 125, 245);
  now = 1270;
  const hit = r.end(126, 246);
  assert.deepEqual(hit, { x: 126, y: 246 });
  now = 1300;
  assert.equal(r.shouldIgnoreDblClick(), true, 'синтетический dblclick после тач-двойного тапа игнорируется');
  now = 1900;
  assert.equal(r.shouldIgnoreDblClick(), false, 'обычный двойной клик мышью снова работает');
});

test('два быстрых пролистывания подряд (сдвиг > 10 px) НЕ дают двойной тап', () => {
  let now = 1000;
  const r = createDoubleTapRecognizer(() => now);
  r.start(1, 100, 300);
  now = 1040;
  r.move(1, 100, 300 - DOUBLE_TAP_MOVE_PX - 15);
  now = 1090;
  assert.equal(r.end(100, 300 - DOUBLE_TAP_MOVE_PX - 15), null);
  now = 1180;
  r.start(1, 100, 300);
  now = 1220;
  r.move(1, 100, 300 - DOUBLE_TAP_MOVE_PX - 20);
  now = 1260;
  assert.equal(r.end(100, 300 - DOUBLE_TAP_MOVE_PX - 20), null);
  assert.equal(r.shouldIgnoreDblClick(), false);
});

test('свайп между двумя тапами сбрасывает ожидание двойного тапа', () => {
  let now = 1000;
  const r = createDoubleTapRecognizer(() => now);
  r.start(1, 100, 100);
  now = 1050;
  assert.equal(r.end(100, 100), null);
  // пролистывание
  now = 1120;
  r.start(1, 100, 100);
  r.move(1, 100, 140);
  now = 1160;
  assert.equal(r.end(100, 140), null);
  // короткий тап сразу после пролистывания — это только первый тап
  now = 1220;
  r.start(1, 100, 100);
  now = 1260;
  assert.equal(r.end(100, 100), null);
});

test('pinch (2 пальца) не считается тапом и сбрасывает прошлый тап', () => {
  let now = 1000;
  const r = createDoubleTapRecognizer(() => now);
  r.start(1, 100, 100);
  now = 1040;
  assert.equal(r.end(100, 100), null);
  now = 1120;
  r.start(2, 100, 100);
  now = 1180;
  assert.equal(r.end(100, 100), null);
  now = 1240;
  r.start(1, 100, 100);
  now = 1270;
  assert.equal(r.end(100, 100), null);
});

test('два тапа далеко друг от друга НЕ считаются двойным тапом', () => {
  let now = 1000;
  const r = createDoubleTapRecognizer(() => now);
  r.start(1, 50, 50);
  now = 1040;
  assert.equal(r.end(50, 50), null);
  now = 1160;
  r.start(1, 50 + DOUBLE_TAP_DIST_PX + 10, 50);
  now = 1200;
  assert.equal(r.end(50 + DOUBLE_TAP_DIST_PX + 10, 50), null);
});

test('долгий тап и пауза больше 300 мс (по touchend) не считаются двойным тапом', () => {
  let now = 1000;
  const r = createDoubleTapRecognizer(() => now);
  r.start(1, 100, 100);
  now = 1500; // долгое удержание 500 мс
  assert.equal(r.end(100, 100), null);
  now = 1600;
  r.start(1, 100, 100);
  now = 1640;
  assert.equal(r.end(100, 100), null);
  now = 2000; // > 300 мс после предыдущего touchend
  r.start(1, 100, 100);
  now = 2040;
  assert.equal(r.end(100, 100), null);
});

test('отмена касания (touchcancel) сбрасывает состояние', () => {
  let now = 1000;
  const r = createDoubleTapRecognizer(() => now);
  r.start(1, 100, 100);
  now = 1040;
  assert.equal(r.end(100, 100), null);
  r.cancel();
  now = 1140;
  r.start(1, 100, 100);
  now = 1180;
  assert.equal(r.end(100, 100), null);
});

test('тройной тап: после срабатывания двойного тапа следующий тап начинает пару заново', () => {
  let now = 1000;
  const r = createDoubleTapRecognizer(() => now);
  r.start(1, 80, 80); now = 1040; assert.equal(r.end(80, 80), null);
  now = 1140; r.start(1, 80, 80); now = 1180; assert.deepEqual(r.end(80, 80), { x: 80, y: 80 });
  now = 1260; r.start(1, 80, 80); now = 1300; assert.equal(r.end(80, 80), null);
});
