// Стеклопакет (WinElement.glassUnit, до 40 кодовых точек): разбор JSON, SVG-страница, georomb, OpenAPI, документация.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { ProjectError, parseProject } from '../src/project.ts';
import { elementPageSvg } from '../src/page.ts';
import { createApp, type AppDeps } from '../src/app.ts';
import { pdfT, setPdfLang } from '../../app/src/features/pdfI18n.ts';

const V1 = '/api/v1/generate-window-pdf';
const GU_40 = '4И-10-Ar-4-10-Ar-4-триплекс-энерго-2026!';
const GU_40_UNICODE = '4И-10-Ar-' + '😀'.repeat(31);
const GU_40_SPACED = '4И 10 Ar 4 10 Ar 4 триплекс энерго 2026!';
const withElement = (el: object) => ({ elements: [{ width: 1500, height: 1200, ...el }] });
const fakePdf = async () => new TextEncoder().encode('%PDF-1.7 test');

// локальная копия helper из api.test.ts (не правим api.test.ts)
async function withApp(deps: AppDeps, run: (base: string) => Promise<void>): Promise<void> {
  const server: Server = createApp({ makePdf: fakePdf, ...deps });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  try{ await run('http://127.0.0.1:' + (server.address() as AddressInfo).port); }
  finally{ await new Promise<void>(r => server.close(() => r())); }
}
const post = (base: string, path: string, body: unknown) =>
  fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('parseProject принимает допустимый glassUnit (в т.ч. 40 кодовых точек Unicode) и обрезает пробелы', () => {
  assert.equal(Array.from(GU_40).length, 40);
  assert.equal(Array.from(GU_40_UNICODE).length, 40);
  for(const [input, expected] of [
    ['4-16-4', '4-16-4'],
    ['4И-10-4-10-4', '4И-10-4-10-4'],
    ['  4-16-4  ', '4-16-4'],
    [GU_40, GU_40],
    [GU_40_UNICODE, GU_40_UNICODE],
    ['  ' + '4'.repeat(40) + '  ', '4'.repeat(40)]
  ] as const){
    const e = parseProject(withElement({ glassUnit: input })).elements[0];
    assert.equal(e.glassUnit, expected);
  }
});

test('parseProject опускает пустой/пробельный glassUnit и игнорирует его у подоконника', () => {
  for(const empty of ['', '   \t  ', null, undefined]){
    const e = parseProject(withElement({ glassUnit: empty })).elements[0];
    assert.equal(e.glassUnit, undefined);
    assert.equal('glassUnit' in e, false, `пустой glassUnit (${JSON.stringify(empty)}) не должен сохраняться`);
  }
  const sill = parseProject({ elements: [{ type: 'sill', width: 1500, height: 200, glassUnit: '4-16-4' }] }).elements[0];
  assert.equal(sill.glassUnit, undefined);
  assert.equal('glassUnit' in sill, false);
});

const badGlassUnit: [string, unknown, RegExp][] = [
  ['число', 4164, /glassUnit/i],
  ['объект', { formula: '4-16-4' }, /glassUnit/i],
  ['boolean', true, /glassUnit/i],
  ['41 символ ASCII', 'A'.repeat(41), /glassUnit.*40|40.*glassUnit/i],
  ['41 кодовая точка Unicode', '😀'.repeat(41), /glassUnit.*40|40.*glassUnit/i]
];
for(const [name, value, msg] of badGlassUnit){
  test('400: glassUnit — ' + name, () => {
    assert.throws(
      () => parseProject(withElement({ glassUnit: value })),
      (err: unknown) => err instanceof ProjectError && msg.test(err.message)
    );
  });
}

test('elementPageSvg: выводит строку «Стеклопакет» и экранирует XML-символы', () => {
  const p = parseProject(withElement({ glassUnit: 'a<b&c>"\'d' }));
  const svg = elementPageSvg(p, 0);
  assert.ok(svg.includes('>Стеклопакет<'), 'нет подписи Стеклопакет');
  assert.ok(svg.includes('a&lt;b&amp;c&gt;&quot;&apos;d'), 'значение не экранировано');
  assert.ok(!svg.includes('<b&c>'));
});

test('elementPageSvg: не выводит «Стеклопакет», если поле не задано или это подоконник', () => {
  const plain = parseProject(withElement({}));
  assert.ok(!elementPageSvg(plain, 0).includes('Стеклопакет'));
  const sill = parseProject({ elements: [{ type: 'sill', width: 1500, height: 200 }] });
  sill.elements[0].glassUnit = '4-16-4';
  assert.ok(!elementPageSvg(sill, 0).includes('Стеклопакет'));
});

test('elementPageSvg: подпись стеклопакета переводится на uz и ky', () => {
  const p = parseProject(withElement({ glassUnit: '4-16-4' }));
  try{
    setPdfLang('uz');
    const uzLabel = pdfT('glassUnit');
    const uz = elementPageSvg(p, 0);
    assert.notEqual(uzLabel, 'Стеклопакет');
    assert.ok(uz.includes(`>${uzLabel}<`) && !uz.includes('Стеклопакет') && uz.includes('4-16-4'));

    setPdfLang('ky');
    const kyLabel = pdfT('glassUnit');
    const ky = elementPageSvg(p, 0);
    assert.ok(kyLabel.length > 0 && ky.includes(`>${kyLabel}<`) && ky.includes('Өлчөм') && ky.includes('4-16-4'));
  }finally{ setPdfLang('ru'); }
});

test('elementPageSvg: все 9 строк с длинным стеклопакетом и цветом помещаются на A4 (y <= 1664)', () => {
  const expectedLabels = ['Размер', 'Количество', 'Конструкция', 'Площадь', 'Цвет окна', 'Стеклопакет', 'Цвет профиля', 'Подоконник', 'Москитная сетка'];
  const cases: [string, string][] = [
    ['ral7016', GU_40],
    ['ral7016', GU_40_SPACED],
    ['oak_golden', GU_40]
  ];
  for(const [color, glassUnit] of cases){
    const p = parseProject(withElement({ color, glass: 'darkgrey', glassUnit, sill: true, net: true }));
    const svg = elementPageSvg(p, 0);
    for(const label of expectedLabels) assert.ok(svg.includes(`>${label}<`), `нет строки «${label}» (${color})`);
    const ys = Array.from(svg.matchAll(/<text\b[^>]*\by="([\d.]+)"/g), m => Number(m[1]));
    const maxY = Math.max(...ys);
    assert.ok(ys.length > 0 && maxY <= 1664, `текст вышел за нижнее поле A4: maxY=${maxY} (${color}, ${glassUnit})`);
  }
});

test('POST /api/v1/generate-window-pdf?format=georomb сохраняет glassUnit и отклоняет >40 символов (400 invalid_project)', async () => {
  await withApp({}, async base => {
    const okRes = await post(base, V1 + '?format=georomb', withElement({ glassUnit: '  4И-10-4-10-4  ' }));
    assert.equal(okRes.status, 200);
    const data = await okRes.json() as { projects: { elements: { glassUnit?: string }[] }[] };
    assert.equal(data.projects[0].elements[0].glassUnit, '4И-10-4-10-4');

    const badRes = await post(base, V1 + '?format=georomb', withElement({ glassUnit: 'X'.repeat(41) }));
    assert.equal(badRes.status, 400);
    assert.equal(((await badRes.json()) as { error: string }).error, 'invalid_project');
  });
});

test('GET /openapi.json описывает Element.properties.glassUnit (string, maxLength: 40)', async () => {
  await withApp({}, async base => {
    const res = await fetch(base + '/openapi.json');
    assert.equal(res.status, 200);
    const spec = await res.json() as { components: { schemas: { Element: { properties: Record<string, { type?: string; maxLength?: number }> } } } };
    const prop = spec.components.schemas.Element.properties.glassUnit;
    assert.ok(prop, 'нет components.schemas.Element.properties.glassUnit');
    assert.equal(prop.type, 'string');
    assert.equal(prop.maxLength, 40);
  });
});

test('docs/api.md документирует поле glassUnit', () => {
  const md = readFileSync(new URL('../../docs/api.md', import.meta.url), 'utf8');
  assert.ok(md.includes('glassUnit'));
});
