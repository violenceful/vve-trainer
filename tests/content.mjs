import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const BASE_COMMIT = 'e413c72333bf3d9d7faed000efaf1816e185077c';
const BASE_HASH = '059fa8dc583dc8c93d565fa83c44d04a940896c43ec1e2f14ebe9af4eed30dba';
const PACKAGE_HASH = 'dccc1189f0dcada29b805b6911f7c42b06ad6bf813f41f3bf518ec7396e39663';
const root = new URL('../', import.meta.url);
const [packagePath, mode] = process.argv.slice(2);
if (!packagePath || (mode !== undefined && mode !== '--write')) {
  throw new Error('Использование: node tests/content.mjs путь/VE-A001_Content_v1.1.json [--write]');
}

const hash = (value) => createHash('sha256').update(value).digest('hex');
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  }
  return value;
}

const original = execFileSync('git', ['show', BASE_COMMIT + ':index.html'], { cwd: root });
const bytes = readFileSync(packagePath);
assert.equal(hash(original), BASE_HASH, 'SHA-256 исходного HTML');
assert.equal(hash(bytes), PACKAGE_HASH, 'SHA-256 VE-A001 v1.1');
const pack = JSON.parse(bytes);
assert.equal(pack.base.sha256, BASE_HASH);
assert.deepEqual(pack.canonical_record_sha256.separators, [',', ':']);
const html = original.toString('utf8');

function extract(name) {
  const pattern = new RegExp('^var ' + name + ' = ([\\s\\S]+?)^([}\\]])\\s*;', 'm');
  const match = html.match(pattern);
  assert.ok(match, name);
  // Only the data literals in the SHA-256 verified Git blob are evaluated.
  return JSON.parse(JSON.stringify(runInNewContext('(' + match[1] + match[2] + ')', {}, { timeout: 1000 })));
}

const sections = extract('SECTIONS');
const examTitles = extract('QNAMES');
const banks = Object.fromEntries(['RAW_QUESTIONS', 'RAW_QUESTIONS_2', 'RAW_QUESTIONS_3', 'RAW_QUESTIONS_4',
  'RAW_QUESTIONS_5'].map((name) => [name, extract(name)]));
const refs = new Set(pack.sources.map((source) => source.key));
assert.equal(refs.size, pack.sources.length);
for (const source of pack.sources) {
  assert.ok(source.label && source.summary && source.urls.length);
  for (const url of source.urls) assert.equal(new URL(url).protocol, 'https:', url);
}

function replace(records, ops, targetType, examOf) {
  const before = new Map(records.map(({ record, group }) => [record.id, { record, group }]));
  assert.equal(before.size, records.length);
  const applied = new Map();
  for (const { op, target, before_sha256, replacement, source_refs } of ops) {
    assert.ok(!applied.has(target.id), target.id);
    assert.equal(op, targetType === 'section' ? 'replace_theory_card' : 'replace_test_record');
    const existing = before.get(target.id);
    assert.equal(existing.group, target[targetType], target.id);
    assert.equal(hash(JSON.stringify(canonical(existing.record))), before_sha256, target.id);
    assert.equal(replacement.id, target.id);
    assert.equal(examOf(existing.record), target.exam_question, target.id);
    assert.equal(examOf(replacement), target.exam_question, target.id);
    assert.ok(source_refs.every((key) => refs.has(key)), target.id);
    if (targetType === 'bank') assert.equal(replacement.correct, existing.record.correct, target.id);
    applied.set(target.id, replacement);
  }
  return applied;
}

assert.equal(pack.operations.theory.length, 28);
assert.equal(pack.operations.tests.length, 276);
const cards = sections.flatMap((section) => section.items.map((record) => ({ record, group: section.short })));
const tests = Object.entries(banks).flatMap(([group, bank]) => bank.questions.map((record) => ({ record, group })));
const newCards = replace(cards, pack.operations.theory, 'section', (record) => record.q[0]);
const newTests = replace(tests, pack.operations.tests, 'bank', (record) => record.exam_question);
for (const section of sections) section.items = section.items.map((record) => newCards.get(record.id) ?? record);
for (const bank of Object.values(banks)) bank.questions = bank.questions.map((record) => newTests.get(record.id) ?? record);

const allTests = Object.values(banks).flatMap((bank) => bank.questions);
const allCards = sections.flatMap((section) => section.items);
const count = {};
let options = 0;
let explanations = 0;
for (const record of allTests) {
  const { exam_question: exam, options: answers, correct } = record;
  assert.ok(allCards.some((card) => card.id === 'v' + String(exam).padStart(2, '0') && card.q.includes(exam)));
  assert.equal(record.source.exam_question, exam, record.id);
  assert.deepEqual(answers.map((answer) => answer.value).sort(), ['A', 'B', 'C', 'D'], record.id);
  assert.equal(new Set(answers.map((answer) => answer.text)).size, 4, record.id);
  assert.ok(answers.every((answer) => answer.text.trim()), record.id);
  assert.ok(record.explanation.trim() && answers.some((answer) => answer.value === correct), record.id);
  assert.deepEqual(Object.keys(record.wrong_explanations).sort(), ['A', 'B', 'C', 'D'].filter((value) => value !== correct), record.id);
  assert.ok(Object.values(record.wrong_explanations).every((explanation) => explanation.trim()), record.id);
  count[exam] = (count[exam] ?? 0) + 1;
  options += answers.length;
  explanations += 1 + Object.keys(record.wrong_explanations).length;
}
assert.deepEqual(count, pack.checks.count_by_topic);
assert.deepEqual([allCards.length, allTests.length, options, explanations], [28, 280, 1120, 1120]);
assert.deepEqual(tests.map(({ record }) => record.id).filter((id) => !newTests.has(id)).sort(),
  ['vve_14_01', 'vve_20_01', 'vve_24_01', 'vve_28_01']);

const archiveIds = pack.progress_audit_v1_1.archive_combined;
const archiveByPolicy = pack.operations.tests.filter((op) => op.progress.policy === 'archive_old_test_entry')
  .map((op) => op.target.id);
assert.equal(archiveIds.length, 75);
assert.deepEqual([...new Set(archiveIds)].sort(), archiveByPolicy.sort());
const references = (operations) => Object.fromEntries(operations.map((op) => [op.target.id, op.source_refs]));
// VE-R001 bibliography: keep the approved links and identify their actual publications.
const bibliography = {
  NC: 'Anna Frebel, From Nuclei to the Cosmos: Tracing Heavy-Element Production with the Oldest Stars, Annual Review of Nuclear and Particle Science 68, 237–269, 2018',
  SP: 'Vangioni-Flam, Cassé, Audouze, Lithium–beryllium–boron: origin and evolution, Physics Reports 333–334, 365–387, 2000'
};
const exportsByFile = {
  'theory.js': { sections, examTitles },
  'tests.js': { banks },
  'sources.js': {
    sources: pack.sources.map((source) => ({ ...source, label: bibliography[source.key] ?? source.label })),
    theorySources: references(pack.operations.theory),
    testSources: references(pack.operations.tests)
  },
  'revision.js': { revision: 'VE-A001 v1.1', archiveIds }
};

for (const [file, bindings] of Object.entries(exportsByFile)) {
  const destination = new URL('data/' + file, root);
  const content = '// Сгенерировано tests/content.mjs из утверждённого VE-A001 v1.1.\n\n' +
    Object.entries(bindings).map(([name, value]) => 'export const ' + name + ' = ' + JSON.stringify(value, null, 2) + ';\n')
      .join('\n');
  if (mode === '--write') writeFileSync(destination, content);
  assert.equal(readFileSync(destination, 'utf8').replace(/\r\n/g, '\n'), content, file);
}
console.log('VE-A001 v1.1: 304 исходных хеша, 28 карточек, 280 ключей, 1 120 вариантов и объяснений, 75 ID архива.');
