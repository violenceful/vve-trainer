import { choiceAnswer, writtenAnswer } from './answer.js';
import { cards, questions, shuffle } from './catalog.js';
import { bindFilters, button, byId, element, questionCard } from './ui.js';

const order = (items, random) => random ? shuffle(items) : items;

export function initRecall(progress, addError) {
  const content = byId('recall-content');
  const status = byId('recall-status');
  const study = byId('recall-study');
  const repeat = byId('recall-repeat');
  let queue = [];
  let index = 0;
  let skipped = 0;
  let missed = 0;
  let repeating = false;
  const filter = bindFilters(byId('recall'), () => start(repeating));

  function summarize() {
    const available = cards.filter(filter.matches);
    const known = available.filter((card) => progress.known[card.id]);
    const position = index < queue.length ? 'Карточка ' + (index + 1) + ' из ' + queue.length + '. ' : '';
    status.textContent = position + 'Изучено ' + known.length + ' из ' + available.length + '.'
      + (missed ? ' Не знал: ' + missed + '.' : '') + (skipped ? ' Пропущено: ' + skipped + '.' : '');
    study.disabled = known.length === available.length;
    repeat.disabled = known.length === 0;
  }

  function start(repeatKnown) {
    repeating = repeatKnown;
    queue = order(cards.filter((card) => filter.matches(card) && Boolean(progress.known[card.id]) === repeating), filter.random);
    index = skipped = missed = 0;
    render();
  }

  function render() {
    summarize();
    const card = queue[index];
    if (!card) {
      const message = queue.length ? 'Сессия завершена.' : repeating
        ? 'В этом наборе пока нет изученных формулировок.'
        : 'Все формулировки в этом наборе изучены.';
      content.replaceChildren(element('p', 'card', message));
      return;
    }
    const node = questionCard(card, card.title);
    node.append(writtenAnswer(card, {
      onGrade: async (correct) => {
        if (correct) await progress.learn(card.id);
        else await addError('recall', card.id);
        if (!node.isConnected) return;
        if (!correct) missed++;
        index++;
        render();
      },
      onSkip: () => {
        skipped++;
        index++;
        render();
      }
    }));
    content.replaceChildren(node);
  }

  study.addEventListener('click', () => start(false));
  repeat.addEventListener('click', () => start(true));
  start(false);
  return summarize;
}

export function initTest(addError) {
  const content = byId('test-content');
  const status = byId('test-status');
  const restart = byId('test-restart');
  let queue = [];
  let incorrect = [];
  let index = 0;
  let right = 0;
  let skipped = 0;
  let retrying = false;
  const filter = bindFilters(byId('test'), () => start());

  function start(retry) {
    retrying = Boolean(retry);
    queue = retry ?? order(questions.filter((question) => filter.matches(question.card)), filter.random);
    incorrect = [];
    index = right = skipped = 0;
    render();
  }

  function renderResult() {
    status.textContent = 'Тест завершён.';
    const result = element('article', 'card');
    const rows = element('dl', 'stat-list');
    const percent = new Intl.NumberFormat('ru', { style: 'percent', maximumFractionDigits: 1 })
      .format(right / queue.length);
    for (const [label, value] of [['Правильные', right], ['Неправильные', incorrect.length], ['Пропущенные', skipped],
      ['Доля правильных', percent + ' (' + right + ' из ' + queue.length + ')']]) {
      const row = element('div');
      row.append(element('dt', '', label), element('dd', '', value));
      rows.append(row);
    }
    result.append(element('h2', '', retrying ? 'Итоги повторения ошибок' : 'Итоги теста'), rows,
      element('p', 'hint', 'В доле правильных учитываются все задания сессии, включая пропущенные.'));
    if (incorrect.length) {
      const actions = element('div', 'actions');
      actions.append(button('Повторить ошибки этой сессии', () => start(incorrect)));
      result.append(actions);
    }
    content.replaceChildren(result);
  }

  function render() {
    const question = queue[index];
    if (!question) {
      renderResult();
      return;
    }
    status.textContent = (retrying ? 'Повторение ошибок. ' : '') + 'Задание ' + (index + 1) + ' из ' + queue.length + '.';
    const node = questionCard(question.card, question.question, question.id);
    node.append(choiceAnswer(question, {
      canSkip: true,
      onGrade: async (correct) => {
        if (correct) right++;
        else {
          incorrect.push(question);
          await addError('test', question.id);
        }
      },
      onNext: (checked) => {
        if (!checked) skipped++;
        index++;
        render();
      }
    }));
    content.replaceChildren(node);
  }

  restart.addEventListener('click', () => start());
  start();
}
