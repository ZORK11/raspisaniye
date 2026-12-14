export const byId = id => document.getElementById(id);
export const formatDate = date => date.split('-').reverse().join('.');
const formatTime = time => time.endsWith(':00') ? time.slice(0, 5) : time;
const interval = (start, end) => formatTime(start) + '–' + formatTime(end);
const pageSize = 5;
const periodFormat = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'
});

export function formatPeriod(rows) {
  if (!rows.length) return '';
  const first = new Date(rows[0].date);
  const last = new Date(rows[rows.length - 1].date);
  return periodFormat.formatRange(first, last).replace(/\s*г\.$/, '');
}

export function quantity(count, one, few, many) {
  const last = count % 10;
  const teens = count % 100 >= 11 && count % 100 <= 14;
  const word = teens ? many : last === 1 ? one : last >= 2 && last <= 4 ? few : many;
  return count + ' ' + word;
}

export const lessonCount = count => quantity(count, 'занятие', 'занятия', 'занятий');
export const conflictCount = count => quantity(count, 'конфликт', 'конфликта', 'конфликтов');

export function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function fillFilters(form, rows) {
  for (const select of form.querySelectorAll('select:not([name="type"])')) {
    const key = select.name;
    const values = new Map();
    for (const row of rows) {
      if (!row[key]) continue;
      let label = row[key];
      if (key === 'group_id') label = 'Группа ' + row.group_id;
      if (key === 'room_id') label = 'Аудитория ' + row.room_id;
      if (key === 'date') label = formatDate(row.date);
      if (key === 'teacher_id') label = row.teacher;
      values.set(row[key], label);
    }
    const options = [...values].sort(([a], [b]) => {
      const byName = key === 'teacher_id';
      return (byName ? values.get(a) : a).localeCompare(byName ? values.get(b) : b, 'ru', { numeric: true });
    });
    select.length = 1;
    for (const [id, label] of options) select.add(new Option(label, id));
    select.disabled = !values.size;
  }
}

export function paginate(prefix, items, page, onPage) {
  const start = (page - 1) * pageSize;
  const pages = Math.ceil(items.length / pageSize);
  const visible = items.slice(start, start + pageSize);
  if (prefix === 'report') byId('report-count').textContent = conflictCount(items.length);
  const nav = byId(prefix + '-pages');
  nav.replaceChildren();
  if (pages <= 1) return visible;

  function addButton(n, label, title) {
    const button = element('button', label);
    button.setAttribute('aria-label', title);
    if (n === page) button.setAttribute('aria-current', 'page');
    button.disabled = n < 1 || n > pages;
    button.onclick = () => {
      onPage(n);
      nav.querySelector('[aria-current]')?.focus({ preventScroll: true });
    };
    nav.append(button);
  }
  addButton(page - 1, 'Назад', 'Предыдущая страница');
  let previous = 0;
  for (let n = 1; n <= pages; n++) {
    if (n !== 1 && n !== pages && Math.abs(page - n) > 1) continue;
    if (previous && n > previous + 1) nav.append(element('span', '…'));
    addButton(n, n, 'Страница ' + n);
    previous = n;
  }
  addButton(page + 1, 'Далее', 'Следующая страница');
  return visible;
}

export function emptyRow(body, text, columns) {
  const cell = element('td', text, 'empty');
  cell.colSpan = columns;
  body.insertRow().append(cell);
}

function addRow(body, values) {
  const row = body.insertRow();
  for (const value of values) row.insertCell().append(value ?? '—');
  return row;
}

function shortName(name) {
  if (name.startsWith('ID ')) return name;
  const [last, ...names] = name.split(/\s+/);
  return names.length ? last + ' ' + names.map(word => word[0] + '.').join(' ') : last;
}

function openDialog(title) {
  byId('dialog-title').textContent = title;
  const body = byId('dialog-body');
  body.replaceChildren();
  byId('details').showModal();
  return body;
}

function warningList(body, rows) {
  for (const row of rows) {
    const block = element('div', undefined, 'detail');
    block.append(element('strong', 'Строка ' + row.line + ' · Занятие № ' + row.lesson_id));
    const subject = row.subject_id ? row.subject + ' · ' : '';
    block.append(element('p', subject + formatDate(row.date) + ' · ' + interval(row.start_time, row.end_time)));
    block.append(element('p', row.warnings.join(' '), 'warning'));
    body.append(block);
  }
}

export function showWarnings(rows) {
  const body = openDialog('Замечания к данным CSV');
  body.append(element('p', 'Проверьте эти данные в исходном файле. Занятия остаются в расписании и участвуют в проверке пересечений.'));
  warningList(body, rows);
}

function showConflicts(items) {
  const body = openDialog(items.length === 1 ? 'Подробности конфликта' : 'Конфликты занятия');
  for (const item of items) {
    const block = element('section', undefined, 'conflict-detail');
    block.append(element('h3', 'Аудитория ' + item.room + ' · ' + formatDate(item.date)));
    block.append(element('p', 'На одно время назначены два занятия. Пересечение ' + interval(item.start, item.end) + '.', 'danger'));
    for (const row of item.lessons) {
      const lesson = element('div', undefined, 'detail');
      lesson.append(element('strong', '№ ' + row.lesson_id + ' · ' + row.subject));
      lesson.append(element('p', interval(row.start_time, row.end_time) + ' · Группа ' + (row.group_id ?? '—') + ' · ' + row.teacher));
      if (row.warnings.length) lesson.append(element('p', row.warnings.join(' '), 'warning'));
      block.append(lesson);
    }
    body.append(block);
  }
}

export function lessonRow(row, conflicts, checked, newDate) {
  const warning = row.warnings.length > 0;
  const conflict = conflicts.length > 0;
  let label = checked ? 'Нет пересечений' : 'Не проверено';
  let style = checked ? 'ok' : '';
  if (warning) [label, style] = ['Замечание', 'warning'];
  if (conflict) [label, style] = ['Конфликт', 'bad'];
  const status = element(conflict || warning ? 'button' : 'span', label, 'status ' + style);
  if (warning && !conflict) status.title = row.warnings.join(' ');
  const teacher = element('span', shortName(row.teacher));
  teacher.title = row.teacher;
  const tr = addRow(byId('lessons'), [
    formatDate(row.date), interval(row.start_time, row.end_time), row.group_id,
    row.subject, teacher, row.room_id, status
  ]);
  if (newDate) tr.classList.add('new-date');
  if (conflict || warning) {
    status.setAttribute('aria-label', label + ' у занятия № ' + row.lesson_id + '. Подробнее');
    tr.classList.add('clickable');
    tr.onclick = () => conflict ? showConflicts(conflicts) : showWarnings([row]);
  }
}

export function reportRow(item) {
  const ids = item.lessons.map(row => '№ ' + row.lesson_id).join(', ');
  const button = element('button', 'Подробнее', 'link');
  button.setAttribute('aria-label', 'Подробнее о занятиях ' + ids);
  const participants = element('div', 'Аудитория ' + item.room);
  const groups = [...new Set(item.lessons.map(row => row.group_id).filter(Boolean))];
  const teachers = [...new Set(item.lessons.map(row => shortName(row.teacher)).filter(name => name !== '—'))];
  if (groups.length) participants.append(element('small', 'Гр. ' + groups.join(', ') + ' · ' + teachers.join(', ')));
  const tr = addRow(byId('report'), [
    'Аудитория', formatDate(item.date),
    interval(item.start, item.end), participants, ids, button
  ]);
  tr.className = 'clickable';
  tr.onclick = () => showConflicts([item]);
}
