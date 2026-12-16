import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

// The model only imports TypeScript domain types, so it can run without a DOM or database.
const source = await readFile(new URL('../src/features/library/libraryModel.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } });
const { defaultLibraryPreferences, validLibraryPreferences, readingProgress, readingStatus, librarySeries, selectLibrary } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);

test('progress uses saved finite values, clamps boundaries, and never fabricates reading activity', () => {
  assert.equal(readingProgress(), 0);
  for (const [input, expected] of [[NaN, 0], [Infinity, 0], [-.3, 0], [.37, .37], [1.2, 1]]) assert.equal(readingProgress({ progress: input }), expected);
  assert.equal(readingStatus(0), 'not-started'); assert.equal(readingStatus(.01), 'in-progress'); assert.equal(readingStatus(1), 'completed');
});
test('series groups normalize assigned names, retain every record, and cannot collide with the ungrouped heading', () => {
  const documents = [{ id: 'a', series: 'Other readings' }, { id: 'b', series: ' OTHER READINGS ' }, { id: 'c', series: '   ' }, { id: 'd' }];
  const groups = librarySeries(documents, true);
  assert.deepEqual(groups.map((group) => group.documents.map((document) => document.id)), [['a', 'b'], ['c', 'd']]);
  assert.equal(new Set(groups.map((group) => group.key)).size, groups.length);
  assert.deepEqual(librarySeries(documents, false)[0].documents, documents);
});
test('search and filters combine within and across dimensions using real progress and collection membership', () => {
  const documents = [{ id: 'a', title: 'Alpha', author: 'Zoe', type: 'book' }, { id: 'b', title: 'Beta', source: 'Journal', type: 'article' }, { id: 'c', title: 'Gamma', type: 'book' }];
  const p = defaultLibraryPreferences(); p.collections = [{ id: 'weekend', name: 'Weekend', documentIds: ['a', 'b'] }];
  const positions = [{ documentId: 'a', progress: .4 }, { documentId: 'b', progress: 1 }];
  const ids = (prefs, query = '') => selectLibrary(documents, positions, prefs, query).map((document) => document.id);
  assert.deepEqual(ids(p, 'ＺＯＥ'), ['a']); assert.deepEqual(ids(p, 'weekend'), ['a', 'b']);
  p.filters = { types: ['book', 'article'], status: ['in-progress', 'completed'], collections: ['weekend'] };
  assert.deepEqual(ids(p), ['a', 'b']);
  p.filters.types = ['book']; assert.deepEqual(ids(p), ['a']);
  p.filters.status = ['not-started']; assert.deepEqual(ids(p), []);
  p.filters.collections = []; assert.deepEqual(ids(p), ['c']);
});
test('backup preference validation accepts defaults and rejects malformed or duplicate collection data', () => {
  const p = defaultLibraryPreferences(); assert.equal(validLibraryPreferences(p), true);
  assert.equal(validLibraryPreferences({ ...p, view: 'unknown' }), false);
  assert.equal(validLibraryPreferences({ ...p, filters: { ...p.filters, status: ['invented'] } }), false);
  const c = { id: 'a', name: 'Study', documentIds: ['doc'] };
  assert.equal(validLibraryPreferences({ ...p, collections: [c, c] }), false);
  assert.equal(validLibraryPreferences({ ...p, collections: [{ ...c, documentIds: [1] }] }), false);
});
