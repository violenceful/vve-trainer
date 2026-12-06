import { initErrors } from './errors.js';
import { initRecall, initTest } from './practice.js';
import { createProgress, ERRORS_KEY, RECALL_KEY } from './progress.js';
import { recordMistake } from './review.js';
import { initNotes } from './theory.js';
import { bindTabs, byId } from './ui.js';

function storageWarning() {
  const warning = byId('storage-warning');
  warning.textContent = 'Не удалось сохранить или прочитать прогресс в браузере. Изменения могут пропасть после перезагрузки.';
  warning.hidden = false;
}

const storage = {
  getItem: (key) => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value)
};
window.addEventListener('trainer-storage-error', storageWarning);
const progress = createProgress({ storage, locks: navigator.locks, onError: storageWarning });
await progress.start();

let timer;
const badge = byId('error-count');
const errors = initErrors(progress, refresh);
function refresh() {
  clearTimeout(timer);
  const now = Date.now();
  const entries = errors.entries();
  const count = entries.filter((entry) => entry.record.due <= now).length;
  badge.textContent = count;
  badge.hidden = count === 0;
  byId('tab-errors').setAttribute('aria-label', count ? 'Ошибки, к повторению ' + count : 'Ошибки');
  const future = entries.find((entry) => entry.record.due > now);
  if (future) timer = setTimeout(refresh, future.record.due - now + 1);
  errors.refresh();
}

async function addError(kind, id) {
  await progress.updateErrors((current) => recordMistake(current, kind, id));
  refresh();
}

initNotes();
const refreshRecall = initRecall(progress, addError);
initTest(addError);
bindTabs((tab) => {
  if (tab === 'errors') refresh();
  if (tab === 'recall') refreshRecall();
});
refresh();

byId('authors').addEventListener('click', () => byId('authors-dialog').showModal());
window.addEventListener('focus', refresh);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refresh();
});
window.addEventListener('storage', async (event) => {
  if (event.key !== ERRORS_KEY && event.key !== RECALL_KEY) return;
  await progress.reload(event.key);
  if (event.key === ERRORS_KEY) refresh();
  else refreshRecall();
});
