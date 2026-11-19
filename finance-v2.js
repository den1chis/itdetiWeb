/* ITDETI_FINANCE_V2 — страница «Финансы», ночь 6.
   Порядок: период → сводка (доход, школа, итог, прогноз) → накопления → история за период → регулярные платежи.
   Балансы учеников здесь больше не показываются (они остаются в карточках учеников).
   Данные: /finance/period, /finance/period/operations, /finance/forecast, /finance/savings* (ночь 6, только admin)
   и прежние /finance/* для регулярных платежей и правки операций. Любые строки из базы — только через esc(). */
(function () {
  const API = window.api;
  const $ = window.$;
  const esc = window.esc || (v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));
  const money = window.money || (v => `${Number(v || 0).toLocaleString('ru-RU')} ₸`);
  const CATEGORY_LABELS = {
    rent:'Аренда', tax:'Налог', utilities:'Коммуналка / связь', advertising:'Реклама', equipment:'Оборудование',
    materials:'Материалы', bank_fee:'Банковские комиссии', transport:'Транспорт', salary:'Зарплата',
    car:'Машина', food:'Продукты', other:'Прочее'
  };
  const METHOD_LABELS = {kaspi:'Kaspi', cash:'Наличные', transfer:'Перевод', other:'Другое'};
  const MONTHS_RU = ['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'];
  const MONTHS_GEN = ['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
  const KIND_LABELS = {deposit:'Депозит', cash:'Наличные'};
  const HISTORY_PAGE = 50;

  function pad2(n) { return String(n).padStart(2, '0'); }
  // Локальная дата YYYY-MM-DD (toISOString дал бы дату по UTC: около полуночи — вчерашний день).
  function isoDay(d) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
  function localDateTime(value) { const d = new Date(value); return `${isoDay(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`; }
  function parseDay(s) { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); }
  function monthStart(d) { return new Date(d.getFullYear(), d.getMonth(), 1); }
  function monthEnd(d) { return new Date(d.getFullYear(), d.getMonth() + 1, 0); }
  function capital(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function dayLabel(s) { const d = parseDay(s); return `${d.getDate()} ${MONTHS_GEN[d.getMonth()]} ${d.getFullYear()}`; }
  function shortDay(s) { const d = parseDay(s); return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${String(d.getFullYear()).slice(2)}`; }
  function monthShort(key) { const [y, m] = key.split('-').map(Number); return `${capital(MONTHS_RU[m - 1]).slice(0, 3)} ${String(y).slice(2)}`; }
  function monthName(key) { const [y, m] = key.split('-').map(Number); return `${capital(MONTHS_RU[m - 1])} ${y}`; }
  function signed(v) { const n = Number(v || 0); return `${n < 0 ? '−' : ''}${money(Math.abs(n))}`; }
  function storeGet(k, d) { try { return localStorage.getItem(k) || d; } catch (_) { return d; } }
  function storeSet(k, v) { try { localStorage.setItem(k, v); } catch (_) {} }

  // Период: по умолчанию текущий месяц; стрелки — соседние месяцы; «Период…» — произвольные даты.
  const S = {
    custom: false,
    anchor: monthStart(new Date()),
    from: null,
    to: null,
    forecastMode: storeGet('itdeti_fin_forecast_mode', 'schedule') === 'average' ? 'average' : 'schedule',
    historyFilter: 'all',
    historyShown: HISTORY_PAGE,
    showArchived: false,
    data: null,
    loading: 0
  };

  function range() {
    if (S.custom && S.from && S.to) return { from: S.from, to: S.to };
    return { from: isoDay(monthStart(S.anchor)), to: isoDay(monthEnd(S.anchor)) };
  }
  function rangeQuery() { const r = range(); return `from=${r.from}&to=${r.to}`; }
  function periodTitle() {
    if (S.custom && S.from && S.to) return S.from === S.to ? dayLabel(S.from) : `${shortDay(S.from)} — ${shortDay(S.to)}`;
    return `${capital(MONTHS_RU[S.anchor.getMonth()])} ${S.anchor.getFullYear()}`;
  }
  function isCurrentMonth() { const now = monthStart(new Date()); return !S.custom && S.anchor.getTime() === now.getTime(); }
  function currentMonthKey() { const n = new Date(); return `${n.getFullYear()}-${pad2(n.getMonth() + 1)}-01`; }

  if (!window.appValidate) {
    window.appValidate = function (fields = []) {
      let valid = true;
      let firstInvalid = null;
      for (const item of fields) {
        const el = item?.el;
        const label = item?.label || 'Поле';
        if (!el) continue;
        el.style.borderColor = '';
        el.style.boxShadow = '';
        const raw = String(el.value ?? '').trim();
        const isNumber = el.type === 'number';
        const numberValue = isNumber ? Number(raw) : null;
        const invalid = !raw || (isNumber && (!Number.isFinite(numberValue) || numberValue <= 0));
        if (invalid) {
          valid = false;
          if (!firstInvalid) firstInvalid = el;
          el.style.borderColor = 'var(--danger)';
          el.style.boxShadow = '0 0 0 2px rgba(180,35,24,.08)';
          el.setAttribute('aria-invalid', 'true');
          el.title = `${label}: заполните корректно`;
        } else {
          el.removeAttribute('aria-invalid');
          el.removeAttribute('title');
        }
      }
      if (!valid) {
        const item = fields.find(x => x?.el === firstInvalid);
        window.appNotify?.(`${item?.label || 'Обязательное поле'} заполнено некорректно.`, 'warning', 'Проверьте данные');
        firstInvalid?.focus();
      }
      return valid;
    };
  }

  if (!window.appNotify) {
    window.appNotify = function (message, type = 'error', title = '') {
      const node = document.createElement('div');
      node.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2000;max-width:360px;background:#fff;border:1px solid #e6e8ee;border-radius:12px;box-shadow:0 12px 35px rgba(20,30,60,.16);padding:12px 14px;font-size:13px';
      node.innerHTML = `<b>${esc(title || (type === 'success' ? 'Готово' : type === 'warning' ? 'Внимание' : 'Ошибка'))}</b><div style="margin-top:4px">${esc(message)}</div>`;
      document.body.appendChild(node);
      setTimeout(() => node.remove(), 3500);
    };
  }


  async function openEdit(item) {
    if (item.source_type === 'recurring_income') {
      return openRecurringIncomeRecordEdit(item);
    }

    const isIncome = item.operation_type === 'income';
    let current;
    try {
      current = isIncome
        ? (await API('/finance/payments?include_cancelled=true')).find(x => x.id === item.id)
        : (await API('/finance/expenses?include_cancelled=true')).find(x => x.id === item.id);
      if (!current) throw new Error('Операция не найдена');
    } catch (e) { window.appNotify(e.message); return; }

    const dateValue = isIncome ? localDateTime(current.recorded_at) : current.expense_date;
    const body = `
      <div class="form">
        ${isIncome ? `<div class="form-group"><label>Ученик</label><input value="${esc(item.student_name || '')}" disabled></div>` : ''}
        <div class="form-row">
          <div class="form-group"><label>Сумма</label><input id="finEditAmount" type="number" min="0.01" step="0.01" value="${esc(current.amount)}"></div>
          <div class="form-group"><label>Способ</label><select id="finEditMethod">${Object.entries(METHOD_LABELS).map(([v,l])=>`<option value="${v}" ${current.payment_method===v?'selected':''}>${l}</option>`).join('')}</select></div>
        </div>
        ${!isIncome ? `<div class="form-row"><div class="form-group"><label>Категория</label><select id="finEditCategory">${Object.entries(CATEGORY_LABELS).map(([v,l])=>`<option value="${v}" ${current.category===v?'selected':''}>${l}</option>`).join('')}</select></div><div class="form-group"><label>Дата</label><input id="finEditDate" type="date" value="${dateValue}"></div></div>` : `<div class="form-group"><label>Дата и время</label><input id="finEditDate" type="datetime-local" value="${dateValue}"></div>`}
        <div class="form-group"><label>${isIncome?'Комментарий':'Описание'}</label><input id="finEditDescription" value="${esc(isIncome ? (current.comment || '') : (current.description || ''))}"></div>
        <div class="form-actions"><button type="button" class="btn" id="finEditCancel">Отмена</button><button type="button" class="btn primary" id="finEditSave">Сохранить</button></div>
      </div>`;
    window.openModal(isIncome ? 'Редактирование оплаты' : 'Редактирование расхода', body);
    $('#finEditCancel').onclick = window.closeModal;
    $('#finEditSave').onclick = async () => {
      const b = $('#finEditSave'); b.disabled = true;
      try {
        const payload = {amount:Number($('#finEditAmount').value), payment_method:$('#finEditMethod').value, [isIncome?'comment':'description']:$('#finEditDescription').value.trim() || null, [isIncome?'recorded_at':'expense_date']:isIncome ? new Date($('#finEditDate').value).toISOString() : $('#finEditDate').value};
        if (!isIncome) payload.category = $('#finEditCategory').value;
        await API(isIncome ? `/finance/payments/${current.id}` : `/finance/expenses/${current.id}`, {method:'PATCH', body:JSON.stringify(payload)});
        window.closeModal(); await window.loadFinance(); await window.loadStudents?.(); await window.loadDashboard?.();
      } catch (e) { window.appNotify(e.message); } finally { b.disabled = false; }
    };
  }

  async function openRecurringIncomeRecordEdit(item) {
    let current;
    try {
      current = (await API('/finance/recurring-income-records?include_cancelled=true')).find(x => x.id === item.id);
      if (!current) throw new Error('Поступление не найдено');
    } catch (e) { window.appNotify(e.message); return; }
    const body = `<div class="form">
      <div class="form-group"><label>Сумма</label><input id="riEditAmount" type="number" min="0.01" step="0.01" value="${esc(current.amount)}"></div>
      <div class="form-row"><div class="form-group"><label>Способ</label><select id="riEditMethod">${Object.entries(METHOD_LABELS).map(([v,l])=>`<option value="${v}" ${current.payment_method===v?'selected':''}>${l}</option>`).join('')}</select></div><div class="form-group"><label>Дата получения</label><input id="riEditDate" type="date" value="${current.received_date}"></div></div>
      <div class="form-group"><label>Комментарий</label><input id="riEditComment" value="${esc(current.comment || '')}"></div>
      <div class="form-actions"><button class="btn" id="riEditCancel">Отмена</button><button class="btn primary" id="riEditSave">Сохранить</button></div>
    </div>`;
    window.openModal('Редактирование регулярного дохода', body);
    $('#riEditCancel').onclick = window.closeModal;
    $('#riEditSave').onclick = async () => {
      const b = $('#riEditSave'); b.disabled = true;
      try {
        await API(`/finance/recurring-income-records/${current.id}`, {method:'PATCH', body:JSON.stringify({amount:Number($('#riEditAmount').value),payment_method:$('#riEditMethod').value,received_date:$('#riEditDate').value,comment:$('#riEditComment').value.trim() || null})});
        window.closeModal(); await window.loadFinance(); await window.loadDashboard?.();
      } catch (e) { window.appNotify(e.message); } finally { b.disabled = false; }
    };
  }

  async function recordRecurringExpense(id) {
    const button = document.querySelector(`[data-rec-record="${id}"]`);
    if (button) button.disabled = true;
    try {
      await API(`/finance/recurring-expenses/${id}/record`, {method:'POST'});
      window.appNotify('Расход проведён и включён в финансовый результат текущего месяца.', 'success', 'Готово');
      await window.loadFinance();
      await window.loadDashboard?.();
    } catch (e) {
      window.appNotify(e.message, 'warning', 'Расход не проведён');
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function recordRecurringIncome(item) {
    const body = `<div class="form">
      <div class="form-group"><label>Доход</label><input value="${esc(item.name)}" disabled></div>
      <div class="form-row"><div class="form-group"><label>Плановая сумма</label><input value="${money(item.amount)}" disabled></div><div class="form-group"><label>Фактически получил</label><input id="riAmount" type="number" min="0.01" step="0.01" value="${esc(item.amount)}"></div></div>
      <div class="form-row"><div class="form-group"><label>Дата получения</label><input id="riDate" type="date" value="${isoDay(new Date())}"></div><div class="form-group"><label>Способ</label><select id="riMethod">${Object.entries(METHOD_LABELS).map(([v,l])=>`<option value="${v}" ${item.payment_method===v?'selected':''}>${l}</option>`).join('')}</select></div></div>
      <div class="form-group"><label>Комментарий</label><input id="riComment" value="${esc(item.description || '')}" placeholder="Например: зарплата за сентябрь"></div>
      <div class="form-actions"><button class="btn" id="riCancel">Отмена</button><button class="btn primary" id="riSave">Подтвердить получение</button></div>
    </div>`;
    window.openModal('Подтвердить получение дохода', body);
    $('#riCancel').onclick = window.closeModal;
    $('#riSave').onclick = async () => {
      const b = $('#riSave'); b.disabled = true;
      try {
        await API(`/finance/recurring-incomes/${item.id}/record`, {method:'POST', body:JSON.stringify({amount:Number($('#riAmount').value),received_date:$('#riDate').value,payment_method:$('#riMethod').value,comment:$('#riComment').value.trim() || null})});
        window.closeModal();
        window.appNotify('Доход добавлен в финансовый результат текущего месяца.', 'success', 'Готово');
        await window.loadFinance();
        await window.loadDashboard?.();
      } catch (e) { window.appNotify(e.message, 'warning', 'Доход не записан'); } finally { b.disabled = false; }
    };
  }

  // ================================================================ отрисовка
  function renderPeriod() {
    const box = $('#finPeriod');
    if (!box) return;
    box.innerHTML = `
      <div class="fin-period-nav">
        <button type="button" class="fin-icon-btn" data-fin="prev" aria-label="Предыдущий месяц">‹</button>
        <div class="fin-period-title" title="${esc(range().from)} — ${esc(range().to)}">${esc(periodTitle())}</div>
        <button type="button" class="fin-icon-btn" data-fin="next" aria-label="Следующий месяц">›</button>
      </div>
      <div class="fin-period-actions">
        ${isCurrentMonth() ? '' : '<button type="button" class="btn fin-btn-sm" data-fin="current">Текущий месяц</button>'}
        <button type="button" class="btn fin-btn-sm" data-fin="custom">Период…</button>
      </div>`;
    const rangeBox = $('#finRange');
    if (rangeBox && !rangeBox.hidden) fillRangeBox();
  }

  function fillRangeBox() {
    const r = range();
    $('#finRange').innerHTML = `
      <label>С<input type="date" id="finFrom" value="${esc(r.from)}"></label>
      <label>По<input type="date" id="finTo" value="${esc(r.to)}"></label>
      <button type="button" class="btn primary" data-fin="apply-range">Показать</button>
      <button type="button" class="btn" data-fin="close-range">Отмена</button>`;
  }

  function errorBox(e) { return `<div class="fin-error">Не удалось загрузить: ${esc(e?.message || e)}</div>`; }

  function renderSummary(summary, forecast) {
    const box = $('#finSummary');
    if (summary.status !== 'fulfilled') { box.innerHTML = errorBox(summary.reason); return; }
    const s = summary.value;
    const net = Number(s.net);
    const cats = Object.entries(s.expenses_by_category || {}).filter(([, a]) => Number(a) > 0)
      .sort((a, b) => Number(b[1]) - Number(a[1]))
      .map(([c, a]) => `<span class="fin-cat">${esc(CATEGORY_LABELS[c] || c)}: <b>${money(a)}</b></span>`).join('');
    let forecastHtml;
    if (forecast.status !== 'fulfilled') {
      forecastHtml = `<div class="fin-card fin-forecast">${errorBox(forecast.reason)}</div>`;
    } else {
      const f = forecast.value;
      const monthTitle = `${MONTHS_RU[parseDay(f.month_start).getMonth()]} ${parseDay(f.month_start).getFullYear()}`;
      const mode = S.forecastMode;
      const v = mode === 'average' ? f.average : f.schedule;
      const detail = mode === 'average'
        ? `Ученики ${money(v.students_income)} · регулярные ${money(v.recurring_income)}<br>Среднее за ${v.months.map(m => esc(MONTHS_RU[Number(m.month.slice(5)) - 1])).join(', ')}: ${v.months.map(m => money(m.total)).join(' / ')}`
        : `Ученики ${money(v.students_income)} (${v.lessons_count} занятий по расписанию × ставка) · регулярные ${money(v.recurring_income)}`;
      forecastHtml = `
        <div class="fin-card accent fin-forecast">
          <div class="fin-forecast-head">
            <div class="fin-card-label">Прогноз дохода на ${esc(monthTitle)}</div>
            <div class="fin-seg" role="group" aria-label="Способ прогноза">
              <button type="button" data-fin="forecast" data-mode="schedule" class="${mode === 'schedule' ? 'active' : ''}">По расписанию</button>
              <button type="button" data-fin="forecast" data-mode="average" class="${mode === 'average' ? 'active' : ''}">Среднее за 3 мес.</button>
            </div>
          </div>
          <div class="fin-card-value">${money(v.total)}</div>
          <div class="fin-card-sub">${detail}</div>
        </div>`;
    }
    box.innerHTML = `
      <div class="fin-card">
        <div class="fin-card-label">Общий доход</div>
        <div class="fin-card-value">${money(s.total_income)}</div>
        <div class="fin-card-sub">ученики + регулярные доходы</div>
      </div>
      <div class="fin-card">
        <div class="fin-card-label">Доход от учеников (школа)</div>
        <div class="fin-card-value">${money(s.income_from_students)}</div>
        <div class="fin-card-sub">регулярные доходы: ${money(s.recurring_income_total)}</div>
      </div>
      <div class="fin-card fin-net">
        <div class="fin-card-label">Итог: доходы − расходы</div>
        <div class="fin-card-value ${net < 0 ? 'fin-neg' : 'fin-pos'}">${signed(s.net)}</div>
        <div class="fin-card-sub">расходы: ${money(s.expenses_total)}</div>
      </div>
      ${forecastHtml}
      ${cats ? `<div class="fin-cats" style="grid-column:1/-1" aria-label="Расходы по категориям">${cats}</div>` : ''}`;
  }

  function renderSavings(overview, movements, monthly) {
    const box = $('#finSavings');
    if (overview.status !== 'fulfilled') {
      box.innerHTML = `<div class="fin-block-head"><div class="fin-block-title">Накопления</div></div>${errorBox(overview.reason)}`;
      return;
    }
    const o = overview.value;
    const active = o.accounts.filter(a => !a.is_archived);
    const archived = o.accounts.filter(a => a.is_archived);
    const accountCard = a => `
      <div class="fin-account ${a.is_archived ? 'archived' : ''}">
        <div class="fin-account-top">
          <div style="min-width:0"><div class="fin-account-name">${esc(a.name)}</div>
            <div class="fin-account-kind">${KIND_LABELS[a.kind] || esc(a.kind)}${a.is_archived ? ' · в архиве' : ''}</div></div>
          <div class="fin-account-balance">${money(a.balance)}</div>
        </div>
        <div class="fin-account-actions">
          ${a.is_archived ? '' : `<button type="button" class="btn primary fin-btn-sm" data-fin="sav-move" data-id="${esc(a.id)}" data-kind="deposit">Пополнить</button>
          <button type="button" class="btn fin-btn-sm" data-fin="sav-move" data-id="${esc(a.id)}" data-kind="withdrawal">Снять</button>`}
          <button type="button" class="btn fin-btn-sm" data-fin="sav-edit" data-id="${esc(a.id)}">Изменить</button>
        </div>
      </div>`;
    let movesHtml;
    if (movements.status !== 'fulfilled') movesHtml = errorBox(movements.reason);
    else if (!movements.value.length) movesHtml = '<div class="fin-empty">За период движений нет</div>';
    else movesHtml = `<div class="fin-list">${movements.value.map(m => `
      <div class="fin-row">
        <div style="min-width:0"><div class="fin-row-title"><span class="fin-tag ${m.kind === 'deposit' ? 'in' : 'out'}">${m.kind === 'deposit' ? 'Пополнение' : 'Снятие'}</span>${esc(m.account_name)}</div>
          <div class="fin-row-meta">${esc(shortDay(m.movement_date))}${m.comment ? ' · ' + esc(m.comment) : ''}</div></div>
        <div class="fin-row-amount ${m.kind === 'deposit' ? 'fin-pos' : 'fin-neg'}">${m.kind === 'deposit' ? '+' : '−'}${money(m.amount)}</div>
        <div class="fin-row-actions">
          <button type="button" class="btn fin-btn-sm" data-fin="mov-edit" data-id="${esc(m.id)}">Изменить</button>
          <button type="button" class="btn fin-btn-sm" data-fin="mov-cancel" data-id="${esc(m.id)}">Отменить</button>
        </div>
      </div>`).join('')}</div>`;
    let monthlyHtml = '';
    if (monthly.status !== 'fulfilled') monthlyHtml = errorBox(monthly.reason);
    else if (monthly.value.months.length) monthlyHtml = `
      <table class="fin-table"><thead><tr><th>Месяц</th><th>Отложено</th><th>Снято</th><th title="Остаток всех счетов на конец месяца">Остаток</th></tr></thead>
      <tbody>${monthly.value.months.map(m => `<tr><td>${esc(monthShort(m.month))}</td><td>${m.deposited ? '+' + money(m.deposited) : '—'}</td>
        <td>${m.withdrawn ? '−' + money(m.withdrawn) : '—'}</td><td><b>${money(m.end_balance)}</b></td></tr>`).join('')}</tbody></table>`;
    box.innerHTML = `
      <div class="fin-block-head">
        <div><div class="fin-block-title">Накопления</div><div class="fin-block-note">сейчас, независимо от периода</div></div>
        <button type="button" class="btn primary fin-btn-sm" data-fin="sav-new">+ Счёт</button>
      </div>
      <div class="fin-sav-total">${money(o.total)}</div>
      <div class="fin-block-note" style="margin:2px 0 12px">${active.length ? `на ${active.length} ${active.length === 1 ? 'счёте' : 'счетах'}` : 'Счетов пока нет: добавьте депозит или наличные'}</div>
      <div class="fin-accounts">${active.map(accountCard).join('')}</div>
      ${archived.length ? `<button type="button" class="fin-link" data-fin="sav-archive">${S.showArchived ? 'Скрыть архив' : `Архив (${archived.length})`}</button>
        ${S.showArchived ? `<div class="fin-accounts" style="margin-top:6px">${archived.map(accountCard).join('')}</div>` : ''}` : ''}
      <div class="fin-sav-grid">
        <div><div class="fin-sub-title">Движения за период</div>${movesHtml}</div>
        <div><div class="fin-sub-title">По месяцам · остаток на конец месяца</div>${monthlyHtml || '<div class="fin-empty">—</div>'}</div>
      </div>`;
  }

  function operationTitle(item) {
    if (item.source_type === 'student_payment') return item.student_name || 'Оплата ученика';
    if (item.source_type === 'recurring_income') return item.category || item.description || 'Регулярный доход';
    return CATEGORY_LABELS[item.category] || item.category || 'Расход';
  }
  function operationTag(item) {
    if (item.source_type === 'student_payment') return '<span class="fin-tag in">Ученик</span>';
    if (item.source_type === 'recurring_income') return '<span class="fin-tag mid">Регулярный доход</span>';
    if (item.source_type === 'recurring_expense') return '<span class="fin-tag out">Регулярный расход</span>';
    return '<span class="fin-tag out">Расход</span>';
  }

  function renderHistory(operations) {
    const box = $('#finHistory');
    const head = `<div class="fin-block-head"><div><div class="fin-block-title">История операций</div>
      <div class="fin-block-note">${esc(periodTitle())}</div></div>
      <div class="fin-filter">${[['all', 'Все'], ['income', 'Доходы'], ['expense', 'Расходы']].map(([k, l]) =>
        `<button type="button" data-fin="hist-filter" data-filter="${k}" class="${S.historyFilter === k ? 'active' : ''}">${l}</button>`).join('')}</div></div>`;
    if (operations.status !== 'fulfilled') { box.innerHTML = head + errorBox(operations.reason); return; }
    const list = operations.value.filter(i => S.historyFilter === 'all' || i.operation_type === S.historyFilter);
    if (!list.length) { box.innerHTML = head + '<div class="fin-empty">За период операций нет</div>'; return; }
    const shown = list.slice(0, S.historyShown);
    box.innerHTML = head + `<div class="fin-list">${shown.map(item => {
      const index = operations.value.indexOf(item);
      const income = item.operation_type === 'income';
      const when = item.source_type === 'student_payment' ? window.formatDateTime(item.date) : shortDay(String(item.date).slice(0, 10));
      const extra = item.source_type === 'student_payment' ? item.description
        : item.source_type === 'recurring_income' ? (item.description && item.description !== item.category ? item.description : '')
          : item.description;
      return `<div class="fin-row ${item.is_cancelled ? 'cancelled' : ''}">
        <div style="min-width:0"><div class="fin-row-title">${operationTag(item)}${esc(operationTitle(item))}</div>
          <div class="fin-row-meta">${esc(when)} · ${esc(METHOD_LABELS[item.payment_method] || '—')}${extra ? ' · ' + esc(extra) : ''}</div></div>
        <div class="fin-row-amount ${income ? 'fin-pos' : 'fin-neg'}">${income ? '+' : '−'}${money(item.amount)}</div>
        <div class="fin-row-actions">
          <button type="button" class="btn fin-btn-sm" data-fin="op-edit" data-index="${index}">Изменить</button>
          <button type="button" class="btn fin-btn-sm" data-fin="op-cancel" data-index="${index}">Отменить</button>
        </div></div>`;
    }).join('')}</div>` + (list.length > shown.length
      ? `<button type="button" class="btn fin-more" data-fin="hist-more">Показать ещё (${list.length - shown.length})</button>` : '');
  }

  function renderRecurring(expenses, incomes, expenseRecords, incomeRecords) {
    const box = $('#finRecurring');
    const label = `${MONTHS_RU[new Date().getMonth()]} ${new Date().getFullYear()}`;
    const month = currentMonthKey();
    const expDone = new Set((expenseRecords.status === 'fulfilled' ? expenseRecords.value : [])
      .filter(x => x.recurring_expense_id && !x.is_cancelled && x.recurring_period === month).map(x => x.recurring_expense_id));
    const incDone = new Set((incomeRecords.status === 'fulfilled' ? incomeRecords.value : [])
      .filter(x => !x.is_cancelled && x.recurring_period === month).map(x => x.recurring_income_id));
    const panel = (title, addId, addLabel, result, rowFn, emptyText) => `
      <div class="fin-block">
        <div class="fin-block-head"><div><div class="fin-block-title">${title}</div><div class="fin-block-note">отметки — за ${esc(label)}</div></div>
          <button type="button" class="btn primary fin-btn-sm" data-fin="${addId}">${addLabel}</button></div>
        ${result.status !== 'fulfilled' ? errorBox(result.reason) : (result.value.length ? result.value.map(rowFn).join('') : `<div class="fin-empty">${emptyText}</div>`)}
      </div>`;
    const incomeRow = r => {
      const done = incDone.has(r.id);
      return `<div class="fin-rec ${r.is_active ? '' : 'inactive'}">
        <div style="min-width:0"><div class="fin-row-title">${esc(r.name)}</div>
          <div class="fin-row-meta">${esc(r.day_of_month)}-го числа · ${esc(METHOD_LABELS[r.payment_method] || r.payment_method)}</div></div>
        <div class="fin-row-amount">${money(r.amount)}</div>
        <div class="fin-rec-actions">
          ${r.is_active ? `<button type="button" class="btn fin-btn-sm ${done ? '' : 'primary'}" data-fin="ri-record" data-id="${esc(r.id)}" ${done ? 'disabled' : ''}>${done ? '✓ Получено' : 'Получено'}</button>` : '<button type="button" class="btn fin-btn-sm" disabled>Неактивен</button>'}
          <button type="button" class="btn fin-btn-sm" data-fin="ri-edit" data-id="${esc(r.id)}">Изменить</button>
        </div></div>`;
    };
    const expenseRow = r => {
      const done = expDone.has(r.id);
      return `<div class="fin-rec ${r.is_active ? '' : 'inactive'}">
        <div style="min-width:0"><div class="fin-row-title">${esc(r.name)}</div>
          <div class="fin-row-meta">${esc(CATEGORY_LABELS[r.category] || r.category)} · ${esc(r.day_of_month)}-го числа · ${esc(METHOD_LABELS[r.payment_method] || r.payment_method)}</div></div>
        <div class="fin-row-amount">${money(r.amount)}</div>
        <div class="fin-rec-actions">
          ${r.is_active ? `<button type="button" class="btn fin-btn-sm ${done ? '' : 'primary'}" data-fin="re-record" data-id="${esc(r.id)}" ${done ? 'disabled' : ''}>${done ? '✓ Проведено' : 'Провести'}</button>` : '<button type="button" class="btn fin-btn-sm" disabled>Неактивен</button>'}
          <button type="button" class="btn fin-btn-sm" data-fin="re-edit" data-id="${esc(r.id)}">Изменить</button>
        </div></div>`;
    };
    box.innerHTML = panel('Регулярные доходы', 'ri-new', '+ Регулярный доход', incomes, incomeRow, 'Регулярных доходов пока нет')
      + panel('Регулярные расходы', 're-new', '+ Регулярный расход', expenses, expenseRow, 'Регулярных расходов пока нет');
  }

  // ================================================================ загрузка
  async function loadFinanceV2() {
    if (!$('#finSummary')) return;
    const token = ++S.loading;
    renderPeriod();
    document.querySelector('#finance .fin-page')?.classList.add('fin-loading');
    const q = rangeQuery();
    const month = currentMonthKey().slice(0, 7);
    const results = await Promise.allSettled([
      API(`/finance/period?${q}`),
      API(`/finance/period/operations?${q}`),
      API('/finance/forecast'),
      API('/finance/savings'),
      API(`/finance/savings/movements?${q}`),
      API(`/finance/savings/monthly?${q}`),
      API('/finance/recurring-expenses'),
      API('/finance/recurring-incomes'),
      API(`/finance/expenses?month=${month}`),
      API('/finance/recurring-income-records')
    ]);
    if (token !== S.loading) return;  // пока грузили, период сменили: ответ устарел
    document.querySelector('#finance .fin-page')?.classList.remove('fin-loading');
    const [summary, operations, forecast, savings, movements, monthly, recExp, recInc, expRecords, incRecords] = results;
    S.data = {
      operations: operations.status === 'fulfilled' ? operations.value : [],
      forecast,
      summary,
      accounts: savings.status === 'fulfilled' ? savings.value.accounts : [],
      movements: movements.status === 'fulfilled' ? movements.value : [],
      recurringExpenses: recExp.status === 'fulfilled' ? recExp.value : [],
      recurringIncomes: recInc.status === 'fulfilled' ? recInc.value : []
    };
    renderSummary(summary, forecast);
    renderSavings(savings, movements, monthly);
    renderHistory(operations);
    renderRecurring(recExp, recInc, expRecords, incRecords);
  }

  async function reloadAll() {
    await loadFinanceV2();
    await window.loadDashboard?.();
  }

  // ================================================================ накопления: формы
  function intAmount(el, label, allowZero) {
    const raw = String(el.value || '').trim().replace(/\s/g, '');
    const n = Number(raw);
    if (!raw || !Number.isInteger(n) || n < (allowZero ? 0 : 1) || n > 1e12) {
      el.style.borderColor = 'var(--danger)';
      window.appNotify(`${label}: целое число тенге${allowZero ? '' : ' больше нуля'}`, 'warning', 'Проверьте сумму');
      el.focus();
      return null;
    }
    return n;
  }

  function openAccountCreate() {
    window.openModal('Новый счёт накоплений', `<div class="form">
      <div class="form-group"><label>Название</label><input id="savName" maxlength="100" placeholder="Например: Депозит Kaspi"></div>
      <div class="form-row"><div class="form-group"><label>Тип</label><select id="savKind"><option value="deposit">Депозит</option><option value="cash">Наличные</option></select></div>
        <div class="form-group"><label>Начальный остаток, ₸</label><input id="savOpening" type="number" min="0" step="1" inputmode="numeric" value="0"></div></div>
      <div class="form-group"><label>Дата начального остатка</label><input id="savOpeningDate" type="date" value="${isoDay(new Date())}"></div>
      <div class="form-actions"><button type="button" class="btn" id="savCancel">Отмена</button><button type="button" class="btn primary" id="savSave">Создать</button></div>
    </div>`);
    $('#savCancel').onclick = window.closeModal;
    $('#savSave').onclick = async () => {
      const name = $('#savName').value.trim();
      if (!name) { window.appNotify('Укажите название счёта', 'warning', 'Проверьте данные'); $('#savName').focus(); return; }
      const opening = intAmount($('#savOpening'), 'Начальный остаток', true);
      if (opening === null) return;
      const b = $('#savSave'); b.disabled = true;
      try {
        await API('/finance/savings/accounts', {method: 'POST', body: JSON.stringify({name, kind: $('#savKind').value, opening_balance: opening,
          opening_date: $('#savOpeningDate').value || null})});
        window.closeModal(); await loadFinanceV2();
      } catch (e) { window.appNotify(e.message); } finally { b.disabled = false; }
    };
  }

  function openAccountEdit(account) {
    const canDelete = account.movements_count === 0;
    window.openModal('Счёт накоплений', `<div class="form">
      <div class="form-group"><label>Название</label><input id="savName" maxlength="100" value="${esc(account.name)}"></div>
      <div class="form-group"><label>${esc(KIND_LABELS[account.kind] || account.kind)} · остаток ${money(account.balance)}</label></div>
      <div class="form-group"><label><input id="savArchived" type="checkbox" ${account.is_archived ? 'checked' : ''}> В архиве (скрыт из списка, движения не добавляются)</label></div>
      <div class="form-actions">
        ${canDelete ? '<button type="button" class="btn" id="savDelete" style="margin-right:auto;color:var(--danger)">Удалить</button>' : ''}
        <button type="button" class="btn" id="savCancel">Отмена</button><button type="button" class="btn primary" id="savSave">Сохранить</button></div>
      ${canDelete ? '' : '<div class="fin-block-note">У счёта есть движения: удалить нельзя, только архивировать.</div>'}
    </div>`);
    $('#savCancel').onclick = window.closeModal;
    $('#savSave').onclick = async () => {
      const name = $('#savName').value.trim();
      if (!name) { window.appNotify('Укажите название счёта', 'warning', 'Проверьте данные'); return; }
      const b = $('#savSave'); b.disabled = true;
      try {
        await API(`/finance/savings/accounts/${account.id}`, {method: 'PATCH', body: JSON.stringify({name, is_archived: $('#savArchived').checked})});
        window.closeModal(); await loadFinanceV2();
      } catch (e) { window.appNotify(e.message); } finally { b.disabled = false; }
    };
    if (canDelete) $('#savDelete').onclick = async () => {
      const ok = window.appConfirm ? await window.appConfirm(`Удалить счёт «${account.name}»?`) : confirm('Удалить счёт?');
      if (!ok) return;
      try { await API(`/finance/savings/accounts/${account.id}`, {method: 'DELETE'}); window.closeModal(); await loadFinanceV2(); }
      catch (e) { window.appNotify(e.message); }
    };
  }

  function openMovement(account, kind, movement) {
    const editing = !!movement;
    const title = editing ? 'Изменить движение' : (kind === 'deposit' ? 'Пополнение' : 'Снятие');
    window.openModal(title, `<div class="form">
      <div class="form-group"><label>Счёт</label><input value="${esc(account ? account.name : movement.account_name)}${account ? ' · остаток ' + money(account.balance) : ''}" disabled></div>
      <div class="form-row">
        <div class="form-group"><label>Операция</label><select id="movKind" ${editing ? '' : 'disabled'}>
          <option value="deposit" ${(movement?.kind || kind) === 'deposit' ? 'selected' : ''}>Пополнение</option>
          <option value="withdrawal" ${(movement?.kind || kind) === 'withdrawal' ? 'selected' : ''}>Снятие</option></select></div>
        <div class="form-group"><label>Сумма, ₸</label><input id="movAmount" type="number" min="1" step="1" inputmode="numeric" value="${movement ? esc(movement.amount) : ''}"></div>
      </div>
      <div class="form-group"><label>Дата</label><input id="movDate" type="date" value="${esc(movement ? movement.movement_date : isoDay(new Date()))}"></div>
      <div class="form-group"><label>Комментарий</label><input id="movComment" maxlength="500" value="${esc(movement?.comment || '')}"></div>
      <div class="form-actions"><button type="button" class="btn" id="movCancel">Отмена</button><button type="button" class="btn primary" id="movSave">Сохранить</button></div>
    </div>`);
    $('#movCancel').onclick = window.closeModal;
    $('#movSave').onclick = async () => {
      const amount = intAmount($('#movAmount'), 'Сумма', false);
      if (amount === null) return;
      if (!$('#movDate').value) { window.appNotify('Укажите дату', 'warning', 'Проверьте данные'); return; }
      const body = {kind: $('#movKind').value, amount, movement_date: $('#movDate').value, comment: $('#movComment').value.trim() || null};
      const b = $('#movSave'); b.disabled = true;
      try {
        if (editing) await API(`/finance/savings/movements/${movement.id}`, {method: 'PATCH', body: JSON.stringify(body)});
        else await API('/finance/savings/movements', {method: 'POST', body: JSON.stringify({...body, account_id: account.id})});
        window.closeModal(); await loadFinanceV2();
      } catch (e) { window.appNotify(e.message, 'warning', 'Не сохранено'); } finally { b.disabled = false; }
    };
  }

  async function cancelMovement(movement) {
    const text = `Отменить ${movement.kind === 'deposit' ? 'пополнение' : 'снятие'} ${money(movement.amount)} (${shortDay(movement.movement_date)})?`;
    const ok = window.appConfirm ? await window.appConfirm(text) : confirm(text);
    if (!ok) return;
    try { await API(`/finance/savings/movements/${movement.id}`, {method: 'DELETE'}); await loadFinanceV2(); }
    catch (e) { window.appNotify(e.message, 'warning', 'Не отменено'); }
  }

  async function cancelOperation(item) {
    let message, endpoint;
    if (item.source_type === 'recurring_income') {
      message = 'Отменить получение регулярного дохода?';
      endpoint = `/finance/recurring-income-records/${item.id}`;
    } else if (item.operation_type === 'income') {
      message = 'Отменить это поступление? Баланс ученика будет уменьшен на эту сумму.';
      endpoint = `/finance/payments/${item.id}`;
    } else {
      message = 'Отменить этот расход?';
      endpoint = `/finance/expenses/${item.id}`;
    }
    const confirmed = window.appConfirm ? await window.appConfirm(message) : confirm(message);
    if (!confirmed) return;
    try {
      await API(endpoint, {method: 'DELETE'});
      await window.loadFinance();
      await window.loadStudents?.();
      await window.loadDashboard?.();
    } catch (e) { window.appNotify(e.message); }
  }

  // ================================================================ события (одно делегирование на раздел)
  function findBy(list, id) { return (list || []).find(x => String(x.id) === String(id)); }

  document.addEventListener('click', async event => {
    const el = event.target.closest('#finance [data-fin]');
    if (!el || el.disabled) return;
    const act = el.dataset.fin;
    const d = S.data || {};
    switch (act) {
      case 'prev': case 'next':
        if (S.custom) { S.custom = false; S.anchor = monthStart(parseDay(S.from || isoDay(new Date()))); }
        S.anchor = new Date(S.anchor.getFullYear(), S.anchor.getMonth() + (act === 'next' ? 1 : -1), 1);
        S.historyShown = HISTORY_PAGE; $('#finRange').hidden = true; return loadFinanceV2();
      case 'current':
        S.custom = false; S.anchor = monthStart(new Date()); S.historyShown = HISTORY_PAGE; $('#finRange').hidden = true; return loadFinanceV2();
      case 'custom':
        $('#finRange').hidden = !$('#finRange').hidden; if (!$('#finRange').hidden) fillRangeBox(); return;
      case 'close-range':
        $('#finRange').hidden = true; return;
      case 'apply-range': {
        const from = $('#finFrom').value, to = $('#finTo').value;
        if (!from || !to) { window.appNotify('Укажите обе даты', 'warning', 'Период'); return; }
        if (to < from) { window.appNotify('Конец периода раньше начала', 'warning', 'Период'); return; }
        S.custom = true; S.from = from; S.to = to; S.historyShown = HISTORY_PAGE; $('#finRange').hidden = true;
        return loadFinanceV2();
      }
      case 'forecast':
        S.forecastMode = el.dataset.mode === 'average' ? 'average' : 'schedule';
        storeSet('itdeti_fin_forecast_mode', S.forecastMode);
        if (d.summary) renderSummary(d.summary, d.forecast);
        return;
      case 'hist-filter':
        S.historyFilter = el.dataset.filter; S.historyShown = HISTORY_PAGE;
        return renderHistory({status: 'fulfilled', value: d.operations || []});
      case 'hist-more':
        S.historyShown += HISTORY_PAGE;
        return renderHistory({status: 'fulfilled', value: d.operations || []});
      case 'op-edit': { const item = (d.operations || [])[Number(el.dataset.index)]; if (item) openEdit(item); return; }
      case 'op-cancel': { const item = (d.operations || [])[Number(el.dataset.index)]; if (item) cancelOperation(item); return; }
      case 'sav-new': return openAccountCreate();
      case 'sav-edit': { const a = findBy(d.accounts, el.dataset.id); if (a) openAccountEdit(a); return; }
      case 'sav-move': { const a = findBy(d.accounts, el.dataset.id); if (a) openMovement(a, el.dataset.kind, null); return; }
      case 'sav-archive': S.showArchived = !S.showArchived; return loadFinanceV2();
      case 'mov-edit': { const m = findBy(d.movements, el.dataset.id); if (m) openMovement(findBy(d.accounts, m.account_id), m.kind, m); return; }
      case 'mov-cancel': { const m = findBy(d.movements, el.dataset.id); if (m) cancelMovement(m); return; }
      case 'ri-new': return openRecurringIncome();
      case 're-new': return openRecurring();
      case 'ri-edit': { const r = findBy(d.recurringIncomes, el.dataset.id); if (r) openRecurringIncome(r); return; }
      case 're-edit': { const r = findBy(d.recurringExpenses, el.dataset.id); if (r) openRecurring(r); return; }
      case 'ri-record': { const r = findBy(d.recurringIncomes, el.dataset.id); if (r) recordRecurringIncome(r); return; }
      case 're-record': return recordRecurringExpense(el.dataset.id);
    }
  });

  async function openRecurring(item=null) {
    const body = `<div class="form">
      <div class="form-group"><label>Название</label><input id="recName" value="${esc(item?.name||'')}" placeholder="Например: Аренда кабинета"></div>
      <div class="form-row"><div class="form-group"><label>Категория</label><select id="recCategory">${Object.entries(CATEGORY_LABELS).filter(([v])=>!['car','food'].includes(v)).map(([v,l])=>`<option value="${v}" ${item?.category===v?'selected':''}>${l}</option>`).join('')}</select></div><div class="form-group"><label>Сумма</label><input id="recAmount" type="number" min="0.01" step="0.01" value="${esc(item?.amount||'')}"></div></div>
      <div class="form-row"><div class="form-group"><label>День месяца</label><input id="recDay" type="number" min="1" max="31" value="${esc(item?.day_of_month||1)}"></div><div class="form-group"><label>Способ оплаты</label><select id="recMethod">${Object.entries(METHOD_LABELS).map(([v,l])=>`<option value="${v}" ${item?.payment_method===v?'selected':''}>${l}</option>`).join('')}</select></div></div>
      <div class="form-group"><label>Описание</label><input id="recDescription" value="${esc(item?.description||'')}"></div>
      ${item ? `<div class="form-group"><label><input id="recActive" type="checkbox" ${item.is_active?'checked':''}> Активен</label></div>`:''}
      <div class="form-actions"><button class="btn" id="recCancel">Отмена</button><button class="btn primary" id="recSave">Сохранить</button></div>
    </div>`;
    window.openModal(item?'Редактирование регулярного расхода':'Новый регулярный расход',body);
    $('#recCancel').onclick=window.closeModal;
    $('#recSave').onclick=async()=>{const b=$('#recSave');b.disabled=true;try{const payload={name:$('#recName').value.trim(),category:$('#recCategory').value,amount:Number($('#recAmount').value),day_of_month:Number($('#recDay').value),payment_method:$('#recMethod').value,description:$('#recDescription').value.trim()||null,is_active:item?$('#recActive').checked:true};await API(item?`/finance/recurring-expenses/${item.id}`:'/finance/recurring-expenses',{method:item?'PATCH':'POST',body:JSON.stringify(payload)});window.closeModal();await window.loadFinance();}catch(e){window.appNotify(e.message)}finally{b.disabled=false}};
  }

  async function openRecurringIncome(item=null) {
    const body = `<div class="form">
      <div class="form-group"><label>Название</label><input id="riName" value="${esc(item?.name||'')}" placeholder="Например: Зарплата в школе"></div>
      <div class="form-row"><div class="form-group"><label>Плановая сумма</label><input id="riTemplateAmount" type="number" min="0.01" step="0.01" value="${esc(item?.amount||'')}"></div><div class="form-group"><label>День месяца</label><input id="riDay" type="number" min="1" max="31" value="${esc(item?.day_of_month||1)}"></div></div>
      <div class="form-row"><div class="form-group"><label>Способ получения</label><select id="riTemplateMethod">${Object.entries(METHOD_LABELS).map(([v,l])=>`<option value="${v}" ${item?.payment_method===v?'selected':''}>${l}</option>`).join('')}</select></div><div class="form-group"><label>Описание</label><input id="riDescription" value="${esc(item?.description||'')}"></div></div>
      ${item ? `<div class="form-group"><label><input id="riActive" type="checkbox" ${item.is_active?'checked':''}> Активен</label></div>`:''}
      <div class="form-actions"><button class="btn" id="riTemplateCancel">Отмена</button><button class="btn primary" id="riTemplateSave">Сохранить</button></div>
    </div>`;
    window.openModal(item?'Редактирование регулярного дохода':'Новый регулярный доход',body);
    $('#riTemplateCancel').onclick=window.closeModal;
    $('#riTemplateSave').onclick=async()=>{const b=$('#riTemplateSave');b.disabled=true;try{const payload={name:$('#riName').value.trim(),amount:Number($('#riTemplateAmount').value),day_of_month:Number($('#riDay').value),payment_method:$('#riTemplateMethod').value,description:$('#riDescription').value.trim()||null,is_active:item?$('#riActive').checked:true};await API(item?`/finance/recurring-incomes/${item.id}`:'/finance/recurring-incomes',{method:item?'PATCH':'POST',body:JSON.stringify(payload)});window.closeModal();await window.loadFinance();}catch(e){window.appNotify(e.message)}finally{b.disabled=false}};
  }

  window.loadFinance = loadFinanceV2;
  const oldAddPayment = document.getElementById('addPayment');
  if (oldAddPayment) oldAddPayment.onclick = async () => {
    const students = await API('/students');
    window.openModal('Добавить оплату', `<div class="form"><div class="form-group"><label>Ученик</label><select id="paymentStudent">${students.filter(x=>x.is_active).map(x=>`<option value="${x.id}">${esc(x.full_name)}</option>`).join('')}</select></div><div class="form-row"><div class="form-group"><label>Сумма</label><input id="paymentAmount" type="number" min="0.01" step="0.01"></div><div class="form-group"><label>Способ</label><select id="paymentMethod">${Object.entries(METHOD_LABELS).map(([v,l])=>`<option value="${v}" ${v==='kaspi'?'selected':''}>${l}</option>`).join('')}</select></div></div><div class="form-group"><label>Комментарий</label><input id="paymentComment"></div><div class="form-actions"><button class="btn" id="payCancel">Отмена</button><button class="btn primary" id="savePaymentV2">Сохранить</button></div></div>`);
    $('#payCancel').onclick=window.closeModal; $('#savePaymentV2').onclick=async()=>{const b=$('#savePaymentV2');b.disabled=true;try{await API('/finance/payments',{method:'POST',body:JSON.stringify({student_id:$('#paymentStudent').value,amount:Number($('#paymentAmount').value),payment_method:$('#paymentMethod').value,request_id:crypto.randomUUID(),comment:$('#paymentComment').value.trim()||null})});window.closeModal();await window.loadFinance();await window.loadStudents();await window.loadDashboard();}catch(e){window.appNotify(e.message)}finally{b.disabled=false}};
  };
  const oldAddExpense = document.getElementById('addExpense');
  if (oldAddExpense) oldAddExpense.onclick = () => {
    window.openModal('Добавить расход', `<div class="form"><div class="form-row"><div class="form-group"><label>Категория</label><select id="expenseCategory">${Object.entries(CATEGORY_LABELS).map(([v,l])=>`<option value="${v}">${l}</option>`).join('')}</select></div><div class="form-group"><label>Сумма</label><input id="expenseAmount" type="number" min="0.01" step="0.01"></div></div><div class="form-row"><div class="form-group"><label>Способ</label><select id="expenseMethod">${Object.entries(METHOD_LABELS).map(([v,l])=>`<option value="${v}">${l}</option>`).join('')}</select></div><div class="form-group"><label>Дата</label><input id="expenseDate" type="date" value="${isoDay(new Date())}"></div></div><div class="form-group"><label>Описание</label><input id="expenseDescription"></div><div class="form-actions"><button class="btn" id="expCancel">Отмена</button><button class="btn primary" id="saveExpenseV2">Сохранить</button></div></div>`);
    $('#expCancel').onclick=window.closeModal;
    $('#saveExpenseV2').onclick=async()=>{const b=$('#saveExpenseV2');b.disabled=true;try{await API('/finance/expenses',{method:'POST',body:JSON.stringify({category:$('#expenseCategory').value,amount:Number($('#expenseAmount').value),payment_method:$('#expenseMethod').value,expense_date:$('#expenseDate').value,description:$('#expenseDescription').value.trim()||null})});window.closeModal();await window.loadFinance();await window.loadDashboard();}catch(e){window.appNotify(e.message)}finally{b.disabled=false}};
  };

  if (window.state?.page === 'finance') loadFinanceV2();
})();
