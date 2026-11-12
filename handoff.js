/* ITDETI — переход из CRM на платформу обучения без повторного ввода пароля (ночь 5).
 *
 * window.itdetiOpenPlatform(target) — target: 'profile' | 'catalog' | 'student:<id>'.
 * Вкладка открывается сразу по нажатию (иначе браузер её заблокирует как всплывающее окно), затем
 * POST /auth/handoff выдаёт одноразовый код (60 с), и вкладка уходит на <платформа>/#handoff=<код>.
 * Код только во фрагменте адреса (не попадает на сервер и в Referer), платформа сразу убирает его из адреса.
 * Нужна window.api (app.js или staff-app.js).
 */
(function () {
  'use strict';

  function platformUrl() {
    var host = (window.location && window.location.hostname) || '';
    if (host === 'localhost' || host === '127.0.0.1') return 'http://' + host + ':5500/';
    return 'https://den1chis.github.io/itdetiLearn/';
  }

  function notify(message) {
    if (window.appNotify) window.appNotify(message, 'error'); else window.alert(message);
  }

  window.itdetiOpenPlatform = function (target) {
    if (typeof window.api !== 'function') return;
    var tab = window.open('about:blank', '_blank');
    if (tab) {
      try { tab.opener = null; } catch (_) { /* не важно */ }
      try { tab.document.title = 'ITdeti'; tab.document.body.textContent = 'Открываем платформу…'; } catch (_) { /* не важно */ }
    }
    return window.api('/auth/handoff', { method: 'POST', body: JSON.stringify({ target: target || 'profile' }) })
      .then(function (data) {
        var url = platformUrl() + '#handoff=' + encodeURIComponent(data.code);
        if (tab && !tab.closed) tab.location.replace(url);
        else window.location.href = url;  // всплывающие окна запрещены — открываем в этой вкладке
      })
      .catch(function (error) {
        if (tab && !tab.closed) tab.close();
        notify('Не удалось открыть платформу: ' + ((error && error.message) || 'ошибка'));
      });
  };
})();
