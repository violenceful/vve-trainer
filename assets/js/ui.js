import { cards, examTitles, sections } from './catalog.js';

export const byId = (id) => document.getElementById(id);

export function element(tag, className = '', text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function button(text, action, secondary = false) {
  const node = element('button', secondary ? 'button secondary' : 'button', text);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}

export function details(label, ...content) {
  const node = element('details');
  node.append(element('summary', '', label), ...content);
  return node;
}

export function questionCard(card, title, id = card.id) {
  const node = element('article', 'card');
  node.dataset.itemId = id;
  node.append(element('p', 'meta', card.sectionTitle + ' · Вопрос ' + card.exam),
    element('h2', '', title));
  return node;
}

export function bindFilters(panel, onChange) {
  const section = panel.querySelector('[data-section]');
  const exam = panel.querySelector('[data-exam]');
  const order = panel.querySelector('[data-order]');
  section.replaceChildren(new Option('Все разделы', ''),
    ...sections.map((entry) => new Option(entry.title, entry.short)));

  function updateExams() {
    const previous = exam.value;
    const available = cards.filter((card) => !section.value || card.section === section.value);
    exam.replaceChildren(new Option('Все вопросы', ''),
      ...available.map((card) => new Option('№ ' + card.exam + ' · ' + examTitles[card.exam], card.exam)));
    if (available.some((card) => String(card.exam) === previous)) exam.value = previous;
  }
  updateExams();
  section.addEventListener('change', () => {
    updateExams();
    onChange();
  });
  exam.addEventListener('change', onChange);
  order?.addEventListener('change', onChange);
  return {
    matches: (card) => (!section.value || section.value === card.section)
      && (!exam.value || Number(exam.value) === card.exam),
    get random() { return order?.value === 'random'; }
  };
}

export function bindTabs(onOpen) {
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  function activate(tab) {
    if (tab.getAttribute('aria-selected') === 'true') return;
    const start = tabs[0].parentElement.offsetTop;
    for (const candidate of tabs) {
      const active = candidate === tab;
      candidate.setAttribute('aria-selected', String(active));
      candidate.tabIndex = active ? 0 : -1;
      byId(candidate.getAttribute('aria-controls')).hidden = !active;
    }
    if (window.scrollY > start) window.scrollTo(0, start);
    onOpen(tab.getAttribute('aria-controls'));
  }
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => activate(tab));
    tab.addEventListener('keydown', (event) => {
      const positions = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 };
      if (!Object.hasOwn(positions, event.key)) return;
      event.preventDefault();
      const target = tabs[(positions[event.key] + tabs.length) % tabs.length];
      activate(target);
      target.focus({ preventScroll: true });
    });
  });
}
