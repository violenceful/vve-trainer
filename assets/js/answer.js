import { shuffle } from './catalog.js';
import { sourceDetails, theoryBody } from './theory.js';
import { button, details, element } from './ui.js';

export function choiceAnswer(question, { onGrade, onNext, canSkip = false }) {
  const root = element('div');
  const options = element('div', 'options');
  options.setAttribute('role', 'group');
  options.setAttribute('aria-label', 'Варианты ответа');
  const controls = element('div', 'actions');
  const feedback = element('div', 'feedback');
  feedback.setAttribute('role', 'status');
  feedback.hidden = true;
  const related = details('Связанная теория', element('h3', '', question.card.title), theoryBody(question.card));
  const cardSources = sourceDetails('card', question.card);
  if (cardSources) related.append(cardSources);
  related.hidden = true;
  const testSources = sourceDetails('test', question);
  testSources.hidden = true;
  let selected = null;
  let checked = false;
  const shuffled = shuffle(question.options);
  const buttons = shuffled.map((option, index) => {
    const choice = element('button', 'option');
    choice.type = 'button';
    choice.setAttribute('aria-pressed', 'false');
    choice.append(element('span', 'option-label', 'АБВГ'[index]), element('span', '', option.text));
    choice.addEventListener('click', () => {
      if (checked) return;
      selected = option.value;
      buttons.forEach((node, at) => node.setAttribute('aria-pressed', String(shuffled[at].value === selected)));
      check.disabled = false;
    });
    return choice;
  });
  const check = button('Проверить', async () => {
    if (selected === null || checked) return;
    checked = true;
    check.disabled = true;
    next.disabled = true;
    const correct = selected === question.correct;
    buttons.forEach((node, index) => {
      const value = shuffled[index].value;
      node.disabled = true;
      const isKey = value === question.correct;
      if (isKey) node.classList.add('correct');
      else if (value === selected) node.classList.add('incorrect');
      const label = isKey ? 'Правильный вариант. ' : value === selected ? 'Ваш вариант. ' : '';
      node.lastElementChild.append(element('span', 'option-note', label
        + (isKey ? question.explanation : question.wrong_explanations[value])));
    });
    feedback.classList.add(correct ? 'correct' : 'incorrect');
    feedback.append(element('p', '', correct ? 'Верно.' : 'Неверно. Правильный ответ выделен.'));
    feedback.hidden = false;
    related.hidden = false;
    testSources.hidden = false;
    next.textContent = 'Дальше';
    const result = await onGrade(correct);
    if (result) feedback.append(element('p', '', result));
    check.hidden = true;
    next.disabled = false;
    next.hidden = false;
    if (root.isConnected && root.getClientRects().length) next.focus({ preventScroll: true });
  });
  check.disabled = true;
  const next = button(canSkip ? 'Пропустить' : 'Дальше', () => onNext(checked), true);
  next.hidden = !canSkip;
  options.append(...buttons);
  controls.append(check, next);
  root.append(options, controls, feedback, related, testSources);
  return root;
}

export function writtenAnswer(card, { onGrade, onSkip }) {
  const root = element('div');
  const input = element('textarea');
  input.placeholder = 'Напишите формулировку своими словами';
  input.setAttribute('aria-label', 'Ваш письменный ответ');
  const controls = element('div', 'actions');
  const compare = element('div', 'feedback');
  compare.hidden = true;
  compare.append(element('h3', '', 'Эталонная формулировка'), theoryBody(card));
  const sources = sourceDetails('card', card);
  if (sources) compare.append(sources);
  const rate = element('div', 'actions');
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
  const reveal = button('Показать ответ', () => {
    input.readOnly = true;
    reveal.hidden = true;
    compare.hidden = false;
  });
  const skip = onSkip ? button('Пропустить', onSkip, true) : null;
  controls.append(reveal);
  if (skip) controls.append(skip);
  root.append(input, controls, compare);
  return root;
}
