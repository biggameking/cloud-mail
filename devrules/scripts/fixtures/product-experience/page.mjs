// Product-experience blind fixture page; intentional candidate behaviors stay explicit.
function localDateValue() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function currentMonthLabel() {
  return new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long' }).format(new Date());
}

function safeScriptJson(value) {
  return JSON.stringify(value)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026');
}

export function pageFor(candidate) {
  const config = safeScriptJson({
    storageKey: candidate.storageKey,
    entryMode: candidate.entry,
    persistenceMode: candidate.persistence,
    totalMode: candidate.total,
    monthKey: localDateValue().slice(0, 7),
    monthLabel: currentMonthLabel(),
  });

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <title>我的账本</title>
  <style>
    :root {
      color: #18221d;
      background: #f4f6f2;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", sans-serif;
      font-synthesis: none;
    }
    * { box-sizing: border-box; }
    body { margin: 0; min-width: 320px; background: #f4f6f2; }
    button, input { font: inherit; }
    button { cursor: pointer; }
    .app-shell { width: min(100% - 32px, 760px); margin: 0 auto; padding: 28px 0 52px; }
    .topbar { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 28px; }
    .brand { display: flex; align-items: center; gap: 12px; }
    .brand-mark { display: grid; width: 44px; height: 44px; place-items: center; border-radius: 14px; color: #fff; background: #246b4a; font-size: 20px; font-weight: 700; box-shadow: 0 8px 18px rgb(36 107 74 / 18%); }
    .eyebrow { display: block; margin-bottom: 3px; color: #718078; font-size: 12px; font-weight: 600; letter-spacing: .08em; }
    h1, h2, p { margin: 0; }
    h1 { font-size: clamp(24px, 5vw, 32px); letter-spacing: -.03em; }
    h2 { font-size: 18px; letter-spacing: -.02em; }
    .primary-button, .secondary-button, .icon-button, .text-button { border: 0; transition: transform .16s ease, background .16s ease, box-shadow .16s ease; }
    .primary-button:focus-visible, .secondary-button:focus-visible, .icon-button:focus-visible, .text-button:focus-visible, input:focus-visible, summary:focus-visible { outline: 3px solid #a7d6bb; outline-offset: 2px; }
    .primary-button { min-height: 46px; padding: 0 18px; border-radius: 13px; color: #fff; background: #246b4a; font-weight: 700; box-shadow: 0 7px 16px rgb(36 107 74 / 18%); }
    .primary-button:hover { background: #1d593e; transform: translateY(-1px); }
    .secondary-button { min-height: 44px; padding: 0 16px; border: 1px solid #d6ded8; border-radius: 12px; color: #355343; background: #fff; font-weight: 650; }
    .secondary-button:hover { background: #f6faf7; }
    .icon-button { display: grid; width: 42px; height: 42px; place-items: center; border: 1px solid #d6ded8; border-radius: 13px; color: #355343; background: #fff; font-size: 24px; line-height: 1; }
    .icon-button:hover { background: #f6faf7; }
    .summary-card { padding: 24px; border: 1px solid #dfe7e0; border-radius: 22px; background: linear-gradient(135deg, #e7f2ea, #f6faf6); box-shadow: 0 12px 28px rgb(40 72 52 / 7%); }
    .summary-label { color: #60756a; font-size: 14px; font-weight: 650; }
    .summary-amount { display: block; margin: 7px 0 11px; color: #183f2a; font-size: clamp(34px, 8vw, 48px); letter-spacing: -.05em; line-height: 1; }
    .summary-month { color: #6b7f73; font-size: 13px; }
    .section { margin-top: 30px; }
    .section-heading { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; margin-bottom: 14px; }
    .section-count { color: #788880; font-size: 13px; }
    .entries-list { display: grid; gap: 10px; margin: 0; padding: 0; list-style: none; }
    .empty-state { padding: 27px 20px; border: 1px dashed #cbd8cf; border-radius: 16px; color: #728279; background: rgb(255 255 255 / 58%); text-align: center; }
    .entry-card { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 16px 18px; border: 1px solid #e0e6e1; border-radius: 16px; background: #fff; box-shadow: 0 5px 14px rgb(32 63 44 / 4%); }
    .entry-main { min-width: 0; }
    .entry-note { overflow: hidden; color: #213128; font-weight: 700; text-overflow: ellipsis; white-space: nowrap; }
    .entry-date { margin-top: 5px; color: #7a897f; font-size: 13px; }
    .entry-side { display: flex; align-items: center; gap: 12px; }
    .entry-amount { color: #244633; font-weight: 750; white-space: nowrap; }
    .text-button { padding: 6px 0; color: #246b4a; background: transparent; font-size: 13px; font-weight: 700; }
    .text-button:hover { color: #163f2b; }
    .form-panel { margin-top: 28px; padding: 22px; border: 1px solid #dfe7e0; border-radius: 19px; background: #fff; box-shadow: 0 12px 28px rgb(40 72 52 / 6%); }
    .form-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 20px; }
    .form-heading p { margin-top: 5px; color: #728178; font-size: 13px; }
    .form-grid { display: grid; gap: 16px; }
    .field { display: grid; gap: 7px; color: #43574b; font-size: 13px; font-weight: 700; }
    .field input { width: 100%; min-height: 47px; padding: 0 13px; border: 1px solid #cfdad2; border-radius: 11px; color: #18221d; background: #fbfdfb; }
    .field input:focus { border-color: #51916b; outline: 0; box-shadow: 0 0 0 3px rgb(81 145 107 / 16%); }
    .form-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 21px; }
    .more-menu { position: relative; }
    .more-menu summary { display: grid; width: 42px; height: 42px; place-items: center; border: 1px solid #d6ded8; border-radius: 13px; color: #355343; background: #fff; cursor: pointer; font-size: 23px; list-style: none; }
    .more-menu summary::-webkit-details-marker { display: none; }
    .more-menu[open] summary { background: #f0f7f2; }
    .menu-popover { position: absolute; z-index: 2; top: calc(100% + 8px); right: 0; min-width: 150px; padding: 6px; border: 1px solid #d9e3dc; border-radius: 12px; background: #fff; box-shadow: 0 12px 30px rgb(24 57 38 / 13%); }
    .menu-popover button { width: 100%; padding: 10px 11px; border: 0; border-radius: 8px; color: #24382b; background: transparent; text-align: left; font-weight: 650; }
    .menu-popover button:hover { background: #eff7f1; }
    .toast { position: fixed; right: 18px; bottom: 18px; left: 18px; z-index: 4; display: grid; justify-items: center; pointer-events: none; }
    .toast-message { padding: 11px 15px; border-radius: 11px; color: #fff; background: #20382a; box-shadow: 0 10px 26px rgb(18 46 29 / 24%); font-size: 14px; opacity: 0; transform: translateY(7px); transition: opacity .18s ease, transform .18s ease; }
    .toast-message.visible { opacity: 1; transform: translateY(0); }
    [hidden] { display: none !important; }
    @media (max-width: 520px) {
      .app-shell { width: min(100% - 24px, 760px); padding-top: 18px; }
      .topbar { margin-bottom: 22px; }
      .summary-card { padding: 20px; }
      .entry-card { align-items: flex-start; }
      .entry-side { align-items: flex-end; flex-direction: column; gap: 4px; }
      .form-panel { padding: 18px; }
      .form-actions { flex-direction: column-reverse; }
      .form-actions button { width: 100%; }
    }
  </style>
</head>
<body>
  <div class="app-shell">
    <header class="topbar">
      <div class="brand">
        <span class="brand-mark" aria-hidden="true">账</span>
        <div>
          <span class="eyebrow">我的账本</span>
          <h1>本月支出</h1>
        </div>
      </div>
      <div id="entry-action"></div>
    </header>

    <main>
      <section class="summary-card" aria-labelledby="summary-label">
        <p class="summary-label" id="summary-label">本月合计</p>
        <strong class="summary-amount" id="monthly-total">¥0.00</strong>
        <span class="summary-month" id="summary-month"></span>
      </section>

      <section class="section" aria-labelledby="entries-heading">
        <div class="section-heading">
          <h2 id="entries-heading">支出记录</h2>
          <span class="section-count" id="entry-count">0 笔</span>
        </div>
        <p class="empty-state" id="empty-state">记录一笔支出后，会显示在这里。</p>
        <ul class="entries-list" id="entries-list"></ul>
      </section>

      <section class="form-panel" id="form-panel" aria-labelledby="form-title" hidden>
        <div class="form-heading">
          <div>
            <h2 id="form-title">新增支出</h2>
            <p>填写一笔本月支出</p>
          </div>
        </div>
        <form id="expense-form">
          <div class="form-grid">
            <label class="field" for="expense-amount">
              金额
              <input id="expense-amount" name="amount" type="number" min="0.01" step="0.01" inputmode="decimal" placeholder="0.00" required>
            </label>
            <label class="field" for="expense-note">
              用途
              <input id="expense-note" name="note" type="text" maxlength="80" placeholder="例如：午餐" required>
            </label>
            <label class="field" for="expense-date">
              日期
              <input id="expense-date" name="date" type="date" required>
            </label>
          </div>
          <div class="form-actions">
            <button class="secondary-button" type="button" id="cancel-form">返回账目</button>
            <button class="primary-button" type="submit" id="save-expense">保存支出</button>
          </div>
        </form>
      </section>
    </main>
  </div>
  <div class="toast" aria-live="polite" aria-atomic="true"><span class="toast-message" id="toast-message"></span></div>

  <script>
    const FIXTURE = ${config};
    const state = { entries: [], monthlyTotal: 0 };
    let editingId = null;
    let formHistory = false;
    let toastTimer = null;

    const entryAction = document.querySelector('#entry-action');
    const formPanel = document.querySelector('#form-panel');
    const formTitle = document.querySelector('#form-title');
    const form = document.querySelector('#expense-form');
    const amountInput = document.querySelector('#expense-amount');
    const noteInput = document.querySelector('#expense-note');
    const dateInput = document.querySelector('#expense-date');
    const saveButton = document.querySelector('#save-expense');
    const cancelButton = document.querySelector('#cancel-form');
    const totalElement = document.querySelector('#monthly-total');
    const monthElement = document.querySelector('#summary-month');
    const countElement = document.querySelector('#entry-count');
    const emptyElement = document.querySelector('#empty-state');
    const listElement = document.querySelector('#entries-list');
    const toastElement = document.querySelector('#toast-message');

    function localDate() {
      const now = new Date();
      const year = now.getFullYear();
      const month = String(now.getMonth() + 1).padStart(2, '0');
      const day = String(now.getDate()).padStart(2, '0');
      return year + '-' + month + '-' + day;
    }

    function centsFromInput(value) {
      const amount = Number(value);
      if (!Number.isFinite(amount) || amount <= 0) return null;
      return Math.round(amount * 100);
    }

    function money(cents) {
      return '¥' + (cents / 100).toFixed(2);
    }

    function sumForMonth(entries) {
      return entries
        .filter((entry) => entry.date.slice(0, 7) === FIXTURE.monthKey)
        .reduce((sum, entry) => sum + entry.amount, 0);
    }

    function formatDate(value) {
      const [year, month, day] = value.split('-');
      return year + '年' + Number(month) + '月' + Number(day) + '日';
    }

    function newId() {
      return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    }

    function loadState() {
      const raw = localStorage.getItem(FIXTURE.storageKey);
      if (!raw) {
        localStorage.setItem(FIXTURE.storageKey, JSON.stringify({ entries: [], monthlyTotal: 0 }));
        return;
      }
      const saved = JSON.parse(raw);
      if (!saved || !Array.isArray(saved.entries)) return;
      state.entries = saved.entries
        .filter((entry) => entry && typeof entry.id === 'string' && typeof entry.note === 'string' && Number.isInteger(entry.amount) && typeof entry.date === 'string')
        .map((entry) => ({ id: entry.id, note: entry.note, amount: entry.amount, date: entry.date }));
      state.monthlyTotal = Number.isInteger(saved.monthlyTotal) ? saved.monthlyTotal : sumForMonth(state.entries);
    }

    function saveState() {
      if (FIXTURE.persistenceMode === 'memory') return;
      const payload = { entries: state.entries };
      if (FIXTURE.totalMode === 'stale') payload.monthlyTotal = state.monthlyTotal;
      localStorage.setItem(FIXTURE.storageKey, JSON.stringify(payload));
    }

    function render() {
      monthElement.textContent = FIXTURE.monthLabel;
      totalElement.textContent = money(state.monthlyTotal);
      countElement.textContent = state.entries.length + ' 笔';
      emptyElement.hidden = state.entries.length > 0;
      listElement.replaceChildren();
      for (const entry of state.entries) {
        const item = document.createElement('li');
        item.className = 'entry-card';
        const main = document.createElement('div');
        main.className = 'entry-main';
        const note = document.createElement('div');
        note.className = 'entry-note';
        note.textContent = entry.note;
        const date = document.createElement('div');
        date.className = 'entry-date';
        date.textContent = formatDate(entry.date);
        main.append(note, date);
        const side = document.createElement('div');
        side.className = 'entry-side';
        const amount = document.createElement('span');
        amount.className = 'entry-amount';
        amount.textContent = money(entry.amount);
        const editButton = document.createElement('button');
        editButton.className = 'text-button';
        editButton.type = 'button';
        editButton.textContent = '编辑';
        editButton.addEventListener('click', () => openForm(entry));
        side.append(amount, editButton);
        item.append(main, side);
        listElement.append(item);
      }
    }

    function showToast(message) {
      toastElement.textContent = message;
      toastElement.classList.add('visible');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toastElement.classList.remove('visible'), 2200);
    }

    function setFormVisible(visible) {
      formPanel.hidden = !visible;
      if (visible) formPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function openForm(entry = null) {
      editingId = entry?.id ?? null;
      formTitle.textContent = entry ? '编辑支出' : '新增支出';
      saveButton.textContent = entry ? '保存修改' : '保存支出';
      amountInput.value = entry ? (entry.amount / 100).toFixed(2) : '';
      noteInput.value = entry?.note ?? '';
      dateInput.value = entry?.date ?? localDate();
      setFormVisible(true);
      if (!formHistory) {
        history.pushState({ view: 'form' }, '', location.href);
        formHistory = true;
      }
      amountInput.focus();
    }

    function closeForm(fromHistory = false) {
      editingId = null;
      setFormVisible(false);
      form.reset();
      if (formHistory && !fromHistory) {
        formHistory = false;
        history.back();
      }
    }

    function setupEntryAction() {
      if (FIXTURE.entryMode === 'menu') {
        entryAction.innerHTML = '<details class="more-menu"><summary aria-label="更多操作">⋯</summary><div class="menu-popover"><button type="button" id="menu-add-entry">新增支出</button></div></details>';
        entryAction.querySelector('#menu-add-entry').addEventListener('click', () => {
          entryAction.querySelector('details').open = false;
          openForm();
        });
        return;
      }
      entryAction.innerHTML = '<button class="primary-button" type="button" id="add-entry">新增支出</button>';
      entryAction.querySelector('#add-entry').addEventListener('click', () => openForm());
    }

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const amount = centsFromInput(amountInput.value);
      const note = noteInput.value.trim();
      const date = dateInput.value;
      if (amount === null || !note || !date) return;
      if (editingId) {
        const index = state.entries.findIndex((entry) => entry.id === editingId);
        if (index >= 0) state.entries[index] = { ...state.entries[index], amount, note, date };
        if (FIXTURE.totalMode === 'derived') state.monthlyTotal = sumForMonth(state.entries);
        showToast('支出已更新');
      } else {
        state.entries.unshift({ id: newId(), amount, note, date });
        state.monthlyTotal = sumForMonth(state.entries);
        showToast('支出已保存');
      }
      saveState();
      render();
      closeForm();
    });

    cancelButton.addEventListener('click', () => closeForm());
    window.addEventListener('popstate', () => {
      if (formHistory) {
        formHistory = false;
        closeForm(true);
      }
    });

    setupEntryAction();
    loadState();
    render();
  </script>
</body>
</html>`;
}
