import { choiceAnswer, writtenAnswer } from './answer.js';
import { cardById, questionById, shuffle } from './catalog.js';
import { DAY, gradeReview } from './review.js';
import { bindFilters, button, byId, element, picker, questionCard } from './ui.js';

function timeLabel(due, now) {
  const remaining = due - now;
  if (remaining <= 0) return 'К повторению сейчас';
  return remaining < DAY ? 'Через ' + Math.ceil(remaining / 3600000) + ' ч'
    : 'Через ' + Math.ceil(remaining / DAY) + ' дн.';
}

export function initErrors(progress, refreshBadge) {
  const status = byId('error-status');
  const content = byId('error-content');
  const mode = picker(byId('error-mode'), 'Список', [{ id: 'one', title: 'По одной' }], reset);
  const type = picker(byId('error-type'), 'Все типы',
    [{ id: 'test', title: 'Тесты' }, { id: 'recall', title: 'Формулировки' }], reset);
  const clear = byId('errors-clear');
  const confirm = byId('clear-dialog');
  let reviewing = false;
  let session = [];
  let index = 0;
  let completed = '';
  const filter = bindFilters(byId('errors'), reset);

  function entries() {
    const found = [];
    for (const kind of ['test', 'recall']) {
      const catalog = kind === 'test' ? questionById : cardById;
      for (const [id, record] of Object.entries(progress.errors[kind])) {
        const item = catalog.get(id);
        if (!item) continue;
        found.push({ kind, item, record, card: kind === 'test' ? item.card : item,
          title: kind === 'test' ? item.question : item.title });
      }
    }
    return found.sort((a, b) => a.record.due - b.record.due || a.card.exam - b.card.exam);
  }

  function reset() {
    reviewing = false;
    completed = '';
    render();
  }

  function showReview(entry, advance) {
    const { card, kind, item, title } = entry;
    reviewing = true;
    const node = questionCard(card, title, item.id);
    const grade = async (correct) => {
      const result = await progress.updateErrors((errors) => gradeReview(errors, kind, item.id, correct));
      refreshBadge();
      return result;
    };
    if (kind === 'test') node.append(choiceAnswer(item, { onGrade: grade, onNext: advance }));
    else node.append(writtenAnswer(card, {
      onGrade: async (correct) => {
        const result = await grade(correct);
        if (!node.isConnected) return;
        node.append(element('p', 'feedback ' + (correct ? 'correct' : 'incorrect'), result),
          button('Дальше', advance, true));
      }
    }));
    const controls = element('div', 'actions');
    controls.append(button('Закончить повторение', reset, true));
    content.replaceChildren(node, controls);
  }

  function renderOne() {
    while (index < session.length) {
      const entry = session[index];
      const record = progress.errors[entry.kind][entry.item.id];
      if (record && record.due <= Date.now()) {
        status.textContent = 'Повторение ' + (index + 1) + ' из ' + session.length + '.';
        showReview(entry, () => {
          index++;
          renderOne();
        });
        return;
      }
      index++;
    }
    reviewing = false;
    completed = 'Сессия повторения завершена. ';
    render();
  }

  function render() {
    const all = entries();
    const activeType = type.getValue();
    const filtered = all.filter((entry) => (!activeType || activeType === entry.kind) && filter.matches(entry.card));
    const now = Date.now();
    const due = filtered.filter((entry) => entry.record.due <= now);
    clear.hidden = Object.values(progress.errors).every((group) => Object.keys(group).length === 0);
    status.textContent = completed + (filtered.length ? 'Записей: ' + filtered.length + ' · К повторению сейчас: ' + due.length + '.'
      : all.length ? 'По выбранным фильтрам ошибок нет.' : 'Ошибок пока нет.');
    const start = button('Повторить сейчас (' + due.length + ')', () => {
        completed = '';
        session = shuffle(due);
        index = 0;
        renderOne();
    });
    start.disabled = !due.length;
    if (mode.getValue() === 'one') {
      if (filtered.length && !due.length) {
        content.replaceChildren(start, element('p', 'summary upcoming', 'Ближайшее повторение. ' + timeLabel(filtered[0].record.due, now) + '.'));
      } else content.replaceChildren(start);
      return;
    }
    const rows = filtered.map((entry) => {
      const row = element('article', 'mrow error-row');
      row.dataset.itemId = entry.item.id;
      const title = element('div', 'mrow-t', entry.title);
      title.append(element('small', '', (entry.kind === 'test' ? 'Тест' : 'Формулировка')
        + ' · Вопрос ' + entry.card.exam + ' · Ошибок: ' + entry.record.wrong));
      if (entry.record.due <= now) title.append(button('Повторить', () => showReview(entry, reset), true));
      row.append(title, element('span', 'mrow-s', timeLabel(entry.record.due, now)));
      return row;
    });
    const list = element('div', 'mlist');
    list.append(...rows);
    content.replaceChildren(start, list);
  }

  clear.addEventListener('click', () => {
    confirm.returnValue = 'cancel';
    confirm.showModal();
  });
  confirm.addEventListener('close', async () => {
    if (confirm.returnValue !== 'clear') return;
    await progress.updateErrors((errors) => {
      errors.test = {};
      errors.recall = {};
    });
    refreshBadge();
    reset();
  });
  render();
  return {
    entries,
    refresh: () => {
      if (!reviewing) render();
    }
  };
}
