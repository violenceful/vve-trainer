import { shuffle } from './catalog.js';
import { sourceDetails, theoryBody } from './theory.js';
import { button, element } from './ui.js';

let theoryCardCount = 0;

function relatedTheory(question) {
  const card = element('article', 'card related-theory');
  card.id = 'related-theory-' + ++theoryCardCount;
  card.hidden = true;
  card.append(element('h3', 'card-t', question.card.title), theoryBody(question.card), sourceDetails('test', question));
  const toggle = button('Связанная теория', () => {
    card.hidden = !card.hidden;
    toggle.setAttribute('aria-expanded', String(!card.hidden));
  }, true);
  toggle.classList.add('theory-toggle');
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-controls', card.id);
  const arrow = element('span', 'chapter-chevron');
  arrow.setAttribute('aria-hidden', 'true');
  toggle.append(arrow);
  return { card, toggle };
}

export function choiceAnswer(question, { onGrade, onNext, canSkip = false }) {
  const root = element('div');
  const options = element('div', 'opts');
  options.setAttribute('role', 'group');
  options.setAttribute('aria-label', 'Варианты ответа');
  const controls = element('div', 'actions');
  const { card: related, toggle } = relatedTheory(question);
  toggle.hidden = true;
  let selected = null;
  let checked = false;
  const shuffled = shuffle(question.options);
  const buttons = shuffled.map((option, index) => {
    const choice = element('button', 'opt option');
    choice.type = 'button';
    choice.setAttribute('aria-pressed', 'false');
    choice.append(element('span', 'opt-l', 'АБВГ'[index]), element('span', 'opt-t', option.text));
    choice.addEventListener('click', () => {
      if (checked) return;
      selected = option.value;
      buttons.forEach((node, at) => {
        const active = shuffled[at].value === selected;
        node.setAttribute('aria-pressed', String(active));
        node.classList.toggle('selected', active);
      });
      check.disabled = false;
    });
    return choice;
  });
  const check = button('Проверить ответ', async () => {
    if (selected === null || checked) return;
    checked = true;
    check.disabled = true;
    next.disabled = true;
    const correct = selected === question.correct;
    buttons.forEach((node, index) => {
      const value = shuffled[index].value;
      node.disabled = true;
      const isKey = value === question.correct;
      if (isKey) node.classList.add('ok', 'correct');
      else if (value === selected) node.classList.add('bad', 'incorrect');
      const label = isKey ? 'Правильный вариант. ' : value === selected ? 'Ваш вариант. ' : '';
      node.lastElementChild.append(element('span', 'option-note', label
        + (isKey ? question.explanation : question.wrong_explanations[value])));
    });
    toggle.hidden = false;
    next.removeAttribute('title');
    await onGrade(correct);
    check.hidden = true;
    next.disabled = false;
    next.hidden = false;
    if (root.isConnected && root.getClientRects().length) next.focus({ preventScroll: true });
  });
  check.disabled = true;
  const next = button('Следующий вопрос', () => onNext(checked));
  if (canSkip) next.title = 'Перейти без проверки';
  next.hidden = !canSkip;
  options.append(...buttons);
  controls.append(next);
  root.append(options, check, toggle, related, controls);
  return root;
}

export function writtenAnswer(card, { onGrade, onSkip }) {
  const root = element('div');
  const input = element('textarea');
  input.placeholder = 'Напишите формулировку своими словами';
  input.setAttribute('aria-label', 'Ваш письменный ответ');
  const controls = element('div', 'actions');
  const compare = element('article', 'card related-theory');
  compare.hidden = true;
  compare.append(element('h3', 'card-t', 'Эталонная формулировка'), theoryBody(card));
  const sources = sourceDetails('card', card);
  if (sources) compare.append(sources);
  const rate = element('div', 'row2');
  let graded = false;
  async function grade(correct) {
    if (graded) return;
    graded = true;
    rate.querySelectorAll('button').forEach((node) => { node.disabled = true; });
    if (skip) skip.disabled = true;
    await onGrade(correct, root);
  }
  rate.append(button('Знал', () => grade(true)), button('Не знал', () => grade(false), true));
  compare.append(rate);
  const reveal = button('Проверка', () => {
    input.readOnly = true;
    reveal.hidden = true;
    compare.hidden = false;
  });
  const skip = onSkip ? button('Следующий вопрос', onSkip, true) : null;
  if (skip) controls.append(skip);
  root.append(input, reveal, compare, controls);
  return root;
}
