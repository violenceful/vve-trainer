import assert from 'node:assert/strict';
import test from 'node:test';
import { archiveIds } from '../data/revision.js';
import { ARCHIVE_KEY, ERRORS_KEY, LEGACY_ERRORS_KEY, RECALL_KEY, createProgress, migrateProgress } from '../assets/js/progress.js';
import { DAY, gradeReview, recordMistake } from '../assets/js/review.js';

function memory(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value)
  };
}

const now = 1_800_000_000_000;
const retainedId = 'vve_14_01';
const legacyErrors = {
  test: { ...Object.fromEntries(archiveIds.map((id) => [id, { wrong: 8 }])), [retainedId]: { wrong: 3 } },
  recall: { v24: { missed: 2 } }
};

test('архивирует ровно 75 ID, сохраняет остальные счётчики, формулировки и тему', () => {
  const original = {
    [LEGACY_ERRORS_KEY]: JSON.stringify(legacyErrors),
    [RECALL_KEY]: JSON.stringify({ known: { v07: true, v11: true, v24: true } }),
    theme: 'dark'
  };
  const storage = memory(original);
  const { errors } = migrateProgress(storage, now);
  const archive = JSON.parse(storage.getItem(ARCHIVE_KEY));
  assert.deepEqual(archive.snapshot, original);
  assert.deepEqual(Object.keys(archive.test).sort(), [...archiveIds].sort());
  for (const id of archiveIds) assert.deepEqual(archive.test[id], { wrong: 8 });
  assert.deepEqual(errors.test, { [retainedId]: { box: 0, due: now, wrong: 3 } });
  assert.deepEqual(errors.recall, { v24: { box: 0, due: now, wrong: 2 } });
  for (const [key, value] of Object.entries(original)) assert.equal(storage.getItem(key), value);
});

test('миграция повторно открытого прогресса сохраняет новый счётчик и прежний снимок', async () => {
  const storage = memory({ [LEGACY_ERRORS_KEY]: JSON.stringify(legacyErrors) });
  const first = createProgress({ storage });
  await first.start();
  const snapshot = storage.getItem(ARCHIVE_KEY);
  await first.updateErrors((errors) => recordMistake(errors, 'test', archiveIds[0], now));
  await first.learn('v07');
  const reopened = createProgress({ storage });
  await reopened.start();
  assert.equal(storage.getItem(ARCHIVE_KEY), snapshot);
  assert.deepEqual(reopened.errors.test[archiveIds[0]], { box: 0, due: now, wrong: 1 });
  assert.equal(reopened.known.v07, true);
});

test('сбой записи новой схемы оставляет снимок и повторный запуск завершает перенос', () => {
  const legacy = JSON.stringify(legacyErrors);
  const storage = memory({ [LEGACY_ERRORS_KEY]: legacy });
  const interrupted = { ...storage, setItem(key, value) {
    if (key === ERRORS_KEY) throw new Error('Нет места');
    storage.setItem(key, value);
  } };
  assert.throws(() => migrateProgress(interrupted, now), /Нет места/);
  const snapshot = storage.getItem(ARCHIVE_KEY);
  assert.ok(snapshot);
  assert.equal(storage.getItem(ERRORS_KEY), null);
  assert.equal(storage.getItem(LEGACY_ERRORS_KEY), legacy);
  assert.equal(migrateProgress(storage, now + 5).errors.test[retainedId].wrong, 3);
  assert.equal(storage.getItem(ARCHIVE_KEY), snapshot);
});

test('сбой резервной записи или неизвестная текущая схема не перезаписывает прогресс', () => {
  const storage = memory({ [LEGACY_ERRORS_KEY]: 'исходная запись' });
  assert.throws(() => migrateProgress(storage));
  assert.equal(storage.getItem(ARCHIVE_KEY), null);
  storage.setItem(LEGACY_ERRORS_KEY, JSON.stringify(legacyErrors));
  assert.throws(() => migrateProgress({ ...storage, setItem() { throw new Error('Нет места'); } }), /Нет места/);
  assert.equal(storage.getItem(ERRORS_KEY), null);
  storage.setItem(ERRORS_KEY, '{"schema":3}');
  assert.throws(() => migrateProgress(storage), /Неизвестный формат/);
  assert.equal(storage.getItem(ERRORS_KEY), '{"schema":3}');
});

test('параллельные вкладки под блокировкой объединяют изменения', async () => {
  let pending = Promise.resolve();
  const locks = { request: (_key, action) => (pending = pending.then(action)) };
  const storage = memory();
  const tabs = [createProgress({ storage, locks }), createProgress({ storage, locks })];
  await Promise.all(tabs.map((tab) => tab.start()));
  await Promise.all(tabs.map((tab) => tab.updateErrors((errors) => recordMistake(errors, 'test', retainedId, now))));
  await tabs[0].reload(ERRORS_KEY);
  assert.equal(tabs[0].errors.test[retainedId].wrong, 2);
  await Promise.all(tabs.map((tab, i) => tab.learn(['v01', 'v02'][i])));
  await tabs[0].reload(RECALL_KEY);
  assert.deepEqual(tabs[0].known, { v01: true, v02: true });
});

for (const [kind, id] of [['test', retainedId], ['recall', 'v24']]) {
  test(kind + ' проходит 1/3/7, сбрасывается при новой ошибке и снимается после четвёртого правильного ответа', () => {
    const errors = { test: {}, recall: {} };
    recordMistake(errors, kind, id, now);
    gradeReview(errors, kind, id, true, now);
    assert.deepEqual(errors[kind][id], { box: 1, due: now + DAY, wrong: 1 });
    gradeReview(errors, kind, id, true, now);
    assert.equal(errors[kind][id].box, 1, 'не засчитывает досрочное повторение');
    gradeReview(errors, kind, id, false, now + DAY);
    assert.deepEqual(errors[kind][id], { box: 0, due: now + DAY, wrong: 2 });
    let instant = now + DAY;
    for (const [box, days] of [1, 3, 7].entries()) {
      gradeReview(errors, kind, id, true, instant);
      instant += days * DAY;
      assert.deepEqual(errors[kind][id], { box: box + 1, due: instant, wrong: 2 });
    }
    gradeReview(errors, kind, id, true, instant);
    assert.equal(errors[kind][id], undefined);
  });
}
