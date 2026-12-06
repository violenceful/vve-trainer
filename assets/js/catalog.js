import { examTitles, sections } from '../../data/theory.js';
import { banks } from '../../data/tests.js';
import { sources, theorySources, testSources } from '../../data/sources.js';

export { examTitles, sections };
export const cards = sections.flatMap((section) => section.items.map((record) => ({
  ...record, section: section.short, sectionTitle: section.title, exam: record.q[0]
}))).sort((a, b) => a.exam - b.exam);
export const cardById = new Map(cards.map((card) => [card.id, card]));
export const questions = Object.values(banks).flatMap((bank) => bank.questions.map((record) => ({
  ...record, card: cardById.get('v' + String(record.exam_question).padStart(2, '0'))
}))).sort((a, b) => a.card.exam - b.card.exam || a.id.localeCompare(b.id));
export const questionById = new Map(questions.map((question) => [question.id, question]));
const sourceByKey = new Map(sources.map((source) => [source.key, source]));

export function references(kind, id) {
  const keys = (kind === 'test' ? testSources : theorySources)[id] ?? [];
  return keys.map((key) => sourceByKey.get(key));
}

export function shuffle(items, random = Math.random) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const at = Math.floor(random() * (i + 1));
    [result[i], result[at]] = [result[at], result[i]];
  }
  return result;
}
