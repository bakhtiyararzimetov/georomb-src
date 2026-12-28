// Тест расчёта отступа клавиатуры и прокрутки активного поля внутри .form-body.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeKeyboardInset, computeScrollDeltaToReveal } from '../src/ui/formKeyboard.ts';

test('без visualViewport отступ клавиатуры = 0 и ничего не падает', () => {
  assert.equal(computeKeyboardInset(800, null), 0);
  assert.equal(computeKeyboardInset(800, undefined), 0);
});

test('с открытой клавиатурой считается перекрытая нижняя часть окна', () => {
  assert.equal(computeKeyboardInset(800, { height: 480, offsetTop: 0 }), 320);
  assert.equal(computeKeyboardInset(800, { height: 500, offsetTop: 20 }), 280);
  // клавиатура закрыта или resize окна уже сработал
  assert.equal(computeKeyboardInset(480, { height: 480, offsetTop: 0 }), 0);
  assert.equal(computeKeyboardInset(800, { height: 810, offsetTop: 0 }), 0);
});

test('поле под клавиатурой прокручивается вверх с запасом', () => {
  // область видимости формы: top 60, bottom 800, но клавиатура закрывает всё ниже 480
  // поле находится на [560, 600] → должно оказаться выше 480 - 24 = 456
  const delta = computeScrollDeltaToReveal(
    { top: 560, bottom: 600 },
    { top: 60, bottom: 800 },
    { height: 480, offsetTop: 0 },
    24
  );
  assert.equal(delta, 600 - (480 - 24));
});

test('поле выше верхней границы формы прокручивается вниз с запасом', () => {
  const delta = computeScrollDeltaToReveal(
    { top: 40, bottom: 80 },
    { top: 60, bottom: 800 },
    { height: 800, offsetTop: 0 },
    24
  );
  assert.equal(delta, 40 - (60 + 24));
});

test('видимое поле не двигает прокрутку', () => {
  const delta = computeScrollDeltaToReveal(
    { top: 150, bottom: 190 },
    { top: 60, bottom: 800 },
    { height: 480, offsetTop: 0 },
    24
  );
  assert.equal(delta, 0);
});

test('без visualViewport прокрутка считается относительно самой формы', () => {
  const delta = computeScrollDeltaToReveal(
    { top: 790, bottom: 830 },
    { top: 60, bottom: 800 },
    null,
    24
  );
  assert.equal(delta, 830 - (800 - 24));
});
