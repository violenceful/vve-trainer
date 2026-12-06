import { cards, references, sections } from './catalog.js';
import { bindFilters, byId, details, element } from './ui.js';

const equations = /\bE₀ = mc²|АТФ \+ H₂O → АДФ \+ Pᵢ|ATP⁴⁻ \+ H₂O → ADP³⁻ \+ HPO₄²⁻ \+ H⁺|2 NH₄⁺ \+ 3 O₂ → 2 NO₂⁻ \+ 4 H⁺ \+ 2 H₂O|2 H₂O → O₂ \+ 4 H⁺ \+ 4 e⁻/gu;
const templates = new Map(cards.map((card) => {
  const template = document.createElement('template');
  template.innerHTML = card.html;
  return [card.id, template];
}));
const normalize = (value) => value.toLocaleLowerCase('ru').replaceAll('ё', 'е');
const haystacks = new Map(cards.map((card) => [card.id, normalize(card.title + ' ' +
  [...templates.get(card.id).content.children].map((node) => node.textContent).join(' '))]));

function decorateText(root, pattern, tag, className = '') {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const text = node.data;
    const matches = [...text.matchAll(pattern)];
    if (!matches.length) continue;
    const fragment = document.createDocumentFragment();
    let end = 0;
    for (const match of matches) {
      fragment.append(text.slice(end, match.index), element(tag, className, match[0]));
      end = match.index + match[0].length;
    }
    fragment.append(text.slice(end));
    node.replaceWith(fragment);
  }
}

export function theoryBody(card, terms = []) {
  const body = element('div', 'card-b theory');
  body.append(templates.get(card.id).content.cloneNode(true));
  for (const paragraph of body.querySelectorAll('p')) {
    const text = paragraph.textContent;
    let heading = text.match(/^[^.]{2,52}\.(?=\s)/u)?.[0];
    if (/^(?:Абиогенез|Рибозим|Бактериородопсин|Коацерваты|Бактерии)\s+—/u.test(text)) {
      paragraph.classList.add('definition');
      heading = text.split(' — ', 1)[0];
    } else if ((card.exam === 10 && /^(?:Схема|Цель|Результаты)\./u.test(text))
        || /^(?:Миллер \(|Хуан Оро|Коацерватные исследования|Гастрея Геккеля)/u.test(text)) {
      paragraph.classList.add('experiment');
    } else if (/^(?:Значение|Открытые вопросы|Логика курса|Независимость осей|Эволюционное значение)/u.test(text)) {
      paragraph.classList.add('conclusion');
    }
    if (heading && paragraph.firstChild?.nodeType === Node.TEXT_NODE
        && paragraph.firstChild.data.startsWith(heading)) {
      const start = paragraph.firstChild;
      start.splitText(heading.length);
      start.replaceWith(element('strong', '', heading));
    }
  }
  decorateText(body, equations, 'span', 'equation');
  if (terms.length) highlight(body, terms);
  return body;
}

function highlight(node, terms) {
  const escaped = terms.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll('е', '[её]'));
  decorateText(node, new RegExp(escaped.join('|'), 'giu'), 'mark');
}

export function sourceDetails(kind, item) {
  const science = kind === 'test'
    ? [...new Set([...references('card', item.card.id), ...references(kind, item.id)])]
    : references(kind, item.id);
  if (!science.length && kind !== 'test') return null;
  const list = element('ul');
  for (const source of science) {
    const row = element('li');
    source.urls.forEach((url, index) => {
      const link = element('a', '', index === 0 ? source.label : 'Дополнительная ссылка ' + (index + 1));
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      row.append(index ? ' · ' : '', link);
    });
    row.append(element('span', 'source-note', source.summary));
    list.append(row);
  }
  if (kind === 'test') {
    const source = item.source;
    const origin = element('li', '', source.file + ' · Вопрос ' + source.exam_question
      + (source.page_or_slide ? ' · ' + source.page_or_slide : ''));
    origin.append(element('span', 'source-note', source.note));
    list.append(origin);
  }
  const block = details('Научные источники', list);
  block.classList.add('sources');
  return block;
}

export function initNotes() {
  const search = byId('notes-search');
  const content = byId('notes-content');
  const filter = bindFilters(byId('notes'), render);
  function render() {
    const terms = [...new Set(normalize(search.value.trim()).split(/\s+/u).filter(Boolean))];
    const matches = cards.filter((card) => filter.matches(card) && terms.every((term) => haystacks.get(card.id).includes(term)));
    byId('notes-status').textContent = matches.length
      ? 'Найдено карточек: ' + matches.length + ' из ' + cards.length + '.'
      : 'Карточек не найдено. Измените запрос или фильтры.';
    const open = new Set([...content.querySelectorAll('details[open]')].map((node) => node.closest('article').dataset.itemId));
    const groups = [];
    for (const section of sections) {
      const items = matches.filter((card) => card.section === section.short);
      if (!items.length) continue;
      const header = element('header', 'sec');
      header.append(element('h2', 'sec-h', section.title));
      groups.push(header);
      for (const card of items) {
        const node = element('article', 'card');
        node.dataset.itemId = card.id;
        const title = element('h3', 'card-t', card.title);
        if (terms.length) highlight(title, terms);
        node.append(title, theoryBody(card, terms));
        const sources = sourceDetails('card', card);
        if (sources) {
          sources.open = open.has(card.id);
          node.append(sources);
        }
        groups.push(node);
      }
    }
    content.replaceChildren(...groups);
  }
  search.addEventListener('input', render);
  render();
}
