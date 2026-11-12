/* ITDETI — CRM глазами преподавателя и методиста (ночь 5), страница staff.html.
 *
 * Отдельная страница, чтобы модули админа (финансы, задачи, журнал…) у сотрудника не запускались вовсе.
 * Сессия CRM общая (itdeti_access_token / itdeti_refresh_token): вход — та же форма index.html.
 *   admin              -> app.html (как раньше);
 *   teacher            -> меню «Мои ученики», «Расписание», кнопка «Курсы ↗»; старт — расписание на сегодня;
 *   только methodist   -> экран «Ваша рабочая зона — платформа обучения» и кнопка «Открыть платформу ↗».
 * Данные — только /teacher/*, заметки /lms/students/{id}/notes и доступ ученика /students/{id}/access/*:
 * сервер отдаёт преподавателю лишь своих учеников и без денег. Меню здесь — удобство, защита на сервере.
 * Всё выводится через textContent; пароль ученика не пишется в console, адрес и хранилище.
 */
(function () {
  'use strict';

  var API = (function () { try { return localStorage.getItem('itdeti_api_override'); } catch (_) { return null; } })() ||
    'https://itdeti.onrender.com';
  var ACCESS = 'itdeti_access_token';
  var REFRESH = 'itdeti_refresh_token';
  var DAYS = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];
  var STATUS = { scheduled: 'Запланировано', completed: 'Проведено', cancelled: 'Отменено', rescheduled: 'Перенесено' };

  var root = document.getElementById('staffRoot');
  var nav = document.querySelector('.nav');
  var S = { day: today(), me: null };

  // ------------------------------------------------------------ утилиты
  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) {
      var value = attrs[key];
      if (value === null || value === undefined || value === false) return;
      if (key === 'text') node.textContent = value;
      else if (key === 'className') node.className = value;
      else if (key.slice(0, 2) === 'on') node[key] = value;
      else node.setAttribute(key, value);
    });
    (children || []).forEach(function (child) {
      if (child === null || child === undefined || child === false) return;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    });
    return node;
  }
  function pad(n) { return String(n).padStart(2, '0'); }
  function today() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function shiftDay(key, delta) {
    var p = key.split('-').map(Number);
    var d = new Date(p[0], p[1] - 1, p[2] + delta);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function dayTitle(key) {
    var p = key.split('-').map(Number);
    var d = new Date(p[0], p[1] - 1, p[2]);
    return d.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
  }
  function time(value) {
    var d = new Date(value);
    return isNaN(d.getTime()) ? '' : d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  }
  function dateTime(value) {
    var d = new Date(value);
    return isNaN(d.getTime()) ? '' : d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function notify(message, type) {
    var box = document.getElementById('staffToast');
    if (!box) return;
    box.textContent = message;
    box.className = 'staff-toast ' + (type || 'success');
    box.hidden = false;
    clearTimeout(notify.timer);
    notify.timer = setTimeout(function () { box.hidden = true; }, 3500);
  }
  window.appNotify = notify;
  function setTitle(title, subtitle) {
    document.getElementById('pageTitle').textContent = title;
    document.getElementById('pageSubtitle').textContent = subtitle || '';
  }
  function show() {
    root.textContent = '';
    for (var i = 0; i < arguments.length; i++) if (arguments[i]) root.appendChild(arguments[i]);
  }
  function card(children) { return el('div', { className: 'card card-padding staff-card' }, children); }
  function loading() { show(el('div', { className: 'empty', text: 'Загрузка…' })); }
  function failed(error) { show(card([el('div', { className: 'empty', text: 'Ошибка: ' + ((error && error.message) || 'нет связи') })])); }
  function errorText(error) {
    var message = (error && error.message) || 'Ошибка';
    try { var d = JSON.parse(message); if (d && d.message) return d.message; } catch (_) { /* строка */ }
    return message;
  }

  // ------------------------------------------------------------ API (как в app.js: один общий refresh)
  var refreshing = null;
  function refresh() {
    if (!refreshing) {
      var token = localStorage.getItem(REFRESH);
      refreshing = (token
        ? fetch(API + '/auth/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: token }) })
          .then(function (r) {
            if (!r.ok) return false;
            return r.json().then(function (d) {
              localStorage.setItem(ACCESS, d.access_token);
              if (d.refresh_token) localStorage.setItem(REFRESH, d.refresh_token);
              return true;
            });
          })
        : Promise.resolve(false)
      ).finally(function () { refreshing = null; });
    }
    return refreshing;
  }

  function toLogin() {
    localStorage.removeItem(ACCESS);
    localStorage.removeItem(REFRESH);
    location.href = 'index.html';
  }

  async function api(path, options, retry) {
    options = options || {};
    var token = localStorage.getItem(ACCESS);
    if (!token) { toLogin(); throw new Error('Не авторизован'); }
    var headers = new Headers(options.headers || {});
    headers.set('Authorization', 'Bearer ' + token);
    if (options.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    var response;
    try {
      response = await fetch(API + path, Object.assign({}, options, { headers: headers }));
    } catch (_) {
      throw new Error('Не удалось связаться с сервером. Проверьте интернет-соединение.');
    }
    if (response.status === 401 && retry !== false && await refresh()) return api(path, options, false);
    if (response.status === 401) { toLogin(); throw new Error('Сессия истекла'); }
    var data = await response.json().catch(function () { return {}; });
    if (!response.ok) {
      var detail = data && data.detail;
      throw new Error(typeof detail === 'string' ? detail : detail ? JSON.stringify(detail) : 'Ошибка HTTP ' + response.status);
    }
    return data;
  }
  window.api = api;  // для handoff.js

  // ------------------------------------------------------------ меню
  function navButton(text, onclick, page) {
    var b = el('button', { type: 'button', text: text, onclick: onclick });
    if (page) b.dataset.page = page;
    return b;
  }
  function setActive(page) {
    nav.querySelectorAll('button').forEach(function (b) { b.classList.toggle('active', b.dataset.page === page); });
  }

  // ------------------------------------------------------------ методист без роли преподавателя
  function methodistOnly() {
    nav.textContent = '';
    setTitle('Платформа обучения', '');
    show(card([
      el('div', { className: 'section-title', text: 'Ваша рабочая зона — платформа обучения' }),
      el('p', { className: 'staff-muted', text: 'Курсы, уроки и задания открываются на платформе. Вход выполнится автоматически.' }),
      el('button', { type: 'button', className: 'btn primary', text: 'Открыть платформу ↗', onclick: function () { window.itdetiOpenPlatform('catalog'); } })
    ]));
  }

  // ------------------------------------------------------------ расписание (только чтение)
  async function schedule() {
    setActive('schedule');
    setTitle('Расписание', 'Ваши занятия, только просмотр');
    loading();
    var day = S.day;
    var lessons;
    try {
      lessons = await api('/teacher/lessons?from=' + day + '&to=' + day);
    } catch (error) { failed(error); return; }
    if (day !== S.day) return;
    var toolbar = el('div', { className: 'toolbar' }, [
      el('button', { type: 'button', className: 'btn', text: '←', title: 'Предыдущий день', onclick: function () { S.day = shiftDay(S.day, -1); schedule(); } }),
      el('button', { type: 'button', className: 'btn', text: 'Сегодня', onclick: function () { S.day = today(); schedule(); } }),
      el('button', { type: 'button', className: 'btn', text: '→', title: 'Следующий день', onclick: function () { S.day = shiftDay(S.day, 1); schedule(); } }),
      el('input', { type: 'date', value: day, 'aria-label': 'Дата', onchange: function () { if (this.value) { S.day = this.value; schedule(); } } })
    ]);
    var rows = (lessons || []).map(function (l) {
      return el('tr', {}, [
        el('td', { className: 'staff-nowrap', text: time(l.start_time) + '–' + time(l.end_time) }),
        el('td', {}, [
          l.student_id
            ? el('a', { href: '#', text: l.student_name, onclick: function (e) { e.preventDefault(); studentCard(l.student_id); } })
            : el('span', { text: l.student_name }),
          l.is_substitute ? el('span', { className: 'pill warning staff-pill', text: 'замена' }) : null
        ]),
        el('td', { text: l.course || '—' }),
        el('td', { text: l.topic || '' }),
        el('td', { text: STATUS[l.status] || l.status })
      ]);
    });
    show(toolbar, card([
      el('div', { className: 'section-title', text: dayTitle(day) }),
      rows.length
        ? el('div', { className: 'table-wrap' }, [el('table', {}, [
          el('thead', {}, [el('tr', {}, ['Время', 'Ученик', 'Курс', 'Тема', 'Статус'].map(function (t) { return el('th', { text: t }); }))]),
          el('tbody', {}, rows)
        ])])
        : el('div', { className: 'empty', text: 'Занятий нет' })
    ]));
  }

  // ------------------------------------------------------------ мои ученики
  async function students() {
    setActive('students');
    setTitle('Мои ученики', 'Ученики, которых Вам назначили');
    loading();
    var list;
    try { list = await api('/teacher/students'); } catch (error) { failed(error); return; }
    var rows = (list || []).map(function (s) {
      return el('tr', { className: 'staff-click', onclick: function () { studentCard(s.id); } }, [
        el('td', { text: s.full_name }),
        el('td', { text: s.course || '—' }),
        el('td', { text: s.has_access ? 'есть' : 'нет' })
      ]);
    });
    show(card([
      rows.length
        ? el('div', { className: 'table-wrap' }, [el('table', {}, [
          el('thead', {}, [el('tr', {}, ['Ученик', 'Курс', 'Доступ на платформу'].map(function (t) { return el('th', { text: t }); }))]),
          el('tbody', {}, rows)
        ])])
        : el('div', { className: 'empty', text: 'Учеников пока нет' })
    ]));
  }

  function section(title, children) {
    return card([el('div', { className: 'section-title', text: title })].concat(children));
  }

  async function studentCard(id) {
    setActive('students');
    loading();
    var s;
    try { s = await api('/teacher/students/' + encodeURIComponent(id)); } catch (error) { failed(error); return; }
    setTitle(s.full_name, 'Карточка ученика');

    var head = el('div', { className: 'toolbar' }, [
      el('button', { type: 'button', className: 'btn', text: '← Мои ученики', onclick: students }),
      el('button', { type: 'button', className: 'btn primary', text: 'Профиль обучения ↗', onclick: function () { window.itdetiOpenPlatform('student:' + s.id); } })
    ]);
    var info = section('Курс', [
      el('p', { text: s.course || 'Курс не назначен' }),
      s.level ? el('p', { className: 'staff-muted', text: 'Уровень: ' + s.level }) : null
    ]);
    var slots = section('Расписание занятий', (s.schedule || []).length
      ? s.schedule.map(function (slot) {
        return el('p', { text: DAYS[slot.day_of_week] + ', ' + String(slot.start_time).slice(0, 5) + ', ' + slot.duration_minutes + ' мин' +
          (slot.valid_until ? ' (до ' + slot.valid_until + ')' : '') });
      })
      : [el('div', { className: 'empty', text: 'Постоянного расписания нет' })]);
    var parents = section('Родители', (s.parents || []).length
      ? s.parents.map(function (p) {
        return el('p', {}, [
          el('strong', { text: p.full_name }),
          p.phone ? ' · ' + p.phone : null,
          p.whatsapp_phone && p.whatsapp_phone !== p.phone ? ' · WhatsApp ' + p.whatsapp_phone : null
        ]);
      })
      : [el('div', { className: 'empty', text: 'Контактов нет' })]);
    var notesBox = el('div');
    var accessBox = el('div');
    show(head, info, slots, parents, section('Заметки', [notesBox]), section('Доступ на платформу', [accessBox]));
    drawNotes(notesBox, s.id);
    drawAccess(accessBox, s.id);
  }

  async function drawNotes(box, studentId) {
    box.textContent = 'Загрузка…';
    var notes;
    try { notes = await api('/lms/students/' + encodeURIComponent(studentId) + '/notes'); } catch (error) { box.textContent = errorText(error); return; }
    var input = el('textarea', { rows: '3', className: 'staff-textarea', placeholder: 'Новая заметка', 'aria-label': 'Новая заметка' });
    var add = el('button', { type: 'button', className: 'btn primary', text: 'Добавить', onclick: async function () {
      var text = input.value.trim();
      if (!text) return;
      add.disabled = true;
      try {
        await api('/lms/students/' + encodeURIComponent(studentId) + '/notes', { method: 'POST', body: JSON.stringify({ content: text }) });
        drawNotes(box, studentId);
      } catch (error) { notify(errorText(error), 'error'); add.disabled = false; }
    } });
    box.textContent = '';
    box.appendChild(el('div', { className: 'staff-note-form' }, [input, add]));
    (notes || []).forEach(function (n) {
      box.appendChild(el('div', { className: 'staff-note' }, [
        el('div', { className: 'staff-muted', text: dateTime(n.created_at) }),
        el('div', { className: 'staff-note-text', text: n.content })
      ]));
    });
    if (!(notes || []).length) box.appendChild(el('div', { className: 'staff-muted', text: 'Заметок пока нет' }));
  }

  // Доступ ученика: показать пароль, копировать, сбросить, снять блокировку. Создать/выключить — только админ.
  async function drawAccess(box, studentId) {
    box.textContent = 'Загрузка…';
    var base = '/students/' + encodeURIComponent(studentId) + '/access';
    var a;
    try { a = await api(base); } catch (error) { box.textContent = errorText(error); return; }
    box.textContent = '';
    if (!a.exists) {
      box.appendChild(el('div', { className: 'staff-muted', text: 'Доступа нет. Создать его может администратор.' }));
      return;
    }
    var locked = a.locked_until && new Date(a.locked_until) > new Date();
    var secret = el('code', { className: 'staff-secret', text: '••••••' });
    var shown = false;
    var password = '';
    var toggle = el('button', { type: 'button', className: 'btn', text: 'Показать', onclick: async function () {
      if (shown) { secret.textContent = '••••••'; password = ''; shown = false; toggle.textContent = 'Показать'; return; }
      toggle.disabled = true;
      try {
        var d = await api(base + '/password', { cache: 'no-store' });
        password = d.password; secret.textContent = password; shown = true; toggle.textContent = 'Скрыть';
      } catch (error) { notify(/password_not_stored/.test(error.message) ? 'Пароль недоступен для просмотра, сбросьте' : errorText(error), 'error'); }
      toggle.disabled = false;
    } });
    var copy = el('button', { type: 'button', className: 'btn', text: 'Копировать', onclick: async function () {
      if (!password) { notify('Сначала нажмите «Показать»', 'error'); return; }
      try { await navigator.clipboard.writeText(password); notify('Пароль скопирован'); } catch (_) { notify('Не удалось скопировать', 'error'); }
    } });
    var reset = el('button', { type: 'button', className: 'btn', text: 'Сбросить пароль', onclick: async function () {
      if (!window.confirm('Сбросить пароль ученика? Старый перестанет работать.')) return;
      reset.disabled = true;
      try {
        var d = await api(base + '/reset-password', { method: 'POST' });
        password = d.password; secret.textContent = password; shown = true; toggle.textContent = 'Скрыть';
        notify('Новый пароль выдан');
      } catch (error) { notify(errorText(error), 'error'); }
      reset.disabled = false;
    } });
    var unlock = locked ? el('button', { type: 'button', className: 'btn', text: 'Снять блокировку', onclick: async function () {
      unlock.disabled = true;
      try { await api(base + '/unlock', { method: 'POST' }); notify('Блокировка снята'); drawAccess(box, studentId); } catch (error) { notify(errorText(error), 'error'); unlock.disabled = false; }
    } }) : null;
    box.appendChild(el('p', {}, ['Логин: ', el('code', { text: a.login || '' }), a.is_active ? '' : ' (доступ выключен)']));
    box.appendChild(el('p', {}, ['Пароль: ', secret]));
    if (locked) box.appendChild(el('p', { className: 'staff-muted', text: 'Вход заблокирован до ' + dateTime(a.locked_until) }));
    if (a.last_login_at) box.appendChild(el('p', { className: 'staff-muted', text: 'Последний вход: ' + dateTime(a.last_login_at) }));
    box.appendChild(el('div', { className: 'staff-actions' }, [toggle, copy, reset, unlock]));
  }

  // ------------------------------------------------------------ запуск
  function installStyles() {
    var style = document.createElement('style');
    style.textContent = [
      '.staff-card{margin-bottom:16px}',
      '.staff-muted{color:var(--muted,#697386);font-size:13px}',
      '.staff-nowrap{white-space:nowrap}',
      '.staff-click{cursor:pointer}',
      '.staff-pill{margin-left:8px}',
      '.staff-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}',
      '.staff-secret{font-size:15px;letter-spacing:1px}',
      '.staff-textarea{width:100%;box-sizing:border-box;padding:10px;border:1px solid var(--border,#e6e8ee);border-radius:10px;font:inherit}',
      '.staff-note-form{display:flex;flex-direction:column;gap:8px;align-items:flex-start;margin-bottom:12px}',
      '.staff-note{border-top:1px solid var(--border,#e6e8ee);padding:8px 0}',
      '.staff-note-text{white-space:pre-wrap;overflow-wrap:anywhere}',
      '.staff-toast{position:fixed;right:16px;bottom:16px;z-index:9999;padding:12px 16px;border-radius:10px;background:#16a34a;color:#fff;max-width:360px}',
      '.staff-toast.error{background:#dc2626}',
      // На телефоне нижнее меню скрывает «Выйти» из боковой панели: кнопка в шапке; значки — по разделу.
      '#mobileLogout{display:none}',
      '@media (max-width:760px){#mobileLogout{display:inline-block}' +
        '.nav button[data-page=schedule]::before{content:"▦"!important}' +
        '.nav button[data-page=students]::before{content:"♙"!important}' +
        '.nav button[data-page=platform]::before{content:"↗"!important}}'
    ].join('\n');
    document.head.appendChild(style);
  }

  async function boot() {
    installStyles();
    var me;
    try { me = await api('/auth/me'); } catch (error) {
      // 403: учётная запись без ролей сотрудника — в CRM ей делать нечего.
      if (/403|permissions/i.test(error.message)) { show(card([el('div', { className: 'empty', text: 'У этой учётной записи нет доступа к CRM.' })])); return; }
      failed(error); return;
    }
    var roles = Array.isArray(me.roles) && me.roles.length ? me.roles : [me.role];
    if (roles.indexOf('admin') !== -1) { location.replace('app.html'); return; }
    S.me = me;
    document.getElementById('staffName').textContent = me.full_name || '';
    if (roles.indexOf('teacher') === -1) { methodistOnly(); return; }
    nav.textContent = '';
    nav.appendChild(navButton('Расписание', schedule, 'schedule'));
    nav.appendChild(navButton('Мои ученики', students, 'students'));
    nav.appendChild(navButton('Курсы ↗', function () { window.itdetiOpenPlatform('catalog'); }, 'platform'));
    schedule();
  }

  document.getElementById('mobileLogout').onclick = function () { document.getElementById('logout').onclick(); };
  document.getElementById('logout').onclick = async function () {
    var token = localStorage.getItem(REFRESH);
    if (token) {
      try { await fetch(API + '/auth/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: token }) }); } catch (_) { /* истечёт сам */ }
    }
    toLogin();
  };

  boot();
})();
