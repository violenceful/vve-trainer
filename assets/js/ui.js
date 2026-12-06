import { cards, examTitles, sections } from './catalog.js';

export const byId = (id) => document.getElementById(id);

export function element(tag, className = '', text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function button(text, action, secondary = false) {
  const node = element('button', secondary ? 'btn alt' : 'btn', text);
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
  const node = element('article', 'exercise');
  node.dataset.itemId = id;
  const question = element('div', 'q');
  question.append(element('small', '', card.sectionTitle + ' · Вопрос ' + card.exam),
    element('h3', '', title));
  node.append(question);
  return node;
}

export function picker(host, allLabel, items, onChange, selectedId) {
  function labelTrigger() {
    host.querySelector('.chapter-picker-trigger').setAttribute('aria-label',
      host.getAttribute('aria-label') + ' — ' + host.querySelector('.chapter-current').textContent);
  }
  const control = window.MathLabChapterPicker.attach({
    element: host, allLabel, sections: items, selectedId, onChange(value) {
      labelTrigger();
      onChange(value);
    }
  });
  labelTrigger();
  return control;
}

export function bindFilters(panel, onChange) {
  const sectionHost = panel.querySelector('[data-section]');
  const examHost = panel.querySelector('[data-exam]');
  const order = panel.querySelector('[data-order]');
  let exam;
  let random = true;
  const section = picker(sectionHost, 'Все разделы',
    sections.map((entry) => ({ id: entry.short, title: entry.title })), () => {
      updateExams();
      onChange();
    });

  function updateExams() {
    const previous = exam?.getValue();
    exam?.destroy();
    const active = section.getValue();
    const available = cards.filter((card) => !active || card.section === active);
    exam = picker(examHost, 'Все вопросы', available.map((card) => ({
      id: String(card.exam), title: '№ ' + card.exam + ' · ' + examTitles[card.exam]
    })), onChange, previous);
  }
  updateExams();
  order?.addEventListener('click', () => {
    random = !random;
    order.textContent = random ? 'Порядок: случайно' : 'Порядок: по порядку';
    onChange();
  });
  return {
    matches: (card) => (!section.getValue() || section.getValue() === card.section)
      && (!exam.getValue() || Number(exam.getValue()) === card.exam),
    get random() { return random; }
  };
}

export function bindTabs(onOpen) {
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  function activate(tab) {
    if (tab.getAttribute('aria-selected') === 'true') return;
    for (const candidate of tabs) {
      const active = candidate === tab;
      candidate.setAttribute('aria-selected', String(active));
      candidate.tabIndex = active ? 0 : -1;
      byId(candidate.getAttribute('aria-controls')).hidden = !active;
    }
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
