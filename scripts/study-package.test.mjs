import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('../src/services/importers/studyPackage.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
const { parseStudyPackage } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
const example = JSON.parse(await readFile(new URL('../public/jiyomi-study-example.json', import.meta.url), 'utf8'));
const fresh = () => structuredClone(example);

test('the downloadable study example and the schema example in the AI prompt both validate', async () => {
  const parsed = parseStudyPackage(JSON.stringify(example));
  assert.equal(parsed.articles[0].paragraphs.length, 2);
  assert.deepEqual(parsed.articles[0].flashcards.map((card) => card.kind), ['word', 'word', 'phrase', 'phrase']);
  const prompt = await readFile(new URL('../public/jiyomi-ai-import-prompt.txt', import.meta.url), 'utf8');
  const json = prompt.slice(prompt.indexOf('{\n  "format"'), prompt.indexOf('\nCHECK BEFORE RETURNING THE FILE')).trim();
  assert.equal(parseStudyPackage(json).articles[0].flashcards.length, 2);
  assert.match(prompt, /JAPANESE ARTICLE FOLLOWS/);
});

test('the parser preserves all original paragraph text, Unicode, reference text, notes and local IDs', () => {
  const file = fresh();
  file.articles[0].paragraphs[0].japanese += '\n「追加の文」です。😀';
  const parsed = parseStudyPackage('\ufeff```json\n' + JSON.stringify(file) + '\n```');
  assert.equal(parsed.articles[0].paragraphs[0].japanese, file.articles[0].paragraphs[0].japanese);
  assert.equal(parsed.articles[0].flashcards[2].note, file.articles[0].flashcards[2].note);
  assert.equal(parsed.articles[0].paragraphs[1].english, file.articles[0].paragraphs[1].english);
});

test('invalid formats, missing translations, duplicate paragraph IDs and broken card anchors are rejected', () => {
  assert.throws(() => parseStudyPackage('{bad'), /valid JSON/);
  for (const change of [
    (file) => { file.format = 'jiyomi-backup'; },
    (file) => { delete file.articles[0].paragraphs[1].english; },
    (file) => { file.articles[0].paragraphs[1].id = 'p1'; },
    (file) => { file.articles[0].flashcards[0].paragraphId = 'missing'; },
    (file) => { file.articles[0].flashcards[0].expression = '文章にない言葉'; },
    (file) => { file.articles[0].flashcards[0].sentence = 'This is invented.'; },
    (file) => { file.articles[0].flashcards.push(file.articles[0].flashcards[0]); },
    (file) => { file.articles[0].flashcards[0].kind = 'unsupported'; },
    (file) => { delete file.articles[0].flashcards[0].reading; },
  ]) {
    const file = fresh(); change(file);
    assert.throws(() => parseStudyPackage(JSON.stringify(file)));
  }
});

test('file limits apply to the whole package and an empty article cannot silently import', () => {
  const file = fresh(); file.articles[0].paragraphs = [];
  assert.throws(() => parseStudyPackage(JSON.stringify(file)), /at least one paragraph/);
  assert.throws(() => parseStudyPackage(JSON.stringify({ ...fresh(), articles: [] })), /between 1 and 100/);
  const large = fresh(); large.articles = Array.from({ length: 101 }, () => example.articles[0]);
  assert.throws(() => parseStudyPackage(JSON.stringify(large)), /between 1 and 100/);
  const longText = fresh(); longText.articles[0].paragraphs[0].japanese = 'あ'.repeat(4_000_000);
  assert.throws(() => parseStudyPackage(JSON.stringify(longText)), /10 MB/);
});
