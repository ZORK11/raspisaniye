import { loadCatalogs, loadSchedule, readUpload, checkSchedule, exportReport } from './csv.js';
import {
  byId, element, fillFilters, paginate, lessonRow, reportRow, emptyRow,
  lessonCount, conflictCount, showWarnings, quantity, formatPeriod
} from './views.js';

const config = byId('workspace').dataset;
const scheduleFilters = byId('schedule-filters');
const reportFilters = byId('report-filters');
const defaultTitle = byId('schedule-title').textContent;
const fileInput = byId('file');
let catalogs;
let lessons = [];
let conflicts = [];
let checkedAt = '';
let busy = false;

function navigate() {
  const sections = [...document.querySelectorAll('section[data-title]')];
  const section = sections.find(item => '#' + item.id === location.hash) ?? byId('schedule');
  for (const item of sections) item.hidden = item !== section;
  const activePage = section.id === 'login' ? 'profile' : section.id;
  for (const link of document.querySelectorAll('[data-nav]')) {
    if (link.dataset.nav === activePage) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (section.id !== 'login') byId('login-form')?.reset();
  document.title = section.dataset.title + ' · Контроль расписания';
  byId('details').close();
  window.scrollTo(0, 0);
}

function matches(row, form) {
  return ['group_id', 'teacher_id', 'room_id', 'date'].every(key => {
    const value = form.elements[key].value;
    return !value || value === row[key];
  });
}

function renderSchedule(page = 1) {
  const search = byId('subject').value.trim().toLowerCase();
  const onlyConflicts = byId('only').checked;
  const byLesson = new Map();
  for (const conflict of conflicts) {
    for (const row of conflict.lessons) {
      if (!byLesson.has(row)) byLesson.set(row, []);
      byLesson.get(row).push(conflict);
    }
  }
  const filtered = lessons.filter(row => matches(row, scheduleFilters)
    && row.subject.toLowerCase().includes(search) && (!onlyConflicts || byLesson.has(row)));
  filtered.sort((a, b) => a.date.localeCompare(b.date) || a.start_time.localeCompare(b.start_time));
  const warnings = filtered.filter(row => row.warnings.length);
  const visible = paginate('schedule', filtered, page, renderSchedule);
  const body = byId('lessons');
  body.replaceChildren();
  for (const [index, row] of visible.entries()) {
    const newDate = index > 0 && row.date !== visible[index - 1].date;
    lessonRow(row, byLesson.get(row) ?? [], Boolean(checkedAt), newDate);
  }
  if (!visible.length) {
    let text = 'По заданным условиям занятий нет. Измените или сбросьте фильтры.';
    if (!lessons.length) text = 'Нет данных расписания. Загрузите CSV с занятиями.';
    else if (onlyConflicts && !checkedAt) text = 'Сначала запустите проверку конфликтов.';
    else if (onlyConflicts && !conflicts.length) text = 'Пересечений по аудиториям нет.';
    emptyRow(body, text, 7);
  }

  const group = scheduleFilters.elements.group_id.value;
  byId('schedule-title').textContent = group ? 'Группа ' + group : defaultTitle;
  byId('period').textContent = formatPeriod(filtered);
  const total = filtered.length === lessons.length ? '' : ' из ' + lessons.length;
  byId('summary-count').textContent = lessonCount(filtered.length) + total;
  const button = byId('warnings');
  button.hidden = !warnings.length;
  const warningCount = warnings.reduce((sum, row) => sum + row.warnings.length, 0);
  button.textContent = quantity(warningCount, 'замечание', 'замечания', 'замечаний') + ' к CSV';
  button.onclick = () => showWarnings(warnings);
  byId('open-report').title = checkedAt ? 'Проверка аудиторий — ' + checkedAt : 'Перейти к проверке аудиторий';
}

function renderReport(page = 1) {
  const type = reportFilters.elements.type.value;
  const filtered = conflicts.filter(item => (!type || item.type === type)
    && item.lessons.some(row => matches(row, reportFilters)));
  const body = byId('report');
  body.replaceChildren();
  for (const item of paginate('report', filtered, page, renderReport)) reportRow(item);
  if (!filtered.length) {
    let text = 'Нет конфликтов по выбранным условиям.';
    if (!checkedAt) text = 'Расписание ещё не проверено. Результаты появятся после проверки.';
    else if (!conflicts.length) text = 'Конфликты по аудиториям не найдены.';
    emptyRow(body, text, 6);
  }
  byId('report-time').textContent = checkedAt ? 'Проверка аудиторий — ' + checkedAt : 'Сервер проверяет пересечения по аудиториям.';
  if (byId('export')) {
    byId('export').disabled = !filtered.length;
    byId('export').onclick = () => exportReport(filtered);
  }
}

function renderAll() {
  const involved = new Set(conflicts.flatMap(item => item.lessons)).size;
  const clear = lessons.length ? (100 * (lessons.length - involved) / lessons.length).toLocaleString('ru', { maximumFractionDigits: 1 }) : 0;
  byId('stats').hidden = !checkedAt;
  byId('stat-total').textContent = checkedAt ? conflicts.length : '—';
  byId('stat-involved').textContent = checkedAt ? involved : '—';
  byId('stat-clear').textContent = checkedAt ? clear + ' %' : '—';
  renderSchedule();
  renderReport();
}

function setSchedule(rows, filename) {
  lessons = rows;
  byId('source-name').textContent = filename;
  for (const form of [scheduleFilters, reportFilters]) {
    form.reset();
    fillFilters(form, rows);
  }
}

function setBusy(value) {
  busy = value;
  for (const button of document.querySelectorAll('[data-check-button]')) {
    button.disabled = busy || !lessons.length;
    button.textContent = busy ? 'Подождите…' : 'Проверить конфликты';
  }
  if (fileInput) {
    fileInput.disabled = busy;
    byId('send').disabled = busy || !fileInput.files.length || !catalogs;
    byId('send').textContent = busy ? 'Подождите…' : 'Загрузить и проверить';
  }
}

function showError(target, error) {
  target.hidden = false;
  target.className = 'error';
  target.textContent = error instanceof TypeError
    ? 'Нет связи с сервером. Проверьте подключение и повторите попытку.' : error.message;
}

async function runCheck(file) {
  if (busy) return;
  setBusy(true);
  const result = file ? byId('upload-result') : byId('error');
  byId('error').hidden = true;
  result.hidden = true;
  try {
    const rows = file ? await readUpload(file, catalogs) : lessons;
    const report = await checkSchedule(config.check, rows);
    if (file) setSchedule(rows, file.name);
    conflicts = report;
    checkedAt = new Date().toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'medium' });
    renderAll();
    if (file) {
      result.hidden = false;
      result.className = 'success';
      result.textContent = 'Файл загружен. В расписании ' + lessonCount(rows.length) + ', по аудиториям — ' + conflictCount(report.length) + '. ';
      const warnings = rows.filter(row => row.warnings.length);
      if (warnings.length) {
        const button = element('button', 'Замечания к строкам (' + warnings.length + ')', 'link');
        button.type = 'button';
        button.onclick = () => showWarnings(warnings);
        result.append(button);
      }
      for (const [hash, name] of [['#schedule','К расписанию'], ['#conflicts','К отчёту']]) {
        const link = element('a', name);
        link.href = hash;
        result.append(link);
      }
    }
  } catch (error) {
    showError(result, error);
  } finally {
    setBusy(false);
  }
}

for (const [form, render] of [[scheduleFilters, renderSchedule], [reportFilters, renderReport]]) {
  form.addEventListener('submit', event => event.preventDefault());
  form.addEventListener('input', () => render());
  form.querySelector('[type=reset]').onclick = event => {
    event.preventDefault();
    form.reset();
    render();
  };
}
// Эти два поля визуально расположены над таблицей, вне формы фильтров.
byId('subject').oninput = () => renderSchedule();
byId('only').onchange = () => renderSchedule();
document.querySelectorAll('[data-check-button]').forEach(button => button.onclick = () => runCheck());

if (fileInput) {
  fileInput.onchange = () => {
    byId('upload-result').hidden = true;
    setBusy(busy);
  };
  byId('upload').onsubmit = event => {
    event.preventDefault();
    if (fileInput.files.length) runCheck(fileInput.files[0]);
  };
}

// --- Авторизация: форма входа ---
const login = byId('login-form');
if (login) {
  const password = byId('password');
  const toggle = byId('show-password');
  toggle.onclick = () => {
    const show = password.type === 'password';
    password.type = show ? 'text' : 'password';
    toggle.textContent = show ? 'Скрыть' : 'Показать';
    toggle.setAttribute('aria-pressed', show);
  };
  login.onreset = () => {
    if (password.type === 'text') toggle.click();
    byId('login-error').textContent = '';
  };
  login.addEventListener('invalid', event => {
    event.preventDefault();
    if (login.querySelector(':invalid') === event.target) {
      byId('login-error').textContent = event.target === password
        ? 'Введите пароль.' : 'Укажите корректный адрес электронной почты.';
      event.target.focus();
    }
  }, true);

  login.onsubmit = async event => {
    event.preventDefault();
    const action = login.getAttribute('action');
    if (!action) {
      byId('login-error').textContent = 'Вход недоступен. Сервер авторизации не подключён.';
      return;
    }
    const email = login.elements.username.value.trim().toLowerCase();
    const pwd = password.value;
    const body = new URLSearchParams({ username: email, password: pwd });
    try {
      const response = await fetch(action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        credentials: 'same-origin',
      });
      if (!response.ok) throw new Error('Неверный email или пароль.');
      // Cookie выставляется сервером — просто перезагружаем страницу.
      location.hash = '#schedule';
      location.reload();
    } catch (error) {
      byId('login-error').textContent = error.message;
    }
  };
}

// --- Авторизация: кнопка "Выйти" ---
document.querySelectorAll('header form').forEach(form => {
  form.onsubmit = async event => {
    event.preventDefault();
    try {
      await fetch(form.action, { method: 'POST', credentials: 'same-origin' });
    } finally {
      location.reload();
    }
  };
});

async function start() {
  navigate();
  setBusy(true);
  try {
    catalogs = await loadCatalogs(config.catalogs);
    const rows = await loadSchedule(config.schedule, catalogs);
    setSchedule(rows, 'lessons.csv');
  } catch (error) {
    byId('source-name').textContent = 'Расписание не загружено';
    showError(byId('error'), error);
  } finally {
    setBusy(false);
    renderAll();
  }
}

window.addEventListener('hashchange', navigate);
start();