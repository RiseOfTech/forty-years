/* «Сорок лет» — движок. Состояние и расчёты, без DOM.
   Работает в браузере (window.Engine) и в Node (module.exports). */
(function (root) {
  'use strict';
  if (!root.GameData && typeof require === 'function') require('./data.js');
  const D = root.GameData;
  const C = D.CONFIG;
  const { money, pct, yearsWord } = D.fmt;

  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const round = (x) => Math.round(x);

  // ---------- Случайность (детерминированная, mulberry32) ----------
  function rand(s) {
    s.rng = (s.rng + 0x6D2B79F5) | 0;
    let t = s.rng;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function randn(s) {
    let u = 0;
    while (u === 0) u = rand(s);
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand(s));
  }
  // Отдельный поток для месяцев событий: от сида, года и номера k, основной RNG (s.rng) не трогает
  function monthRand(s, k) {
    const t0 = { rng: (s.seed ^ Math.imul(s.year, 0x9E3779B1 | 0) ^ k) | 0 };
    return rand(t0);
  }
  // Отдельный поток для курса валюты: от сида, года и номера броска k (0 — прыжок, 1–2 — мировая инфляция, 3–4 — отклонение).
  // Константы другие, чем у monthRand, чтобы потоки не совпадали; основной RNG не трогается.
  function fxRand(s, k) {
    const t0 = { rng: (s.seed ^ Math.imul(s.year, 0x85EBCA6B | 0) ^ Math.imul(k + 1, 0xC2B2AE35 | 0)) | 0 };
    return rand(t0);
  }
  const fxRandn = (s, k) => { const u = Math.max(1e-12, fxRand(s, k)); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * fxRand(s, k + 1)); };
  // Отдельный поток мирового рынка (зарубежный брокер): от сида, года и номера броска k (0 — кризис, 1 — глубина обвала,
  // 2–3 — доходность года). Константы другие, чем у monthRand и fxRand; основной RNG и поток курса не трогаются.
  function worldRand(s, k) {
    const t0 = { rng: (s.seed ^ Math.imul(s.year, 0x27D4EB2F | 0) ^ Math.imul(k + 1, 0x165667B1 | 0)) | 0 };
    return rand(t0);
  }
  const worldRandn = (s, k) => { const u = Math.max(1e-12, worldRand(s, k)); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * worldRand(s, k + 1)); };
  // Отдельный поток компаний местного рынка (add-single-stocks): от сида, года и номера броска k = 16 · место + n
  // (n: 0 — беда, 1 — длина беды, 2 — исход, 3–4 — шум года, 5 — ложная тревога, 6 — текст сигнала, 7 — просадка,
  // 8 — срок до новой компании, 9 — долг, 10 — качество, 11 — название, 12 — отскок). Константы другие, чем у monthRand,
  // fxRand и worldRand; основной RNG и другие потоки не трогаются. Чистая функция: порядок бросков не важен.
  function firmRand(s, k) {
    const t0 = { rng: (s.seed ^ Math.imul(s.year, 0x2C1B3C6D | 0) ^ Math.imul(k + 1, 0x297A2D39 | 0)) | 0 };
    return rand(t0);
  }
  const firmRandn = (s, k) => { const u = Math.max(1e-12, firmRand(s, k)); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * firmRand(s, k + 1)); };
  // Мировая инфляция года — общая для курса и мирового рынка: бросок k = 1 потока курса (чистая функция от сида и года)
  const worldInfOf = (s) => { const X = C.fx; return clamp(X.worldInf + fxRandn(s, 1) * X.worldInfSd, X.worldInfMin, X.worldInfMax); };

  // ---------- Финансовые формулы ----------
  function annuity(principal, rate, years) {
    if (rate === 0) return principal / years;
    return principal * rate / (1 - Math.pow(1 + rate, -years));
  }

  // ---------- Новая игра ----------
  const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const countryOf = (s) => D.COUNTRIES[s.country] || D.COUNTRIES.classic;
  const difficultyById = (id) => D.DIFFICULTIES.find((d) => d.id === id);
  const levelOf = (s) => (difficultyById(s.difficulty) || D.DIFFICULTIES[0]).level;
  const levelName = (level) => (D.DIFFICULTIES.find((d) => d.level === level) || {}).name || String(level);
  // Число ходов партии: от возраста старта до пенсии
  const gameYears = (s) => s.endAge - s.startAge;
  // Режим семьи страны: 'full' — домохозяйство, 'v1' — свадьба и дети как в первой версии
  const familyFull = (s) => countryOf(s).family === 'full';
  const F = C.family;
  const FP = F.parents;
  const SAND = FP.sandwich;
  // Налог и социалка страны: нет блока — нет поведения (в «Обычной» — константы v1)
  const taxOf = (s) => countryOf(s).tax || null;
  const socialOf = (s) => countryOf(s).social || null;

  // opts: { country, start, difficulty }; неизвестное или недоступное — значение по умолчанию
  function newGame(seed, opts) {
    if (seed == null) seed = (Math.random() * 2147483647) | 0;
    opts = opts || {};
    const countryId = has(D.COUNTRIES, opts.country) ? opts.country : 'classic';
    const start = has(D.STARTS, opts.start) ? D.STARTS[opts.start] : D.STARTS.graduate;
    const diff = D.DIFFICULTIES.find((d) => d.id === opts.difficulty && d.available) || D.DIFFICULTIES[0];
    const s = {
      version: 18, seed, rng: seed, country: countryId, start: start.id, difficulty: diff.id, regime: null,
      year: 1, age: start.ages[0], startAge: start.ages[0], endAge: C.endAge, over: false,
      cash: C.startCash, deposit: 0, stocks: 0,
      // фиксированный доход («Вкладчик»): фонд ликвидности (₽), срочные вклады { id, term, rate, base, value, cost, ends, renew }
      // и выпуски облигаций { id, term, coupon, face, value, cost, ends }; ends — год последней выплаты
      fund: 0, terms: [], bonds: [], nextLotId: 1,
      // цена покупки вклада и акций (средняя цена); прибыль за год — рынок с прошлого хода (проценты, доходность, рост квартиры, обвал)
      cost: { deposit: 0, stocks: 0, fx: 0, fund: 0, abroad: 0 }, gains: { year: 0 },
      // средний год покупки индекса и валюты (взвешенный по сумме покупок); null — позиции нет. Для льготы за долгое владение
      held: { stocks: null, fx: null },
      // налог на доход от вложений: счётчики года { income, short, long } в стране с налогом, иначе null (см. taxYear)
      tax: null,
      // пособие по безработице этого года (текущие цены); обнуляется в начале года
      benefit: 0,
      // курс твёрдой валюты (₽ за 1 $), реальное отклонение (лог), доллары на счёте, курс прошлого хода; null — в стране нет валюты
      fx: null,
      // зарубежный брокер: доллары в зарубежном индексе; мировой рынок — номинальная доходность $ прошлого года, кризис этого года,
      // годы отскока, год последнего кризиса. Оба null — в стране нет брокера (на любом уровне, иначе ведутся всегда)
      abroad: null, world: null,
      // компании местного рынка (страны с режимами, любой уровень; null в «Обычной»): места по порядку отраслей
      // { id, slot, sector, name, debt, quality, listed, state: 'ok' | 'trouble' | 'gone', left, signal, signalled, ret, relist };
      // позиции игрока по id компании { value, cost, held } (с «Инвестора»); nextFirmId — id следующей компании
      firms: null, shares: {}, nextFirmId: 1,
      // переводы хода из наличных ({ act, share }) для «Как в прошлом году»; lastPlan — переводы прошлого хода
      plan: { moves: [], repeated: false }, lastPlan: [],
      salary: C.startSalary, employed: 1, partner: null, kids: [], car: false,
      lifestyle: 1, prevLifestyle: 1, lifestyleBoost: 0,
      home: null, rentMult: 1, loans: [], card: 0, insurance: false, nextLoanId: 1,
      happiness: 60, priceIndex: 1, houseIndex: 1,
      macro: null, prevMacro: null, rebound: 0, reboundBonus: 0, lastCrisis: -10,
      cooldowns: { course: 0, job: 0 }, courseBoost: 0,
      used: [], lastEvent: null, flags: {}, extraIncome: 0,
      pending: [], params: {},
      // фаза хода ('news' | 'plan' | 'live'), месяц бегунка ленты, месяц и срок ответа событий ленты { id: { month, due } }
      phase: 'plan', cursor: 1, when: {},
      // долг по кредитке, взятый на ленте в этом году: сумма и сумма × (12 − месяц) / 12 (для процентов за оставшиеся месяцы)
      laneDebt: { card: 0, part: 0 },
      // решённые события года по порядку { id, icon, title, choice, month, money, paid, result, lesson, big }; очищается в startYear
      yearEvents: [],
      stats: { cardYears: 0, cardRateSum: 0, panicSold: 0, scams: 0, interestPaid: 0, interestEarned: 0, investGain: 0, happinessSum: 0, maxCard: 0,
        regimeYears: {}, realDeposit: 1, realStock: 1,
        // валюта (в ценах старта): куплено и продано, число прыжков курса, курс на старте — для урока и balance-sim
        fxBought: 0, fxSold: 0, fxJumps: 0, fxRate0: C.fx.startRate,
        // фиксированный доход (в ценах старта): купоны, результат продаж облигаций до погашения, проценты срочных вкладов,
        // сгоревшие проценты, вложено в срочные вклады и облигации — для урока и balance-sim
        couponsGot: 0, bondSold: 0, termInterest: 0, termLost: 0, fixedBought: 0,
        // налоги и социалка (в ценах старта): уплачено всего, с процентов и купонов, с продаж, сберегла льгота; пособия
        taxPaid: 0, taxIncome: 0, taxSales: 0, taxSaved: 0, benefitGot: 0,
        // зарубежный брокер (в ценах старта): переведено, выведено, комиссии и спред, налог по декларации;
        // рост мирового индекса в реальных ₽ и в реальных $, число мировых кризисов — для урока и balance-sim
        abroadBought: 0, abroadSold: 0, abroadFees: 0, taxDecl: 0, realAbroad: 1, worldX: 1, worldCrises: 0,
        // ограничения на деньги за рубежом (add-isolation-regime): входов в изоляцию, заморозок с непустой позицией;
        // заморожено временно и навсегда, разморожено — в ценах старта (по стоимости вывода в момент события)
        isolations: 0, freezes: 0, frozenTemp: 0, frozenLost: 0, unfrozen: 0,
        // компании (add-single-stocks): рынок — бед, банкротств, сигналов, ложных тревог, банкротств без сигнала (на любом уровне);
        // игрок — куплено, продано, потеряно в банкротствах, дивиденды (в ценах старта), банкротств и сигналов по своим, продаж по сигналу
        firmTroubles: 0, firmBusts: 0, firmSignals: 0, firmFalse: 0, bustNoSignal: 0,
        sharesBought: 0, sharesSold: 0, sharesLost: 0, sharesDiv: 0, bustsHeld: 0, signalsHeld: 0, signalSales: 0, signalSalesFalse: 0 },
      twin: 0, history: [], log: [], final: null,
    };
    const K = countryOf(s);
    // счётчики года: div и abroad — дивиденды и прибыль продаж у зарубежного брокера (декларация)
    if (K.tax) s.tax = { income: 0, short: 0, long: 0, div: 0, abroad: 0 };
    // валюта — только в стране с блоком fx; случайные числа курса — из отдельного потока (fxRand)
    if (K.fx) s.fx = { rate: C.fx.startRate, dev: 0, units: 0, last: null };
    // брокер — только в стране с валютой и блоком broker; мировой рынок — из отдельного потока (worldRand)
    if (K.fx && K.broker) {
      // usd — свободные доллары; temp — временно заморожены до начала года until; lost — заморожены навсегда (capital-controls)
      s.abroad = { usd: 0, temp: 0, lost: 0, until: 0 };
      s.world = { last: null, crisis: false, rebound: 0, lastCrisis: -10 };
    }
    // компании — только в стране с режимами (на любом уровне); скрытые параметры — из потока firmRand
    if (!K.classic) s.firms = C.firms.order.map((sector, slot) => newFirm(s, slot, sector));
    // домохозяйство и статистика детей — только в полной семье; в «Обычной» форма как в v1, кроме детей-объектов
    if (K.family === 'full') {
      // брак: marriages — номер последнего брака, exes — бывшие партнёры (для алиментов), heavyUntil — кулдаун тяжёлых ударов,
      // divorces — для итогов, split — план опеки года развода
      s.household = { kidSpend: 'good', kidPlans: 'notNow', flows: [], suitor: null,
        marriages: 0, exes: [], heavyUntil: 0, divorces: [], split: null };
      Object.assign(s.stats, { kidSpent: 0, kidSpentEarly: 0, kidEarlyIndex: 0, kidLostIncome: 0, alimonyPaid: 0, alimonyGot: 0,
        // родители (в ценах старта): траты, доход, потерянный в уходе, траты и доход семьи в 45–55 лет, возраст начала ухода
        parentSpent: 0, parentLost: 0, sandParents: 0, sandKids: 0, sandIncome: 0, careAge: null });
      // здоровье семьи: страховка жизни, инвалидность игрока, история болезней и утрат (в ценах старта), год последнего диагноза
      s.health = { life: false, disabled: false, ill: [], losses: [], illYear: 0 };
    } else { s.household = null; s.health = null; }
    s.parents = null;
    // первый режим — только в стране с режимами: в «Обычной» RNG тратится ровно как в v1
    if (!K.classic) {
      const id = pickWeighted(s, K.start);
      s.regime = { id, year: 0, left: regimeDuration(s, K, id) };
    }
    // стартовый пакет сценария; у «Выпускника» крючков нет, и RNG тратится как в v1
    if (start.init) start.init(s, api(s));
    // родители — только в полной семье, после стартового пакета (бросок возраста «Наследника» остаётся первым):
    // разница возраста одним rand, достаток одним rand (у сценария с достатком — без броска)
    if (K.family === 'full') {
      const gap = FP.gap[0] + Math.floor(FP.gap[1] * rand(s));
      const wealth = start.parents || pickWeighted(s, FP.wealth);
      s.parents = { gap, wealth, state: 'well', peak: 'well', near: true, help: 'none', care: null, sibling: false, gift: false, goneAge: null, inherit: 0 };
    }
    s.startAge = s.age;
    log(s, start.intro(s), 'info');
    s.history.push(snapshot(s));
    startYear(s);
    if (start.finish) {
      start.finish(s, api(s));
      s.history[0] = snapshot(s);
    }
    // двойник сценария со стартовым пакетом начинает с тем же капиталом (у «Должника» он отрицательный — с нуля)
    if (start.init) {
      s.twin = Math.max(0, netWorth(s));
      s.history[0] = snapshot(s);
    }
    return s;
  }

  function log(s, text, type) {
    s.log.unshift({ age: s.age, text, type: type || 'info' });
    if (s.log.length > 80) s.log.length = 80;
  }

  // ---------- Показатели ----------
  const consumerDebt = (s) => s.card + s.loans.filter((l) => l.kind !== 'mortgage').reduce((a, l) => a + l.balance, 0);
  const totalDebt = (s) => s.card + s.loans.reduce((a, l) => a + l.balance, 0);
  // Валютный счёт: спред страны, курс продажи (банк покупает $) и покупки, стоимость в рублях по курсу продажи
  const fxSpread = (s) => countryOf(s).fx.spread;
  const fxBid = (s) => s.fx.rate * (1 - fxSpread(s) / 2);
  const fxAsk = (s) => s.fx.rate * (1 + fxSpread(s) / 2);
  const fxValue = (s) => (s.fx ? round(s.fx.units * fxBid(s)) : 0);
  // Зарубежный индекс: комиссия перевода страны; стоимость — сумма вывода всего (курс продажи и комиссия обратного перевода вычтены)
  const brokerFee = (s) => countryOf(s).broker.fee;
  // Доллары позиции: свободные + временно замороженные + замороженные навсегда (capital-controls)
  const abroadUsd = (A) => A.usd + A.temp + A.lost;
  const usdValue = (s, usd) => round(usd * fxBid(s) * (1 - brokerFee(s)));
  // стоимость всей позиции (капитал, прибыль, переоценка), свободной части (продажа, нехватка) и замороженного навсегда (финал)
  const abroadValue = (s) => (s.abroad ? usdValue(s, abroadUsd(s.abroad)) : 0);
  const abroadFree = (s) => (s.abroad ? usdValue(s, s.abroad.usd) : 0);
  const abroadLost = (s) => (s.abroad ? usdValue(s, s.abroad.lost) : 0);
  // Все части позиции меняются рынком одинаково (обвал, доходность, дивиденды замороженной части)
  function scaleAbroad(A, f) { A.usd *= f; A.temp *= f; A.lost *= f; }
  // Переводы к брокеру открыты: режим не входит в закрытые режимы страны (изоляция, валютный контроль)
  const brokerOpen = (s) => !(countryOf(s).broker.closed || []).includes(s.regime && s.regime.id);
  // Причина закрытия ('isolation' | 'control') — для текстов и словаря
  const brokerWhy = (s) => countryOf(s).broker.why || 'isolation';
  // Срочные вклады и облигации — списки лотов: сумма стоимостей и цен покупки
  const lotsValue = (list) => list.reduce((a, l) => a + l.value, 0);
  const lotsCost = (list) => list.reduce((a, l) => a + l.cost, 0);
  // Позиции с ценой покупки: вклад, фонд ликвидности, акции и (в стране с валютой) валютный счёт; срочные вклады и облигации — лоты
  const posKey = (s, k) => k === 'deposit' || k === 'stocks' || k === 'fund' || (k === 'fx' && !!s.fx) || (k === 'abroad' && !!s.abroad);
  const lotKey = (k) => k === 'terms' || k === 'bonds';
  const posValue = (s, k) => (k === 'fx' ? fxValue(s) : k === 'abroad' ? abroadValue(s) : lotKey(k) ? lotsValue(s[k]) : s[k]);
  // на «Новичке» фонд и лоты пусты, без брокера зарубежный индекс 0: слагаемые — нули, и суммы бит-в-бит как раньше
  // Акции компаний: сумма стоимостей позиций (без позиций и в «Обычной» — 0)
  const sharesValue = (s) => Object.keys(s.shares).reduce((a, id) => a + s.shares[id].value, 0);
  const sharesCost = (s) => Object.keys(s.shares).reduce((a, id) => a + s.shares[id].cost, 0);
  const assets = (s) => s.cash + s.fund + s.deposit + lotsValue(s.terms) + lotsValue(s.bonds) + fxValue(s) + s.stocks + sharesValue(s) + abroadValue(s) + (s.home ? s.home.value : 0);
  // Ликвидность для подушки (счастье, предупреждение перед долгом): наличные, фонд, вклад, валюта — без срочных вкладов и облигаций
  const liquidity = (s) => s.cash + s.fund + s.deposit + fxValue(s);
  const netWorth = (s) => assets(s) - totalDebt(s);
  // Снимок счетов и долгов (для «чем заплачено» у событий): те же слагаемые, что в assets и totalDebt
  const wallet = (s) => ({ cash: s.cash, fund: s.fund, deposit: s.deposit, fx: fxValue(s), terms: lotsValue(s.terms), bonds: lotsValue(s.bonds),
    stocks: s.stocks, shares: sharesValue(s), abroad: abroadValue(s), home: s.home ? s.home.value : 0, card: s.card, loans: s.loans.reduce((a, l) => a + l.balance, 0) });
  // Разница снимков: только ненулевые ключи, до рубля
  function walletDiff(a, b) {
    const out = {};
    Object.keys(a).forEach((k) => { const d = Math.round(b[k] - a[k]); if (d) out[k] = d; });
    return out;
  }
  const kidAge = (s, k) => s.year - k.born;
  const activeKids = (s) => s.kids.filter((k) => kidAge(s, k) < C.kidYears).length;
  const homePrice = (s) => round(C.apartmentPrice * s.houseIndex / 1000) * 1000;

  function snapshot(s) {
    return {
      age: s.age,
      nw: netWorth(s) / s.priceIndex,
      debt: totalDebt(s) / s.priceIndex,
      happiness: s.happiness,
      twin: s.twin / s.priceIndex,
    };
  }

  // ---------- Семья (режим 'full') ----------
  // Уход за иждивенцами: занятость и множитель карьеры каждого взрослого, расход на оплачиваемый уход (в ценах старта).
  // Для взрослого берётся самое сильное снижение по всем иждивенцам, без перемножения.
  // Иждивенцы — дети до careYears и родители, которым нужен уход своими силами (у того, кто ухаживает, — пометка parents).
  // opts.kids — только дети (доход, потерянный в декрете, и пометка декрета).
  const NO_CARE = { self: { emp: 1, career: 1 }, partner: { emp: 1, career: 1 }, nanny: 0 };
  function care(s, opts) {
    if (!familyFull(s)) return NO_CARE;
    const r = { self: { emp: 1, career: 1 }, partner: { emp: 1, career: 1 }, nanny: 0 };
    s.kids.forEach((k) => {
      const age = kidAge(s, k);
      // ребёнок у другого родителя времени игрока не требует
      if (age < 0 || age >= F.careYears || k.livesWith === 'other') return;
      const c = F.care[k.sitter] || F.care.partner;
      ['self', 'partner'].forEach((who) => {
        // нынешний партнёр не сидит с ребёнком из другого брака
        if (!c[who] || (who === 'partner' && (!s.partner || k.marriage !== s.partner.marriage))) return;
        r[who].emp = Math.min(r[who].emp, c[who].emp[age]);
        r[who].career = Math.min(r[who].career, c[who].career);
      });
      if (c.nanny) r.nanny += c.nanny;
    });
    const who = !(opts && opts.kids) ? parentCarer(s) : null;
    if (who) {
      const c = s.parents.sibling ? FP.sibling : FP.selfCare;
      r[who].emp = Math.min(r[who].emp, c.emp);
      r[who].career = Math.min(r[who].career, c.career);
      r[who].parents = true;
    }
    return r;
  }
  // Кто ухаживает за родителями своими силами: 'self' | 'partner' | null (уход партнёра — только при партнёре)
  function parentCarer(s) {
    const P = s.parents;
    if (!P || P.state !== 'care') return null;
    if (P.care === 'self') return 'self';
    if (P.care === 'partner' && s.partner) return 'partner';
    return null;
  }
  // Нужда родителей: по достатку × страны
  const parentNeed = (s) => FP.need[s.parents.wealth] * ((countryOf(s).parents || {}).need || 1);
  // Статья «Родители» за год в ценах старта: помощь в шаге help, сиделка или пансионат в шаге care (брат или сестра — дешевле)
  function parentCost(s) {
    const P = s.parents;
    if (!P) return 0;
    if (P.state === 'help') return (FP.help[P.help] || FP.help.none).amount * parentNeed(s);
    if (P.state === 'care') return (FP.cost[P.care] || 0) * parentNeed(s) * (P.sibling ? FP.sibling.cost : 1);
    return 0;
  }
  // Возраст родителей и шансы года: step — следующий шаг, sudden — сразу к утрате (из well и help)
  const parentAge = (s) => s.age + s.parents.gap;
  function parentChances(s) {
    const P = s.parents;
    if (!P || P.state === 'gone') return { step: 0, sudden: 0 };
    const A = parentAge(s);
    const hm = P.state === 'help' ? (FP.helpMult[P.help] || 1) : 1;
    let step = 0, sudden = 0;
    if (P.state === 'well' || P.state === 'help') sudden = (FP.sudden.base + FP.sudden.k * Math.max(0, A - FP.sudden.pivot)) * hm;
    if (P.state === 'well') step = Math.max(FP.wellStep.floor, FP.wellStep.k * (A - FP.wellStep.pivot));
    else if (P.state === 'help') step = Math.max(FP.helpStep.floor, FP.helpStep.k * (A - FP.helpStep.pivot)) * hm;
    else step = clamp(FP.careStep.base + FP.careStep.k * (A - FP.careStep.pivot), FP.careStep.min, FP.careStep.max) * (FP.careMult[P.care] || 1);
    return { step, sudden };
  }
  const spendOf = (s) => F.spend[s.household.kidSpend] || F.spend.good;
  const stageOf = (age) => F.stages.find((st) => age >= st.from && age <= st.to) || null;
  // Расход на ребёнка за год в ценах старта (без индекса цен); с adultAge — 0; у другого родителя — 0 в любом возрасте
  function kidCost(s, k) {
    const age = kidAge(s, k);
    if (age < 0 || age >= F.adultAge || k.livesWith === 'other') return 0;
    const mult = spendOf(s).mult;
    if (age >= 18) return (F.uniCare[k.uni || 'none'] || 0) * mult + (k.uni === 'paid' ? F.paidUni : 0);
    const st = stageOf(age);
    return st.care * mult + (st.from === 3 && k.kinder === 'private' ? F.privateKinder : 0);
  }
  function kidStageName(k, age) {
    if (age >= 18) return F.uniName[k.uni || 'none'];
    const st = stageOf(age);
    if (st.from === 3) return st.name + (k.kinder === 'private' ? ' (частный)' : '');
    return st.name;
  }
  // Потоки, которые действуют в текущем году
  const activeFlows = (s) => (s.household ? s.household.flows.filter((f) => s.year >= f.from && s.year <= f.to) : []);

  // ---------- Здоровье: страховки (режим 'full') ----------
  const H = F.health;
  const healthOf = (s) => countryOf(s).health || { mortality: 1, survivor: 0, borrowerInsurance: false };
  // Ставка страховки жизни по возрасту игрока: от rate[0] до rate[1] линейно между rateAges, за пределами — края
  function lifeRate(age) {
    const L = H.life, [a0, a1] = L.rateAges;
    return clamp(L.rate[0] + (age - a0) * (L.rate[1] - L.rate[0]) / (a1 - a0), L.rate[0], L.rate[1]);
  }
  // Взнос страховки жизни за год (текущие цены): ставка × (3 зарплаты партнёра + 1 зарплата игрока + 1 зарплата партнёра)
  function lifePremium(s) {
    if (!familyFull(s)) return 0;
    const L = H.life;
    const sum = L.disability * s.salary + (s.partner ? (L.death + L.disability) * s.partner.salary : 0);
    return round(lifeRate(s.age) * sum);
  }
  // Остаток застрахованных ипотек
  const insuredDebt = (s) => s.loans.reduce((a, l) => a + (l.insured ? l.balance : 0), 0);
  // Страховка заёмщика: в стране, где она навязана, ипотека страхуется при оформлении
  function insureLoan(s, l) {
    if (familyFull(s) && healthOf(s).borrowerInsurance) l.insured = true;
    return l;
  }

  // Цена ДМС за год (текущие цены): в стране с социалкой — с множителем цены страны, в «Обычной» — как в v1
  function dmsCost(s) {
    const soc = socialOf(s);
    return soc ? C.insuranceCost * soc.medicine.dms * s.priceIndex : C.insuranceCost * s.priceIndex;
  }
  // Бюджет текущего года (прогноз; тот же расчёт используется в endYear)
  function budget(s) {
    const PI = s.priceIndex;
    const ls = D.LIFESTYLES[s.lifestyle];
    const full = familyFull(s);
    const cr = full ? care(s) : NO_CARE;
    // в «Обычной» формулы и порядок операций как в v1
    const salary = full ? s.salary * s.employed * cr.self.emp : s.salary * s.employed;
    const partner = s.partner ? (full ? s.partner.salary * s.partner.employed * cr.partner.emp : s.partner.salary * s.partner.employed) : 0;
    const flows = full ? activeFlows(s) : [];
    const flowsIn = flows.filter((f) => f.dir > 0).reduce((a, f) => a + f.amount * PI, 0);
    const flowsOut = flows.filter((f) => f.dir < 0).reduce((a, f) => a + f.amount * PI, 0);
    const soc = socialOf(s);
    // пособие по безработице — только в стране с социалкой; в «Обычной» выражение дохода прежнее
    const income = soc ? salary + partner + s.extraIncome + flowsIn + s.benefit : salary + partner + s.extraIncome + flowsIn;
    const living = C.baseLiving * ls.mult * (s.partner ? C.partnerLivingMult : 1) * PI;
    const kids = full ? (s.kids.reduce((a, k) => a + kidCost(s, k), 0) + cr.nanny) * PI : activeKids(s) * C.kidCost * PI;
    const housing = s.home ? s.home.value * C.homeMaintenance : C.rent * ls.housing * s.rentMult * PI;
    const car = s.car ? C.carUpkeep * PI : 0;
    const insurance = s.insurance ? dmsCost(s) : 0;
    const loanPay = (l) => Math.min(l.payment, l.balance * (1 + l.rate));
    const loans = s.loans.reduce((a, l) => a + loanPay(l), 0);
    // платёж по ипотеке — часть loans, только для расшифровки (ни во что не складывается)
    const mortgage = s.loans.reduce((a, l) => a + (l.kind === 'mortgage' ? loanPay(l) : 0), 0);
    let expenses = living + kids + housing + car + insurance + flowsOut;
    // полная семья: страховка жизни (если включена) и страховка заёмщика; в «Обычной» ключей и слагаемых нет
    const life = full && s.health.life ? lifePremium(s) : 0;
    const borrower = full ? H.borrower * insuredDebt(s) : 0;
    // статья «Родители»: помощь или сиделка либо пансионат (см. parentCost)
    const parents = full ? parentCost(s) * PI : 0;
    if (full) expenses += life + borrower + parents;
    const r = { salary, partner, extra: s.extraIncome, income, living, kids, housing, car, insurance, loans, mortgage, expenses };
    if (full) Object.assign(r, { flowsIn, flowsOut, nanny: cr.nanny * PI, life, borrower, parents });
    if (soc) r.benefit = s.benefit;
    Object.keys(r).forEach((k) => (r[k] = round(r[k])));
    r.balance = r.income - r.expenses - r.loans;
    if (full) {
      // расшифровка: по ребёнку, который живёт с игроком (младше adultAge), и по потоку, суммы в текущих ценах
      r.kidList = s.kids.map((k, i) => ({ i, age: kidAge(s, k), stage: kidStageName(k, kidAge(s, k)), cost: round(kidCost(s, k) * PI) }))
        .filter((x) => x.age >= 0 && x.age < F.adultAge && s.kids[x.i].livesWith !== 'other');
      r.flowList = flows.map((f) => ({ label: f.label, dir: f.dir, amount: round(f.amount * PI), kid: f.kid != null ? f.kid : null }));
    }
    return r;
  }
  // Госпенсия за взрослого: ставка и потолок страны (в «Обычной» — CONFIG, как в v1)
  function pensionOf(s, salary) {
    const soc = socialOf(s);
    if (!soc) return Math.min(C.pensionRate * salary, C.pensionCap * s.priceIndex);
    return Math.min(soc.pension.rate * salary, soc.pension.cap * s.priceIndex);
  }
  // Пособие по безработице при выборе варианта «Сокращения»: доля страны × зарплата до сокращения × (1 − занятость после
  // выбора), не больше потолка; без социалки — 0. Состояние не меняет.
  function benefitOf(s, emp) {
    const soc = socialOf(s);
    if (!soc) return 0;
    const U = soc.unemployment;
    return round(Math.min(U.replace * s.salary * (1 - Math.min(s.employed, emp)), U.cap * s.priceIndex));
  }
  // Бесплатное лечение тяжёлой болезни: занятость и шансы страны (без социалки — CONFIG)
  const freeTreat = (s) => { const soc = socialOf(s); return soc ? soc.medicine.free : H.treat.free; };
  const pension = (s) => pensionOf(s, s.salary) + (s.partner ? pensionOf(s, s.partner.salary) : 0);
  const monthSpend = (s) => { const b = budget(s); return (b.expenses + b.loans) / 12; };

  // ---------- Деньги ----------
  // Позиции вклада и акций (k — 'deposit' | 'stocks'): вне рынка всё изменение идёт через эти два помощника.
  // Пополнение / покупка: стоимость и цена покупки растут на x.
  function putTo(s, k, x, id) {
    if (k === 'shares') return sharesBuy(s, x, id);
    if (k === 'fx') return fxBuy(s, x);
    if (k === 'abroad') return abroadBuy(s, x);
    if (k === 'stocks') holdBuy(s, 'stocks', x);
    s[k] += x; s.cost[k] += x;
  }
  // Снятие / продажа: цена покупки уменьшается на ту же долю, что и стоимость (средняя цена).
  // Продажа акций — реализованная прибыль (выручка − цена покупки проданной доли) в налог года.
  function takeFrom(s, k, x, id) {
    if (k === 'shares') return sharesSell(s, x, id);
    if (k === 'fx') return fxSell(s, x);
    if (k === 'abroad') return abroadSell(s, x);
    const v = s[k], c0 = s.cost[k];
    s.cost[k] = v > 0 ? s.cost[k] * (1 - x / v) : 0;
    s[k] -= x;
    if (s[k] < 1) s.cost[k] = 0;   // остаток от округления — позиции нет
    if (k === 'stocks') {
      realize(s, x - (c0 - s.cost.stocks), s.held.stocks);
      if (s.cost.stocks === 0) s.held.stocks = null;
    }
  }
  // ---------- Компании местного рынка (add-single-stocks) ----------
  const FC = C.firms;
  const sectorOf = (f) => FC.sectors[f.sector];
  const firmById = (s, id) => (s.firms ? s.firms.find((f) => f.id === +id) || null : null);
  // компания на рынке (не пустое место)
  const listedFirm = (s, id) => { const f = firmById(s, id); return f && f.state !== 'gone' ? f : null; };
  const firmTitle = (s, id) => { const f = firmById(s, id); return f ? D.FIRM_TEXT.title(f.name, sectorOf(f).name) : '«…»'; };
  // целое из диапазона [a, b] по броску u; доля из диапазона [a, b]
  const pickInt = (ab, u) => ab[0] + Math.floor(u * (ab[1] - ab[0] + 1));
  const pickIn = (ab, u) => ab[0] + u * (ab[1] - ab[0]);
  // Новая компания на месте slot: долговая нагрузка по весам отрасли (бросок 9), качество 0–1 (10), название, которого
  // сейчас нет на рынке (11). Ничего, кроме потока firmRand, не трогает.
  function newFirm(s, slot, sector) {
    const S = FC.sectors[sector], k0 = 16 * slot;
    let x = firmRand(s, k0 + 9), debt = 'high';
    for (const d of ['low', 'mid', 'high']) { x -= S.debt[d]; if (x < 0) { debt = d; break; } }
    const used = new Set((s.firms || []).map((f) => f.name));
    const pool = D.FIRM_TEXT.names[sector].filter((n) => !used.has(n));
    const list = pool.length ? pool : D.FIRM_TEXT.names[sector];
    const name = list[Math.floor(firmRand(s, k0 + 11) * list.length)];
    return { id: s.nextFirmId++, slot, sector, name, debt, quality: firmRand(s, k0 + 10), listed: s.year,
      state: 'ok', left: 0, signal: null, signalled: false, ret: null, relist: null };
  }
  // Покупка акций компании id на x рублей (наличные двигает вызывающий код): средний год покупки по позиции, цена покупки
  function sharesBuy(s, x, id) {
    const p = s.shares[id] || (s.shares[id] = { value: 0, cost: 0, held: null });
    if (x > 0) p.held = p.cost > 0 && p.held != null ? (p.held * p.cost + s.year * x) / (p.cost + x) : s.year;
    p.value += x; p.cost += x;
    s.stats.sharesBought += x / s.priceIndex;
  }
  // Продажа на x рублей (не больше стоимости): цена покупки — на ту же долю, прибыль — в налог года по году покупки позиции;
  // пустая позиция удаляется
  function sharesSell(s, x, id) {
    const p = s.shares[id];
    if (!p) return;
    const v = p.value, c0 = p.cost;
    p.cost = v > 0 ? c0 * (1 - x / v) : 0;
    p.value -= x;
    if (p.value < 1) p.cost = 0;
    realize(s, x - (c0 - p.cost), p.held);
    s.stats.sharesSold += x / s.priceIndex;
    if (p.value < 1) delete s.shares[id];
  }
  // Изменение стоимости позиции рынком (обвал, просадка, отскок, доходность): цена покупки не меняется. Возвращает изменение.
  function sharesMove(s, id, f) {
    const p = s.shares[id];
    if (!p) return 0;
    const v0 = p.value;
    p.value = round(p.value * f);
    const d = p.value - v0;
    // остаток меньше рубля (крошечная позиция после просадки) — как продажа за остаток: позиция удаляется, убыток — в налог
    if (p.value < 1) { realize(s, p.value - p.cost, p.held); delete s.shares[id]; }
    return d;
  }
  // Нехватка (тяжёлый удар, лента, доля при разводе): продать акций компаний на rest рублей — с самой крупной позиции,
  // запись в журнал. Возвращает, сколько получено.
  function fromShares(s, rest) {
    let got = 0;
    while (rest - got > 0) {
      const ids = Object.keys(s.shares);
      if (!ids.length) break;
      const id = ids.reduce((a, b) => (s.shares[b].value > s.shares[a].value ? b : a));
      const x = Math.min(s.shares[id].value, rest - got);
      sharesSell(s, x, id);
      got += x;
    }
    if (got > 0) log(s, D.FIRM_TEXT.shortLog(got), 'warn');
    return got;
  }
  // Продажа всех позиций по компаниям ids (новость «Тревожные новости»): по правилу продажи, деньги в наличные
  function sellSignalled(s, ids) {
    const mk = taxMark(s);
    let amount = 0;
    ids.forEach((id) => {
      const p = s.shares[id];
      if (!p || !(p.value >= 1)) return;
      const x = p.value;
      sharesSell(s, x, id); s.cash += x; amount += x;
      s.stats.signalSales++;
      // продажа по ложной тревоге (для отчёта balance-sim; игроку не показывается)
      const f = firmById(s, id);
      if (f && f.signal && f.signal.fake) s.stats.signalSalesFalse++;
    });
    return { amount, note: amount >= 1 ? taxNote(s, mk) : '' };
  }

  // Средний год покупки (индекс, валюта): среднее прежнего года и текущего, взвешенное по цене покупки до покупки и сумме x
  function holdBuy(s, k, x) {
    if (!(x > 0)) return;
    const c = s.cost[k], h = s.held[k];
    s.held[k] = c > 0 && h != null ? (h * c + s.year * x) / (c + x) : s.year;
  }
  // ---------- Налог на доход от вложений ----------
  // Владение «долгое», если от года покупки y до текущего прошло не меньше порога льготы страны
  const isLong = (s, y) => y != null && s.year - y >= taxOf(s).longYears;
  // Реализованная прибыль (со знаком) в счётчики года: долгое или короткое владение. Без налога в стране — ничего.
  // Изъятие при банкротстве сюда не попадает (api.seize).
  function realize(s, gain, y) {
    const T = s.tax;
    if (!T || !gain) return;
    if (isLong(s, y)) T.long += gain; else T.short += gain;
  }
  // Налог по счётчикам года { income, short, long } — единственная формула (итог года, сообщения сделок, окно сделки).
  // Убытки продаж уменьшают только прибыль продаж; льгота — доля longCut от долгих; saved — сколько сберегла льгота (≥ 0).
  function taxCalc(K, T) {
    const base = T.short + (1 - K.longCut) * T.long;
    const income = K.rate * Math.max(0, T.income);
    const sales = K.rate * Math.max(0, base);
    const saved = Math.max(0, K.rate * Math.max(0, T.short + T.long) - sales);
    return { income, sales, saved };
  }
  // Налог с продаж года после продажи с прибылью gain (год покупки y) минус до неё; состояние не меняется
  function saleTax(s, gain, y) {
    const T = s.tax;
    if (!T) return 0;
    const K = taxOf(s);
    const T1 = { income: 0, short: T.short, long: T.long };
    if (isLong(s, y)) T1.long += gain; else T1.short += gain;
    return round(taxCalc(K, T1).sales - taxCalc(K, T).sales);
  }
  // Сообщение о налоге продажи (уровень «Вкладчик» и страна с налогом): снимок счётчиков до сделки и строка после
  function taxMark(s) {
    if (!s.tax || levelOf(s) < 2) return null;
    return { sales: taxCalc(taxOf(s), s.tax).sales, sum: s.tax.short + s.tax.long, long: s.tax.long };
  }
  function taxNote(s, mk) {
    if (!mk) return '';
    const after = taxCalc(taxOf(s), s.tax);
    const dt = round(after.sales - mk.sales), gain = s.tax.short + s.tax.long - mk.sum, long = s.tax.long - mk.long;
    return ' ' + D.TAX_TEXT.sale(dt, gain, long !== 0 && Math.abs(long - gain) < 1, taxOf(s));
  }
  // Шаг 6 года: налог по счётчикам, статистика (в ценах старта), обнуление счётчиков и списание по правилу нехватки.
  // Счётчики обнуляются до списания: продажа валюты при нехватке во время налога уходит в налог следующего года.
  function taxYear(s) {
    const T = s.tax;
    if (!T) return null;
    const K = taxOf(s), q = taxCalc(K, T), st = s.stats, PI = s.priceIndex;
    const income = round(q.income), sales = round(q.sales), saved = round(q.saved), local = income + sales;
    // декларация брокера: дивиденды года и прибыль продаж у брокера отдельно от местных счётчиков, без льготы;
    // убыток продаж у брокера гасит только прибыль продаж у брокера этого года
    const dDiv = round(K.rate * Math.max(0, T.div || 0)), dSales = round(K.rate * Math.max(0, T.abroad || 0)), decl = dDiv + dSales;
    const total = local + decl;
    s.tax = { income: 0, short: 0, long: 0, div: 0, abroad: 0 };
    st.taxPaid += total / PI; st.taxIncome += income / PI; st.taxSales += sales / PI; st.taxSaved += saved / PI; st.taxDecl += decl / PI;
    if (total >= 1) pay(s, total);
    return { total, local, income, sales, saved, rate: K.rate, decl: { total: decl, div: dDiv, sales: dSales, rate: K.rate } };
  }
  // Валютный счёт (наличные двигает вызывающий код): покупка на rub рублей по курсу покупки; цена покупки — в рублях
  function fxBuy(s, rub) {
    holdBuy(s, 'fx', rub);
    s.fx.units += rub / fxAsk(s);
    s.cost.fx += rub;
    s.stats.fxBought += rub / s.priceIndex;
  }
  // Продажа на rub рублей (не больше стоимости счёта) по курсу продажи; цена покупки — на ту же долю долларов.
  // Прибыль в рублях (выручка − цена покупки проданной доли) — в налог года.
  function fxSell(s, rub) {
    const u = Math.min(s.fx.units, rub / fxBid(s));
    const share = s.fx.units > 0 ? u / s.fx.units : 0;
    const c0 = s.cost.fx;
    s.cost.fx *= 1 - share;
    s.fx.units -= u;
    if (fxValue(s) < 1) { s.fx.units = 0; s.cost.fx = 0; }   // остаток от округления — позиции нет
    s.stats.fxSold += rub / s.priceIndex;
    realize(s, rub - (c0 - s.cost.fx), s.held.fx);
    if (s.cost.fx === 0) s.held.fx = null;
  }
  // Нехватка из валютного счёта: продать валюты не больше чем на rest рублей (по курсу продажи), запись в журнал.
  // Возвращает, сколько рублей получено. Без валюты в стране — 0.
  function fromFx(s, rest) {
    const x = Math.min(fxValue(s), rest);
    if (!(x > 0)) return 0;
    fxSell(s, x);
    log(s, D.CURRENCY_TEXT.shortLog(money(x)), 'warn');
    return x;
  }
  // Зарубежный индекс (наличные двигает вызывающий код): перевод rub рублей брокеру — комиссия перевода, затем покупка $
  // по курсу покупки; цена покупки — в рублях. Комиссия и спред — в статистику (в ценах старта). Возвращает { usd, fee, spread }.
  function abroadBuy(s, rub) {
    const fee = rub * brokerFee(s), usd = (rub - fee) / fxAsk(s);
    s.abroad.usd += usd;
    s.cost.abroad += rub;
    const spread = rub - fee - usd * s.fx.rate;
    s.stats.abroadBought += rub / s.priceIndex;
    s.stats.abroadFees += (fee + spread) / s.priceIndex;
    return { usd, fee, spread };
  }
  // Вывод rub рублей (не больше свободной стоимости): долларов — rub / (курс продажи · (1 − комиссия)), только свободные;
  // цена покупки — на долю проданных долларов от всех долларов позиции (средняя цена одна на всю позицию).
  // Прибыль в рублях (выручка − цена покупки проданной доли) — в декларацию года. Возвращает проданные доллары.
  function abroadSell(s, rub) {
    const A = s.abroad;
    const u = Math.min(A.usd, rub / (fxBid(s) * (1 - brokerFee(s))));
    const all = abroadUsd(A);
    const share = all > 0 ? u / all : 0;
    const c0 = s.cost.abroad;
    s.cost.abroad *= 1 - share;
    A.usd -= u;
    if (abroadFree(s) < 1) A.usd = 0;                       // остаток от округления — свободной части нет
    if (abroadValue(s) < 1) { A.usd = 0; s.cost.abroad = 0; }   // и замороженной нет — позиции нет
    s.stats.abroadSold += rub / s.priceIndex;
    s.stats.abroadFees += Math.max(0, u * s.fx.rate - rub) / s.priceIndex;
    if (s.tax) s.tax.abroad += rub - (c0 - s.cost.abroad);
    return u;
  }
  // Нехватка (тяжёлый удар, лента, доля при разводе) из зарубежного индекса: продать не больше чем на rest рублей, запись в журнал.
  // Только свободная часть: замороженное в покрытии не участвует. Возвращает, сколько рублей получено. Без брокера — 0.
  function fromAbroad(s, rest) {
    const x = Math.min(abroadFree(s), rest);
    if (!(x > 0)) return 0;
    abroadSell(s, x);
    log(s, D.BROKER_TEXT.shortLog(x), 'warn');
    return x;
  }
  // Сообщение о декларации продажи у брокера: снимок прибыли продаж года до сделки и строка после (без налога в стране — '')
  const declMark = (s) => (s.tax ? s.tax.abroad : null);
  function declNote(s, before) {
    if (before == null) return '';
    const K = taxOf(s), T = s.tax;
    const dt = round(K.rate * Math.max(0, T.abroad) - K.rate * Math.max(0, before));
    return ' ' + D.TAX_TEXT.declSale(dt, T.abroad - before);
  }

  // ---------- Фиксированный доход ----------
  const X = C.fixed;
  // Вес короткой ставки на сроке n лет: w(1) ≈ 0,85, w(10) ≈ 0,29 (длинный конец тянется к долгосрочной ставке страны)
  const curveW = (n) => (1 - Math.exp(-n / X.tau)) / (n / X.tau);
  // Доходность облигации с остатком n лет при ключевой key (любой остаток, не только сроки выпуска)
  function bondYield(s, key, n) {
    const L = countryOf(s).bonds.longRate;
    return Math.max(X.minYield, L + (key - L) * curveW(n) + X.slope * Math.min(n, 10) / 10);
  }
  // Ставки года фонда, срочных вкладов и облигаций — функции ключевой ставки и ставки вклада, без случайных чисел
  function fixedRates(s, keyRate, depositRate) {
    const termRates = {}, bondYields = {};
    Object.keys(X.termPremium).forEach((t) => { termRates[t] = depositRate + X.termPremium[t]; });
    X.bondTerms.forEach((t) => { bondYields[t] = bondYield(s, keyRate, t); });
    return { fundRate: Math.max(X.minRate, keyRate - X.fundFee), termRates, bondYields };
  }
  // Цена выпуска номиналом face с купоном c при остатке n выплат и доходности y; n ≤ 0 — номинал
  function bondPrice(face, c, n, y) {
    if (n <= 0) return face;
    if (Math.abs(y) < 1e-9) return face * (c * n + 1);
    const d = Math.pow(1 + y, -n);
    return face * (c * (1 - d) / y + d);
  }
  // Переоценка выпуска на остаток n по ключевой key; возвращает изменение стоимости
  function revalue(s, b, n, key) {
    const v0 = b.value;
    b.value = round(bondPrice(b.face, b.coupon, n, bondYield(s, key, n)));
    return b.value - v0;
  }
  // Год покупки выпуска (для льготы за долгое владение): не хранится, выводится из срока
  const bondYear = (b) => b.ends - b.term + 1;
  const termOk = (t) => has(X.termPremium, t);
  const bondTermOk = (t) => X.bondTerms.includes(t);
  // Открыть срочный вклад или купить выпуск на a рублей (наличные двигает вызывающий код)
  function openLot(s, a, term, renew) {
    const l = { id: s.nextLotId++, term, rate: s.macro.termRates[term], base: a, value: a, cost: a, ends: s.year + term - 1, renew: renew !== false };
    s.terms.push(l);
    s.stats.fixedBought += a / s.priceIndex;
    return l;
  }
  function openBond(s, a, term) {
    const b = { id: s.nextLotId++, term, coupon: s.macro.bondYields[term], face: a, value: a, cost: a, ends: s.year + term - 1 };
    s.bonds.push(b);
    s.stats.fixedBought += a / s.priceIndex;
    return b;
  }
  // Снять со срочных вкладов до x рублей (с самого нового): в оплату идёт сумма на начало срока, проценты снятой доли сгорают.
  // Возвращает { got, burn }.
  function takeTerms(s, x) {
    let got = 0, burn = 0;
    while (x - got > 0 && s.terms.length) {
      const l = s.terms[s.terms.length - 1];
      const y = Math.min(l.base, x - got), k = y / l.base;
      const lost = l.value * k - y;
      l.value = round(l.value * (1 - k)); l.cost -= l.cost * k; l.base -= y;
      got += y; burn += lost;
      if (l.base < 1) s.terms.pop();
    }
    s.stats.termLost += burn / s.priceIndex;
    return { got, burn };
  }
  // Продать облигаций до x рублей по текущей стоимости (с самого нового выпуска); доля x / стоимость уменьшает номинал и цену покупки.
  // Результат продажи (выручка − цена покупки проданной доли) — в stats.bondSold. Возвращает выручку.
  function takeBonds(s, x) {
    let got = 0, res = 0;
    while (x - got > 0 && s.bonds.length) {
      const b = s.bonds[s.bonds.length - 1];
      const y = Math.min(b.value, x - got), k = b.value > 0 ? y / b.value : 1;
      res += y - b.cost * k;
      realize(s, y - b.cost * k, bondYear(b));
      b.face -= b.face * k; b.cost -= b.cost * k; b.value -= y;
      got += y;
      if (b.value < 1) s.bonds.pop();
    }
    s.stats.bondSold += res / s.priceIndex;
    return got;
  }
  // Нехватка (тяжёлый удар, лента, доля при разводе): фонд, срочные вклады, облигации — с записью в журнал. Возвращают, сколько получено.
  function fromFund(s, rest) {
    const x = Math.min(s.fund, rest);
    if (!(x > 0)) return 0;
    takeFrom(s, 'fund', x);
    log(s, D.FIXED_TEXT.shortLog.fund(x), 'warn');
    return x;
  }
  function fromTerms(s, rest) {
    if (!(rest > 0) || !s.terms.length) return 0;
    const r = takeTerms(s, rest);
    if (r.got > 0) log(s, D.FIXED_TEXT.shortLog.terms(r.got, r.burn), 'warn');
    return r.got;
  }
  function fromBonds(s, rest) {
    if (!(rest > 0) || !s.bonds.length) return 0;
    const x = takeBonds(s, rest);
    if (x > 0) log(s, D.FIXED_TEXT.shortLog.bonds(x), 'warn');
    return x;
  }

  // Списать сумму: наличные → фонд ликвидности → вклад → валютный счёт → кредитка. Возвращает сумму на кредитке.
  // Срочные вклады и облигации, как и акции, обычной нехваткой не трогаются.
  function pay(s, amount) {
    let rest = round(amount);
    const fc = Math.min(s.cash, rest); s.cash -= fc; rest -= fc;
    if (rest > 0) rest -= fromFund(s, rest);
    if (rest > 0) {
      const fd = Math.min(s.deposit, rest); takeFrom(s, 'deposit', fd); rest -= fd;
      if (fd > 0) log(s, `Не хватило наличных — снято со вклада ${money(fd)}.`, 'warn');
    }
    if (rest > 0) rest -= fromFx(s, rest);
    if (rest > 0) {
      s.card += rest;
      s.stats.maxCard = Math.max(s.stats.maxCard, s.card / s.priceIndex);
      log(s, `Денег не хватило — ${money(rest)} ушло в долг по кредитке!`, 'bad');
    }
    return rest;
  }
  // Оплата тяжёлого удара (лечение, похороны, юрист при разводе): наличные → фонд → вклад → валюта → срочные вклады (досрочно)
  // → облигации → акции → акции компаний (с самой крупной позиции) → зарубежный индекс (по стоимости вывода) → кредитка. Продажа акций и облигаций мимо действий игрока — не паника (panicSold не растёт).
  // Возвращает сумму на кредитке.
  function payHeavy(s, amount) {
    let rest = round(amount);
    const fc = Math.min(s.cash, rest); s.cash -= fc; rest -= fc;
    if (rest > 0) rest -= fromFund(s, rest);
    const fd = Math.min(s.deposit, rest); takeFrom(s, 'deposit', fd); rest -= fd;
    if (fd > 0) log(s, `Не хватило наличных — снято со вклада ${money(fd)}.`, 'warn');
    if (rest > 0) rest -= fromFx(s, rest);
    if (rest > 0) rest -= fromTerms(s, rest);
    if (rest > 0) rest -= fromBonds(s, rest);
    const fs = Math.min(s.stocks, rest); takeFrom(s, 'stocks', fs); rest -= fs;
    if (fs > 0) log(s, `Не хватило наличных и вклада — продано акций на ${money(fs)}.`, 'warn');
    if (rest > 0) rest -= fromShares(s, rest);
    if (rest > 0) rest -= fromAbroad(s, rest);
    return rest > 0 ? pay(s, rest) : 0;
  }
  // Трата события: на ленте (laneMonth выставлен в resolveEvent) — как тяжёлый удар, иначе обычное правило нехватки
  const payEvent = (s, amount) => (laneMonth != null ? payHeavy(s, amount) : pay(s, amount));

  function addLoan(s, name, amount, rate, years, kind) {
    const l = { id: s.nextLoanId++, name, kind, balance: round(amount), rate, years, payment: round(annuity(amount, rate, years)) };
    // кредит ленты: в первом endYear проценты только за оставшиеся месяцы
    if (laneMonth != null) l.month = laneMonth;
    s.loans.push(l);
    log(s, `Оформлен кредит «${name}»: ${money(amount)} под ${pct(rate)} на ${years} лет.`, 'warn');
    return l;
  }

  // salary не задана — как в v1: 0.85 зарплаты игрока
  function marry(s, salary) {
    s.partner = { salary: salary != null ? round(salary) : round(s.salary * C.partnerSalaryMult), employed: 1 };
  }
  // Зарплата партнёра при браке в полной семье: 0.6–1.1 зарплаты игрока (один rand)
  const partnerSalary = (s) => round(s.salary * (F.partnerSalary[0] + F.partnerSalary[1] * rand(s)) / 1000) * 1000;
  // Шансы ребёнка при рождении (один randn)
  const kidChance = (s) => clamp(F.chanceStart.mean + F.chanceStart.sd * randn(s), F.chanceStart.min, F.chanceStart.max);
  // Новый ребёнок-объект полной семьи; chance не задан — бросается
  // marriage — номер брака, в котором родился ребёнок; livesWith — 'self' (с игроком) или 'other' (с другим родителем)
  function newKid(s, o) {
    const k = Object.assign({ born: s.year, chance: null, sitter: 'partner', kinder: null, uni: null, admitted: null, outcome: null,
      marriage: s.partner && s.partner.marriage != null ? s.partner.marriage : null, livesWith: 'self' }, o);
    if (k.chance == null) k.chance = kidChance(s);
    return k;
  }

  function buyHome(s, down, rate) {
    const price = homePrice(s);
    down = Math.min(round(down), s.cash, price);
    if (down < price * C.minDown - 1) return fail(`Нужен первый взнос минимум ${money(price * C.minDown)} наличными.`);
    s.cash -= down;
    s.home = { value: price, bought: price, age: s.age };
    const loanAmount = price - down;
    if (loanAmount > 0) {
      const r = rate != null ? rate : s.macro.keyRate + C.mortgageSpread;
      insureLoan(s, addLoan(s, 'Ипотека', loanAmount, r, C.mortgageYears, 'mortgage'));
    }
    log(s, `Куплена квартира за ${money(price)}.`, 'good');
    return ok(`Квартира куплена за ${money(price)}!`);
  }

  // Шанс рождения в этом году: 0, если нет партнёра или младшему меньше birthGap лет
  function birthChance(s) {
    if (!s.partner) return 0;
    const last = s.kids[s.kids.length - 1];
    if (last && kidAge(s, last) < F.birthGap) return 0;
    const a = s.age;
    const ageF = a <= F.birthFullAge ? 1
      : a <= F.birthZeroAge ? 1 - (1 - F.birthLowF) * (a - F.birthFullAge) / (F.birthZeroAge - F.birthFullAge)
        : F.birthLateF;
    const base = (F.plans[s.household.kidPlans] || F.plans.notNow).birth;
    return Math.max(F.birthFloor, base * ageF);
  }
  // Шанс встретить партнёра в этом году (только без партнёра)
  function meetChance(s) {
    const base = F.meetAges.find(([upTo]) => s.age < upTo)[1];
    return Math.max(F.meetFloor, base * (0.7 + 0.6 * s.happiness / 100));
  }
  // Развилка по возрасту: первая по порядку рождения. kinder — ребёнку 3–6 лет без сада; uni — 17–22 года без решения о вузе.
  // Ребёнку у другого родителя (и тому, кто уходит к нему по плану опеки этого года) развилки не приходят.
  function familyFork(s) {
    const away = new Set((s.household.split || []).filter((x) => x.to === 'other').map((x) => x.kid));
    for (let i = 0; i < s.kids.length; i++) {
      const k = s.kids[i], age = kidAge(s, k);
      if (k.livesWith === 'other' || away.has(i)) continue;
      if (!k.kinder && age >= 3 && age <= 6) return { id: 'kinder', kid: i };
      if (!k.uni && age >= 17 && age < F.adultAge) return { id: 'uni', kid: i };
    }
    return null;
  }
  // Шанс поступить на бюджет по шансам ребёнка
  const uniChance = (s, i) => clamp((s.kids[i].chance - F.uniBase) / F.uniSpan, F.uniMin, F.uniMax);

  // ---------- Брак (режим 'full') ----------
  const M = F.marriage;
  const mortgageOf = (s) => s.loans.filter((l) => l.kind === 'mortgage').reduce((a, l) => a + l.balance, 0);
  // Крепость при свадьбе (один rand)
  const bondStart = (s) => M.bondStart[0] + M.bondStart[1] * rand(s);
  const moodOf = (bond) => (bond >= M.moods.calm ? 'calm' : bond >= M.moods.quarrels ? 'quarrels' : 'tense');
  const MOOD_RANK = { calm: 0, quarrels: 1, tense: 2 };
  // Свадьба в полной семье: брак поверх marry. Слепок — личная доля (капитал без квартиры, в ценах старта),
  // квартира до брака личная. opts.common — брак уже идёт («Поздний старт»): личной доли нет, квартира общая.
  function wed(s, salary, bond, opts) {
    const h = s.household;
    marry(s, salary);
    h.marriages++;
    const common = !!(opts && opts.common);
    const debt = s.home ? mortgageOf(s) : 0;
    const homeEq = s.home ? s.home.value - debt : 0;
    Object.assign(s.partner, {
      bond: clamp(bond, 0, 100), mood: moodOf(bond), since: s.year, marriage: h.marriages,
      personal: common ? 0 : (netWorth(s) - homeEq) / s.priceIndex,
      homeDebt0: !common && s.home ? debt : null,
      earned: { self: 0, partner: 0 }, prenup: false, disabled: false,
    });
    if (s.home && !common) s.home.personal = true;
  }
  // Кулдаун тяжёлых ударов: общий множитель шансов развода, тяжёлой болезни и внезапной смерти партнёра
  const heavyMult = (s) => (s.household && s.year <= s.household.heavyUntil ? M.heavyMult : 1);
  // Общий ребёнок младше glueAge, который живёт с игроком
  const glued = (s) => s.kids.some((k) => k.marriage === s.partner.marriage && k.livesWith !== 'other' &&
    kidAge(s, k) >= 0 && kidAge(s, k) < M.glueAge);
  // Шанс развода в этом году: пол до множителей, поэтому шанс никогда не ноль и всегда меньше 1
  function divorceChance(s) {
    const p = s.partner;
    if (!p || p.since == null || s.year <= p.since) return 0;
    const low = Math.max(0, (M.pivot - p.bond) / M.pivot);
    return (M.floor + M.k * low * low) * (glued(s) ? M.glue : 1) * heavyMult(s);
  }
  // Стресс года для брака (в конце года, до сброса занятости)
  function marriageStress(s, m) {
    const W = M.stress;
    let x = 0;
    if (s.card > 0 || s.loans.some((l) => l.kind === 'consumer')) x += W.debt;
    if (s.employed < 1) x += W.jobless;
    // плохой режим — удар в год входа экономики в него, а не каждый год: иначе в Хронической стране (80% плохих лет) распадается почти любой брак
    if (m.regimeChanged && m.regime && D.BAD_REGIMES.includes(m.regime)) x += W.badRegime;
    if (s.kids.some((k) => k.marriage === s.partner.marriage && kidAge(s, k) >= 0 && kidAge(s, k) < M.babyAge)) x += W.baby;
    if (s.happiness < M.unhappyBelow) x += W.unhappy;
    if (s.health && s.health.illYear === s.year) x += W.illness;
    // уход за родителями своими силами — игрока или партнёра (сиделка и пансионат — не стресс)
    if (parentCarer(s)) x += W.parents;
    return x;
  }
  // План опеки при разводе: общие дети младше custodyAge; сидел игрок — с игроком, партнёр — с партнёром,
  // няня или оба на неполный день — жребий 50/50 (один rand по порядку детей)
  function custodyPlan(s) {
    const plan = [];
    s.kids.forEach((k, i) => {
      const age = kidAge(s, k);
      if (k.marriage !== s.partner.marriage || k.livesWith === 'other' || age < 0 || age >= M.custodyAge) return;
      const to = k.sitter === 'self' ? 'self' : k.sitter === 'partner' ? 'other' : rand(s) < 0.5 ? 'self' : 'other';
      plan.push({ kid: i, to });
    });
    return plan;
  }
  // Раздел имущества (без изменения состояния). mode: none — без общей квартиры; sell / keep / give — общая квартира.
  // T > 0 — игрок платит партнёру, T < 0 — получает; share — сколько всего уходит партнёру (с квартирой при give)
  function divorceQuote(s, mode) {
    const P = s.partner, PI = s.priceIndex;
    const sum = P.earned.self + P.earned.partner;
    const q = P.prenup ? (sum > 0 ? P.earned.partner / sum : M.split) : M.split;
    const debt = mortgageOf(s);
    const personalHome = s.home && s.home.personal ? s.home.value - (P.homeDebt0 || 0) : 0;
    const personal = P.personal * PI + personalHome;
    const commonHome = !!(s.home && !s.home.personal);
    const m = commonHome ? mode : 'none';
    let common = netWorth(s) - personal, loss = 0, eq = 0;
    if (m === 'sell') { loss = s.home.value - round(s.home.value * (1 - C.sellCost)); common -= loss; }
    if (m === 'give') eq = s.home.value - debt;
    const T = round(q * common - eq);
    return { q, prenup: P.prenup, common: round(common), personal: round(personal), commonHome, mode: m, T, loss, eq, share: Math.max(0, T + eq) };
  }
  // Выплата партнёру: наличные → фонд → вклад → валюта → срочные вклады → облигации → акции → акции компаний → зарубежный индекс → кредит.
  // Продажа акций и облигаций мимо действий игрока (не паника).
  function payOut(s, amount) {
    let rest = round(amount);
    const take = (k) => { const x = Math.min(s[k], rest); if (k === 'cash') s[k] -= x; else takeFrom(s, k, x); rest -= x; };
    take('cash');
    if (rest > 0) rest -= fromFund(s, rest);
    take('deposit');
    if (rest > 0) rest -= fromFx(s, rest);
    if (rest > 0) rest -= fromTerms(s, rest);
    if (rest > 0) rest -= fromBonds(s, rest);
    take('stocks');
    if (rest > 0) rest -= fromShares(s, rest);
    if (rest > 0) rest -= fromAbroad(s, rest);
    if (rest > 0) addLoan(s, D.MARRIAGE_TEXT.payoutLoan, rest, s.macro.keyRate + C.mortgageSpread, M.payoutYears, 'payout');
    return rest;
  }
  // Развод: раздел, квартира, юрист, счастье, кулдаун, бывший партнёр, опека по плану, алименты года.
  function divorce(s, mode) {
    const h = s.household, P = s.partner, PI = s.priceIndex;
    const qt = divorceQuote(s, mode);
    const lawyer = round(M.lawyer * PI / 1000) * 1000;
    let net = qt.T, loan = 0;
    if (qt.mode === 'sell' || qt.mode === 'give') {
      // квартира и ипотека уходят с баланса; при продаже на руки выручка за вычетом ипотеки (может быть < 0)
      const debt = mortgageOf(s);
      if (qt.mode === 'sell') net -= round(s.home.value * (1 - C.sellCost)) - debt;
      s.loans = s.loans.filter((l) => l.kind !== 'mortgage');
      s.home = null;
    }
    // игрок платит: юрист и переезд — первыми, пока есть наличные, нехватку на долю закрывает кредит, а не кредитка;
    // игрок получает: сначала деньги, потом юрист из них
    // юрист и переезд — оплата тяжёлого удара (наличные → вклад → акции → кредитка)
    if (net > 0) { payHeavy(s, lawyer); loan = payOut(s, net); }
    else { s.cash += -net; payHeavy(s, lawyer); }
    s.happiness = clamp(s.happiness + M.divorceHappy, 0, 100);
    h.heavyUntil = s.year + M.heavyYears;
    h.exes.push({ marriage: P.marriage, salary: P.salary / PI });
    h.divorces.push({ age: s.age, year: s.year, marriage: P.marriage, cost: (qt.share + qt.loss + lawyer) / PI });
    if (s.home) delete s.home.personal;
    (h.split || []).forEach((x) => { s.kids[x.kid].livesWith = x.to; });
    h.split = null;
    carerGone(s);
    s.partner = null;
    h.suitor = null;
    alimonyFlows(s, s.year);
    return { T: qt.T, share: qt.share, loss: qt.loss, loan, lawyer, mode: qt.mode };
  }
  // Суд об опеке: одна плата, затем rand по каждому ребёнку. Возвращает, скольких детей суд оставил с игроком.
  function court(s, kids, cost) {
    payEvent(s, cost);
    let won = 0;
    kids.forEach((i) => { if (rand(s) < M.courtChance) { s.kids[i].livesWith = 'self'; won++; } });
    const last = s.household.divorces[s.household.divorces.length - 1];
    if (last) last.cost += cost / s.priceIndex;
    alimonyFlows(s, s.year);
    return won;
  }
  // Потоки «Алименты» на год Y: по каждому бывшему партнёру и направлению, по детям его брака младше custodyAge.
  // Платит игрок — доля его зарплаты (в ценах старта по текущему индексу); получает — доля зарплаты бывшего партнёра при разводе.
  function alimonyFlows(s, Y) {
    const h = s.household;
    h.flows = h.flows.filter((f) => !f.alimony);
    const share = (n) => M.alimony[Math.min(n, M.alimony.length - 1)];
    h.exes.forEach((ex) => {
      const young = s.kids.filter((k) => k.marriage === ex.marriage && Y - k.born >= 0 && Y - k.born < M.custodyAge);
      const nOut = young.filter((k) => k.livesWith === 'other').length, nIn = young.length - nOut;
      const flow = (dir, amount) => h.flows.push({ label: D.MARRIAGE_TEXT.alimony, amount: round(amount), dir, from: Y, to: Y, alimony: true, kid: null });
      if (nOut) flow(-1, share(nOut) * s.salary / s.priceIndex);
      if (nIn) flow(1, share(nIn) * ex.salary);
    });
  }
  // Наследство в браке пополняет личную долю (в ценах старта)
  function addPersonal(s, x) {
    if (familyFull(s) && s.partner && s.partner.personal != null) s.partner.personal += x / s.priceIndex;
  }

  // ---------- Здоровье (режим 'full') ----------
  // Шанс тяжёлой болезни в этом году (игрока или партнёра: возраст партнёра = возраст игрока); 0 вне полной семьи
  function illChance(s) {
    if (!familyFull(s)) return 0;
    const base = Math.max(H.floor, H.base + H.perYear * (s.age - H.pivotAge));
    const stress = s.happiness < H.unhappyBelow || s.card > 0 ? H.stressMult : 1;
    return base * stress * heavyMult(s);
  }
  // Шанс внезапной смерти партнёра в этом году; 0 без партнёра и вне полной семьи
  const accidentChance = (s) => (familyFull(s) && s.partner ? H.accident * healthOf(s).mortality * heavyMult(s) : 0);
  // Доли исходов лечения: [выздоровление, инвалидность, смерть]. У партнёра смертность страны умножает долю смерти
  // (не больше deathCap), добавка берётся из инвалидности; у игрока смерти нет — её доля уходит в выздоровление.
  function treatOdds(s, mode, who) {
    const [r0, d0, x0] = (mode === 'free' ? freeTreat(s) : H.treat.paid).odds;
    if (who === 'self') return [r0 + x0, d0, 0];
    const x = Math.min(x0 * healthOf(s).mortality, H.deathCap);
    const d = Math.max(0, d0 - (x - x0));
    return [1 - d - x, d, x];
  }
  // Лечение тяжёлой болезни: плата (оплата тяжёлого удара), занятость года, исход одним rand, инвалидность (второй rand —
  // только при первой инвалидности), выплата страховки жизни, кулдаун, история. Смерть партнёра — «Утрата» следом в очереди.
  function treat(s, p, mode) {
    const PI = s.priceIndex, hl = s.health;
    const self = p.who === 'self';
    const adult = self ? s : s.partner;
    const t = mode === 'free' ? freeTreat(s) : H.treat.paid;
    const pay = mode === 'paid' ? p.cost : mode === 'dms' ? round(p.cost * (1 - C.insuranceCover)) : 0;
    if (pay > 0) payHeavy(s, pay);
    const salary0 = adult.salary, emp0 = adult.employed;
    adult.employed = Math.min(adult.employed, t.emp);
    // потерянный доход года — с учётом декрета и неполного дня (care), как в бюджете
    const cr = care(s);
    const lost = (emp0 - adult.employed) * salary0 * (self ? cr.self.emp : cr.partner.emp);
    const [r, d] = treatOdds(s, mode, p.who);
    const x = rand(s);
    const outcome = x < r ? 'recover' : x < r + d ? 'disabled' : 'death';
    let payout = 0;
    if (outcome === 'recover') s.happiness = clamp(s.happiness + H.recoverHappy, 0, 100);
    if (outcome === 'disabled') {
      const was = self ? hl.disabled : adult.disabled;
      if (!was) {
        adult.salary = round(adult.salary * (H.disabledPay[0] + H.disabledPay[1] * rand(s)));
        if (self) hl.disabled = true; else adult.disabled = true;
        if (hl.life) { payout = round(H.life.disability * salary0); putTo(s, 'deposit', payout); }
      }
      s.happiness = clamp(s.happiness + H.disabledHappy, 0, 100);
      log(s, self ? 'После болезни — инвалидность: доход ниже навсегда.' : 'После болезни у партнёра — инвалидность: доход партнёра ниже навсегда.', 'bad');
      if (payout > 0) log(s, `Страховка жизни выплатила ${money(payout)} на вклад.`, 'good');
    }
    s.household.heavyUntil = s.year + M.heavyYears;
    hl.illYear = s.year;
    hl.ill.push({ age: s.age, who: p.who, care: mode, outcome, cost: pay / PI, lost: lost / PI });
    if (outcome === 'death') api(s).queueNext('loss', { cause: 'illness' });
    return { pay, outcome, salary0, salary: adult.salary, payout };
  }
  // Последствия утраты партнёра без изменения состояния: выплата страховки жизни, ипотека, которую гасит страховка заёмщика,
  // остаток ипотеки, пенсия по потере кормильца (сумма в год, текущие цены) и число детей, похороны
  function lossQuote(s) {
    const P = s.partner, K = healthOf(s), PI = s.priceIndex;
    const payout = s.health.life ? round(H.life.death * P.salary) : 0;
    const borrower = K.borrowerInsurance ? round(insuredDebt(s)) : 0;
    const mortgage = round(mortgageOf(s)) - borrower;
    const kids = survivorKids(s);
    const each = round(K.survivor * P.salary / PI);
    return { salary: P.salary, payout, borrower, mortgage, kids: kids.length, each, pension: round(kids.length * each * PI),
      funeral: round(H.funeral * PI / 1000) * 1000 };
  }
  // Дети этого брака, которые живут с игроком и которым пенсия ещё будет платиться: поток идёт со следующего года
  // до 17 лет включительно, поэтому ребёнку 17 лет в год утраты её уже нет (номера)
  const survivorKids = (s) => s.kids.map((k, i) => i).filter((i) => {
    const k = s.kids[i], age = kidAge(s, k);
    return k.marriage === s.partner.marriage && k.livesWith !== 'other' && age >= 0 && age < M.custodyAge - 1;
  });
  // Вдовство при решении «Утраты»: страховка заёмщика, выплата страховки жизни (repay — досрочно в ипотеку), пенсия по потере
  // кормильца, похороны, счастье, занятость, кулдаун; затем партнёра нет. Малыш, с которым сидел партнёр, — «Кто сидит с малышом».
  function widow(s, cause, repay) {
    const h = s.household, hl = s.health, P = s.partner, PI = s.priceIndex;
    const q = lossQuote(s);
    // страховка заёмщика гасит застрахованные ипотеки
    if (q.borrower > 0) {
      s.loans = s.loans.filter((l) => !l.insured);
      log(s, `Страховка заёмщика погасила ипотеку: ${money(q.borrower)}.`, 'info');
    }
    // выплата страховки жизни — на вклад; при repay — досрочно в ипотеку
    let repaid = 0;
    if (q.payout > 0) {
      putTo(s, 'deposit', q.payout);
      log(s, `Страховка жизни выплатила ${money(q.payout)} на вклад.`, 'info');
      if (repay) {
        let left = Math.min(q.payout, mortgageOf(s));
        s.loans.filter((l) => l.kind === 'mortgage').forEach((l) => {
          const x = Math.min(l.balance, left); l.balance -= x; left -= x; repaid += x;
        });
        takeFrom(s, 'deposit', repaid);
        s.loans = s.loans.filter((l) => l.kind !== 'mortgage' || l.balance >= 1);
        if (repaid > 0) log(s, `Из выплаты досрочно погашено ${money(repaid)} ипотеки.`, 'info');
      }
    }
    // пенсия по потере кормильца: поток на каждого ребёнка этого брака младше 18, со следующего года до 17 лет ребёнка
    survivorKids(s).forEach((i) => {
      h.flows.push({ label: H.survivorLabel, amount: q.each, dir: 1, from: s.year + 1, to: s.kids[i].born + M.custodyAge - 1, kid: i, survivor: true });
    });
    // малыш, с которым сидел партнёр
    const babies = s.kids.map((k, i) => i).filter((i) => {
      const k = s.kids[i], age = kidAge(s, k);
      return k.marriage === P.marriage && k.livesWith !== 'other' && k.sitter === 'partner' && age >= 0 && age < F.careYears;
    });
    payHeavy(s, q.funeral);
    s.happiness = clamp(s.happiness + H.lossHappy, 0, 100);
    s.employed = Math.min(s.employed, H.lossEmp);
    h.heavyUntil = s.year + M.heavyYears;
    hl.losses.push({ age: s.age, cause, payout: q.payout / PI, mortgage: q.borrower / PI, partnerSalary: P.salary / PI });
    if (s.home) delete s.home.personal;
    carerGone(s);
    s.partner = null;
    h.suitor = null;
    // разговор о ребёнке «с партнёром» и эпизод с родителями партнёра в этом году больше не придут
    ['kidTalk', 'inLaws'].forEach((id) => {
      if (!s.pending.includes(id)) return;
      s.pending = s.pending.filter((x) => x !== id);
      delete s.params[id]; delete s.when[id];
    });
    if (babies.length) api(s).queueNext('soloCare', { kids: babies });
    return Object.assign({}, q, { repaid });
  }

  // API для событий
  function api(s) {
    return {
      C, D,
      r: (x) => round(x * s.priceIndex / 1000) * 1000,
      rand: () => rand(s),
      randn: () => randn(s),
      familyFull: () => familyFull(s),
      partnerSalary: () => partnerSalary(s),
      kidChance: () => kidChance(s),
      newKid: (o) => newKid(s, o),
      // ребёнок рождается при решении события «Пополнение»: p — параметры события, sitter — кто сидит
      addKid: (p, sitter) => { const k = newKid(s, { chance: p.chance, sitter }); s.kids.push(k); return k; },
      forkKid: (id) => { const f = familyFork(s); return f && f.id === id ? f.kid : -1; },
      uniChance: (i) => uniChance(s, i),
      spendMult: () => (s.household ? spendOf(s).mult : 1),
      // на ленте траты событий — как тяжёлый удар (наличные → вклад → акции → кредитка)
      pay: (x) => payEvent(s, x),
      gain: (x) => { s.cash += round(x); },
      // вклад, акции, валютный счёт и зарубежный индекс вне рынка — с ценой покупки (k — 'deposit' | 'stocks' | 'fx' | 'abroad'):
      // put — пополнение, take — списание (fx и abroad — сумма в рублях по курсу банка, у брокера ещё и с комиссией перевода;
      // в стране без валюты или брокера put бросает ошибку, take ничего не делает)
      // fund — фонд ликвидности; terms / bonds — новый лот (срок term, по умолчанию 1 год, без продления) по ставке года
      put: (k, x, term) => {
        if (k === 'terms') { openLot(s, round(x), termOk(term) ? term : 1, false); return; }
        if (k === 'bonds') { openBond(s, round(x), bondTermOk(term) ? term : 1); return; }
        if (!posKey(s, k)) throw new Error('put: ' + k);
        putTo(s, k, x);
      },
      // списание не больше стоимости позиции: цена покупки не уходит в минус.
      // terms / bonds: по правилу снятия с самого нового лота (сумма не меньше стоимости — все лоты); изъятие без налога — seize
      take: (k, x) => {
        if (lotKey(k)) {
          if (!(x > 0) || !s[k].length) return;
          // всё и частично — по правилу снятия (с самого нового): прибыль облигаций — в налог и stats.bondSold, проценты вкладов сгорают
          if (k === 'terms') takeTerms(s, Math.min(x, lotsValue(s.terms))); else takeBonds(s, Math.min(x, lotsValue(s.bonds)));
          return;
        }
        if ((k === 'fx' && !s.fx) || (k === 'abroad' && !s.abroad)) return;
        if (!posKey(s, k)) throw new Error('take: ' + k);
        // у брокера списывается только свободная часть (замороженное не продаётся)
        const v = k === 'abroad' ? abroadFree(s) : posValue(s, k);
        if ((k === 'fx' || k === 'abroad') && !(Math.min(x, v) > 0)) return;
        takeFrom(s, k, Math.min(x, v));
      },
      // take — продажа: прибыль акций, валюты и облигаций входит в налог года. Изъятие без налога (банкротство) — только seize.
      // Новый код событий выбирает явно: продажа (take) или изъятие (seize).
      // seize — позиция и цена покупки обнуляются без налога (средний год покупки — тоже)
      seize: (k) => {
        if (lotKey(k)) { s[k] = []; return; }
        // акции компаний: все позиции без налога
        if (k === 'shares') { s.shares = {}; return; }
        if (k === 'fx') {
          if (!s.fx) return;
          s.stats.fxSold += fxValue(s) / s.priceIndex;
          s.fx.units = 0; s.cost.fx = 0; s.held.fx = null;
          return;
        }
        // зарубежный индекс: свободная часть обнуляется без декларации (без брокера — ничего); замороженное не изымается,
        // цена покупки остаётся на долю замороженных долларов
        if (k === 'abroad') {
          if (!s.abroad) return;
          const A = s.abroad, all = abroadUsd(A);
          s.stats.abroadSold += abroadFree(s) / s.priceIndex;
          s.cost.abroad = all > 0 && A.temp + A.lost > 0 ? s.cost.abroad * (A.temp + A.lost) / all : 0;
          A.usd = 0;
          return;
        }
        if (!posKey(s, k)) throw new Error('seize: ' + k);
        s[k] = 0; s.cost[k] = 0;
        if (k === 'stocks') s.held.stocks = null;
      },
      // стоимость позиции в рублях (валютный счёт — по курсу продажи, без валюты — 0; зарубежный индекс — стоимость вывода,
      // только свободной части, без брокера — 0; terms / bonds — сумма стоимостей лотов)
      value: (k) => (k === 'abroad' ? abroadFree(s) : k === 'shares' ? sharesValue(s) : posValue(s, k)),
      // «Тревожные новости»: продать все позиции по компаниям ids; { amount, note } — выручка и строка о налоге
      sellSignalled: (ids) => sellSignalled(s, ids),
      // социалка страны: есть ли она; пособие при выборе варианта «Сокращения» (emp — занятость после выбора): quote — без
      // изменения состояния, benefit — назначить на этот год (вызывать до изменения зарплаты); без социалки — 0
      social: () => !!socialOf(s),
      benefitQuote: (emp) => benefitOf(s, emp),
      benefit: (emp) => { const x = benefitOf(s, emp); s.benefit += x; return x; },
      // занятость того, кто болеет, при бесплатном лечении в стране
      freeEmp: () => freeTreat(s).emp,
      happy: (d) => { s.happiness = clamp(s.happiness + d, 0, 100); },
      loan: (name, amount, rate, years, kind) => addLoan(s, name, amount, rate, years, kind || 'consumer'),
      buyHome: (down, rate) => buyHome(s, down, rate),
      homePrice: () => homePrice(s),
      marry: (salary) => marry(s, salary),
      // брак полной семьи
      bondStart: () => bondStart(s),
      wed: (salary, bond, opts) => wed(s, salary, bond, opts),
      addPersonal: (x) => addPersonal(s, x),
      divorceQuote: (mode) => divorceQuote(s, mode),
      divorce: (mode) => divorce(s, mode),
      custodyKids: () => (s.household.split || []).filter((x) => x.to === 'other').map((x) => x.kid),
      court: (kids, cost) => court(s, kids, cost),
      // здоровье полной семьи
      insureLoan: (l) => insureLoan(s, l),
      treat: (p, mode) => treat(s, p, mode),
      lossQuote: () => lossQuote(s),
      widow: (cause, repay) => widow(s, cause, repay),
      setSitter: (kids, sitter) => kids.forEach((i) => { s.kids[i].sitter = sitter; }),
      // родители полной семьи
      parentNeed: () => (s.parents ? parentNeed(s) : 1),
      // годовая сумма в текущих ценах: base (в ценах старта) × нужда родителей
      parentSum: (base) => round(base * (s.parents ? parentNeed(s) : 1) * s.priceIndex / 1000) * 1000,
      parentsHelp: (level) => parentsHelp(s, level),
      parentsCare: (kind, sibling) => parentsCare(s, kind, sibling),
      parentsGone: (p) => parentsGone(s, p),
      // фактически списанное на родителей (всплеск, родители партнёра) — в статистику, в ценах старта
      parentSpent: (x) => { if (s.stats.parentSpent != null) s.stats.parentSpent += x / s.priceIndex; },
      moveAway: () => moveAway(s),
      // строка о брокере для «Экономика меняется» (capital-controls); чтение
      brokerNews: () => brokerNews(s),
      // бабушка и дедушка могут сидеть с малышом: родители здоровы и живут рядом
      grandma: () => !!(familyFull(s) && s.parents && s.parents.state === 'well' && s.parents.near),
      // родители живы (для подарков и пометки переезда)
      parentsAlive: () => !!(familyFull(s) && s.parents && s.parents.state !== 'gone'),
      // общий малыш младше careYears живёт с игроком (родители партнёра помогают с ним)
      sharedBaby: () => !!(s.partner && s.kids.some((k) => k.marriage === s.partner.marriage && k.livesWith !== 'other' &&
        kidAge(s, k) >= 0 && kidAge(s, k) < F.careYears)),
      bondHit: (d) => { if (s.partner && s.partner.bond != null) { s.partner.bond = clamp(s.partner.bond + d, 0, 100); } },
      // поставить событие следующим в очереди года (сразу после решаемого); параметры фиксируются сейчас,
      // месяц — месяц, в который решено событие (карточку «до срока» могли решить позже её месяца)
      queueNext: (id, params) => {
        const e = eventById(id);
        const i = resolving ? s.pending.indexOf(resolving) : 0;
        s.pending.splice(i + 1, 0, id);
        s.params[id] = params || (e.init ? e.init(s, api(s)) : {});
        if (e.phase !== 'start') {
          const w = resolving && s.when[resolving];
          const month = Math.max(w ? w.month : 2, s.cursor || 1);
          s.when[id] = { month, due: dueMonth(e, month) };
        }
      },
      annuity,
      monthSpend: () => monthSpend(s),
      pension: () => pension(s),
      tooDeep: () => consumerDebt(s) > 3 * Math.max(budget(s).income, C.startSalary * s.priceIndex),
      money,
    };
  }

  // ---------- Экономика года ----------
  function genMacro(s) {
    s.prevMacro = s.macro;
    if (countryOf(s).classic) genMacroClassic(s);
    else genMacroRegime(s);
  }

  // Экономика v1 (страна «Обычная»). Порядок вызовов rand/randn не менять: от него зависит регрессия v1.
  function genMacroClassic(s) {
    const M = C.macro;
    const prev = s.prevMacro;
    const prevInf = prev ? prev.inflation * 100 : M.baseInflation;
    const crisis = s.year >= 3 && s.year - s.lastCrisis >= 5 && rand(s) < M.crisisChance;
    let inf = prevInf * 0.5 + M.baseInflation * 0.5 + randn(s) * 1.8;
    if (crisis) inf += 3 + rand(s) * 5;
    inf = clamp(inf, 1.5, 25) / 100;
    const keyRate = clamp(inf + 0.02 + randn(s) * 0.01, 0.03, 0.3);
    const depositRate = Math.max(0.01, keyRate - 0.015);
    let shock = 0, ret;
    if (crisis) {
      shock = -(0.25 + rand(s) * 0.2);
      ret = inf + randn(s) * 0.08;
      s.rebound = 2;
      s.lastCrisis = s.year;
    } else {
      ret = inf + M.realStock + randn(s) * M.stockVol + (s.rebound > 0 ? 0.07 : 0);
      if (s.rebound > 0) s.rebound--;
    }
    ret = Math.max(ret, -0.5);
    const houseGrowth = crisis ? -0.05 + randn(s) * 0.03 : inf + M.realHouse + randn(s) * 0.04;
    s.macro = {
      inflation: inf, keyRate, depositRate, stockReturn: ret, stockShock: shock, houseGrowth, crisis, stockLoss: 0,
      layoffChance: crisis ? 0.25 : 0.03, wageIndex: 0.9, careerMult: 1, wageShock: crisis ? 0.03 : 0,
      regime: null, regimeYear: 0, regimeChanged: false,
    };
    // ставки фонда, срочных вкладов и облигаций — без rand, порядок RNG v1 не меняется
    Object.assign(s.macro, fixedRates(s, keyRate, depositRate));
    applyShock(s);
  }

  // Итог акций года с кризисным обвалом начала года (итоги года, окно «Экономика»)
  const stockTotalOf = (m) => (1 + m.stockShock) * (1 + m.stockReturn) - 1;

  function applyShock(s) {
    const m = s.macro;
    if (!m.crisis) return;
    const loss = round(s.stocks * m.stockShock);
    s.stocks += loss;
    m.stockLoss = loss;
    s.gains.year += loss;
    log(s, `Кризис! Акции упали на ${pct(-m.stockShock, 0)}.`, 'bad');
  }

  // Выбор ключа по весам { id: вероятность }
  function pickWeighted(s, weights) {
    const ids = Object.keys(weights);
    let x = rand(s);
    for (const id of ids) { x -= weights[id]; if (x < 0) return id; }
    return ids[ids.length - 1];
  }
  function regimeDuration(s, K, id) {
    const [a, b] = K.duration[id];
    return a + Math.floor(rand(s) * (b - a + 1));
  }
  // Параметры режима с поправками страны
  function regimeParams(K, id) {
    return Object.assign({}, D.REGIMES[id], (K.overrides && K.overrides[id]) || {});
  }

  // Экономика года в стране с режимами (полумарковская цепь)
  function genMacroRegime(s) {
    const K = countryOf(s);
    const reg = s.regime;
    let entered = reg.year === 0;
    if (reg.left <= 0) {
      reg.id = pickWeighted(s, K.matrix[reg.id]);
      reg.year = 0;
      reg.left = regimeDuration(s, K, reg.id);
      entered = true;
    }
    reg.year++; reg.left--;
    s.stats.regimeYears[reg.id] = (s.stats.regimeYears[reg.id] || 0) + 1;

    const R = regimeParams(K, reg.id);
    const prev = s.prevMacro;
    const prevInf = prev ? prev.inflation : R.infMean;
    const inf = clamp(0.5 * prevInf + 0.5 * R.infMean + randn(s) * R.infSd, R.infMin, R.infMax);
    const keyRate = clamp(R.keyMult * inf + R.keyPremium + (K.ratePremium || 0) + randn(s) * 0.01, R.keyMin, R.keyMax);
    const depositRate = Math.max(0.001, keyRate - 0.015);

    const crisis = entered && R.shockMax > 0;
    let shock = 0, bonus = 0;
    if (crisis) {
      shock = -(R.shockMin + rand(s) * (R.shockMax - R.shockMin));
      s.rebound = 2;
      s.reboundBonus = R.rebound;
      s.lastCrisis = s.year;
    } else if (s.rebound > 0) {
      bonus = s.reboundBonus || 0;
      s.rebound--;
    }
    const ret = Math.max(-0.6, (1 + inf) * (1 + R.stockReal + randn(s) * R.stockVol + bonus) - 1);
    const houseGrowth = (1 + inf) * (1 + R.houseReal + randn(s) * R.houseVol) - 1;

    s.macro = {
      inflation: inf, keyRate, depositRate, stockReturn: ret, stockShock: shock, houseGrowth, crisis, stockLoss: 0,
      layoffChance: R.layoff, wageIndex: R.wageIndex, careerMult: R.careerMult, wageShock: R.wageShock,
      regime: reg.id, regimeYear: reg.year, regimeChanged: entered,
    };
    Object.assign(s.macro, fixedRates(s, keyRate, depositRate));
    applyShock(s);
    fxJump(s, K, reg.id, entered);
    worldStart(s);
    capitalControls(s, entered);
  }

  // Начало года в стране с брокером (после мирового рынка): сначала разморозка временной части, если срок вышел (даже в изоляции),
  // затем при входе в режим заморозки страны — жребий. Броски — worldRand(s, 4…6), всегда все три: результат не зависит
  // ни от уровня, ни от позиции, основной RNG и поток курса не трогаются. Итог жребия — в s.macro.freeze (для новостей).
  function capitalControls(s, entered) {
    const A = s.abroad;
    s.macro.freeze = null;
    if (!A) return;
    const F = countryOf(s).broker.freeze, st = s.stats, PI = s.priceIndex, inv = levelOf(s) >= 3;
    if (A.temp > 0 && s.year >= A.until) {
      st.unfrozen += usdValue(s, A.temp) / PI;
      if (inv) log(s, D.BROKER_TEXT.unfreezeLog(A.temp), 'good');
      A.usd += A.temp; A.temp = 0; A.until = 0;
    } else if (!(A.temp > 0)) A.until = 0;
    if (!F || !entered || !(countryOf(s).broker.closed || []).includes(s.regime.id)) return;
    st.isolations++;
    const hit = worldRand(s, 4) < F.chance, forever = worldRand(s, 5) < F.forever;
    const n = F.years[0] + Math.floor(worldRand(s, 6) * (F.years[1] - F.years[0] + 1));
    if (!hit) { s.macro.freeze = { kind: 'none', usd: 0, years: null }; return; }
    const usd = A.usd, v = usdValue(s, usd) / PI;
    if (forever) { A.lost += usd; st.frozenLost += v; }
    else {
      A.temp += usd; st.frozenTemp += v;
      // срок временной части — наибольший из оставшегося и нового (пустую часть продлевать незачем)
      if (A.temp > 0) A.until = Math.max(A.until, s.year + n);
    }
    A.usd = 0;
    if (usd > 0) st.freezes++;
    s.macro.freeze = { kind: forever ? 'lost' : 'temp', usd, years: forever ? null : (A.temp > 0 ? A.until - s.year : n) };
    if (inv && usd > 0) log(s, D.BROKER_TEXT.freezeLog(s.macro.freeze), 'bad');
  }

  // Начало года в стране с валютой: прыжок курса при входе в режим с прыжком (не в первом году партии).
  // Курс прошлого хода (fx.last) ставится в endYear до дрейфа, поэтому изменение за год включает дрейф прошлого года и прыжок.
  // Случайность — из отдельного потока (fxRand), основной RNG не трогается.
  function fxJump(s, K, id, entered) {
    if (!s.fx) return;
    const J0 = K.fx.jumps && K.fx.jumps[id];
    if (!entered || !J0 || s.year === 1) return;
    const J = J0[0] + fxRand(s, 0) * (J0[1] - J0[0]);
    // переоценка валютного счёта и зарубежного индекса (без брокера — 0)
    const v0 = fxValue(s) + abroadValue(s);
    s.fx.rate *= 1 + J;
    s.fx.dev += Math.log(1 + J);
    s.gains.year += fxValue(s) + abroadValue(s) - v0;
    s.stats.fxJumps++;
    if (s.abroad) s.stats.realAbroad *= 1 + J;
    if (levelOf(s) >= 2) log(s, D.CURRENCY_TEXT.jumpLog(J, s.fx.rate), 'warn');
  }

  function rollEvents(s) {
    s.pending = [];
    s.params = {};
    s.when = {};
    s.cursor = 1;
    s.phase = 'plan';
    if (s.year === 1) return;
    if (s.macro.regimeChanged) s.pending.push('regimeChange');
    if (s.card > Math.max(budget(s).income, C.startSalary * s.priceIndex)) s.pending.push('debtCrisis');
    if (s.macro.crisis) s.pending.push('crisis');
    // «Тревожные новости» — сигналы и банкротства по компаниям из портфеля (firmsStart), без бросков
    if (s.macro.firmNews && s.macro.firmNews.length) s.pending.push('firmNews');
    if (s.employed >= 1 && rand(s) < s.macro.layoffChance) s.pending.push('layoff');
    // семейные места 5–6 — только в полной семье; в «Обычной» RNG на них не тратится.
    // pre — то, что слот решил при броске (кто болеет, причина утраты), для init событий
    const pre = {};
    if (familyFull(s)) familySlots(s, pre);
    if (rand(s) < C.eventChance) {
      const g = api(s);
      const mode = countryOf(s).family;
      const pool = D.EVENTS.filter((e) => !e.forced && !e.slot && (!e.family || e.family === mode) && e.id !== s.lastEvent &&
        !(e.once && s.used.includes(e.id)) && (!e.cond || e.cond(s, g)));
      const total = pool.reduce((a, e) => a + (e.weight || 1), 0);
      let x = rand(s) * total;
      for (const e of pool) {
        x -= e.weight || 1;
        if (x <= 0) { s.pending.push(e.id); s.lastEvent = e.id; break; }
      }
    }
    // параметры событий фиксируются сразу, чтобы текст и выбор совпадали
    const g = api(s);
    s.pending.forEach((id) => {
      const e = eventById(id);
      s.params[id] = e.init ? e.init(s, g, pre[id] || {}) : (pre[id] || {});
    });
    // месяцы событий ленты (февраль–декабрь) — из отдельного потока, по неубыванию в порядке очереди
    const lane = s.pending.filter((id) => !isNews(id));
    const months = lane.map((id, k) => 2 + Math.floor(monthRand(s, k) * 11)).sort((a, b) => a - b);
    lane.forEach((id, k) => { s.when[id] = { month: months[k], due: dueMonth(eventById(id), months[k]) }; });
    if (s.pending.some(isNews)) s.phase = 'news';
  }

  // Новость года: окно до планирования, без срока ответа
  const isNews = (id) => eventById(id).phase === 'start';
  // Месяц срока ответа события, пришедшего в месяц month: не раньше его месяца и не позже декабря
  function dueMonth(e, month) {
    const d = e.due;
    if (typeof d === 'number') return Math.min(12, month + d);
    if (d && typeof d === 'object') return clamp(d.by, month, 12);
    return month;   // ложная срочность и уведомление — в своём месяце
  }

  // Место 5: развод (бросок, если брак шёл весь прошлый год), затем опека; иначе внезапная смерть партнёра; иначе тяжёлая болезнь
  // игрока, затем партнёра; затем рождение. Тяжёлый удар в год — не больше одного: первый выпавший обрывает остальные броски.
  // Место 6: одна развилка, иначе одна возможность. Порядок вызовов RNG фиксирован: развод, жребий опеки по детям; иначе смерть,
  // болезнь игрока, болезнь партнёра, рождение, затем возможность (только если развилок нет). «Кто сидит с малышом» и «Утрата»
  // от болезни ставятся при решении (queueNext). pre — параметры событий, решённые при броске.
  // Родители бросаются первыми (шаг здоровья, затем всплеск), чтобы их броски не зависели от тяжёлых ударов,
  // а в очередь встают после тяжёлых ударов и до рождения. Место 6: встреча | kidTalk | parentsGift | inLaws — первая выпавшая.
  function familySlots(s, pre) {
    const par = parentRoll(s);
    const pushParents = () => { par.forEach((id) => s.pending.push(id)); };
    const pd = divorceChance(s);
    if (pd > 0 && rand(s) < pd) {
      // в год развода рождения и возможностей нет, развилки — как обычно (кроме детей, уходящих к партнёру)
      s.household.split = custodyPlan(s);
      s.pending.push('divorce');
      if (s.household.split.some((x) => x.to === 'other')) s.pending.push('custody');
      pushParents();
      const fork = familyFork(s);
      if (fork) s.pending.push(fork.id);
      return;
    }
    if (s.partner && rand(s) < accidentChance(s)) {
      // в год утраты рождения и возможностей нет, развилки — как обычно
      s.pending.push('loss');
      pre.loss = { cause: 'sudden' };
      pushParents();
      const fork = familyFork(s);
      if (fork) s.pending.push(fork.id);
      return;
    }
    if (rand(s) < illChance(s)) { s.pending.push('diagnosis'); pre.diagnosis = { who: 'self' }; }
    else if (s.partner && rand(s) < illChance(s)) { s.pending.push('diagnosis'); pre.diagnosis = { who: 'partner' }; }
    pushParents();
    const pb = birthChance(s);
    if (pb > 0 && rand(s) < pb) s.pending.push('birth');
    const fork = familyFork(s);
    if (fork) { s.pending.push(fork.id); return; }
    const n0 = s.pending.length;
    if (!s.partner) {
      if (s.household.suitor || rand(s) < meetChance(s)) s.pending.push('meet');
    } else if (s.household.kidPlans === 'notNow' && s.age <= F.kidTalkMaxAge) {
      if (rand(s) < F.kidTalkChance) s.pending.push('kidTalk');
    }
    if (s.pending.length > n0) return;
    // возможности родителей: rand — только если условие выполнено
    if (giftReady(s)) { if (rand(s) < FP.downGift.chance) s.pending.push('parentsGift'); }
    if (s.pending.length === n0 && s.partner && rand(s) < FP.inLaws.chance) s.pending.push('inLaws');
  }
  // Броски родителей года: один rand шага; всплеск (бедные и средние, шаги help и care) — второй rand, если шаг не к утрате.
  // Возвращает id событий места 5 по порядку. У обеспеченных шаг well → help — без события: запись в журнал.
  function parentRoll(s) {
    const P = s.parents;
    if (!P || P.state === 'gone') return [];
    const out = [];
    const { step, sudden } = parentChances(s);
    const x = rand(s);
    let par = null;
    if (x < sudden) par = 'parentsLoss';
    else if (x < sudden + step) par = P.state === 'well' ? 'parentsHelp' : P.state === 'help' ? 'parentsCare' : 'parentsLoss';
    if ((P.state === 'help' || P.state === 'care') && P.wealth !== 'rich' && par !== 'parentsLoss' && rand(s) < FP.ask.chance) out.push('parentsAsk');
    if (par === 'parentsHelp' && P.wealth === 'rich') {
      setParentState(s, 'help');
      log(s, D.PARENTS_TEXT.richLog, 'info');
      par = null;
    }
    if (par) out.unshift(par);
    return out;
  }
  // «Родители помогут со взносом»: обеспеченные родители живы, помощи ещё не было, квартиры нет, игроку не больше maxAge
  const giftReady = (s) => !!(s.parents && s.parents.wealth === 'rich' && s.parents.state !== 'gone' && !s.parents.gift &&
    !s.home && s.age <= FP.downGift.maxAge);
  // Новый шаг здоровья родителей: шаг, пик для итогов; родители перестали быть здоровыми — малыш от бабушки к няне
  function setParentState(s, state) {
    const P = s.parents;
    const wasWell = P.state === 'well';
    P.state = state;
    if (state === 'help' || state === 'care') P.peak = state === 'care' || P.peak === 'care' ? 'care' : 'help';
    if (wasWell) leaveWell(s);
  }
  // Малыш до careYears, с которым сидели бабушка и дедушка, переходит к няне; text — запись в журнал (по причине)
  function leaveWell(s, text) {
    let n = 0;
    s.kids.forEach((k) => {
      const age = kidAge(s, k);
      if (k.sitter === 'grandma' && age >= 0 && age < F.careYears) { k.sitter = 'nanny'; n++; }
    });
    if (n) log(s, text || D.PARENTS_TEXT.grandmaLog, 'warn');
  }
  // Уход партнёра переходит к сиделке (развод или утрата партнёра)
  function carerGone(s) {
    const P = s.parents;
    if (P && P.state === 'care' && P.care === 'partner') { P.care = 'nurse'; log(s, D.PARENTS_TEXT.partnerGoneLog, 'warn'); }
  }
  // Ответ на «Родителям нужна помощь»: шаг help и первый уровень помощи
  function parentsHelp(s, level) {
    setParentState(s, 'help');
    s.parents.help = has(FP.help, level) ? level : 'none';
  }
  // Ответ на «Родителям нужен уход»: шаг care, вид ухода, помощь брата или сестры, счастье, возраст начала ухода
  function parentsCare(s, kind, sibling) {
    const P = s.parents;
    setParentState(s, 'care');
    P.care = kind;
    P.sibling = !!sibling;
    s.happiness = clamp(s.happiness + (FP.careHappy[kind] || 0), 0, 100);
    if (s.stats.careAge == null) s.stats.careAge = s.age;
  }
  // Ответ на «Родителей не стало»: наследство (на счёт и в личную долю), похороны по обычному правилу, счастье, итоги
  function parentsGone(s, p) {
    const P = s.parents;
    if (p.inherit > 0) { s.cash += p.inherit; addPersonal(s, p.inherit); }
    payEvent(s, p.funeral);
    s.stats.parentSpent += p.funeral / s.priceIndex;
    s.happiness = clamp(s.happiness + FP.lossHappy, 0, 100);
    if (P.state === 'well') leaveWell(s, D.PARENTS_TEXT.grandmaGoneLog);
    P.state = 'gone';
    P.care = null;
    P.goneAge = s.age;
    P.inherit = p.inherit / s.priceIndex;
  }
  // Переезд ради повышения: родители дальше живут далеко, уход своими силами переходит к сиделке
  function moveAway(s) {
    const P = s.parents;
    if (!familyFull(s) || !P || P.state === 'gone') return;
    P.near = false;
    // далеко бабушка и дедушка с малышом не сидят
    leaveWell(s, D.PARENTS_TEXT.grandmaFarLog);
    if (P.state === 'care' && (P.care === 'self' || P.care === 'partner')) { P.care = 'nurse'; log(s, D.PARENTS_TEXT.moveLog, 'warn'); }
  }

  function startYear(s) {
    // переводы прошлого хода — для «Как в прошлом году»; RNG не трогается
    s.lastPlan = s.plan.moves;
    s.plan = { moves: [], repeated: false };
    s.extraIncome = 0;
    s.benefit = 0;
    s.yearEvents = [];
    genMacro(s);
    fixedNewYear(s);
    firmsStart(s);
    rollEvents(s);
  }

  // Начало года в стране с компаниями (после экономики года, до очереди событий): обвал по множителю отрасли, затем по местам
  // в порядке отраслей — выход новой компании, исход беды (банкротство или отскок), новая беда, сигнал беды или ложная тревога
  // с просадкой цены. Все броски — firmRand, от позиции и уровня не зависят. Позиции игрока меняют только стоимость
  // (в прибыль за год); сигналы и банкротства по своим — в s.macro.firmNews (новость года); журнал — с «Инвестора».
  function firmsStart(s) {
    if (!s.firms) return;
    const m = s.macro, st = s.stats, T = D.FIRM_TEXT, PI = s.priceIndex, inv = levelOf(s) >= 3;
    const news = m.firmNews = [];
    // изменение стоимости позиций в начале года (обвал, просадки, отскок, банкротства) — для строки итогов года
    m.sharesStart = 0;
    const bad = D.BAD_REGIMES.includes(m.regime);
    // год входа в плохой режим (первый год партии — не вход: режим не сменился, а начался)
    const entered = bad && m.regimeChanged && s.year > 1;
    const gain = (id, f) => { const d = sharesMove(s, id, f); s.gains.year += d; m.sharesStart += d; return d; };
    if (m.crisis) s.firms.forEach((f) => { if (f.state !== 'gone') gain(f.id, Math.max(0.05, 1 + m.stockShock * sectorOf(f).shock)); });
    s.firms.forEach((f0, slot) => {
      let f = f0;
      const k0 = 16 * slot;
      if (f.state === 'gone') {
        if (s.year < f.relist) return;
        f = s.firms[slot] = newFirm(s, slot, f.sector);
        if (inv) log(s, T.log.listed(f.name, sectorOf(f).name), 'info');
      }
      const S = sectorOf(f), held = () => s.shares[f.id] && s.shares[f.id].value >= 1;
      // исход беды: банкротство (позиция — продажа за 0) или отскок
      if (f.state === 'trouble' && f.left <= 0) {
        if (firmRand(s, k0 + 2) < FC.bust.chance + (f.debt === 'high' ? FC.bust.high : 0)) {
          st.firmBusts++;
          if (!f.signalled) st.bustNoSignal++;
          const p = s.shares[f.id];
          if (p) {
            const lost = p.value;
            realize(s, -p.cost, p.held);
            s.gains.year -= lost; m.sharesStart -= lost;
            delete s.shares[f.id];
            if (lost >= 1) { st.bustsHeld++; st.sharesLost += lost / PI; news.push({ kind: 'bust', id: f.id, name: f.name, lost }); }
          }
          f.state = 'gone'; f.relist = s.year + pickInt(FC.relist, firmRand(s, k0 + 8)); f.ret = null;
          if (inv) log(s, T.log.bust(f.name), 'bad');
          return;
        }
        const b = pickIn(FC.bust.bounce, firmRand(s, k0 + 12));
        gain(f.id, 1 + b);
        f.state = 'ok'; f.left = 0;
        if (inv) log(s, T.log.bounce(f.name, b), 'good');
        return;
      }
      // новая беда у здоровой компании: шанс от долга, качества и режима
      if (f.state === 'ok') {
        const B = FC.trouble;
        const chance = B.base * B.debt[f.debt] * (B.qualityTop - f.quality) * (entered ? B.entry : bad ? B.bad : 1);
        if (firmRand(s, k0) < chance) { f.state = 'trouble'; f.left = pickInt(B.years, firmRand(s, k0 + 1)); st.firmTroubles++; }
      }
      // сигнал: у беды — каждый её год, у здоровой — ложная тревога; текст из одного списка, просадка сразу
      let fake = false;
      if (f.state === 'trouble') f.left--;
      else if (firmRand(s, k0 + 5) < FC.signal.falseChance * (bad ? FC.signal.falseBad : 1)) fake = true;
      else return;
      const text = T.signals[Math.floor(firmRand(s, k0 + 6) * T.signals.length)];
      const dip = pickIn(fake ? FC.signal.falseDip : FC.signal.dip, firmRand(s, k0 + 7));
      f.signal = { year: s.year, text, fake, dip };
      if (!fake) f.signalled = true;
      st.firmSignals++; if (fake) st.firmFalse++;
      const had = held();
      gain(f.id, 1 - dip);
      if (had && s.shares[f.id]) { st.signalsHeld++; news.push({ kind: 'signal', id: f.id, name: f.name, text, dip, value: s.shares[f.id].value }); }
      if (inv) log(s, T.log.signal(f.name, text), 'warn');
    });
  }

  // Начало года, после экономики года: срочные вклады с вышедшим сроком продлеваются по новой ставке
  // (сумма на начало срока — текущая сумма, цена покупки прежняя), облигации переоцениваются по новой кривой (процентный риск).
  // Без случайных чисел; без лотов ничего не делает.
  function fixedNewYear(s) {
    const m = s.macro;
    s.terms.forEach((l) => {
      if (l.ends >= s.year) return;
      l.rate = m.termRates[l.term]; l.base = l.value; l.ends = s.year + l.term - 1;
      log(s, D.FIXED_TEXT.renewLog(l.value, l.term, l.rate), 'info');
    });
    s.bonds.forEach((b) => { s.gains.year += revalue(s, b, b.ends - s.year + 1, m.keyRate); });
  }

  // ---------- События ----------
  const eventById = (id) => D.EVENTS.find((e) => e.id === id);

  // id события очереди: без id — первое; id не в очереди — null
  const pendingId = (s, id) => (id == null ? s.pending[0] : (s.pending.includes(id) ? id : undefined));
  // Как подаётся событие: news — новость года; toast — уведомление (ровно один доступный вариант у события ленты);
  // now — «сейчас»; scam — ложная срочность; due — «до срока». Пометка modal — окно «сейчас» даже с одним вариантом.
  function eventKind(e, choices) {
    if (e.phase === 'start') return 'news';
    if (choices.filter((c) => !c.disabled).length === 1 && !e.modal) return 'toast';
    if (e.due === 'scam') return 'scam';
    if (e.due === 0) return 'now';
    return 'due';
  }

  function currentEvent(s, id) {
    const pid = pendingId(s, id);
    if (pid == null) return null;
    const e = eventById(pid);
    const g = api(s), p = s.params[e.id] || {};
    const choices = (typeof e.choices === 'function' ? e.choices(s, g, p) : e.choices).map((c) => ({
      label: typeof c.label === 'function' ? c.label(s, g, p) : c.label,
      note: c.note || '',
      disabled: !!c.disabled,
    }));
    const w = s.when[e.id];
    const kind = eventKind(e, choices);
    // stop — месяц, в который лента остановится на событии: срок у «до срока», иначе месяц события
    return { id: e.id, icon: e.icon || '•', title: e.title, text: e.text(s, g, p), choices,
      kind, month: w ? w.month : null, due: e.due == null ? null : e.due, deadline: w ? w.due : null,
      stop: w ? (kind === 'due' ? w.due : w.month) : null,
      timeout: e.due === 'scam' ? e.timeout : null };
  }

  let resolving = null;   // id события, которое сейчас решается (для queueNext)
  // месяц решения события ленты: max(месяц события, бегунок); вне ленты — null.
  // От него зависят оплата трат (payHeavy) и проценты за оставшиеся месяцы (laneDebt, l.month)
  let laneMonth = null;
  function resolveEvent(s, index, id) {
    const pid = pendingId(s, id);
    if (pid == null) return null;
    const e = eventById(pid);
    const g = api(s), p = s.params[e.id] || {};
    const list = typeof e.choices === 'function' ? e.choices(s, g, p) : e.choices;
    const c = list[index];
    if (!c || c.disabled) return null;
    const cardBefore = s.card;
    // снимок до решения: деньги события и «чем заплачено»; доход семьи — для признака «крупное» (RNG не тратится)
    const before = wallet(s), worthBefore = netWorth(s), income = budget(s).income;
    const w = s.when[e.id];
    resolving = e.id;
    laneMonth = s.phase === 'live' ? Math.max(w ? w.month : s.cursor, s.cursor) : null;
    const month = laneMonth;
    let result;
    try { result = c.run(s, g, p) || ''; } finally { resolving = null; laneMonth = null; }
    const toCard = s.card - cardBefore;
    if (month != null && toCard > 0) {
      s.laneDebt.card += toCard;
      s.laneDebt.part += toCard * (12 - month) / 12;
    }
    if (toCard > 0 && !/кредитк/.test(result)) result += ` Денег не хватило — ${money(toCard)} ушло в долг по кредитке.`;
    if (!s.used.includes(e.id)) s.used.push(e.id);
    s.pending.splice(s.pending.indexOf(e.id), 1);
    delete s.when[e.id];
    // последняя новость года решена — планирование
    if (s.phase === 'news' && !s.pending.some(isNews)) s.phase = 'plan';
    log(s, `${e.title}: ${c.label.replace(/\s*\(.*\)$/, '')}.`, 'event');
    const lesson = typeof e.lesson === 'function' ? e.lesson(s, g, p) : e.lesson;
    const moneyOf = Math.round(netWorth(s) - worthBefore), paid = walletDiff(before, wallet(s));
    const big = moneyOf !== 0 && Math.abs(moneyOf) >= C.bigEventShare * Math.max(0, income);
    const rec = { id: e.id, icon: e.icon || '•', title: e.title, choice: c.label.replace(/\s*\(.*\)$/, ''), month,
      money: moneyOf, paid, result, lesson: lesson || '', big };
    s.yearEvents.push(rec);
    return { id: e.id, title: e.title, icon: e.icon, result, lesson, money: moneyOf, paid, big, month, index: s.yearEvents.length - 1 };
  }

  // Истечение ложной срочности: безопасный вариант и текст истечения. Не ложная срочность — null.
  function timeoutEvent(s, id) {
    const pid = pendingId(s, id);
    if (pid == null) return null;
    const e = eventById(pid);
    if (e.due !== 'scam') return null;
    const r = resolveEvent(s, e.timeout, e.id);
    if (!r) return null;
    r.result += ' ' + e.timeoutText;
    r.timedOut = true;
    s.yearEvents[r.index].result = r.result;
    return r;
  }

  // Переход к ленте: только из планирования. Условия событий ленты проверяются один раз по состоянию после планирования;
  // ложные уходят из очереди без журнала и без отметки «случилось», RNG не возвращается.
  function liveYear(s) {
    if (s.over || s.phase !== 'plan') return false;
    const g = api(s);
    s.pending = s.pending.filter((id) => {
      const e = eventById(id);
      if (!e.cond || e.cond(s, g)) return true;
      delete s.params[id]; delete s.when[id];
      return false;
    });
    s.phase = 'live';
    s.cursor = 1;
    return true;
  }

  // Ближайшая остановка ленты: месяц нерешённого «сейчас», ложной срочности или уведомления, срок карточки «до срока».
  // Остановка, которую бегунок уже прошёл (карточка стала уведомлением после решений на ленте), — в текущем месяце.
  function nextStop(s) {
    let stop = null;
    s.pending.forEach((id) => {
      const w = s.when[id];
      if (!w) return;
      const m = Math.max(s.cursor, currentEvent(s, id).stop);
      if (stop == null || m < stop) stop = m;
    });
    return stop;
  }

  // Сдвинуть бегунок ленты к месяцу month, но не дальше первой остановки. Возвращает новый месяц бегунка.
  function advance(s, month) {
    if (s.phase !== 'live') return s.cursor;
    const stop = nextStop(s);
    const to = clamp(Math.round(month), s.cursor, 12);
    s.cursor = stop == null ? to : Math.min(to, Math.max(stop, s.cursor));
    return s.cursor;
  }

  // ---------- Действия игрока ----------
  function ok(msg) { return { ok: true, msg }; }
  function fail(msg) { return { ok: false, msg }; }

  const maxConsumerLoan = (s) => {
    const b = budget(s);
    return Math.max(0, round((b.income - (consumerDebt(s) - s.card)) / 10000) * 10000);
  };

  const ACTIONS = {
    lifestyle(s, i) {
      if (!D.LIFESTYLES[i]) return fail('Нет такого уровня');
      s.lifestyle = i;
      return ok(`Уровень жизни: ${D.LIFESTYLES[i].name}`);
    },
    deposit(s, a) {
      a = Math.min(round(a), s.cash);
      if (!(a > 0)) return fail('Нет свободных наличных');
      s.cash -= a; putTo(s, 'deposit', a);
      return ok(`На вклад: ${money(a)}`);
    },
    withdraw(s, a) {
      a = Math.min(round(a), s.deposit);
      if (!(a > 0)) return fail('На вкладе пусто');
      takeFrom(s, 'deposit', a); s.cash += a;
      return ok(`Снято со вклада: ${money(a)}`);
    },
    buyStocks(s, a) {
      a = Math.min(round(a), s.cash);
      if (!(a > 0)) return fail('Нет свободных наличных');
      s.cash -= a; putTo(s, 'stocks', a);
      return ok(`Куплено акций: ${money(a)}`);
    },
    sellStocks(s, a) {
      a = Math.min(round(a), s.stocks);
      if (!(a > 0)) return fail('Акций нет');
      const mk = taxMark(s);
      takeFrom(s, 'stocks', a); s.cash += a;
      if (s.macro.crisis) s.stats.panicSold++;
      return ok(`Продано акций: ${money(a)}` + taxNote(s, mk));
    },
    // валютный счёт (уровень «Вкладчик», только в стране с валютой): сумма в рублях, по курсу банка со спредом
    buyFx(s, a) {
      if (!s.fx) return fail(D.CURRENCY_TEXT.noCountry);
      a = Math.min(round(a), s.cash);
      if (!(a > 0)) return fail('Нет свободных наличных');
      const u0 = s.fx.units;
      s.cash -= a; fxBuy(s, a);
      return ok(D.CURRENCY_TEXT.bought(a, s.fx.units - u0));
    },
    // продажа на сумму, которую нужно получить; не больше стоимости счёта; паникой не считается
    sellFx(s, a) {
      if (!s.fx) return fail(D.CURRENCY_TEXT.noCountry);
      a = Math.min(round(a), fxValue(s));
      if (!(a > 0)) return fail(D.CURRENCY_TEXT.empty);
      const u0 = s.fx.units, mk = taxMark(s);
      fxSell(s, a); s.cash += a;
      return ok(D.CURRENCY_TEXT.sold(a, u0 - s.fx.units) + taxNote(s, mk));
    },
    // зарубежный индекс (уровень «Инвестор», только в стране с брокером): сумма в рублях, комиссия перевода и спред внутри сделки
    buyAbroad(s, a) {
      if (!s.abroad) return fail(D.BROKER_TEXT.noCountry);
      // переводы закрыты (изоляция, валютный контроль) — отказ с причиной, наличные не меняются
      if (!brokerOpen(s)) return fail(D.BROKER_TEXT.closed[brokerWhy(s)]);
      a = Math.min(round(a), s.cash);
      if (!(a > 0)) return fail('Нет свободных наличных');
      s.cash -= a;
      const r = abroadBuy(s, a);
      return ok(D.BROKER_TEXT.bought(a, r.usd, r.fee, r.spread));
    },
    // вывод на сумму, которую нужно получить; не больше свободной стоимости (замороженное не продаётся); паникой не считается
    sellAbroad(s, a) {
      if (!s.abroad) return fail(D.BROKER_TEXT.noCountry);
      if (!(abroadValue(s) > 0)) return fail(D.BROKER_TEXT.empty);
      if (!(abroadFree(s) > 0)) return fail(D.BROKER_TEXT.allFrozen);
      a = Math.min(round(a), abroadFree(s));
      if (!(a > 0)) return fail(D.BROKER_TEXT.empty);
      const mk = declMark(s);
      const u = abroadSell(s, a); s.cash += a;
      return ok(D.BROKER_TEXT.sold(a, u) + declNote(s, mk));
    },
    // акции компании (уровень «Инвестор», страна с компаниями): покупка на сумму из наличных, продажа на сумму, которую нужно
    // получить (не больше позиции); без комиссий, продажа — не паника, налог — по правилу продажи
    buyShares(s, a, id) {
      const T = D.FIRM_TEXT;
      if (!s.firms) return fail(T.noCountry);
      const f = listedFirm(s, id);
      if (!f) return fail(T.notListed);
      a = Math.min(round(a), s.cash);
      if (!(a > 0)) return fail('Нет свободных наличных');
      s.cash -= a; putTo(s, 'shares', a, f.id);
      return ok(T.bought(f.name, a));
    },
    sellShares(s, a, id) {
      const T = D.FIRM_TEXT;
      if (!s.firms) return fail(T.noCountry);
      const f = listedFirm(s, id);
      if (!f) return fail(T.notListed);
      const p = s.shares[f.id];
      a = Math.min(round(a), p ? p.value : 0);
      if (!(a > 0)) return fail(T.noPosition);
      const mk = taxMark(s);
      takeFrom(s, 'shares', a, f.id); s.cash += a;
      return ok(T.sold(f.name, a) + taxNote(s, mk));
    },
    // фонд ликвидности (уровень «Вкладчик»): положить и забрать без потерь
    buyFund(s, a) {
      a = Math.min(round(a), s.cash);
      if (!(a > 0)) return fail('Нет свободных наличных');
      s.cash -= a; putTo(s, 'fund', a);
      return ok(D.FIXED_TEXT.fundIn(a));
    },
    sellFund(s, a) {
      a = Math.min(round(a), s.fund);
      if (!(a > 0)) return fail(D.FIXED_TEXT.fundEmpty);
      takeFrom(s, 'fund', a); s.cash += a;
      return ok(D.FIXED_TEXT.fundOut(a));
    },
    // срочный вклад: открыть на срок (1 или 3 года) с продлением или без, закрыть досрочно, переключить продление
    openTerm(s, a, term, renew) {
      term = +term;
      if (!termOk(term)) return fail(D.FIXED_TEXT.noTerm);
      a = Math.min(round(a), s.cash);
      if (!(a > 0)) return fail('Нет свободных наличных');
      s.cash -= a;
      const l = openLot(s, a, term, renew);
      return ok(D.FIXED_TEXT.opened(a, term, l.rate));
    },
    // в наличные — сумма на начало срока, проценты текущего срока сгорают
    closeTerm(s, id) {
      const l = s.terms.find((x) => x.id === +id);
      if (!l) return fail(D.FIXED_TEXT.noDeposit);
      const burn = l.value - l.base;
      s.cash += l.base;
      s.stats.termLost += burn / s.priceIndex;
      s.terms = s.terms.filter((x) => x !== l);
      return ok(D.FIXED_TEXT.closed(l.base, burn));
    },
    termRenew(s, id) {
      const l = s.terms.find((x) => x.id === +id);
      if (!l) return fail(D.FIXED_TEXT.noDeposit);
      l.renew = !l.renew;
      return ok(D.FIXED_TEXT.renewSet(l.renew));
    },
    // облигации: купить выпуск по номиналу с купоном = доходности срока года; продать целиком по текущей стоимости (не паника)
    buyBond(s, a, term) {
      term = +term;
      if (!bondTermOk(term)) return fail(D.FIXED_TEXT.noTerm);
      a = Math.min(round(a), s.cash);
      if (!(a > 0)) return fail('Нет свободных наличных');
      s.cash -= a;
      const b = openBond(s, a, term);
      return ok(D.FIXED_TEXT.bought(a, term, b.coupon));
    },
    sellBond(s, id) {
      const b = s.bonds.find((x) => x.id === +id);
      if (!b) return fail(D.FIXED_TEXT.noBond);
      const gain = b.value - b.cost, mk = taxMark(s);
      s.cash += b.value;
      s.stats.bondSold += gain / s.priceIndex;
      realize(s, gain, bondYear(b));
      s.bonds = s.bonds.filter((x) => x !== b);
      return ok(D.FIXED_TEXT.sold(b.value, gain) + taxNote(s, mk));
    },
    payCard(s, a) {
      a = Math.min(round(a), s.cash, s.card);
      if (!(a > 0)) return fail(s.card <= 0 ? 'Долга по кредитке нет' : 'Нет наличных');
      s.cash -= a; s.card -= a;
      if (s.card < 1) {
        s.card = 0; log(s, 'Кредитка погашена полностью!', 'good');
        // стартовый долг «Должника» закрыт сам — впервые и до реструктуризации или банкротства
        if (s.stats.startCard && s.stats.startCardFreeAge == null && !s.stats.startCardLost) s.stats.startCardFreeAge = s.age;
      }
      return ok(`Погашено по кредитке: ${money(a)}`);
    },
    prepay(s, id, a) {
      const l = s.loans.find((x) => x.id === id);
      if (!l) return fail('Кредит не найден');
      a = Math.min(round(a), s.cash, l.balance);
      if (!(a > 0)) return fail('Нет наличных');
      s.cash -= a; l.balance -= a;
      if (l.balance < 1) {
        s.loans = s.loans.filter((x) => x !== l);
        log(s, `Кредит «${l.name}» закрыт досрочно!`, 'good');
      }
      return ok(`Досрочно погашено: ${money(a)}`);
    },
    takeLoan(s, a) {
      const max = maxConsumerLoan(s);
      if (s.flags.bankruptYear && s.year - s.flags.bankruptYear < 5) return fail('После банкротства банки 5 лет не дают кредиты');
      a = Math.min(round(a), max);
      if (!(a >= 10000)) return fail('Банк отказал: слишком большая долговая нагрузка или сумма меньше 10 тыс ₽');
      addLoan(s, 'Потребкредит', a, s.macro.keyRate + C.consumerSpread, C.consumerYears, 'consumer');
      s.cash += a;
      return ok(`Получено в кредит: ${money(a)}`);
    },
    buyHome(s, down) {
      if (s.home) return fail('Квартира уже есть');
      return buyHome(s, down);
    },
    sellHome(s) {
      if (!s.home) return fail('Квартиры нет');
      const proceeds = round(s.home.value * (1 - C.sellCost));
      const mortgage = s.loans.filter((l) => l.kind === 'mortgage').reduce((a, l) => a + l.balance, 0);
      // личная квартира продана в браке: её личная часть переходит в личную долю деньгами
      if (s.home.personal && s.partner && s.partner.personal != null) {
        s.partner.personal += (proceeds - (s.partner.homeDebt0 || 0)) / s.priceIndex;
        s.partner.homeDebt0 = null;
      }
      s.loans = s.loans.filter((l) => l.kind !== 'mortgage');
      s.home = null;
      s.cash += proceeds;
      pay(s, mortgage);
      log(s, `Квартира продана за ${money(proceeds)}, ипотека ${money(mortgage)} погашена.`, 'warn');
      return ok(`Квартира продана. На руки: ${money(proceeds - mortgage)}`);
    },
    course(s) {
      if (s.cooldowns.course > 0) return fail(`Следующее обучение через ${s.cooldowns.course} г.`);
      const cost = round(C.courseCost * s.priceIndex / 1000) * 1000;
      pay(s, cost);
      s.courseBoost = C.courseBoost;
      s.cooldowns.course = C.courseCooldown;
      s.happiness = clamp(s.happiness - 2, 0, 100);
      log(s, `Оплачено обучение: ${money(cost)}.`, 'info');
      return ok(`Обучение оплачено (${money(cost)}). Прибавка — в конце года.`);
    },
    jobHunt(s) {
      if (s.cooldowns.job > 0) return fail(`Снова искать работу можно через ${s.cooldowns.job} г.`);
      if (s.employed < 1) return fail('Сначала нужно закрепиться на текущем месте');
      s.cooldowns.job = C.jobCooldown;
      if (rand(s) < C.jobChance) {
        const k = (s.age < 45 ? 0.08 : 0.04) + rand(s) * 0.12;
        s.salary = round(s.salary * (1 + k));
        s.happiness = clamp(s.happiness + 3, 0, 100);
        log(s, `Новая работа: зарплата +${pct(k, 0)}.`, 'good');
        return ok(`Успех! Новая работа, зарплата +${pct(k, 0)}.`);
      }
      s.happiness = clamp(s.happiness - 2, 0, 100);
      log(s, 'Поиск работы ничего не дал.', 'info');
      return fail('Собеседования не принесли лучшего предложения. Попробуй позже.');
    },
    insurance(s) {
      s.insurance = !s.insurance;
      return ok(s.insurance ? 'ДМС оформлен' : 'ДМС отключён');
    },
    // траты на детей: base / good / best — действует на бюджет текущего года
    kidSpend(s, level) {
      if (!familyFull(s)) return fail(F.fullOnly);
      if (!has(F.spend, level)) return fail('Нет такого уровня');
      s.household.kidSpend = level;
      return ok(`Траты на детей: ${F.spend[level].name.toLowerCase()}`);
    },
    // планы на детей: notNow / ready — действуют со следующего броска рождения
    kidPlans(s, plan) {
      if (!familyFull(s)) return fail(F.fullOnly);
      if (!has(F.plans, plan)) return fail('Нет таких планов');
      s.household.kidPlans = plan;
      return ok(`Планы на детей: ${F.plans[plan].name.toLowerCase()}`);
    },
    // помощь родителям: none / some / much — действует на бюджет текущего года (пока родителям нужна помощь)
    // и на шансы шагов со следующего броска
    parentHelp(s, level) {
      if (!familyFull(s) || !s.parents) return fail(F.fullOnly);
      if (!has(FP.help, level)) return fail('Нет такого уровня');
      if (s.parents.wealth === 'rich') return fail(D.PARENTS_TEXT.noHelpFail);
      s.parents.help = level;
      return ok(`Помощь родителям: ${FP.help[level].name.toLowerCase()}`);
    },
    // страховка жизни семьи: переключатель, действует на бюджет текущего года
    lifeInsurance(s) {
      if (!familyFull(s)) return fail(F.fullOnly);
      s.health.life = !s.health.life;
      return ok(s.health.life ? D.HEALTH_TEXT.lifeOn : D.HEALTH_TEXT.lifeOff);
    },
    // «Как в прошлом году»: повтор переводов прошлого хода долями от текущих наличных
    repeatPlan(s) { return repeatMoves(s); },
  };

  function act(s, name, ...args) {
    if (s.over) return fail('Игра окончена');
    // действия — только при планировании: не при новостях года и не на ленте
    if (s.phase === 'live') return fail('Год уже идёт: решай события на ленте');
    if (s.phase === 'news' || s.pending.some(isNews)) return fail('Сначала реши событие');
    const fn = ACTIONS[name];
    if (!fn) return fail('Неизвестное действие');
    const need = D.ACTION_LEVELS[name] || 1;
    if (need > levelOf(s)) return fail(`Откроется на уровне «${levelName(need)}»`);
    // переводы из наличных записываются долей от наличных — для «Как в прошлом году» (RNG и деньги не трогаются)
    const cash0 = s.cash;
    const r = fn(s, ...args);
    if (r.ok && PLAN_MOVES.includes(name) && cash0 > 0) {
      // opt — аргументы после суммы (срок, продление); у переводов без них поля нет
      const mv = { act: name, share: (cash0 - s.cash) / cash0 };
      if (args.length > 1) mv.opt = args.slice(1);
      s.plan.moves.push(mv);
    }
    return r;
  }
  // Переводы хода, которые повторяет «Как в прошлом году»
  const PLAN_MOVES = ['payCard', 'deposit', 'buyFund', 'openTerm', 'buyBond', 'buyFx', 'buyStocks', 'buyShares', 'buyAbroad'];
  // Подпись перевода: строка или функция от аргументов после суммы (у акций компании — название и отрасль по id)
  const moveLabel = (map, m, s) => (typeof map[m.act] === 'function'
    ? map[m.act](...(m.act === 'buyShares' ? [firmTitle(s, (m.opt || [])[0])] : (m.opt || []))) : map[m.act]);
  // «Как в прошлом году»: переводы прошлого хода в том же порядке, каждый — та же доля от текущих наличных.
  // Невозможный перевод пропускается; раз за ход; без случайных чисел.
  function repeatMoves(s) {
    const T = D.PORTFOLIO_TEXT;
    if (s.plan.repeated) return fail(T.repeatUsed);
    if (!s.lastPlan.length) return fail(T.repeatNone);
    const done = [];
    s.lastPlan.forEach((m) => {
      const cash0 = s.cash;
      const r = act(s, m.act, round(m.share * s.cash), ...(m.opt || []));
      if (r.ok) done.push(`${moveLabel(T.moveDone, m, s)} ${money(cash0 - s.cash)}`);
    });
    if (!done.length) return fail(T.repeatNothing);
    s.plan.repeated = true;
    const msg = done.join(', ');
    return ok(msg[0].toUpperCase() + msg.slice(1));
  }

  // ---------- Счастье ----------
  function happinessTarget(s, b) {
    let t = 50 + D.LIFESTYLES[s.lifestyle].happy + s.lifestyleBoost;
    if (s.home) t += 6;
    if (s.partner) t += 6;
    // в полной семье ребёнок младше 18 у другого родителя даёт 2, а не 4; в «Обычной» формула v1
    const young = s.household ? s.kids.filter((k) => kidAge(s, k) < C.kidYears && k.livesWith !== 'other').length : activeKids(s);
    t += Math.min(12, young * 4 + (s.kids.length - young) * 2);
    // подушка: наличные, фонд, вклад и валюта; срочные вклады и облигации без потерь не снять
    const liquid = liquidity(s);
    const yearSpend = b.expenses + b.loans;
    if (liquid >= yearSpend / 2) t += 6;
    else if (liquid < yearSpend / 12) t -= 4;
    const ratio = consumerDebt(s) / Math.max(1, b.income);
    t -= Math.min(25, ratio * 25);
    if (s.card > 0) t -= 5;
    if (s.employed < 1) t -= 6;
    // в полной семье траты на детей добавляют к счастью, пока с игроком живёт ребёнок младше 18 (декрет — не неполная занятость)
    if (s.household && young > 0) t += spendOf(s).happy;
    return t;
  }

  // ---------- Прожить год ----------
  function endYear(s) {
    if (s.over || s.pending.length) return null;
    const m = s.macro;
    const b = budget(s);
    const full = familyFull(s);
    const cr = full ? care(s) : NO_CARE;
    const PI0 = s.priceIndex;
    // доход, недополученный в декрете (только дети) и в уходе за родителями (разница полного и детского care),
    // по состоянию на момент расчёта бюджета
    const lostBy = (c) => s.salary * s.employed * (1 - c.self.emp) + (s.partner ? s.partner.salary * s.partner.employed * (1 - c.partner.emp) : 0);
    const lostAll = full ? lostBy(cr) : 0;
    const lost = full ? lostBy(care(s, { kids: true })) : 0;
    const lostParents = Math.max(0, lostAll - lost);
    const nw0 = netWorth(s) / s.priceIndex;
    // события года — копия до startYear следующего года; total — сумма денег событий
    const events = s.yearEvents.slice();
    const rep = { age: s.age, year: s.year, budget: b, macro: Object.assign({}, m), notes: [],
      events, eventsMoney: events.reduce((a, x) => a + x.money, 0) };

    // шаг 1 — бюджет выше; шаг 2: кредиты
    let loanInterest = 0;
    s.loans.forEach((l) => {
      // кредит, оформленный на ленте в месяц l.month, — проценты за оставшиеся месяцы, платёж прежний
      const int = l.balance * l.rate * (l.month ? (12 - l.month) / 12 : 1);
      delete l.month;
      const p = Math.min(l.payment, l.balance + int);
      l.balance = round(l.balance + int - p);
      loanInterest += int;
    });
    s.loans = s.loans.filter((l) => {
      if (l.balance < 1) { rep.notes.push(`Кредит «${l.name}» полностью выплачен! 🎉`); log(s, `Кредит «${l.name}» выплачен.`, 'good'); return false; }
      return true;
    });

    // шаг 3: кредитка
    const cardRate = m.keyRate + C.cardSpread;
    // долг, взятый на ленте в этом году, — за оставшиеся месяцы (laneDebt.part — его «взвешенная» часть)
    const LD = s.laneDebt;
    const lane = Math.min(s.card, LD.card);
    const lanePart = LD.card > 0 ? LD.part * lane / LD.card : 0;
    const cardInt = round((s.card - lane + lanePart) * cardRate);
    s.laneDebt = { card: 0, part: 0 };
    if (s.card > 0) {
      s.stats.cardYears++; s.stats.cardRateSum += cardRate;
      rep.notes.push(`Проценты по кредитке: ${money(cardInt)} (${pct(cardRate)} годовых)${lane > 0 ? ', долг, взятый на ленте, — за оставшиеся месяцы' : ''}.`);
    }
    // проценты, пока стартовый долг «Должника» не закрыт (в ценах старта)
    if (s.stats.startCard && s.stats.startCardFreeAge == null) s.stats.startCardInterest += cardInt / s.priceIndex;
    s.card += cardInt;

    // шаг 4: доходы и расходы
    s.cash += b.income - b.expenses - b.loans;
    rep.shortfall = 0;
    if (s.cash < 0) {
      const short = -s.cash; s.cash = 0;
      rep.shortfall = short;
      const dep0 = s.deposit;
      rep.toCard = pay(s, short);
      // только вклад — текст v1; фонд или валютный счёт — «из сбережений»
      rep.notes.push(rep.toCard > 0
        ? `Расходы превысили доходы на ${money(short)}. ${money(rep.toCard)} ушло в долг по кредитке.`
        : `Расходы превысили доходы на ${money(short)} — пришлось взять ${dep0 - s.deposit >= round(short) ? 'со вклада' : 'из сбережений'}.`);
    }

    // шаг 5: инвестиции
    const depInt = round(s.deposit * m.depositRate);
    s.deposit += depInt;
    if (s.tax) s.tax.income += depInt;
    const stockGain = round(s.stocks * m.stockReturn);
    s.stocks += stockGain;
    let homeGain = 0;
    if (s.home) { homeGain = round(s.home.value * m.houseGrowth); s.home.value += homeGain; }
    s.houseIndex *= 1 + m.houseGrowth;
    // прибыль за год для портфеля: рынок этого года; обвал следующего года добавит applyShock
    s.gains.year = depInt + stockGain + homeGain;
    rep.depInt = depInt; rep.stockGain = stockGain; rep.homeGain = homeGain;
    // итог акций года с кризисным обвалом — для строки итогов года
    rep.stockTotal = stockTotalOf(m);
    // компании местного рынка: доходность года и дивиденды наличными (поток firmRand, основной RNG не трогается)
    firmsYear(s, m, rep);
    // зарубежный индекс: доходность мирового рынка в $ и дивиденды (отдельный поток, основной RNG не трогается)
    const av0 = abroadValue(s), rate0 = s.fx ? s.fx.rate : 1;
    worldYear(s);
    // курс валюты: дрейф на разницу инфляций и изменение реального отклонения (отдельный поток, основной RNG не трогается)
    rep.fxGain = fxDrift(s, m);
    s.gains.year += rep.fxGain;
    // зарубежный индекс переоценивается по новому курсу: рост рынка и курса — в прибыль за год и в итоги года
    if (s.abroad) {
      rep.abroadGain = abroadValue(s) - av0;
      s.gains.year += rep.abroadGain;
      s.stats.realAbroad *= (1 + s.world.last) * (s.fx.rate / rate0) / (1 + m.inflation);
    }
    // фонд, срочные вклады и облигации (без случайных чисел; на «Новичке» пусто — нули)
    fixedYear(s, m, rep);
    rep.loanInterest = round(loanInterest); rep.cardInt = cardInt;
    s.stats.interestPaid += (loanInterest + cardInt) / s.priceIndex;
    s.stats.interestEarned += depInt / s.priceIndex;
    s.stats.investGain += stockGain / s.priceIndex;
    s.stats.realDeposit *= (1 + m.depositRate) / (1 + m.inflation);
    s.stats.realStock *= (1 + m.stockShock) * (1 + m.stockReturn) / (1 + m.inflation);

    // шаг 6: налог на доход от вложений (только в стране с налогом; без случайных чисел, в прибыль портфеля не входит)
    if (s.tax) rep.tax = taxYear(s);
    // пособие года — в статистику (бюджет года его уже учёл)
    if (b.benefit) s.stats.benefitGot += b.benefit / PI0;

    // шаг 7: двойник — откладывает 15% дохода в индекс
    s.twin = s.twin * (1 + m.stockShock) * (1 + m.stockReturn) + C.twinRate * b.income;

    // шаг 8: цены
    s.priceIndex *= 1 + m.inflation;

    // шаг 9: зарплата
    const career = s.age < 30 ? 0.05 : s.age < 40 ? 0.03 : s.age < 50 ? 0.015 : 0;
    // в полной семье карьерную часть режет декрет (cr.*.career); в «Обычной» формула v1
    let growth = full ? m.inflation * m.wageIndex + career * m.careerMult * cr.self.career + randn(s) * 0.02 - m.wageShock
      : m.inflation * m.wageIndex + career * m.careerMult + randn(s) * 0.02 - m.wageShock;
    if (s.courseBoost) {
      if (rand(s) < C.courseChance) { growth += s.courseBoost; rep.notes.push('Обучение окупилось: зарплата выросла сильнее обычного.'); }
      else rep.notes.push('Обучение в этот раз не дало прибавки. Бывает.');
      s.courseBoost = 0;
    }
    const oldSalary = s.salary;
    // нижний предел: в «Обычной» номинальный, как в v1; в странах с режимами — в текущих ценах
    const floor = countryOf(s).classic ? C.startSalary * 0.5 : C.startSalary * 0.5 * s.priceIndex;
    s.salary = Math.max(round(floor), round(s.salary * (1 + growth)));
    rep.salaryChange = s.salary / oldSalary - 1;
    if (s.partner) {
      const pc = full ? career * 0.8 * m.careerMult * cr.partner.career : career * 0.8 * m.careerMult;
      s.partner.salary = round(s.partner.salary * (1 + m.inflation * m.wageIndex + pc + randn(s) * 0.02));
    }

    // счастье
    const diff = s.lifestyle - s.prevLifestyle;
    s.lifestyleBoost = s.lifestyleBoost * 0.5 + diff * 6;
    s.prevLifestyle = s.lifestyle;
    const h0 = s.happiness;
    s.happiness = clamp(s.happiness * 0.5 + happinessTarget(s, b) * 0.5, 0, 100);
    s.stats.happinessSum += s.happiness;
    rep.happiness = s.happiness; rep.happinessChange = s.happiness - h0;

    // шаг 10: семья — шансы детей, статистика расходов и декрета, исходы в 22 года (только в полной семье)
    if (full) familyYear(s, b, m, PI0, lost, rep, lostParents);

    // итоги
    rep.netWorthReal = netWorth(s) / s.priceIndex;
    rep.netWorthChange = rep.netWorthReal - nw0;
    rep.netWorth = netWorth(s);
    log(s, `Итог года: капитал ${money(rep.netWorth)} (${rep.netWorthChange >= 0 ? '+' : ''}${money(rep.netWorthChange)} в ценах старта).`, rep.netWorthChange >= 0 ? 'good' : 'bad');

    // шаги 11–12: следующий год
    s.employed = 1;
    if (s.partner) s.partner.employed = 1;
    if (s.cooldowns.course > 0) s.cooldowns.course--;
    if (s.cooldowns.job > 0) s.cooldowns.job--;
    s.year++; s.age++;
    s.history.push(snapshot(s));

    if (s.age >= s.endAge) {
      s.over = true;
      s.pending = [];
      s.final = computeFinal(s);
    } else {
      startYear(s);
    }
    return rep;
  }

  // Шаг 5 года в стране с компаниями (сразу после индекса): реальная доходность компании = реальная доходность индекса года
  // + наклон отрасли в режиме + шум (firmRandn) + поправка беды + у девелопера доля отклонения реального роста жилья от среднего
  // режима; номинал — с инфляцией года, падение не больше 60%. Дивиденды (без беды) — наличными, в доход для налога и прибыль
  // за год; цена — итог минус дивиденды (ret — для экрана и ботов). Шум бросается у каждой компании, даже без позиций.
  function firmsYear(s, m, rep) {
    rep.sharesGain = 0; rep.sharesDiv = 0;
    if (!s.firms) return;
    const R = regimeParams(countryOf(s), m.regime), PI = s.priceIndex;
    const realIdx = (1 + m.stockReturn) / (1 + m.inflation) - 1;
    const houseX = (1 + m.houseGrowth) / (1 + m.inflation) - 1 - R.houseReal;
    let gain = 0, divs = 0;
    s.firms.forEach((f) => {
      if (f.state === 'gone') return;
      const S = sectorOf(f), trouble = f.state === 'trouble';
      const real = realIdx + (S.tilt[m.regime] || 0) + S.noise * firmRandn(s, 16 * f.slot + 3) +
        (trouble ? FC.trouble.penalty : 0) + (S.house ? S.house * houseX : 0);
      const total = Math.max(-0.6, (1 + m.inflation) * (1 + real) - 1);
      const div = trouble ? 0 : S.div;
      f.ret = total - div;
      const p = s.shares[f.id];
      if (!p) return;
      const d = round(div * p.value);
      gain += sharesMove(s, f.id, 1 + f.ret);
      if (d > 0) { s.cash += d; divs += d; if (s.tax) s.tax.income += d; }
    });
    s.gains.year += gain + divs;
    s.stats.sharesDiv += divs / PI;
    // строка итогов года — всё изменение стоимости за год: начало года (firmsStart) и доходность шага 5
    rep.sharesGain = gain + (m.sharesStart || 0); rep.sharesDiv = divs;
  }

  // Шаг 5 года в стране с брокером (до дрейфа курса): реальная доходность мирового рынка в $ — без средней в год кризиса,
  // с надбавкой отскока в годы после него, не ниже floor; номинал — с мировой инфляцией года (та же, что у курса).
  // Дивиденды (div от позиции по курсу до дрейфа) остаются в позиции: в цену покупки и в декларацию года.
  // Случайность — worldRand; на любом уровне (пустая позиция ничего не меняет). Возвращает номинальную доходность года.
  function worldYear(s) {
    const W = s.world;
    if (!W) return 0;
    const X = C.world, A = s.abroad, st = s.stats;
    const bonus = W.rebound > 0 && !W.crisis ? X.rebound : 0;
    const real = Math.max(X.floor, (W.crisis ? 0 : X.real) + X.sd * worldRandn(s, 2) + bonus);
    const nom = (1 + worldInfOf(s)) * (1 + real) - 1;
    // дивиденды — только со свободной части; замороженная растёт на nom вместе со своими дивидендами, без декларации
    const d = X.div * A.usd * s.fx.rate;
    if (d > 0) {
      s.cost.abroad += d;
      if (s.tax) s.tax.div += d;
    }
    scaleAbroad(A, 1 + nom);
    W.last = nom;
    if (bonus) W.rebound--;
    st.worldX *= 1 + real;
    return nom;
  }
  // Начало года в стране с брокером (после прыжка курса): мировой кризис со 2-го года, не чаще чем раз в gap лет.
  // Обвал позиции в $ — в прибыль за год; журнал — с «Инвестора». Случайность — worldRand.
  function worldStart(s) {
    const W = s.world;
    if (!W) return;
    const X = C.world;
    W.crisis = false;
    if (s.year < 2 || s.year - W.lastCrisis < X.gap || !(worldRand(s, 0) < X.crisis)) return;
    const J = X.shock[0] + worldRand(s, 1) * (X.shock[1] - X.shock[0]);
    const v0 = abroadValue(s);
    scaleAbroad(s.abroad, 1 - J);
    s.gains.year += abroadValue(s) - v0;
    W.crisis = true; W.rebound = X.reboundYears; W.lastCrisis = s.year;
    const st = s.stats;
    st.realAbroad *= 1 - J; st.worldX *= 1 - J; st.worldCrises++;
    if (levelOf(s) >= 3) log(s, D.BROKER_TEXT.crisisLog(J), 'bad');
  }

  // Конец года в стране с валютой: курс прошлого хода, мировая инфляция года, возврат отклонения, новый курс.
  // Возвращает изменение стоимости валютного счёта (переоценку); без валюты — 0.
  function fxDrift(s, m) {
    if (!s.fx) return 0;
    const K = countryOf(s).fx, f = s.fx;
    const v0 = fxValue(s);
    f.last = f.rate;
    const wi = worldInfOf(s);
    const dev = f.dev * (1 - K.revert) + fxRandn(s, 3) * K.sd;
    f.rate *= (1 + m.inflation) / (1 + wi) * Math.exp(dev - f.dev);
    f.dev = dev;
    return fxValue(s) - v0;
  }

  // Шаг 5 года для фиксированного дохода: проценты фонда, проценты срочных вкладов и конец срока (продление — в начале
  // следующего года, без продления — в наличные), купоны, погашение и переоценка выпусков на оставшийся срок по кривой года.
  // Всё — в прибыль за год и в отчёт; проценты и купоны — в stats.interestEarned (в ценах старта).
  function fixedYear(s, m, rep) {
    const T = D.FIXED_TEXT, PI = s.priceIndex, st = s.stats;
    // налог (в стране с налогом): проценты фонда и купоны — каждый год, проценты срочного вклада — вся прибавка срока
    // в год его конца (и при продлении, и при возврате); погашение — прибыль номинал − цена покупки
    const tx = s.tax;
    const fundInt = round(s.fund * m.fundRate);
    s.fund += fundInt;
    if (tx) tx.income += fundInt;
    let termInt = 0;
    s.terms = s.terms.filter((l) => {
      const int = round(l.value * l.rate);
      l.value += int; termInt += int;
      if (tx && s.year >= l.ends) tx.income += l.value - l.base;
      if (s.year < l.ends || l.renew) return true;
      s.cash += l.value;
      log(s, T.returnLog(l.value), 'info');
      return false;
    });
    let coupons = 0, bondGain = 0;
    s.bonds = s.bonds.filter((b) => {
      const c = round(b.face * b.coupon);
      s.cash += c; coupons += c;
      if (tx) tx.income += c;
      if (s.year >= b.ends) {
        const face = round(b.face);
        realize(s, face - b.cost, bondYear(b));
        s.cash += face; bondGain += face - b.value;
        log(s, T.maturedLog(face, c), 'good');
        return false;
      }
      bondGain += revalue(s, b, b.ends - s.year, m.keyRate);
      return true;
    });
    s.gains.year += fundInt + termInt + coupons + bondGain;
    st.interestEarned += (fundInt + termInt + coupons) / PI;
    st.termInterest += termInt / PI;
    st.couponsGot += coupons / PI;
    rep.fundInt = fundInt; rep.termInt = termInt; rep.coupons = coupons; rep.bondGain = bondGain;
  }

  // Шаг 10 года в полной семье. b — бюджет года, PI0 — индекс цен, по которому он посчитан.
  function familyYear(s, b, m, PI0, lost, rep, lostParents) {
    const h = s.household, st = s.stats, P = s.partner;
    // заработано в браке (для брачного договора), в ценах старта
    if (P && P.earned) { P.earned.self += b.salary / PI0; P.earned.partner += b.partner / PI0; }
    const gain = spendOf(s).gain;
    s.kids.forEach((k) => {
      const age = kidAge(s, k);
      if (age < 0 || age >= C.kidYears) return;
      // ребёнок у другого родителя растёт как при «хорошо», ручка на него не действует
      const away = k.livesWith === 'other';
      const extra = !away && k.kinder === 'private' && age >= 3 && age <= 6 ? F.privateKinderGain : 0;
      k.chance = clamp(k.chance + (away ? F.spend.good.gain : gain) + extra + F.chanceNoise * randn(s), 0, 100);
    });
    // крепость брака: один randn, если брак шёл весь год; смена состояния — запись в журнал
    if (P && P.since != null && s.year > P.since) {
      const stress = marriageStress(s, m);
      P.bond = clamp(P.bond + M.sigma * randn(s) - stress + (stress === 0 ? M.calm : 0), 0, 100);
      const mood = moodOf(P.bond);
      if (mood !== P.mood) {
        log(s, D.MARRIAGE_TEXT.moodLog[mood], MOOD_RANK[mood] > MOOD_RANK[P.mood] ? 'warn' : 'info');
        P.mood = mood;
      }
    }
    // вуз ребёнка у другого родителя решается сам: бюджет, если прошёл по шансам, иначе без вуза (один rand по порядку детей)
    s.kids.forEach((k, i) => {
      const age = kidAge(s, k);
      if (k.livesWith !== 'other' || k.uni || age < 17 || age >= F.adultAge) return;
      k.admitted = rand(s) < uniChance(s, i);
      k.uni = k.admitted ? 'budget' : 'none';
    });
    // алименты года (потоки бюджета, по которому прожит год)
    (b.flowList || []).filter((f) => f.label === D.MARRIAGE_TEXT.alimony).forEach((f) => {
      if (f.dir < 0) st.alimonyPaid += f.amount / PI0; else st.alimonyGot += f.amount / PI0;
    });
    // расходы на детей года: этапы, няня и помощь взрослым детям
    const help = (b.flowList || []).filter((f) => f.dir < 0 && f.label === F.help.label).reduce((a, f) => a + f.amount, 0);
    const spent = b.kids + help;
    st.kidSpent += spent / PI0;
    const early = s.age < 30;
    if (early) st.kidSpentEarly += spent / PI0;
    st.kidEarlyIndex = st.kidEarlyIndex * (1 + m.stockShock) * (1 + m.stockReturn) + (early ? spent : 0);
    st.kidLostIncome += lost / PI0;
    // родители: статья года и доход, потерянный в уходе; в 45–55 лет — траты на детей и родителей и доход семьи («сэндвич»)
    st.parentSpent += (b.parents || 0) / PI0;
    st.parentLost += (lostParents || 0) / PI0;
    if (s.age >= SAND[0] && s.age <= SAND[1]) {
      st.sandParents += (b.parents || 0) / PI0;
      st.sandKids += spent / PI0;
      st.sandIncome += b.income / PI0;
    }
    // исход детства в outcomeAge
    s.kids.forEach((k, i) => {
      if (kidAge(s, k) !== F.outcomeAge || k.outcome) return;
      const studied = k.uni === 'budget' || k.uni === 'paid';
      const p = clamp(F.own + k.chance * F.ownPerChance + (studied ? F.uniBonus : 0), F.ownMin, F.ownMax);
      const who = s.kids.length > 1 ? `Ребёнок №${i + 1}` : 'Ребёнок';
      if (rand(s) < p) {
        k.outcome = 'own';
        log(s, `${who}: в ${F.outcomeAge} года стоит на ногах — своя работа и свой бюджет.`, 'good');
      } else {
        k.outcome = 'help';
        h.flows.push({ label: F.help.label, amount: F.help.amount, dir: -1, from: s.year + 1, to: k.born + F.help.untilAge, kid: i });
        log(s, `${who}: в ${F.outcomeAge} года пока не встаёт на ноги, до ${F.help.untilAge} лет нужна помощь семьи — ${money(F.help.amount * s.priceIndex)} в год.`, 'warn');
        rep.notes.push(`${who} пока не встаёт на ноги: до ${F.help.untilAge} лет в бюджете будет строка «${F.help.label}».`);
      }
    });
    // алименты на следующий год — по новой зарплате и индексу цен
    if (h.exes.length) alimonyFlows(s, s.year + 1);
  }

  // ---------- Финал ----------
  function computeFinal(s) {
    const PI = s.priceIndex;
    const ls = D.LIFESTYLES[s.lifestyle];
    const living = C.baseLiving * ls.mult * (s.partner ? C.partnerLivingMult : 1) * PI;
    const housing = s.home ? s.home.value * C.homeMaintenance : C.rent * ls.housing * s.rentMult * PI;
    const need = living + housing + (s.car ? C.carUpkeep * PI : 0);
    // замороженное навсегда у брокера в итоге партии — 0 (capital-controls); временно замороженное — по рынку
    const lostV = abroadLost(s);
    // финансовые позиции без квартиры: облигации — по текущей стоимости, валюта — по курсу продажи
    const liquid = s.cash + s.fund + s.deposit + lotsValue(s.terms) + lotsValue(s.bonds) + fxValue(s) + s.stocks + sharesValue(s) + abroadValue(s) - lostV - totalDebt(s);
    const pens = pension(s);
    const passive = C.safeWithdrawal * Math.max(0, liquid);
    const coverage = (pens + passive) / need;
    const nw = netWorth(s) - lostV;
    const years = gameYears(s);
    const avgHappy = s.stats.happinessSum / years;

    const GRADES = [
      { min: 1.5, title: 'Финансовая свобода', icon: '🏝️', text: 'Капитал и пенсия с запасом покрывают твои расходы. Можно жить как хочется.' },
      { min: 1.0, title: 'Обеспеченная пенсия', icon: '🏡', text: 'Пенсии и дохода с капитала хватает на привычную жизнь.' },
      { min: 0.7, title: 'Скромная пенсия', icon: '🪴', text: 'На жизнь почти хватает, но придётся немного ужаться.' },
      { min: 0.4, title: 'Придётся работать дальше', icon: '🧰', text: 'Без работы доход упадёт вдвое. Выйти на пенсию в 62 не получится.' },
      { min: -Infinity, title: 'Бедная старость', icon: '🥀', text: 'Пенсии и сбережений не хватит на нормальную жизнь.' },
    ];
    let grade = GRADES.find((g) => coverage >= g.min);
    if (nw < 0) grade = { title: 'В долговой яме', icon: '⛓️', text: 'Долгов больше, чем имущества. Пенсия уйдёт на кредиторов.' };

    const lessons = [];
    const stash = s.start === 'graduate' ? `Стартовые ${money(C.startCash)}, пролежавшие «под матрасом»,`
      : `${money(C.startCash)}, отложенные «под матрас» в ${s.startAge} ${yearsWord(s.startAge)},`;
    lessons.push(`Цены за ${years} ${yearsWord(years)} выросли в ${PI.toFixed(1).replace('.', ',')} раза. ${stash} теперь стоят как ${money(C.startCash / PI)} в ценах твоей молодости.`);
    const twinReal = s.twin / PI, nwReal = nw / PI;
    // двойник сценария со стартовым капиталом: history[0].twin — его сумма на старте (в ценах старта)
    const twin0 = s.history[0] ? s.history[0].twin : 0;
    if (twin0 > 0) {
      if (twinReal > nwReal) lessons.push(`«Двойник», который начал с тем же капиталом (${money(twin0)}), вложил его в индексный фонд, каждый год откладывал туда 15% дохода и ничего не трогал, накопил бы ${money(s.twin)} — это ${money(twinReal)} в ценах старта против твоих ${money(nwReal)}. Так работает сложный процент.`);
      else lessons.push(`Ты впереди «двойника», который начал с тем же капиталом (${money(twin0)}) и откладывал 15% дохода в индекс: ${money(nwReal)} против ${money(twinReal)} в ценах старта. Отличная дисциплина!`);
    } else if (twinReal > nwReal) lessons.push(`«Двойник», который каждый год просто откладывал 15% дохода в индексный фонд и ничего не трогал, накопил бы ${money(s.twin)} — это ${money(twinReal)} в ценах старта против твоих ${money(nwReal)}. Так работает сложный процент.`);
    else lessons.push(`Ты впереди «двойника», который откладывал 15% дохода в индекс: ${money(nwReal)} против ${money(twinReal)} в ценах старта. Отличная дисциплина!`);
    const K = countryOf(s);
    if (!K.classic) lessons.push(whereLesson(s, K));
    // урок о цене детей и судьба детей — только в полной семье и только если дети были
    let kids = null, kidSums = null;
    if (familyFull(s) && s.kids.length > 0) {
      const st = s.stats;
      kidSums = { spent: st.kidSpent, early: st.kidSpentEarly, earlyIndex: st.kidEarlyIndex / PI, lost: st.kidLostIncome };
      lessons.push(D.FAMILY_TEXT.lesson(kidSums, s.endAge));
      // возраст в конце партии, в тот же момент, когда игроку endAge
      kids = s.kids.map((k) => { const age = kidAge(s, k); return { age, uni: k.uni, outcome: k.outcome, text: D.FAMILY_TEXT.fate(k, age) }; });
      lessons.push(D.FAMILY_TEXT.fates(kids.map((x) => x.text)));
    }
    // урок о разводе — только в полной семье и только если развод был
    let marriage = null;
    if (familyFull(s)) {
      const st = s.stats;
      marriage = { divorces: s.household.divorces.map((d) => ({ age: d.age, cost: d.cost })), alimonyPaid: st.alimonyPaid, alimonyGot: st.alimonyGot };
      if (marriage.divorces.length) lessons.push(D.MARRIAGE_TEXT.lesson(marriage.divorces, st.alimonyPaid, st.alimonyGot));
      // урок о здоровье и утрате — если была тяжёлая болезнь или утрата
      const hl = s.health;
      marriage.ill = hl.ill.map((x) => Object.assign({}, x));
      marriage.losses = hl.losses.map((x) => Object.assign({}, x));
      if (hl.ill.length || hl.losses.length) lessons.push(D.HEALTH_TEXT.lesson(hl.ill, hl.losses));
    }
    // урок о родителях — если родителям нужна была помощь или уход либо пришло наследство
    let parents = null;
    if (familyFull(s) && s.parents) {
      const P = s.parents, st = s.stats;
      parents = { wealth: P.wealth, peak: P.peak, spent: st.parentSpent, lost: st.parentLost, sandParents: st.sandParents, sandKids: st.sandKids,
        sandIncome: st.sandIncome, inherit: P.inherit, goneAge: P.goneAge, careAge: st.careAge };
      if (P.peak !== 'well' || P.inherit > 0) lessons.push(D.PARENTS_TEXT.lesson(Object.assign({ care: st.careAge != null }, parents)));
    }
    // урок о валюте — если игрок покупал валюту (после уроков о стране и семье, перед уплаченными процентами)
    let fx = null;
    if (s.fx && s.stats.fxBought > 0) {
      fx = { bought: s.stats.fxBought, sold: s.stats.fxSold, left: fxValue(s) / PI, rateX: s.fx.rate / s.stats.fxRate0, priceX: PI,
        realDeposit: s.stats.realDeposit };
      lessons.push(D.CURRENCY_TEXT.lesson(fx));
    }
    // урок о зарубежном брокере — если игрок покупал зарубежный индекс (после урока о валюте, перед облигациями)
    let abroad = null;
    if (s.abroad) {
      const st = s.stats;
      abroad = { bought: st.abroadBought, sold: st.abroadSold, left: abroadValue(s) / PI, fees: st.abroadFees, decl: st.taxDecl,
        realAbroad: st.realAbroad, realStock: st.realStock, worldX: st.worldX, crises: st.worldCrises, years: gameYears(s),
        value: abroadValue(s), lesson: st.abroadBought > 0 };
      if (abroad.lesson) lessons.push(D.BROKER_TEXT.lesson(abroad));
      // урок о заморозке — сразу после урока о брокере, если у игрока что-то замораживалось
      abroad.frozen = { frozen: st.frozenTemp + st.frozenLost, unfrozen: st.unfrozen, lost: lostV / PI, isolations: st.isolations, freezes: st.freezes };
      if (st.freezes > 0) lessons.push(D.BROKER_TEXT.freezeLesson(abroad.frozen));
    }
    // урок об акциях компаний — если игрок их покупал (после уроков брокера и заморозки, перед облигациями)
    let shares = null;
    if (s.firms) {
      const st = s.stats;
      shares = { bought: st.sharesBought, sold: st.sharesSold, left: sharesValue(s) / PI, value: sharesValue(s), div: st.sharesDiv,
        busts: st.bustsHeld, lost: st.sharesLost, signals: st.signalsHeld, sales: st.signalSales, salesFalse: st.signalSalesFalse, realStock: st.realStock,
        market: { troubles: st.firmTroubles, busts: st.firmBusts, signals: st.firmSignals, fake: st.firmFalse, noSignal: st.bustNoSignal },
        lesson: st.sharesBought > 0 };
      if (shares.lesson) lessons.push(D.FIRM_TEXT.lesson(shares));
    }
    // урок об облигациях и срочных вкладах — если они открывались (после урока о валюте, перед уплаченными процентами)
    const st0 = s.stats;
    const fixed = { coupons: st0.couponsGot, bondSold: st0.bondSold, termInterest: st0.termInterest, termLost: st0.termLost, bought: st0.fixedBought,
      lesson: st0.fixedBought > 0 };
    if (fixed.lesson) lessons.push(D.FIXED_TEXT.lesson(fixed));
    // урок о налогах и социалке — в стране с режимами (после урока об облигациях, перед уплаченными процентами)
    let taxes = null;
    if (!K.classic) {
      const soc = socialOf(s);
      taxes = { paid: st0.taxPaid, saved: st0.taxSaved, income: st0.taxIncome, sales: st0.taxSales, benefit: st0.benefitGot,
        pension: pens, share: pens / need, pensionRate: soc ? soc.pension.rate : C.pensionRate };
      lessons.push(D.TAX_TEXT.lesson(taxes));
    }
    if (s.stats.interestPaid > 0) lessons.push(`Банкам уплачено процентов на ${money(s.stats.interestPaid)}, а получено с вкладов ${money(s.stats.interestEarned)} и с акций ${money(s.stats.investGain)} (в ценах старта).`);
    if (s.stats.cardYears > 0) {
      // в «Обычной» — текст v1; в стране с режимами — средняя фактическая ставка за годы с долгом
      const rate = K.classic ? 'под 25–30% годовых' : `в среднем под ${Math.round(s.stats.cardRateSum / s.stats.cardYears * 100)}% годовых`;
      lessons.push(`${s.stats.cardYears} г. жизни с долгом по кредитке${K.classic ? '' : ','} ${rate}. Это самый дорогой способ занимать.`);
    } else lessons.push('Ни одного года с долгом по кредитке — отлично!');
    if (s.stats.startCard) lessons.push(startDebtLesson(s));
    if (s.stats.bankrupt) lessons.push('В жизни было банкротство. Долги по кредитке растут как снежный ком, если тратить больше, чем зарабатываешь.');
    if (s.stats.panicSold > 0) lessons.push('Акции продавались во время кризиса. Обычно после кризиса рынок восстанавливается, и проданное в панике уже не вернуть.');
    if (s.stats.scams > 0) lessons.push(`Мошенники и пирамиды обманули тебя ${s.stats.scams} раз(а). Главный признак — обещание высокой доходности и спешка.`);
    lessons.push(avgHappy >= 65 ? `Среднее счастье ${Math.round(avgHappy)} — жизнь удалась не только в цифрах.` :
      avgHappy >= 50 ? `Среднее счастье ${Math.round(avgHappy)}. Деньги — инструмент, а не цель: баланс тоже важен.` :
      `Среднее счастье ${Math.round(avgHappy)} — немало стресса. Долги и отсутствие подушки сильно бьют по спокойствию.`);

    return {
      grade, coverage, pension: pens, passive, need, netWorth: nw, netWorthReal: nwReal, frozenLost: lostV,
      twin: s.twin, twinReal, avgHappy, priceIndex: PI, lessons,
      startCardFreeAge: s.stats.startCardFreeAge != null ? s.stats.startCardFreeAge : null,
      ...(kidSums ? { kids, kidSpent: kidSums.spent, kidSpentEarly: kidSums.early, kidEarlyIndex: kidSums.earlyIndex, kidLostIncome: kidSums.lost } : {}),
      ...(marriage || {}),
      ...(parents ? { parents } : {}),
      ...(s.fx ? { fx: { rate: s.fx.rate, rateX: s.fx.rate / s.stats.fxRate0, jumps: s.stats.fxJumps, value: fxValue(s), lesson: !!fx } } : {}),
      ...(abroad ? { abroad } : {}),
      ...(shares ? { shares } : {}),
      fixed,
      ...(taxes ? { taxes } : {}),
      score: round(Math.max(0, nwReal) / 10000 + avgHappy * 10),
    };
  }

  // Урок о стартовом долге «Должника»: когда закрыт сам и сколько стоил
  function startDebtLesson(s) {
    const st = s.stats;
    const debt = `Стартовый долг ${money(st.startCard)} по кредитке`;
    const interest = money(st.startCardInterest || 0);
    if (st.startCardFreeAge == null) return `${debt} так и не погашен самостоятельно. Проценты по кредитке за партию — ${interest} в ценах старта.`;
    const age = st.startCardFreeAge, n = age - s.startAge;
    const when = `закрыт в ${age} ${yearsWord(age)}`;
    if (n === 0) return `${debt} ${when}, в первый же год. Проценты по кредитке до этого — ${interest} в ценах старта.`;
    return `${debt} ${when}: ${n} ${yearsWord(n)} свободные деньги уходили банку, а не в копилку. Проценты по кредитке до этого — ${interest} в ценах старта.`;
  }

  const times = (x) => '×' + (x >= 10 ? x.toFixed(0) : x >= 1 ? x.toFixed(1) : x.toFixed(2)).replace('.', ',');

  // Урок о стране: страна, годы по режимам, что это значило для вклада и акций
  function whereLesson(s, K) {
    const ys = s.stats.regimeYears;
    const parts = Object.keys(D.REGIMES).filter((id) => ys[id]).sort((a, b) => ys[b] - ys[a])
      .map((id) => `${D.REGIMES[id].name} — ${ys[id]} ${yearsWord(ys[id])}`);
    const bad = D.BAD_REGIMES.reduce((a, id) => a + (ys[id] || 0), 0);
    const dep = s.stats.realDeposit, st = s.stats.realStock;
    return `Жизнь прошла в стране «${K.name}» (${K.motif}): ${parts.join(', ')}. Плохих лет — ${bad} из ${gameYears(s)}. ` +
      `За это время рубль на вкладе в реальных деньгах стал ${times(dep)}, а рубль в индексе акций — ${times(st)}. ` +
      (st < 1 && dep < 1 ? 'Здесь и вклад, и акции проиграли инфляции — ценность лучше сохраняли реальные вещи, например своё жильё. '
        : st > dep ? 'Здесь акции обогнали вклад. ' : 'Здесь вклад обогнал акции. ') +
      'В другой стране и в другую эпоху могло быть иначе: лучшая стратегия зависит от того, где и когда живёшь.';
  }

  // ---------- Советник ----------
  function advice(s) {
    const out = [];
    const b = budget(s);
    const m = s.macro;
    const monthly = (b.expenses + b.loans) / 12;
    // ликвидность — наличные, вклад и фонд ликвидности (на «Новичке» фонд пуст, как в v1)
    const liquid = s.cash + s.deposit + s.fund;
    if (s.card > 0) out.push({ type: 'bad', text: `Долг по кредитке ${money(s.card)} под ${pct(m.keyRate + C.cardSpread)}. Погаси его в первую очередь: ни одна инвестиция столько не принесёт.` });
    if (b.balance < 0) out.push({ type: 'bad', text: `В этом году расходы больше доходов на ${money(-b.balance)}. Разница уйдёт со вклада или в кредитку. Снизь уровень жизни?` });
    if (liquid < monthly * 3) out.push({ type: 'warn', text: `Подушка безопасности меньше 3 месяцев расходов (${money(monthly * 3)}). Одно сокращение или болезнь, и придётся занимать.` });
    if (s.cash > monthly * 6 && s.cash > 50000) out.push({ type: 'warn', text: `${money(s.cash)} лежат наличными без процентов. Инфляция ${pct(m.inflation, 0)} съедает их. Положи на вклад (${pct(m.depositRate)}) или в акции.` });
    const expLoan = s.loans.filter((l) => l.kind !== 'mortgage').sort((a, b2) => b2.rate - a.rate)[0];
    if (expLoan && liquid > monthly * 4) out.push({ type: 'warn', text: `Кредит «${expLoan.name}» под ${pct(expLoan.rate)}. Досрочное погашение — это гарантированная «доходность» ${pct(expLoan.rate)}.` });
    // полная семья: этапы детей и няня плюс помощь взрослым детям (потоки с полем kid) больше трети дохода семьи
    if (familyFull(s)) {
      const kidCost = b.kids + b.flowList.filter((f) => f.dir < 0 && f.kid != null).reduce((a, f) => a + f.amount, 0);
      if (b.income > 0 && kidCost * 3 > b.income) out.push({ id: 'kids', type: 'warn', text: D.HOUSEHOLD_TEXT.advice(kidCost / b.income) });
      // партнёр и ребёнок младше 18 живёт с игроком, а страховки жизни нет
      const kidHere = s.kids.some((k) => k.livesWith !== 'other' && kidAge(s, k) >= 0 && kidAge(s, k) < C.kidYears);
      if (s.partner && !s.health.life && kidHere) out.push({ id: 'life', type: 'warn', text: D.HEALTH_TEXT.advice });
    }
    if (s.stocks === 0 && s.age < 50 && s.deposit > monthly * 6) out.push({ type: 'info', text: 'Подушка уже есть. Деньги на 5+ лет можно держать в индексном фонде: в среднем он даёт больше вклада.' });
    if (s.age >= 50 && s.stocks > (s.stocks + s.deposit) * 0.7 && s.stocks > 0) out.push({ type: 'info', text: 'До пенсии меньше 12 лет, а почти всё в акциях. Кризис прямо перед пенсией будет болезненным — подумай о том, чтобы часть перевести на вклад.' });
    if (out.length === 0) out.push({ type: 'good', text: 'Финансы в порядке. Продолжай в том же духе!' });
    return out.slice(0, 3);
  }

  // ---------- Карточка «Семья» ----------
  // Готовые данные для интерфейса (режим 'full'); в 'v1' — null. Суммы в текущих ценах, за год.
  // Пометка взрослого: из care — '' (полная занятость), «в декрете», «неполный день»; иначе «инвалидность» (декрет важнее)
  // Декрет (по детскому care) важнее ухода за родителями, уход важнее инвалидности
  const careNote = (c, kid, disabled) => (kid.emp < 1 ? (kid.emp <= 0.6 ? D.HOUSEHOLD_TEXT.notes.leave : D.HOUSEHOLD_TEXT.notes.partTime)
    : c.parents ? D.PARENTS_TEXT.notes.parentCare : disabled ? D.HEALTH_TEXT.notes.disabled : '');
  const selfNote = (s, cr) => careNote(cr.self, care(s, { kids: true }).self, s.health.disabled);
  const partnerNote = (s, cr) => careNote(cr.partner, care(s, { kids: true }).partner, !!s.partner.disabled);
  // Родители в карточке и на экране: шаг, текст, уход, переключатель помощи (только в шаге help); после утраты — null
  const helpToggle = (s) => Object.keys(FP.help).map((id) => ({ id, name: FP.help[id].name, desc: FP.help[id].desc, active: s.parents.help === id }));
  function parentsView(s) {
    const P = s.parents;
    if (!P || P.state === 'gone') return null;
    const T = D.PARENTS_TEXT;
    let text = T.state[P.state];
    if (P.state === 'care' && P.care) text += ', ' + T.careName[P.care];
    return { state: P.state, text, care: P.state === 'care' ? P.care : null, sibling: P.state === 'care' && P.sibling,
      far: !P.near,
      // переключатель помощи — только бедным и средним; обеспеченным вместо него «помощь не нужна»
      help: P.state === 'help' && P.wealth !== 'rich' ? helpToggle(s) : null,
      noHelp: P.state === 'help' && P.wealth === 'rich' ? T.noHelp : null,
      // уровень помощи для карточки «Семья» (переключатель — только на экране «Домохозяйство»)
      helpText: P.state !== 'help' ? null : P.wealth === 'rich' ? T.noHelp : FP.help[P.help].name.toLowerCase() };
  }
  // Пометка статьи «Родители»: уровень помощи или вид ухода, помощь брата или сестры
  function parentsNote(s) {
    const P = s.parents, T = D.PARENTS_TEXT;
    if (!P) return '';
    if (P.state === 'help') return FP.help[P.help].name.toLowerCase();
    if (P.state === 'care') return T.careName[P.care] + (P.sibling ? ', ' + T.sibling : '');
    return '';
  }
  // Переключатели «Траты на детей» и «Планы на детей» (общие для карточки и экрана)
  const spendToggle = (s) => Object.keys(F.spend).map((id) => ({ id, name: F.spend[id].name, desc: F.spend[id].desc, active: s.household.kidSpend === id }));
  const plansToggle = (s) => Object.keys(F.plans).map((id) => ({ id, name: F.plans[id].name, active: s.household.kidPlans === id }));

  // Состояние брака текстом (или null без партнёра) и число детей младше 18 у другого родителя
  const moodText = (s) => (s.partner && s.partner.mood ? D.MARRIAGE_TEXT.mood[s.partner.mood] : null);
  const apartKids = (s) => s.kids.filter((k) => k.livesWith === 'other' && kidAge(s, k) >= 0 && kidAge(s, k) < M.custodyAge).length;

  function householdView(s) {
    if (!familyFull(s)) return null;
    const b = budget(s), cr = care(s);
    const apart = apartKids(s);
    return {
      partner: s.partner ? { salary: s.partner.salary, income: b.partner, status: partnerNote(s, cr) } : null,
      self: { salary: s.salary, income: b.salary, status: selfNote(s, cr) },
      // страховка жизни: включена ли, взнос этого года (если выключена — сколько стоила бы)
      life: { on: s.health.life, premium: lifePremium(s) },
      mood: moodText(s),
      spend: spendToggle(s),
      plans: plansToggle(s),
      kids: b.kidList,
      apart,
      // взрослые: не в расшифровке бюджета и не дети у другого родителя младше 18
      grown: s.kids.length - b.kidList.length - apart,
      nanny: b.nanny,
      flows: b.flowList,
      kidsTotal: b.kids,
      // родители: шаг, текст, уход, переключатель помощи; статья «Родители» за год
      parents: parentsView(s),
      parentsCost: b.parents,
    };
  }

  // ---------- Экран «Домохозяйство» ----------
  // Чистое представление бюджета года (режим 'full'); в 'v1' — null. Каждая строка — годовая сумма из budget,
  // month — она же / 12, share — доля дохода семьи. Строки с нулём не попадают. Состояние и RNG не трогаются.
  function householdScreen(s) {
    if (!familyFull(s)) return null;
    const T = D.HOUSEHOLD_TEXT, L = T.rows, N = T.notes;
    const b = budget(s), cr = care(s);
    const mk = (id, label, note, year) => ({ id, label, note: note || '', year, month: round(year / 12) });
    const flows = b.flowList || [];
    const income = [
      mk('self', L.self, selfNote(s, cr), b.salary),
      s.partner ? mk('partner', L.partner, partnerNote(s, cr), b.partner) : null,
      mk('extra', L.extra, '', b.extra),
      ...flows.filter((f) => f.dir > 0).map((f) => mk('flow', f.label, '', f.amount)),
    ].filter((r) => r && r.year !== 0);
    const share = (year) => (b.income > 0 ? year / b.income : null);
    const kids = mk('kids', L.kids, '', b.kids);
    kids.sub = [
      ...b.kidList.map((k) => mk('kid', T.kid(k.age), k.stage, k.cost)),
      ...(b.nanny ? [mk('nanny', L.nanny, '', b.nanny)] : []),
    ];
    // страховка заёмщика входит в «Жильё» с пометкой
    const housingNote = (s.home ? (b.mortgage > 0 ? N.homeMortgage : N.home) : N.rent) + (b.borrower > 0 ? D.HEALTH_TEXT.notes.borrower : '');
    const spend = [
      mk('living', L.living, D.LIFESTYLES[s.lifestyle].name, b.living),
      mk('housing', L.housing, housingNote, b.housing + b.mortgage + b.borrower),
      kids,
      mk('parents', D.PARENTS_TEXT.rowH, parentsNote(s), b.parents),
      ...flows.filter((f) => f.dir < 0).map((f) => mk('flow', f.label, '', f.amount)),
      mk('car', L.car, '', b.car),
      mk('insurance', L.insurance, '', b.insurance),
      mk('life', D.HEALTH_TEXT.rows.life, '', b.life),
      mk('loans', L.loans, b.mortgage > 0 ? N.loans : '', b.loans - b.mortgage),
    ].filter((r) => r.year !== 0);
    spend.forEach((r) => { r.share = share(r.year); if (!r.sub) r.sub = []; });
    const kidsHere = b.kidList.length;
    const who = (s.partner ? T.couple : T.alone) + (kidsHere ? ' · ' + T.kidsCount(kidsHere) : '');
    const spendYear = b.expenses + b.loans;
    return {
      head: { who, mood: moodText(s), apart: apartKids(s), age: s.age,
        parents: s.parents && s.parents.state !== 'gone' ? D.PARENTS_TEXT.head(s.parents.state) : null },
      income: { rows: income, year: b.income, month: round(b.income / 12) },
      spend: { rows: spend, year: spendYear, month: round(spendYear / 12), share: share(spendYear) },
      left: { year: b.balance, month: round(b.balance / 12) },
      spendToggle: spendToggle(s),
      plansToggle: plansToggle(s),
      parents: parentsView(s),
    };
  }

  // ---------- Портфель ----------
  // Сводка панели «Портфель» (чтение, состояние и RNG не трогаются): активы, долги, чистый капитал, прибыль за год
  // (рынок с прошлого хода) и всего (стоимость − цена покупки), группы с позициями и подытогами, данные повтора.
  // Лучшее предложение года по срокам { срок: ставка } → { term, rate }
  function bestOffer(rates) {
    let best = null;
    Object.keys(rates || {}).forEach((t) => { if (!best || rates[t] > best.rate) best = { term: +t, rate: rates[t] }; });
    return best;
  }
  function lotRow(list, rateOf, offers, note) {
    const FT = D.FIXED_TEXT;
    if (!list.length) {
      const b = bestOffer(offers);
      return { value: 0, cost: 0, note: b ? FT.notes.best(b.term, b.rate) : '' };
    }
    return { value: lotsValue(list), cost: lotsCost(list), note: note(list.length, Math.max(...list.map(rateOf))) };
  }
  function portfolio(s) {
    const T = D.PORTFOLIO_TEXT, FT = D.FIXED_TEXT, lvl = levelOf(s), m = s.macro || {};
    const live = s.phase === 'live';
    const acts = (list, id) => (live ? [] : list.map((a) => (id != null ? { act: a, label: T.actions[a], id } : { act: a, label: T.actions[a] })));
    const pos = {
      cash: () => ({ value: s.cash, cost: null, note: T.notes.cash }),
      fund: () => ({ value: s.fund, cost: s.cost.fund, note: pct(m.fundRate || 0) }),
      deposit: () => ({ value: s.deposit, cost: s.cost.deposit, note: pct(m.depositRate || 0) }),
      // срочные вклады и облигации — одна строка: сумма лотов, цена покупки, число лотов и лучшая ставка (без лотов — предложение года)
      terms: () => lotRow(s.terms, (l) => l.rate, m.termRates, FT.notes.terms),
      bonds: () => lotRow(s.bonds, (b) => b.coupon, m.bondYields, FT.notes.bonds),
      fx: () => ({ value: fxValue(s), cost: s.cost.fx, note: T.notes.fx(s.fx.units, s.fx.rate) }),
      stocks: () => ({ value: s.stocks, cost: s.cost.stocks, note: T.notes.stocks }),
      // зарубежный индекс: все доллары и комиссия, при заморозке — пометка; locks — причины неактивных кнопок (null — активна)
      abroad: () => {
        const A = s.abroad, BT = D.BROKER_TEXT;
        const fr = A.temp + A.lost >= 1 ? BT.frozenNote(A.temp, A.lost, A.until - s.year) : '';
        return { value: abroadValue(s), cost: s.cost.abroad, note: T.notes.abroad(abroadUsd(A), brokerFee(s)) + (fr ? ' · ' + fr : ''),
          locks: { buyAbroad: brokerOpen(s) ? null : BT.closed[brokerWhy(s)], sellAbroad: abroadValue(s) > 0 && !(abroadFree(s) > 0) ? BT.allFrozen : null } };
      },
      home: () => ({ value: s.home.value, cost: s.home.bought, note: T.notes.home }),
      // акции компаний — одна строка: сумма позиций, число позиций и сигналы этого года по своим (без позиций — число компаний)
      shares: () => {
        const ids = Object.keys(s.shares);
        const warn = ids.filter((id) => { const f = firmById(s, id); return f && f.signal && f.signal.year === s.year; }).length;
        return { value: sharesValue(s), cost: sharesCost(s), note: D.FIRM_TEXT.note(ids.length, warn, s.firms.filter((f) => f.state !== 'gone').length) };
      },
    };
    const rows = {};
    Object.keys(D.INSTRUMENTS).forEach((id) => {
      const I = D.INSTRUMENTS[id];
      if (I.level > lvl || (I.when === 'home' && !s.home) || (I.when === 'fx' && !s.fx) || (I.when === 'abroad' && !s.abroad) ||
        (I.when === 'firms' && !s.firms) || !pos[id]) return;
      const p = pos[id]();
      const gain = p.cost == null ? null : p.value - p.cost;
      const row = { id, name: I.name, icon: I.icon, term: I.term, note: p.note, value: p.value, cost: p.cost, gain, actions: acts(I.actions) };
      if (p.locks) row.locks = p.locks;
      (rows[I.group] = rows[I.group] || []).push(row);
    });
    // долги: кредитка (только при долге) и кредиты; стоимость со знаком минус
    const debtRows = [];
    if (s.card > 0) debtRows.push({ id: 'card', name: T.card, icon: T.cardIcon, term: 'card', note: pct((m.keyRate || 0) + C.cardSpread),
      value: -s.card, cost: null, gain: null, actions: acts(['payCard']) });
    s.loans.forEach((l) => debtRows.push({ id: 'loan' + l.id, name: l.name, icon: T.loanIcon, term: l.kind === 'mortgage' ? 'mortgage' : 'annuity',
      note: T.notes.loan(l.rate, l.payment), value: -l.balance, cost: null, gain: null, actions: acts(['prepay'], l.id) }));
    const total = assets(s), debt = totalDebt(s);
    let gainAll = 0;
    const groups = D.PORTFOLIO_GROUPS.map((g) => {
      if (g.id === 'debt') {
        const list = debtRows.length ? debtRows : [{ id: 'none', name: T.noDebt, icon: '', term: null, note: '', value: 0, cost: null, gain: null, actions: [], empty: true }];
        return { id: g.id, name: g.name, total: -debt, rows: list };
      }
      const list = rows[g.id] || [];
      list.forEach((r) => { if (r.gain != null) gainAll += r.gain; });
      return { id: g.id, name: g.name, total: list.reduce((a, r) => a + r.value, 0), rows: list };
    });
    const moves = s.lastPlan.map((x) => ({ act: x.act, share: x.share, label: moveLabel(T.moves, x, s) }));
    // карточка «Капитал и портфель»: доли групп от активов, «Работает» (активы без наличных), «Лежит без дела» (наличные)
    const shares = {};
    groups.forEach((g) => { if (g.id !== 'debt') shares[g.id] = total > 0 ? g.total / total : 0; });
    return {
      total, debt, net: total - debt, real: (total - debt) / s.priceIndex, cash: s.cash,
      cashIdle: s.cash, working: total - s.cash, shares,
      // замороженное у брокера (по рынку) — приставка «из них заморожено» к строке «Работает»; без брокера 0
      frozen: abroadValue(s) - abroadFree(s),
      gainYear: s.gains.year, gainAll, groups,
      repeat: { can: !live && !s.over && !s.plan.repeated && moves.length > 0, used: s.plan.repeated, moves },
      yield: portfolioYield(s),
      live,
    };
  }

  // Ожидаемая инфляция года — по формуле генератора без броска (матожидание шума 0), без знания инфляции этого года:
  // «Обычная» — 0,5 · прошлая + 0,5 · базовая в пределах 1,5–25%; режимы — 0,5 · прошлая + 0,5 · средняя режима в его пределах.
  // Второе значение — параметры режима (null в «Обычной»).
  function expectedMacro(s) {
    const K = countryOf(s), prev = s.prevMacro, m = s.macro || {};
    if (K.classic || !m.regime) {
      const M = C.macro;
      const prevInf = prev ? prev.inflation * 100 : M.baseInflation;
      return { inf: clamp(prevInf * 0.5 + M.baseInflation * 0.5, 1.5, 25) / 100, R: null };
    }
    const R = regimeParams(K, m.regime);
    const prevInf = prev ? prev.inflation : R.infMean;
    return { inf: clamp(0.5 * prevInf + 0.5 * R.infMean, R.infMin, R.infMax), R };
  }
  // Ожидаемая доходность активов до налога: среднее ставок позиций по их стоимости (долги не входят).
  // Наличные 0; фонд и вклад — ставки года; срочные вклады — ставки лотов; облигации — купон к стоимости;
  // индекс и квартира — ожидание по стране или режиму; валюта — разница инфляций. Состояние и RNG не трогаются.
  function portfolioYield(s) {
    const m = s.macro || {}, { inf, R } = expectedMacro(s);
    const grow = (realC, realR) => (R ? (1 + inf) * (1 + R[realR]) - 1 : inf + C.macro[realC]);
    const parts = [
      [s.fund, m.fundRate || 0],
      [s.deposit, m.depositRate || 0],
      [s.stocks, grow('realStock', 'stockReal')],
      [s.home ? s.home.value : 0, grow('realHouse', 'houseReal')],
      [fxValue(s), (1 + inf) / (1 + C.fx.worldInf) - 1],
      // зарубежный индекс: ожидание мирового рынка в реальных деньгах плюс местная инфляция (курс в среднем идёт за разницей инфляций)
      [abroadValue(s), (1 + inf) * (1 + C.world.expect) - 1],
    ];
    s.terms.forEach((l) => parts.push([l.value, l.rate]));
    s.bonds.forEach((b) => parts.push([b.value, b.value > 0 ? b.coupon * b.face / b.value : 0]));
    // акции компаний: ожидание индекса режима плюс наклон отрасли (дивиденды — часть этой доходности)
    if (R) Object.keys(s.shares).forEach((id) => {
      const f = firmById(s, id);
      parts.push([s.shares[id].value, (1 + inf) * (1 + R.stockReal + (f ? sectorOf(f).tilt[m.regime] || 0 : 0)) - 1]);
    });
    const total = assets(s);
    if (!(total > 0)) return { rate: 0, inflation: inf, beats: false, empty: true };
    const rate = parts.reduce((a, p) => a + p[0] * p[1], 0) / total;
    return { rate, inflation: inf, beats: rate >= inf, empty: false };
  }

  // ---------- Крупные решения ----------
  // Плитки и окна решений (чтение, состояние и RNG не трогаются). Тексты — DECISION_TEXT; числа — из движка.
  const DECISION_IDS = ['home', 'loan', 'course', 'job', 'dms', 'life'];
  const planOpen = (s) => !s.over && s.phase === 'plan' && !s.pending.some(isNews);
  const minDownOf = (s) => Math.ceil(homePrice(s) * C.minDown / 1000) * 1000;
  const courseCost = (s) => round(C.courseCost * s.priceIndex / 1000) * 1000;
  const mortgageRate = (s) => s.macro.keyRate + C.mortgageSpread;
  const consumerRate = (s) => s.macro.keyRate + C.consumerSpread;
  const loanRefusal = (s) => {
    const T = D.DECISION_TEXT.loan;
    if (s.flags.bankruptYear && s.year - s.flags.bankruptYear < 5) return T.bankrupt;
    if (maxConsumerLoan(s) < 10000) return T.refused;
    return null;
  };
  function decisionTile(s, id) {
    const T = D.DECISION_TEXT, m = s.macro;
    const tile = (o) => Object.assign({ id, done: false, locked: false, lockText: null }, o);
    switch (id) {
      case 'home':
        if (s.home) return tile({ icon: T.own.icon, name: T.own.name, line: T.own.line(s.home.value), done: true });
        return tile({ icon: T.home.icon, name: T.home.name, line: T.home.line(homePrice(s), minDownOf(s)) });
      case 'loan': {
        const no = loanRefusal(s);
        return tile({ icon: T.loan.icon, name: T.loan.name, line: T.loan.line(maxConsumerLoan(s), consumerRate(s)),
          done: s.loans.some((l) => l.kind === 'consumer'), locked: !!no, lockText: no });
      }
      case 'course': {
        const cd = s.cooldowns.course, done = cd === C.courseCooldown;
        return tile({ icon: T.course.icon, name: T.course.name,
          line: done ? T.course.doneLine : cd > 0 ? T.later(cd) : T.course.line(courseCost(s), C.courseChance),
          done, locked: cd > 0 && !done, lockText: cd > 0 && !done ? T.later(cd) : null });
      }
      case 'job': {
        const cd = s.cooldowns.job, done = cd === C.jobCooldown;
        const lockText = done ? null : cd > 0 ? T.later(cd) : s.employed < 1 ? T.job.partTime : null;
        return tile({ icon: T.job.icon, name: T.job.name, line: done ? T.job.doneLine : lockText || T.job.line(C.jobChance),
          done, locked: !!lockText, lockText });
      }
      case 'dms':
        return tile({ icon: T.dms.icon, name: T.dms.name, line: s.insurance ? T.dms.onLine : T.dms.line(dmsCost(s)), done: !!s.insurance });
      case 'life':
        if (!familyFull(s)) return null;
        return tile({ icon: T.life.icon, name: T.life.name, line: s.health.life ? T.life.onLine : T.life.line(lifePremium(s)), done: !!s.health.life });
    }
    return null;
  }
  function decisions(s) {
    return DECISION_IDS.map((id) => decisionTile(s, id)).filter(Boolean);
  }
  // Окно решения: описание, поле (квартира и кредит), итог при сумме opts.amount, кнопка; act / args — вызов Engine.act.
  // can — пройдёт ли действие (на ленте, при новостях и в финале — нет).
  function decisionView(s, id, opts) {
    const T = D.DECISION_TEXT, tile = decisionTile(s, id);
    if (!tile) return null;
    const amount = Math.max(0, round((opts && opts.amount) || 0));
    const open = planOpen(s);
    const v = { id, icon: tile.icon, title: tile.name, text: '', field: null, preview: '', warn: false, can: false,
      confirm: '', act: null, args: [], done: tile.done, locked: tile.locked, lockText: tile.lockText };
    switch (id) {
      case 'home': {
        if (s.home) {
          const W = T.own, proceeds = round(s.home.value * (1 - C.sellCost)), mort = mortgageOf(s);
          Object.assign(v, { title: W.title, text: W.text(C.sellCost), confirm: W.confirm, act: 'sellHome',
            preview: W.preview(proceeds, mort, proceeds - mort) + (proceeds < mort ? ' ' + W.short : ''), warn: proceeds < mort,
            proceeds, mortgage: mort, net: proceeds - mort, can: open });
          break;
        }
        const W = T.home, price = homePrice(s), min = minDownOf(s), rate = mortgageRate(s);
        const down = Math.min(amount, s.cash, price);
        Object.assign(v, { title: W.title, text: W.text(price, min, rate, C.mortgageYears), confirm: W.confirm,
          field: { placeholder: W.field, min }, act: 'buyHome', args: [amount], price, minDown: min, rate, down });
        if (!amount) { v.preview = W.noAmount; break; }
        const cut = amount > s.cash ? W.cashCut(s.cash) + ' ' : '';
        if (down < price * C.minDown - 1) { Object.assign(v, { preview: cut + W.low(min), warn: true }); break; }
        v.can = open;
        if (down >= price) { v.preview = cut + W.full; v.loan = 0; break; }
        const loan = price - down, pmt = annuity(loan, rate, C.mortgageYears);
        Object.assign(v, { loan, payment: pmt, month: pmt / 12, overpay: pmt * C.mortgageYears - loan,
          preview: cut + W.preview(loan, pmt / 12, pmt * C.mortgageYears - loan, C.mortgageYears) });
        break;
      }
      case 'loan': {
        const W = T.loan, max = maxConsumerLoan(s), rate = consumerRate(s);
        Object.assign(v, { text: W.text(max, rate, C.consumerYears), confirm: W.confirm, field: { placeholder: W.field, min: 10000 },
          act: 'takeLoan', args: [amount], max, rate });
        const no = loanRefusal(s);
        if (no) { Object.assign(v, { preview: no, warn: true }); break; }
        if (!amount) { v.preview = W.noAmount; break; }
        const a = Math.min(amount, max);
        if (a < 10000) { Object.assign(v, { preview: W.min, warn: true }); break; }
        const pmt = annuity(a, rate, C.consumerYears);
        Object.assign(v, { amount: a, payment: pmt, month: pmt / 12, overpay: pmt * C.consumerYears - a, can: open,
          preview: W.preview(a, pmt / 12, pmt * C.consumerYears - a) + (amount > max ? W.capped(max) : '') });
        break;
      }
      case 'course': {
        const W = T.course, cost = courseCost(s), cd = s.cooldowns.course;
        Object.assign(v, { text: tile.done ? W.doneText(cd) : W.text(cost, C.courseChance, C.courseBoost), confirm: W.confirm,
          act: 'course', cost, can: open && cd === 0, preview: cd > 0 && !tile.done ? tile.lockText : '' });
        break;
      }
      case 'job': {
        const W = T.job, cd = s.cooldowns.job;
        Object.assign(v, { text: tile.done ? W.doneText(cd) : W.text(C.jobChance, C.jobCooldown), confirm: W.confirm,
          act: 'jobHunt', can: open && !tile.done && !tile.locked, preview: tile.locked ? tile.lockText : '' });
        break;
      }
      case 'dms': {
        const W = T.dms, cost = dmsCost(s);
        Object.assign(v, { text: W.text(cost, C.insuranceCover), confirm: s.insurance ? W.off : W.on, act: 'insurance', cost, can: open });
        break;
      }
      case 'life': {
        const W = T.life, cost = lifePremium(s);
        Object.assign(v, { text: D.HEALTH_TEXT.lifeDesc(cost), confirm: s.health.life ? W.off : W.on, act: 'lifeInsurance', cost, can: open });
        break;
      }
    }
    if (!open && !v.preview) v.preview = T.closed;
    return v;
  }

  // Уровни жизни для ряда кнопок бюджета: цена в месяц (жизнь и аренда) через budget на копии состояния (s не меняется)
  function lifestyles(s) {
    return D.LIFESTYLES.map((ls, i) => {
      const b = budget(Object.assign({}, s, { lifestyle: i }));
      return { i, name: ls.name, desc: ls.desc, month: round((b.living + (s.home ? 0 : b.housing)) / 12), active: i === s.lifestyle };
    });
  }

  // Курс для панели «Экономика»: null без валюты в стране и ниже уровня «Вкладчик»; change — изменение с прошлого хода (null в первом)
  function fxView(s) {
    if (!s.fx || levelOf(s) < 2) return null;
    const f = s.fx, T = D.CURRENCY_TEXT;
    const change = f.last ? f.rate / f.last - 1 : null;
    return { rate: f.rate, change, spread: fxSpread(s), buy: fxAsk(s), sell: fxBid(s), units: f.units, value: fxValue(s),
      label: T.economy, rateText: '1 $ = ' + T.rate(f.rate), changeText: change == null ? null : T.change(change) };
  }

  // Окно сделки (kind — 'terms' | 'bonds'): сроки со ставками, сумма из поля панели, итог, посчитанный движком, лоты с кнопками.
  // opts: { amount, term, renew }. На ленте и ниже «Вкладчика» кнопок нет. Состояние и RNG не трогаются.
  const DEAL_TERM = { terms: 3, bonds: 5 };   // срок, выбранный при открытии окна
  function dealView(s, kind, opts) {
    const FT = D.FIXED_TEXT, W = FT.deal, m = s.macro || {};
    if (kind !== 'terms' && kind !== 'bonds') return null;
    opts = opts || {};
    const isTerm = kind === 'terms';
    const rates = (isTerm ? m.termRates : m.bondYields) || {};
    const list = isTerm ? Object.keys(X.termPremium).map(Number) : X.bondTerms;
    const term = list.includes(+opts.term) ? +opts.term : DEAL_TERM[kind];
    const renew = opts.renew !== false;
    const live = s.phase === 'live';
    const open = !live && !s.over && s.phase === 'plan' && !s.pending.some(isNews) && levelOf(s) >= 2;
    const amount = Math.max(0, Math.min(round(opts.amount || 0), s.cash));
    const rate = rates[term] || 0;
    let preview;
    if (!(amount > 0)) preview = W.noAmount;
    else if (isTerm) preview = W.termPreview(amount, term, round(amount * Math.pow(1 + rate, term)), renew);
    else preview = W.bondPreview(amount, term, round(amount * rate));
    // налог в момент сделки («Вкладчик», страна с налогом): оговорка в итоге, налог на кнопке продажи выпуска
    const K = taxOf(s), TT = D.TAX_TEXT;
    if (K && amount > 0) preview += TT.dealNote(kind, K.rate);
    const sellTax = (b) => saleTax(s, b.value - b.cost, bondYear(b));
    const endAge = (l) => s.age + (l.ends - s.year);
    const lots = isTerm
      ? s.terms.map((l) => ({ id: l.id, text: W.termLot(l.value, l.rate, endAge(l)), note: l.ends < s.year ? W.ended : '',
        value: l.value, base: l.base, rate: l.rate, ends: l.ends, endAge: endAge(l), renew: l.renew, burn: l.value - l.base,
        actions: open ? [{ act: 'closeTerm', id: l.id, label: W.close(l.value - l.base) }, { act: 'termRenew', id: l.id, label: W.renew(l.renew), on: l.renew }] : [] }))
      : s.bonds.map((b) => ({ id: b.id, text: W.bondLot(b.face, b.coupon, endAge(b)), note: W.bondValue(b.value, b.value - b.cost),
        face: b.face, coupon: b.coupon, ends: b.ends, endAge: endAge(b), value: b.value, gain: b.value - b.cost,
        tax: K ? sellTax(b) : null,
        actions: open ? [{ act: 'sellBond', id: b.id, label: W.sell(b.value) + (K ? TT.sell(sellTax(b)) : '') }] : [] }));
    return {
      kind, title: W[kind].title, icon: W[kind].icon, intro: W[kind].intro, termH: W.termH, lotsH: W[kind].lotsH, noLots: W[kind].noLots,
      confirm: W[kind].confirm, done: W.done, liveText: live ? W.live : null,
      terms: list.map((t) => ({ term: t, rate: rates[t] || 0, label: FT.notes.best(t, rates[t] || 0), active: t === term })),
      term, renew: isTerm ? { on: renew, label: renew ? W.renewOn : W.renewOff, alt: renew ? W.renewOff : W.renewOn } : null,
      amount, amountText: W.amount(amount), preview, lots,
      can: open && amount > 0, act: isTerm ? 'openTerm' : 'buyBond', args: isTerm ? [amount, term, renew] : [amount, term],
      live,
    };
  }
  // Подшаг «Акции компаний» окна «Портфель» (чтение, состояние и RNG не трогаются): компании на рынке по порядку отраслей —
  // название, отрасль, рост цены за прошлый год, дивидендная доходность, сигнал (виден show лет, без признака беды),
  // позиция и прибыль, кнопки «купить» / «продать» (сумма — из поля окна); пустое место — год выхода новой компании.
  // Скрытые долг и качество не отдаются. null в стране без компаний.
  function sharesView(s) {
    if (!s.firms) return null;
    const T = D.FIRM_TEXT, W = T.step, live = s.phase === 'live';
    const open = !live && !s.over && s.phase === 'plan' && !s.pending.some(isNews) && levelOf(s) >= 3;
    const rows = s.firms.map((f) => {
      const S = sectorOf(f);
      if (f.state === 'gone') {
        const age = s.age + (f.relist - s.year);
        return { slot: f.slot, id: null, gone: true, sector: S.name, text: W.gone(S.name, age), relistAge: age, actions: [] };
      }
      const sig = f.signal && s.year - f.signal.year < FC.signal.show ? f.signal : null;
      const sigAge = sig ? s.age - (s.year - sig.year) : null;
      const p = s.shares[f.id];
      const div = f.state === 'trouble' ? 0 : S.div;
      return {
        slot: f.slot, id: f.id, gone: false, name: f.name, sector: S.name, sectorText: T.sector(S.name), title: T.title(f.name, S.name),
        ret: f.ret, retText: W.ret(f.ret), div, divText: W.div(div),
        signal: sig ? { text: sig.text, year: sig.year, age: sigAge, now: sig.year === s.year, label: W.signal(sig.text, sigAge) } : null,
        position: p ? { value: p.value, cost: p.cost, gain: p.value - p.cost } : null,
        actions: open ? [{ act: 'buyShares', id: f.id, label: W.buy, hint: W.buyHint },
          ...(p ? [{ act: 'sellShares', id: f.id, label: W.sell, hint: W.sellHint }] : [])] : [],
      };
    });
    const ids = Object.keys(s.shares);
    return { title: W.title, icon: W.icon, intro: W.intro, retH: W.retH, divH: W.divH, posH: W.posH, none: W.none,
      liveText: live ? W.live : null, live, can: open, rows,
      total: sharesValue(s), cost: sharesCost(s), count: ids.length,
      warn: rows.filter((r) => r.position && r.signal && r.signal.now).length };
  }
  // Ставки фонда и облигаций для панели «Экономика»: null ниже «Вкладчика»
  function ratesView(s) {
    if (levelOf(s) < 2 || !s.macro || !s.macro.bondYields) return null;
    const m = s.macro, FT = D.FIXED_TEXT, K = taxOf(s);
    return { fund: m.fundRate, bond1: m.bondYields[1], bond10: m.bondYields[10], label: FT.ratesH, text: FT.rates(m.fundRate, m.bondYields[1], m.bondYields[10]),
      // налог на доход от вложений и льгота страны — только в стране с налогом
      tax: K ? { rate: K.rate, longYears: K.longYears, longCut: K.longCut, label: D.TAX_TEXT.ratesH, text: D.TAX_TEXT.rates(K) } : null };
  }
  // Карточка и окно «Экономика» целиком (чтение, состояние и RNG не трогаются): режим, 4 плитки ставок года (ключевая,
  // доллар с «Вкладчика» в стране с валютой или ипотека, вклады, кредитка), строки окна (ставки, доллар, фонд и облигации,
  // налог, брокер с «Инвестора»), прошлый год или пояснение первого года. Ставки ипотеки и кредитки — те же функции, что
  // в решениях и портфеле; интерфейс только выводит. Строки — готовый текст, term — термин словаря для «?».
  const cardRate = (s) => s.macro.keyRate + C.cardSpread;
  function economyView(s) {
    const ET = D.ECONOMY_TEXT, m = s.macro, p = s.prevMacro;
    const R = m.regime && D.REGIMES[m.regime];
    const fv = fxView(s), rv = ratesView(s);
    const tile = (label, term, value, sub) => ({ label, term: term || null, value, sub: sub || null });
    const line = (label, term, text, wrap) => ({ label, term: term || null, text, wrap: !!wrap });
    const tiles = [
      tile(ET.key, 'keyRate', pct(m.keyRate)),
      fv ? tile(fv.label, 'fx', D.CURRENCY_TEXT.rate(fv.rate), fv.changeText) : tile(ET.mortgage, null, pct(mortgageRate(s))),
      tile(ET.deposits, null, pct(m.depositRate)),
      tile(ET.card, null, pct(cardRate(s))),
    ];
    const rows = [
      line(ET.key, 'keyRate', pct(m.keyRate)),
      line(ET.deposits, null, pct(m.depositRate)),
      line(ET.mortgage, 'mortgage', pct(mortgageRate(s))),
      line(ET.card, null, pct(cardRate(s))),
    ];
    if (fv) rows.push(line(fv.label, 'fx', fv.rateText + (fv.changeText ? ' · ' + fv.changeText : '')));
    if (rv) rows.push(line(rv.label, 'bonds', rv.text, true));
    if (rv && rv.tax) rows.push(line(rv.tax.label, 'tax', rv.tax.text, true));
    // брокер — с «Инвестора» в стране с брокером: комиссия перевода и мировой рынок прошлого года в $
    if (s.abroad && levelOf(s) >= 3) {
      rows.push(line(D.BROKER_TEXT.economyH, 'broker', D.BROKER_TEXT.economy(brokerFee(s), s.world.last), true));
      // переводы к брокеру (capital-controls): открыты / закрыты и что заморожено; термин — причина закрытия,
      // при открытых переводах и заморозке — «Заморозка активов», иначе брокер
      const A = s.abroad, open = brokerOpen(s), why = brokerWhy(s);
      rows.push(line(D.BROKER_TEXT.transfersH, !open ? why : A.temp + A.lost >= 1 ? 'freeze' : 'broker', D.BROKER_TEXT.transfers(open, why, A.temp, A.until - s.year, A.lost), true));
    }
    const PI = s.priceIndex;
    const last = p ? { inflation: p.inflation, stocks: stockTotalOf(p), house: p.houseGrowth,
      prices: PI, pricesText: '×' + (PI >= 100 ? Math.round(PI).toLocaleString('ru-RU') : PI.toFixed(2).replace('.', ',')) } : null;
    return {
      title: ET.title, crisis: !!m.crisis,
      regime: R ? { name: R.name, tone: R.tone, year: m.regimeYear, desc: R.desc } : null,
      tiles, rows, last, first: last ? null : ET.first,
    };
  }
  // «До подушки»: подушка — полгода расходов и платежей; есть — вклад и фонд ликвидности вместе; gap — сколько добавить из наличных;
  // where — куда класть (фонд — с «Вкладчика» или если он уже есть)
  // Строка о брокере для события «Экономика меняется» (с «Инвестора», страна с брокером, год входа в режим): изоляция — итог
  // жребия заморозки, режим валютного контроля — «вносить нельзя, выводить можно». Иначе null. Чтение, RNG не трогается.
  function brokerNews(s) {
    const m = s.macro || {};
    if (!s.abroad || levelOf(s) < 3 || !m.regimeChanged || brokerOpen(s)) return null;
    if (m.freeze) return D.BROKER_TEXT.newsIsolation(m.freeze, s.abroad.temp);
    return brokerWhy(s) === 'control' ? D.BROKER_TEXT.newsControl : D.BROKER_TEXT.newsIsolation({ kind: 'none', usd: 0 }, 0);
  }
  function cushion(s) {
    const b = budget(s), target = round((b.expenses + b.loans) / 2), have = s.deposit + s.fund;
    const where = s.fund > 0 || levelOf(s) >= 2 ? 'На вклад и в фонд' : 'На вклад';
    return { target, have, need: Math.max(0, target - have), gap: Math.max(0, Math.min(s.cash, target - have)), where };
  }

  const Engine = {
    newGame, portfolio, fxView, fxValue, dealView, sharesView, sharesValue,
    // компании (проверки в Node): поток компаний, начало года и шаг 5 для компаний (меняют состояние, интерфейс их не вызывает)
    firmRand, firmRandn, firmsStart, firmsYear, ratesView, economyView, cushion, liquidity, brokerNews,
    // экран-пульт (чтение): плитки и окна крупных решений, уровни жизни с ценой, ожидаемая инфляция года
    decisions, decisionView, lifestyles, expectedInflation: (s) => expectedMacro(s).inf,
    // фиксированный доход (проверки в Node): доходность остатка срока, цена выпуска, ставки года;
    // правила списаний (обычная нехватка, тяжёлый удар, доля при разводе) — меняют состояние, интерфейс их не вызывает
    bondYield, bondPrice, fixedRates, pay, payHeavy, payOut, gameYears, budget, advice, act, endYear, currentEvent, resolveEvent, householdView, householdScreen,
    // лента года: переход к ленте, бегунок, ближайшая остановка, истечение ложной срочности
    liveYear, advance, nextStop, timeoutEvent,
    // wallet — снимок счетов и долгов (ключи как у paid событий года)
    netWorth, totalDebt, consumerDebt, assets, wallet, homePrice, maxConsumerLoan, activeKids, monthSpend, annuity,
    // чтение без изменения состояния (проверки в Node): шанс развода года, раздел, цель счастья
    divorceChance, divorceQuote, happinessTarget: (s) => happinessTarget(s, budget(s)),
    // здоровье: шансы года, доли исходов лечения, последствия утраты, взнос страховки жизни
    illChance, accidentChance, treatOdds, lossQuote, lifePremium,
    // родители: шансы шагов года, возраст родителей
    parentChances, parentAge: (s) => (s.parents ? parentAge(s) : null),
    // валюта: поток случайных чисел курса (s и номер броска; s.rng не трогается), итоги партии по текущему состоянию
    fxRandn, computeFinal,
    // зарубежный брокер (проверки в Node): стоимость позиции, поток мирового рынка; worldStart / worldYear — начало и шаг 5 года
    // для мирового рынка (меняют состояние, интерфейс их не вызывает)
    abroadValue, worldRandn, worldStart, worldYear,
    // ограничения на деньги за рубежом (capital-controls): свободная часть, замороженное навсегда, переводы открыты, жребий года
    abroadFree, abroadLost, brokerOpen, capitalControls, worldRand,
    // налоги и социалка (чтение, проверки в Node): налог продажи с прибылью gain и годом покупки y, госпенсия за зарплату
    saleTax, pensionOf, dmsCost,
    CONFIG: C,
  };
  root.Engine = Engine;
  if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
})(typeof globalThis !== 'undefined' ? globalThis : window);
