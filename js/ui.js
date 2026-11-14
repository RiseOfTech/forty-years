/* «Сорок лет» — интерфейс. Только отображение и обработка кликов; вся экономика в engine.js. */
(function () {
  'use strict';
  const E = window.Engine, D = window.GameData;
  const { money, pct } = D.fmt;
  const SAVE_KEY = 'forty-years-save-v18';
  // Состояние интерфейса рядом с сохранением: открытое окно события или крупного уведомления, уведомления года (для журнала).
  // Окно «Портфель» с подшагом сделки, окна решений, «Экономики», советов и журнала сюда не пишутся: после перезагрузки их нет.
  const UI_KEY = 'forty-years-ui-v18';
  const PT = D.PORTFOLIO_TEXT, FT = D.FIXED_TEXT, BT = D.BROKER_TEXT, DT = D.DECISION_TEXT, ET = D.ECONOMY_TEXT, ST = D.SCREEN_TEXT;
  const T = D.TIMELINE_TEXT, MONTHS = D.MONTHS;

  let S = null;
  // setup — выбор на стартовом экране; setupOpen — стартовый экран открыт поверх партии;
  // лента: playing — бегунок идёт, openId / openForced — открытое окно события (forced — остановка, закрыть без выбора нельзя),
  // marks — значки решённых событий года на ленте, notes — уведомления (результат с уроком) для журнала;
  // bigNotice — открытое окно крупного уведомления { i: индекс в S.yearEvents, text: текст события } (событие уже решено);
  // amount — поле «Сумма» окна «Портфель»
  const ui = { amount: '', setup: null, setupOpen: false,
    playing: false, openId: null, openForced: false, marks: [], notes: [], bigNotice: null };

  const $ = (sel) => document.querySelector(sel);
  const app = $('#app'), modal = $('#modal'), modalCard = $('#modal-card'), toastEl = $('#toast');

  const esc = (str) => String(str).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const rich = (str) => esc(str).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  const num = (v) => parseInt(String(v).replace(/\D/g, ''), 10) || 0;
  const mon = (x) => money(x / 12);
  const signed = (x) => (x > 0 ? '+' : '') + money(x);
  const q = (term) => `<button class="q" data-act="glossary" data-term="${term}" title="Что это?">?</button>`;

  // ---------- Сохранение ----------
  function save() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(S));
      localStorage.setItem(UI_KEY, JSON.stringify({ seed: S.seed, year: S.year, open: ui.openId, forced: ui.openForced, marks: ui.marks, notes: ui.notes, big: ui.bigNotice }));
    } catch (e) { /* приватный режим */ }
  }
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
      return s && s.version === 18 ? s : null;
    } catch (e) { return null; }
  }
  // Состояние ленты к сохранённой партии (та же партия — по сиду)
  function loadUi(s) {
    let u = null;
    try { u = JSON.parse(localStorage.getItem(UI_KEY) || 'null'); } catch (e) { u = null; }
    const same = u && u.seed === s.seed;
    ui.notes = same && Array.isArray(u.notes) ? u.notes : [];
    ui.marks = same && u.year === s.year && Array.isArray(u.marks) ? u.marks : [];
    ui.openId = same && u.year === s.year && s.pending.includes(u.open) ? u.open : null;
    ui.openForced = !!(ui.openId && u.forced);
    // крупное уведомление, на котором остановилась лента: то же событие года (уже оплачено)
    const big = same && u.year === s.year && s.phase === 'live' && u.big && typeof u.big === 'object' ? u.big : null;
    ui.bigNotice = big && s.yearEvents && s.yearEvents[big.i] ? { i: big.i, text: String(big.text || '') } : null;
    // поле panel прежней версии интерфейса не читается
  }

  // ---------- Настройка партии ----------
  const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  // Предвыбор страны из адреса (?country=chronic); неизвестная страна игнорируется
  function countryParam() {
    try {
      const id = new URLSearchParams(window.location.search).get('country');
      return id && has(D.COUNTRIES, id) ? id : 'classic';
    } catch (e) { return 'classic'; }
  }
  // Выбор на стартовом экране: из текущей партии, иначе из адреса и значений по умолчанию
  function initSetup() {
    ui.setup = S ? { country: S.country, start: S.start, difficulty: S.difficulty }
      : { country: countryParam(), start: 'graduate', difficulty: 'novice' };
  }
  function openSetup() {
    initSetup();
    if (S && S.phase === 'live') { stopLane(); save(); }
    ui.setupOpen = true;
    closeModal();
    render();
    window.scrollTo(0, 0);
  }
  function startNewGame() {
    stopLane();
    S = E.newGame(undefined, ui.setup);
    ui.amount = '';
    ui.setupOpen = false;
    ui.openId = null; ui.openForced = false; ui.marks = []; ui.notes = []; ui.bigNotice = null;
    save(); render();
    window.scrollTo(0, 0);
  }

  // ---------- Тосты: стопка до трёх, у каждого свой таймер ----------
  const TOAST_MAX = 3, TOAST_MS = 2600;
  function pushToast(el, onClick) {
    while (toastEl.children.length >= TOAST_MAX) toastEl.firstElementChild.remove();
    toastEl.appendChild(el);
    setTimeout(() => el.remove(), TOAST_MS);
    if (onClick) el.addEventListener('click', () => { el.remove(); onClick(); });
  }
  function toast(res) {
    if (!res || !res.msg) return;
    const el = document.createElement('div');
    el.className = 'toast ' + (res.ok ? 'ok' : 'fail');
    el.textContent = res.msg;
    pushToast(el);
  }

  // ---------- Модалки ----------
  // kind — что открыто ('portfolio', 'glossary', ...): словарь поверх окна «Портфель» возвращает к нему
  let modalKind = null;
  function openModal(html, wide, kind) {
    stopCountdown();
    modalKind = kind || null;
    modalCard.innerHTML = html;
    modalCard.classList.toggle('wide', !!wide);
    modal.classList.remove('hidden');
    modalCard.scrollTop = 0;
    const btn = modalCard.querySelector('.btn-primary:not([disabled]), button:not([disabled])');
    if (btn) btn.focus({ preventScroll: true });
  }
  function closeModal() { stopCountdown(); modal.classList.add('hidden'); modalCard.innerHTML = ''; modalKind = null; pf = null; dec = null; }

  // ---------- Стартовый экран ----------
  // Партия, которую можно продолжить: текущая в памяти или сохранённая
  function continuable() {
    const s = S || load();
    return s && !s.over ? s : null;
  }

  // Порядок карточек стран: страны с режимами, затем «Обычная» 4-й карточкой
  const countryOrder = () => Object.keys(D.COUNTRIES).sort((a, b) => !!D.COUNTRIES[a].classic - !!D.COUNTRIES[b].classic);
  const ageText = (ages) => ages[0] === ages[1] ? `${ages[0]} ${D.fmt.yearsWord(ages[0])}` : `${ages[0]}–${ages[1]} ${D.fmt.yearsWord(ages[1])}`;
  const riskDots = (r) => '●'.repeat(r) + '○'.repeat(Math.max(0, 3 - r));

  function pickCard(group, id, active, body, disabled) {
    return `<button class="pick ${active ? 'active' : ''}" data-act="pick" data-group="${group}" data-id="${id}" ${disabled ? 'disabled' : ''} aria-pressed="${active}">${body}</button>`;
  }

  function renderStart() {
    if (!ui.setup) initSetup();
    const set = ui.setup;
    const cont = continuable();
    const countries = countryOrder().map((id) => {
      const K = D.COUNTRIES[id];
      return pickCard('country', id, set.country === id, `
        <b>${esc(K.name)}</b>
        ${K.motif ? `<small>${esc(K.motif)}</small>` : ''}
        <ul>${K.traits.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
        <span class="risk" title="Риск">риск <i>${riskDots(K.risk)}</i></span>`);
    }).join('');
    const starts = Object.values(D.STARTS).map((st) => pickCard('start', st.id, set.start === st.id, `
        <b>${esc(st.name)}</b>
        <span class="pick-age">${ageText(st.ages)}</span>
        <ul>${st.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
        <small class="pick-lesson">${esc(st.lesson)}</small>`)).join('');
    const levels = D.DIFFICULTIES.map((d) => pickCard('difficulty', d.id, set.difficulty === d.id, `
        <b>${esc(d.name)}${d.available ? '' : ' <span class="soon">скоро</span>'}</b>
        <small>${esc(d.desc)}</small>`, !d.available)).join('');
    app.innerHTML = `
      <div class="start">
        <div class="start-card">
          <div class="start-badge">→ 62</div>
          <h1>Сорок лет</h1>
          <p class="lead">Игра о личных финансах. Проживи целую жизнь за 20 минут и узнай, хватит ли тебе денег на старость.</p>
          <ul class="rules">
            <li><b>Один ход — один год.</b> Каждый год ты решаешь, как жить, сколько откладывать, куда вкладывать, брать ли кредиты и ипотеку.</li>
            <li><b>Жизнь подкидывает события:</b> свадьбы, кризисы, болезни, мошенников, премии.</li>
            <li><b>Цель:</b> к 62 годам выйти на пенсию, на которую можно жить, и не забыть про счастье.</li>
          </ul>
          ${cont ? `<div class="start-actions"><button class="btn btn-primary" data-act="continue">Продолжить (тебе ${cont.age})</button></div>` : ''}
          <h2 class="pick-h">Страна</h2>
          <div class="pick-grid">${countries}</div>
          <h2 class="pick-h">Старт жизни</h2>
          <div class="pick-grid">${starts}</div>
          <h2 class="pick-h">Сложность</h2>
          <div class="pick-grid">${levels}</div>
          <div class="start-actions">
            <button class="btn ${cont ? '' : 'btn-primary'}" data-act="newGame">Начать новую жизнь</button>
          </div>
          <p class="hint">Страны, цифры и события вымышленные, но законы экономики настоящие.</p>
        </div>
      </div>`;
  }

  // ---------- Игровой экран ----------
  function row(label, value, cls, extra) {
    return `<div class="row ${cls || ''}"><span class="row-label">${label}</span><span class="row-value">${value}</span>${extra || ''}</div>`;
  }

  const gainCls = (x) => (x > 0 ? 'pos' : x < 0 ? 'neg' : '');
  const gainText = (x) => `<b class="${gainCls(x)}">${signed(x)}</b>`;
  const linkBtn = (act, text) => `<button class="link" data-act="${act}">${esc(text)}</button>`;
  // inert на ленте ставится на карточки (не на колонки): лента, «Капитал и портфель» и журнал остаются живыми
  const inert = () => (S.phase === 'live' ? ' inert' : '');

  // Карточка «Капитал и портфель»: итог, прибыль, полоса групп, «Работает / Лежит без дела / Долги», доходность против инфляции.
  // Все числа — из Engine.portfolio; нажатие на карточку открывает окно «Портфель» (на ленте — подсказка)
  function renderCapital(p) {
    const y = p.yield;
    const bar = p.groups.filter((g) => g.id !== 'debt' && p.shares[g.id] > 0)
      .map((g) => `<i class="cap-${g.id}" style="width:${(p.shares[g.id] * 100).toFixed(2)}%" title="${esc(g.name)}: ${money(g.total)}"></i>`).join('');
    const yieldLine = y.empty ? `<div class="cap-yield warn">${esc(PT.empty)}</div>`
      : `<div class="cap-yield ${y.beats ? 'ok' : 'warn'}" title="${esc(PT.yieldHint(y.beats))}">${esc(PT.yieldLine(y.rate, y.inflation))}</div>`;
    const moves = p.repeat.moves;
    const repTitle = p.repeat.used ? PT.repeatUsed : moves.length ? PT.repeatHint + ': ' + moves.map((x) => `${x.label} ${pct(x.share, 0)}`).join(', ') : PT.repeatNone;
    return `
      <div class="card cap o-1" data-act="portfolio" title="${esc(p.live ? PT.liveToast : PT.cardHint)}">
        <h2>${PT.cardTitle} ${q('netWorth')}</h2>
        <div class="big ${p.net < 0 ? 'neg' : ''}">${money(p.net)}</div>
        <div class="sub">${PT.real}: <b>${money(p.real)}</b> ${q('real')}</div>
        <div class="sub cap-gains">${PT.year} ${gainText(p.gainYear)} · ${PT.all} ${gainText(p.gainAll)} ${q('cost')}</div>
        <div class="cap-bar">${bar}</div>
        <div class="cap-legend">
          <span class="cap-work-l"><i class="dot cap-work"></i>${PT.working}${p.frozen >= 1 ? `<small class="cap-frozen" title="${esc(BT.cardFrozenHint(p.frozen))}">${esc(BT.cardFrozen(p.frozen))}</small>${q('freeze')}` : ''}</span><b>${money(p.working)}</b>
          <span><i class="dot cap-hand"></i>${PT.idle}</span><b>${money(p.cashIdle)}</b>
          <span><i class="dot cap-debt"></i>${PT.debtRow}</span><b class="${p.debt > 0 ? 'neg' : ''}">${p.debt > 0 ? money(-p.debt) : money(0)}</b>
        </div>
        ${yieldLine}
        <div class="cap-actions">
          <button class="btn btn-primary" data-act="portfolio" ${p.live ? 'disabled' : ''}>${PT.open}</button>
          <button class="btn" data-act="repeatPlan" ${p.repeat.can ? '' : 'disabled'} title="${esc(repTitle)}">↻ ${PT.repeatShort}</button>
        </div>
      </div>`;
  }

  function renderLife() {
    const h = Math.round(S.happiness);
    const hCls = h >= 65 ? 'good' : h >= 45 ? 'mid' : 'bad';
    const kids = E.activeKids(S), grown = S.kids.length - kids;
    // в полной семье партнёр и дети — в карточке «Семья»
    const hv = E.householdView(S);
    const family = hv ? '' : `
          ${S.partner ? row('💑 Партнёр', `${mon(S.partner.salary)}/мес`) : row('💑 Семья', 'без партнёра')}
          ${S.kids.length ? row('👶 Дети', `${kids}${grown ? ` + ${grown} взрослых` : ''}`) : ''}`;
    const self = hv && hv.self.status ? ` <small>${hv.self.status}</small>` : '';
    // ДМС и страховка жизни — одной строкой
    const ins = hv ? row(`🩺 ДМС · 🛡️ ${q('lifeInsurance')}`, `${S.insurance ? 'есть' : 'нет'} · ${hv.life.on ? 'есть' : 'нет'}`)
      : row(`🩺 ДМС ${q('insurance')}`, S.insurance ? 'есть' : 'нет');
    return `
      <div class="card"${inert()}>
        <h2>Жизнь ${q('happiness')}<span class="h-right">Счастье <b>${h}</b></span></h2>
        <div class="bar"><div class="bar-fill ${hCls}" style="width:${h}%"></div></div>
        <div class="rows">
          ${row('💼 Зарплата' + self, `${mon(S.salary)}/мес`)}${family}
          ${row('🏠 Жильё', S.home ? 'своя квартира' : 'аренда')}
          ${S.car ? row('🚗 Машина', 'есть') : ''}
          ${ins}
        </div>
      </div>`;
  }

  // Переключатель семьи (карточка «Семья» и экран «Домохозяйство»)
  const famToggle = (act, items) => `<div class="fam-toggle">${items.map((x) =>
    `<button class="ls ${x.active ? 'active' : ''}" data-act="${act}" data-id="${x.id}" aria-pressed="${x.active}"${x.desc ? ` title="${esc(x.desc)}"` : ''}><b>${esc(x.name)}</b></button>`).join('')}</div>`;

  // Карточка «Семья» — только в полной семье, без переключателей (они на экране «Домохозяйство»); суммы из движка (householdView)
  function renderFamily() {
    const hv = E.householdView(S);
    if (!hv) return '';
    const MT = D.MARRIAGE_TEXT, PA = D.PARENTS_TEXT;
    const note = (parts) => { const t = parts.filter(Boolean).map(esc).join(' · '); return t ? ` <small>${t}</small>` : ''; };
    const partner = hv.partner
      ? row(`💑 Партнёр${note([hv.partner.status, hv.mood])}`, `${mon(hv.partner.income)}/мес`)
      : row('💑 Партнёр', 'пока нет');
    // дети: сколько с игроком (расход в месяц), у другого родителя, взрослые, планы
    const plans = (hv.plans.find((x) => x.active) || {}).name || '';
    const here = hv.kids.length;
    const kids = row(`👶 Дети${note([here && hv.apart ? `с тобой: ${here}` : '', hv.apart ? MT.apart(hv.apart) : '',
      hv.grown ? `взрослых: ${hv.grown}` : '', here ? `планы: ${plans.toLowerCase()}` : ''])}`,
      here ? `${mon(hv.kidsTotal)}/мес` : `планы: ${esc(plans.toLowerCase())}`);
    const pv = hv.parents;
    const parents = pv ? row(`👵 ${PA.rowH}${note([pv.far ? PA.far : '', pv.helpText, hv.parentsCost ? `${mon(hv.parentsCost)}/мес` : ''])}`, esc(pv.text)) : '';
    const flows = hv.flows.map((f) => row(esc(f.label), `${f.dir > 0 ? '+' : '−'}${mon(f.amount)}/мес`, f.dir > 0 ? 'inc' : 'exp')).join('');
    return `
      <div class="card fam"${inert()}>
        <h2>Семья ${linkBtn('household', ET.more)}</h2>
        <div class="rows">${partner}${kids}${parents}${flows}</div>
      </div>`;
  }

  // «Помощь родителям»: переключатель (бедные и средние на шаге help) или строка «помощь не нужна» (обеспеченные)
  function parentHelpBlock(pv) {
    if (!pv || !(pv.help || pv.noHelp)) return '';
    const body = pv.help ? famToggle('parentHelp', pv.help) : `<div class="sub">${esc(pv.noHelp)}</div>`;
    return `<div class="fam-h">${D.PARENTS_TEXT.helpH}</div>${body}`;
  }

  // Экран «Домохозяйство» — окно поверх игры; все суммы и доли из движка (householdScreen), здесь только формат
  function showHousehold(keepScroll) {
    const h = E.householdScreen(S);
    if (!h) return;
    const T = D.HOUSEHOLD_TEXT;
    const top = keepScroll ? modalCard.scrollTop : 0;
    const note = (r) => (r.note ? ` <small>${esc(r.note)}</small>` : '');
    const share = (x) => (x != null ? `<small class="hh-share">${pct(x, 0)}</small>` : '');
    const line = (r, cls, withShare) => row(`${esc(r.label)}${note(r)}`, `${money(r.month)}${withShare ? share(r.share) : ''}`, cls);
    const income = h.income.rows.map((r) => line(r, 'inc')).join('');
    const spend = h.spend.rows.map((r) => line(r, 'exp', true) + r.sub.map((x) => line(x, 'hh-sub')).join('')).join('');
    openModal(`
      <div class="ev-age">${[h.head.who, h.head.apart ? D.MARRIAGE_TEXT.apart(h.head.apart) : '', h.head.mood || '', h.head.parents || '', `${h.head.age} ${D.fmt.yearsWord(h.head.age)}`].filter(Boolean).map(esc).join(' · ')}</div>
      <h2>${T.title}</h2>
      <div class="hh">
        <div class="hh-h"><span>${T.incomeH}</span><b>${money(h.income.month)} <small>${T.perMonth}</small></b></div>
        <div class="rows">${income}</div>
        <div class="hh-h"><span>${T.spendH}</span><b>${money(h.spend.month)}${share(h.spend.share)}</b></div>
        <div class="rows">${spend}</div>
        <div class="total ${h.left.year >= 0 ? 'pos' : 'neg'}"><span>${T.left} <small>${T.perMonth}</small></span><b>${signed(h.left.month)}</b></div>
        <div class="fam-h">${T.spendToggle}</div>
        ${famToggle('kidSpend', h.spendToggle)}
        <div class="fam-h">${T.plansToggle}</div>
        ${famToggle('kidPlans', h.plansToggle)}
        ${parentHelpBlock(h.parents)}
      </div>
      <button class="btn btn-primary btn-big" data-modal="close">${T.close}</button>`, true);
    // фокус на «Закрыть», а не на первом переключателе: иначе рамка фокуса похожа на выбранный вариант
    modalCard.querySelector('[data-modal="close"]').focus({ preventScroll: true });
    modalCard.scrollTop = top;
  }

  // ---------- Окно «Портфель» ----------
  // Одна модалка: группы с позициями (step 'list') или подшаг сделки (step 'terms' | 'bonds' — Engine.dealView).
  // Сверху закреплено поле «Сумма» (ui.amount) с быстрыми долями. Все числа и кнопки — из Engine.portfolio / dealView.
  // pf — только в памяти интерфейса (срок и продление подшага), в сохранение не пишется.
  let pf = null;
  const DEAL_TERM = { terms: 'termDeposit', bonds: 'bonds' };
  function showPortfolio(keepScroll) {
    if (!S || S.phase !== 'plan' || S.over) { pf = null; return; }
    if (!pf) pf = { step: 'list', term: null, renew: true };
    const p = E.portfolio(S);
    const top = keepScroll ? modalCard.scrollTop : 0;
    const typing = document.activeElement && document.activeElement.id === 'pf-amount';
    const field = `
      <div class="pf-sticky">
        <div class="pf-title-row"><h2>💼 ${PT.title} ${q('cost')}</h2><button class="x" data-modal="close" aria-label="${esc(PT.done)}">×</button></div>
        <div class="pf-field">
          <input id="pf-amount" inputmode="numeric" autocomplete="off" placeholder="${esc(PT.amount)}" value="${esc(ui.amount)}" aria-label="${esc(PT.amount)}">
          <div class="chips">
            <button class="chip" data-modal="fill" data-frac="0.25">25%</button>
            <button class="chip" data-modal="fill" data-frac="0.5">50%</button>
            <button class="chip" data-modal="fill" data-frac="1">все наличные</button>
            <button class="chip" data-modal="fillCushion">до подушки</button>
          </div>
        </div>
      </div>`;
    const body = pf.step === 'list' ? portfolioList(p) : pf.step === 'shares' ? sharesStep() : dealStep();
    openModal(field + body, true, 'portfolio');
    const inp = modalCard.querySelector('#pf-amount');
    if (typing && inp) { inp.focus({ preventScroll: true }); inp.setSelectionRange(inp.value.length, inp.value.length); }
    else { const done = modalCard.querySelector('[data-modal="close"].btn'); if (done) done.focus({ preventScroll: true }); }
    modalCard.scrollTop = top;
  }
  // Группы портфеля: строки позиций с кнопками
  function portfolioList(p) {
    const moves = p.repeat.moves;
    const repTitle = p.repeat.used ? PT.repeatUsed : moves.length ? PT.repeatHint + ': ' + moves.map((x) => `${x.label} ${pct(x.share, 0)}`).join(', ') : PT.repeatNone;
    // locks — причины неактивных кнопок от движка (закрытые переводы, всё заморожено): кнопка неактивна, причина — в подсказке
    const btn = (a, locks) => {
      const lock = locks && locks[a.act];
      const title = lock || PT.hints[a.act];
      return `<button class="mini" data-modal="pfAct" data-a="${a.act}"${a.id != null ? ` data-id="${a.id}"` : ''}${lock ? ' disabled' : ''}${title ? ` title="${esc(title)}"` : ''}>${esc(a.label)}</button>`;
    };
    const line = (r) => r.empty ? `<div class="pf-row pf-empty"><span class="pf-name">${esc(r.name)}</span></div>` : `
          <div class="pf-row${r.value < 0 ? ' debt' : ''}">
            <span class="pf-name">${r.icon} ${esc(r.name)}${r.note ? ` <small>${esc(r.note)}</small>` : ''}${r.term ? ' ' + q(r.term) : ''}</span>
            <span class="pf-val">${money(r.value)}</span>
            <span class="pf-gain">${r.gain != null ? gainText(r.gain) : ''}</span>
            ${r.actions.length ? `<span class="pf-acts">${r.actions.map((a) => btn(a, r.locks)).join('')}</span>` : ''}
          </div>`;
    const groups = p.groups.map((g) => `
        <div class="pf-group">
          <div class="pf-ghead"><span>${esc(g.name)}</span><b class="${g.total < 0 ? 'neg' : ''}">${money(g.total)}</b></div>
          <div class="pf-rows">${g.rows.map(line).join('')}</div>
        </div>`).join('');
    return `
      <div class="pf-repeat">
        <span class="sub">${PT.cash}: <b>${money(p.cash)}</b> · ${esc(PT.cashLine)}</span>
        <button class="btn pf-rep" data-modal="pfAct" data-a="repeatPlan" ${p.repeat.can ? '' : 'disabled'} title="${esc(repTitle)}">↻ ${PT.repeat}</button>
      </div>
      <div class="pf-groups">${groups}</div>
      <button class="btn btn-primary btn-big" data-modal="close">${esc(PT.done)}</button>`;
  }
  // Подшаг сделки (срочный вклад или облигации): сроки, продление, итог, «Подтвердить», лоты с кнопками, «← К портфелю»
  const dealOpts = () => ({ amount: num(ui.amount), term: pf.term, renew: pf.renew });
  function dealStep() {
    const v = E.dealView(S, pf.step, dealOpts());
    if (!v) { pf.step = 'list'; return portfolioList(E.portfolio(S)); }
    pf.term = v.term;
    const terms = v.terms.map((t) => `<button class="ls ${t.active ? 'active' : ''}" data-modal="dealTerm" data-t="${t.term}" aria-pressed="${t.active}"><b>${esc(t.label)}</b></button>`).join('');
    const renew = v.renew ? `<div class="fam-toggle deal-renew">${[true, false].map((on) =>
      `<button class="ls ${v.renew.on === on ? 'active' : ''}" data-modal="dealRenew" data-on="${on}" aria-pressed="${v.renew.on === on}"><b>${esc(on ? FT.deal.renewOn : FT.deal.renewOff)}</b></button>`).join('')}</div>` : '';
    const lotBtn = (a) => `<button class="mini" data-modal="dealLot" data-a="${a.act}" data-id="${a.id}">${esc(a.label)}</button>`;
    const lots = v.lots.length ? v.lots.map((l) => `
        <div class="pf-row deal-lot">
          <span class="pf-name">${esc(l.text)}${l.note ? ` <small>${esc(l.note)}</small>` : ''}</span>
          ${l.actions.length ? `<span class="pf-acts">${l.actions.map(lotBtn).join('')}</span>` : ''}
        </div>`).join('') : `<div class="sub">${esc(v.noLots)}</div>`;
    return `
      <button class="btn pf-back" data-modal="pfBack">${esc(PT.back)}</button>
      <h3 class="deal-h">${v.icon} ${esc(v.title)} ${q(DEAL_TERM[pf.step])}</h3>
      <p class="sub">${esc(v.intro)}</p>
      <div class="fam-h">${esc(v.termH)}</div>
      <div class="fam-toggle deal-terms">${terms}</div>
      ${renew}
      <div class="sub" id="deal-amount">${esc(v.amountText)}</div>
      <div class="sub deal-preview"><b id="deal-preview">${esc(v.preview)}</b></div>
      <button class="btn btn-primary btn-big" data-modal="dealOk" id="deal-ok" ${v.can ? '' : 'disabled'}>${esc(v.confirm)}</button>
      <div class="fam-h">${esc(v.lotsH)}</div>
      <div class="pf-rows deal-lots">${lots}</div>
      <button class="btn btn-big" data-modal="pfBack">${esc(PT.back)}</button>`;
  }
  // Подшаг «Акции компаний» (Engine.sharesView): компании по порядку отраслей — название, отрасль, рост за год, дивиденды,
  // сигнал, позиция и прибыль, «купить» / «продать» на сумму из поля; пустое место — без кнопок. Чисел и формул здесь нет.
  function sharesStep() {
    const v = E.sharesView(S);
    if (!v) { pf.step = 'list'; return portfolioList(E.portfolio(S)); }
    const btn = (a) => `<button class="mini" data-modal="shareAct" data-a="${a.act}" data-id="${a.id}" title="${esc(a.hint)}">${esc(a.label)}</button>`;
    const rows = v.rows.map((r) => r.gone ? `<div class="pf-row share-row pf-empty"><span class="pf-name">${esc(r.text)}</span></div>` : `
        <div class="pf-row share-row">
          <span class="pf-name share-name"><b>«${esc(r.name)}»</b> <small>${esc(r.sectorText)}</small>
            <span class="share-line">${esc(r.retText)} · ${esc(r.divText)}${r.signal ? `<span class="share-sig">${esc(r.signal.label)} ${q('signals')}</span>` : ''}</span></span>
          <span class="pf-val">${r.position ? money(r.position.value) : '—'}</span>
          <span class="pf-gain">${r.position ? gainText(r.position.gain) : ''}</span>
          ${r.actions.length ? `<span class="pf-acts">${r.actions.map(btn).join('')}</span>` : ''}
        </div>`).join('');
    return `
      <button class="btn pf-back" data-modal="pfBack">${esc(PT.back)}</button>
      <h3 class="deal-h">${v.icon} ${esc(v.title)} ${q('shares')} <small>${esc(v.retH)} · ${esc(v.divH)} ${q('dividends')}</small></h3>
      <p class="sub">${esc(v.intro)}</p>
      ${v.liveText ? `<div class="sub">${esc(v.liveText)}</div>` : ''}
      <div class="pf-rows share-rows">${rows}</div>
      <button class="btn btn-big" data-modal="pfBack">${esc(PT.back)}</button>`;
  }
  // Поле суммы изменилось: в подшаге — живой итог сделки без перерисовки окна (фокус и курсор остаются)
  function updateDealPreview() {
    if (!pf || pf.step === 'list' || pf.step === 'shares') return;
    const v = E.dealView(S, pf.step, dealOpts());
    const a = modalCard.querySelector('#deal-amount'), pr = modalCard.querySelector('#deal-preview'), okb = modalCard.querySelector('#deal-ok');
    if (!v || !a || !pr || !okb) return;
    a.textContent = v.amountText; pr.textContent = v.preview; okb.disabled = !v.can;
  }
  // Действие из окна: движок, тост, сохранение, экран под окном и само окно (с той же прокруткой)
  function pfAct(name, ...args) {
    doAct(name, ...args);
    showPortfolio(true);
  }

  // ---------- Окна крупных решений ----------
  // Итог и кнопка — из Engine.decisionView при каждом изменении поля; dec — только в памяти (id и сумма поля)
  let dec = null;
  const DEC_TERM = DT.terms;
  const decView = () => E.decisionView(S, dec.id, { amount: num(dec.amount) });
  function showDecision(id, amount) {
    dec = { id, amount: amount || '' };
    const v = decView();
    if (!v) { dec = null; return; }
    const term = DEC_TERM[id] && !(id === 'home' && S.home) ? ' ' + q(DEC_TERM[id]) : '';
    const field = v.field ? `
      <div class="inline dec-field">
        <input id="dec-amount" inputmode="numeric" autocomplete="off" placeholder="${esc(v.field.placeholder)}" aria-label="${esc(v.field.placeholder)}" value="${esc(dec.amount)}">
        ${id === 'home' ? `<button class="chip" data-modal="decMin">${esc(DT.min)}</button>` : ''}
      </div>` : '';
    openModal(`
      <div class="ev-icon">${v.icon}</div>
      <h2>${esc(v.title)}${term}</h2>
      <p class="sub">${esc(v.text)}</p>
      ${field}
      <div class="dec-preview${v.warn ? ' warn' : ''}" id="dec-preview">${esc(v.preview)}</div>
      <div class="dec-actions">
        <button class="btn btn-primary" data-modal="decOk" id="dec-ok" ${v.can ? '' : 'disabled'}>${esc(v.confirm)}</button>
        <button class="btn" data-modal="close">${esc(DT.cancel)}</button>
      </div>`, false, 'decision');
    const inp = modalCard.querySelector('#dec-amount');
    if (inp) inp.focus({ preventScroll: true });
  }
  function updateDecision() {
    if (!dec) return;
    const v = decView();
    const pr = modalCard.querySelector('#dec-preview'), okb = modalCard.querySelector('#dec-ok');
    if (!v || !pr || !okb) return;
    pr.textContent = v.preview; pr.classList.toggle('warn', !!v.warn); okb.disabled = !v.can;
  }
  function decisionOk() {
    const v = dec && decView();
    if (!v || !v.can) return;
    closeModal();
    doAct(v.act, ...v.args);
  }

  // ---------- Окна «Экономика», советов и журнала ----------
  // Окно «Экономика» — числа и тексты из Engine.economyView, здесь только вывод
  const ecoLabel = (x) => `${esc(x.label)}${x.term ? ' ' + q(x.term) : ''}`;
  const ecoRegime = (R) => `<div class="regime ${R.tone}"><span>${ET.regime} ${q('regime')}</span><b>${esc(R.name)} · ${R.year}-й год</b></div>`;
  function showEconomy() {
    const v = E.economyView(S), L = v.last;
    openModal(`
      <h2>${esc(v.title)} ${v.crisis ? `<span class="tag bad">${ET.crisis}</span>` : ''}</h2>
      ${v.regime ? ecoRegime(v.regime) + `<p class="sub">${esc(v.regime.desc)}</p>` : ''}
      <div class="rows">
        ${v.rows.map((x) => row(ecoLabel(x), x.wrap ? `<span class="wrap">${esc(x.text)}</span>` : esc(x.text))).join('')}
      </div>
      ${L ? `<div class="fam-h">${ET.lastH}</div>
      <div class="eco">
        <div><span>${ET.inflation} ${q('inflation')}</span><b>${pct(L.inflation)}</b></div>
        <div><span>${ET.stocks}</span><b class="${L.stocks >= 0 ? 'pos' : 'neg'}">${signed2(L.stocks)}</b></div>
        <div><span>${ET.house}</span><b>${signed2(L.house)}</b></div>
        <div><span>${ET.prices}</span><b>${esc(L.pricesText)}</b></div>
      </div>` : `<p class="sub">${esc(v.first)}</p>`}
      <button class="btn btn-primary btn-big" data-modal="close">${ET.close}</button>`, true, 'economy');
  }
  function showAdvice() {
    const items = E.advice(S).map((a) => `<li class="adv ${a.type}">${esc(a.text)}</li>`).join('');
    openModal(`<h2>${ST.adviceTitle}</h2><ul class="advice">${items}</ul>
      <button class="btn btn-primary btn-big" data-modal="close">${ST.close}</button>`, false, 'advice');
  }
  // запись уведомления открывает его результат с уроком (inModal — кнопка внутри окна журнала)
  function journalItems(list, inModal) {
    return list.map((l) => {
      const k = ui.notes.findIndex((n) => n.age === l.age && n.text === l.text);
      const attr = inModal ? 'data-modal' : 'data-act';
      const text = k < 0 ? `<em title="${esc(l.text)}">${esc(l.text)}</em>` : `<button class="log-link" ${attr}="notice" data-k="${k}" title="${esc(T.toastHint)}: ${esc(l.text)}">${esc(l.text)}</button>`;
      return `<li class="log ${l.type}"><span>${l.age}</span>${text}</li>`;
    }).join('');
  }
  function showJournal() {
    if (S.phase === 'live') pauseLane();
    openModal(`<h2>${ST.journalTitle}</h2><ul class="journal">${journalItems(S.log, true)}</ul>
      <button class="btn btn-primary btn-big" data-modal="close">${ST.close}</button>`, true, 'journal');
  }

  function renderBudget() {
    const b = E.budget(S);
    const line = (label, v, sign) => v ? row(label, `${sign}${money(v)} <small>${mon(v)}/мес</small>`, sign === '+' ? 'inc' : 'exp') : '';
    return `
      <div class="card budget o-2"${inert()}>
        <h2>Бюджет на этот год <span class="h-right">уровень жизни ${q('lifestyle')}</span></h2>
        <div class="rows">
          ${line('Зарплата' + (S.employed < 1 ? ' <small>(неполный год)</small>' : ''), b.salary, '+')}
          ${line('Зарплата партнёра', b.partner, '+')}
          ${line('Возврат долга', b.extra, '+')}
          ${line(D.SOCIAL_TEXT.row, b.benefit, '+')}
          ${line(`Жизнь (${D.LIFESTYLES[S.lifestyle].name.toLowerCase()})`, b.living, '−')}
          ${line(S.home ? 'Квартира (обслуживание)' : 'Аренда', b.housing, '−')}
          ${line('Дети', b.kids, '−')}
          ${(b.flowList || []).map((f) => line(esc(f.label), f.amount, f.dir > 0 ? '+' : '−')).join('')}
          ${line('Машина', b.car, '−')}
          ${line('ДМС', b.insurance, '−')}
          ${line(D.HEALTH_TEXT.rows.life, b.life, '−')}
          ${line(D.HEALTH_TEXT.rows.borrower, b.borrower, '−')}
          ${line(D.PARENTS_TEXT.rowH, b.parents, '−')}
          ${line(`Платежи по кредитам ${q(DT.terms.loan)}`, b.loans, '−')}
        </div>
        <div class="total ${b.balance >= 0 ? 'pos' : 'neg'}">
          <span>Останется за год${b.income > 0 ? ` <small>· норма сбережений ${pct(Math.max(0, b.balance) / b.income, 0)}</small>` : ''}</span><b>${signed(b.balance)}</b>
        </div>
        <div class="ls-row" role="group" aria-label="Уровень жизни">${E.lifestyles(S).map((x) =>
          `<button class="ls ${x.active ? 'active' : ''}" data-act="lifestyle" data-i="${x.i}" aria-pressed="${x.active}" title="${esc(x.desc)}"><b>${esc(x.name)}</b><span>${money(x.month)}/мес</span></button>`).join('')}</div>
      </div>`;
  }

  // «Крупные решения» — плитки из Engine.decisions: значок, название, строка; сделанное подсвечено, недоступное — с причиной
  function renderDecisions() {
    const tiles = E.decisions(S).map((t) => `
        <button class="tile${t.done ? ' done' : ''}" data-act="decision" data-id="${t.id}" ${t.locked ? `disabled title="${esc(t.lockText)}"` : ''} aria-pressed="${t.done}">
          <b>${t.icon} ${esc(t.name)}</b><span>${esc(t.line)}</span></button>`).join('');
    return `
      <div class="card o-3">
        <h2>${DT.title} <span class="h-right">${DT.hint}</span></h2>
        <div class="tiles">${tiles}</div>
      </div>`;
  }

  // «Экономика»: режим и 4 плитки ставок года (Engine.economyView); ипотека (если на плитке доллар), прошлый год, налог
  // и брокер — в окне «Подробнее»
  // (четвёртая плитка — курс доллара с «Вкладчика» в стране с валютой, иначе ставка ипотеки; выбирает движок)
  function renderEconomy() {
    const v = E.economyView(S);
    return `
      <div class="card"${inert()}>
        <h2>${esc(v.title)} ${v.crisis ? `<span class="tag bad">${ET.crisis}</span>` : ''} ${linkBtn('economy', ET.more)}</h2>
        ${v.regime ? ecoRegime(v.regime) : ''}
        <div class="eco">
          ${v.tiles.map((t) => `<div><span>${ecoLabel(t)}</span><b>${esc(t.value)}${t.sub ? ` <small>${esc(t.sub)}</small>` : ''}</b></div>`).join('')}
        </div>
      </div>`;
  }
  const signed2 = (x) => (x > 0 ? '+' : '') + pct(x);

  // «Советник»: самый важный совет целиком и «ещё N →» в окно со всеми
  function renderAdvisor() {
    const all = E.advice(S), a = all[0];
    return `<div class="card"${inert()}><h2>Советник ${all.length > 1 ? linkBtn('advice', ST.more(all.length - 1)) : ''}</h2>
      <ul class="advice"><li class="adv ${a.type}">${esc(a.text)}</li></ul></div>`;
  }

  // «Журнал»: три последние записи и «весь →» в окно
  function renderJournal() {
    return `<div class="card"><h2>${ST.journalTitle} ${S.log.length > 3 ? linkBtn('journal', ST.all) : ''}</h2><ul class="journal">${journalItems(S.log.slice(0, 3), false)}</ul></div>`;
  }

  function renderGame() {
    const years = E.gameYears(S);
    const progress = ((S.year - 1) / years) * 100;
    const live = S.phase === 'live';
    const p = E.portfolio(S);
    app.innerHTML = `
      <header class="top">
        <div class="brand">Сорок лет</div>
        <div class="age"><b>${S.age}</b> лет <span>· год ${S.year} из ${years}</span></div>
        <div class="progress"><div style="width:${progress}%"></div></div>
        <div class="top-actions">
          <button class="btn btn-ghost" data-act="glossary">Словарь</button>
          <button class="btn btn-ghost" data-act="restart">Заново</button>
        </div>
      </header>
      <main class="grid ${live ? 'is-live' : ''}">
        <section class="col-left">${renderCapital(p)}${renderLife()}${renderFamily()}</section>
        <section class="col-mid">
          ${renderBudget()}
          ${live ? `<div id="lane" class="card lane o-3">${renderLane()}</div>` : renderDecisions()}
          ${live ? `<div class="sub live-note o-4">${esc(T.busy)}</div>` : `<button class="btn btn-primary btn-big o-4" data-act="liveYear">${esc(T.live)}</button>`}
        </section>
        <section class="col-right">
          ${renderEconomy()}${renderAdvisor()}
          <div class="card chart-card"${inert()}><h2><span title="${ST.chartSub}">${ST.chartTitle}</span>
            <span class="legend h-right"><span class="lg nw">капитал</span><span class="lg debt">долги</span></span></h2><canvas id="chart" height="90"></canvas></div>
          ${renderJournal()}
        </section>
      </main>`;
    drawChart($('#chart'), S.history, false);
  }

  function render() {
    if (!S || ui.setupOpen) return renderStart();
    if (S.over) return renderFinal();
    renderGame();
  }

  // ---------- График ----------
  function drawChart(canvas, hist, withTwin) {
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 300, h = canvas.clientHeight || 190;
    canvas.width = w * dpr; canvas.height = h * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    const css = getComputedStyle(document.documentElement);
    const col = (n) => css.getPropertyValue(n).trim();
    const padL = 52, padR = 10, padT = 10, padB = 22;
    const x0 = S.startAge, x1 = S.endAge;
    const series = [hist.map((p) => p.nw), hist.map((p) => -p.debt)];
    if (withTwin) series.push(hist.map((p) => p.twin));
    let ymax = Math.max(1, ...series.flat()), ymin = Math.min(0, ...series.flat());
    if (ymax - ymin < 1e5) ymax = ymin + 1e5;
    const X = (age) => padL + (age - x0) / (x1 - x0) * (w - padL - padR);
    const Y = (v) => padT + (ymax - v) / (ymax - ymin) * (h - padT - padB);

    ctx.font = '11px system-ui, sans-serif';
    ctx.fillStyle = col('--muted');
    ctx.strokeStyle = col('--line');
    ctx.lineWidth = 1;
    // горизонтальные линии
    for (let i = 0; i <= 4; i++) {
      const v = ymin + (ymax - ymin) * i / 4, y = Y(v);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke();
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillText(shortMoney(v), padL - 6, y);
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (let a = x0; a <= x1; a += 10) ctx.fillText(a, X(a), h - padB + 6);
    if (ymin < 0) { ctx.strokeStyle = col('--muted'); ctx.beginPath(); ctx.moveTo(padL, Y(0)); ctx.lineTo(w - padR, Y(0)); ctx.stroke(); }

    const line = (vals, color, dash, fill) => {
      if (vals.length < 1) return;
      ctx.setLineDash(dash || []);
      ctx.strokeStyle = color; ctx.lineWidth = 2.2;
      ctx.beginPath();
      vals.forEach((v, i) => { const x = X(hist[i].age), y = Y(v); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
      ctx.stroke();
      if (fill && vals.length > 1) {
        ctx.lineTo(X(hist[vals.length - 1].age), Y(0)); ctx.lineTo(X(hist[0].age), Y(0)); ctx.closePath();
        ctx.globalAlpha = 0.12; ctx.fillStyle = color; ctx.fill(); ctx.globalAlpha = 1;
      }
      ctx.setLineDash([]);
    };
    if (withTwin) line(series[2], col('--blue'), [5, 4]);
    line(series[1], col('--red'), [], false);
    line(series[0], col('--accent'), [], true);
  }
  function shortMoney(v) {
    const a = Math.abs(v), s = v < 0 ? '−' : '';
    if (a >= 1e6) return s + (a / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace('.', ',') + 'М';
    if (a >= 1e3) return s + Math.round(a / 1e3) + 'К';
    return s + Math.round(a);
  }

  // ---------- События ----------
  // Новость года по очереди (фаза 'news'); новостей нет — окно закрывается, остаётся планирование
  function showNextEvent() {
    const ev = E.currentEvent(S);
    if (!ev || ev.kind !== 'news') { closeModal(); return; }
    showEvent(ev.id, true);
  }

  // Окно события. forced — лента остановлена на нём (или это новость): закрыть без выбора нельзя.
  // Карточку «до срока», открытую раньше срока, можно отложить.
  function showEvent(id, forced) {
    const ev = E.currentEvent(S, id);
    if (!ev) { closeModal(); return; }
    ui.openId = ev.kind === 'news' ? null : ev.id;
    ui.openForced = !!forced;
    save();
    const choices = ev.choices.map((c, i) => `
      <button class="choice" data-modal="choose" data-id="${ev.id}" data-i="${i}" ${c.disabled ? 'disabled' : ''}>
        <b>${esc(c.label)}</b>${c.note ? `<small>${esc(c.note)}</small>` : ''}
      </button>`).join('');
    const when = ev.kind === 'news' ? `Тебе ${S.age}` : `${MONTHS[S.cursor].name} · тебе ${S.age}`;
    const due = ev.kind === 'due' ? `<div class="ev-due">${esc(T.answerBy(ev.deadline))}</div>` : '';
    const timer = ev.kind === 'scam' ? `<div class="ev-timer" id="countdown">${esc(T.countdown(D.SCAM_SECONDS))}</div>` : '';
    const later = ev.kind === 'due' && !forced ? `<button class="btn btn-big" data-modal="later">${esc(T.later)}</button>` : '';
    openModal(`
      <div class="ev-icon">${ev.icon}</div>
      <div class="ev-age">${when}</div>
      <h2>${esc(ev.title)}</h2>
      ${due}${timer}
      <p>${rich(ev.text)}</p>
      <div class="choices">${choices}</div>
      ${later}`);
    if (ev.kind === 'scam') startCountdown(ev.id);
  }

  function showEventResult(r) {
    openModal(`
      <div class="ev-icon">${r.icon || '•'}</div>
      <h2>${esc(r.title)}</h2>
      ${r.text ? `<p>${rich(r.text)}</p>` : ''}
      <p>${rich(r.result)}</p>
      <div class="lesson"><div class="lesson-h">📘 Урок</div>${rich(r.lesson)}</div>
      <button class="btn btn-primary btn-big" data-modal="next">Дальше</button>`);
  }

  // Решение события (выбор или истечение ложной срочности) → результат с уроком
  function afterResolve(r) {
    if (!r) return;
    if (S.phase === 'live') ui.marks.push({ month: S.cursor, icon: r.icon || '•' });
    ui.openId = null; ui.openForced = false;
    save(); render(); showEventResult(r);
  }

  // ---------- Отсчёт ложной срочности (время интерфейса; на паузе, пока вкладка скрыта) ----------
  let countdown = null;
  function stopCountdown() { if (countdown) { clearInterval(countdown); countdown = null; } }
  function startCountdown(id) {
    let left = D.SCAM_SECONDS;
    countdown = setInterval(() => {
      if (document.hidden) return;
      left -= 0.25;
      const el = $('#countdown');
      if (el) el.textContent = T.countdown(Math.max(0, Math.ceil(left)));
      if (left <= 0) { stopCountdown(); afterResolve(E.timeoutEvent(S, id)); }
    }, 250);
  }

  // ---------- Лента года ----------
  // Все числа ленты (месяцы, сроки, остановки) — из движка: currentEvent, nextStop, advance
  const laneEvents = () => S.pending.map((id) => E.currentEvent(S, id)).filter((ev) => ev && ev.kind !== 'news');
  const reducedMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  let laneTimer = null;

  function renderLane() {
    const evs = laneEvents();
    const cells = [];
    for (let m = 1; m <= 12; m++) {
      // пришедшие и решённые события — значком, будущие — точкой
      const icons = ui.marks.filter((x) => x.month === m).map((x) => x.icon)
        .concat(evs.filter((ev) => ev.month === m).map((ev) => (m <= S.cursor ? ev.icon : '•')));
      const cls = (m < S.cursor ? ' past' : '') + (m === S.cursor ? ' now' : '');
      cells.push(`<div class="lane-m${cls}"><span>${MONTHS[m].short}</span><i>${icons.join('')}</i></div>`);
    }
    const cards = evs.filter((ev) => ev.kind === 'due' && ev.month <= S.cursor).map((ev) => `
      <button class="lane-card" data-act="laneOpen" data-id="${ev.id}"><span class="lane-ic">${ev.icon}</span>
        <span><b>${esc(ev.title)}</b><small>${esc(T.answerBy(ev.deadline))}</small></span></button>`).join('');
    return `
      <div class="lane-bar">${cells.join('')}</div>
      <div class="lane-ctrl">
        <button class="btn btn-primary" data-act="${ui.playing ? 'lanePause' : 'lanePlay'}">${esc(ui.playing ? T.pause : T.play)}</button>
        <button class="btn" data-act="laneSkip">${esc(T.skip)}</button>
        <span class="lane-month">${MONTHS[S.cursor].name}</span>
      </div>
      ${cards ? `<div class="lane-cards"><div class="lane-h">${esc(T.cards)}</div>${cards}</div>` : ''}`;
  }
  function updateLane() { const el = $('#lane'); if (el) el.innerHTML = renderLane(); }

  // Событие, на котором бегунок стоит сейчас (в порядке очереди)
  const stopHere = () => laneEvents().find((ev) => ev.stop <= S.cursor) || null;

  function stopLane() { ui.playing = false; clearTimeout(laneTimer); laneTimer = null; }
  function playLane() { ui.playing = true; updateLane(); step(); }
  function pauseLane() { stopLane(); save(); updateLane(); }

  function step() {
    clearTimeout(laneTimer); laneTimer = null;
    if (!S || S.phase !== 'live' || !ui.playing) return;
    const ev = stopHere();
    if (ev) return arrive(ev);
    if (S.cursor >= 12) { if (!S.pending.length) finishYear(); else stopLane(); return; }
    if (reducedMotion()) return skipLane();
    E.advance(S, S.cursor + 1);
    save(); updateLane();
    const busy = ui.marks.some((x) => x.month === S.cursor) || laneEvents().some((x) => x.month === S.cursor);
    laneTimer = setTimeout(step, busy ? 500 : 200);
  }

  // «Пропустить до события»: сразу к следующей остановке, а если их нет — к декабрю
  function skipLane() {
    clearTimeout(laneTimer); laneTimer = null;
    const stop = E.nextStop(S);
    E.advance(S, stop == null ? 12 : stop);
    ui.playing = true;
    save(); updateLane();
    const ev = stopHere();
    if (ev) return arrive(ev);
    if (!S.pending.length) finishYear();
  }

  // Бегунок дошёл до события: уведомление решается само, остальное — окно и пауза
  function arrive(ev) {
    if (ev.kind === 'toast') {
      const r = E.resolveEvent(S, ev.choices.findIndex((c) => !c.disabled), ev.id);
      if (r) {
        r.text = ev.text;   // в уведомлении — и что случилось (сумма), и результат
        ui.marks.push({ month: S.cursor, icon: r.icon || '•' });
        ui.notes.unshift({ age: S.log[0].age, text: S.log[0].text, r });
        if (ui.notes.length > 30) ui.notes.length = 30;
        // крупное (признак — из движка): лента стоит, пока не нажата «Понятно»; окно переживает перезагрузку
        if (r.big) {
          stopLane();
          ui.bigNotice = { i: r.index, text: ev.text };
          save(); render(); showBigNotice();
          return;
        }
        save(); render(); showNotice(r);
      }
      laneTimer = setTimeout(step, 500);
      return;
    }
    stopLane(); save(); updateLane();
    showEvent(ev.id, true);
  }

  // Уведомление: всплывает на 2,6 с рядом с прежними, нажатие открывает результат с уроком
  function showNotice(r) {
    const el = document.createElement('div');
    el.className = 'toast notice';
    el.title = T.toastHint;
    el.innerHTML = `<span class="notice-ic">${r.icon || '•'}</span><span><b>${esc(r.title)}</b> ${r.text ? rich(r.text) + ' ' : ''}${rich(r.result)}</span>`;
    pushToast(el, () => { if (S.phase === 'live') pauseLane(); showEventResult(r); });
  }

  // «−70 тыс ₽» и «Чем заплачено: …» — подписи и разбор источников из data.js (TIMELINE_TEXT.paidText)
  const paidLine = (x) => T.paidText(x.paid, x.money);

  // Окно крупного уведомления: событие уже решено и оплачено (запись S.yearEvents), «Понятно» — лента дальше
  function showBigNotice() {
    const x = ui.bigNotice && S.yearEvents[ui.bigNotice.i];
    if (!x) { ui.bigNotice = null; closeModal(); return; }
    const paid = paidLine(x);
    openModal(`
      <div class="ev-icon">${x.icon}</div>
      <div class="ev-age">${x.month ? MONTHS[x.month].name + ' · ' : ''}тебе ${S.age}</div>
      <h2>${esc(x.title)}</h2>
      ${ui.bigNotice.text ? `<p>${rich(ui.bigNotice.text)}</p>` : ''}
      <div class="big-money ${x.money >= 0 ? 'pos' : 'neg'}">${signed(x.money)}</div>
      ${paid ? `<div class="big-paid">${esc(paid)}</div>` : ''}
      <p>${rich(x.result)}</p>
      ${x.lesson ? `<div class="lesson"><div class="lesson-h">📘 Урок</div>${rich(x.lesson)}</div>` : ''}
      <button class="btn btn-primary btn-big" data-modal="bigOk">${esc(T.bigOk)}</button>`);
  }

  function finishYear() {
    stopLane();
    const rep = E.endYear(S);
    if (!rep) return;
    ui.marks = []; ui.openId = null; ui.openForced = false; ui.bigNotice = null;
    save();
    if (!S.over) render();
    showYearReport(rep);
  }

  // ---------- Итоги года ----------
  function showYearReport(rep) {
    const b = rep.budget, m = rep.macro, tx = rep.tax;
    const r = (label, v, cls) => `<div class="row ${cls || ''}"><span class="row-label">${label}</span><span class="row-value">${v}</span></div>`;
    const notes = rep.notes.map((n) => `<li>${esc(n)}</li>`).join('');
    // «Что случилось»: события года по порядку (месяц или «новости года», сумма, чем заплачено) — числа из rep.events
    const recap = (rep.events || []).map((x) => {
      const paid = paidLine(x);
      return `<li><span class="recap-m">${esc(x.month ? MONTHS[x.month].short : T.newsMonth)}</span><span class="recap-ic">${x.icon}</span>
        <span class="recap-t"><b>${esc(x.title)}</b>${x.choice ? ` · ${esc(x.choice)}` : ''}${paid ? `<small>${esc(paid)}</small>` : ''}</span>
        <span class="recap-v ${x.money >= 0 ? 'pos' : 'neg'}">${x.money ? signed(x.money) : ''}</span></li>`;
    }).join('');
    openModal(`
      <div class="ev-age">Тебе было ${rep.age}</div>
      <h2>Итоги года</h2>
      <div class="report">
        <div class="rows">
          ${r('Доходы', '+' + money(b.income), 'inc')}
          ${r('Расходы на жизнь', '−' + money(b.expenses), 'exp')}
          ${b.loans ? r('Платежи по кредитам', '−' + money(b.loans), 'exp') : ''}
          ${rep.depInt ? r('Проценты по вкладу', '+' + money(rep.depInt), 'inc') : ''}
          ${rep.stockGain ? r(`Акции за год (${signed2(rep.stockTotal)})`, signed(rep.stockGain), rep.stockGain >= 0 ? 'inc' : 'exp') : ''}
          ${rep.sharesGain ? r(esc(D.FIRM_TEXT.report), signed(rep.sharesGain), rep.sharesGain >= 0 ? 'inc' : 'exp') : ''}
          ${rep.sharesDiv ? r(esc(D.FIRM_TEXT.reportDiv), '+' + money(rep.sharesDiv), 'inc') : ''}
          ${rep.homeGain ? r('Квартира подорожала', signed(rep.homeGain), rep.homeGain >= 0 ? 'inc' : 'exp') : ''}
          ${rep.fxGain ? r('Валютный счёт по новому курсу', signed(rep.fxGain), rep.fxGain >= 0 ? 'inc' : 'exp') : ''}
          ${rep.abroadGain ? r(esc(D.BROKER_TEXT.report), signed(rep.abroadGain), rep.abroadGain >= 0 ? 'inc' : 'exp') : ''}
          ${rep.fundInt ? r(FT.report.fund, '+' + money(rep.fundInt), 'inc') : ''}
          ${rep.termInt ? r(FT.report.terms, '+' + money(rep.termInt), 'inc') : ''}
          ${rep.coupons ? r(FT.report.coupons, '+' + money(rep.coupons), 'inc') : ''}
          ${rep.bondGain ? r(FT.report.bonds, signed(rep.bondGain), rep.bondGain >= 0 ? 'inc' : 'exp') : ''}
          ${rep.eventsMoney ? r(esc(T.recapLine), signed(rep.eventsMoney), rep.eventsMoney >= 0 ? 'inc' : 'exp') : ''}
          ${rep.cardInt ? r('Проценты по кредитке', '−' + money(rep.cardInt), 'exp danger') : ''}
          ${tx && (tx.local >= 1 || tx.saved >= 1) ? r(`${esc(D.TAX_TEXT.report(tx))}<br><small>${esc(D.TAX_TEXT.detail(tx))}</small>`, '−' + money(tx.local), 'exp') : ''}
          ${tx && tx.decl.total >= 1 ? r(`${esc(D.TAX_TEXT.decl(tx.decl))}<br><small>${esc(D.TAX_TEXT.declDetail(tx.decl))}</small>`, '−' + money(tx.decl.total), 'exp') : ''}
        </div>
        ${recap ? `<div class="recap"><div class="lane-h">${esc(T.recapTitle)}</div><ul class="recap-list">${recap}</ul></div>` : ''}
        <div class="eco">
          <div><span>Инфляция</span><b>${pct(m.inflation)}</b></div>
          <div><span>Зарплата</span><b class="${rep.salaryChange >= m.inflation ? 'pos' : 'neg'}">${signed2(rep.salaryChange)}</b></div>
          <div><span>Капитал*</span><b class="${rep.netWorthChange >= 0 ? 'pos' : 'neg'}">${signed(rep.netWorthChange)}</b></div>
          <div><span>Счастье</span><b class="${rep.happinessChange >= 0 ? 'pos' : 'neg'}">${Math.round(rep.happiness)} (${rep.happinessChange >= 0 ? '+' : ''}${Math.round(rep.happinessChange)})</b></div>
        </div>
        <div class="sub">* изменение капитала в ценах начала игры, т.е. уже с учётом инфляции.</div>
        ${rep.salaryChange < m.inflation && rep.salaryChange >= 0 ? '<div class="sub">Зарплата выросла меньше инфляции — в реальности доход стал чуть меньше.</div>' : ''}
        ${notes ? `<ul class="notes">${notes}</ul>` : ''}
      </div>
      <button class="btn btn-primary btn-big" data-modal="afterReport">${S.over ? 'На пенсию →' : 'Следующий год'}</button>`);
  }

  // ---------- Финал ----------
  function renderFinal() {
    const f = S.final;
    closeModal();
    const cov = Math.round(f.coverage * 100);
    app.innerHTML = `
      <div class="final">
        <div class="card final-head">
          <div class="final-icon">${f.grade.icon}</div>
          <div class="ev-age">Тебе ${S.age}. Пора на пенсию.</div>
          <h1>${esc(f.grade.title)}</h1>
          <p>${esc(f.grade.text)}</p>
        </div>
        <div class="final-stats">
          <div class="stat"><span>Капитал</span><b>${money(f.netWorth)}</b><small>в ценах старта: ${money(f.netWorthReal)}${f.frozenLost >= 1 ? `; ${esc(BT.frozenFinal(f.frozenLost))} ${q('freeze')}` : ''}</small></div>
          <div class="stat"><span>Покрытие расходов на пенсии</span><b class="${cov >= 100 ? 'pos' : 'neg'}">${cov}%</b><small>пенсия ${mon(f.pension)}/мес + капитал ${mon(f.passive)}/мес против нужных ${mon(f.need)}/мес ${q('rule4')}</small></div>
          <div class="stat"><span>Среднее счастье</span><b>${Math.round(f.avgHappy)}</b><small>из 100</small></div>
          <div class="stat"><span>Очки</span><b>${f.score.toLocaleString('ru-RU')}</b><small>капитал + счастье</small></div>
        </div>
        <div class="card">
          <h2>Твоя жизнь в цифрах <small>в ценах старта</small></h2>
          <canvas id="chart" height="240"></canvas>
          <div class="legend"><span class="lg nw">твой капитал</span><span class="lg debt">долги</span><span class="lg twin">«двойник»: 15% дохода в индекс</span></div>
        </div>
        <div class="card">
          <h2>Что эта жизнь может рассказать</h2>
          <ul class="lessons">${f.lessons.map((l) => `<li>${rich(l)}</li>`).join('')}</ul>
        </div>
        <div class="final-actions">
          <button class="btn btn-primary btn-big" data-act="restart">Прожить ещё одну жизнь</button>
          <button class="btn" data-act="glossary">Словарь</button>
        </div>
      </div>`;
    drawChart($('#chart'), S.history, true);
  }

  // ---------- Словарь ----------
  // окно, из которого открыт словарь (портфель, решение с введённой суммой, «Экономика», журнал): «Закрыть» возвращает к нему
  let glossaryBack = null;
  function showGlossary(term) {
    if (modalKind !== 'glossary') glossaryBack = ['portfolio', 'decision', 'economy', 'journal'].includes(modalKind) ? { kind: modalKind, dec: dec && Object.assign({}, dec) } : null;
    const items = D.GLOSSARY.map((g) => `<div class="gl ${g.id === term ? 'hl' : ''}" id="gl-${g.id}"><b>${esc(g.term)}</b><p>${esc(g.text)}</p></div>`).join('');
    openModal(`<h2>Словарь</h2><div class="glossary">${items}</div><button class="btn btn-primary btn-big" data-modal="close">Закрыть</button>`, true, 'glossary');
    if (term) { const el = document.getElementById('gl-' + term); if (el) el.scrollIntoView({ block: 'center' }); }
  }

  // ---------- Обработчики ----------
  function doAct(name, ...args) {
    const res = E.act(S, name, ...args);
    toast(res);
    save();
    render();
    return res;
  }

  // Поля окон: сумма «Портфеля» (в подшаге — живой итог сделки) и сумма окна решения (живой расчёт движка)
  modal.addEventListener('input', (e) => {
    if (e.target.id === 'pf-amount') { ui.amount = e.target.value; updateDealPreview(); }
    if (e.target.id === 'dec-amount' && dec) { dec.amount = e.target.value; updateDecision(); }
  });
  // Enter: в поле «Портфеля» — «положить на вклад» (в подшаге — подтвердить сделку), в окне решения — кнопка действия
  modal.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    if (e.target.id === 'pf-amount' && pf) {
      e.preventDefault();
      if (pf.step === 'list') {
        if (!num(ui.amount)) return toast({ ok: false, msg: PT.noAmount });
        pfAct('deposit', num(ui.amount));
      } else if (pf.step !== 'shares') {
        const v = E.dealView(S, pf.step, dealOpts());
        if (v && v.can) pfAct(v.act, ...v.args);
      }
    }
    if (e.target.id === 'dec-amount') { e.preventDefault(); decisionOk(); }
  });

  app.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const act = b.dataset.act;
    switch (act) {
      case 'newGame': startNewGame(); break;
      case 'continue': {
        const s = continuable();
        if (!s) return;
        // та же фаза хода: новость, планирование или лента на паузе (с тем же открытым окном)
        stopLane();
        if (S !== s) { S = s; loadUi(S); }
        ui.setupOpen = false;
        render(); window.scrollTo(0, 0);
        if (S.phase === 'news') showNextEvent();
        else if (S.phase === 'live' && ui.bigNotice) showBigNotice();
        else if (S.phase === 'live' && ui.openId) showEvent(ui.openId, ui.openForced);
        break;
      }
      case 'liveYear': {
        const b2 = E.budget(S);
        // наличные, фонд, вклад и валюта (Engine.liquidity) покрывают минус бюджета — предупреждения нет
        if (b2.balance < 0 && E.liquidity(S) < -b2.balance &&
            !confirm(`Расходы больше доходов на ${money(-b2.balance)}, и сбережений не хватит — разница уйдёт в долг по кредитке. Продолжить?`)) return;
        if (!E.liveYear(S)) return;
        ui.marks = [];
        save(); render(); window.scrollTo(0, 0);
        playLane();
        break;
      }
      case 'lanePlay': playLane(); break;
      case 'lanePause': pauseLane(); break;
      case 'laneSkip': skipLane(); break;
      case 'laneOpen': pauseLane(); showEvent(b.dataset.id, false); break;
      case 'notice': {
        const n = ui.notes[+b.dataset.k];
        if (n) { if (S.phase === 'live') pauseLane(); showEventResult(n.r); }
        break;
      }
      case 'restart': openSetup(); break;
      case 'pick':
        if (has(ui.setup, b.dataset.group)) { ui.setup[b.dataset.group] = b.dataset.id; render(); }
        break;
      case 'glossary': showGlossary(b.dataset.term); break;
      case 'lifestyle': doAct('lifestyle', +b.dataset.i); break;
      case 'kidSpend': case 'kidPlans': case 'parentHelp': doAct(act, b.dataset.id); break;
      case 'household': showHousehold(); break;
      // карточка «Капитал и портфель» и «Портфель →»: окно при планировании, на ленте — подсказка
      case 'portfolio':
        if (S.phase === 'live') toast({ ok: true, msg: PT.liveToast });
        else if (S.phase === 'plan') { pf = null; showPortfolio(); }
        break;
      case 'repeatPlan': doAct('repeatPlan'); break;
      case 'decision': showDecision(b.dataset.id); break;
      case 'economy': showEconomy(); break;
      case 'advice': showAdvice(); break;
      case 'journal': showJournal(); break;
    }
  });

  // Кнопки строк окна «Портфель»: сумма — из поля окна; сделки — подшагом в том же окне
  const AMOUNT_ACTS = ['deposit', 'withdraw', 'buyFx', 'sellFx', 'buyStocks', 'sellStocks', 'payCard', 'buyFund', 'sellFund', 'buyAbroad', 'sellAbroad'];
  function portfolioButton(a, id) {
    const amount = num(ui.amount);
    if (a === 'termDeal' || a === 'bondDeal') { pf.step = a === 'termDeal' ? 'terms' : 'bonds'; pf.term = null; pf.renew = true; return showPortfolio(); }
    if (a === 'shareDeal') { pf.step = 'shares'; return showPortfolio(); }
    if (a === 'repeatPlan') return pfAct('repeatPlan');
    if (AMOUNT_ACTS.includes(a) || a === 'prepay') {
      if (!amount) return toast({ ok: false, msg: PT.noAmount });
      return a === 'prepay' ? pfAct('prepay', +id, amount) : pfAct(a, amount);
    }
  }

  modal.addEventListener('click', (e) => {
    const b = e.target.closest('[data-modal]');
    if (!b) {
      // мимо окна закрываются только окна с кнопкой «Закрыть» (словарь, домохозяйство)
      if (e.target === modal && modal.querySelector('[data-modal="close"]')) onClose();
      return;
    }
    if (b.disabled) return;
    switch (b.dataset.modal) {
      case 'choose': afterResolve(E.resolveEvent(S, +b.dataset.i, b.dataset.id)); break;
      case 'next':
        // новости — следующая по очереди; на ленте — бегунок идёт дальше
        if (S.phase === 'news') showNextEvent();
        else if (S.phase === 'live') { closeModal(); playLane(); }
        else closeModal();
        break;
      case 'later': ui.openId = null; ui.openForced = false; closeModal(); playLane(); break;
      case 'bigOk': ui.bigNotice = null; save(); closeModal(); playLane(); break;
      case 'afterReport':
        if (S.over) { renderFinal(); window.scrollTo(0, 0); }
        else showNextEvent();
        break;
      case 'close': onClose(); break;
      // окно «Портфель»: поле суммы, кнопки строк, подшаг сделки (срок, продление, подтверждение, вклады и выпуски)
      case 'fill': if (pf) { ui.amount = String(Math.floor(S.cash * +b.dataset.frac)); setAmount(); } break;
      case 'fillCushion': if (pf) {
        // подушка — по вкладу и фонду ликвидности вместе (Engine.cushion)
        const c = E.cushion(S);
        ui.amount = String(c.gap); setAmount();
        toast({ ok: true, msg: `Подушка на 6 месяцев: ${money(c.target)}. ${c.where} не хватает ${money(c.need)}.` });
        break;
      }
      case 'pfAct': if (pf) portfolioButton(b.dataset.a, b.dataset.id); break;
      case 'pfBack': if (pf) { pf.step = 'list'; showPortfolio(); } break;
      case 'dealTerm': if (pf) { pf.term = +b.dataset.t; showPortfolio(true); } break;
      case 'dealRenew': if (pf) { pf.renew = b.dataset.on === 'true'; showPortfolio(true); } break;
      case 'dealOk': {
        const v = pf && pf.step !== 'list' && E.dealView(S, pf.step, dealOpts());
        if (v && v.can) pfAct(v.act, ...v.args);
        break;
      }
      case 'dealLot': if (pf) pfAct(b.dataset.a, +b.dataset.id); break;
      // подшаг «Акции компаний»: купить / продать компанию на сумму из поля
      case 'shareAct': if (pf) {
        const amount = num(ui.amount);
        if (!amount) { toast({ ok: false, msg: PT.noAmount }); break; }
        pfAct(b.dataset.a, amount, +b.dataset.id);
        break;
      }
      // окно крупного решения
      case 'decMin': if (dec) {
        const inp = modalCard.querySelector('#dec-amount'), v = decView();
        dec.amount = String((v.field && v.field.min) || ''); if (inp) inp.value = dec.amount;
        updateDecision();
        break;
      }
      case 'decOk': decisionOk(); break;
      // запись уведомления в окне журнала
      case 'notice': { const n = ui.notes[+b.dataset.k]; if (n) showEventResult(n.r); break; }
    }
  });
  // Быстрая доля в поле суммы окна «Портфель»: поле и итог подшага без перерисовки окна
  function setAmount() {
    const inp = modalCard.querySelector('#pf-amount');
    if (inp) inp.value = ui.amount;
    updateDealPreview();
  }

  // «Закрыть» у словаря и домохозяйства: если под ними было окно события, оно открывается снова;
  // словарь, открытый из окна «Портфель», возвращает к нему
  function onClose() {
    const back = modalKind === 'glossary' ? glossaryBack : null;
    glossaryBack = null;
    if (back && back.kind === 'portfolio' && pf && S && S.phase === 'plan') showPortfolio();
    else if (back && back.kind === 'decision' && back.dec && S && S.phase === 'plan') showDecision(back.dec.id, back.dec.amount);
    else if (back && back.kind === 'economy' && S && !S.over) showEconomy();
    else if (back && back.kind === 'journal' && S && !S.over) showJournal();
    else if (S && !S.over && S.phase === 'news') showNextEvent();
    else if (S && !S.over && S.phase === 'live' && ui.bigNotice) showBigNotice();
    else if (S && !S.over && ui.openId && S.pending.includes(ui.openId)) showEvent(ui.openId, ui.openForced);
    else closeModal();
  }

  // Переключатели семьи на экране «Домохозяйство»: окно вне #app, поэтому свой обработчик только для трёх действий
  modal.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act="kidSpend"], [data-act="kidPlans"], [data-act="parentHelp"]');
    if (!b || b.disabled) return;
    doAct(b.dataset.act, b.dataset.id);
    showHousehold(true);
  });

  // Глоссарий из модалки (значок «?» внутри финала/отчёта)
  modal.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act="glossary"]');
    if (b) showGlossary(b.dataset.term);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.classList.contains('hidden') && modal.querySelector('[data-modal="close"]')) onClose();
  });

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (S) drawChart($('#chart'), S.history, S.over); }, 150);
  });

  // ---------- Старт ----------
  renderStart();
})();
