// Раскрой: подпись длины на узком куске не влезала, обрезалась с двух сторон и сливалась с соседней («316316»).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, installStorage } from './helpers.ts';
installStorage(); installDom();
const { hideOverflowingCutLabels } = await import('../src/features/cutting.ts');

const piece = (text: string, clientWidth: number, scrollWidth: number) => ({ textContent: text, clientWidth, scrollWidth });

test('подпись, которая не влезает в кусок, убирается; влезающие остаются', () => {
  const wide = piece('1110', 60, 30), narrow = piece('316', 14, 22), exact = piece('410', 22, 22);
  const root = { querySelectorAll: (sel: string) => { assert.equal(sel, '.cut-piece'); return [wide, narrow, exact]; } };
  hideOverflowingCutLabels(root);
  assert.equal(wide.textContent, '1110');
  assert.equal(narrow.textContent, '');
  assert.equal(exact.textContent, '410');
});
