/* «Сорок лет» — интерфейс. Только отображение и обработка кликов; вся экономика в engine.js. */
(function () {
  'use strict';
  const E = window.Engine, D = window.GameData, C = D.CONFIG;
  const { money, pct } = D.fmt;
  const SAVE_KEY = 'forty-years-save-v6';

  let S = null;
  // setup — выбор на стартовом экране; setupOpen — стартовый экран открыт поверх партии
  const ui = { amount: '', down: '', loan: '', setup: null, setupOpen: false };

  const $ = (sel) => document.querySelector(sel);
  const app = $('#app'), modal = $('#modal'), modalCard = $('#modal-card'), toastEl = $('#toast');

  const esc = (str) => String(str).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const rich = (str) => esc(str).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  const num = (v) => parseInt(String(v).replace(/\D/g, ''), 10) || 0;
  const mon = (x) => money(x / 12);
  const signed = (x) => (x > 0 ? '+' : '') + money(x);
  const q = (term) => `<button class="q" data-act="glossary" data-term="${term}" title="Что это?">?</button>`;

  // ---------- Сохранение ----------
  function save() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) { /* приватный режим */ } }
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
      return s && s.version === 6 ? s : null;
    } catch (e) { return null; }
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
    ui.setupOpen = true;
    closeModal();
    render();
    window.scrollTo(0, 0);
  }
  function startNewGame() {
    S = E.newGame(undefined, ui.setup);
    ui.amount = ui.down = ui.loan = '';
    ui.setupOpen = false;
    save(); render();
    window.scrollTo(0, 0);
  }

  // ---------- Тост ----------
  let toastTimer = null;
  function toast(res) {
    if (!res || !res.msg) return;
    toastEl.textContent = res.msg;
    toastEl.className = 'toast ' + (res.ok ? 'ok' : 'fail');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2600);
  }

  // ---------- Модалки ----------
  function openModal(html, wide) {
    modalCard.innerHTML = html;
    modalCard.classList.toggle('wide', !!wide);
    modal.classList.remove('hidden');
    modalCard.scrollTop = 0;
    const btn = modalCard.querySelector('.btn-primary:not([disabled]), button:not([disabled])');
    if (btn) btn.focus({ preventScroll: true });
  }
  function closeModal() { modal.classList.add('hidden'); modalCard.innerHTML = ''; }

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

  function renderCapital() {
    const nw = E.netWorth(S);
    const m = S.macro;
    const loans = S.loans.map((l) => row(
      `${esc(l.name)} <small>${pct(l.rate)}, ${money(l.payment)}/год</small>`,
      '−' + money(l.balance), 'debt',
      `<button class="mini" data-act="prepay" data-id="${l.id}" title="Погасить досрочно суммой из поля «Сумма»">погасить</button>`)).join('');
    return `
      <div class="card">
        <h2>Капитал ${q('netWorth')}</h2>
        <div class="big ${nw < 0 ? 'neg' : ''}">${money(nw)}</div>
        <div class="sub">в ценах твоей молодости: <b>${money(nw / S.priceIndex)}</b> ${q('real')}</div>
        <div class="rows">
          ${row('💵 Наличные <small>0%</small>', money(S.cash))}
          ${row(`🏦 Вклад <small>${pct(m.depositRate)}</small> ${q('deposit')}`, money(S.deposit))}
          ${row(`📈 Акции <small>индекс</small> ${q('stocks')}`, money(S.stocks))}
          ${S.home ? row('🏠 Квартира', money(S.home.value)) : ''}
          ${loans}
          ${S.card > 0 ? row(`💳 Кредитка <small>${pct(m.keyRate + C.cardSpread)}</small> ${q('card')}`, '−' + money(S.card), 'debt danger') : ''}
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
    return `
      <div class="card">
        <h2>Семья</h2>
        <div class="rows">${partner}${mood}${kids}${apart}${nanny}${grown}${flows}</div>
        <div class="fam-h">Траты на детей</div>
        ${famToggle('kidSpend', hv.spend)}
        <div class="fam-h">Планы на детей</div>
        ${famToggle('kidPlans', hv.plans)}
        <button class="btn fam-more" data-act="household">${D.HOUSEHOLD_TEXT.more}</button>
      </div>`;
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
      <div class="ev-age">${[h.head.who, h.head.apart ? D.MARRIAGE_TEXT.apart(h.head.apart) : '', h.head.mood || '', `${h.head.age} ${D.fmt.yearsWord(h.head.age)}`].filter(Boolean).map(esc).join(' · ')}</div>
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
      </div>
      <button class="btn btn-primary btn-big" data-modal="close">${T.close}</button>`, true);
    // фокус на «Закрыть», а не на первом переключателе: иначе рамка фокуса похожа на выбранный вариант
    modalCard.querySelector('[data-modal="close"]').focus({ preventScroll: true });
    modalCard.scrollTop = top;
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
          ${line(`Жизнь (${D.LIFESTYLES[S.lifestyle].name.toLowerCase()})`, b.living, '−')}
          ${line(S.home ? 'Квартира (обслуживание)' : 'Аренда', b.housing, '−')}
          ${line('Дети', b.kids, '−')}
          ${(b.flowList || []).map((f) => line(esc(f.label), f.amount, f.dir > 0 ? '+' : '−')).join('')}
          ${line('Машина', b.car, '−')}
          ${line('ДМС', b.insurance, '−')}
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

  function renderMoney() {
    return `
      <div class="card">
        <h2>Деньги</h2>
        <label class="field">
          <span>Сумма, ₽</span>
          <input id="amount" inputmode="numeric" autocomplete="off" placeholder="0" value="${esc(ui.amount)}">
        </label>
        <div class="chips">
          <button class="chip" data-act="fill" data-frac="0.25">25%</button>
          <button class="chip" data-act="fill" data-frac="0.5">50%</button>
          <button class="chip" data-act="fill" data-frac="1">все наличные</button>
          <button class="chip" data-act="fillCushion">до подушки</button>
        </div>
        <div class="sub">Наличных: <b>${money(S.cash)}</b></div>
        <div class="ops">
          <button class="btn" data-act="deposit">→ На вклад</button>
          <button class="btn" data-act="withdraw">← Снять со вклада</button>
          <button class="btn" data-act="buyStocks">→ Купить акции</button>
          <button class="btn" data-act="sellStocks">← Продать акции</button>
          ${S.card > 0 ? '<button class="btn btn-danger wide" data-act="payCard">Погасить кредитку</button>' : ''}
        </div>
      </div>`;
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
          <div><b>🩺 ДМС</b><small>${money(C.insuranceCost * S.priceIndex)} в год. Покрывает ${pct(C.insuranceCover, 0)} расходов на лечение.</small></div>
          <button class="btn ${S.insurance ? 'btn-on' : ''}" data-act="insurance">${S.insurance ? 'Включено ✓' : 'Оформить'}</button>
        </div>
      </div>`;
  }

  function renderEconomy() {
    const m = S.macro, p = S.prevMacro;
    const R = m.regime && D.REGIMES[m.regime];
    const regime = R ? `<div class="regime ${R.tone}"><span>Режим ${q('regime')}</span><b>${esc(R.name)} · ${m.regimeYear}-й год</b></div>` : '';
    return `
      <div class="card">
        <h2>Экономика ${m.crisis ? '<span class="tag bad">кризис</span>' : ''}</h2>
        ${regime}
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
    const items = S.log.slice(0, 14).map((l) => `<li class="log ${l.type}"><span>${l.age}</span>${esc(l.text)}</li>`).join('');
    return `<div class="card"><h2>Журнал</h2><ul class="journal">${items}</ul></div>`;
  }

  function renderGame() {
    const years = E.gameYears(S);
    const progress = ((S.year - 1) / years) * 100;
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
      <main class="grid">
        <section class="col-left">${renderCapital()}${renderLife()}${renderFamily()}</section>
        <section class="col-mid">
          ${renderBudget()}${renderLifestyle()}${renderMoney()}${renderDecisions()}
          <button class="btn btn-primary btn-big" data-act="endYear">Прожить год →</button>
        </section>
        <section class="col-right">
          ${renderEconomy()}${renderAdvisor()}
          <div class="card"><h2>Капитал по годам <small>в ценах старта</small></h2><canvas id="chart" height="190"></canvas>
            <div class="legend"><span class="lg nw">капитал</span><span class="lg debt">долги</span></div></div>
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
  function showNextEvent() {
    const ev = E.currentEvent(S);
    if (!ev) { closeModal(); return; }
    const choices = ev.choices.map((c, i) => `
      <button class="choice" data-modal="choose" data-i="${i}" ${c.disabled ? 'disabled' : ''}>
        <b>${esc(c.label)}</b>${c.note ? `<small>${esc(c.note)}</small>` : ''}
      </button>`).join('');
    openModal(`
      <div class="ev-icon">${ev.icon}</div>
      <div class="ev-age">Тебе ${S.age}</div>
      <h2>${esc(ev.title)}</h2>
      <p>${rich(ev.text)}</p>
      <div class="choices">${choices}</div>`);
  }

  function showEventResult(r) {
    openModal(`
      <div class="ev-icon">${r.icon || '•'}</div>
      <h2>${esc(r.title)}</h2>
      <p>${rich(r.result)}</p>
      <div class="lesson"><div class="lesson-h">📘 Урок</div>${rich(r.lesson)}</div>
      <button class="btn btn-primary btn-big" data-modal="next">Дальше</button>`);
  }

  // ---------- Итоги года ----------
  function showYearReport(rep) {
    const b = rep.budget, m = rep.macro;
    const stockTotal = (1 + m.stockShock) * (1 + m.stockReturn) - 1;
    const r = (label, v, cls) => `<div class="row ${cls || ''}"><span class="row-label">${label}</span><span class="row-value">${v}</span></div>`;
    const notes = rep.notes.map((n) => `<li>${esc(n)}</li>`).join('');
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
          ${rep.cardInt ? r('Проценты по кредитке', '−' + money(rep.cardInt), 'exp danger') : ''}
        </div>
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
        S = s; ui.setupOpen = false;
        render(); window.scrollTo(0, 0);
        if (S.pending.length) showNextEvent();
        break;
      }
      case 'restart': openSetup(); break;
      case 'pick':
        if (has(ui.setup, b.dataset.group)) { ui.setup[b.dataset.group] = b.dataset.id; render(); }
        break;
      case 'glossary': showGlossary(b.dataset.term); break;
      case 'lifestyle': doAct('lifestyle', +b.dataset.i); break;
      case 'kidSpend': case 'kidPlans': doAct(act, b.dataset.id); break;
      case 'household': showHousehold(); break;
      case 'fill': ui.amount = String(Math.floor(S.cash * +b.dataset.frac)); render(); break;
      case 'fillCushion': {
        const bud = E.budget(S), target = Math.round((bud.expenses + bud.loans) / 2);
        ui.amount = String(Math.max(0, Math.min(S.cash, target - S.deposit)));
        render(); toast({ ok: true, msg: `Подушка на 6 месяцев: ${money(target)}. На вклад не хватает ${money(Math.max(0, target - S.deposit))}.` });
        break;
      }
      case 'fillDown': ui.down = String(Math.ceil(E.homePrice(S) * C.minDown / 1000) * 1000); render(); break;
      case 'deposit': case 'withdraw': case 'buyStocks': case 'sellStocks': case 'payCard':
        if (!amount) return toast({ ok: false, msg: 'Введи сумму в поле «Сумма»' });
        doAct(act, amount); break;
      case 'prepay':
        if (!amount) return toast({ ok: false, msg: 'Введи сумму в поле «Сумма» (раздел «Деньги»)' });
        doAct('prepay', +b.dataset.id, amount); break;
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
      case 'course': case 'jobHunt': case 'insurance': doAct(act); break;
      case 'endYear': {
        const b2 = E.budget(S);
        if (b2.balance < 0 && S.cash + S.deposit < -b2.balance &&
            !confirm(`Расходы больше доходов на ${money(-b2.balance)}, и сбережений не хватит — разница уйдёт в долг по кредитке. Продолжить?`)) return;
        const rep = E.endYear(S);
        if (!rep) return;
        save();
        if (!S.over) render();
        showYearReport(rep);
        break;
      }
    }
  });

  modal.addEventListener('click', (e) => {
    const b = e.target.closest('[data-modal]');
    if (!b) {
      if (e.target === modal && !S.pending.length && !modal.querySelector('[data-modal="afterReport"]')) closeModal();
      return;
    }
    if (b.disabled) return;
    switch (b.dataset.modal) {
      case 'choose': {
        const r = E.resolveEvent(S, +b.dataset.i);
        if (!r) return;
        save(); render(); showEventResult(r);
        break;
      }
      case 'next': showNextEvent(); break;
      case 'afterReport':
        if (S.over) { renderFinal(); window.scrollTo(0, 0); }
        else showNextEvent();
        break;
      case 'close':
        if (S && !S.over && S.pending.length) showNextEvent(); else closeModal();
        break;
    }
  });

  // Переключатели семьи на экране «Домохозяйство»: окно вне #app, поэтому свой обработчик только для двух действий
  modal.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act="kidSpend"], [data-act="kidPlans"]');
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
    if (e.key === 'Escape' && !modal.classList.contains('hidden') && modal.querySelector('[data-modal="close"]')) closeModal();
  });

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (S) drawChart($('#chart'), S.history, S.over); }, 150);
  });

  // ---------- Старт ----------
  renderStart();
})();
