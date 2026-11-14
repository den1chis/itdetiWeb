/* ITDETI — раздел «Сотрудники» и назначение преподавателя (ночь 5, только admin).
 *
 * Изолированный модуль, подключается после app.js, lms.js, tasks.js, student-access.js, audit.js и handoff.js.
 * Существующий код не переписывает:
 *   - добавляет раздел #staffView и пункт меню «Сотрудники» (в конец, как «Журнал»);
 *   - оборачивает window.openStudentEditor: в карточке ученика появляются выпадающий список преподавателя
 *     (PUT /students/{id}/teacher) и кнопка «Профиль обучения ↗» (одноразовый код, handoff.js).
 * Если роль не admin или что-то не найдено — модуль тихо отключается. Защита — на сервере.
 * Пароль сотрудника показывается один раз (ответ на создание) и больше никогда не запрашивается.
 * Всё выводится через textContent.
 */
(function () {
  'use strict';

  var ROLE_NAMES = { admin: 'админ', teacher: 'преподаватель', methodist: 'методист' };
  var ROLES = ['admin', 'teacher', 'methodist'];
  var root = null;
  var S = { selected: null, students: null };

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) {
      var value = attrs[key];
      if (value === null || value === undefined || value === false) return;
      if (key === 'text') node.textContent = value;
      else if (key === 'className') node.className = value;
      else if (key.slice(0, 2) === 'on') node[key] = value;
      else node.setAttribute(key, value === true ? '' : value);
    });
    (children || []).forEach(function (child) {
      if (child === null || child === undefined || child === false) return;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    });
    return node;
  }
  function notify(message, type) { if (window.appNotify) window.appNotify(message, type || 'success'); }
  function ask(message, title) {
    if (window.appConfirm) return window.appConfirm(message, title || 'Подтверждение', true);
    return Promise.resolve(window.confirm(message));
  }
  // window.api бросает Error: message — строка detail или JSON объекта detail.
  function detail(error) {
    try { return JSON.parse((error && error.message) || ''); } catch (_) { return null; }
  }
  function errorText(error) {
    var d = detail(error);
    return (d && d.message) || (error && error.message) || 'Ошибка';
  }
  function roleText(list) { return (list || []).map(function (r) { return ROLE_NAMES[r] || r; }).join(', ') || '—'; }

  // ------------------------------------------------------------ список
  async function load() {
    if (!root) return;
    root.textContent = '';
    root.appendChild(el('div', { className: 'empty', text: 'Загрузка…' }));
    var staff;
    try { staff = await window.api('/staff'); } catch (error) {
      root.textContent = '';
      root.appendChild(el('div', { className: 'empty', text: 'Не удалось загрузить сотрудников: ' + errorText(error) }));
      return;
    }
    root.textContent = '';
    root.appendChild(el('div', { className: 'toolbar' }, [
      el('button', { type: 'button', className: 'btn primary', text: '+ Добавить сотрудника', onclick: createForm })
    ]));
    var rows = staff.map(function (u) {
      return el('tr', { className: 'itds-click', onclick: function () { openCard(u.id); } }, [
        el('td', { text: u.full_name }),
        el('td', { className: 'itds-wrap', text: u.email }),
        el('td', { text: roleText(u.roles) }),
        el('td', {}, [el('span', { className: 'pill ' + (u.is_active ? 'success' : 'danger'), text: u.is_active ? 'активен' : 'выключен' })]),
        el('td', { text: String(u.students_count || 0) })
      ]);
    });
    root.appendChild(el('div', { className: 'card card-padding' }, [
      el('div', { className: 'table-wrap' }, [el('table', {}, [
        el('thead', {}, [el('tr', {}, ['Имя', 'Email', 'Роли', 'Статус', 'Учеников'].map(function (t) { return el('th', { text: t }); }))]),
        el('tbody', {}, rows)
      ])])
    ]));
    var cardBox = el('div', { id: 'itdsCard' });
    root.appendChild(cardBox);
    if (S.selected) openCard(S.selected);
  }

  function roleChecks(selected) {
    return el('div', { className: 'itds-roles' }, ROLES.map(function (role) {
      var box = el('input', { type: 'checkbox', value: role });
      box.checked = (selected || []).indexOf(role) !== -1;
      return el('label', { className: 'itds-check' }, [box, ' ' + ROLE_NAMES[role]]);
    }));
  }
  function checkedRoles(container) {
    return Array.prototype.slice.call(container.querySelectorAll('input[type=checkbox]:checked')).map(function (b) { return b.value; });
  }

  // ------------------------------------------------------------ создание
  function createForm() {
    var box = document.getElementById('itdsCard');
    if (!box) return;
    S.selected = null;
    var name = el('input', { type: 'text', maxlength: '200', 'aria-label': 'Имя', placeholder: 'Имя и фамилия' });
    var email = el('input', { type: 'email', maxlength: '254', 'aria-label': 'Email', placeholder: 'email@example.com', autocomplete: 'off' });
    var roles = roleChecks(['teacher']);
    var manual = el('input', { type: 'radio', name: 'itdsPw', value: 'manual' });
    var generate = el('input', { type: 'radio', name: 'itdsPw', value: 'generate' });
    generate.checked = true;
    var password = el('input', { type: 'password', minlength: '8', maxlength: '72', 'aria-label': 'Пароль', placeholder: 'не короче 8 символов', autocomplete: 'new-password' });
    password.disabled = true;
    manual.onchange = generate.onchange = function () { password.disabled = !manual.checked; if (manual.checked) password.focus(); };
    var result = el('div');
    var save = el('button', { type: 'button', className: 'btn primary', text: 'Создать', onclick: async function () {
      var body = { full_name: name.value.trim(), email: email.value.trim().toLowerCase(), roles: checkedRoles(roles) };
      if (!body.full_name || !body.email) { notify('Укажите имя и email', 'error'); return; }
      if (!body.roles.length) { notify('Выберите хотя бы одну роль', 'error'); return; }
      if (manual.checked) {
        if (password.value.length < 8) { notify('Пароль — не короче 8 символов', 'error'); return; }
        body.password = password.value;
      }
      save.disabled = true;
      try {
        var created = await window.api('/staff', { method: 'POST', body: JSON.stringify(body) });
        password.value = '';
        showOncePassword(result, created, !manual.checked);
        save.remove();
        S.selected = created.id;
      } catch (error) { notify(errorText(error), 'error'); save.disabled = false; }
    } });
    box.textContent = '';
    box.appendChild(el('div', { className: 'card card-padding itds-card' }, [
      el('div', { className: 'section-title', text: 'Новый сотрудник' }),
      el('div', { className: 'form' }, [
        el('div', { className: 'form-group' }, [el('label', { text: 'Имя' }), name]),
        el('div', { className: 'form-group' }, [el('label', { text: 'Email (станет логином)' }), email]),
        el('div', { className: 'form-group' }, [el('label', { text: 'Роли' }), roles]),
        el('div', { className: 'form-group' }, [
          el('label', { text: 'Пароль' }),
          el('label', { className: 'itds-check' }, [generate, ' Сгенерировать']),
          el('label', { className: 'itds-check' }, [manual, ' Задать вручную']),
          password
        ])
      ]),
      el('div', { className: 'itds-actions' }, [save]),
      result
    ]));
    name.focus();
  }

  // Пароль из ответа на создание — один раз: в DOM до ухода со страницы, нигде не сохраняется.
  function showOncePassword(box, created, generated) {
    box.textContent = '';
    var secret = el('code', { className: 'itds-secret', text: created.password });
    box.appendChild(el('div', { className: 'itds-once' }, [
      el('p', { text: 'Сотрудник создан: ' + created.full_name + ' (' + created.email + ').' }),
      generated ? el('p', {}, ['Пароль: ', secret, ' ',
        el('button', { type: 'button', className: 'btn', text: 'Копировать', onclick: async function () {
          try { await navigator.clipboard.writeText(secret.textContent); notify('Пароль скопирован'); } catch (_) { notify('Не удалось скопировать', 'error'); }
        } })]) : null,
      el('p', { className: 'itds-muted', text: generated
        ? 'Пароль показывается только сейчас. Передайте его сотруднику; посмотреть его снова будет нельзя.'
        : 'Пароль задан вручную и больше нигде не показывается.' }),
      el('button', { type: 'button', className: 'btn', text: 'К списку', onclick: load })
    ]));
  }

  // ------------------------------------------------------------ карточка сотрудника
  async function openCard(id) {
    var box = document.getElementById('itdsCard');
    if (!box) return;
    S.selected = id;
    box.textContent = '';
    box.appendChild(el('div', { className: 'empty', text: 'Загрузка…' }));
    var staff, mine;
    try {
      var all = await window.api('/staff');
      staff = all.filter(function (u) { return u.id === id; })[0];
      if (!staff) throw new Error('Сотрудник не найден');
      mine = await window.api('/staff/' + encodeURIComponent(id) + '/students');
    } catch (error) { box.textContent = ''; box.appendChild(el('div', { className: 'empty', text: errorText(error) })); return; }

    var roles = roleChecks(staff.roles);
    var saveRoles = el('button', { type: 'button', className: 'btn', text: 'Сохранить роли', onclick: async function () {
      var next = checkedRoles(roles);
      if (!next.length) { notify('Нужна хотя бы одна роль', 'error'); return; }
      saveRoles.disabled = true;
      try { await window.api('/staff/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify({ roles: next }) }); notify('Роли сохранены'); load(); }
      catch (error) { showBlockers(error, blockerBox); notify(errorText(error), 'error'); saveRoles.disabled = false; }
    } });
    var toggle = el('button', { type: 'button', className: 'btn', text: staff.is_active ? 'Выключить' : 'Включить', onclick: async function () {
      if (staff.is_active && !(await ask('Выключить сотрудника ' + staff.full_name + '? Он сразу выйдет из CRM и платформы.', 'Выключить сотрудника'))) return;
      toggle.disabled = true;
      try { await window.api('/staff/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify({ is_active: !staff.is_active }) }); notify(staff.is_active ? 'Сотрудник выключен' : 'Сотрудник включён'); load(); }
      catch (error) { showBlockers(error, blockerBox); notify(errorText(error), 'error'); toggle.disabled = false; }
    } });
    var blockerBox = el('div');

    var list = mine.length
      ? el('ul', { className: 'itds-list' }, mine.map(function (s) {
        return el('li', {}, [
          el('a', { href: '#', text: s.full_name, onclick: function (e) { e.preventDefault(); openStudent(s.id); } }),
          s.course ? el('span', { className: 'itds-muted', text: ' · ' + s.course }) : null,
          s.is_active ? null : el('span', { className: 'itds-muted', text: ' · неактивен' })
        ]);
      }))
      : el('div', { className: 'itds-muted', text: 'Учеников нет' });

    box.textContent = '';
    box.appendChild(el('div', { className: 'card card-padding itds-card' }, [
      el('div', { className: 'section-title', text: staff.full_name }),
      el('p', { className: 'itds-muted', text: staff.email + (staff.is_active ? '' : ' · выключен') }),
      el('div', { className: 'form-group' }, [el('label', { text: 'Роли' }), roles]),
      el('div', { className: 'itds-actions' }, [saveRoles, toggle]),
      blockerBox,
      el('div', { className: 'section-title itds-gap', text: 'Ученики (' + mine.length + ')' }),
      list,
      staff.roles.indexOf('teacher') !== -1 && staff.is_active ? assignBlock(staff, mine) : null
    ]));
  }

  function openStudent(studentId) {
    if (typeof window.openStudentEditor === 'function') window.openStudentEditor(studentId);
  }

  // 409 has_students: перечень учеников и будущих замен со ссылками на карточку ученика для переназначения.
  function showBlockers(error, box) {
    var d = detail(error);
    box.textContent = '';
    if (!d || d.code !== 'has_students' || !Array.isArray(d.blockers)) return;
    box.appendChild(el('div', { className: 'itds-once' }, [
      el('p', { text: d.message }),
      el('ul', { className: 'itds-list' }, d.blockers.map(function (b) {
        if (b.kind === 'student') {
          return el('li', {}, [el('a', { href: '#', text: b.name, onclick: function (e) { e.preventDefault(); openStudent(b.id); } }),
            el('span', { className: 'itds-muted', text: ' — ученик, переназначьте в карточке' })]);
        }
        var when = b.start_time ? new Date(b.start_time).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
        return el('li', { text: 'Замена: ' + b.name + (when ? ', ' + when : '') + ' — снимите замену в календаре' });
      }))
    ]));
  }

  // Массовое назначение: поиск по имени, отметки, «Назначить». Чужие ученики — только после подтверждения.
  function assignBlock(staff, mine) {
    var box = el('div', { className: 'itds-assign' });
    var search = el('input', { type: 'search', placeholder: 'Поиск ученика по имени', 'aria-label': 'Поиск ученика' });
    var listBox = el('div', { className: 'itds-pick' });
    var go = el('button', { type: 'button', className: 'btn primary', text: 'Назначить' });
    var teachers = {};
    var students = [];
    var own = {};
    mine.forEach(function (s) { own[s.id] = true; });

    function draw() {
      var q = search.value.trim().toLowerCase();
      listBox.textContent = '';
      students
        .filter(function (s) { return !own[s.id] && (!q || s.full_name.toLowerCase().indexOf(q) !== -1); })
        .forEach(function (s) {
          var check = el('input', { type: 'checkbox', value: s.id });
          check.checked = !!S.picked[s.id];
          check.onchange = function () { if (check.checked) S.picked[s.id] = true; else delete S.picked[s.id]; };
          listBox.appendChild(el('label', { className: 'itds-check itds-row' }, [check, ' ' + s.full_name,
            s.teacher_id ? el('span', { className: 'itds-muted', text: ' — сейчас: ' + (teachers[s.teacher_id] || 'другой преподаватель') }) : null,
            s.is_active ? null : el('span', { className: 'itds-muted', text: ' (неактивен)' })]));
        });
      if (!listBox.firstChild) listBox.appendChild(el('div', { className: 'itds-muted', text: 'Нет учеников для назначения' }));
    }

    async function send(ids, confirm) {
      return window.api('/staff/' + encodeURIComponent(staff.id) + '/students', {
        method: 'PUT', body: JSON.stringify({ student_ids: ids, confirm_reassign: !!confirm })
      });
    }

    go.onclick = async function () {
      var ids = Object.keys(S.picked);
      if (!ids.length) { notify('Отметьте учеников', 'error'); return; }
      go.disabled = true;
      try {
        var result;
        try {
          result = await send(ids, false);
        } catch (error) {
          var d = detail(error);
          if (!d || d.code !== 'needs_confirmation') throw error;
          var names = d.students.map(function (s) { return s.full_name + ' (сейчас: ' + (s.teacher_name || '—') + ')'; }).join(', ');
          if (!(await ask('У этих учеников уже есть преподаватель: ' + names + '. Переназначить их на ' + staff.full_name + '?', 'Переназначение'))) { go.disabled = false; return; }
          result = await send(ids, true);
        }
        notify('Назначено учеников: ' + result.assigned);
        S.picked = {};
        load();
      } catch (error) { notify(errorText(error), 'error'); go.disabled = false; }
    };
    search.oninput = draw;
    S.picked = {};

    box.appendChild(el('div', { className: 'section-title itds-gap', text: 'Назначить учеников' }));
    box.appendChild(search);
    box.appendChild(listBox);
    box.appendChild(el('div', { className: 'itds-actions' }, [go]));
    listBox.appendChild(el('div', { className: 'itds-muted', text: 'Загрузка…' }));
    Promise.all([window.api('/students'), window.api('/staff')]).then(function (res) {
      students = (res[0] || []).slice().sort(function (a, b) { return a.full_name.localeCompare(b.full_name, 'ru'); });
      (res[1] || []).forEach(function (u) { teachers[u.id] = u.full_name; });
      draw();
    }).catch(function (error) { listBox.textContent = errorText(error); });
    return box;
  }

  // ------------------------------------------------------------ карточка ученика: преподаватель и «Профиль обучения ↗»
  function wrapStudentEditor() {
    if (typeof window.openStudentEditor !== 'function' || window.openStudentEditor.__itdsWrapped) return;
    var original = window.openStudentEditor;
    var wrapped = async function (studentId) {
      var result = await original.apply(this, arguments);
      try { if (studentId) await addTeacherBlock(String(studentId).trim()); } catch (error) { console.warn('ITDETI STAFF: блок преподавателя не добавлен', error && error.message); }
      return result;
    };
    wrapped.__itdsWrapped = true;
    window.openStudentEditor = wrapped;
  }

  async function addTeacherBlock(studentId) {
    var form = document.getElementById('studentEditor');
    if (!form || document.getElementById('itdsTeacher')) return;
    var data = await Promise.all([window.api('/students/' + encodeURIComponent(studentId)), window.api('/staff?include_inactive=false')]);
    form = document.getElementById('studentEditor');
    if (!form || document.getElementById('itdsTeacher')) return;  // карточку уже закрыли или перерисовали
    var student = data[0];
    var teachers = (data[1] || []).filter(function (u) { return u.is_active && u.roles.indexOf('teacher') !== -1; });
    var select = el('select', { id: 'itdsTeacher', 'aria-label': 'Преподаватель' });
    select.appendChild(el('option', { value: '', text: 'Не назначен' }));
    teachers.forEach(function (t) { select.appendChild(el('option', { value: t.id, text: t.full_name })); });
    if (student.teacher_id && !teachers.some(function (t) { return t.id === student.teacher_id; })) {
      select.appendChild(el('option', { value: student.teacher_id, text: 'выключенный сотрудник' }));
    }
    select.value = student.teacher_id || '';
    var current = select.value;
    select.onchange = async function () {
      select.disabled = true;
      try {
        await window.api('/students/' + encodeURIComponent(studentId) + '/teacher', { method: 'PUT', body: JSON.stringify({ teacher_id: select.value || null }) });
        current = select.value;
        notify(select.value ? 'Преподаватель назначен' : 'Преподаватель снят');
      } catch (error) { select.value = current; notify(errorText(error), 'error'); }
      select.disabled = false;
    };
    var block = el('div', { className: 'form-row', id: 'itdsTeacherRow' }, [
      el('div', { className: 'form-group' }, [el('label', { text: 'Преподаватель' }), select]),
      el('div', { className: 'form-group' }, [el('label', { text: 'Платформа обучения' }),
        el('button', { type: 'button', className: 'btn', text: 'Профиль обучения ↗', onclick: function () {
          if (window.itdetiOpenPlatform) window.itdetiOpenPlatform('student:' + studentId);
        } })])
    ]);
    form.insertBefore(block, form.firstChild);
  }

  // ------------------------------------------------------------ запуск
  function installStyles() {
    if (document.getElementById('itdsStyles')) return;
    var style = document.createElement('style');
    style.id = 'itdsStyles';
    style.textContent = [
      '@media (max-width:760px){.nav button.itds-nav-desktop{display:none!important}}',
      '#staffView .itds-click{cursor:pointer}',
      '#staffView .itds-wrap{overflow-wrap:anywhere}',
      '#staffView .itds-card{margin-top:16px}',
      '#staffView .itds-muted,#itdsTeacherRow .itds-muted{color:var(--muted,#697386);font-size:13px}',
      '#staffView .itds-roles{display:flex;gap:16px;flex-wrap:wrap}',
      '#staffView .itds-check{display:inline-flex;gap:6px;align-items:center;margin-right:12px;font-weight:normal}',
      '#staffView .itds-row{display:flex;padding:4px 0}',
      '#staffView .itds-actions{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}',
      '#staffView .itds-gap{margin-top:18px}',
      '#staffView .itds-list{margin:6px 0 0 18px;padding:0}',
      '#staffView .itds-pick{max-height:320px;overflow:auto;border:1px solid var(--border,#e6e8ee);border-radius:10px;padding:8px 12px;margin-top:8px}',
      '#staffView .itds-assign input[type=search],#staffView .form-group input[type=text],#staffView .form-group input[type=email],#staffView .form-group input[type=password]{width:100%;max-width:420px;padding:9px 10px;border:1px solid var(--border,#e6e8ee);border-radius:10px;font:inherit;box-sizing:border-box}',
      '#staffView .itds-once{background:#fff7ed;border:1px solid #fed7aa;border-radius:10px;padding:12px;margin-top:12px}',
      '#staffView .itds-secret{font-size:16px;letter-spacing:1px}'
    ].join('\n');
    document.head.appendChild(style);
  }

  async function start() {
    var required = ['api', 'switchPage', 'loadPage'];
    for (var i = 0; i < required.length; i++) {
      if (typeof window[required[i]] !== 'function') { console.warn('ITDETI STAFF: нет ' + required[i] + ', модуль отключён'); return; }
    }
    var nav = document.querySelector('.nav');
    var notificationsView = document.getElementById('notifications');
    var host = notificationsView && notificationsView.parentElement;
    if (!nav || !host || document.getElementById('staffView') || typeof PAGE_INFO === 'undefined') return;

    var me;
    try { me = await window.api('/auth/me'); } catch (_) { return; }
    var roles = me && Array.isArray(me.roles) && me.roles.length ? me.roles : [me && me.role];
    if (roles.indexOf('admin') === -1 || document.getElementById('staffView')) return;

    installStyles();
    wrapStudentEditor();
    var section = document.createElement('section');
    section.id = 'staffView';
    section.className = 'view';
    root = document.createElement('div');
    section.appendChild(root);
    host.appendChild(section);

    PAGE_INFO.staffView = ['Сотрудники', 'Преподаватели и методисты: роли, ученики, доступ'];
    var originalLoadPage = window.loadPage;
    window.loadPage = async function (page) {
      if (page === 'staffView') { S.selected = null; return load(); }
      // Уход из раздела: показанный один раз пароль нового сотрудника убирается из DOM.
      if (root) root.textContent = '';
      return originalLoadPage.apply(this, arguments);
    };

    // В конец меню (значки нижнего меню телефона привязаны к позиции кнопок).
    var navButton = document.createElement('button');
    navButton.type = 'button';
    navButton.dataset.page = 'staffView';
    navButton.className = 'itds-nav-desktop';
    navButton.textContent = 'Сотрудники';
    navButton.onclick = function () { window.switchPage('staffView'); };
    nav.appendChild(navButton);
  }

  try {
    start().catch(function (error) { console.warn('ITDETI STAFF: модуль отключён', error && error.message); });
  } catch (error) {
    console.warn('ITDETI STAFF: модуль отключён', error && error.message);
  }
})();
