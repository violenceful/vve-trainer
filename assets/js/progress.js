import { archiveIds, revision } from '../../data/revision.js';

export const LEGACY_ERRORS_KEY = 'est-errors-v1';
export const ERRORS_KEY = 'est-progress-v2';
export const ARCHIVE_KEY = 'est-errors-archive-ve-a001-v1.1';
export const RECALL_KEY = 'est-recall-v1';
const THEME_KEY = 'theme';
const LOCK = 'vve-trainer-progress';
const emptyErrors = () => ({ test: {}, recall: {} });

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseRecord(raw) {
  if (raw === null) return {};
  const record = JSON.parse(raw);
  if (!isRecord(record)) throw new Error('Ожидался объект прогресса.');
  return record;
}

function readEnvelope(raw) {
  const data = parseRecord(raw);
  if (data.schema !== 2 || data.revision !== revision || !isRecord(data.errors?.test) || !isRecord(data.errors?.recall)) {
    throw new Error('Неизвестный формат ошибок.');
  }
  return data;
}

function legacyEntries(raw) {
  const data = parseRecord(raw);
  const entries = emptyErrors();
  for (const kind of ['test', 'recall']) {
    if (data[kind] === undefined) continue;
    if (!isRecord(data[kind])) throw new Error('Неизвестный формат прежних ошибок.');
    entries[kind] = data[kind];
  }
  return entries;
}

export function migrateProgress(storage, now = Date.now()) {
  const existing = storage.getItem(ERRORS_KEY);
  if (existing !== null) return readEnvelope(existing);

  const archiveRaw = storage.getItem(ARCHIVE_KEY);
  let archive;
  if (archiveRaw === null) {
    const snapshot = Object.fromEntries([LEGACY_ERRORS_KEY, RECALL_KEY, THEME_KEY].map((key) => [key, storage.getItem(key)]));
    const previous = legacyEntries(snapshot[LEGACY_ERRORS_KEY]);
    const archived = archiveIds.filter((id) => Object.hasOwn(previous.test, id))
      .map((id) => [id, previous.test[id]]);
    archive = { revision, createdAt: now, snapshot, test: Object.fromEntries(archived) };
    const encoded = JSON.stringify(archive);
    storage.setItem(ARCHIVE_KEY, encoded);
    if (storage.getItem(ARCHIVE_KEY) !== encoded) throw new Error('Резервная копия не подтверждена.');
  } else {
    archive = parseRecord(archiveRaw);
    if (archive.revision !== revision || !isRecord(archive.snapshot) || !isRecord(archive.test)
        || ![LEGACY_ERRORS_KEY, RECALL_KEY, THEME_KEY].every((key) => Object.hasOwn(archive.snapshot, key)
          && (archive.snapshot[key] === null || typeof archive.snapshot[key] === 'string'))) {
      throw new Error('Неизвестный формат резервной копии.');
    }
  }

  const errors = legacyEntries(archive.snapshot[LEGACY_ERRORS_KEY]);
  for (const id of archiveIds) delete errors.test[id];
  for (const kind of ['test', 'recall']) {
    const counter = kind === 'test' ? 'wrong' : 'missed';
    for (const [id, record] of Object.entries(errors[kind])) {
      const count = Number(isRecord(record) ? record[counter] ?? record.wrong : record);
      errors[kind][id] = { box: 0, due: now, wrong: Number.isSafeInteger(count) && count > 0 ? count : 1 };
    }
  }
  const data = { schema: 2, revision, errors };
  storage.setItem(ERRORS_KEY, JSON.stringify(data));
  return data;
}

function recallData(storage) {
  const data = parseRecord(storage.getItem(RECALL_KEY));
  if (data.known !== undefined && !isRecord(data.known)) throw new Error('Неизвестный формат формулировок.');
  return { ...data, known: data.known ?? {} };
}

export function createProgress({ storage, locks, onError = () => {} }) {
  let errors = emptyErrors();
  let known = {};
  let pending = Promise.resolve();
  let ready = false;
  const exclusive = (work) => {
    const task = pending.then(() => locks ? locks.request(LOCK, work) : work());
    pending = task.catch(onError);
    return pending;
  };
  return {
    get errors() { return errors; },
    get known() { return known; },
    start() {
      return exclusive(() => {
        try {
          errors = migrateProgress(storage).errors;
          ready = true;
        } catch {
          onError();
        }
        try {
          known = recallData(storage).known;
        } catch {
          onError();
        }
      });
    },
    reload(key) {
      return exclusive(() => {
        if (key === ERRORS_KEY) errors = readEnvelope(storage.getItem(ERRORS_KEY)).errors;
        if (key === RECALL_KEY) known = recallData(storage).known;
      });
    },
    updateErrors(change) {
      return exclusive(() => {
        let data;
        try {
          if (ready) data = readEnvelope(storage.getItem(ERRORS_KEY));
        } catch {
          ready = false;
          onError();
        }
        const updated = data?.errors ?? errors;
        const result = change(updated);
        errors = updated;
        if (data) {
          try {
            storage.setItem(ERRORS_KEY, JSON.stringify(data));
          } catch {
            ready = false;
            onError();
          }
        }
        return result;
      });
    },
    learn(id) {
      return exclusive(() => {
        known = { ...known, [id]: true };
        try {
          const previous = recallData(storage);
          previous.known[id] = true;
          known = previous.known;
          storage.setItem(RECALL_KEY, JSON.stringify(previous));
        } catch {
          onError();
        }
      });
    }
  };
}
