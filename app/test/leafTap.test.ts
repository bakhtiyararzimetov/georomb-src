// Тест распознавания тапа/долгого нажатия на поле схемы без сдвига (порог ~10 px).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLeafTapRecognizer, LEAF_TAP_MOVE_PX } from '../src/ui/leafTap.ts';

test('короткое или долгое нажатие без сдвига выбирает поле один раз (click подавляется)', () => {
  let now = 1000;
  const r = createLeafTapRecognizer(() => now);
  r.down(1, 10, 100, 200);
  // 800 мс удержания со сдвигом меньше порога
  now = 1800;
  r.move(1, 104, 203);
  assert.equal(r.up(1, 104, 203), 10);
  // последующий click от браузера в пределах окна подавляется
  now = 1820;
  assert.equal(r.shouldIgnoreClick(), true);
  // спустя время — обычный click снова разрешён
  now = 2500;
  assert.equal(r.shouldIgnoreClick(), false);
});

test('сдвиг больше порога (~10 px) отменяет выбор (скролл не ломается)', () => {
  let now = 1000;
  const r = createLeafTapRecognizer(() => now);
  r.down(1, 10, 100, 200);
  r.move(1, 100 + LEAF_TAP_MOVE_PX + 2, 200);
  assert.equal(r.up(1, 100 + LEAF_TAP_MOVE_PX + 2, 200), null);
  now = 1050;
  assert.equal(r.shouldIgnoreClick(), false);
});

test('отпускание дальше порога без промежуточного move тоже не выбирает', () => {
  const r = createLeafTapRecognizer(() => 1000);
  r.down(1, 15, 50, 50);
  assert.equal(r.up(1, 50, 50 + LEAF_TAP_MOVE_PX + 1), null);
});

test('pointercancel и чужой pointerId не выбирают поле', () => {
  const r = createLeafTapRecognizer(() => 1000);
  r.down(1, 7, 10, 10);
  assert.equal(r.up(2, 10, 10), null);
  r.cancel(1);
  assert.equal(r.up(1, 10, 10), null);
});

test('второе касание (мультитач) сбрасывает текущий тап', () => {
  const r = createLeafTapRecognizer(() => 1000);
  r.down(1, 7, 10, 10);
  r.down(2, 8, 50, 50);
  assert.equal(r.up(1, 10, 10), null);
  assert.equal(r.up(2, 50, 50), null);
});

test('точное попадание в границу порога (10 px) считается тапом', () => {
  const r = createLeafTapRecognizer(() => 1000);
  r.down(1, 3, 100, 100);
  r.move(1, 106, 108); // hypot(6, 8) === 10
  assert.equal(r.up(1, 106, 108), 3);
});
