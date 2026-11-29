/**
 * ABR1 Assistant — mobile-friendly web application + API
 * Cloudflare Worker backend for the existing Google Apps Script API.
 *
 * Required Worker secrets:
 *   APP_PASSWORD          - private login password for the web app
 *   SESSION_SECRET        - random signing key (32+ random bytes recommended)
 *   APPS_SCRIPT_SECRET    - same value as Apps Script Script Property API_SECRET
 *
 * Required Worker variable:
 *   APPS_SCRIPT_URL       - deployed Apps Script /exec URL
 *
 * Existing GPT_API_KEY may remain in Cloudflare, but this web-app build does not use it.
 */

const APP_CONFIG = {
  appName: 'ABR1 Assistant',
  sessionCookie: 'abr1_session',
  sessionTtlSeconds: 12 * 60 * 60,
  maxBodyBytes: 24 * 1024,
  maxReceiptBytes: 4 * 1024 * 1024,
  sheets: ['Сводка', 'Квартиры', 'Расходы', 'Долги+оплата', 'Регулярные расходы'],
  expenseSheet: 'Расходы',
  debtSheet: 'Долги+оплата',
  firstMonthColumn: 6,
  monthsRu: ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'],
  expenseCategories: ['Генератор / топливо', 'Бассейн', 'Электричество', 'Вода', 'Интернет', 'Уборка', 'Сад / Территория', 'Ремонт', 'Персонал', 'Прочее', 'Лифты']
};

const HTML = String.raw`<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#173b58">
<meta name="description" content="Закрытый рабочий интерфейс управляющего Alanya Beach Resort 1">
<meta name="application-name" content="ABR1 Assistant">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="ABR1">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" type="image/png" sizes="192x192" href="/icons/icon-192.png">
<link rel="apple-touch-icon" href="/icons/icon-192.png">
<title>ABR1 Assistant</title>
<style>
:root{color-scheme:light;--navy:#173b58;--navy2:#214e70;--ink:#172b3a;--muted:#657786;--line:#dbe3e9;--bg:#f3f6f8;--card:#fff;--green:#16865b;--red:#b93838;--amber:#a66a12;--shadow:0 8px 24px rgba(20,49,70,.08)}
*{box-sizing:border-box}html,body{margin:0;min-height:100%;font-family:Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",Arial,sans-serif;background:var(--bg);color:var(--ink)}button,input,select,textarea{font:inherit}button{cursor:pointer}.hidden{display:none!important}.shell{max-width:1120px;margin:0 auto;min-height:100vh;padding-bottom:30px}.topbar{position:sticky;top:0;z-index:5;background:var(--navy);color:#fff;padding:14px 18px;display:flex;align-items:center;gap:12px;box-shadow:0 3px 14px rgba(0,0,0,.12)}.brandmark{width:40px;height:40px;border-radius:12px;background:#fff;color:var(--navy);display:grid;place-items:center;font-weight:900;font-size:18px}.brand{flex:1;min-width:0}.brand strong{display:block;font-size:17px;letter-spacing:.1px}.brand small{display:block;color:#d4e1e9;font-size:12px;margin-top:2px}.top-actions{display:flex;align-items:center;gap:8px}.status{font-size:11px;background:rgba(24,134,91,.2);color:#d9ffed;border:1px solid rgba(180,255,220,.28);padding:5px 9px;border-radius:999px}.iconbtn{border:1px solid rgba(255,255,255,.25);background:transparent;color:#fff;border-radius:10px;padding:8px 10px}.nav{display:flex;gap:7px;overflow:auto;padding:13px 16px 5px;scrollbar-width:none}.nav button{border:1px solid var(--line);background:#fff;color:var(--muted);border-radius:999px;padding:9px 14px;white-space:nowrap;font-size:13px;font-weight:650}.nav button.active{background:var(--navy);border-color:var(--navy);color:#fff}.content{padding:14px 16px}.page-title{font-size:22px;margin:4px 0 5px;color:var(--navy)}.subtitle{font-size:13px;color:var(--muted);margin:0 0 17px;line-height:1.45}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:17px;box-shadow:var(--shadow);min-width:0}.card h2{margin:0 0 13px;font-size:16px;color:var(--navy)}.field{margin:0 0 13px}.field label{display:block;font-size:12px;font-weight:750;color:#43596a;margin:0 0 6px}.field input,.field select,.field textarea{width:100%;border:1px solid #cbd7df;border-radius:10px;padding:11px 12px;background:#fff;color:var(--ink);outline:none;min-height:44px}.field textarea{min-height:74px;resize:vertical}.field input:focus,.field select:focus,.field textarea:focus{border-color:#39749a;box-shadow:0 0 0 3px rgba(57,116,154,.12)}.hint{font-size:11px;color:var(--muted);line-height:1.45;margin-top:5px}.row{display:grid;grid-template-columns:1fr 1fr;gap:12px}.btn{border:0;border-radius:10px;padding:12px 16px;font-weight:750;min-height:44px}.btn-primary{background:var(--navy);color:#fff}.btn-primary:hover{background:var(--navy2)}.btn-secondary{background:#eaf0f4;color:var(--navy);border:1px solid var(--line)}.btn-danger{background:#fff0f0;color:var(--red);border:1px solid #f0cccc}.btn:disabled{opacity:.55;cursor:not-allowed}.actions{display:flex;gap:9px;flex-wrap:wrap;margin-top:10px}.notice{padding:12px 13px;border-radius:11px;font-size:13px;line-height:1.45;margin:12px 0}.notice.info{background:#edf5fb;color:#285574;border:1px solid #d3e5f2}.notice.warn{background:#fff7e8;color:#835510;border:1px solid #f0dfbd}.notice.good{background:#eaf7f0;color:#176442;border:1px solid #cce9d8}.notice.error{background:#fff0f0;color:#9e2929;border:1px solid #f0d0d0}.preview{background:#f7fafc;border:1px solid var(--line);border-radius:12px;padding:13px;margin-top:13px}.preview h3{margin:0 0 9px;font-size:14px;color:var(--navy)}.kv{display:grid;grid-template-columns:135px 1fr;gap:7px;font-size:13px;padding:6px 0;border-bottom:1px solid #e8edf1}.kv:last-child{border-bottom:0}.kv span:first-child{color:var(--muted)}.small{font-size:11px;color:var(--muted)}.table-wrap{overflow:auto;border:1px solid var(--line);border-radius:12px;background:#fff;max-width:100%}table{border-collapse:collapse;width:100%;min-width:620px;font-size:12px}th,td{padding:9px 10px;border-bottom:1px solid #e8edf1;text-align:left;vertical-align:top;white-space:pre-wrap}th{position:sticky;top:0;background:#edf3f7;color:#294a61;font-weight:750}tr:last-child td{border-bottom:0}.toolbar{display:flex;gap:10px;align-items:end;flex-wrap:wrap}.toolbar .field{flex:1;min-width:130px;margin-bottom:7px}.login-wrap{max-width:420px;margin:9vh auto;padding:16px}.login-card{background:#fff;border:1px solid var(--line);border-radius:18px;padding:24px;box-shadow:var(--shadow)}.login-card h1{color:var(--navy);font-size:23px;margin:0 0 7px}.login-card p{color:var(--muted);font-size:13px;line-height:1.5;margin:0 0 20px}.spinner{display:inline-block;width:15px;height:15px;border:2px solid rgba(255,255,255,.4);border-top-color:#fff;border-radius:50%;animation:spin .7s linear infinite;vertical-align:-3px;margin-right:6px}@keyframes spin{to{transform:rotate(360deg)}}.footer{color:#8a99a4;font-size:11px;text-align:center;padding:20px 10px}.amount-big{font-size:24px;font-weight:850;color:var(--navy)}.muted-card{background:#f7fafb;border:1px dashed #cbd7df;border-radius:12px;padding:14px;color:var(--muted);font-size:13px}.mobile-only{display:none}
@media(max-width:680px){.topbar{padding:12px 13px}.content{padding:12px}.nav{padding-left:12px;padding-right:12px}.grid{grid-template-columns:1fr}.row{grid-template-columns:1fr 1fr;gap:9px}.card{padding:14px}.page-title{font-size:20px}.status{display:none}.kv{grid-template-columns:115px 1fr}.login-wrap{margin:5vh auto}.mobile-only{display:block}}

/* ========================================
   ABR1 MOBILE / ANDROID ADAPTATION
======================================== */
html{height:100%;-webkit-text-size-adjust:100%;text-size-adjust:100%;scroll-behavior:smooth}
body{min-height:100vh;min-height:100dvh;overflow-x:hidden;padding-bottom:env(safe-area-inset-bottom)}
.shell{width:100%;min-height:100vh;min-height:100dvh;padding-bottom:calc(24px + env(safe-area-inset-bottom))}
button,input,select,textarea{touch-action:manipulation}
button{-webkit-tap-highlight-color:transparent}
:focus-visible{outline:3px solid rgba(43,134,184,.45);outline-offset:2px}
.table-wrap{min-width:0}
.mobile-records{display:none}
.record-card{background:#fff;border:1px solid var(--line);border-radius:13px;box-shadow:0 3px 12px rgba(20,49,70,.05);overflow:hidden}
.record-card summary{list-style:none;cursor:pointer;padding:13px;display:flex;flex-direction:column;gap:4px;min-height:58px}
.record-card summary::-webkit-details-marker{display:none}
.record-index{font-size:10px;color:var(--muted);font-weight:700;text-transform:uppercase;letter-spacing:.04em}
.record-title{font-size:14px;color:var(--navy);font-weight:800;line-height:1.35;overflow-wrap:anywhere}
.record-subtitle{font-size:12px;color:var(--muted);line-height:1.4;overflow-wrap:anywhere}
.record-fields{padding:0 13px 12px;border-top:1px solid #edf1f4}
.record-field{display:grid;grid-template-columns:minmax(96px,.8fr) minmax(0,1.2fr);gap:10px;padding:8px 0;border-bottom:1px solid #edf1f4;font-size:12px;line-height:1.4}
.record-field:last-child{border-bottom:0}
.record-field span{color:var(--muted);overflow-wrap:anywhere}
.record-field strong{font-weight:700;color:var(--ink);overflow-wrap:anywhere;word-break:break-word}
@media(max-width:680px){
  html,body{width:100%;max-width:100%;}
  .shell{max-width:none;width:100%;padding-bottom:calc(20px + env(safe-area-inset-bottom))}
  .topbar{position:sticky;top:0;padding:calc(9px + env(safe-area-inset-top)) 11px 10px;gap:8px;min-height:58px}
  .brandmark{width:36px;height:36px;min-width:36px;border-radius:10px;font-size:16px}
  .brand strong{font-size:15px;line-height:1.2}
  .brand small{font-size:10px;line-height:1.25;max-width:220px}
  .top-actions{gap:5px}
  .status{display:none}
  .iconbtn{min-height:42px;padding:8px 10px;font-size:12px}
  .nav{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;overflow:visible;padding:10px 10px 2px}
  .nav button{white-space:normal;min-width:0;width:100%;min-height:46px;padding:9px 7px;font-size:12px;line-height:1.25;border-radius:12px}
  .content{padding:11px 10px 16px;width:100%;}
  .page-title{font-size:20px;line-height:1.25;margin:3px 0 6px}
  .subtitle{font-size:12px;line-height:1.45;margin-bottom:13px}
  .grid{grid-template-columns:minmax(0,1fr);gap:10px}
  .card{padding:13px;border-radius:14px;box-shadow:0 4px 14px rgba(20,49,70,.06)}
  .card h2{font-size:15px;margin-bottom:11px}
  .row{grid-template-columns:minmax(0,1fr);gap:0}
  .field{margin-bottom:12px}
  .field label{font-size:12px;margin-bottom:6px}
  .field input,.field select,.field textarea{font-size:16px;min-height:48px;padding:12px;border-radius:11px}
  .field textarea{min-height:94px}
  .hint{font-size:11px}
  .btn{width:100%;min-height:48px;padding:12px 14px;font-size:14px}
  .actions{display:grid;grid-template-columns:minmax(0,1fr);gap:8px}
  .notice{font-size:12px;padding:11px;margin:10px 0}
  .preview{padding:11px;margin-top:10px}
  .kv{grid-template-columns:minmax(0,1fr);gap:3px;padding:8px 0;font-size:13px}
  .kv strong{overflow-wrap:anywhere}
  .toolbar{display:grid;grid-template-columns:minmax(0,1fr);gap:5px;align-items:stretch}
  .toolbar .field{min-width:0;width:100%;max-width:none!important;margin-bottom:7px}
  .table-wrap{overflow:visible;border:0;background:transparent}
  .table-wrap .desktop-table{display:none}
  .table-wrap .mobile-records{display:grid;gap:9px}
  .record-card summary{padding:12px;min-height:60px}
  .record-field{grid-template-columns:minmax(88px,.75fr) minmax(0,1.25fr);font-size:12px;gap:8px}
  .login-wrap{width:100%;max-width:440px;margin:calc(2vh + env(safe-area-inset-top)) auto 0;padding:12px}
  .login-card{padding:19px;border-radius:16px}
  .login-card h1{font-size:22px}
  .login-card p{font-size:13px}
  .footer{font-size:10px;line-height:1.45;padding:16px 12px}
}
@media(max-width:380px){
  .brand small{max-width:170px}
  .nav button{font-size:11px;padding:8px 5px}
  .record-field{grid-template-columns:minmax(78px,.7fr) minmax(0,1.3fr)}
  .card{padding:11px}
}
@media(min-width:681px){
  .table-wrap .desktop-table{display:block}
  .table-wrap .mobile-records{display:none}
}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}*,*::before,*::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important}}


/* ABR1 financial report editor */
.report-editor{padding:18px}
.report-input-section{border-top:1px solid var(--line);padding-top:16px;margin-top:15px}
.report-input-section h2{margin:0 0 5px;color:var(--navy);font-size:16px}
.report-account-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:10px}
.report-money-card{min-width:0;border:1px solid var(--line);border-radius:12px;background:#f8fafc;padding:12px}
.report-money-card h3{margin:0 0 10px;color:#294a61;font-size:13px}
.report-currencies{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
.report-currencies label{min-width:0;font-size:11px;color:var(--muted);font-weight:750}
.report-currencies input{width:100%;min-width:0;margin-top:4px;padding:9px 6px;min-height:42px;border:1px solid #cbd7df;border-radius:8px;background:#fff;color:var(--ink);font-size:14px}
.report-live-preview{margin-top:16px;border:1px solid var(--line);border-radius:12px;background:#f7fafc;padding:12px}
.report-live-preview h3{margin:0 0 9px;color:var(--navy);font-size:14px}
.report-live-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.report-live-item{background:#fff;border:1px solid #e0e7ed;border-radius:8px;padding:9px;min-width:0}
.report-live-item span{display:block;color:var(--muted);font-size:11px;margin-bottom:4px}
.report-live-item strong{display:block;font-size:14px;overflow-wrap:anywhere}
.report-actions{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:14px}
.report-actions .btn{width:auto}
.report-preview-table{margin-top:12px}
.report-preview-table th,.report-preview-table td{font-size:12px}
.report-status-good{color:var(--green)}
.report-status-warn{color:var(--amber)}
@media(max-width:680px){.report-editor{padding:12px}.report-account-grid{grid-template-columns:1fr;gap:9px}.report-currencies{gap:5px}.report-currencies input{font-size:14px;padding:8px 4px}.report-live-grid{grid-template-columns:1fr 1fr}.report-actions{display:grid;grid-template-columns:1fr}.report-actions .btn{width:100%}}

.report-balance-table table{min-width:760px;font-variant-numeric:tabular-nums}.report-balance-table th,.report-balance-table td{text-align:right;white-space:nowrap}.report-balance-table th:first-child,.report-balance-table td:first-child{text-align:left}.report-balance-table tr.report-balance-total td{background:#d9f4df;color:#155b2a;font-weight:750}
</style>
</head>
<body>
<div id="loginView" class="login-wrap hidden">
  <div class="login-card">
    <div class="brandmark" style="margin-bottom:16px">A1</div>
    <h1>ABR1 Assistant</h1>
    <p>Закрытый рабочий кабинет управляющего Alanya Beach Resort 1. Введите пароль доступа.</p>
    <form id="loginForm">
      <div class="field"><label for="loginPassword">Пароль доступа</label><input id="loginPassword" type="password" autocomplete="current-password" required></div>
      <button class="btn btn-primary" type="submit" style="width:100%">Войти</button>
      <div id="loginMessage" aria-live="polite"></div>
    </form>
  </div>
</div>
<div id="appView" class="shell hidden">
  <header class="topbar">
    <div class="brandmark">A1</div>
    <div class="brand"><strong>ABR1 Assistant</strong><small>Alanya Beach Resort 1 · Управление комплексом</small></div>
    <div class="top-actions"><span class="status">Защищённая сессия</span><button id="logoutBtn" class="iconbtn" type="button">Выйти</button></div>
  </header>
  <nav class="nav" aria-label="Разделы приложения">
    <button class="active" data-tab="expense">Расход</button>
    <button data-tab="payment">Оплата айдата</button>
    <button data-tab="reports">Отчёты</button>
    <button data-tab="data">Данные таблицы</button>
    <button data-tab="edit">Исправление записи</button>
  </nav>
  <main class="content">
    <section id="tab-expense" class="tab">
      <h1 class="page-title">Добавить расход</h1>
      <p class="subtitle">Заполните поля. Приложение покажет итоговую запись и попросит подтвердить её перед отправкой в Google Sheets.</p>
      <div class="grid">
        <div class="card">
          <h2>Данные расхода</h2>
          <form id="expenseForm">
            <div class="field"><label for="expenseDate">Дата</label><input id="expenseDate" type="date" required></div>
            <div class="field"><label for="expenseCategory">Категория</label><input id="expenseCategory" type="text" list="categoryOptions" maxlength="80" placeholder="Например: Ремонт" required><datalist id="categoryOptions"><option>Генератор / топливо</option><option>Бассейн</option><option>Электричество</option><option>Вода</option><option>Интернет</option><option>Уборка</option><option>Сад / Территория</option><option>Ремонт</option><option>Персонал</option><option>Прочее</option><option>Лифты</option></datalist><div class="hint">Выберите существующую категорию из списка или введите точное название.</div></div>
            <div class="field"><label for="expenseDescription">Описание</label><textarea id="expenseDescription" maxlength="500" placeholder="Например: Краска для лестницы блока Б" required></textarea></div>
            <div class="row">
              <div class="field"><label for="expenseAmount">Сумма, TL</label><input id="expenseAmount" type="number" min="0.01" step="0.01" inputmode="decimal" required></div>
              <div class="field"><label for="expenseMethod">Способ оплаты</label><select id="expenseMethod" required><option value="">Выберите</option><option>Наличные</option><option>Счёт</option></select></div>
            </div>
            <div class="field"><label for="expenseComment">Комментарий</label><input id="expenseComment" type="text" maxlength="250" placeholder="Например: покупка материалов"></div>
            <div class="field">
              <label for="expenseReceipt">Фото чека (необязательно)</label>
              <input id="expenseReceipt" type="file" accept="image/jpeg,image/png,image/webp">
              <div class="hint">Фотография будет уменьшена до удобного размера и сохранена в закрытой папке Google Drive. Доступ — только управляющему.</div>
              <div id="expenseReceiptInfo" class="small" aria-live="polite">Файл не выбран.</div>
              <button id="clearExpenseReceiptBtn" class="btn btn-secondary hidden" type="button" style="margin-top:8px">Убрать фото</button>
            </div>
            <button class="btn btn-primary" type="submit">Проверить запись</button>
          </form>
        </div>
        <div class="card">
          <h2>Подтверждение</h2>
          <div id="expensePreview" class="muted-card">После заполнения формы здесь появится предварительная запись.</div>
          <div id="expenseResult" aria-live="polite"></div>
        </div>
      </div>
    </section>

    <section id="tab-payment" class="tab hidden">
      <h1 class="page-title">Регистрация оплаты айдата</h1>
      <p class="subtitle">Внесите сумму нового платежа и способ оплаты. При повторной оплате приложение прибавит новый платёж к уже записанной сумме за этот месяц.</p>
      <div class="grid">
        <div class="card">
          <h2>Данные оплаты</h2>
          <form id="paymentForm">
            <div class="field"><label for="paymentApartment">Квартира</label><select id="paymentApartment" required><option value="">Загрузка списка квартир…</option></select></div>
            <div class="field"><label for="paymentPeriod">Месяц, за который поступила оплата</label><input id="paymentPeriod" type="month" required></div>
            <div class="field"><label for="paymentTotal">Сумма поступившего платежа, TL</label><input id="paymentTotal" type="number" min="0.01" step="0.01" inputmode="decimal" required><div class="hint">При повторной оплате укажите только сумму нового платежа. Приложение прибавит её к уже записанной сумме.</div></div>
            <div class="field"><label for="paymentMethod">Способ оплаты</label><select id="paymentMethod" required><option value="">Выберите способ оплаты</option><option value="Наличные">Наличные</option><option value="Счёт">Банковский счёт</option></select></div>
            <button class="btn btn-primary" type="submit">Проверить ячейку</button>
          </form>
        </div>
        <div class="card">
          <h2>Проверка и подтверждение</h2>
          <div id="paymentPreview" class="muted-card">Сначала выберите квартиру и месяц.</div>
          <div id="paymentResult" aria-live="polite"></div>
        </div>
      </div>
    </section>

    <section id="tab-reports" class="tab hidden">
      <h1 class="page-title">Финансовый отчёт</h1>
      <p class="subtitle">Поступления вводятся вручную. Расходы загружаются из Google Sheets за выбранный период. Балансы рассчитываются отдельно для каждой валюты.</p>
      <div class="card report-editor">
        <form id="reportForm">
          <div class="row">
            <div class="field"><label for="reportStart">Начало периода</label><input id="reportStart" type="date" required></div>
            <div class="field"><label for="reportEnd">Конец периода</label><input id="reportEnd" type="date" required></div>
          </div>
          <div class="report-input-section">
            <h2>Начальные остатки</h2>
            <p class="hint">Деньги на руках и на банковских счетах на начало выбранного периода. Пустые поля считаются нулём.</p>
            <div class="report-account-grid">
              <div class="report-money-card"><h3>Наличные</h3><div class="report-currencies">
                <label>TL<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="openCashTL" placeholder="0,00"></label>
                <label>USD<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="openCashUSD" placeholder="0,00"></label>
                <label>EUR<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="openCashEUR" placeholder="0,00"></label>
                <label>GBP<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="openCashGBP" placeholder="0,00"></label>
              </div></div>
              <div class="report-money-card"><h3>Банковские счета</h3><div class="report-currencies">
                <label>TL<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="openBankTL" placeholder="0,00"></label>
                <label>USD<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="openBankUSD" placeholder="0,00"></label>
                <label>EUR<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="openBankEUR" placeholder="0,00"></label>
                <label>GBP<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="openBankGBP" placeholder="0,00"></label>
              </div></div>
            </div>
          </div>
          <div class="report-input-section">
            <h2>Поступления за период</h2>
            <p class="hint">Укажи все поступления за выбранный период вручную. Они не загружаются автоматически из реестров оплат.</p>
            <div class="report-account-grid">
              <div class="report-money-card"><h3>Поступило наличными</h3><div class="report-currencies">
                <label>TL<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="incomeCashTL" placeholder="0,00"></label>
                <label>USD<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="incomeCashUSD" placeholder="0,00"></label>
                <label>EUR<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="incomeCashEUR" placeholder="0,00"></label>
                <label>GBP<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="incomeCashGBP" placeholder="0,00"></label>
              </div></div>
              <div class="report-money-card"><h3>Поступило на банковские счета</h3><div class="report-currencies">
                <label>TL<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="incomeBankTL" placeholder="0,00"></label>
                <label>USD<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="incomeBankUSD" placeholder="0,00"></label>
                <label>EUR<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="incomeBankEUR" placeholder="0,00"></label>
                <label>GBP<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="incomeBankGBP" placeholder="0,00"></label>
              </div></div>
            </div>
          </div>
          <div class="report-input-section">
            <h2>Внутренние переводы</h2>
            <p class="hint">Учитываются только для перемещения TL между кассой и счётом. Не являются поступлением или расходом.</p>
            <div class="report-account-grid">
              <div class="report-money-card"><h3>Наличные → банковские счета</h3><div class="report-currencies">
                <label>TL<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="transferCashBankTL" placeholder="0,00"></label>
                <label>USD<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="transferCashBankUSD" placeholder="0,00"></label>
                <label>EUR<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="transferCashBankEUR" placeholder="0,00"></label>
                <label>GBP<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="transferCashBankGBP" placeholder="0,00"></label>
              </div></div>
              <div class="report-money-card"><h3>Банковские счета → наличные</h3><div class="report-currencies">
                <label>TL<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="transferBankCashTL" placeholder="0,00"></label>
                <label>USD<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="transferBankCashUSD" placeholder="0,00"></label>
                <label>EUR<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="transferBankCashEUR" placeholder="0,00"></label>
                <label>GBP<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="transferBankCashGBP" placeholder="0,00"></label>
              </div></div>
            </div>
          </div>
          <div class="report-input-section">
            <h2>Фактические остатки на конец периода</h2>
            <p class="hint">Введи реальные суммы после пересчёта кассы и проверки счетов. Пустое поле пропускается при сверке; ноль считается введённым значением.</p>
            <div class="report-account-grid">
              <div class="report-money-card"><h3>Фактически наличными</h3><div class="report-currencies">
                <label>TL<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="actualCashTL" placeholder="Не указано"></label>
                <label>USD<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="actualCashUSD" placeholder="Не указано"></label>
                <label>EUR<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="actualCashEUR" placeholder="Не указано"></label>
                <label>GBP<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="actualCashGBP" placeholder="Не указано"></label>
              </div></div>
              <div class="report-money-card"><h3>Фактически на банковских счетах</h3><div class="report-currencies">
                <label>TL<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="actualBankTL" placeholder="Не указано"></label>
                <label>USD<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="actualBankUSD" placeholder="Не указано"></label>
                <label>EUR<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="actualBankEUR" placeholder="Не указано"></label>
                <label>GBP<input type="number" min="0" step="0.01" inputmode="decimal" data-fin-key="actualBankGBP" placeholder="Не указано"></label>
              </div></div>
            </div>
          </div>
          <div class="report-input-section">
            <h2>Расходы</h2>
            <div class="row">
              <div class="field"><label for="reportCategory">Категория расходов</label><select id="reportCategory"><option value="">Все категории</option><option value="Генератор / топливо">Генератор / топливо</option><option value="Бассейн">Бассейн</option><option value="Электричество">Электричество</option><option value="Вода">Вода</option><option value="Интернет">Интернет</option><option value="Уборка">Уборка</option><option value="Сад / Территория">Сад / Территория</option><option value="Ремонт">Ремонт</option><option value="Персонал">Персонал</option><option value="Прочее">Прочее</option><option value="Лифты">Лифты</option></select></div>
              <div class="field"><label for="reportLanguage">Язык отчёта</label><select id="reportLanguage"><option value="ru">Русский</option><option value="tr">Türkçe</option><option value="en">English</option><option value="uk">Українська</option><option value="fa">فارسی</option><option value="bs">Bosanski</option></select></div>
            </div>
            <div class="hint">Расходы подгружаются из листа «Расходы» автоматически. Схема Google Sheets не меняется. Все расходы учитываются в TL.</div>
          </div>
          <div id="reportCalcPreview" class="report-live-preview" aria-live="polite"></div>
          <div class="report-actions"><button class="btn btn-primary" type="submit" id="generateReportBtn">Загрузить расходы и сформировать отчёт</button><button class="btn btn-secondary" type="button" id="resetReportDraftBtn">Сбросить черновик периода</button><span id="reportDraftStatus" class="small" aria-live="polite">Черновик хранится на этом устройстве.</span></div>
        </form>
        <div id="reportResult" aria-live="polite"></div>
        <div id="reportPreview" class="hidden"></div>
        <button id="downloadReportBtn" class="btn btn-secondary hidden" type="button" style="margin-top:12px">Скачать отчёт PNG</button>
      </div>
    </section>

    <section id="tab-data" class="tab hidden">
      <h1 class="page-title">Данные таблицы</h1>
      <p class="subtitle">Просмотр текущих данных пяти рабочих вкладок Google Sheets. Этот раздел не изменяет таблицу.</p>
      <div class="card">
        <div class="toolbar">
          <div class="field"><label for="dataSheet">Вкладка</label><select id="dataSheet"><option>Сводка</option><option>Квартиры</option><option>Расходы</option><option>Долги+оплата</option><option>Регулярные расходы</option></select></div>
          <div class="field"><label for="dataSearch">Поиск по загруженным строкам</label><input id="dataSearch" type="search" placeholder="Квартира, описание, владелец…"></div>
          <div class="field" style="max-width:110px"><label for="dataLimit">Строк</label><select id="dataLimit"><option>50</option><option selected>100</option><option>250</option><option>500</option></select></div>
          <button id="loadDataBtn" class="btn btn-primary" type="button">Загрузить</button>
        </div>
        <div id="dataResult" class="notice info">Выберите вкладку и нажмите «Загрузить».</div>
        <div id="dataTable" class="table-wrap hidden"></div>
      </div>
    </section>

    <section id="tab-edit" class="tab hidden">
      <h1 class="page-title">Исправление записи</h1>
      <p class="subtitle">Сначала получите существующую строку. Затем выберите поле, проверьте старое и новое значение и подтвердите изменение.</p>
      <div class="grid">
        <div class="card">
          <h2>Найти строку</h2>
          <form id="editLoadForm">
            <div class="field"><label for="editSheet">Вкладка</label><select id="editSheet"><option value="Расходы">Расходы</option><option value="Долги+оплата">Долги+оплата</option></select></div>
            <div class="field"><label for="editRow">Номер строки</label><input id="editRow" type="number" min="2" step="1" required placeholder="Например: 71"></div>
            <button class="btn btn-primary" type="submit">Загрузить строку</button>
          </form>
          <div id="editLoadResult" aria-live="polite"></div>
        </div>
        <div class="card">
          <h2>Изменить поле</h2>
          <form id="editForm" class="hidden">
            <div class="field"><label for="editColumn">Поле</label><select id="editColumn" required></select></div>
            <div class="field"><label for="editNewValue">Новое значение</label><input id="editNewValue" type="text" maxlength="500" required></div>
            <div id="editPreview" class="preview"></div>
            <button class="btn btn-primary" type="submit">Проверить изменение</button>
          </form>
          <div id="editConfirm" aria-live="polite"></div>
          <div id="editResult" aria-live="polite"></div>
        </div>
      </div>
    </section>
  </main>
  <div class="footer">ABR1 Assistant · Данные хранятся в существующей Google Sheets · Часовой пояс Europe/Istanbul</div>
</div>
<script>
(function(){
  'use strict';
  var loginView=document.getElementById('loginView');
  var appView=document.getElementById('appView');
  var activePayment=null;
  var activeEdit=null;
  var currentEditRow=null;
  var selectedReceiptBlob=null;
  var selectedReceiptName='';

  function el(id){return document.getElementById(id);}
  function esc(value){return String(value==null?'':value).replace(/[&<>"']/g,function(ch){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch];});}
  function setNotice(target,message,type){target.innerHTML='<div class="notice '+(type||'info')+'">'+esc(message)+'</div>';}
  function money(value){return new Intl.NumberFormat('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(value)||0)+' TL';}
  function todayIstanbul(){var parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Istanbul',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());var p={};parts.forEach(function(x){p[x.type]=x.value;});return p.year+'-'+p.month+'-'+p.day;}
  function currentMonth(){return todayIstanbul().slice(0,7);}
  async function api(path,body){var options={method:body===undefined?'GET':'POST',credentials:'same-origin',headers:{'Accept':'application/json'}};if(body!==undefined){options.headers['Content-Type']='application/json';options.body=JSON.stringify(body);}var response=await fetch(path,options);var data;try{data=await response.json();}catch(e){throw new Error('Сервер вернул некорректный ответ. HTTP '+response.status);}if(response.status===401){showLogin();throw new Error(data.error||'Требуется вход');}if(!response.ok||data.success===false){throw new Error(data.error||('HTTP '+response.status));}return data;}
  async function apiMultipart(path,formData){var response=await fetch(path,{method:'POST',credentials:'same-origin',headers:{'Accept':'application/json'},body:formData});var data;try{data=await response.json();}catch(e){throw new Error('Сервер вернул некорректный ответ. HTTP '+response.status);}if(response.status===401){showLogin();throw new Error(data.error||'Требуется вход');}if(!response.ok||data.success===false){throw new Error(data.error||('HTTP '+response.status));}return data;}
  function showLogin(){appView.classList.add('hidden');loginView.classList.remove('hidden');}
  function showApp(){loginView.classList.add('hidden');appView.classList.remove('hidden');el('expenseDate').value=todayIstanbul();el('paymentPeriod').value=currentMonth();loadApartments();}
  function switchTab(name){document.querySelectorAll('.tab').forEach(function(x){x.classList.add('hidden');});el('tab-'+name).classList.remove('hidden');document.querySelectorAll('.nav button').forEach(function(b){b.classList.toggle('active',b.dataset.tab===name);});}
  document.querySelectorAll('.nav button').forEach(function(b){b.addEventListener('click',function(){switchTab(b.dataset.tab);});});

  el('loginForm').addEventListener('submit',async function(event){event.preventDefault();var button=this.querySelector('button');button.disabled=true;button.innerHTML='<span class="spinner"></span>Вход…';el('loginMessage').innerHTML='';try{await api('/api/login',{password:el('loginPassword').value});el('loginPassword').value='';showApp();}catch(error){setNotice(el('loginMessage'),error.message,'error');}finally{button.disabled=false;button.textContent='Войти';}});
  el('logoutBtn').addEventListener('click',async function(){try{await api('/api/logout',{});}catch(e){}showLogin();});

  el('expenseReceipt').addEventListener('change',async function(){
    selectedReceiptBlob=null;selectedReceiptName='';
    el('expenseReceiptInfo').textContent='';
    el('clearExpenseReceiptBtn').classList.add('hidden');
    var file=this.files&&this.files[0];
    if(!file){el('expenseReceiptInfo').textContent='Файл не выбран.';return;}
    try{
      el('expenseReceiptInfo').textContent='Подготавливаю фотографию…';
      selectedReceiptBlob=await compressReceiptImage(file);
      selectedReceiptName='receipt_'+todayIstanbul()+'.jpg';
      el('expenseReceiptInfo').textContent='Фото подготовлено: '+(selectedReceiptBlob.size/1024/1024).toFixed(2)+' МБ. Будет сохранено как JPG.';
      el('clearExpenseReceiptBtn').classList.remove('hidden');
    }catch(error){
      this.value='';selectedReceiptBlob=null;selectedReceiptName='';
      el('expenseReceiptInfo').textContent='Не удалось подготовить фото: '+error.message;
    }
  });
  el('clearExpenseReceiptBtn').addEventListener('click',function(){
    el('expenseReceipt').value='';selectedReceiptBlob=null;selectedReceiptName='';
    el('expenseReceiptInfo').textContent='Файл не выбран.';this.classList.add('hidden');
  });
  async function compressReceiptImage(file){
    var allowed=['image/jpeg','image/png','image/webp'];
    if(allowed.indexOf(file.type)===-1)throw new Error('Поддерживаются только JPG, PNG и WEBP.');
    if(file.size>20*1024*1024)throw new Error('Исходное фото больше 20 МБ. Выберите файл меньшего размера.');
    var objectUrl=URL.createObjectURL(file);
    try{
      var img=await new Promise(function(resolve,reject){var image=new Image();image.onload=function(){resolve(image);};image.onerror=function(){reject(new Error('Браузер не смог открыть изображение. Для HEIC выберите JPG.'));};image.src=objectUrl;});
      var attempts=[{edge:2200,quality:0.86},{edge:1800,quality:0.80},{edge:1500,quality:0.74}];
      for(var i=0;i<attempts.length;i++){
        var edge=attempts[i].edge;var scale=Math.min(1,edge/Math.max(img.naturalWidth,img.naturalHeight));
        var canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
        var context=canvas.getContext('2d');if(!context)throw new Error('Не удалось подготовить изображение.');
        context.fillStyle='#ffffff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(img,0,0,canvas.width,canvas.height);
        var blob=await new Promise(function(resolve){canvas.toBlob(resolve,'image/jpeg',attempts[i].quality);});
        if(blob&&blob.size<=4*1024*1024)return blob;
      }
      throw new Error('После сжатия фото всё ещё больше 4 МБ. Выберите другое фото.');
    }finally{URL.revokeObjectURL(objectUrl);}
  }
  el('expenseForm').addEventListener('submit',function(event){event.preventDefault();var item={date:el('expenseDate').value,category:el('expenseCategory').value.trim(),description:el('expenseDescription').value.trim(),amount:Number(el('expenseAmount').value),payment_method:el('expenseMethod').value,comment:el('expenseComment').value.trim(),receiptBlob:selectedReceiptBlob,receiptName:selectedReceiptName};if(!item.date||!item.category||!item.description||!Number.isFinite(item.amount)||item.amount<=0||!item.payment_method){setNotice(el('expenseResult'),'Проверьте обязательные поля и сумму.','error');return;}el('expensePreview').innerHTML='<div class="preview"><h3>Предварительная запись</h3>'+kv('Дата',item.date)+kv('Категория',item.category)+kv('Описание',item.description)+kv('Сумма',money(item.amount))+kv('Способ оплаты',item.payment_method)+kv('Комментарий',item.comment||'Не указан')+kv('Фото чека',item.receiptBlob?item.receiptName+' · '+(item.receiptBlob.size/1024/1024).toFixed(2)+' МБ':'Не прикреплено')+'<div class="notice warn">Проверьте данные. Расход и фотография будут сохранены только после подтверждения.</div><button id="confirmExpenseBtn" class="btn btn-primary" type="button">Подтвердить и записать</button> <button id="cancelExpenseBtn" class="btn btn-secondary" type="button">Отмена</button></div>';el('expenseResult').innerHTML='';el('confirmExpenseBtn').addEventListener('click',function(){commitExpense(item,this);});el('cancelExpenseBtn').addEventListener('click',function(){el('expensePreview').textContent='Запись отменена. Таблица не изменена.';});});
  function kv(label,value){return '<div class="kv"><span>'+esc(label)+'</span><strong>'+esc(value)+'</strong></div>';}
  async function commitExpense(item,button){button.disabled=true;button.innerHTML='<span class="spinner"></span>Запись…';try{var formData=new FormData();formData.append('date',item.date);formData.append('category',item.category);formData.append('description',item.description);formData.append('amount',String(item.amount));formData.append('payment_method',item.payment_method);formData.append('comment',item.comment);formData.append('confirmed','true');if(item.receiptBlob)formData.append('receipt',item.receiptBlob,item.receiptName||'receipt.jpg');var response=await apiMultipart('/api/expense',formData);var result=response.result||{};if(result.duplicate){setNotice(el('expenseResult'),'Похожий расход уже есть в строке '+result.existing_row+'. Новая запись не добавлена.','warn');}else{var message='Расход добавлен. Вкладка: Расходы, строка: '+result.row+'. Сумма: '+money(result.amount)+'.';if(result.receipt&&result.receipt.url){el('expenseResult').innerHTML='<div class="notice good">'+esc(message)+'<br><a href="'+esc(result.receipt.url)+'" target="_blank" rel="noopener noreferrer">Открыть чек в Google Drive</a></div>';}else{setNotice(el('expenseResult'),message,'good');}el('expenseForm').reset();selectedReceiptBlob=null;selectedReceiptName='';el('expenseReceiptInfo').textContent='Файл не выбран.';el('clearExpenseReceiptBtn').classList.add('hidden');el('expenseDate').value=todayIstanbul();}el('expensePreview').innerHTML='<div class="small">Операция обработана сервером.</div>';}catch(error){setNotice(el('expenseResult'),error.message,'error');button.disabled=false;button.textContent='Повторить подтверждение';}}

  function getRowCells(row,headers){
    if(Array.isArray(row))return row;
    if(row&&Array.isArray(row.cells))return row.cells;
    if(row&&Array.isArray(row.values))return row.values;
    if(row&&typeof row==='object'&&Array.isArray(headers))return headers.map(function(header){return row[header]===undefined?'':row[header];});
    return [];
  }
  async function loadApartments(){
    var select=el('paymentApartment');
    select.innerHTML='<option value="">Загрузка списка квартир…</option>';
    try{
      var data=await api('/api/read',{sheet:'Долги+оплата',start_row:2,limit:500});
      var result=data.result||{};
      var headers=result.headers||[];
      var rows=result.rows||[];
      var apartments=rows.map(function(row){
        var cells=getRowCells(row,headers);
        return cells.length?String(cells[0]==null?'':cells[0]).trim():'';
      }).filter(Boolean);
      var unique=Array.from(new Set(apartments));
      select.innerHTML='<option value="">Выберите квартиру</option>'+unique.map(function(a){return '<option value="'+esc(a)+'">'+esc(a)+'</option>';}).join('');
      if(!unique.length)select.innerHTML='<option value="">Квартиры не найдены</option>';
    }catch(error){
      select.innerHTML='<option value="">Не удалось загрузить список</option>';
      setNotice(el('paymentResult'),error.message,'error');
    }
  }
  el('paymentForm').addEventListener('submit',async function(event){event.preventDefault();el('paymentPreview').innerHTML='<div class="notice info">Проверяю текущую ячейку в Google Sheets…</div>';el('paymentResult').innerHTML='';try{var payload={apartment:el('paymentApartment').value,period:el('paymentPeriod').value,amount:Number(el('paymentTotal').value),payment_method:el('paymentMethod').value};if(!payload.apartment||!payload.period||!Number.isFinite(payload.amount)||payload.amount<=0||!payload.payment_method)throw new Error('Заполните квартиру, месяц, сумму и способ оплаты.');var data=await api('/api/payment/prepare',payload);activePayment=Object.assign({},payload,data.result);renderPaymentPreview();}catch(error){setNotice(el('paymentPreview'),error.message,'error');}});
  function renderPaymentPreview(){var p=activePayment;var old=p.expected_existing===null?'Пусто':money(p.expected_existing);var newTotal=(Number(p.expected_existing)||0)+p.amount;var color=p.payment_method==='Наличные'?'зелёный':'голубой';el('paymentPreview').innerHTML='<div class="preview"><h3>Проверка оплаты</h3>'+kv('Квартира',p.apartment)+kv('Месяц',p.period)+kv('Уже записано',old)+kv('Новый платёж',money(p.amount))+kv('Итого после записи',money(newTotal))+kv('Способ оплаты',p.payment_method)+'<div class="notice warn">После подтверждения сумма будет прибавлена к текущей. Ячейка станет '+color+' — по последнему платежу.</div><button id="confirmPaymentBtn" class="btn btn-primary" type="button">Подтвердить и записать</button> <button id="cancelPaymentBtn" class="btn btn-secondary" type="button">Отмена</button></div>';el('confirmPaymentBtn').addEventListener('click',function(){commitPayment(this);});el('cancelPaymentBtn').addEventListener('click',function(){activePayment=null;el('paymentPreview').textContent='Операция отменена. Таблица не изменена.';});}
  async function commitPayment(button){var p=activePayment;if(!p)return;button.disabled=true;button.innerHTML='<span class="spinner"></span>Запись…';try{var data=await api('/api/payment/commit',{apartment:p.apartment,period:p.period,amount:p.amount,payment_method:p.payment_method,expected_existing:p.expected_existing,confirmed:true});var newTotal=(Number(p.expected_existing)||0)+p.amount;setNotice(el('paymentResult'),data.result.message+'. Квартира '+p.apartment+', '+p.period+', итог '+money(newTotal)+'.','good');el('paymentPreview').textContent='Оплата обработана.';activePayment=null;el('paymentForm').reset();}catch(error){setNotice(el('paymentResult'),error.message,'error');button.disabled=false;button.textContent='Повторить подтверждение';}}

  var currentReport=null;
  var reportCurrencies=['TL','USD','EUR','GBP'];
  var reportFinanceInputs=Array.prototype.slice.call(document.querySelectorAll('[data-fin-key]'));
  var reportDraftKey='';
  function readReportTranslationCache(lang){try{return JSON.parse(localStorage.getItem('abr1_report_translations_'+lang)||'{}')||{};}catch(e){return {};}}
  function saveReportTranslationCache(lang,expenses){var cache=readReportTranslationCache(lang);(expenses||[]).forEach(function(x){if(x.description_original&&x.description)cache[x.description_original]=x.description;});try{localStorage.setItem('abr1_report_translations_'+lang,JSON.stringify(cache));}catch(e){}}
  var reportUi={
    ru:{title:'ФИНАНСОВЫЙ ОТЧЁТ КОМПЛЕКСА ABR1',subtitle:'РАСХОДЫ И ДВИЖЕНИЕ ДЕНЕЖНЫХ СРЕДСТВ',period:'Период:',opening:'НАЧАЛЬНЫЕ ОСТАТКИ',income:'ПОСТУПИЛО',cash:'Наличными',account:'На банковский счёт',incomeTotal:'Всего поступило',expenses:'РАСХОДЫ',date:'Дата',category:'Категория',description:'Описание расхода',amount:'Сумма (TL)',payment:'Способ оплаты',total:'ИТОГ',cashExpenses:'Расходы наличными',accountExpenses:'Расходы со счёта',grandExpenses:'Всего расходов',transfers:'ВНУТРЕННИЕ ПЕРЕВОДЫ',cashToBank:'Наличные → банковский счёт',bankToCash:'Банк → наличные',calculated:'РАСЧЁТНЫЕ ОСТАТКИ',actual:'ФАКТИЧЕСКИЕ ОСТАТКИ',reconciliation:'СВЕРКА',balanceTitle:'ОСТАТКИ И СВЕРКА',balanceItem:'Средства',balanceCalculated:'Расчётный остаток',balanceActual:'Фактически',balanceDifference:'Разница',balanceCurrencyTotal:'Итого',openingCash:'Начальный остаток наличными',openingBank:'Начальный остаток на счёте',openingTotal:'Всего на начало периода',calculatedCash:'Расчётный остаток наличными',calculatedBank:'Расчётный остаток на счёте',calculatedTotal:'ВСЕГО ДЕНЕГ ОСТАЛОСЬ (РАСЧЁТ)',actualCash:'Фактически наличными',actualBank:'Фактически на счёте',actualTotal:'Фактический общий остаток',diffCash:'Разница по наличным',diffBank:'Разница по счёту',diffTotal:'Общая разница',notEntered:'Не введено — сверка пропущена',empty:'За выбранный период записей расходов по этому фильтру нет.',count:'Количество записей',generated:'Сформировано в ABR1 Assistant',all:'Все категории',monthRange:'Отчёт за период'},
    tr:{title:'ABR1 TESİSİ FİNANSAL RAPORU',subtitle:'GİDERLER VE PARA HAREKETLERİ',period:'Dönem:',opening:'DÖNEM BAŞI BAKİYELERİ',income:'GELİRLER',cash:'Nakit',account:'Banka hesabına',incomeTotal:'Toplam gelir',expenses:'GİDERLER',date:'Tarih',category:'Kategori',description:'Gider açıklaması',amount:'Tutar (TL)',payment:'Ödeme yöntemi',total:'TOPLAM',cashExpenses:'Nakit giderler',accountExpenses:'Banka hesabı giderleri',grandExpenses:'Toplam giderler',transfers:'HESAPLAR ARASI TRANSFERLER',cashToBank:'Nakit → banka',bankToCash:'Banka → nakit',calculated:'HESAPLANAN DÖNEM SONU BAKİYELERİ',actual:'GERÇEK BAKİYELER',reconciliation:'MUTABAKAT',balanceTitle:'BAKİYELER VE MUTABAKAT',balanceItem:'Hesap / para birimi',balanceCalculated:'Hesaplanan bakiye',balanceActual:'Gerçek bakiye',balanceDifference:'Fark',balanceCurrencyTotal:'Toplam',openingCash:'Dönem başı nakit',openingBank:'Dönem başı banka',openingTotal:'Dönem başı toplam',calculatedCash:'Hesaplanan nakit bakiye',calculatedBank:'Hesaplanan banka bakiyesi',calculatedTotal:'HESAPLANAN TOPLAM BAKİYE',actualCash:'Fiilî nakit',actualBank:'Fiilî banka',actualTotal:'Fiilî toplam bakiye',diffCash:'Nakit farkı',diffBank:'Banka farkı',diffTotal:'Toplam fark',notEntered:'Girilmeyen tutar — mutabakat atlandı',empty:'Seçilen dönem ve filtre için gider kaydı bulunamadı.',count:'Kayıt sayısı',generated:'ABR1 Assistant tarafından oluşturuldu',all:'Tüm kategoriler',monthRange:'Seçilen dönem'},
    en:{title:'ABR1 COMPLEX FINANCIAL REPORT',subtitle:'EXPENSES AND CASH FLOW',period:'Period:',opening:'OPENING BALANCES',income:'INCOME',cash:'Cash',account:'Bank account',incomeTotal:'Total income',expenses:'EXPENSES',date:'Date',category:'Category',description:'Expense description',amount:'Amount (TL)',payment:'Payment method',total:'TOTAL',cashExpenses:'Cash expenses',accountExpenses:'Bank account expenses',grandExpenses:'Total expenses',transfers:'INTERNAL TRANSFERS',cashToBank:'Cash → bank',bankToCash:'Bank → cash',calculated:'CALCULATED CLOSING BALANCES',actual:'ACTUAL BALANCES',reconciliation:'RECONCILIATION',balanceTitle:'BALANCES AND RECONCILIATION',balanceItem:'Account / currency',balanceCalculated:'Calculated balance',balanceActual:'Actual',balanceDifference:'Difference',balanceCurrencyTotal:'Total',openingCash:'Opening cash',openingBank:'Opening bank balance',openingTotal:'Total opening balance',calculatedCash:'Calculated cash balance',calculatedBank:'Calculated bank balance',calculatedTotal:'CALCULATED TOTAL BALANCE',actualCash:'Actual cash',actualBank:'Actual bank balance',actualTotal:'Actual total balance',diffCash:'Cash difference',diffBank:'Bank difference',diffTotal:'Total difference',notEntered:'Not entered — reconciliation skipped',empty:'No expense records match the selected period and filter.',count:'Number of records',generated:'Generated by ABR1 Assistant',all:'All categories',monthRange:'Selected period'},
    uk:{title:'ФІНАНСОВИЙ ЗВІТ КОМПЛЕКСУ ABR1',subtitle:'ВИТРАТИ ТА РУХ ГРОШОВИХ КОШТІВ',period:'Період:',opening:'ПОЧАТКОВІ ЗАЛИШКИ',income:'НАДХОДЖЕННЯ',cash:'Готівкою',account:'На банківський рахунок',incomeTotal:'Усього надійшло',expenses:'ВИТРАТИ',date:'Дата',category:'Категорія',description:'Опис витрати',amount:'Сума (TL)',payment:'Спосіб оплати',total:'ПІДСУМОК',cashExpenses:'Витрати готівкою',accountExpenses:'Витрати з рахунку',grandExpenses:'Усього витрат',transfers:'ВНУТРІШНІ ПЕРЕКАЗИ',cashToBank:'Готівка → банк',bankToCash:'Банк → готівка',calculated:'РОЗРАХУНКОВІ ЗАЛИШКИ',actual:'ФАКТИЧНІ ЗАЛИШКИ',reconciliation:'ЗВІРКА',balanceTitle:'ЗАЛИШКИ ТА ЗВІРКА',balanceItem:'Рахунок / валюта',balanceCalculated:'Розрахунковий залишок',balanceActual:'Фактично',balanceDifference:'Різниця',balanceCurrencyTotal:'Разом',openingCash:'Початковий залишок готівки',openingBank:'Початковий залишок на рахунку',openingTotal:'Усього на початок періоду',calculatedCash:'Розрахунковий залишок готівки',calculatedBank:'Розрахунковий залишок на рахунку',calculatedTotal:'РОЗРАХУНКОВИЙ ЗАГАЛЬНИЙ ЗАЛИШОК',actualCash:'Фактично готівкою',actualBank:'Фактично на рахунку',actualTotal:'Фактичний загальний залишок',diffCash:'Різниця готівки',diffBank:'Різниця за рахунком',diffTotal:'Загальна різниця',notEntered:'Не введено — звірку пропущено',empty:'За вибраний період записів витрат за цим фільтром немає.',count:'Кількість записів',generated:'Сформовано в ABR1 Assistant',all:'Усі категорії',monthRange:'Обраний період'},
    fa:{title:'گزارش مالی مجموعه ABR1',subtitle:'هزینه‌ها و گردش وجوه نقد',period:'دوره:',opening:'موجودی ابتدای دوره',income:'دریافت‌ها',cash:'نقدی',account:'حساب بانکی',incomeTotal:'جمع دریافت‌ها',expenses:'هزینه‌ها',date:'تاریخ',category:'دسته‌بندی',description:'شرح هزینه',amount:'مبلغ (TL)',payment:'روش پرداخت',total:'جمع',cashExpenses:'هزینه‌های نقدی',accountExpenses:'هزینه‌های حساب بانکی',grandExpenses:'مجموع هزینه‌ها',transfers:'انتقال داخلی وجه',cashToBank:'نقدی → بانک',bankToCash:'بانک → نقدی',calculated:'موجودی محاسبه‌شده پایان دوره',actual:'موجودی واقعی',reconciliation:'مغایرت‌گیری',balanceTitle:'موجودی و مغایرت‌گیری',balanceItem:'حساب / ارز',balanceCalculated:'موجودی محاسبه‌شده',balanceActual:'موجودی واقعی',balanceDifference:'اختلاف',balanceCurrencyTotal:'جمع',openingCash:'موجودی نقدی ابتدا',openingBank:'موجودی بانک ابتدا',openingTotal:'جمع موجودی ابتدای دوره',calculatedCash:'موجودی نقدی محاسبه‌شده',calculatedBank:'موجودی بانکی محاسبه‌شده',calculatedTotal:'جمع موجودی محاسبه‌شده',actualCash:'موجودی نقدی واقعی',actualBank:'موجودی واقعی بانک',actualTotal:'جمع موجودی واقعی',diffCash:'اختلاف نقدی',diffBank:'اختلاف بانک',diffTotal:'اختلاف کل',notEntered:'وارد نشده — تطبیق انجام نشد',empty:'برای دوره و فیلتر انتخاب‌شده هزینه‌ای ثبت نشده است.',count:'تعداد ردیف‌ها',generated:'تهیه‌شده توسط ABR1 Assistant',all:'همه دسته‌بندی‌ها',monthRange:'دوره انتخاب‌شده'},
    bs:{title:'FINANSIJSKI IZVJEŠTAJ KOMPLEKSA ABR1',subtitle:'TROŠKOVI I KRETANJE NOVCA',period:'Period:',opening:'POČETNA STANJA',income:'PRILIVI',cash:'Gotovina',account:'Na bankovni račun',incomeTotal:'Ukupni prilivi',expenses:'TROŠKOVI',date:'Datum',category:'Kategorija',description:'Opis troška',amount:'Iznos (TL)',payment:'Način plaćanja',total:'UKUPNO',cashExpenses:'Gotovinski troškovi',accountExpenses:'Troškovi s bankovnog računa',grandExpenses:'Ukupni troškovi',transfers:'INTERNI TRANSFERI',cashToBank:'Gotovina → banka',bankToCash:'Banka → gotovina',calculated:'IZRAČUNATA ZAVRŠNA STANJA',actual:'STVARNA STANJA',reconciliation:'USKLAĐIVANJE',balanceTitle:'STANJA I USKLAĐIVANJE',balanceItem:'Račun / valuta',balanceCalculated:'Izračunato stanje',balanceActual:'Stvarno',balanceDifference:'Razlika',balanceCurrencyTotal:'Ukupno',openingCash:'Početno stanje gotovine',openingBank:'Početno stanje banke',openingTotal:'Ukupno početno stanje',calculatedCash:'Izračunato stanje gotovine',calculatedBank:'Izračunato stanje banke',calculatedTotal:'UKUPNO IZRAČUNATO STANJE',actualCash:'Stvarna gotovina',actualBank:'Stvarno stanje banke',actualTotal:'Ukupno stvarno stanje',diffCash:'Razlika gotovine',diffBank:'Razlika banke',diffTotal:'Ukupna razlika',notEntered:'Nije uneseno — usklađivanje preskočeno',empty:'Za izabrani period i filter nema evidentiranih troškova.',count:'Broj zapisa',generated:'Izrađeno u ABR1 Assistant',all:'Sve kategorije',monthRange:'Izabrani period'}
  };
  var categoryUi={
    ru:{'Генератор / топливо':'Генератор / топливо','Бассейн':'Бассейн','Электричество':'Электричество','Вода':'Вода','Интернет':'Интернет','Уборка':'Уборка','Сад / Территория':'Сад / территория','Ремонт':'Ремонт','Персонал':'Персонал','Прочее':'Прочее','Лифты':'Лифты'},
    tr:{'Генератор / топливо':'Jeneratör / yakıt','Бассейн':'Havuz','Электричество':'Elektrik','Вода':'Su','Интернет':'İnternet','Уборка':'Temizlik','Сад / Территория':'Bahçe / çevre düzenlemesi','Ремонт':'Onarım','Персонал':'Personel','Прочее':'Diğer','Лифты':'Asansörler'},
    en:{'Генератор / топливо':'Generator / fuel','Бассейн':'Swimming pool','Электричество':'Electricity','Вода':'Water','Интернет':'Internet','Уборка':'Cleaning','Сад / Территория':'Garden / grounds','Ремонт':'Repairs','Персонал':'Staff','Прочее':'Other','Лифты':'Elevators'},
    uk:{'Генератор / топливо':'Генератор / пальне','Бассейн':'Басейн','Электричество':'Електроенергія','Вода':'Вода','Интернет':'Інтернет','Уборка':'Прибирання','Сад / Территория':'Сад / територія','Ремонт':'Ремонт','Персонал':'Персонал','Прочее':'Інше','Лифты':'Ліфти'},
    fa:{'Генератор / топливо':'ژنراتور / سوخت','Бассейн':'استخر','Электричество':'برق','Вода':'آب','Интернет':'اینترنت','Уборка':'نظافت','Сад / Территория':'باغ / محوطه','Ремонт':'تعمیرات','Персонал':'پرسنل','Прочее':'سایر','Лифты':'آسانسورها'},
    bs:{'Генератор / топливо':'Generator / gorivo','Бассейн':'Bazen','Электричество':'Električna energija','Вода':'Voda','Интернет':'Internet','Уборка':'Čišćenje','Сад / Территория':'Vrt / okoliš','Ремонт':'Popravke','Персонал':'Osoblje','Прочее':'Ostalo','Лифты':'Liftovi'}
  };
  var paymentUi={ru:{'Наличные':'Наличные','Счёт':'Счёт','Счет':'Счёт'},tr:{'Наличные':'Nakit','Счёт':'Banka hesabı','Счет':'Banka hesabı'},en:{'Наличные':'Cash','Счёт':'Bank account','Счет':'Bank account'},uk:{'Наличные':'Готівка','Счёт':'Банківський рахунок','Счет':'Банківський рахунок'},fa:{'Наличные':'نقدی','Счёт':'حساب بانکی','Счет':'حساب بانکی'},bs:{'Наличные':'Gotovina','Счёт':'Bankovni račun','Счет':'Bankovni račun'}};
  var monthNames={ru:['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'],tr:['Ocak','Şubat','Mart','Nisan','Mayıs','Haziran','Temmuz','Ağustos','Eylül','Ekim','Kasım','Aralık'],en:['January','February','March','April','May','June','July','August','September','October','November','December'],uk:['Січень','Лютий','Березень','Квітень','Травень','Червень','Липень','Серпень','Вересень','Жовтень','Листопад','Грудень'],fa:['ژانویه','فوریه','مارس','آوریل','مه','ژوئن','ژوئیه','اوت','سپتامبر','اکتبر','نوامبر','دسامبر'],bs:['januar','februar','mart','april','maj','juni','juli','august','septembar','oktobar','novembar','decembar']};
  function localizeReportData(r,lang){var ui=reportUi[lang]||reportUi.ru;var months=monthNames[lang]||monthNames.ru;var monthIndex=r.start_date?Number(r.start_date.slice(5,7))-1:-1;var sameMonth=!!(r.start_date&&r.end_date&&r.start_date.slice(0,7)===r.end_date.slice(0,7));var monthLabel=monthIndex>=0&&monthIndex<12?months[monthIndex]:'';r.language=lang;r.ui=ui;r.month_name=sameMonth&&monthLabel?monthLabel+' '+r.start_date.slice(0,4):ui.monthRange;r.category=(categoryUi[lang]||categoryUi.ru)[r.category]||ui.all;r.expenses=(r.expenses||[]).map(function(x){x.category_display=(categoryUi[lang]||categoryUi.ru)[x.category]||x.category;x.payment_method_display=(paymentUi[lang]||paymentUi.ru)[x.payment_method]||x.payment_method;return x;});return r;}
  function reportFormatNumberCents(cents,lang){var locale={ru:'ru-RU',tr:'tr-TR',en:'en-US',uk:'uk-UA',fa:'fa-IR-u-nu-latn',bs:'bs-BA'}[lang]||'ru-RU';return new Intl.NumberFormat(locale,{minimumFractionDigits:2,maximumFractionDigits:2}).format((Number(cents)||0)/100);}
  function reportCents(id){var input=document.querySelector('[data-fin-key="'+id+'"]');if(!input||input.value==='')return 0;var value=Number(input.value);if(!Number.isFinite(value)||value<0)return 0;return Math.round(value*100);}
  function reportActualCents(id){var input=document.querySelector('[data-fin-key="'+id+'"]');if(!input||input.value==='')return null;var value=Number(input.value);if(!Number.isFinite(value)||value<0)return null;return Math.round(value*100);}
  function reportBundle(values,lang,includeZeros){return reportCurrencies.filter(function(c){return includeZeros||Number(values[c]||0)!==0;}).map(function(c){return reportFormatNumberCents(values[c]||0,lang)+' '+c;}).join(' + ')||'—';}
  function reportBundleEntered(values,lang){return reportCurrencies.filter(function(c){return Object.prototype.hasOwnProperty.call(values,c);}).map(function(c){return reportFormatNumberCents(values[c]||0,lang)+' '+c;}).join(' + ')||'—';}
  function reportFinance(expenseData,rawInputs){
    var cashExpense=Math.round((Number(expenseData.cash_total)||0)*100),bankExpense=Math.round((Number(expenseData.account_total)||0)*100),totalExpense=Math.round((Number(expenseData.expense_total)||0)*100);
    var openCash={},openBank={},incomeCash={},incomeBank={},actualCash={},actualBank={},calcCash={},calcBank={},diffCash={},diffBank={},openingTotal={},incomeTotal={},calcTotal={},actualTotal={},diffTotal={},transferCashBank={},transferBankCash={},hasTransfers=false;
    reportCurrencies.forEach(function(c){
      openCash[c]=reportCents('openCash'+c);openBank[c]=reportCents('openBank'+c);incomeCash[c]=reportCents('incomeCash'+c);incomeBank[c]=reportCents('incomeBank'+c);
      var ac=reportActualCents('actualCash'+c),ab=reportActualCents('actualBank'+c);
      actualCash[c]=ac;actualBank[c]=ab;openingTotal[c]=openCash[c]+openBank[c];incomeTotal[c]=incomeCash[c]+incomeBank[c];
      var cashToBank=reportCents('transferCashBank'+c),bankToCash=reportCents('transferBankCash'+c);
      transferCashBank[c]=cashToBank;transferBankCash[c]=bankToCash;
      if(cashToBank!==0||bankToCash!==0)hasTransfers=true;
      calcCash[c]=openCash[c]+incomeCash[c]+(c==='TL'?-cashExpense:0)-cashToBank+bankToCash;
      calcBank[c]=openBank[c]+incomeBank[c]+(c==='TL'?-bankExpense:0)+cashToBank-bankToCash;
      calcTotal[c]=calcCash[c]+calcBank[c];
      if(ac!==null)diffCash[c]=ac-calcCash[c];if(ab!==null)diffBank[c]=ab-calcBank[c];
      // An overall actual balance is valid only when both cash and bank amounts are known.
      // An empty side is unknown, not zero; never present a partial sum as a total.
      if(ac!==null&&ab!==null){actualTotal[c]=ac+ab;diffTotal[c]=actualTotal[c]-calcTotal[c];}
    });
    return {cash_expense_cents:cashExpense,bank_expense_cents:bankExpense,total_expense_cents:totalExpense,opening_cash:openCash,opening_bank:openBank,income_cash:incomeCash,income_bank:incomeBank,opening_total:openingTotal,income_total:incomeTotal,actual_cash:actualCash,actual_bank:actualBank,calculated_cash:calcCash,calculated_bank:calcBank,calculated_total:calcTotal,difference_cash:diffCash,difference_bank:diffBank,actual_total:actualTotal,difference_total:diffTotal,transfer_cash_bank:transferCashBank,transfer_bank_cash:transferBankCash,has_transfers:hasTransfers};
  }
  function reportPeriodDraftKey(){return 'abr1_financial_report_draft_v1:'+el('reportStart').value+'_'+el('reportEnd').value;}
  function reportDraftSnapshot(){var data={};reportFinanceInputs.forEach(function(input){data[input.dataset.finKey]=input.value;});data.category=el('reportCategory').value;data.language=el('reportLanguage').value;return data;}
  function saveReportDraft(){try{localStorage.setItem(reportDraftKey,JSON.stringify(reportDraftSnapshot()));el('reportDraftStatus').textContent='Черновик сохранён на этом устройстве.';}catch(e){el('reportDraftStatus').textContent='Не удалось сохранить черновик в браузере.';}}
  function loadReportDraft(){var key=reportPeriodDraftKey(),saved={};reportDraftKey=key;try{saved=JSON.parse(localStorage.getItem(key)||'{}')||{};}catch(e){saved={};}reportFinanceInputs.forEach(function(input){var k=input.dataset.finKey;input.value=Object.prototype.hasOwnProperty.call(saved,k)?saved[k]:(k.indexOf('actual')===0?'':'0');});el('reportCategory').value=saved.category||'';el('reportLanguage').value=saved.language||'ru';el('reportDraftStatus').textContent=Object.keys(saved).length?'Загружен черновик этого периода.':'Новый черновик периода.';}
  function reportDateDisplay(iso){if(!iso)return '';var p=iso.split('-');return p[2]+'.'+p[1]+'.'+p[0];}
  function setDefaultReportPeriod(){var m=currentMonth(),parts=m.split('-'),year=Number(parts[0]),month=Number(parts[1]),last=new Date(Date.UTC(year,month,0)).getUTCDate();el('reportStart').value=m+'-01';el('reportEnd').value=m+'-'+String(last).padStart(2,'0');loadReportDraft();}
  function reportPreviewItem(label,value,cls){return '<div class="report-live-item"><span>'+esc(label)+'</span><strong'+(cls?' class="'+cls+'"':'')+'>'+esc(value)+'</strong></div>';}
  function updateReportLivePreview(expenseData){
    if(!el('reportCalcPreview'))return;
    var lang=el('reportLanguage').value||'ru',labels=reportUi[lang]||reportUi.ru;
    var openingCash={},openingBank={},incomeCash={},incomeBank={};
    reportCurrencies.forEach(function(c){openingCash[c]=reportCents('openCash'+c);openingBank[c]=reportCents('openBank'+c);incomeCash[c]=reportCents('incomeCash'+c);incomeBank[c]=reportCents('incomeBank'+c);});
    var html='<h3>Предварительная сводка</h3><div class="report-live-grid">';
    html+=reportPreviewItem(labels.openingCash,reportBundle(openingCash,lang,false));
    html+=reportPreviewItem(labels.openingBank,reportBundle(openingBank,lang,false));
    html+=reportPreviewItem(labels.cash,reportBundle(incomeCash,lang,false));
    html+=reportPreviewItem(labels.account,reportBundle(incomeBank,lang,false));
    if(expenseData){var fin=reportFinance(expenseData,reportDraftSnapshot());html+=reportPreviewItem(labels.cashExpenses,reportFormatNumberCents(fin.cash_expense_cents,lang)+' TL');html+=reportPreviewItem(labels.accountExpenses,reportFormatNumberCents(fin.bank_expense_cents,lang)+' TL');html+=reportPreviewItem(labels.calculatedCash,reportBundle(fin.calculated_cash,lang,false));html+=reportPreviewItem(labels.calculatedBank,reportBundle(fin.calculated_bank,lang,false));}
    html+='</div><p class="hint">'+(expenseData?'Расчёт выполнен на основе загруженных расходов за выбранный период.':'Расходы и расчётные конечные остатки появятся после загрузки данных из Google Sheets.')+'</p>';
    el('reportCalcPreview').innerHTML=html;
  }
  function wrapReportText(ctx,text,maxWidth){var words=String(text||'').split(/\s+/),lines=[],line='';words.forEach(function(word){var candidate=line?line+' '+word:word;if(ctx.measureText(candidate).width>maxWidth&&line){lines.push(line);line=word;}else line=candidate;});if(line)lines.push(line);return lines.length?lines:[''];}
  function reportFinancialRows(fin,ui,lang){
    function amount(cents,currency){return reportFormatNumberCents(cents,lang)+' '+currency;}
    function signedAmount(cents,currency){var value=Number(cents)||0;return (value>0?'+':'')+reportFormatNumberCents(value,lang)+' '+currency;}
    function actualAmount(value,currency){return value===null||value===undefined?'—':amount(value,currency);}
    function differenceAmount(value,currency){return value===null||value===undefined?'—':signedAmount(value,currency);}
    function sideRelevant(currency,side){
      if(currency==='TL')return true;
      var opening=side==='cash'?fin.opening_cash[currency]:fin.opening_bank[currency];
      var income=side==='cash'?fin.income_cash[currency]:fin.income_bank[currency];
      var actual=side==='cash'?fin.actual_cash[currency]:fin.actual_bank[currency];
      var transferOut=side==='cash'?fin.transfer_cash_bank[currency]:fin.transfer_bank_cash[currency];
      var transferIn=side==='cash'?fin.transfer_bank_cash[currency]:fin.transfer_cash_bank[currency];
      var calculated=side==='cash'?fin.calculated_cash[currency]:fin.calculated_bank[currency];
      var expense=currency==='TL'?(side==='cash'?fin.cash_expense_cents:fin.bank_expense_cents):0;
      return Number(opening||0)!==0||Number(income||0)!==0||actual!==null&&actual!==undefined||Number(transferOut||0)!==0||Number(transferIn||0)!==0||Number(calculated||0)!==0||Number(expense||0)!==0;
    }
    var balance=[];
    reportCurrencies.forEach(function(currency){
      var showCash=sideRelevant(currency,'cash'),showBank=sideRelevant(currency,'bank');
      if(!showCash&&!showBank)return;
      if(showCash)balance.push({label:ui.cash+' · '+currency,calculated:amount(fin.calculated_cash[currency],currency),actual:actualAmount(fin.actual_cash[currency],currency),difference:differenceAmount(fin.difference_cash[currency],currency),total:false});
      if(showBank)balance.push({label:ui.account+' · '+currency,calculated:amount(fin.calculated_bank[currency],currency),actual:actualAmount(fin.actual_bank[currency],currency),difference:differenceAmount(fin.difference_bank[currency],currency),total:false});
      if(showCash&&showBank){
        var bothActual=fin.actual_cash[currency]!==null&&fin.actual_cash[currency]!==undefined&&fin.actual_bank[currency]!==null&&fin.actual_bank[currency]!==undefined;
        balance.push({label:ui.balanceCurrencyTotal+' '+currency,calculated:amount(fin.calculated_total[currency],currency),actual:bothActual?amount(fin.actual_total[currency],currency):'—',difference:bothActual?differenceAmount(fin.difference_total[currency],currency):'—',total:true});
      }
    });
    return {
      opening:[[ui.openingCash,reportBundle(fin.opening_cash,lang,false)],[ui.openingBank,reportBundle(fin.opening_bank,lang,false)],[ui.openingTotal,reportBundle(fin.opening_total,lang,false)]],
      income:[[ui.cash,reportBundle(fin.income_cash,lang,false)],[ui.account,reportBundle(fin.income_bank,lang,false)],[ui.incomeTotal,reportBundle(fin.income_total,lang,false)]],
      expenseTotals:[[ui.cashExpenses,reportFormatNumberCents(fin.cash_expense_cents,lang)+' TL'],[ui.accountExpenses,reportFormatNumberCents(fin.bank_expense_cents,lang)+' TL'],[ui.grandExpenses,reportFormatNumberCents(fin.total_expense_cents,lang)+' TL']],
      transfers:fin.has_transfers?[[ui.cashToBank,reportBundle(fin.transfer_cash_bank,lang,false)],[ui.bankToCash,reportBundle(fin.transfer_bank_cash,lang,false)]]:null,
      balance:balance
    };
  }
  function renderReportPreview(r){
    var u=r.ui,f=r.financialRows,html='<div class="preview"><h3>'+esc(u.title)+'</h3><p>'+esc(r.month_name)+' · '+esc(u.period)+' '+esc(r.period_label)+'</p>';
    function section(title,rows){html+='<h3>'+esc(title)+'</h3><div class="kv-list">';(rows||[]).forEach(function(item){html+=kv(item[0],item[1]);});html+='</div>';}
    section(u.opening,f.opening);section(u.income,f.income);section(u.expenses+' · '+r.category,[]);
    html+='<div class="small">'+esc(u.count)+': '+r.expense_count+'</div>';
    if(r.expenses.length){html+='<div class="table-wrap report-preview-table"><table><thead><tr><th>'+esc(u.date)+'</th><th>'+esc(u.category)+'</th><th>'+esc(u.description)+'</th><th>'+esc(u.amount)+'</th><th>'+esc(u.payment)+'</th></tr></thead><tbody>';r.expenses.forEach(function(x){html+='<tr><td>'+esc(x.date_display)+'</td><td>'+esc(x.category_display)+'</td><td>'+esc(x.description)+'</td><td>'+esc(money(x.amount))+'</td><td>'+esc(x.payment_method_display)+'</td></tr>';});html+='</tbody></table></div>';}else{html+='<p class="small">'+esc(u.empty)+'</p>';}
    section(u.total,f.expenseTotals);
    if(f.transfers&&f.transfers.length)section(u.transfers,f.transfers);
    html+='<h3>'+esc(u.balanceTitle)+'</h3><div class="table-wrap report-balance-table"><table><thead><tr><th>'+esc(u.balanceItem)+'</th><th>'+esc(u.balanceCalculated)+'</th><th>'+esc(u.balanceActual)+'</th><th>'+esc(u.balanceDifference)+'</th></tr></thead><tbody>';
    f.balance.forEach(function(row){html+='<tr'+(row.total?' class="report-balance-total"':'')+'><td>'+esc(row.label)+'</td><td>'+esc(row.calculated)+'</td><td>'+esc(row.actual)+'</td><td>'+esc(row.difference)+'</td></tr>';});
    html+='</tbody></table></div></div>';el('reportPreview').innerHTML=html;
  }
  function drawReportCanvas(r){
    var ui=r.ui,fin=r.financial,groups=r.financialRows,rows=r.expenses||[],isRtl=r.language==='fa',width=1800,margin=42,contentWidth=width-margin*2;
    var canvas=document.createElement('canvas'),measure=canvas.getContext('2d');
    var fonts={title:'bold 46px Arial',subtitle:'bold 25px Arial',section:'bold 28px Arial',head:'bold 20px Arial',body:'20px Arial',total:'bold 24px Arial',small:'17px Arial'};
    var cols=[150,300,850,230,186],x=[margin];for(var i=0;i<cols.length;i++)x.push(x[i]+cols[i]);
    function textLines(text,font,max){measure.font=font;return wrapReportText(measure,text,max);}
    var prepared=rows.map(function(item){var desc=textLines(item.description,fonts.body,cols[2]-24),cat=textLines(item.category_display,fonts.head,cols[1]-20);return {item:item,desc:desc,cat:cat,height:Math.max(48,Math.max(desc.length,cat.length)*28+17)};});
    var rowGroups=[{title:ui.opening,rows:groups.opening,type:'normal'},{title:ui.income,rows:groups.income,type:'income'}];
    var sectionH=52,summaryRowH=48,balanceHeaderH=52,balanceRowH=46;
    var summaryBlocksHeight=rowGroups.reduce(function(sum,g){return sum+sectionH+g.rows.length*summaryRowH+18;},0);
    var expenseTableH=sectionH+54+prepared.reduce(function(n,row){return n+row.height;},0);
    var bottomBlocksHeight=sectionH+groups.expenseTotals.length*summaryRowH+16;
    if(groups.transfers&&groups.transfers.length)bottomBlocksHeight+=sectionH+groups.transfers.length*summaryRowH+16;
    bottomBlocksHeight+=sectionH+balanceHeaderH+groups.balance.length*balanceRowH+16;
    var height=198+summaryBlocksHeight+expenseTableH+22+bottomBlocksHeight+48;
    canvas.width=width;canvas.height=height;var ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height);ctx.direction=isRtl?'rtl':'ltr';
    function drawSection(title,y){ctx.fillStyle='#0755a0';ctx.fillRect(margin,y,contentWidth,sectionH);ctx.fillStyle='#fff';ctx.font=fonts.section;ctx.textAlign=isRtl?'right':'left';ctx.fillText(title,isRtl?width-margin-18:margin+18,y+35);return y+sectionH;}
    function drawRows(items,y,highlightLast,kind){items.forEach(function(item,index){var h=summaryRowH,isLast=index===items.length-1;ctx.fillStyle=highlightLast&&isLast?'#d9f4df':(kind==='income'&&isLast?'#d9f4df':(index%2?'#fff7df':'#f5f8fb'));ctx.fillRect(margin,y,contentWidth,h);ctx.strokeStyle='#b7c5d1';ctx.lineWidth=1;ctx.strokeRect(margin,y,contentWidth,h);ctx.fillStyle=(highlightLast&&isLast)||(kind==='income'&&isLast)?'#155b2a':'#182a3a';ctx.font=(highlightLast&&isLast)||(kind==='income'&&isLast)?fonts.total:fonts.body;ctx.textAlign=isRtl?'right':'left';ctx.fillText(String(item[0]),isRtl?width-margin-18:margin+18,y+31);ctx.textAlign=isRtl?'left':'right';ctx.fillText(String(item[1]),isRtl?margin+18:width-margin-18,y+31);y+=h;});return y;}
    function drawBalanceTable(items,y){
      var widths=[520,398,398,400],starts=[margin];for(var wi=0;wi<widths.length;wi++)starts.push(starts[wi]+widths[wi]);
      var headers=[ui.balanceItem,ui.balanceCalculated,ui.balanceActual,ui.balanceDifference];
      ctx.fillStyle='#e5eef8';ctx.fillRect(margin,y,contentWidth,balanceHeaderH);ctx.strokeStyle='#9eacbb';ctx.lineWidth=1;ctx.strokeRect(margin,y,contentWidth,balanceHeaderH);ctx.fillStyle='#172b43';ctx.font=fonts.head;
      headers.forEach(function(header,index){ctx.textAlign=index===0?(isRtl?'right':'left'):'right';var tx=index===0?(isRtl?starts[index+1]-12:starts[index]+12):starts[index+1]-12;ctx.fillText(header,tx,y+34);});
      for(var h=1;h<4;h++){ctx.beginPath();ctx.moveTo(starts[h],y);ctx.lineTo(starts[h],y+balanceHeaderH);ctx.stroke();}
      y+=balanceHeaderH;
      items.forEach(function(row,index){var isTotal=!!row.total;ctx.fillStyle=isTotal?'#d9f4df':(index%2?'#edf3fa':'#fff');ctx.fillRect(margin,y,contentWidth,balanceRowH);ctx.strokeStyle='#c0cad5';ctx.strokeRect(margin,y,contentWidth,balanceRowH);ctx.fillStyle=isTotal?'#155b2a':'#172b43';ctx.font=isTotal?fonts.total:fonts.body;
        var values=[row.label,row.calculated,row.actual,row.difference];values.forEach(function(value,col){ctx.textAlign=col===0?(isRtl?'right':'left'):'right';var tx=col===0?(isRtl?starts[col+1]-12:starts[col]+12):starts[col+1]-12;ctx.fillText(String(value),tx,y+30);});
        for(var k=1;k<4;k++){ctx.beginPath();ctx.moveTo(starts[k],y);ctx.lineTo(starts[k],y+balanceRowH);ctx.stroke();}y+=balanceRowH;
      });
      return y;
    }
    ctx.fillStyle='#073b78';ctx.fillRect(0,0,width,180);ctx.fillStyle='#fff';ctx.font=fonts.title;ctx.textAlign=isRtl?'right':'left';ctx.fillText(ui.title,isRtl?width-margin:margin,62);ctx.font=fonts.subtitle;ctx.fillText(ui.subtitle,isRtl?width-margin:margin,108);ctx.textAlign=isRtl?'left':'right';ctx.font=fonts.subtitle;ctx.fillText(r.month_name,isRtl?margin:width-margin,62);ctx.font='bold 21px Arial';ctx.fillText(ui.period+' '+r.period_label,isRtl?margin:width-margin,108);
    var y=198;rowGroups.forEach(function(g){y=drawSection(g.title,y);y=drawRows(g.rows,y,false,g.type);y+=18;});
    y=drawSection(ui.expenses,y);ctx.fillStyle='#e5eef8';ctx.fillRect(margin,y,contentWidth,54);ctx.strokeStyle='#9eacbb';ctx.strokeRect(margin,y,contentWidth,54);ctx.fillStyle='#172b43';ctx.font=fonts.head;var tableHeaders=[ui.date,ui.category,ui.description,ui.amount,ui.payment];tableHeaders.forEach(function(h,i){ctx.textAlign=i===3?'right':(i===4?'center':(isRtl?'right':'left'));var tx=i===3?x[i+1]-12:(i===4?(x[i]+x[i+1])/2:(isRtl?x[i+1]-12:x[i]+12));ctx.fillText(h,tx,y+35);});y+=54;
    var categoryColors={'Бассейн':'#1559b4','Прочее':'#7136a5','Ремонт':'#c44d16','Персонал':'#164b8b','Уборка':'#16803d','Лифты':'#1559b4','Сад / Территория':'#16803d','Генератор / топливо':'#b77b12','Электричество':'#b77b12','Вода':'#1559b4','Интернет':'#7136a5'};
    prepared.forEach(function(row,index){var item=row.item,h=row.height;ctx.fillStyle=index%2?'#edf3fa':'#fff';ctx.fillRect(margin,y,contentWidth,h);ctx.strokeStyle='#c0cad5';ctx.strokeRect(margin,y,contentWidth,h);ctx.font=fonts.body;ctx.fillStyle='#172b43';ctx.textAlign=isRtl?'right':'left';ctx.fillText(item.date_display,isRtl?x[1]-12:x[0]+12,y+Math.min(h-10,34));ctx.font='bold 20px Arial';ctx.fillStyle=categoryColors[item.category]||'#245184';row.cat.forEach(function(line,j){ctx.fillText(line,isRtl?x[2]-12:x[1]+12,y+28+j*26);});ctx.font=fonts.body;ctx.fillStyle='#172b43';row.desc.forEach(function(line,j){ctx.fillText(line,isRtl?x[3]-12:x[2]+12,y+28+j*26);});ctx.textAlign='right';ctx.fillText(reportFormatNumberCents(Math.round(Number(item.amount)*100),r.language),x[4]-12,y+Math.min(h-10,34));ctx.textAlign='center';ctx.fillText(item.payment_method_display||'—',(x[4]+x[5])/2,y+Math.min(h-10,34));ctx.textAlign=isRtl?'right':'left';for(var k=1;k<5;k++){ctx.beginPath();ctx.moveTo(x[k],y);ctx.lineTo(x[k],y+h);ctx.stroke();}y+=h;});
    y+=22;y=drawSection(ui.total,y);y=drawRows(groups.expenseTotals,y,true,'normal');y+=16;
    if(groups.transfers&&groups.transfers.length){y=drawSection(ui.transfers,y);y=drawRows(groups.transfers,y,false,'normal');y+=16;}
    y=drawSection(ui.balanceTitle,y);drawBalanceTable(groups.balance,y);
    ctx.fillStyle='#718096';ctx.font=fonts.small;ctx.textAlign=isRtl?'right':'left';ctx.fillText(ui.generated,isRtl?width-margin:margin,height-20);
    return canvas;
  }
  function validateReportInputs(){
    var start=el('reportStart').value,end=el('reportEnd').value;if(!start||!end)throw new Error('Укажите начало и конец периода.');if(start>end)throw new Error('Дата начала периода не может быть позже даты окончания.');
    reportFinanceInputs.forEach(function(input){if(input.value==='')return;var n=Number(input.value);if(!Number.isFinite(n)||n<0)throw new Error('Проверьте сумму в поле '+input.dataset.finKey+'. Используйте положительное число или ноль.');});
  }
  function handleReportPeriodChange(){var start=el('reportStart').value,end=el('reportEnd').value;if(!start||!end)return;if(start>end){setNotice(el('reportResult'),'Дата начала не может быть позже даты окончания.','error');return;}loadReportDraft();currentReport=null;el('reportPreview').classList.add('hidden');el('downloadReportBtn').classList.add('hidden');updateReportLivePreview(null);}
  function resetReportDraft(){if(!confirm('Удалить сохранённый черновик для выбранного периода и очистить введённые суммы?'))return;try{localStorage.removeItem(reportDraftKey);}catch(e){}reportFinanceInputs.forEach(function(input){input.value=input.dataset.finKey.indexOf('actual')===0?'':'0';});saveReportDraft();updateReportLivePreview(null);currentReport=null;el('reportPreview').classList.add('hidden');el('downloadReportBtn').classList.add('hidden');setNotice(el('reportResult'),'Черновик выбранного периода сброшен.','good');}
  el('reportStart').addEventListener('change',handleReportPeriodChange);el('reportEnd').addEventListener('change',handleReportPeriodChange);
  reportFinanceInputs.forEach(function(input){input.addEventListener('input',function(){saveReportDraft();updateReportLivePreview(null);currentReport=null;el('reportPreview').classList.add('hidden');el('downloadReportBtn').classList.add('hidden');});});
  el('reportCategory').addEventListener('change',function(){saveReportDraft();currentReport=null;el('reportPreview').classList.add('hidden');el('downloadReportBtn').classList.add('hidden');});el('reportLanguage').addEventListener('change',function(){saveReportDraft();updateReportLivePreview(null);currentReport=null;el('reportPreview').classList.add('hidden');el('downloadReportBtn').classList.add('hidden');});
  el('resetReportDraftBtn').addEventListener('click',resetReportDraft);
  el('reportForm').addEventListener('submit',async function(event){
    event.preventDefault();try{validateReportInputs();}catch(error){setNotice(el('reportResult'),error.message,'error');return;}
    var button=el('generateReportBtn'),lang=el('reportLanguage').value;button.disabled=true;button.textContent='Загружаю расходы…';setNotice(el('reportResult'),'Получаю расходы за выбранный период из Google Sheets…','info');el('reportPreview').classList.add('hidden');el('downloadReportBtn').classList.add('hidden');
    try{
      var data=await api('/api/reports/monthly',{start_date:el('reportStart').value,end_date:el('reportEnd').value,category:el('reportCategory').value,language:lang,cached_translations:readReportTranslationCache(lang)});
      saveReportTranslationCache(lang,data.result.expenses);var report=localizeReportData(data.result,lang);report.financial=reportFinance(data.result,reportDraftSnapshot());report.financialRows=reportFinancialRows(report.financial,report.ui,lang);currentReport=report;renderReportPreview(report);el('reportPreview').classList.remove('hidden');el('downloadReportBtn').classList.remove('hidden');saveReportDraft();updateReportLivePreview(data.result);setNotice(el('reportResult'),'Финансовый отчёт сформирован. Язык: '+({ru:'русский',tr:'турецкий',en:'английский',uk:'украинский',fa:'фарси',bs:'боснийский'}[lang])+'.','good');
    }catch(error){setNotice(el('reportResult'),error.message,'error');}
    finally{button.disabled=false;button.textContent='Загрузить расходы и сформировать отчёт';}
  });
  el('downloadReportBtn').addEventListener('click',function(){
    if(!currentReport)return;var canvas=drawReportCanvas(currentReport);canvas.toBlob(function(blob){if(!blob){setNotice(el('reportResult'),'Не удалось создать PNG.','error');return;}var url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download='ABR1-financial-report-'+currentReport.start_date+'_'+currentReport.end_date+'-'+currentReport.language+'.png';document.body.appendChild(link);link.click();link.remove();setTimeout(function(){URL.revokeObjectURL(url);},30000);},'image/png');
  });
  setDefaultReportPeriod();updateReportLivePreview(null);

  el('loadDataBtn').addEventListener('click',loadData);
  async function loadData(){var sheet=el('dataSheet').value;var limit=Number(el('dataLimit').value);var search=el('dataSearch').value.trim();el('dataResult').className='notice info';el('dataResult').textContent='Загружаю данные…';el('dataTable').classList.add('hidden');try{var data=await api('/api/read',{sheet:sheet,start_row:2,limit:limit,search:search});renderTable(data.result);el('dataResult').className='notice good';el('dataResult').textContent='Загружено строк: '+data.result.returned_rows+' из доступных '+data.result.total_rows+'. Показан диапазон начиная со строки '+data.result.start_row+'.';}catch(error){setNotice(el('dataResult'),error.message,'error');}}
  function renderCell(value){var raw=String(value==null?'—':value);var html=esc(raw).replace(/\r?\n/g,'<br>');return html.replace(/https:\/\/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]+)\/view/g,function(match,id){var url='https://drive.google.com/file/d/'+id+'/view';return '<a href="'+url+'" target="_blank" rel="noopener noreferrer">Открыть чек</a>';});}
  function renderTable(result){
    var headers=result.headers||[];
    var rows=result.rows||[];
    var desktop='<div class="desktop-table"><table><thead><tr><th>Строка</th>'+headers.map(function(h){return '<th>'+esc(h)+'</th>';}).join('')+'</tr></thead><tbody>';
    rows.forEach(function(row){var cells=getRowCells(row,headers);desktop+='<tr><td>'+esc(row.row_number)+'</td>'+cells.map(function(cell){return '<td>'+renderCell(cell)+'</td>';}).join('')+'</tr>';});
    desktop+='</tbody></table></div>';
    var mobile='<div class="mobile-records">';
    rows.forEach(function(row){
      var cells=getRowCells(row,headers);
      var title=[cells[0],cells[1]].filter(function(v){return String(v||'').trim()!=='';}).join(' · ')||'Запись';
      var subtitle=[cells[2],cells[3],cells[4]].filter(function(v){return String(v||'').trim()!=='';}).slice(0,2).join(' · ');
      mobile+='<details class="record-card"><summary><span class="record-index">Строка '+esc(row.row_number)+'</span><span class="record-title">'+esc(title)+'</span>'+(subtitle?'<span class="record-subtitle">'+esc(subtitle)+'</span>':'')+'</summary><div class="record-fields">';
      headers.forEach(function(header,index){mobile+='<div class="record-field"><span>'+esc(header||('Столбец '+(index+1)))+'</span><strong>'+renderCell(cells[index]==null||cells[index]===''?'—':cells[index])+'</strong></div>';});
      mobile+='</div></details>';
    });
    mobile+='</div>';
    el('dataTable').innerHTML=desktop+mobile;
    el('dataTable').classList.remove('hidden');
  }

  el('editLoadForm').addEventListener('submit',async function(event){event.preventDefault();var sheet=el('editSheet').value;var row=Number(el('editRow').value);if(!Number.isInteger(row)||row<2){setNotice(el('editLoadResult'),'Укажите номер строки не меньше 2.','error');return;}setNotice(el('editLoadResult'),'Загружаю строку…','info');el('editForm').classList.add('hidden');el('editConfirm').innerHTML='';el('editResult').innerHTML='';try{var data=await api('/api/edit/prepare',{sheet:sheet,row:row});currentEditRow=data.result;var allowed=sheet==='Расходы'?[0,2,3,4,5,6]:currentEditRow.headers.map(function(_,i){return i;}).filter(function(i){return i>=5;});var select=el('editColumn');select.innerHTML=allowed.map(function(index){return '<option value="'+index+'">'+esc(currentEditRow.headers[index]||('Столбец '+(index+1)))+' · '+esc(currentEditRow.cells[index]||'Пусто')+'</option>';}).join('');el('editNewValue').value='';el('editForm').classList.remove('hidden');setNotice(el('editLoadResult'),'Строка '+row+' загружена. Выберите поле для изменения.','good');}catch(error){setNotice(el('editLoadResult'),error.message,'error');}});
  el('editForm').addEventListener('submit',function(event){event.preventDefault();if(!currentEditRow)return;var index=Number(el('editColumn').value);var oldValue=currentEditRow.cells[index]||'';var newValue=el('editNewValue').value;activeEdit={sheet:el('editSheet').value,row:currentEditRow.row_number,column:index+1,expected_old_value:oldValue,new_value:newValue};el('editConfirm').innerHTML='<div class="preview"><h3>Подтверждение изменения</h3>'+kv('Вкладка',activeEdit.sheet)+kv('Строка',activeEdit.row)+kv('Поле',currentEditRow.headers[index])+kv('Старое значение',oldValue||'Пусто')+kv('Новое значение',newValue||'Пусто')+'<div class="notice warn">Изменение попадёт в Google Sheets только после подтверждения.</div><button id="confirmEditBtn" class="btn btn-primary" type="button">Подтвердить изменение</button> <button id="cancelEditBtn" class="btn btn-secondary" type="button">Отмена</button></div>';el('editConfirm').scrollIntoView({behavior:'smooth',block:'nearest'});el('confirmEditBtn').addEventListener('click',commitEdit);el('cancelEditBtn').addEventListener('click',function(){activeEdit=null;el('editConfirm').textContent='Изменение отменено.';});});
  async function commitEdit(){var button=el('confirmEditBtn');button.disabled=true;button.textContent='Сохраняю…';try{var data=await api('/api/edit/commit',Object.assign({},activeEdit,{confirmed:true}));setNotice(el('editResult'),'Изменение сохранено. Новое значение: '+data.result.new_value,'good');el('editConfirm').innerHTML='';el('editForm').classList.add('hidden');activeEdit=null;}catch(error){setNotice(el('editResult'),error.message,'error');button.disabled=false;button.textContent='Повторить подтверждение';}}

  async function init(){el('expenseDate').value=todayIstanbul();el('paymentPeriod').value=currentMonth();try{await api('/api/session');showApp();}catch(error){showLogin();}}
  init();
  if('serviceWorker' in navigator){window.addEventListener('load',function(){navigator.serviceWorker.register('/sw.js',{scope:'/'}).catch(function(error){console.warn('ABR1 service worker registration failed',error);});});}
})();
</script>
</body>
</html>`;

const PWA_MANIFEST = {"id":"/","name":"ABR1 Assistant","short_name":"ABR1","description":"Управление жилым комплексом Alanya Beach Resort 1","start_url":"/","scope":"/","display":"standalone","display_override":["standalone","minimal-ui"],"orientation":"any","background_color":"#f3f6f8","theme_color":"#173b58","categories":["business","productivity"],"prefer_related_applications":false,"icons":[{"src":"/icons/icon-192.png","sizes":"192x192","type":"image/png","purpose":"any"},{"src":"/icons/icon-512.png","sizes":"512x512","type":"image/png","purpose":"any"},{"src":"/icons/icon-512-maskable.png","sizes":"512x512","type":"image/png","purpose":"maskable"}]};

const SW_SOURCE = String.raw`/* ABR1 online-only service worker. No financial data or sessions are cached. */
self.addEventListener('install', (event) => { event.waitUntil(self.skipWaiting()); });
self.addEventListener('activate', (event) => { event.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(fetch(request).catch(() => {
    const body = '<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Нет подключения</title><body style="font:16px system-ui;padding:24px;color:#173b58;background:#f3f6f8"><h2>Нет подключения к интернету</h2><p>ABR1 Assistant работает онлайн. Проверьте соединение и обновите страницу.</p></body></html>';
    return new Response(body, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
  }));
});`;

const PWA_ICONS_B64 = {"icon-192.png":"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","icon-512.png":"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","icon-512-maskable.png":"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"};


function bytesFromBase64(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function pwaAssetResponse(pathname, env) {
  if (pathname === '/manifest.webmanifest') {
    return new Response(JSON.stringify(PWA_MANIFEST), {
      status: 200,
      headers: {
        'Content-Type': 'application/manifest+json; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff'
      }
    });
  }

  if (pathname === '/sw.js') {
    return new Response(SW_SOURCE, {
      status: 200,
      headers: {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'no-cache',
        'Service-Worker-Allowed': '/',
        'X-Content-Type-Options': 'nosniff'
      }
    });
  }

  const iconName = pathname.split('/').pop();
  if (pathname.startsWith('/icons/') && Object.prototype.hasOwnProperty.call(PWA_ICONS_B64, iconName)) {
    return new Response(bytesFromBase64(PWA_ICONS_B64[iconName]), {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff'
      }
    });
  }

  if (pathname === '/.well-known/assetlinks.json') {
    const packageName = env.ANDROID_PACKAGE_NAME || 'com.abr1.assistant';
    const fingerprints = String(env.ANDROID_SHA256_CERT_FINGERPRINT || '')
      .split(',')
      .map(value => value.trim().toUpperCase().replace(/-/g, ':'))
      .filter(value => /^[0-9A-F]{2}(?::[0-9A-F]{2}){31}$/.test(value));

    if (fingerprints.length === 0) {
      return jsonResponse({
        success: false,
        error: 'Android signing fingerprint is not configured yet'
      }, 503);
    }

    return new Response(JSON.stringify([{
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: packageName,
        sha256_cert_fingerprints: fingerprints
      }
    }]), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=300',
        'X-Content-Type-Options': 'nosniff'
      }
    });
  }

  return null;
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders
    }
  });
}

function htmlResponse() {
  return new Response(HTML, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
    }
  });
}

function safeEqual(a, b) {
  const left = new TextEncoder().encode(String(a));
  const right = new TextEncoder().encode(String(b));
  if (left.length !== right.length) return false;
  let result = 0;
  for (let i = 0; i < left.length; i++) result |= left[i] ^ right[i];
  return result === 0;
}

function base64UrlEncode(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function base64UrlDecode(text) {
  const normalized = text.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function hmac(value, secret) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const signature = await crypto.subtle.sign(
    'HMAC', key, new TextEncoder().encode(value)
  );
  return base64UrlEncode(new Uint8Array(signature));
}

async function createSession(env) {
  if (!env.SESSION_SECRET) throw new Error('SESSION_SECRET is not configured');
  const payload = {
    exp: Math.floor(Date.now() / 1000) + APP_CONFIG.sessionTtlSeconds,
    nonce: base64UrlEncode(crypto.getRandomValues(new Uint8Array(16)))
  };
  const encoded = base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = await hmac(encoded, env.SESSION_SECRET);
  return encoded + '.' + signature;
}

async function verifySession(request, env) {
  if (!env.SESSION_SECRET) return false;
  const cookie = request.headers.get('Cookie') || '';
  const prefix = APP_CONFIG.sessionCookie + '=';
  const part = cookie.split(';').map(x => x.trim()).find(x => x.startsWith(prefix));
  if (!part) return false;
  const token = part.slice(prefix.length);
  const pieces = token.split('.');
  if (pieces.length !== 2) return false;
  const expected = await hmac(pieces[0], env.SESSION_SECRET);
  if (!safeEqual(expected, pieces[1])) return false;
  try {
    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(pieces[0])));
    return Number(payload.exp) > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

function sessionCookie(token) {
  return APP_CONFIG.sessionCookie + '=' + token +
    '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' +
    APP_CONFIG.sessionTtlSeconds;
}

function clearSessionCookie() {
  return APP_CONFIG.sessionCookie + '=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0';
}

function checkSameOrigin(request) {
  const origin = request.headers.get('Origin');
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

async function readJson(request) {
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > APP_CONFIG.maxBodyBytes) throw new Error('Слишком большой запрос');
  const text = await request.text();
  if (new TextEncoder().encode(text).length > APP_CONFIG.maxBodyBytes) {
    throw new Error('Слишком большой запрос');
  }
  try {
    const data = JSON.parse(text || '{}');
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
    return data;
  } catch {
    throw new Error('Некорректный JSON');
  }
}

async function readExpenseRequest(request) {
  const contentType = String(request.headers.get('Content-Type') || '').toLowerCase();
  if (!contentType.includes('multipart/form-data')) {
    return { body: await readJson(request), receipt: null };
  }

  const contentLength = Number(request.headers.get('Content-Length') || 0);
  if (contentLength > APP_CONFIG.maxReceiptBytes + 256 * 1024) {
    throw new Error('Запрос с фотографией слишком большой');
  }

  let form;
  try { form = await request.formData(); }
  catch { throw new Error('Не удалось прочитать форму расхода и фотографию'); }

  const body = {
    date: String(form.get('date') || ''),
    category: String(form.get('category') || ''),
    description: String(form.get('description') || ''),
    amount: String(form.get('amount') || ''),
    payment_method: String(form.get('payment_method') || ''),
    comment: String(form.get('comment') || ''),
    confirmed: String(form.get('confirmed') || '') === 'true'
  };

  let receipt = null;
  const file = form.get('receipt');
  if (file && typeof file.arrayBuffer === 'function' && Number(file.size) > 0) {
    if (file.size > APP_CONFIG.maxReceiptBytes) {
      throw new Error('Фото чека должно быть не больше 4 МБ после сжатия');
    }
    const mimeType = String(file.type || '').toLowerCase();
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
      throw new Error('Поддерживаются фотографии JPG, PNG и WEBP');
    }
    const bytes = await file.arrayBuffer();
    receipt = {
      fileName: String(file.name || 'receipt.jpg').slice(0, 120),
      mimeType: mimeType,
      base64: arrayBufferToBase64(bytes)
    };
  }

  return { body: body, receipt: receipt };
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

function validAppsScriptUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' &&
      url.hostname === 'script.google.com' &&
      url.pathname.startsWith('/macros/s/') &&
      url.pathname.endsWith('/exec');
  } catch {
    return false;
  }
}

async function callAppsScript(action, args, env) {
  if (!env.APPS_SCRIPT_URL || !validAppsScriptUrl(env.APPS_SCRIPT_URL)) {
    throw new Error('APPS_SCRIPT_URL не настроен или имеет неверный формат');
  }
  if (!env.APPS_SCRIPT_SECRET) throw new Error('APPS_SCRIPT_SECRET не настроен');

  const payload = { ...args, action, token: env.APPS_SCRIPT_SECRET };
  const response = await fetch(env.APPS_SCRIPT_URL, {
    method: 'POST',
    redirect: 'follow',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch (parseError) {
    // Diagnostic: log only response metadata and a short body excerpt.
    // Do not log the request payload, receipt image, or API secret.
    console.error('ABR1 Apps Script non-JSON response', JSON.stringify({
      status: response.status,
      url: response.url,
      contentType: response.headers.get('content-type') || '',
      bodyPreview: text.slice(0, 700)
    }));
    throw new Error('Google Apps Script вернул некорректный ответ (HTTP ' + response.status + '). Подробности — в Cloudflare Observability.');
  }
  if (!response.ok || data.success !== true) {
    throw new Error(data.error || ('Ошибка Google Apps Script: HTTP ' + response.status));
  }
  return data.result;
}

function normalizeText(value) {
  return String(value == null ? '' : value)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase().replace(/\s+/g, ' ').trim();
}

function parseDisplayedAmount(value) {
  if (value === '' || value === null || value === undefined) return null;
  if (typeof value === 'number') return value;
  let text = String(value).replace(/[^0-9,.-]/g, '').trim();
  if (!text) return null;
  // Sheets in this workbook displays Turkish/Russian number format: 1.500,00 or 1 500,00.
  if (text.includes(',')) text = text.replace(/\./g, '').replace(',', '.');
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}


async function readAllAppsScriptRows(sheetName, env) {
  const first = await callAppsScript('read_sheet', { sheet: sheetName, start_row: 2, limit: 500 }, env);
  const allRows = (first.rows || []).slice();
  const totalRows = Number(first.total_rows) || allRows.length;
  let nextStart = 2 + allRows.length;
  while (allRows.length < totalRows && nextStart <= totalRows + 1) {
    const page = await callAppsScript('read_sheet', { sheet: sheetName, start_row: nextStart, limit: 500 }, env);
    const pageRows = page.rows || [];
    if (!pageRows.length) break;
    allRows.push(...pageRows);
    nextStart += pageRows.length;
  }
  return { ...first, rows: allRows, returned_rows: allRows.length };
}

function normalizeExpenseMonth(value) {
  const text = normalizeText(value);
  const match = text.match(/^(.+?)\s+(\d{4})$/);
  if (!match) return '';
  const monthIndex = APP_CONFIG.monthsRu.findIndex(name => normalizeText(name) === match[1]);
  if (monthIndex < 0) return '';
  return match[2] + '-' + String(monthIndex + 1).padStart(2, '0');
}

function normalizeExpenseDate(value) {
  const s = String(value == null ? '' : value).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return m[1] + '-' + m[2] + '-' + m[3];
  m = s.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (m) return m[3] + '-' + m[2] + '-' + m[1];
  m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) return m[3] + '-' + m[2] + '-' + m[1];
  return '';
}

function parsePositiveAmount(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Сумма должна быть положительным числом');
  return amount;
}

function getAppsScriptRowCells(row, headers) {
  if (Array.isArray(row)) return row;
  if (row && Array.isArray(row.cells)) return row.cells;
  if (row && Array.isArray(row.values)) return row.values;
  if (row && typeof row === 'object' && Array.isArray(headers)) {
    return headers.map(header => row[header] === undefined ? '' : row[header]);
  }
  return [];
}

async function readDebtCell(apartment, period, env) {
  const periodMatch = String(period || '').match(/^(\d{4})-(\d{2})$/);
  if (!periodMatch) throw new Error('Месяц должен иметь формат YYYY-MM');
  const year = Number(periodMatch[1]);
  const month = Number(periodMatch[2]);
  if (month < 1 || month > 12) throw new Error('Некорректный месяц');

  const sheetData = await callAppsScript('read_sheet', {
    sheet: APP_CONFIG.debtSheet,
    start_row: 2,
    limit: 500
  }, env);

  const headers = sheetData.headers || [];
  const monthName = APP_CONFIG.monthsRu[month - 1];
  const target = normalizeText(monthName + ' ' + year);
  const indexes = [];
  headers.forEach((header, index) => {
    if (index + 1 >= APP_CONFIG.firstMonthColumn && normalizeText(header).startsWith(target)) indexes.push(index);
  });
  if (indexes.length !== 1) {
    throw new Error(indexes.length === 0 ? 'Столбец месяца не найден: ' + target : 'Найдено несколько столбцов для месяца ' + target);
  }

  const rows = sheetData.rows || [];
  const apartmentMatches = [];

  rows.forEach((row, index) => {
    const rowCells = getAppsScriptRowCells(row, headers);
    const apartmentInRow = normalizeText(rowCells[0]);
    if (apartmentInRow !== normalizeText(apartment)) return;

    const suppliedRowNumber = Number(row && row.row_number);
    const actualRowNumber = Number.isInteger(suppliedRowNumber) && suppliedRowNumber >= 2
      ? suppliedRowNumber
      : index + 2;

    apartmentMatches.push({
      row_number: actualRowNumber,
      cells: rowCells
    });
  });

  if (apartmentMatches.length !== 1) {
    throw new Error(apartmentMatches.length === 0 ? 'Квартира не найдена: ' + apartment : 'В таблице несколько строк с квартирой ' + apartment);
  }

  const row = apartmentMatches[0];
  const rowCells = row.cells;
  const cellDisplay = rowCells[indexes[0]] == null ? '' : rowCells[indexes[0]];
  const expectedExisting = parseDisplayedAmount(cellDisplay);
  return {
    apartment: apartment,
    period: period,
    row: row.row_number,
    column: indexes[0] + 1,
    header: headers[indexes[0]],
    cell_display: cellDisplay,
    expected_existing: expectedExisting
  };
}

async function requireSession(request, env) {
  return await verifySession(request, env);
}

const REPORT_LANGUAGES = { ru: 'Russian', tr: 'Turkish', en: 'English', uk: 'Ukrainian', fa: 'Persian (Farsi)', bs: 'Bosnian' };

async function translateReportDescriptions(expenses, language, env, cachedTranslations = {}) {
  if (!expenses.length) return expenses;
  const unique = [...new Set(expenses.map(x => String(x.description || '').trim()).filter(Boolean))];
  if (!unique.length) return expenses.map(item => ({ ...item, description_original: item.description || '' }));
  const translatedMap = new Map();
  for (const original of unique) {
    const cached = cachedTranslations && typeof cachedTranslations[original] === 'string' ? cachedTranslations[original].trim() : '';
    if (cached) translatedMap.set(original, cached);
  }
  const pending = unique.filter(original => !translatedMap.has(original));
  if (!pending.length) return expenses.map(item => ({ ...item, description_original: item.description || '', description: String(item.description || '').trim() ? translatedMap.get(String(item.description).trim()) : '' }));
  if (!env.OPENAI_API_KEY) throw new Error('Не настроен секрет OPENAI_API_KEY в Cloudflare Worker');
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: env.OPENAI_MODEL || 'gpt-6-luna',
      instructions: `You are a professional native-level translator specializing in residential property management, maintenance, accounting, construction and facility operations. Translate each supplied expense description into ${REPORT_LANGUAGES[language]}. Preserve meaning, quantities, units, product names, apartment/block references and technical details. Use natural terminology a native speaker would use in a formal monthly financial report. Do not add explanations or omit details. Return only valid JSON with this exact shape: {"translations":[{"id":"0","text":"..."}]}. Keep each id unchanged.`,
      input: JSON.stringify({ items: pending.map((text, id) => ({ id: String(id), text })) }),
      text: { format: { type: 'json_object' } },
      max_output_tokens: Math.min(6000, Math.max(1000, unique.length * 120))
    })
  });
  const raw = await response.text();
  if (!response.ok) {
    console.error('OpenAI report translation failed', JSON.stringify({ status: response.status, body: raw.slice(0, 800) }));
    throw new Error('Не удалось перевести описания расходов через OpenAI. Проверьте OPENAI_API_KEY и доступность модели.');
  }
  let payload;
  try { payload = JSON.parse(raw); } catch { throw new Error('OpenAI вернул некорректный ответ при переводе отчёта'); }
  const outputText = (payload.output || []).flatMap(item => item.content || []).filter(item => item.type === 'output_text').map(item => item.text).join('\n');
  let translated;
  try { translated = JSON.parse(outputText); } catch { throw new Error('Не удалось разобрать переводы из ответа OpenAI'); }
  if (!Array.isArray(translated.translations)) throw new Error('OpenAI вернул неполный список переводов');
  const map = new Map(translated.translations.map(item => [String(item.id), String(item.text || '')]));
  pending.forEach((original, id) => translatedMap.set(original, map.get(String(id)) || ''));
  for (const original of pending) {
    const value = translatedMap.get(original);
    if (!value || !value.trim()) throw new Error('OpenAI не вернул перевод одного из описаний. Отчёт не сформирован, исходные данные не изменены.');
  }
  return expenses.map(item => ({ ...item, description_original: item.description || '', description: String(item.description || '').trim() ? translatedMap.get(String(item.description).trim()) : '' }));
}

async function handleApi(request, env, url) {
  const path = url.pathname;
  if (!checkSameOrigin(request) && request.method !== 'GET') {
    return jsonResponse({ success: false, error: 'Запрос с другого источника запрещён' }, 403);
  }

  if (path === '/api/login' && request.method === 'POST') {
    const body = await readJson(request);
    if (!env.APP_PASSWORD || !env.SESSION_SECRET) {
      return jsonResponse({ success: false, error: 'Не настроены APP_PASSWORD или SESSION_SECRET' }, 503);
    }
    if (!safeEqual(String(body.password || ''), env.APP_PASSWORD)) {
      return jsonResponse({ success: false, error: 'Неверный пароль' }, 401);
    }
    const token = await createSession(env);
    return jsonResponse({ success: true }, 200, { 'Set-Cookie': sessionCookie(token) });
  }

  if (path === '/api/logout' && request.method === 'POST') {
    return jsonResponse({ success: true }, 200, { 'Set-Cookie': clearSessionCookie() });
  }

  if (path === '/api/session' && request.method === 'GET') {
    const ok = await verifySession(request, env);
    if (!ok) return jsonResponse({ success: false, error: 'Не авторизован' }, 401);
    return jsonResponse({ success: true });
  }

  if (!(await requireSession(request, env))) {
    return jsonResponse({ success: false, error: 'Требуется вход' }, 401);
  }

  if (path === '/api/read' && request.method === 'POST') {
    const body = await readJson(request);
    if (!APP_CONFIG.sheets.includes(body.sheet)) throw new Error('Недоступная вкладка');
    const result = await callAppsScript('read_sheet', {
      sheet: body.sheet,
      limit: Math.min(Math.max(Number(body.limit) || 100, 1), 500),
      start_row: Number(body.start_row) || 2,
      ...(body.search ? { search: String(body.search) } : {})
    }, env);
    return jsonResponse({ success: true, result });
  }

  if (path === '/api/expense' && request.method === 'POST') {
    const parsed = await readExpenseRequest(request);
    const body = parsed.body;
    if (body.confirmed !== true) throw new Error('Требуется подтверждение записи');
    const result = await callAppsScript('add_expense', {
      date: body.date,
      category: body.category,
      description: body.description,
      amount: parsePositiveAmount(body.amount),
      payment_method: body.payment_method,
      comment: body.comment || '',
      receipt: parsed.receipt,
      confirmed: true
    }, env);
    return jsonResponse({ success: true, result });
  }

  if (path === '/api/payment/prepare' && request.method === 'POST') {
    const body = await readJson(request);
    if (!body.apartment || !body.period) throw new Error('Укажите квартиру и месяц');
    const amount = parsePositiveAmount(body.amount);
    if (!['Наличные', 'Счёт'].includes(String(body.payment_method || ''))) throw new Error('Выберите способ оплаты: Наличные или Счёт');
    const current = await readDebtCell(body.apartment, body.period, env);
    return jsonResponse({
      success: true,
      result: {
        apartment: current.apartment,
        period: current.period,
        amount,
        payment_method: body.payment_method,
        current_display: current.cell_display,
        expected_existing: current.expected_existing,
        resulting_total: (current.expected_existing || 0) + amount,
        row: current.row,
        column: current.column,
        month_header: current.header
      }
    });
  }

  if (path === '/api/payment/commit' && request.method === 'POST') {
    const body = await readJson(request);
    if (body.confirmed !== true) throw new Error('Требуется подтверждение оплаты');
    const amount = parsePositiveAmount(body.amount);
    if (!['Наличные', 'Счёт'].includes(String(body.payment_method || ''))) throw new Error('Некорректный способ оплаты');
    const current = await readDebtCell(body.apartment, body.period, env);
    const submittedOld = body.expected_existing === '' ? null : body.expected_existing;
    const oldMatches = (submittedOld === null && current.expected_existing === null) ||
      (submittedOld !== null && current.expected_existing !== null && Number(submittedOld) === current.expected_existing);
    if (!oldMatches) {
      return jsonResponse({ success: false, error: 'Ячейка изменилась после проверки. Обновите данные и подготовьте операцию заново.' }, 409);
    }
    const result = await callAppsScript('register_payment', {
      apartment: body.apartment,
      period: body.period,
      amount,
      payment_method: body.payment_method,
      expected_existing: current.expected_existing,
      confirmed: true
    }, env);
    return jsonResponse({ success: true, result });
  }

  if (path === '/api/reports/monthly' && request.method === 'POST') {
    const body = await readJson(request);
    let startDate = String(body.start_date || '').trim();
    let endDate = String(body.end_date || '').trim();
    if (!startDate || !endDate) {
      const match = String(body.month || '').match(/^(\d{4})-(\d{2})$/);
      if (!match) throw new Error('Укажите период отчёта');
      const year = Number(match[1]);
      const month = Number(match[2]);
      if (month < 1 || month > 12) throw new Error('Некорректный месяц отчёта');
      startDate = match[0] + '-01';
      endDate = match[0] + '-' + String(new Date(year, month, 0).getDate()).padStart(2, '0');
    }
    const validIsoDate = value => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
      const date = new Date(value + 'T00:00:00.000Z');
      return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
    };
    if (!validIsoDate(startDate) || !validIsoDate(endDate)) throw new Error('Неверный формат дат периода');
    if (startDate > endDate) throw new Error('Дата начала периода позже даты окончания');
    const category = String(body.category || '').trim();
    if (category && !APP_CONFIG.expenseCategories.includes(category)) throw new Error('Неизвестная категория расходов');
    const language = String(body.language || 'ru');
    if (!Object.prototype.hasOwnProperty.call(REPORT_LANGUAGES, language)) throw new Error('Неподдерживаемый язык отчёта');
    const expenseData = await readAllAppsScriptRows(APP_CONFIG.expenseSheet, env);
    const expenseHeaders = expenseData.headers || [];
    const expenseRows = expenseData.rows || [];
    const expenses = [];
    const undatedRowsInPeriod = [];
    expenseRows.forEach((row, index) => {
      const cells = getAppsScriptRowCells(row, expenseHeaders);
      const dateKey = normalizeExpenseDate(cells[0]);
      if (!dateKey) {
        const monthKey = normalizeExpenseMonth(cells[1]);
        if (monthKey && monthKey >= startDate.slice(0, 7) && monthKey <= endDate.slice(0, 7) && parseDisplayedAmount(cells[4]) > 0) {
          const suppliedRow = Number(row && row.row_number);
          undatedRowsInPeriod.push(Number.isInteger(suppliedRow) && suppliedRow >= 2 ? suppliedRow : index + 2);
        }
        return;
      }
      if (dateKey < startDate || dateKey > endDate) return;
      const rowCategory = String(cells[2] == null ? '' : cells[2]).trim();
      if (category && normalizeText(rowCategory) !== normalizeText(category)) return;
      const amount = parseDisplayedAmount(cells[4]);
      const paymentMethod = String(cells[5] || '').trim();
      expenses.push({ date: dateKey, date_display: dateKey.slice(8, 10)+'.'+dateKey.slice(5, 7)+'.'+dateKey.slice(0, 4), category: rowCategory, description: String(cells[3] || ''), amount: amount || 0, payment_method: paymentMethod });
    });
    if (undatedRowsInPeriod.length) {
      throw new Error('В листе «Расходы» есть операции за выбранные месяцы без точной даты в столбце A (строки: ' + undatedRowsInPeriod.join(', ') + '). В столбце B указан только месяц. Чтобы не пропустить и не датировать расходы наугад, заполните точную дату в столбце A и сформируйте отчёт повторно.');
    }
    expenses.sort((a,b) => a.date.localeCompare(b.date));
    if (language !== 'ru') {
      const translatedExpenses = await translateReportDescriptions(expenses, language, env, body.cached_translations || {});
      expenses.splice(0, expenses.length, ...translatedExpenses);
    }
    const toCents = value => Math.round((Number(value) || 0) * 100);
    const isCashMethod = value => ['НАЛИЧНЫЕ','НАЛИЧНЫЙ РАСЧЕТ','CASH'].includes(normalizeText(value));
    const isBankMethod = value => ['СЧЕТ','НА СЧЕТ','БАНКОВСКИЙ СЧЕТ','БАНК','BANK','BANK ACCOUNT','ACCOUNT'].includes(normalizeText(value));
    const unclassifiedMethods = [...new Set(expenses.filter(x => toCents(x.amount) > 0 && !isCashMethod(x.payment_method) && !isBankMethod(x.payment_method)).map(x => x.payment_method || '(пусто)'))];
    if (unclassifiedMethods.length) throw new Error('В расходах есть неизвестный способ оплаты: ' + unclassifiedMethods.join(', ') + '. Уточните способ оплаты в листе «Расходы», чтобы баланс кассы и банка был рассчитан правильно.');
    const cashCents = expenses.filter(x => isCashMethod(x.payment_method)).reduce((sum,x)=>sum+toCents(x.amount),0);
    const accountCents = expenses.filter(x => isBankMethod(x.payment_method)).reduce((sum,x)=>sum+toCents(x.amount),0);
    const expenseCents = expenses.reduce((sum,x)=>sum+toCents(x.amount),0);
    const grouped = {};
    expenses.forEach(item => { grouped[item.category] = (grouped[item.category] || 0) + item.amount; });
    const sameMonth = startDate.slice(0, 7) === endDate.slice(0, 7);
    const year = Number(startDate.slice(0, 4));
    const month = Number(startDate.slice(5, 7));
    return jsonResponse({ success: true, result: {
      month: startDate.slice(0, 7), year, month_name: APP_CONFIG.monthsRu[month - 1], start_date: startDate, end_date: endDate,
      period_label: startDate.slice(8,10)+'.'+startDate.slice(5,7)+'.'+startDate.slice(0,4)+' — '+endDate.slice(8,10)+'.'+endDate.slice(5,7)+'.'+endDate.slice(0,4),
      category: category || 'Все категории', expenses, expense_count: expenses.length,
      expense_total: expenseCents / 100, cash_total: cashCents / 100, account_total: accountCents / 100,
      category_totals: grouped, period_is_single_month: sameMonth
    }});
  }

  if (path === '/api/edit/prepare' && request.method === 'POST') {
    const body = await readJson(request);
    if (!['Расходы', 'Долги+оплата'].includes(body.sheet)) throw new Error('Эту вкладку нельзя редактировать');
    const rowNumber = Number(body.row);
    if (!Number.isInteger(rowNumber) || rowNumber < 2) throw new Error('Номер строки должен быть не меньше 2');
    const result = await callAppsScript('read_sheet', {
      sheet: body.sheet,
      start_row: rowNumber,
      limit: 1
    }, env);
    const row = (result.rows || []).find(item => Number(item.row_number) === rowNumber);
    if (!row) throw new Error('Строка не найдена');
    return jsonResponse({ success: true, result: { sheet: body.sheet, row_number: rowNumber, headers: result.headers || [], cells: getAppsScriptRowCells(row, result.headers || []) } });
  }

  if (path === '/api/edit/commit' && request.method === 'POST') {
    const body = await readJson(request);
    if (body.confirmed !== true) throw new Error('Требуется подтверждение изменения');
    if (!['Расходы', 'Долги+оплата'].includes(body.sheet)) throw new Error('Эту вкладку нельзя редактировать');
    const rowNumber = Number(body.row);
    const colNumber = Number(body.column);
    if (!Number.isInteger(rowNumber) || rowNumber < 2 || !Number.isInteger(colNumber) || colNumber < 1) throw new Error('Неверный номер строки или столбца');
    const result = await callAppsScript('edit_row', {
      sheet: body.sheet,
      row: rowNumber,
      column: colNumber,
      expected_old_value: body.expected_old_value,
      new_value: body.new_value,
      confirmed: true
    }, env);
    return jsonResponse({ success: true, result });
  }

  return jsonResponse({ success: false, error: 'API route not found' }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      const pwaAsset = pwaAssetResponse(url.pathname, env);
      if (pwaAsset) return pwaAsset;
      if (url.pathname.startsWith('/api/')) {
        return await handleApi(request, env, url);
      }
      if (url.pathname === '/' || url.pathname === '/index.html') {
        return htmlResponse();
      }
      if (url.pathname === '/favicon.ico') {
        return new Response(bytesFromBase64(PWA_ICONS_B64['icon-192.png']), {
          status: 200,
          headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' }
        });
      }
      return jsonResponse({ success: false, error: 'Not found' }, 404);
    } catch (error) {
      console.error('ABR1 app error:', error && error.message ? error.message : String(error));
      return jsonResponse({ success: false, error: error && error.message ? error.message : 'Internal server error' }, 400);
    }
  }
};
