const fullHeader = 'lesson_id,group_id,teacher_id,room_id,subject_id,date,start_time,end_time';
const shortHeader = 'lesson_id,room_id,date,start_time,end_time';

// Поля проекта однострочные. Кавычки допускают запятые и удвоенные кавычки.
function fields(line, number) {
  const values = [];
  let rest = line;
  while (true) {
    const match = /^(?:"((?:[^"]|"")*)"|([^",]*))(,|$)/.exec(rest);
    if (!match) throw new Error('Строка ' + number + '. Проверьте кавычки в CSV.');
    values.push((match[1] ?? match[2]).replaceAll('""', '"').trim());
    if (!match[3]) return values;
    rest = rest.slice(match[0].length);
  }
}

function readRows(text, headers) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n?|\n/);
  const keys = fields(lines.shift(), 1);
  if (!headers.some(h => keys.length === h.split(',').length && h.split(',').every(k => keys.includes(k)))) {
    throw new Error('Неверные столбцы CSV. Ожидается заголовок ' + headers[0] + '.');
  }
  const rows = [];
  lines.forEach((line, i) => {
    if (!line.trim()) return;
    const values = fields(line, i + 2);
    if (values.length !== keys.length || values.includes('')) {
      throw new Error('Строка ' + (i + 2) + '. Заполните все ' + keys.length + ' полей.');
    }
    const row = { line: i + 2 };
    keys.forEach((key, index) => row[key] = values[index]);
    rows.push(row);
  });
  return rows;
}

async function download(url) {
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) throw new Error('Не удалось получить CSV с сервера.');
  return response.text();
}

export async function loadCatalogs(base) {
  const specs = {
    teachers: 'teacher_id,fio', subjects: 'subject_id,name',
    rooms: 'room_id,capacity', groups: 'group_id,size'
  };
  const catalogs = {};
  await Promise.all(Object.entries(specs).map(async ([name, header]) => {
    const [key, value] = header.split(',');
    const rows = readRows(await download(base + name + '.csv'), [header]);
    catalogs[name] = new Map(rows.map(row => [row[key], row[value]]));
  }));
  return catalogs;
}

export async function loadSchedule(url, catalogs) {
  if (!url) throw new Error('Сервер не предоставил расписание пользователя.');
  return parseSchedule(await download(url), catalogs);
}

export async function readUpload(file, catalogs) {
  if (!file || !/\.csv$/i.test(file.name)) throw new Error('Выберите файл с расширением .csv.');
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    throw new Error('Не удалось прочитать файл. Сохраните CSV в кодировке UTF-8.');
  }
  return parseSchedule(text, catalogs);
}

function parseSchedule(text, catalogs) {
  const rows = readRows(text, [fullHeader, shortHeader]);
  if (!rows.length) throw new Error('В файле нет занятий. Добавьте строки после заголовка.');
  const ids = new Set();
  const signatures = new Map();
  const references = [
    ['room_id', 'rooms', 'Аудитория'],
    ['group_id', 'groups', 'Группа'],
    ['subject_id', 'subjects', 'Предмет'],
    ['teacher_id', 'teachers', 'Преподаватель']
  ];
  const time = /^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/;
  for (const row of rows) {
    const prefix = 'Строка ' + row.line + '. ';
    const id = Number(row.lesson_id);
    if (!/^\d+$/.test(row.lesson_id) || !Number.isSafeInteger(id)) {
      throw new Error(prefix + 'Укажите целое число в lesson_id.');
    }
    if (ids.has(id)) throw new Error(prefix + 'Повторяется lesson_id ' + id + '.');
    ids.add(id);
    row.lesson_id = String(id);
    if (!/^\d{4}-\d\d-\d\d$/.test(row.date) || row.date.startsWith('0000') ||
        !Number.isFinite(Date.parse(row.date)) || !new Date(row.date).toISOString().startsWith(row.date)) {
      throw new Error(prefix + 'Проверьте дату. Ожидается существующая дата в формате ГГГГ-ММ-ДД.');
    }
    if (!time.test(row.start_time) || !time.test(row.end_time)) {
      throw new Error(prefix + 'Проверьте время начала и окончания. Формат — ЧЧ:ММ:СС.');
    }
    if (Object.values(row).some(value => /[\u0000-\u001f]/.test(value))) {
      throw new Error(prefix + 'Удалите управляющие символы из полей.');
    }

    row.subject = catalogs.subjects.get(row.subject_id) ?? (row.subject_id ? 'ID ' + row.subject_id : '—');
    row.teacher = catalogs.teachers.get(row.teacher_id) ?? (row.teacher_id ? 'ID ' + row.teacher_id : '—');
    row.warnings = [];
    if (row.start_time >= row.end_time) row.warnings.push('Время окончания должно быть позже времени начала.');
    if (row.start_time < '08:00:00' || row.end_time > '20:00:00') {
      row.warnings.push('Время занятия выходит за пределы учебного дня (ориентировочно 08:00–20:00).');
    }
    for (const [key, catalog, name] of references) {
      if (row[key] && !catalogs[catalog].has(row[key])) {
        row.warnings.push(name + ' ' + row[key] + ' отсутствует в файле ' + catalog + '.csv.');
      }
    }
    const signature = JSON.stringify(fullHeader.split(',').slice(1).map(key => row[key]));
    if (signatures.has(signature)) row.warnings.push('Повтор занятия № ' + signatures.get(signature) + '.');
    else signatures.set(signature, row.lesson_id);
  }
  return rows;
}

function encodeRow(values) {
  return values.map(value => '"' + String(value).replaceAll('"', '""') + '"').join(',');
}

export async function checkSchedule(url, rows) {
  const header = rows[0].group_id ? fullHeader : shortHeader;
  const keys = header.split(',');
  const csv = [header, ...rows.map(row => encodeRow(keys.map(key => row[key])))].join('\r\n');
  const data = new FormData();
  data.append('file', new Blob([csv], { type: 'text/csv' }), 'lessons-' + crypto.randomUUID() + '.csv');

  const response = await fetch(url, { method: 'POST', body: data });
  if (!response.ok) {
    if ([401, 403].includes(response.status)) throw new Error('Нет прав на проверку расписания.');
    throw new Error('Сервер не смог проверить CSV. Проверьте содержимое файла и повторите попытку.');
  }

  // /check возвращает HTML. Извлекаем только данные из строк шаблона result.html.
  const page = new DOMParser().parseFromString(await response.text(), 'text/html');
  const body = page.querySelector('#server-report tbody');
  if (!body) throw new Error('Не удалось прочитать результат проверки на сервере.');
  const byId = new Map(rows.map(row => [row.lesson_id, row]));
  return Array.from(body.rows, tr => {
    const { room, date, start, end, first, second } = tr.dataset;
    const lessons = [byId.get(first), byId.get(second)];
    if (!date || !start || !end || lessons.some(row => !row || row.room_id !== room)) {
      throw new Error('Сервер вернул конфликт, не соответствующий загруженным занятиям.');
    }
    return { type: 'room', date, start, end, room, lessons };
  });
}

export function exportReport(conflicts) {
  const lines = ['type,date,time_range,participants,lessons[]'];
  for (const item of conflicts) {
    const participants = ['room_id=' + item.room];
    for (const key of ['teacher_id', 'group_id']) {
      const ids = new Set(item.lessons.map(row => row[key]).filter(Boolean));
      if (ids.size) participants.push(key + '=' + [...ids].join(','));
    }
    lines.push(encodeRow([item.type, item.date, item.start + '-' + item.end,
      participants.join('; '), '[' + item.lessons.map(row => row.lesson_id).join(',') + ']']));
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob(['\uFEFF', lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  link.download = 'conflicts.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
