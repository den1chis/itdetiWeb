/* ITDETI — ссылка подписки на календарь (ICS, миграция 017).
 *
 * Кнопка «Подписка на календарь» на странице «Расписание» (app.html — только админ). В окне: есть ли ссылка,
 * когда выдана и когда её последний раз читал календарь; «Получить ссылку» (старая сразу перестаёт работать),
 * «Копировать», «Отозвать». Сама ссылка показывается только сразу после выдачи — сервер хранит лишь её хэш.
 * Нужны window.api, openModal/closeModal, appConfirm, appNotify (app.js).
 */
(function () {
  'use strict';

  function notify(message, type) {
    if (window.appNotify) window.appNotify(message, type || 'success'); else window.alert(message);
  }

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function when(iso) {
    if (!iso) return '—';
    try { return new Date(iso).toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' }); } catch (_) { return iso; }
  }

  function render(status, issued) {
    var html = '<p class="small" style="margin:0 0 12px">Ссылка подключает уроки и события CRM к календарю ' +
      '(Google, Apple, Outlook) или к виджету на рабочем столе. Она даёт просмотр расписания без входа — ' +
      'не пересылайте её. Если ссылка попала не туда, отзовите её или получите новую.</p>';
    if (issued) {
      html += '<label class="small" for="calendarFeedUrl">Ссылка (показывается один раз — скопируйте сейчас)</label>' +
        '<div style="display:flex;gap:8px;margin:6px 0 12px">' +
        '<input id="calendarFeedUrl" readonly style="flex:1;min-width:0" value="' + esc(issued.url) + '">' +
        '<button class="btn primary" id="calendarFeedCopy">Копировать</button></div>';
    } else if (status.active) {
      html += '<p style="margin:0 0 4px">Ссылка выдана: ' + esc(when(status.created_at)) + '</p>' +
        '<p class="small" style="margin:0 0 12px">Последнее обращение календаря: ' + esc(when(status.last_used_at)) + '</p>';
    } else {
      html += '<p style="margin:0 0 12px">Ссылки пока нет.</p>';
    }
    html += '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
      '<button class="btn' + (issued ? '' : ' primary') + '" id="calendarFeedIssue">' +
      (status.active || issued ? 'Получить новую ссылку' : 'Получить ссылку') + '</button>' +
      (status.active || issued ? '<button class="btn" style="color:#dc2626" id="calendarFeedRevoke">Отозвать</button>' : '') +
      '</div>';
    window.openModal('Подписка на календарь', html);
    bind(status, issued);
  }

  function bind(status, issued) {
    var copy = document.getElementById('calendarFeedCopy');
    if (copy) copy.onclick = function () {
      var input = document.getElementById('calendarFeedUrl');
      var done = function () { notify('Ссылка скопирована'); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(input.value).then(done, function () { input.select(); document.execCommand('copy'); done(); });
      } else { input.select(); document.execCommand('copy'); done(); }
    };
    document.getElementById('calendarFeedIssue').onclick = async function () {
      if ((status.active || issued) && window.appConfirm &&
          !await window.appConfirm('Старая ссылка сразу перестанет работать. Получить новую?', 'Новая ссылка', false)) return;
      try {
        var data = await window.api('/schedule/feed', { method: 'POST' });
        render({ active: true, created_at: data.created_at }, data);
      } catch (e) { notify('Не удалось получить ссылку: ' + ((e && e.message) || 'ошибка'), 'error'); }
    };
    var revoke = document.getElementById('calendarFeedRevoke');
    if (revoke) revoke.onclick = async function () {
      if (window.appConfirm && !await window.appConfirm('Календари, подписанные по ссылке, перестанут обновляться.', 'Отозвать ссылку')) return;
      try {
        await window.api('/schedule/feed', { method: 'DELETE' });
        notify('Ссылка отозвана');
        render({ active: false }, null);
      } catch (e) { notify('Не удалось отозвать: ' + ((e && e.message) || 'ошибка'), 'error'); }
    };
  }

  async function open() {
    try {
      render(await window.api('/schedule/feed'), null);
    } catch (e) { notify('Не удалось открыть: ' + ((e && e.message) || 'ошибка'), 'error'); }
  }

  function install() {
    var toolbar = document.querySelector('#schedule .toolbar');
    if (!toolbar || document.getElementById('calendarFeedOpen') || typeof window.api !== 'function') return;
    var button = document.createElement('button');
    button.className = 'btn';
    button.id = 'calendarFeedOpen';
    button.type = 'button';
    button.title = 'Ссылка для Google/Apple Календаря и виджета на рабочем столе';
    button.textContent = 'Подписка на календарь';
    button.onclick = open;
    toolbar.appendChild(button);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install); else install();
})();
