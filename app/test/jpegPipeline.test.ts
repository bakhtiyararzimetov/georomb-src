import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeInOrder } from '../src/platform/jpegPipeline.ts';

const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

test('encodeInOrder отдаёт страницы по порядку, даже если сжатие закончилось вразнобой', async () => {
  const seen: number[] = [];
  const out = await encodeInOrder(5, async i => i, async i => { await wait((5 - i) * 4); return i * 10; }, (_r, i) => seen.push(i), { limit: 3 });
  assert.deepEqual(out, [0, 10, 20, 30, 40]);
  assert.deepEqual(seen, [0, 1, 2, 3, 4]);
});

test('encodeInOrder держит в памяти не больше limit страниц', async () => {
  let live = 0, max = 0;
  await encodeInOrder(12, async i => { live++; max = Math.max(max, live); return i; }, async i => { await wait(2); live--; return i; }, () => {}, { limit: 3 });
  assert.equal(max, 3);
});

test('encodeInOrder останавливается после отмены и возвращает null', async () => {
  let drawn = 0, stop = false;
  const out = await encodeInOrder(20, async i => { drawn++; return i; }, async i => i, (_r, i) => { if(i === 1) stop = true; }, { limit: 2, cancelled: () => stop });
  assert.equal(out, null);
  assert.ok(drawn < 8, 'нарисовано ' + drawn);
});

test('encodeInOrder пробрасывает ошибку рисования и сжатия', async () => {
  await assert.rejects(encodeInOrder(3, async i => { if(i === 1) throw new Error('draw'); return i; }, async i => i, () => {}, { limit: 2 }), /draw/);
  await assert.rejects(encodeInOrder(6, async i => i, async i => { await wait(1); if(i === 0) throw new Error('jpeg'); return i; }, () => {}, { limit: 2 }), /jpeg/);
});
