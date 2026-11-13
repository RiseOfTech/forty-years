/* «Сорок лет» — интерфейс. Только отображение и обработка кликов; вся экономика в engine.js. */
(function () {
  'use strict';
  const E = window.Engine, D = window.GameData, C = D.CONFIG;
  const { money, pct } = D.fmt;
  const SAVE_KEY = 'forty-years-save-v15';
  // Состояние интерфейса рядом с сохранением: открытое окно события или крупного уведомления, уведомления года (для журнала),
  // панель «Портфель». Окно сделки (срочный вклад, облигации) сюда не пишется: после перезагрузки его нет.
  const UI_KEY = 'forty-years-ui-v15';
  const PT = D.PORTFOLIO_TEXT, FT = D.FIXED_TEXT;
  // Панель «Портфель» новой партии: раскрыта, все группы раскрыты
  const panelDefault = () => ({ open: true, closed: {} });
  const T = D.TIMELINE_TEXT, MONTHS = D.MONTHS;

  let S = null;
  // setup — выбор на стартовом экране; setupOpen — стартовый экран открыт поверх партии;
  // лента: playing — бегунок идёт, openId / openForced — открытое окно события (forced — остановка, закрыть без выбора нельзя),
  // marks — значки решённых событий года на ленте, notes — уведомления (результат с уроком) для журнала;
  // panel — панель «Портфель»: open — раскрыта, closed[groupId] — группа свёрнута;
  // bigNotice — открытое окно крупного уведомления { i: индекс в S.yearEvents, text: текст события } (событие уже решено)
  const ui = { amount: '', down: '', loan: '', setup: null, setupOpen: false,
    playing: false, openId: null, openForced: false, marks: [], notes: [], bigNotice: null, panel: panelDefault() };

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
      localStorage.setItem(UI_KEY, JSON.stringify({ seed: S.seed, year: S.year, open: ui.openId, forced: ui.openForced, marks: ui.marks, notes: ui.notes, big: ui.bigNotice, panel: ui.panel }));
    } catch (e) { /* приватный режим */ }
  }
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
      return s && s.version === 15 ? s : null;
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
    // панель «Портфель» — как её оставили в этой партии
    const p = same && u.panel && typeof u.panel === 'object' ? u.panel : null;
    ui.panel = p ? { open: !!p.open, closed: p.closed && typeof p.closed === 'object' ? p.closed : {} } : panelDefault();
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
    ui.amount = ui.down = ui.loan = '';
    ui.setupOpen = false;
    ui.openId = null; ui.openForced = false; ui.marks = []; ui.notes = []; ui.bigNotice = null; ui.panel = panelDefault();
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
  function openModal(html, wide) {
    stopCountdown();
    modalCard.innerHTML = html;
    modalCard.classList.toggle('wide', !!wide);
    modal.classList.remove('hidden');
    modalCard.scrollTop = 0;
    const btn = modalCard.querySelector('.btn-primary:not([disabled]), button:not([disabled])');
    if (btn) btn.focus({ preventScroll: true });
  }
  function closeModal() { stopCountdown(); modal.classList.add('hidden'); modalCard.innerHTML = ''; }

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

  // «Капитал» — только итог; позиции и погашение — в панели «Портфель». Все суммы из Engine.portfolio
  function renderCapital(p) {
    return `
      <div class="card">
        <h2>Капитал ${q('netWorth')}</h2>
        <div class="big ${p.net < 0 ? 'neg' : ''}">${money(p.net)}</div>
        <div class="sub">в ценах твоей молодости: <b>${money(p.real)}</b> ${q('real')}</div>
        <div class="sub cap-line">${PT.assets} <b>${money(p.total)}</b> · ${PT.debts} <b class="${p.debt > 0 ? 'neg' : ''}">${p.debt > 0 ? money(-p.debt) : money(0)}</b></div>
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
    return `
      <div class="card">
        <h2>Жизнь ${q('happiness')}</h2>
        <div class="happy">
          <div class="happy-label"><span>Счастье</span><b>${h}</b></div>
          <div class="bar"><div class="bar-fill ${hCls}" style="width:${h}%"></div></div>
        </div>
        <div class="rows">
          ${row('💼 Зарплата' + self, `${mon(S.salary)}/мес`)}${family}
          ${row('🏠 Жильё', S.home ? 'своя квартира' : 'аренда')}
          ${S.car ? row('🚗 Машина', 'есть') : ''}
          ${row(`🩺 ДМС ${q('insurance')}`, S.insurance ? 'есть' : 'нет')}
          ${hv ? row(`🛡️ ${D.HEALTH_TEXT.lifeH} ${q('lifeInsurance')}`, hv.life.on ? 'есть' : 'нет') : ''}
        </div>
      </div>`;
  }

  // Переключатель семьи (карточка «Семья» и экран «Домохозяйство»)
  const famToggle = (act, items) => `<div class="fam-toggle">${items.map((x) =>
    `<button class="ls ${x.active ? 'active' : ''}" data-act="${act}" data-id="${x.id}" aria-pressed="${x.active}"${x.desc ? ` title="${esc(x.desc)}"` : ''}><b>${esc(x.name)}</b></button>`).join('')}</div>`;

  // Карточка «Семья» — только в полной семье; все суммы из движка (householdView)
  function renderFamily() {
    const hv = E.householdView(S);
    if (!hv) return '';
    const partner = hv.partner
      ? row(`💑 Партнёр${hv.partner.status ? ` <small>${hv.partner.status}</small>` : ''}`, `${mon(hv.partner.income)}/мес`)
      : row('💑 Партнёр', 'пока нет');
    const MT = D.MARRIAGE_TEXT;
    const mood = hv.mood ? row(`💞 ${MT.moodH}`, esc(hv.mood)) : '';
    const kids = hv.kids.map((k) => row(`👶 ${k.age} ${D.fmt.yearsWord(k.age)} <small>${esc(k.stage)}</small>`, `${mon(k.cost)}/мес`)).join('');
    const apart = hv.apart ? row(`👶 ${MT.apartH}`, esc(MT.apart(hv.apart))) : '';
    const nanny = hv.nanny ? row('🧑‍🍼 Няня', `${mon(hv.nanny)}/мес`) : '';
    const grown = hv.grown ? row('🧑 Взрослые дети', String(hv.grown)) : '';
    const flows = hv.flows.map((f) => row(esc(f.label), `${f.dir > 0 ? '+' : '−'}${mon(f.amount)}/мес`, f.dir > 0 ? 'inc' : 'exp')).join('');
    const PT = D.PARENTS_TEXT, pv = hv.parents;
    const parents = pv ? row(`👵 ${PT.rowH}${pv.far ? ` <small>${esc(PT.far)}</small>` : ''}`, esc(pv.text) + (hv.parentsCost ? ` · ${mon(hv.parentsCost)}/мес` : '')) : '';
    const parentHelp = parentHelpBlock(pv);
    return `
      <div class="card">
        <h2>Семья</h2>
        <div class="rows">${partner}${mood}${kids}${apart}${nanny}${grown}${parents}${flows}</div>
        <div class="fam-h">Траты на детей</div>
        ${famToggle('kidSpend', hv.spend)}
        <div class="fam-h">Планы на детей</div>
        ${famToggle('kidPlans', hv.plans)}
        ${parentHelp}
        <button class="btn fam-more" data-act="household">${D.HOUSEHOLD_TEXT.more}</button>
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

  // Окно сделки (срочный вклад или облигации) поверх панели «Портфель». Сроки, итог, лоты и кнопки — из Engine.dealView,
  // сумма — из поля «Сумма» панели. Выбор срока и продления — только в памяти интерфейса (deal), в сохранение не пишется.
  let deal = null;
  function showDeal(kind, keepScroll) {
    if (kind) deal = { kind, term: null, renew: true };
    if (!deal) return;
    const v = E.dealView(S, deal.kind, { amount: num(ui.amount), term: deal.term, renew: deal.renew });
    if (!v) return;
    deal.term = v.term;
    const top = keepScroll ? modalCard.scrollTop : 0;
    const terms = v.terms.map((t) => `<button class="ls ${t.active ? 'active' : ''}" data-modal="dealTerm" data-t="${t.term}" aria-pressed="${t.active}"><b>${esc(t.label)}</b></button>`).join('');
    const renew = v.renew ? `<div class="fam-toggle deal-renew">${[true, false].map((on) =>
      `<button class="ls ${v.renew.on === on ? 'active' : ''}" data-modal="dealRenew" data-on="${on}" aria-pressed="${v.renew.on === on}"><b>${esc(on ? FT.deal.renewOn : FT.deal.renewOff)}</b></button>`).join('')}</div>` : '';
    const lotBtn = (a) => `<button class="mini" data-modal="dealLot" data-act="${a.act}" data-id="${a.id}">${esc(a.label)}</button>`;
    const lots = v.lots.length ? v.lots.map((l) => `
        <div class="pf-row deal-lot">
          <span class="pf-name">${esc(l.text)}${l.note ? ` <small>${esc(l.note)}</small>` : ''}</span>
          ${l.actions.length ? `<span class="pf-acts">${l.actions.map(lotBtn).join('')}</span>` : ''}
        </div>`).join('') : `<div class="sub">${esc(v.noLots)}</div>`;
    openModal(`
      <div class="ev-icon">${v.icon}</div>
      <h2>${esc(v.title)} ${q(deal.kind === 'terms' ? 'termDeposit' : 'bonds')}</h2>
      <p class="sub">${esc(v.intro)}</p>
      ${v.liveText ? `<div class="sub">${esc(v.liveText)}</div>` : `
      <div class="fam-h">${esc(v.termH)}</div>
      <div class="fam-toggle deal-terms">${terms}</div>
      ${renew}
      <div class="sub">${esc(v.amountText)}</div>
      <div class="sub deal-preview"><b>${esc(v.preview)}</b></div>
      <button class="btn btn-primary btn-big" data-modal="dealOk" ${v.can ? '' : 'disabled'}>${esc(v.confirm)}</button>`}
      <div class="fam-h">${esc(v.lotsH)}</div>
      <div class="pf-rows deal-lots">${lots}</div>
      <button class="btn btn-big" data-modal="close">${esc(v.done)}</button>`, true);
    modalCard.querySelector('[data-modal="close"]').focus({ preventScroll: true });
    modalCard.scrollTop = top;
  }
  // Действие из окна сделки: движок, тост, сохранение, перерисовка экрана под окном и самого окна (панель остаётся как была)
  function dealAct(name, ...args) {
    doAct(name, ...args);
    showDeal(null, true);
  }

  function renderBudget() {
    const b = E.budget(S);
    const line = (label, v, sign) => v ? row(label, `${sign}${money(v)} <small>${mon(v)}/мес</small>`, sign === '+' ? 'inc' : 'exp') : '';
    return `
      <div class="card">
        <h2>Бюджет на этот год</h2>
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
          ${line(`Платежи по кредитам ${q('annuity')}`, b.loans, '−')}
        </div>
        <div class="total ${b.balance >= 0 ? 'pos' : 'neg'}">
          <span>Останется за год</span><b>${signed(b.balance)}</b>
        </div>
        ${b.income > 0 ? `<div class="sub">Норма сбережений: <b>${pct(Math.max(0, b.balance) / b.income, 0)}</b> дохода</div>` : ''}
      </div>`;
  }

  function renderLifestyle() {
    const cur = S.lifestyle;
    const btns = D.LIFESTYLES.map((ls, i) => {
      const keep = S.lifestyle; S.lifestyle = i;
      const b = E.budget(S); S.lifestyle = keep;
      const cost = b.living + (S.home ? 0 : b.housing);
      return `<button class="ls ${i === cur ? 'active' : ''}" data-act="lifestyle" data-i="${i}">
        <b>${ls.name}</b><span>${mon(cost)}/мес</span><small>${ls.desc}</small></button>`;
    }).join('');
    return `<div class="card"><h2>Уровень жизни ${q('lifestyle')}</h2><div class="ls-grid">${btns}</div></div>`;
  }

  // Панель «Портфель»: свёрнута — строка-сводка, раскрыта — поле суммы, повтор и группы.
  // Все числа и кнопки — из Engine.portfolio; здесь только вывод. На ленте (p.live) — только просмотр.
  const gainCls = (x) => (x > 0 ? 'pos' : x < 0 ? 'neg' : '');
  const gainText = (x) => `<b class="${gainCls(x)}">${signed(x)}</b>`;
  function renderPortfolio(p) {
    const open = ui.panel.open;
    // на ленте колонка inert: заголовки — без переключателей, панель как её оставили при планировании
    const toggle = (cls, act, id, expanded, body) => (p.live ? `<div class="${cls}">${body}</div>`
      : `<button class="${cls}" data-act="${act}"${id ? ` data-id="${id}"` : ''} aria-expanded="${expanded}">${body}</button>`);
    const head = `
        <div class="pf-top">
          ${toggle('pf-head', 'panel', null, open, `
            <span class="pf-title">💼 ${PT.title}</span>
            <span class="pf-sum">${money(p.total)}</span>
            <span class="pf-gains"><span>${PT.year} ${gainText(p.gainYear)}</span><span>${PT.all} ${gainText(p.gainAll)}</span></span>
            <i class="pf-arrow">${p.live ? '' : open ? '▴' : '▾'}</i>`)}
          ${p.live ? '' : q('cost')}
        </div>`;
    if (!open) return `<div class="card pf">${head}</div>`;
    const tools = p.live ? `<div class="sub">${esc(PT.live)}</div>` : `
        <label class="field">
          <span>${PT.amount}</span>
          <input id="amount" inputmode="numeric" autocomplete="off" placeholder="0" value="${esc(ui.amount)}">
        </label>
        <div class="chips">
          <button class="chip" data-act="fill" data-frac="0.25">25%</button>
          <button class="chip" data-act="fill" data-frac="0.5">50%</button>
          <button class="chip" data-act="fill" data-frac="1">все наличные</button>
          <button class="chip" data-act="fillCushion">до подушки</button>
        </div>
        <div class="pf-repeat">
          <span class="sub">${PT.cash}: <b>${money(p.cash)}</b></span>
          <button class="btn pf-rep" data-act="repeatPlan" ${p.repeat.can ? '' : 'disabled'}
            title="${esc(p.repeat.moves.length ? PT.repeatHint + ': ' + p.repeat.moves.map((x) => `${x.label} ${pct(x.share, 0)}`).join(', ') : PT.repeatNone)}">↻ ${PT.repeat}</button>
        </div>`;
    const btn = (a) => `<button class="mini" data-act="${a.act}"${a.id != null ? ` data-id="${a.id}"` : ''}${PT.hints[a.act] ? ` title="${esc(PT.hints[a.act])}"` : ''}>${esc(a.label)}</button>`;
    const line = (r) => r.empty ? `<div class="pf-row pf-empty"><span class="pf-name">${esc(r.name)}</span></div>` : `
          <div class="pf-row${r.value < 0 ? ' debt' : ''}">
            <span class="pf-name">${r.icon} ${esc(r.name)}${r.note ? ` <small>${esc(r.note)}</small>` : ''}${r.term && !p.live ? ' ' + q(r.term) : ''}</span>
            <span class="pf-val">${money(r.value)}</span>
            <span class="pf-gain">${r.gain != null ? gainText(r.gain) : ''}</span>
            ${r.actions.length ? `<span class="pf-acts">${r.actions.map(btn).join('')}</span>` : ''}
          </div>`;
    const groups = p.groups.map((g) => {
      const closed = !!ui.panel.closed[g.id];
      return `
        <div class="pf-group${closed ? ' closed' : ''}">
          ${toggle('pf-ghead', 'group', g.id, !closed, `<span>${esc(g.name)}</span><b class="${g.total < 0 ? 'neg' : ''}">${money(g.total)}</b><i>${p.live ? '' : closed ? '▾' : '▴'}</i>`)}
          ${closed ? '' : `<div class="pf-rows">${g.rows.map(line).join('')}</div>`}
        </div>`;
    }).join('');
    return `<div class="card pf open">${head}${tools}<div class="pf-groups">${groups}</div></div>`;
  }

  function renderDecisions() {
    const m = S.macro;
    const price = E.homePrice(S);
    const minDown = Math.ceil(price * C.minDown / 1000) * 1000;
    const maxLoan = E.maxConsumerLoan(S);
    const courseCost = Math.round(C.courseCost * S.priceIndex / 1000) * 1000;
    const home = S.home ? `
        <div class="decision">
          <div><b>🏠 Своя квартира</b><small>Стоит ${money(S.home.value)}. При продаже −3% на сделку, ипотека гасится.</small></div>
          <button class="btn" data-act="sellHome">Продать</button>
        </div>` : `
        <div class="decision col">
          <div><b>🏠 Купить квартиру ${q('mortgage')}</b><small>Цена ${money(price)}. Взнос от ${money(minDown)}, остальное — ипотека под ${pct(m.keyRate + C.mortgageSpread)} на ${C.mortgageYears} лет.</small></div>
          <div class="inline">
            <input id="down" inputmode="numeric" autocomplete="off" placeholder="Первый взнос" value="${esc(ui.down)}">
            <button class="chip" data-act="fillDown">мин.</button>
            <button class="btn" data-act="buyHome">Купить</button>
          </div>
          <small id="mortgage-est" class="est"></small>
        </div>`;
    return `
      <div class="card">
        <h2>Крупные решения</h2>
        ${home}
        <div class="decision col">
          <div><b>💳 Потребкредит</b><small>До ${money(maxLoan)} под ${pct(m.keyRate + C.consumerSpread)} на ${C.consumerYears} года.</small></div>
          <div class="inline">
            <input id="loan" inputmode="numeric" autocomplete="off" placeholder="Сумма кредита" value="${esc(ui.loan)}">
            <button class="btn" data-act="takeLoan">Взять</button>
          </div>
        </div>
        <div class="decision">
          <div><b>🎓 Обучение ${q('human')}</b><small>${money(courseCost)}. С шансом ${pct(C.courseChance, 0)} зарплата вырастет на ${pct(C.courseBoost, 0)}.</small></div>
          <button class="btn" data-act="course" ${S.cooldowns.course > 0 ? 'disabled' : ''}>${S.cooldowns.course > 0 ? `через ${S.cooldowns.course} г.` : 'Учиться'}</button>
        </div>
        <div class="decision">
          <div><b>🔎 Искать работу получше</b><small>Шанс ~${pct(C.jobChance, 0)} найти место с зарплатой выше.</small></div>
          <button class="btn" data-act="jobHunt" ${S.cooldowns.job > 0 ? 'disabled' : ''}>${S.cooldowns.job > 0 ? `через ${S.cooldowns.job} г.` : 'Искать'}</button>
        </div>
        <div class="decision">
          <div><b>🩺 ДМС</b><small>${money(E.dmsCost(S))} в год. Покрывает ${pct(C.insuranceCover, 0)} расходов на лечение.</small></div>
          <button class="btn ${S.insurance ? 'btn-on' : ''}" data-act="insurance">${S.insurance ? 'Включено ✓' : 'Оформить'}</button>
        </div>
        ${renderLifeInsurance()}
      </div>`;
  }

  // Страховка жизни — только в полной семье; взнос из движка (householdView.life)
  function renderLifeInsurance() {
    const hv = E.householdView(S);
    if (!hv) return '';
    const HT = D.HEALTH_TEXT;
    return `
        <div class="decision">
          <div><b>🛡️ ${HT.lifeH} ${q('lifeInsurance')}</b><small>${esc(HT.lifeDesc(hv.life.premium))}</small></div>
          <button class="btn ${hv.life.on ? 'btn-on' : ''}" data-act="lifeInsurance">${hv.life.on ? 'Включено ✓' : 'Оформить'}</button>
        </div>`;
  }

  function renderEconomy() {
    const m = S.macro, p = S.prevMacro;
    const R = m.regime && D.REGIMES[m.regime];
    const regime = R ? `<div class="regime ${R.tone}"><span>Режим ${q('regime')}</span><b>${esc(R.name)} · ${m.regimeYear}-й год</b></div>` : '';
    // курс доллара — с уровня «Вкладчик» в стране с валютой; текст и числа из Engine.fxView
    const fv = E.fxView(S);
    const fx = fv ? `<div class="regime fx"><span>${esc(fv.label)} ${q('fx')}</span><b>${esc(fv.rateText)}${fv.changeText ? ` <small>${esc(fv.changeText)}</small>` : ''}</b></div>` : '';
    // ставки фонда и облигаций — с уровня «Вкладчик»; текст из Engine.ratesView
    const rv = E.ratesView(S);
    const rates = rv ? `<div class="regime fx"><span>${esc(rv.label)} ${q('bonds')}</span><b>${esc(rv.text)}</b></div>` : '';
    // налог на доход от вложений и льгота — с «Вкладчика» в стране с налогом; текст из Engine.ratesView
    const tax = rv && rv.tax ? `<div class="regime fx"><span>${esc(rv.tax.label)} ${q('tax')}</span><b>${esc(rv.tax.text)}</b></div>` : '';
    return `
      <div class="card">
        <h2>Экономика ${m.crisis ? '<span class="tag bad">кризис</span>' : ''}</h2>
        ${regime}${fx}${rates}${tax}
        <div class="eco">
          <div><span>Ключевая ставка ${q('keyRate')}</span><b>${pct(m.keyRate)}</b></div>
          <div><span>Вклады</span><b>${pct(m.depositRate)}</b></div>
          <div><span>Ипотека</span><b>${pct(m.keyRate + C.mortgageSpread)}</b></div>
          <div><span>Кредитка</span><b>${pct(m.keyRate + C.cardSpread)}</b></div>
        </div>
        ${p ? `<div class="sub">Прошлый год:</div>
        <div class="eco">
          <div><span>Инфляция ${q('inflation')}</span><b>${pct(p.inflation)}</b></div>
          <div><span>Акции</span><b class="${(1 + p.stockShock) * (1 + p.stockReturn) - 1 >= 0 ? 'pos' : 'neg'}">${signed2((1 + p.stockShock) * (1 + p.stockReturn) - 1)}</b></div>
          <div><span>Недвижимость</span><b>${signed2(p.houseGrowth)}</b></div>
          <div><span>Цены с начала</span><b>×${S.priceIndex >= 100 ? Math.round(S.priceIndex).toLocaleString('ru-RU') : S.priceIndex.toFixed(2).replace('.', ',')}</b></div>
        </div>` : '<div class="sub">Доходность акций и инфляцию этого года ты узнаешь только в конце года — как в жизни.</div>'}
      </div>`;
  }
  const signed2 = (x) => (x > 0 ? '+' : '') + pct(x);

  function renderAdvisor() {
    const items = E.advice(S).map((a) => `<li class="adv ${a.type}">${esc(a.text)}</li>`).join('');
    return `<div class="card"><h2>Советник</h2><ul class="advice">${items}</ul></div>`;
  }

  function renderJournal() {
    // запись уведомления открывает его результат с уроком
    const items = S.log.slice(0, 14).map((l) => {
      const k = ui.notes.findIndex((n) => n.age === l.age && n.text === l.text);
      const text = k < 0 ? esc(l.text) : `<button class="log-link" data-act="notice" data-k="${k}" title="${esc(T.toastHint)}">${esc(l.text)}</button>`;
      return `<li class="log ${l.type}"><span>${l.age}</span>${text}</li>`;
    }).join('');
    return `<div class="card"><h2>Журнал</h2><ul class="journal">${items}</ul></div>`;
  }

  function renderGame() {
    const years = E.gameYears(S);
    const progress = ((S.year - 1) / years) * 100;
    const live = S.phase === 'live';
    const pf = E.portfolio(S);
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
      ${live ? `<div id="lane" class="lane">${renderLane()}</div>` : ''}
      <main class="grid ${live ? 'is-live' : ''}">
        <section class="col-left" ${live ? 'inert' : ''}>${renderCapital(pf)}${renderLife()}${renderFamily()}</section>
        <section class="col-mid" ${live ? 'inert' : ''}>
          ${renderBudget()}${renderLifestyle()}${renderPortfolio(pf)}${renderDecisions()}
          ${live ? `<div class="sub live-note">${esc(T.busy)}</div>` : `<button class="btn btn-primary btn-big" data-act="liveYear">${esc(T.live)}</button>`}
        </section>
        <section class="col-right">
          <div class="col-wrap" ${live ? 'inert' : ''}>${renderEconomy()}${renderAdvisor()}
          <div class="card"><h2>Капитал по годам <small>в ценах старта</small></h2><canvas id="chart" height="190"></canvas>
            <div class="legend"><span class="lg nw">капитал</span><span class="lg debt">долги</span></div></div></div>
          ${renderJournal()}
        </section>
      </main>`;
    drawChart($('#chart'), S.history, false);
    updateMortgageEstimate();
  }

  function render() {
    if (!S || ui.setupOpen) return renderStart();
    if (S.over) return renderFinal();
    renderGame();
  }

  function updateMortgageEstimate() {
    const el = $('#mortgage-est');
    if (!el || S.home) return;
    const price = E.homePrice(S), down = num(ui.down);
    if (!down) { el.textContent = ''; return; }
    if (down < price * C.minDown) { el.textContent = `Мало: нужно минимум ${money(price * C.minDown)}.`; return; }
    if (down >= price) { el.textContent = 'Покупка без ипотеки.'; return; }
    const pmt = E.annuity(price - down, S.macro.keyRate + C.mortgageSpread, C.mortgageYears);
    el.textContent = `Платёж ≈ ${money(pmt)} в год (${money(pmt / 12)}/мес), переплата ≈ ${money(pmt * C.mortgageYears - (price - down))}.`;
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
    const b = rep.budget, m = rep.macro;
    const stockTotal = (1 + m.stockShock) * (1 + m.stockReturn) - 1;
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
          ${rep.stockGain ? r(`Акции за год (${signed2(stockTotal)})`, signed(rep.stockGain), rep.stockGain >= 0 ? 'inc' : 'exp') : ''}
          ${rep.homeGain ? r('Квартира подорожала', signed(rep.homeGain), rep.homeGain >= 0 ? 'inc' : 'exp') : ''}
          ${rep.fxGain ? r('Валютный счёт по новому курсу', signed(rep.fxGain), rep.fxGain >= 0 ? 'inc' : 'exp') : ''}
          ${rep.fundInt ? r(FT.report.fund, '+' + money(rep.fundInt), 'inc') : ''}
          ${rep.termInt ? r(FT.report.terms, '+' + money(rep.termInt), 'inc') : ''}
          ${rep.coupons ? r(FT.report.coupons, '+' + money(rep.coupons), 'inc') : ''}
          ${rep.bondGain ? r(FT.report.bonds, signed(rep.bondGain), rep.bondGain >= 0 ? 'inc' : 'exp') : ''}
          ${rep.eventsMoney ? r(esc(T.recapLine), signed(rep.eventsMoney), rep.eventsMoney >= 0 ? 'inc' : 'exp') : ''}
          ${rep.cardInt ? r('Проценты по кредитке', '−' + money(rep.cardInt), 'exp danger') : ''}
          ${rep.tax && (rep.tax.total >= 1 || rep.tax.saved >= 1) ? r(`${esc(D.TAX_TEXT.report(rep.tax))}<br><small>${esc(D.TAX_TEXT.detail(rep.tax))}</small>`, '−' + money(rep.tax.total), 'exp') : ''}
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
          <div class="stat"><span>Капитал</span><b>${money(f.netWorth)}</b><small>в ценах старта: ${money(f.netWorthReal)}</small></div>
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
  function showGlossary(term) {
    const items = D.GLOSSARY.map((g) => `<div class="gl ${g.id === term ? 'hl' : ''}" id="gl-${g.id}"><b>${esc(g.term)}</b><p>${esc(g.text)}</p></div>`).join('');
    openModal(`<h2>Словарь</h2><div class="glossary">${items}</div><button class="btn btn-primary btn-big" data-modal="close">Закрыть</button>`, true);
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

  app.addEventListener('input', (e) => {
    if (e.target.id === 'amount') ui.amount = e.target.value;
    if (e.target.id === 'down') { ui.down = e.target.value; updateMortgageEstimate(); }
    if (e.target.id === 'loan') ui.loan = e.target.value;
  });

  app.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.id === 'amount') { e.preventDefault(); doAct('deposit', num(ui.amount)); }
  });

  app.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const act = b.dataset.act, amount = num(ui.amount);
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
      case 'fill': ui.amount = String(Math.floor(S.cash * +b.dataset.frac)); render(); break;
      case 'fillCushion': {
        // подушка — по вкладу и фонду ликвидности вместе (Engine.cushion)
        const c = E.cushion(S);
        ui.amount = String(c.gap);
        render(); toast({ ok: true, msg: `Подушка на 6 месяцев: ${money(c.target)}. ${c.where} не хватает ${money(c.need)}.` });
        break;
      }
      case 'fillDown': ui.down = String(Math.ceil(E.homePrice(S) * C.minDown / 1000) * 1000); render(); break;
      case 'deposit': case 'withdraw': case 'buyFx': case 'sellFx': case 'buyStocks': case 'sellStocks': case 'payCard':
      case 'buyFund': case 'sellFund':
        if (!amount) return toast({ ok: false, msg: 'Введи сумму в поле «Сумма»' });
        doAct(act, amount); break;
      // окно сделки поверх панели: срочный вклад или облигации
      case 'termDeal': showDeal('terms'); break;
      case 'bondDeal': showDeal('bonds'); break;
      case 'prepay':
        if (!amount) return toast({ ok: false, msg: 'Введи сумму в поле «Сумма» в «Портфеле»' });
        doAct('prepay', +b.dataset.id, amount); break;
      case 'repeatPlan': doAct('repeatPlan'); break;
      // переключатели панели «Портфель» — только UI-состояние, движок не вызывается
      case 'panel': ui.panel.open = !ui.panel.open; save(); render(); break;
      case 'group': ui.panel.closed[b.dataset.id] = !ui.panel.closed[b.dataset.id]; save(); render(); break;
      case 'takeLoan': {
        const a = num(ui.loan);
        if (!a) return toast({ ok: false, msg: 'Введи сумму кредита' });
        if (doAct('takeLoan', a).ok) { ui.loan = ''; render(); }
        break;
      }
      case 'buyHome': {
        const d = num(ui.down);
        if (!d) return toast({ ok: false, msg: 'Введи первый взнос' });
        if (doAct('buyHome', d).ok) { ui.down = ''; render(); }
        break;
      }
      case 'sellHome':
        if (confirm('Продать квартиру? Ты снова будешь снимать жильё.')) doAct('sellHome');
        break;
      case 'course': case 'jobHunt': case 'insurance': case 'lifeInsurance': doAct(act); break;
    }
  });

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
      // окно сделки: срок, продление, подтверждение, кнопки вкладов и выпусков
      case 'dealTerm': if (deal) { deal.term = +b.dataset.t; showDeal(null, true); } break;
      case 'dealRenew': if (deal) { deal.renew = b.dataset.on === 'true'; showDeal(null, true); } break;
      case 'dealOk': {
        const v = deal && E.dealView(S, deal.kind, { amount: num(ui.amount), term: deal.term, renew: deal.renew });
        if (v && v.can) dealAct(v.act, ...v.args);
        break;
      }
      case 'dealLot': dealAct(b.dataset.act, +b.dataset.id); break;
    }
  });

  // «Закрыть» у словаря и домохозяйства: если под ними было окно события, оно открывается снова
  function onClose() {
    if (S && !S.over && S.phase === 'news') showNextEvent();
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
