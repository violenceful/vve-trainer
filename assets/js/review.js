export const DAY = 24 * 60 * 60 * 1000;
const intervals = [1, 3, 7];

export function recordMistake(errors, kind, id, now = Date.now()) {
  const wrong = errors[kind][id]?.wrong ?? 0;
  errors[kind][id] = { box: 0, due: now, wrong: wrong + 1 };
}

export function gradeReview(errors, kind, id, correct, now = Date.now()) {
  const record = errors[kind][id];
  if (!record || record.due > now) return 'Задание уже обработано.';
  if (!correct) {
    recordMistake(errors, kind, id, now);
    return 'Доступно для повторения сейчас.';
  }
  const days = intervals[record.box];
  if (days === undefined) {
    delete errors[kind][id];
    return 'Освоено. Цикл повторений завершён.';
  }
  errors[kind][id] = { box: record.box + 1, due: now + days * DAY, wrong: record.wrong };
  return 'Следующее повторение через ' + days + ' дн.';
}
