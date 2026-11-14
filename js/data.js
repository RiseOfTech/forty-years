/* «Сорок лет» — данные: константы, уровни жизни, события, словарь.
   Здесь нет логики расчёта года — только параметры и контент. */
(function (root) {
  'use strict';

  // ---------- Форматирование ----------
  function money(x) {
    if (!isFinite(x)) return '—';
    const a = Math.abs(x), sign = x < 0 ? '−' : '';
    // крупные единицы: 2 знака до ×10, 1 знак до ×100, дальше целые (как «млн» в v1)
    const big = (unit, name) => sign + (a / unit).toFixed(a >= unit * 100 ? 0 : a >= unit * 10 ? 1 : 2).replace('.', ',') + ' ' + name + ' ₽';
    if (a >= 1e12) return big(1e12, 'трлн');
    if (a >= 1e9) return big(1e9, 'млрд');
    if (a >= 1e6) return big(1e6, 'млн');
    if (a >= 1e3) return sign + Math.round(a / 1e3).toLocaleString('ru-RU') + ' тыс ₽';
    return sign + Math.round(a) + ' ₽';
  }
  function monthly(x) { return money(x / 12) + '/мес'; }
  function pct(x, digits) {
    return (x * 100).toFixed(digits == null ? 1 : digits).replace('.', ',') + '%';
  }
  // «год», «года», «лет» для числа n
  function yearsWord(n) {
    const a = n % 100, b = n % 10;
    if (a >= 11 && a <= 14) return 'лет';
    return b === 1 ? 'год' : b >= 2 && b <= 4 ? 'года' : 'лет';
  }
  const fmt = { money, monthly, pct, yearsWord };

  // ---------- Константы ----------
  const CONFIG = {
    startAge: 22,                 // возраст старта «Выпускника» (в движке и UI не читается — см. STARTS)
    years: 40,                    // длина партии «Выпускника» (в движке и UI не читается — см. gameYears)
    endAge: 62,                   // пенсия при любом старте
    startCash: 60000,
    startSalary: 600000,          // на руки, в год (50 тыс/мес)
    baseLiving: 280000,           // «Обычный» уровень, без жилья
    partnerLivingMult: 1.6,       // вдвоём дешевле, чем ×2
    partnerSalaryMult: 0.85,
    rent: 216000,                 // 18 тыс/мес
    apartmentPrice: 5000000,
    homeMaintenance: 0.01,
    sellCost: 0.03,
    minDown: 0.2,
    mortgageYears: 20,
    mortgageSpread: 0.02,
    consumerSpread: 0.09,
    consumerYears: 3,
    cardSpread: 0.20,
    kidCost: 150000,
    kidYears: 18,
    carUpkeep: 70000,
    insuranceCost: 25000,
    insuranceCover: 0.8,
    courseCost: 150000,
    courseCooldown: 5,
    courseBoost: 0.10,
    courseChance: 0.85,
    jobCooldown: 3,
    jobChance: 0.45,
    pensionRate: 0.35,
    pensionCap: 360000,           // потолок госпенсии на человека, в ценах старта (30 тыс/мес)
    safeWithdrawal: 0.04,
    twinRate: 0.15,
    eventChance: 0.7,
    // Крупное событие: |деньги события| ≥ bigEventShare × годовой доход семьи — уведомление останавливает ленту окном
    // (порог интерфейса, экономику не меняет; подбор — BALANCE.md, year-events-recap)
    bigEventShare: 0.05,
    macro: {
      baseInflation: 6,   // %
      crisisChance: 0.09,
      realStock: 0.06,
      stockVol: 0.16,
      realHouse: 0.01,
    },
    // Твёрдая валюта (условный доллар) в странах с COUNTRIES[].fx: курс на старте (₽ за 1 $) и мировая инфляция года
    // worldInf + N(0, worldInfSd) в пределах [worldInfMin, worldInfMax]. Параметры курса по странам — в COUNTRIES[].fx.
    fx: { startRate: 100, worldInf: 0.02, worldInfSd: 0.005, worldInfMin: 0, worldInfMax: 0.05 },
    // Мировой рынок (зарубежный брокер, страны с COUNTRIES[].broker; поток случайных чисел — worldRand, не основной RNG).
    // Реальная доходность года в $: real + sd · N(0, 1), не ниже floor; div — доля дивидендов (в цену покупки и декларацию).
    // Мировой кризис: шанс crisis в начале года со 2-го года, не чаще чем раз в gap лет; обвал — доля из shock [мин, макс];
    // в год кризиса средней нет, reboundYears следующих лет — надбавка rebound. expect — ожидание реальной доходности
    // для строки доходности портфеля (без броска). Подбор — BALANCE.md (add-foreign-broker).
    world: { real: 0.068, sd: 0.16, div: 0.02, floor: -0.6, crisis: 0.05, gap: 5, shock: [0.25, 0.45], rebound: 0.08, reboundYears: 2, expect: 0.06 },
    // Компании местного рынка (add-single-stocks): только в странах с режимами, на любом уровне (это экономика страны).
    // Поток случайных чисел — firmRand (не основной RNG). Места компаний — по порядку order, по одной отрасли на место.
    // Отрасль: noise — шум реальной доходности за год, div — дивидендная доходность (наличными), shock — множитель обвала
    // при входе в кризис, debt — веса долговой нагрузки новой компании, tilt — наклон реальной доходности по режимам
    // (в каждом режиме сумма по шести отраслям 0: корзина «все поровну» идёт как индекс), house — доля отклонения реального
    // роста жилья от среднего режима (девелопер), realty — флаг связи с недвижимостью (этап 5).
    // Беда: шанс = base · debt[долг] · (qualityTop − качество) · (entry в год входа в плохой режим | bad в плохой год | 1),
    // длится years [мин, макс] лет, penalty — к реальной доходности в год беды. Исход: банкротство с шансом chance
    // (+ high при высокой долговой нагрузке), иначе отскок bounce [мин, макс]. Сигнал: просадка dip у беды, ложная тревога
    // у здоровой компании с шансом falseChance (× falseBad в плохой год) и просадкой falseDip; значок виден show лет.
    // relist — лет до новой компании [мин, макс]. Подбор — BALANCE.md (add-single-stocks).
    firms: {
      order: ['ore', 'bank', 'tech', 'retail', 'developer', 'energy'],
      sectors: {
        ore:       { name: 'Сырьё',      noise: 0.25, div: 0.06, shock: 1.0, debt: { low: 0.3, mid: 0.5, high: 0.2 },
          tilt: { growth: 0, stagnation: -0.02, recession: -0.02, stagflation: 0.04, fxCrisis: 0.12, hyper: 0.08, isolation: -0.04 } },
        bank:      { name: 'Банк',       noise: 0.22, div: 0.05, shock: 1.3, debt: { low: 0.2, mid: 0.5, high: 0.3 },
          tilt: { growth: 0.02, stagnation: -0.01, recession: -0.05, stagflation: -0.04, fxCrisis: -0.08, hyper: -0.06, isolation: 0.03 } },
        tech:      { name: 'IT',         noise: 0.35, div: 0,    shock: 1.2, debt: { low: 0.5, mid: 0.4, high: 0.1 },
          tilt: { growth: 0.05, stagnation: 0.03, recession: -0.02, stagflation: -0.03, fxCrisis: -0.04, hyper: -0.02, isolation: 0 } },
        retail:    { name: 'Ритейл',     noise: 0.15, div: 0.04, shock: 0.7, debt: { low: 0.4, mid: 0.4, high: 0.2 },
          tilt: { growth: -0.02, stagnation: 0.01, recession: 0.05, stagflation: 0.02, fxCrisis: 0.02, hyper: 0, isolation: 0.02 } },
        developer: { name: 'Девелопер',  noise: 0.28, div: 0.02, shock: 1.4, debt: { low: 0.1, mid: 0.4, high: 0.5 }, house: 0.8, realty: true,
          tilt: { growth: 0, stagnation: -0.01, recession: -0.02, stagflation: -0.01, fxCrisis: -0.04, hyper: 0.02, isolation: -0.03 } },
        energy:    { name: 'Энергетика', noise: 0.12, div: 0.07, shock: 0.6, debt: { low: 0.4, mid: 0.5, high: 0.1 },
          tilt: { growth: -0.05, stagnation: 0, recession: 0.06, stagflation: 0.02, fxCrisis: 0.02, hyper: -0.02, isolation: 0.02 } },
      },
      trouble: { base: 0.006, debt: { low: 0.3, mid: 1, high: 2.5 }, qualityTop: 1.6, entry: 8, bad: 2, years: [1, 2], penalty: -0.10 },
      bust: { chance: 0.6, high: 0.15, bounce: [0.15, 0.30] },
      signal: { dip: [0.15, 0.30], falseChance: 0.007, falseBad: 2, falseDip: [0.05, 0.15], show: 2 },
      relist: [1, 3],
    },
    // Фиксированный доход (уровень «Вкладчик», все страны). Ставки года — из ключевой ставки и ставки вклада, без случайных чисел:
    // фонд ликвидности = ключевая − fundFee (не ниже minRate); срочный вклад = ставка вклада + termPremium[срок];
    // облигации: доходность срока n = L + (ключевая − L) · w(n) + slope · min(n, 10) / 10 (не ниже minYield),
    // w(n) = (1 − e^(−n/tau)) / (n/tau), L — долгосрочная ставка страны (COUNTRIES[].bonds.longRate).
    // termPremium[3] подобран в add-bonds-and-funds: при +2 п.п. срочный вклад в «Обычной» догонял индекс акций (BALANCE.md)
    fixed: { fundFee: 0.0075, minRate: 0.001, termPremium: { 1: 0.01, 3: 0.015 }, bondTerms: [1, 3, 5, 10], tau: 3, slope: 0.01, minYield: 0.002 },
    // Семья в режиме 'full'. Суммы — в ценах старта, умножаются на индекс цен. Числа — ориентиры для баланса.
    family: {
      // уровень трат на детей: mult — множитель расходов по этапам, gain — прирост шансов ребёнка в год, happy — к цели счастья
      spend: {
        base: { name: 'Базово', mult: 0.7, gain: 0.5, happy: 0, desc: 'Самое нужное' },
        good: { name: 'Хорошо', mult: 1.0, gain: 1.5, happy: 1, desc: 'Кружки, отдых, репетитор при нужде' },
        best: { name: 'Всё лучшее', mult: 1.8, gain: 1.9, happy: 2, desc: 'Лучшие кружки, школы, поездки' },
      },
      // планы на детей: birth — базовый шанс рождения в год при наличии партнёра
      plans: {
        notNow: { name: 'Не сейчас', birth: 0.03 },
        ready: { name: 'Готовы', birth: 0.35 },
      },
      // этапы: возраст ребёнка from–to включительно, care — расход в год при уровне «хорошо»
      stages: [
        { from: 0, to: 2, care: 180000, name: 'Малыш' },
        { from: 3, to: 6, care: 90000, name: 'Детский сад' },
        { from: 7, to: 10, care: 150000, name: 'Начальная школа' },
        { from: 11, to: 14, care: 190000, name: 'Школа' },
        { from: 15, to: 17, care: 260000, name: 'Старшие классы' },
        { from: 18, to: 22, care: 0, name: 'После школы' },
      ],
      // 18–22: расход при «хорошо» по выбору в развилке «Вуз» (null — пока не решено, как «без вуза»)
      uniCare: { budget: 120000, paid: 120000, none: 60000 },
      uniName: { budget: 'Вуз, бюджет', paid: 'Платный вуз', none: 'Без вуза' },
      privateKinder: 210000,      // частный сад сверх государственного, без множителя
      paidUni: 330000,            // платный вуз сверх бюджета, без множителя
      kinderName: { public: 'гос. сад', private: 'частный сад' },
      // уход за ребёнком 0–2 лет: emp — занятость того, кто сидит, по возрасту ребёнка; career — множитель карьерного роста
      careYears: 3,
      care: {
        partner: { name: 'Сидит партнёр', partner: { emp: [0.3, 0.6, 0.6], career: 0 } },
        self: { name: 'Сижу я', self: { emp: [0.3, 0.6, 0.6], career: 0 } },
        nanny: { name: 'Няня', nanny: 300000 },
        part: { name: 'Оба на неполный день', self: { emp: [0.8, 0.8, 0.8], career: 0.5 }, partner: { emp: [0.8, 0.8, 0.8], career: 0.5 } },
        // родители игрока (здоровы и рядом): занятость взрослых не падает, оплачиваемого ухода нет; в опеке — жребий
        grandma: { name: 'Бабушка и дедушка' },
      },
      // рождение: p = max(birthFloor, plans.birth · ageF); ageF = 1 до fullAge, линейно до lowF к zeroAge, после — lateF
      birthFloor: 0.002, birthFullAge: 35, birthZeroAge: 44, birthLowF: 0.1, birthLateF: 0.01, birthGap: 2,
      // встреча: p = max(meetFloor, base(возраст) · (0.7 + 0.6 · счастье / 100)); meetAges — [до возраста, base]
      meetAges: [[25, 0.12], [33, 0.22], [40, 0.12], [50, 0.06], [Infinity, 0.03]],
      meetFloor: 0.01,
      partnerSalary: [0.6, 0.5],  // зарплата партнёра: зарплата игрока · (0.6 + 0.5 · rand)
      kidTalkChance: 0.15, kidTalkMaxAge: 42,
      // шансы ребёнка: старт clamp(mean + sd · randn, min, max); каждый год 0–17 прирост gain + noise · randn
      chanceStart: { mean: 50, sd: 12, min: 10, max: 90 }, chanceNoise: 1.5, privateKinderGain: 0.5,
      // поступление на бюджет: clamp((chance − uniBase) / uniSpan, uniMin, uniMax)
      uniBase: 30, uniSpan: 60, uniMin: 0.1, uniMax: 0.9,
      // исход в outcomeAge: «стоит на ногах» с p = clamp(own + chance / 200 + (вуз ? uniBonus : 0), ownMin, ownMax)
      outcomeAge: 22, own: 0.35, ownPerChance: 1 / 200, uniBonus: 0.1, ownMin: 0.15, ownMax: 0.92,
      help: { label: 'Помощь взрослому ребёнку', amount: 100000, untilAge: 30 },
      adultAge: 23,               // с этого возраста расхода на ребёнка нет
      fullOnly: 'В этой стране семья как в первой версии',
      // брак в режиме 'full': крепость 0–100, развод, раздел, опека, алименты. Суммы — в ценах старта.
      marriage: {
        bondStart: [40, 40],      // крепость при свадьбе: 40 + 40 · rand
        sigma: 3, calm: 3,        // дрейф за год: sigma · randn − стресс (+ calm, если стресса нет)
        // слагаемые стресса года: долг по кредитке или потребкредиту, неполная занятость не из-за декрета,
        // вход экономики в плохой режим (только первый год), общий ребёнок младше babyAge, счастье ниже unhappyBelow
        // illness — тяжёлый диагноз игрока или партнёра в этом году (см. health)
        // parents — уход за родителями своими силами (игрока или партнёра, см. parents)
        stress: { debt: 2, jobless: 2, badRegime: 3, baby: 2, unhappy: 2, illness: 2, parents: 2 }, babyAge: 3, unhappyBelow: 40,
        moods: { calm: 60, quarrels: 35 },   // крепость ≥ calm — «спокойно», ≥ quarrels — «бывают ссоры», ниже — «напряжённо»
        // шанс развода: (floor + k · max(0, (pivot − крепость) / pivot)²) · glue · кулдаун; при крепости 20 ≈ 8%
        floor: 0.005, k: 0.26, pivot: 45,
        glue: 0.5, glueAge: 12,   // «клей детей»: общий ребёнок младше glueAge живёт с игроком
        heavyMult: 0.3, heavyYears: 3,   // кулдаун тяжёлых ударов
        split: 0.5,               // доля партнёра без договора
        prenupCost: 50000, prenupHappy: -1,
        lawyer: 200000, divorceHappy: -15,   // юрист и переезд
        court: 150000, courtChance: 0.35,    // суд об опеке: плата и шанс по каждому ребёнку
        custodyAge: 18,           // опека и алименты — на детей младше этого возраста
        alimony: [0, 0.25, 0.33, 0.5],       // доля зарплаты платящего на 0 / 1 / 2 / 3+ детей
        payoutYears: 10,          // кредит «Выплата доли партнёру»: ключевая + mortgageSpread
      },
      // здоровье в режиме 'full': тяжёлая болезнь, инвалидность, утрата партнёра, страховки. Суммы — в ценах старта.
      health: {
        // шанс тяжёлой болезни в год: max(floor, base + perYear · (возраст − pivotAge)) · stressMult (счастье < unhappyBelow
        // или долг по кредитке) · кулдаун; возраст партнёра = возраст игрока
        base: 0.01, perYear: 0.001, pivotAge: 30, floor: 0.005, stressMult: 1.25, unhappyBelow: 40,
        accident: 0.0006,         // внезапная смерть партнёра в год: accident · смертность страны · кулдаун
        cost: [600000, 900000],   // платное лечение: 600 000 + 900 000 · rand
        // лечение: emp — занятость того, кто болеет, в этот год; odds — выздоровление / инвалидность / смерть
        treat: {
          paid: { emp: 0.8, odds: [0.85, 0.12, 0.03] },   // платная клиника и по ДМС
          free: { emp: 0.5, odds: [0.70, 0.22, 0.08] },
        },
        deathCap: 0.3,            // доля смерти · смертность страны — не больше; излишек к смерти берётся из инвалидности
        disabledPay: [0.5, 0.2],  // инвалидность: зарплата × (0.5 + 0.2 · rand), навсегда
        disabledHappy: -10, recoverHappy: -4,
        funeral: 150000, lossHappy: -20, lossEmp: 0.7,
        // страховка жизни: ставка по возрасту игрока от rate[0] в rateAges[0] до rate[1] в rateAges[1] (за пределами — края);
        // страховая сумма и выплаты — в годовых зарплатах: смерть партнёра — death, инвалидность того, кто болел, — disability
        life: { rate: [0.004, 0.012], rateAges: [30, 60], death: 3, disability: 1 },
        borrower: 0.008,          // страховка заёмщика: доля остатка застрахованной ипотеки в год
        survivorLabel: 'Пенсия по потере кормильца',
      },
      // родители игрока в режиме 'full': одна единица «родители». Суммы — в ценах старта, × нужда по достатку × нужда страны
      // (COUNTRIES[].parents.need) × индекс цен. Возраст родителей = возраст игрока + gap.
      parents: {
        gap: [25, 8],             // gap = 25 + floor(8 · rand): 25–32 года
        wealth: { poor: 0.3, middle: 0.5, rich: 0.2 },   // достаток при создании партии (один rand)
        need: { poor: 1.0, middle: 0.6, rich: 0.15 },    // нужда по достатку
        // шаги здоровья (A — возраст родителей): well → help: max(floor, k · (A − pivot));
        // help → care: max(floor, k · (A − pivot)) · helpMult; care → gone: clamp(base + k · (A − pivot), min, max) · careMult;
        // сразу к утрате (из well и help): (base + k · max(0, A − pivot)) · (help ? helpMult : 1)
        wellStep: { k: 0.012, pivot: 60, floor: 0.005 },
        helpStep: { k: 0.015, pivot: 68, floor: 0.01 },
        careStep: { base: 0.15, k: 0.01, pivot: 80, min: 0.10, max: 0.50 },
        sudden: { base: 0.002, k: 0.0015, pivot: 65 },
        helpMult: { none: 1, some: 0.85, much: 0.8 },
        careMult: { nurse: 0.85, home: 1, self: 0.9, partner: 0.9 },
        // помощь в год, пока родителям нужна помощь (переключатель «Помощь родителям»)
        help: {
          none: { name: 'Не помогаем', amount: 0, desc: 'Помогать, когда попросят' },
          some: { name: 'Помогаем', amount: 120000, desc: 'Каждый месяц' },
          much: { name: 'Щедро', amount: 300000, desc: 'Щедро каждый месяц' },
        },
        // уход в год: сиделка и пансионат — деньги; самому или партнёру — время (занятость и карьера того, кто ухаживает)
        cost: { nurse: 600000, home: 360000, self: 0, partner: 0 },
        selfCare: { emp: 0.7, career: 0.5 },
        sibling: { chance: 0.3, cost: 0.5, emp: 0.85, career: 0.75 },   // брат или сестра берёт часть ухода
        careHappy: { nurse: 0, home: -6, self: -4, partner: -2 },
        ask: { chance: 0.2, amount: 150000 },   // всплеск «Родителям нужны деньги» (бедные и средние, шаги help и care)
        funeral: 150000, lossHappy: -10,
        inherit: { poor: 0, middle: 1500000, rich: 5000000 },
        weddingGift: { poor: 0, middle: 150000, rich: 500000 },
        downGift: { chance: 0.15, maxAge: 40 },   // «Родители помогут со взносом» (обеспеченные, без квартиры, один раз)
        sandwich: [45, 55],       // годы «сэндвича» для статистики и урока: возраст игрока включительно
        // родители партнёра: подарок на свадьбу при x = rand < giftChance — giftBase + giftK · x; эпизод на месте 6 — chance в год
        inLaws: { chance: 0.04, giftChance: 0.5, giftBase: 100000, giftK: 400000, amount: 100000, refuseHappy: -3, refuseBond: -5 },
      },
    },
  };

  // ---------- Режимы экономики ----------
  // Все ставки и доли — дроби (0.04 = 4%). Доходность акций и жилья — реальная, сверх инфляции.
  // inf*: среднее, разброс, пределы инфляции; key*: ключевая = keyMult·инфл + keyPremium, в пределах keyMin–keyMax;
  // stockReal/stockVol: акции; houseReal/houseVol: жильё; wageIndex: доля инфляции в индексации зарплаты;
  // careerMult: множитель карьерного роста; wageShock: поправка к росту зарплаты; layoff: шанс сокращения;
  // shockMin/shockMax: падение акций при входе в режим (0 — нет шока); rebound: прибавка к акциям 2 некризисных года после шока.
  const REGIMES = {
    growth: {
      name: 'Рост', tone: 'good',
      desc: 'Экономика растёт. Цены растут умеренно, компании нанимают, зарплаты обгоняют инфляцию, акции в среднем дорожают. Вклад едва опережает инфляцию.',
      lesson: 'В хорошие годы легко поверить, что так будет всегда. Именно сейчас стоит собрать подушку и откладывать: плохие времена приходят без предупреждения, а копить в них намного труднее.',
      infMean: 0.04, infSd: 0.01, infMin: 0.015, infMax: 0.08,
      keyMult: 1, keyPremium: 0.02, keyMin: 0.01, keyMax: 0.30,
      stockReal: 0.085, stockVol: 0.15, houseReal: 0.02, houseVol: 0.04,
      wageIndex: 1.0, careerMult: 1.0, wageShock: 0, layoff: 0.03,
      shockMin: 0, shockMax: 0, rebound: 0,
    },
    stagnation: {
      name: 'Стагнация', tone: 'neutral',
      desc: 'Экономика топчется на месте. Цены почти не растут, ставки низкие, вклады приносят мало. Акции растут медленно, жильё понемногу дешевеет, повышения на работе редкие.',
      lesson: 'Когда ставки низкие, вклад почти ничего не приносит, и хочется искать «доходность повыше». Это время, когда активнее всего работают пирамиды и сомнительные проекты. Скромная, но честная доходность лучше обещанной высокой.',
      infMean: 0.02, infSd: 0.008, infMin: 0, infMax: 0.04,
      keyMult: 1, keyPremium: 0.005, keyMin: 0.0025, keyMax: 0.10,
      stockReal: 0.02, stockVol: 0.12, houseReal: -0.01, houseVol: 0.04,
      wageIndex: 0.6, careerMult: 0.5, wageShock: 0, layoff: 0.05,
      shockMin: 0, shockMax: 0, rebound: 0,
    },
    recession: {
      name: 'Рецессия', tone: 'bad',
      desc: 'Экономика сжимается. Рынок акций обвалился, компании массово сокращают людей, жильё дешевеет. Зарплаты растут медленнее цен.',
      lesson: 'Рецессии обычно короткие, а рынок после них восстанавливается. Главное в рецессию — не потерять работу без подушки и не продавать акции на дне. Кто держит или докупает, обычно выигрывает на отскоке.',
      infMean: 0.08, infSd: 0.02, infMin: 0.03, infMax: 0.15,
      keyMult: 1, keyPremium: 0.01, keyMin: 0.03, keyMax: 0.30,
      stockReal: 0, stockVol: 0.08, houseReal: -0.05, houseVol: 0.04,
      wageIndex: 0.9, careerMult: 1.0, wageShock: 0.03, layoff: 0.25,
      shockMin: 0.25, shockMax: 0.45, rebound: 0.07,
    },
    stagflation: {
      name: 'Стагфляция', tone: 'bad',
      desc: 'Цены быстро растут, а экономика стоит. Центробанк держит ставку ниже инфляции, поэтому вклад проигрывает росту цен. Зарплаты отстают от цен, акции скачут.',
      lesson: 'Стагфляция тихо съедает сбережения: каждый год вклад покупает меньше. Деньги под матрасом теряют ещё быстрее. Защищают реальные активы — акции компаний, которые могут поднимать цены, и своё жильё. Долг с фиксированной ставкой в такие годы обесценивается.',
      infMean: 0.15, infSd: 0.03, infMin: 0.10, infMax: 0.25,
      keyMult: 0.85, keyPremium: 0, keyMin: 0.05, keyMax: 0.40,
      stockReal: 0.02, stockVol: 0.20, houseReal: -0.02, houseVol: 0.04,
      wageIndex: 0.85, careerMult: 0.5, wageShock: 0, layoff: 0.07,
      shockMin: 0, shockMax: 0, rebound: 0,
    },
    fxCrisis: {
      name: 'Валютный кризис', tone: 'bad',
      desc: 'Национальная валюта резко обесценилась. Цены взлетают, центробанк поднимает ставку, рынок акций падает, компании сокращают людей. Зарплаты сильно отстают от цен.',
      lesson: 'Валютный кризис бьёт по всем, кто хранит всё в одной валюте и в одном месте. Подушка помогает пережить сокращение, а высокие ставки по вкладу в такие годы — шанс, но только если инфляция не обгоняет их. Не бери новые кредиты: ставки сейчас огромные.',
      infMean: 0.35, infSd: 0.10, infMin: 0.20, infMax: 0.60,
      keyMult: 0.8, keyPremium: 0.02, keyMin: 0.20, keyMax: 0.80,
      stockReal: 0, stockVol: 0.20, houseReal: -0.10, houseVol: 0.04,
      wageIndex: 0.7, careerMult: 0, wageShock: 0, layoff: 0.20,
      shockMin: 0.30, shockMax: 0.50, rebound: 0.12,
    },
    hyper: {
      name: 'Гиперинфляция', tone: 'bad',
      desc: 'Цены удваиваются за год, а то и быстрее. Ставки по вкладам сильно ниже инфляции, наличные тают на глазах. Акции и жильё в номинале растут, но очень неровно.',
      lesson: 'При гиперинфляции деньги нельзя держать: ни наличными, ни на вкладе. Сохраняют ценность только реальные вещи — жильё, доли в компаниях. Долги с фиксированной ставкой почти исчезают, а зарплату важно сразу превращать во что-то, что не обесценивается.',
      infMean: 0.90, infSd: 0.30, infMin: 0.50, infMax: 2.00,
      keyMult: 0.6, keyPremium: 0, keyMin: 0.30, keyMax: 1.50,
      stockReal: 0.06, stockVol: 0.40, houseReal: 0, houseVol: 0.10,
      wageIndex: 0.85, careerMult: 0, wageShock: 0, layoff: 0.10,
      shockMin: 0, shockMax: 0, rebound: 0,
    },
    // только в Сырьевой (add-isolation-regime): страна отрезана от мировых рынков на годы. Ключевая выше инфляции
    // (с надбавкой Сырьевой вклад ≈ инфляция + 4%), рынок после шока без отскока, зарплаты почти стоят
    isolation: {
      name: 'Изоляция', tone: 'bad',
      desc: 'Страна отрезана от мировых рынков: переводы за рубеж закрыты, иностранные компании ушли. Цены растут быстро, центробанк держит высокую ставку, рынок акций упал и не отскакивает, зарплаты почти не индексируют.',
      lesson: 'Изоляция длится годами, и выйти из неё по своему желанию нельзя: перевести деньги за рубеж уже поздно. Что выведено заранее — то и спасено, но и за рубежом деньги могут заморозить. Внутри страны выручают высокие ставки по вкладам и валютный счёт. Диверсификация — это не только разные активы, но и разные страны.',
      infMean: 0.11, infSd: 0.02, infMin: 0.08, infMax: 0.15,
      keyMult: 1, keyPremium: 0.03, keyMin: 0.10, keyMax: 0.30,
      stockReal: -0.01, stockVol: 0.18, houseReal: 0, houseVol: 0.04,
      wageIndex: 0.4, careerMult: 0.3, wageShock: 0, layoff: 0.06,
      shockMin: 0.20, shockMax: 0.35, rebound: 0,
    },
  };
  const BAD_REGIMES = ['recession', 'stagflation', 'fxCrisis', 'hyper', 'isolation'];

  // ---------- Страны ----------
  // classic: экономика v1 без режимов. Остальные: start — стартовое распределение, duration — [мин, макс] лет,
  // matrix — вероятности переходов (без перехода в себя), ratePremium — надбавка к ключевой, overrides — замена параметров режимов.
  // family — режим семьи: 'v1' (свадьба и дети как в первой версии) или 'full' (домохозяйство, см. CONFIG.family).
  const COUNTRIES = {
    classic: {
      id: 'classic', name: 'Обычная (как в первой версии)', motif: '', risk: 1, classic: true, family: 'v1',
      traits: ['Инфляция около 6%', 'Кризис примерно раз в 10 лет', 'После кризиса рынок отскакивает'],
      // облигации: longRate — долгосрочная ставка, к которой тянется длинный конец кривой доходности (см. CONFIG.fixed)
      bonds: { longRate: 0.075 },
    },
    stable: {
      id: 'stable', name: 'Стабильная', motif: 'по мотивам Европы', risk: 1, family: 'full',
      traits: ['Низкая инфляция и низкие ставки', 'Кризисы редкие и короткие', 'Вклад почти не приносит дохода'],
      ratePremium: 0,
      regimes: ['growth', 'stagnation', 'recession', 'stagflation'],
      start: { growth: 0.6, stagnation: 0.4 },
      duration: { growth: [5, 10], stagnation: [3, 8], recession: [1, 1], stagflation: [2, 3] },
      matrix: {
        growth: { stagnation: 0.50, recession: 0.45, stagflation: 0.05 },
        stagnation: { growth: 0.60, recession: 0.35, stagflation: 0.05 },
        recession: { growth: 0.65, stagnation: 0.35 },
        stagflation: { stagnation: 0.50, recession: 0.50 },
      },
      // низкие реальные ставки по вкладам и сильный рынок акций
      overrides: {
        growth: { infMean: 0.025, keyPremium: 0.01, stockReal: 0.09 },
        stagnation: { infMean: 0.01, stockReal: 0.035 },
      },
      // здоровье: mortality — множитель смертности, survivor — пенсия по потере кормильца на ребёнка (доля зарплаты партнёра),
      // borrowerInsurance — страховка заёмщика навязана к ипотеке
      health: { mortality: 1.0, survivor: 0.2, borrowerInsurance: false },
      // нужда родителей: во сколько раз помощь, уход и всплески дороже базовых сумм (согласована со ставкой госпенсии)
      parents: { need: 0.4 },
      // налог на доход от вложений: rate — ставка, longYears — порог льготы (лет от среднего года покупки), longCut — доля льготы
      tax: { rate: 0.25, longYears: 3, longCut: 0.5 },
      // социалка: госпенсия (ставка и потолок на человека в ценах старта), пособие по безработице (доля потерянной зарплаты
      // и потолок в ценах старта), бесплатное лечение тяжёлой болезни (занятость и шансы [выздоровление, инвалидность, смерть])
      // и множитель цены ДМС
      social: {
        pension: { rate: 0.55, cap: 600000 },
        unemployment: { replace: 0.6, cap: 600000 },
        medicine: { free: { emp: 0.7, odds: [0.82, 0.14, 0.04] }, dms: 0.6 },
      },
      // валюта: spread — спред банка (половина при покупке, половина при продаже), sd — шум реального отклонения курса за год,
      // revert — доля отклонения, которая уходит за год, jumps — прыжок курса при входе в режим, [мин, макс] доли
      fx: { spread: 0.01, sd: 0.04, revert: 0.3, jumps: { recession: [0.03, 0.10] } },
      // зарубежный брокер (уровень «Инвестор»): fee — комиссия перевода в каждую сторону (плюс половина спреда валюты)
      broker: { fee: 0.01 },
      bonds: { longRate: 0.03 },
    },
    commodity: {
      id: 'commodity', name: 'Сырьевая', motif: 'по мотивам России', risk: 2, family: 'full',
      traits: ['Высокие ставки по вкладам', 'Многолетние полосы застоя', 'Валютные кризисы, бывает изоляция'],
      ratePremium: 0.025,
      regimes: ['growth', 'stagnation', 'recession', 'stagflation', 'fxCrisis', 'isolation'],
      start: { growth: 0.5, stagnation: 0.5 },
      duration: { growth: [3, 6], stagnation: [2, 5], recession: [1, 2], stagflation: [2, 4], fxCrisis: [1, 2], isolation: [4, 10] },
      // вход в изоляцию — из стагфляции и валютного кризиса с весом 0,08 (прежние переходы × 0,92; подбор — BALANCE.md, add-isolation-regime)
      matrix: {
        growth: { stagnation: 0.35, recession: 0.20, stagflation: 0.10, fxCrisis: 0.35 },
        stagnation: { growth: 0.40, stagflation: 0.25, fxCrisis: 0.35 },
        recession: { growth: 0.60, stagnation: 0.40 },
        stagflation: { growth: 0.184, stagnation: 0.368, fxCrisis: 0.368, isolation: 0.08 },
        fxCrisis: { growth: 0.184, stagnation: 0.276, stagflation: 0.46, isolation: 0.08 },
        isolation: { stagnation: 0.6, growth: 0.4 },
      },
      overrides: { growth: { infMean: 0.06 }, stagnation: { infMean: 0.04 } },
      health: { mortality: 1.6, survivor: 0.1, borrowerInsurance: true },
      parents: { need: 1.0 },
      // полная льгота от 3 лет владения; медицина — прежние числа v2 (CONFIG.family.health.treat.free), явно
      tax: { rate: 0.13, longYears: 3, longCut: 1 },
      social: {
        pension: { rate: 0.35, cap: 360000 },
        unemployment: { replace: 0.15, cap: 120000 },
        medicine: { free: { emp: 0.5, odds: [0.70, 0.22, 0.08] }, dms: 1.0 },
      },
      fx: { spread: 0.02, sd: 0.08, revert: 0.3, jumps: { fxCrisis: [0.40, 0.80], recession: [0.05, 0.15], isolation: [0.15, 0.40] } },
      // closed — режимы, в которых переводы к брокеру закрыты (вывод открыт); why — причина для текстов и словаря;
      // freeze — жребий при каждом входе в изоляцию: chance — шанс заморозки, forever — доля «навсегда», years — срок [мин, макс]
      broker: { fee: 0.02, closed: ['isolation'], why: 'isolation', freeze: { chance: 0.5, forever: 0.3, years: [2, 6] } },
      bonds: { longRate: 0.11 },
    },
    chronic: {
      id: 'chronic', name: 'Хроническая инфляция', motif: 'по мотивам Турции и Аргентины', risk: 3, family: 'full',
      traits: ['Инфляция двузначная почти всегда', 'Бывает гиперинфляция', 'Деньги на вкладе теряют ценность'],
      ratePremium: 0,
      regimes: ['growth', 'stagflation', 'fxCrisis', 'hyper', 'recession'],
      start: { growth: 0.5, stagflation: 0.5 },
      duration: { growth: [2, 4], stagflation: [3, 6], fxCrisis: [1, 3], hyper: [2, 4], recession: [1, 2] },
      matrix: {
        growth: { stagflation: 0.60, fxCrisis: 0.30, recession: 0.10 },
        stagflation: { growth: 0.35, fxCrisis: 0.45, hyper: 0.20 },
        fxCrisis: { growth: 0.15, stagflation: 0.50, hyper: 0.35 },
        hyper: { stagflation: 0.60, recession: 0.40 },
        recession: { growth: 0.50, stagflation: 0.50 },
      },
      overrides: { growth: { infMean: 0.12, infMin: 0.08, infMax: 0.20 } },
      health: { mortality: 1.3, survivor: 0.08, borrowerInsurance: false },
      parents: { need: 1.3 },
      // низкий налог без льготы; социалка слабая: пенсию, подушку и страховку строишь сам
      tax: { rate: 0.05, longYears: 3, longCut: 0 },
      social: {
        pension: { rate: 0.20, cap: 240000 },
        unemployment: { replace: 0.10, cap: 60000 },
        medicine: { free: { emp: 0.4, odds: [0.60, 0.28, 0.12] }, dms: 1.6 },
      },
      fx: { spread: 0.03, sd: 0.08, revert: 0.25, jumps: { fxCrisis: [0.50, 1.00], hyper: [0.20, 0.50], recession: [0.05, 0.15] } },
      // валютный контроль: в валютный кризис и гиперинфляцию вносить к брокеру нельзя, выводить можно, заморозки нет
      broker: { fee: 0.03, closed: ['fxCrisis', 'hyper'], why: 'control' },
      // подобрано в add-bonds-and-funds: при 25% облигации обгоняли валюту и жильё (критерий 12, BALANCE.md)
      bonds: { longRate: 0.18 },
    },
  };

  // ---------- Сценарии старта ----------
  // Сценарий меняет только начальное состояние. ages — [мин, макс] возраст старта; points — пункты карточки;
  // lesson — что показывает сценарий; intro(s) — первая запись журнала.
  // init(s, g) — до экономики первого года; finish(s, g) — после genMacro первого года.
  // g — API движка (rand, randn, homePrice, marry, annuity, C, familyFull, partnerSalary, newKid). Суммы — в ценах старта партии.
  const STARTS = {
    graduate: {
      id: 'graduate', name: 'Выпускник', ages: [22, 22],
      points: ['Первая работа, 50 тыс ₽/мес', 'Съёмная квартира', '60 тыс ₽ на счёте'],
      lesson: 'Классический старт: всё впереди, главный ресурс — время.',
      intro: () => 'Тебе 22 года. Первая работа, съёмная квартира и 60 тыс ₽ на счёте. Вперёд!',
    },
    late: {
      id: 'late', name: 'Поздний старт', ages: [35, 35],
      salary: 900000, cash: 100000, deposit: 200000, kidAge: 3, mortgage: 3000000, mortgageYears: 15,
      points: ['Квартира 5 млн ₽, ипотека 3 млн на 15 лет', 'Партнёр и ребёнок 3 лет', '300 тыс ₽ сбережений, 75 тыс ₽/мес'],
      lesson: 'До пенсии 27 лет: у сложного процента меньше времени, а обязательств больше.',
      init(s, g) {
        s.age = this.ages[0];
        s.salary = this.salary; s.cash = this.cash; g.put('deposit', this.deposit);
        if (g.familyFull()) {
          // полная семья: зарплата партнёра по правилу брака, крепость одним rand; брак уже идёт — личной доли нет,
          // квартира общая; ребёнок ходит в гос. сад, с ним сидел партнёр
          const salary = g.partnerSalary();
          g.wed(salary, g.bondStart(), { common: true });
          s.kids = [g.newKid({ born: 1 - this.kidAge, sitter: 'partner', kinder: 'public' })];
        } else {
          g.marry();
          s.kids = [{ born: 1 - this.kidAge }];
        }
        const price = g.homePrice();
        s.home = { value: price, bought: price, age: s.age };
      },
      // ипотека по ставке первого года; без addLoan, чтобы в журнале не было «Оформлен кредит»;
      // в стране с навязанной страховкой заёмщика ипотека застрахована (g.insureLoan)
      finish(s, g) {
        const rate = s.macro.keyRate + g.C.mortgageSpread;
        const l = { id: s.nextLoanId++, name: 'Ипотека', kind: 'mortgage', balance: this.mortgage, rate,
          years: this.mortgageYears, payment: Math.round(g.annuity(this.mortgage, rate, this.mortgageYears)) };
        g.insureLoan(l);
        s.loans.push(l);
      },
      intro: () => 'Тебе 35 лет. Своя квартира в ипотеке, партнёр, ребёнку 3 года и 300 тыс ₽ сбережений. Половина пути до пенсии впереди.',
    },
    heir: {
      id: 'heir', name: 'Наследник', ages: [22, 25],
      salary: 480000, cash: 20000,
      parents: 'rich',            // в полной семье — обеспеченные родители (достаток не бросается)
      points: ['Квартира 5 млн ₽ без долга', 'Зарплата 40 тыс ₽/мес', '20 тыс ₽ на счёте'],
      lesson: 'Стартовый капитал — огромная фора: не нужно платить ни аренду, ни ипотеку.',
      init(s, g) {
        const [a, b] = this.ages;
        s.age = a + Math.floor(g.rand() * (b - a + 1));
        s.salary = this.salary; s.cash = this.cash;
        const price = g.homePrice();
        s.home = { value: price, bought: price, age: s.age };
      },
      intro: (s) => `Тебе ${s.age} ${yearsWord(s.age)}. От бабушки досталась квартира без долгов, зарплата пока скромная, на счёте 20 тыс ₽. Вперёд!`,
    },
    debtor: {
      id: 'debtor', name: 'Должник', ages: [22, 22],
      card: 300000,
      points: ['Первая работа, 50 тыс ₽/мес', 'Съёмная квартира', 'Ноль на счёте и 300 тыс ₽ долга по кредитке'],
      lesson: 'Дорогой долг на старте: сначала выбраться из ямы, потом копить.',
      init(s) {
        s.cash = 0;
        s.card = this.card;
        s.stats.maxCard = this.card;
        s.stats.startCard = this.card;   // для урока о стартовом долге в финале
        s.stats.startCardInterest = 0;
      },
      intro: () => 'Тебе 22 года. Первая работа, съёмная квартира, ни рубля на счёте и 300 тыс ₽ долга по кредитке. Пора выбираться!',
    },
  };

  // ---------- Уровни сложности ----------
  // Уровень открывает инструменты, экономику не меняет. available — можно ли выбрать сейчас.
  const DIFFICULTIES = [
    { id: 'novice', name: 'Новичок', level: 1, available: true, desc: 'Вклад, индекс акций, кредиты, квартира и карьера — как в первой версии' },
    { id: 'depositor', name: 'Вкладчик', level: 2, available: true, desc: 'Как «Новичок» плюс фонд ликвидности, срочные вклады, гособлигации, валютный счёт и налоги в момент сделки' },
    { id: 'investor', name: 'Инвестор', level: 3, available: true, desc: 'Как «Вкладчик» плюс зарубежный брокер (мировой индекс в долларах, комиссия перевода, декларация и риск заморозки) и акции отдельных компаний с тревожными сигналами' },
    { id: 'expert', name: 'Эксперт', level: 4, available: false, desc: 'Стройка, сдача квартиры в аренду, крипта' },
  ];
  // Минимальный уровень действия: { <действие>: <уровень> }. Нет в списке — уровень 1 («Новичок»).
  const ACTION_LEVELS = { repeatPlan: 1, buyFx: 2, sellFx: 2,
    buyFund: 2, sellFund: 2, openTerm: 2, closeTerm: 2, termRenew: 2, buyBond: 2, sellBond: 2,
    buyAbroad: 3, sellAbroad: 3, buyShares: 3, sellShares: 3 };

  // ---------- Портфель ----------
  // Группы окна «Портфель» по порядку; «Долги» (кредитка и кредиты) строит сводка движка
  const PORTFOLIO_GROUPS = [
    { id: 'hand', name: 'Под рукой' }, { id: 'protect', name: 'Защита' },
    { id: 'growth', name: 'Рост' }, { id: 'debt', name: 'Долги' },
  ];
  // Реестр инструментов: группа, название, значок, термин словаря, минимальный уровень, действия строки;
  // when: 'home' — строка только при своей квартире, 'fx' — только в стране с валютой, 'abroad' — только в стране с брокером.
  const INSTRUMENTS = {
    cash:    { group: 'hand',    name: 'Наличные',     icon: '💵', term: null,       level: 1, actions: [] },
    fund:    { group: 'hand',    name: 'Фонд ликвидности', icon: '💧', term: 'fund', level: 2, actions: ['buyFund', 'sellFund'] },
    deposit: { group: 'protect', name: 'Вклад',        icon: '🏦', term: 'deposit',  level: 1, actions: ['deposit', 'withdraw'] },
    fx:      { group: 'protect', name: 'Валютный счёт', icon: '💱', term: 'fx',      level: 2, actions: ['buyFx', 'sellFx'], when: 'fx' },
    // срочные вклады и облигации — одна строка на инструмент; termDeal / bondDeal — действия интерфейса (окно сделки)
    terms:   { group: 'protect', name: 'Срочные вклады', icon: '🔒', term: 'termDeposit', level: 2, actions: ['termDeal'] },
    bonds:   { group: 'protect', name: 'Облигации',    icon: '📜', term: 'bonds',    level: 2, actions: ['bondDeal'] },
    stocks:  { group: 'growth',  name: 'Индекс акций', icon: '📈', term: 'stocks',   level: 1, actions: ['buyStocks', 'sellStocks'] },
    // акции компаний — одна строка; shareDeal — действие интерфейса (подшаг «Акции компаний»); when: 'firms' — страна с компаниями
    shares:  { group: 'growth',  name: 'Акции компаний', icon: '🏢', term: 'shares', level: 3, actions: ['shareDeal'], when: 'firms' },
    abroad:  { group: 'growth',  name: 'Зарубежный индекс', icon: '🌍', term: 'broker', level: 3, actions: ['buyAbroad', 'sellAbroad'], when: 'abroad' },
    home:    { group: 'growth',  name: 'Квартира',     icon: '🏠', term: 'mortgage', level: 1, actions: [], when: 'home' },
  };
  const PORTFOLIO_TEXT = {
    title: 'Портфель', year: 'за год', all: 'всего', amount: 'Сумма, ₽', cash: 'Наличных',
    assets: 'активы', debts: 'долги', noDebt: 'Долгов нет', card: 'Кредитка', cardIcon: '💳', loanIcon: '🧾',
    live: 'Год идёт: только просмотр',
    actions: { deposit: 'положить', withdraw: 'снять', buyFx: 'купить', sellFx: 'продать', buyStocks: 'купить', sellStocks: 'продать', payCard: 'погасить', prepay: 'погасить',
      buyFund: 'положить', sellFund: 'забрать', termDeal: 'открыть', bondDeal: 'купить', buyAbroad: 'купить', sellAbroad: 'продать',
      shareDeal: 'открыть', buyShares: 'купить', sellShares: 'продать' },
    hints: { prepay: 'Погасить досрочно суммой из поля «Сумма» в «Портфеле»', payCard: 'Погасить кредитку суммой из поля «Сумма»',
      buyFx: 'Купить доллары на сумму из поля «Сумма» по курсу банка', sellFx: 'Продать доллары на сумму из поля «Сумма» по курсу банка',
      buyFund: 'Положить в фонд сумму из поля «Сумма»', sellFund: 'Забрать из фонда сумму из поля «Сумма»',
      termDeal: 'Срочные вклады: открыть вклад на сумму из поля «Сумма», закрыть досрочно, продление',
      bondDeal: 'Облигации: купить выпуск на сумму из поля «Сумма» или продать выпуск',
      buyAbroad: 'Перевести брокеру сумму из поля «Сумма»: комиссия перевода и спред валюты',
      sellAbroad: 'Вывести от брокера сумму из поля «Сумма» в наличные: комиссия перевода и спред валюты',
      shareDeal: 'Акции компаний: список компаний, сигналы, покупка и продажа на сумму из поля «Сумма»' },
    notes: { cash: '0%', stocks: 'индекс', home: 'своя', loan: (rate, payment) => `${fmt.pct(rate)}, ${fmt.money(payment)}/год`,
      fx: (units, rate) => `${fmtUsd(units)} · 1 $ = ${fmtRate(rate)}`,
      abroad: (usd, fee) => `${fmtUsd(usd)} · комиссия ${pct(fee, 0)}` },
    // «Как в прошлом году»: кнопка, подсказка со списком шагов, отказы и подписи выполненного
    repeat: 'Как в прошлом году',
    repeatHint: 'Повторить переводы прошлого хода теми же долями от наличных',
    repeatNone: 'В прошлом году переводов не было',
    repeatUsed: 'Уже повторено в этом году',
    repeatNothing: 'Сейчас ни один из прошлогодних переводов невозможен',
    // подпись перевода с аргументами после суммы (opt: срок, продление) — функция
    moves: { payCard: 'погасить кредитку', deposit: 'на вклад', buyFx: 'купить валюту', buyStocks: 'купить индекс',
      buyFund: 'в фонд', openTerm: (t) => `срочный вклад на ${t} ${yearsWord(t)}`, buyBond: (t) => `облигации на ${t} ${yearsWord(t)}`,
      buyAbroad: 'купить зарубежный индекс', buyShares: (title) => `акции ${title}` },
    moveDone: { payCard: 'по кредитке', deposit: 'на вклад', buyFx: 'в валюту', buyStocks: 'в индекс',
      buyFund: 'в фонд', openTerm: (t) => `на срочный вклад (${t} ${yearsWord(t)})`, buyBond: (t) => `в облигации (${t} ${yearsWord(t)})`,
      buyAbroad: 'к брокеру', buyShares: (title) => `в акции ${title}` },
    // карточка «Капитал и портфель» (compact-main-screen)
    cardTitle: 'Капитал и портфель', real: 'в ценах старта',
    working: 'Работает', idle: 'Лежит без дела', debtRow: 'Долги',
    open: 'Портфель →', repeatShort: 'Повторить', cardHint: 'Открыть портфель',
    // строка доходности: rate и inflation — доли; beats — обгоняет ли инфляцию
    // |ставка| < 0,05% — «0,0%» без знака минус
    yieldLine: (rate, inf) => `Портфель приносит ~${pct(Math.abs(rate) < 0.0005 ? 0 : rate).replace('-', '−')} в год при инфляции ~${pct(inf)}`,
    yieldHint: (beats) => `${beats ? 'Обгоняет инфляцию.' : 'Деньги понемногу дешевеют.'} Оценка до налога: ставки этого года и средняя доходность по стране, не гарантия`,
    empty: 'Портфель пуст: денег пока нет',
    liveToast: 'Год идёт: портфель только для просмотра',
    // окно «Портфель»
    cashLine: 'сумма из поля идёт в выбранную кнопку',
    back: '← К портфелю', done: 'Готово',
    noAmount: 'Введи сумму в поле «Сумма»',
  };

  // ---------- Фиксированный доход ----------
  // Фонд ликвидности, срочные вклады и облигации (уровень «Вкладчик»): пометки строк окна «Портфель», подшаг сделки, действия, журнал, урок
  const plural = (n, one, few, many) => { const a = n % 100, b = n % 10; return a >= 11 && a <= 14 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many; };
  const termWord = (t) => `${t} ${yearsWord(t)}`;
  const FIXED_TEXT = {
    // пометки строк окна «Портфель»: открытые вклады и выпуски или (без них) лучшее предложение года
    notes: {
      terms: (n, rate) => `${n} ${plural(n, 'вклад', 'вклада', 'вкладов')} · ${n > 1 ? 'до ' : ''}${pct(rate)}`,
      bonds: (n, coupon) => `${n} ${plural(n, 'выпуск', 'выпуска', 'выпусков')} · купон ${n > 1 ? 'до ' : ''}${pct(coupon)}`,
      best: (t, rate) => `${termWord(t)}: ${pct(rate)}`,
    },
    // окно сделки
    deal: {
      terms: { title: 'Срочный вклад', icon: '🔒', intro: 'Ставка фиксируется на весь срок. Досрочно можно закрыть, но проценты текущего срока сгорят.',
        lotsH: 'Открытые вклады', noLots: 'Открытых вкладов нет', confirm: 'Открыть вклад' },
      bonds: { title: 'Гособлигации', icon: '📜', intro: 'Купон фиксирован до погашения. Если ставки вырастут, цена выпуска упадёт, если упадут — вырастет. Держать до погашения — вернётся весь номинал.',
        lotsH: 'Выпуски', noLots: 'Выпусков нет', confirm: 'Купить облигации' },
      termH: 'Срок',
      amount: (x) => `Сумма из поля «Сумма»: ${money(x)}`,
      noAmount: 'Введи сумму в поле «Сумма» вверху окна',
      renewOn: 'Продлевать в конце срока', renewOff: 'Вернуть в наличные в конце срока',
      termPreview: (a, t, total, renew) => `Через ${termWord(t)} на вкладе ≈ ${money(total)}, если не закрывать. ${renew ? 'Потом вклад продлится по ставке того года.' : 'Потом деньги вернутся в наличные.'}`,
      bondPreview: (a, t, coupon) => `Купон ${money(coupon)} в год в наличные, номинал ${money(a)} вернётся в конце ${t}-го года.`,
      termLot: (value, rate, endAge) => `${money(value)} · ${pct(rate)} · срок до ${endAge} ${yearsWord(endAge)}`,
      bondLot: (face, coupon, endAge) => `номинал ${money(face)} · купон ${pct(coupon)} · погашение в ${endAge} ${yearsWord(endAge)}`,
      bondValue: (value, gain) => `стоит ${money(value)} (прибыль ${gain > 0 ? '+' : ''}${money(gain)})`,
      close: (burn) => `закрыть досрочно (сгорит ${money(burn)})`,
      renew: (on) => (on ? 'продление: да' : 'продление: нет'),
      sell: (value) => `продать за ${money(value)}`,
      ended: 'срок вышел, продлится в начале года',
      live: 'Год идёт: сделки откроются в следующем году',
      done: 'Закрыть',
    },
    // строка ставок в «Экономике»
    rates: (fund, y1, y10) => `Фонд ${pct(fund)} · Облигации: 1 год ${pct(y1)}, 10 лет ${pct(y10)}`,
    ratesH: 'Ставки',
    // действия
    fundIn: (a) => `В фонд ликвидности: ${money(a)}`,
    fundOut: (a) => `Из фонда ликвидности: ${money(a)}`,
    fundEmpty: 'В фонде пусто',
    noTerm: 'Нет такого срока',
    noDeposit: 'Вклад не найден',
    noBond: 'Выпуск не найден',
    opened: (a, t, rate) => `Срочный вклад: ${money(a)} на ${termWord(t)} под ${pct(rate)}`,
    closed: (base, burn) => `Вклад закрыт досрочно: ${money(base)} в наличные, сгорело процентов ${money(burn)}`,
    renewSet: (on) => (on ? 'Вклад продлится в конце срока' : 'В конце срока деньги вернутся в наличные'),
    bought: (a, t, coupon) => `Облигации на ${termWord(t)}: ${money(a)}, купон ${pct(coupon)}`,
    sold: (v, gain) => `Выпуск продан за ${money(v)} (${gain >= 0 ? 'прибыль' : 'убыток'} ${money(Math.abs(gain))})`,
    // журнал
    renewLog: (value, t, rate) => `Срочный вклад ${money(value)} продлён на ${termWord(t)} под ${pct(rate)}.`,
    returnLog: (value) => `Срок вклада вышел: ${money(value)} вернулись в наличные.`,
    maturedLog: (face, coupon) => `Облигации погашены: номинал ${money(face)} и последний купон ${money(coupon)} пришли в наличные.`,
    shortLog: {
      fund: (x) => `Не хватило наличных — взято из фонда ликвидности ${money(x)}.`,
      terms: (x, burn) => `Не хватило денег — срочный вклад закрыт досрочно на ${money(x)}${burn >= 1 ? `, сгорело процентов ${money(burn)}` : ''}.`,
      bonds: (x) => `Не хватило денег — продано облигаций на ${money(x)}.`,
    },
    // итоги года
    report: { fund: 'Проценты фонда ликвидности', terms: 'Проценты срочных вкладов', coupons: 'Купоны облигаций', bonds: 'Облигации: изменение цены' },
    // урок финала (в ценах старта): купоны и проценты срочных вкладов, результат продаж облигаций до погашения, сгоревшие проценты
    lesson: (x) => {
      let t = `Купоны облигаций и проценты срочных вкладов за партию — ${money(x.coupons + x.termInterest)} (в ценах старта).`;
      if (x.bondSold >= 1) t += ` Продажа облигаций до погашения дала прибыль ${money(x.bondSold)}: к моменту продажи выпуски стоили дороже, чем при покупке. Цена облигации растёт, когда ставки падают, и подтягивается к номиналу ближе к погашению; длинные облигации выигрывают от падения ставок сильнее всего.`;
      else if (x.bondSold <= -1) t += ` Продажа облигаций до погашения принесла убыток ${money(-x.bondSold)}: ставки выросли, и цена выпусков упала. Это процентный риск; если держать выпуск до погашения, номинал возвращается целиком.`;
      if (x.termLost >= 1) t += ` При досрочном закрытии срочных вкладов сгорело ${money(x.termLost)} процентов.`;
      return t + ' Зафиксировать высокую ставку надолго выгодно, когда ставки на пике, а фиксированный купон проигрывает, если инфляция долго растёт.';
    },
  };

  // ---------- Валюта ----------
  // Доллары и курс: «985 $», «1 $ = 101 ₽» (крупный курс — через money)
  function fmtUsd(u) {
    const a = Math.round(u);
    return (a >= 1e6 ? (a / 1e6).toFixed(a >= 1e8 ? 0 : 2).replace('.', ',') + ' млн' : a.toLocaleString('ru-RU')) + ' $';
  }
  function fmtRate(r) { return r >= 1000 ? money(r) : Math.round(r) + ' ₽'; }
  const CURRENCY_TEXT = {
    usd: fmtUsd, rate: fmtRate,
    economy: 'Доллар',
    change: (x) => `${x >= 0 ? '+' : '−'}${Math.round(Math.abs(x) * 100)}% за год`,
    // журнал: прыжок курса (с уровня «Вкладчик») и продажа валюты при нехватке
    jumpLog: (j, rate) => `Доллар подорожал на ${Math.round(j * 100)}%: 1 $ = ${fmtRate(rate)}.`,
    shortLog: (x) => `Не хватило наличных и вклада — продано валюты на ${x}.`,
    // действия
    bought: (rub, u) => `В валюту: ${money(rub)} → ${fmtUsd(u)}`,
    sold: (rub, u) => `Продано валюты: ${fmtUsd(u)} → ${money(rub)}`,
    noCountry: 'В этой стране нет валютного счёта',
    empty: 'На валютном счёте пусто',
    // урок финала: вложено, продано (сам игрок, нехватка, банкротство) и осталось (в ценах старта), рост курса против роста цен,
    // вклад в реальных деньгах
    lesson: (x) => {
      const times = (v) => '×' + (v >= 10 ? Math.round(v).toLocaleString('ru-RU') : (v >= 1 ? v.toFixed(1) : v.toFixed(2)).replace('.', ','));
      const real = x.rateX / x.priceX;
      const verdict = real > x.realDeposit ? 'Здесь валюта сберегла деньги лучше вклада.'
        : 'Здесь вклад сберёг деньги лучше валюты: доллар без процентов, а за каждый обмен платится спред.';
      return `В валюту вложено ${money(x.bought)}, продано валюты на ${money(x.sold)}, на счёте осталось ${money(x.left)} (в ценах старта). ` +
        `Доллар за партию подорожал ${times(x.rateX)}, а цены выросли ${times(x.priceX)}: в реальных деньгах доллар стал ${times(real)}, ` +
        `рубль на вкладе — ${times(x.realDeposit)}. ${verdict}`;
    },
  };

  // ---------- Зарубежный брокер ----------
  // Уровень «Инвестор», страны с COUNTRIES[].broker: сделки, отказы, журнал, строка «Экономики», итоги года, урок. Тексты без рода.
  // мелкие суммы сделки точнее: «970 ₽», «1,4 тыс ₽», «3 тыс ₽»; от 10 тыс — как money
  const feeMoney = (x) => (Math.abs(x) >= 1e4 ? money(x) : Math.abs(x) >= 1e3 ? (x / 1e3).toFixed(1).replace('.', ',').replace(',0', '') + ' тыс ₽' : money(x));
  const BROKER_TEXT = {
    // сделки: rub — сумма в рублях, usd — доллары, fee — комиссия перевода в рублях, spread — спред валюты в рублях
    bought: (rub, usd, fee, spread) => `К брокеру: ${money(rub)} → ${fmtUsd(usd)} (комиссия ${feeMoney(fee)}, спред ${feeMoney(spread)})`,
    sold: (rub, usd) => `От брокера: ${fmtUsd(usd)} → ${money(rub)}`,
    noCountry: 'В этой стране нет зарубежного брокера',
    empty: 'У брокера пусто',
    // журнал: мировой кризис (с «Инвестора») и продажа при нехватке
    crisisLog: (j) => `Мировой кризис: зарубежный индекс упал на ${Math.round(j * 100)}%.`,
    shortLog: (x) => `Не хватило денег — продано зарубежного индекса на ${money(x)}.`,
    // строка окна «Экономика»: комиссия страны и итог мирового рынка прошлого года в $ (null — первый год)
    economyH: 'Зарубежный брокер',
    economy: (fee, last) => `комиссия ${pct(fee, 0)} · ` + (last == null ? 'итог мирового рынка — в конце года'
      : `мировой рынок ${last >= 0 ? '+' : '−'}${Math.round(Math.abs(last) * 100)}% в $ за прошлый год`),
    // итоги года
    report: 'Зарубежный индекс',
    // урок финала (в ценах старта): переведено, выведено, осталось, комиссии и спред, декларация; рост мирового и местного
    // индекса в реальных ₽ (без комиссий и налогов). Вывод: мировой заметно сильнее (в 1,5 раза и больше) — брокер спас;
    // сильнее немного — разницу съели комиссии и декларация; слабее — свой рынок лучше
    lesson: (x) => {
      const times = (v) => '×' + (v >= 10 ? Math.round(v).toLocaleString('ru-RU') : (v >= 1 ? v.toFixed(1) : v.toFixed(2)).replace('.', ','));
      const verdict = x.realAbroad >= 1.5 * x.realStock ? 'Здесь мировой индекс заметно обогнал местный: деньги в другой стране не зависели от местных кризисов.'
        : x.realAbroad > x.realStock ? 'Мировой индекс рос немного быстрее местного, но комиссии переводов и ежегодная декларация без льготы съедали большую часть разницы.'
          : 'Свой рынок здесь оказался сильнее мирового, а за каждый перевод платилась комиссия, за доход — налог по декларации.';
      return `К зарубежному брокеру переведено ${money(x.bought)}, выведено ${money(x.sold)}, осталось ${money(x.left)}; ` +
        `на комиссии и спред ушло ${money(x.fees)}, налог по декларации — ${money(x.decl)} (в ценах старта). ` +
        `За партию в реальных рублях мировой индекс вырос ${times(x.realAbroad)}, местный — ${times(x.realStock)}. ${verdict}`;
    },
    // ---- ограничения на деньги за рубежом (capital-controls): why — 'isolation' | 'control' ----
    // отказы сделок
    closed: { isolation: 'Переводы к брокеру закрыты: изоляция', control: 'Переводы к брокеру закрыты: валютный контроль' },
    allFrozen: 'Всё у брокера заморожено',
    // пометка строки окна «Портфель»: temp / lost — замороженные доллары, years — лет до разморозки
    frozenNote: (temp, lost, years) => [
      temp >= 1 ? `заморожено ${fmtUsd(temp)} ещё на ${years} ${yearsWord(years)}` : null,
      lost >= 1 ? `${temp >= 1 ? '' : 'заморожено '}${fmtUsd(lost)} навсегда` : null,
    ].filter(Boolean).join(' · '),
    // карточка «Капитал и портфель»: приставка к строке «Работает». Полная фраза в левую колонку (290 px) не помещается —
    // и сокращение «замор. X» тоже (проверено скриншотом): в строке — значок и сумма, полная фраза — в подсказке, «?» — термин
    cardFrozen: (x) => `❄ ${money(x).replace(' ₽', '')}`,
    cardFrozenHint: (x) => `Из них заморожено ${money(x)}: деньги у зарубежного брокера видны, но недоступны — их нельзя продать или потратить`,
    // строка окна «Экономика»
    transfersH: 'Переводы к брокеру',
    transfers: (open, why, temp, years, lost) => {
      const st = open ? 'открыты' : `закрыты (${why === 'control' ? 'валютный контроль' : 'изоляция'})`;
      const fr = [temp >= 1 ? `${fmtUsd(temp)} ещё на ${years} ${yearsWord(years)}` : null, lost >= 1 ? `${fmtUsd(lost)} навсегда` : null].filter(Boolean);
      return st + (fr.length ? ' · заморожено ' + fr.join(', ') : '');
    },
    // событие «Экономика меняется» (с «Инвестора»): f — итог жребия { kind: 'none' | 'temp' | 'lost', usd, years }
    newsIsolation: (f, tempLeft) => {
      let t = 'Переводы к зарубежному брокеру закрыты на всё время изоляции, выводить можно только незамороженное.';
      if (f.kind === 'lost' && f.usd >= 1) t += ` ${fmtUsd(f.usd)} у брокера заморожены без срока.`;
      else if (f.kind === 'temp' && f.usd >= 1) t += ` ${fmtUsd(f.usd)} у брокера заморожены на ${f.years} ${yearsWord(f.years)}.`;
      else if (f.kind === 'temp' && tempLeft >= 1) t += ` Срок прежней заморозки продлён: ещё ${f.years} ${yearsWord(f.years)}.`;
      else if (f.kind === 'none') t += ' Деньги у брокера не заморожены.';
      else t += ' Свободных денег у брокера не было — замораживать нечего.';
      return t;
    },
    newsControl: 'Валютный контроль: вносить деньги к зарубежному брокеру нельзя, выводить можно.',
    // журнал (с «Инвестора»)
    freezeLog: (f) => (f.kind === 'lost' ? `Изоляция: ${fmtUsd(f.usd)} у брокера заморожены без срока. Переводы к брокеру закрыты.`
      : `Изоляция: ${fmtUsd(f.usd)} у брокера заморожены на ${f.years} ${yearsWord(f.years)}. Переводы к брокеру закрыты.`),
    unfreezeLog: (usd) => `Заморозка снята: ${fmtUsd(usd)} у брокера снова можно вывести.`,
    // экран финала: пометка у итогового капитала
    frozenFinal: (x) => `без ${money(x)}, замороженных навсегда`,
    // урок финала (в ценах старта): frozen — заморожено всего, unfrozen — разморожено, lost — потеряно навсегда
    freezeLesson: (x) => {
      let t = `У зарубежного брокера за партию замораживалось ${money(x.frozen)} (в ценах старта)`;
      t += x.unfrozen >= 1 ? `, разморозилось ${money(x.unfrozen)}` : '';
      t += x.lost >= 1 ? `, потеряно навсегда ${money(x.lost)}: в итоге партии эти деньги не считаются.` : '.';
      return t + ' Деньги в одной чужой стране — тоже риск одной страны: диверсификация — это ещё и юрисдикции, а уводить деньги надо заранее, пока переводы открыты.';
    },
  };

  // ---------- Акции отдельных компаний ----------
  // Компании местного рынка (страны с режимами, любой уровень), сделки с «Инвестора»: названия, сигналы, отказы, пометки,
  // подшаг окна «Портфель», новость «Тревожные новости», журнал, итоги года, урок. Тексты без рода игрока.
  const firmCount = (n) => `${n} ${plural(n, 'компания', 'компании', 'компаний')}`;
  // отрасль строчными («банк», «сырьё»), кроме аббревиатуры IT
  const sectorLc = (x) => (x === 'IT' ? x : x.toLowerCase());
  const FIRM_TEXT = {
    // по 3 вымышленных названия на отрасль; новая компания берёт название, которого сейчас нет на рынке
    names: {
      ore: ['Кряжевой ГОК', 'Рудная Падь', 'Глыбинский комбинат'],
      bank: ['Медногрош-Банк', 'Тихозаливный банк', 'Копейкин и партнёры'],
      tech: ['Кодоград', 'Облачный Двор', 'Битовая Лавка'],
      retail: ['Полка у дома', 'Сумкин и Ко', 'Кошёлкин и сын'],
      developer: ['Кирпичный Квартал', 'Этажи и Дворы', 'Высотный Посад'],
      energy: ['Ровный Ток', 'Тёплый Край', 'Светоч-Энерго'],
    },
    // тексты сигналов: одинаковые у беды и ложной тревоги — по тексту нельзя понять, что это
    signals: ['Директор продал крупный пакет акций', 'Компания перенесла публикацию отчётности', 'Рейтинг облигаций компании понижен',
      'Аудитор отказался подписать отчёт', 'Банки требуют досрочно вернуть кредиты'],
    title: (name, sector) => `«${name}» (${sectorLc(sector)})`,
    sector: sectorLc,
    // сделки и отказы
    bought: (name, a) => `Куплено акций «${name}»: ${money(a)}`,
    sold: (name, a) => `Продано акций «${name}»: ${money(a)}`,
    noCountry: 'В этой стране нет отдельных акций',
    notListed: 'Этой компании нет на рынке',
    noPosition: 'Акций этой компании нет',
    // строка окна «Портфель»: число позиций и сигналы этого года по своим, без позиций — число компаний на рынке
    note: (n, warn, listed) => (n ? `${n} поз.${warn ? ` · ⚠ ${warn}` : ''}` : firmCount(listed)),
    // подшаг «Акции компаний»
    step: {
      title: 'Акции компаний', icon: '🏢',
      intro: 'Доля в одной компании. Цена скачет сильнее индекса, дивиденды приходят наличными в конце года. Если компания обанкротится, акции обнулятся.',
      retH: 'за год', divH: 'дивиденды', posH: 'позиция',
      // рост цены за прошлый год; у компании без полного года на рынке (старт партии, новая) — без числа
      ret: (r) => (r == null ? 'первый год на рынке' : `${r >= 0 ? '+' : '−'}${Math.round(Math.abs(r) * 100)}% за год`),
      div: (d) => `дивиденды ${d > 0 ? pct(d, 0) : 'нет'}`,
      signal: (text, age) => `⚠ ${text} · в ${age} ${yearsWord(age)}`,
      gone: (sector, age) => `${sector}: новая компания выйдет в ${age} ${yearsWord(age)}`,
      none: 'нет',
      buy: 'купить', sell: 'продать',
      buyHint: 'Купить акции на сумму из поля «Сумма»', sellHint: 'Продать акции на сумму из поля «Сумма»',
      live: 'Год идёт: сделки откроются в следующем году',
    },
    // журнал (с «Инвестора», по всем компаниям)
    log: {
      signal: (name, text) => `⚠ «${name}»: ${text.toLowerCase()}.`,
      bust: (name) => `«${name}» обанкротилась: акции обнулились.`,
      bounce: (name, b) => `«${name}» выкарабкалась: акции выросли на ${Math.round(b * 100)}%.`,
      listed: (name, sector) => `На рынок вышла новая компания: «${name}» (${sectorLc(sector)}).`,
    },
    shortLog: (x) => `Не хватило денег — продано акций компаний на ${money(x)}.`,
    // новость года «Тревожные новости»: пункты { kind: 'signal' | 'bust', name, text, value, lost }
    news: {
      title: 'Тревожные новости', icon: '⚠️',
      item: (x) => (x.kind === 'bust' ? `«${x.name}» обанкротилась: акции на ${money(x.lost)} обнулились.`
        : `«${x.name}»: ${x.text.toLowerCase()}. Акции подешевели на ${Math.round(x.dip * 100)}% и стоят ${money(x.value)}.`),
      intro: 'Новости о компаниях из твоего портфеля:',
      sell: 'Продать акции с тревожными новостями', hold: 'Держать', ok: 'Понятно',
      sold: (a) => `Акции с тревожными новостями проданы за ${money(a)}.`,
      held: 'Акции остаются в портфеле. Тревога может оказаться ложной, а может быть началом беды.',
      okText: 'Деньги в обанкротившейся компании не вернуть.',
      lesson: 'Беда компании редко бывает внезапной: за год-два до неё появляются тревожные признаки — продажи акций директором, перенос отчётности, понижение рейтинга. Часть тревог оказывается ложной, поэтому выход — не гарантия выигрыша. В индексе одна компания — малая доля, и её беда портфель не уничтожит.',
    },
    // итоги года
    report: 'Акции компаний', reportDiv: 'Дивиденды компаний',
    // урок финала (в ценах старта): x — { bought, div, busts, lost, signals, sales, realStock }
    lesson: (x) => {
      const times = (v) => '×' + (v >= 10 ? Math.round(v).toLocaleString('ru-RU') : (v >= 1 ? v.toFixed(1) : v.toFixed(2)).replace('.', ','));
      let t = `В акции отдельных компаний вложено ${money(x.bought)}, дивидендов получено ${money(x.div)} (в ценах старта).`;
      t += x.busts ? ` В портфеле обанкротилось ${firmCount(x.busts)}, на них потеряно ${money(x.lost)}.` : ' Банкротств в портфеле не было.';
      if (x.signals) t += ` Тревожных сигналов по своим компаниям — ${x.signals}, по ${x.sales} из них акции проданы.`;
      t += ` Рубль в индексе акций за партию стал ${times(x.realStock)} в реальных деньгах.`;
      return t + ' Одна компания может уничтожить портфель, а в индексе беда одной компании — лишь малая доля.';
    },
  };

  // ---------- Налог на доход от вложений ----------
  // Итоги года (любой уровень), сообщения сделок, окно сделки и «Экономика» (с «Вкладчика»), урок финала. Тексты без рода.
  const pct0 = (x) => pct(x, 0);
  const TAX_TEXT = {
    // итоги года: t — отчёт движка { total, income, sales, saved, rate }; строка — подпись со ставкой, сумма — в колонке суммы
    report: (t) => `Налог на доход от вложений (${pct0(t.rate)})`,
    detail: (t) => [
      t.income >= 1 ? `с процентов, купонов и дивидендов ${money(t.income)}` : null,
      t.sales >= 1 ? `с продаж ${money(t.sales)}` : null,
      t.saved >= 1 ? `льгота за долгое владение сберегла ${money(t.saved)}` : null,
    ].filter(Boolean).join(', '),
    // декларация брокера в итогах года: d — { total, div, sales, rate }
    decl: (d) => `Декларация (зарубежный брокер) (${pct0(d.rate)})`,
    declDetail: (d) => [
      d.div >= 1 ? `с дивидендов ${money(d.div)}` : null,
      d.sales >= 1 ? `с продаж ${money(d.sales)}` : null,
    ].filter(Boolean).join(', '),
    // сообщение о продаже у брокера: dt — изменение декларации с продаж года, gain — прибыль продажи
    declSale: (dt, gain) => {
      if (dt >= 1) return `Налог по декларации ≈ ${money(dt)} спишется в конце года.`;
      if (gain >= 1) return 'Налога по декларации нет: прибыль покрыта убытком продаж у брокера этого года.';
      if (gain <= -1) return 'Убыток — налога нет; он уменьшит декларацию с прибыльных продаж у брокера этого года.';
      return 'Прибыли нет — налога нет.';
    },
    // сообщение о продаже: dt — изменение налога с продаж года, gain — прибыль продажи, long — долгое владение, K — налог страны
    sale: (dt, gain, long, K) => {
      const cut = long && K.longCut > 0;
      if (dt >= 1) return `Налог с прибыли ≈ ${money(dt)}${cut ? ' (с льготой за долгое владение)' : ''} спишется в конце года.`;
      if (dt <= -1) return `Убыток уменьшит налог с продаж этого года на ≈ ${money(-dt)}.`;
      if (gain >= 1 && cut) return 'Налога нет: льгота за долгое владение.';
      if (gain >= 1) return 'Налога с этой продажи нет: прибыль покрыта убытком прошлых продаж этого года.';
      if (gain <= -1) return 'Убыток — налога нет; он уменьшит налог с прибыльных продаж этого года.';
      return 'Прибыли нет — налога нет.';
    },
    // окно сделки: налог на кнопке продажи выпуска, оговорка в итоге покупки облигаций и открытия срочного вклада
    sell: (tax) => (tax >= 1 ? ` · налог ≈ ${money(tax)}` : ' · без налога'),
    dealNote: (kind, rate) => (kind === 'terms'
      ? ` Проценты облагаются налогом ${pct0(rate)} в год конца срока.`
      : ` Купон облагается налогом ${pct0(rate)} каждый год.`),
    // строка «Экономики»
    ratesH: 'Налог',
    rates: (K) => {
      const head = `Налог на доход ${pct0(K.rate)}`;
      if (!(K.longCut > 0)) return `${head}, льготы за долгое владение нет`;
      // «от 3 лет», «от 1 года», «от 21 года»
      const y = K.longYears, n = `${y} ${y % 10 === 1 && y % 100 !== 11 ? 'года' : 'лет'}`;
      if (K.longCut >= 1) return `${head}, от ${n} владения — без налога`;
      return `${head}, от ${n} владения — налог с продаж ${K.longCut === 0.5 ? 'вдвое меньше' : `на ${pct0(K.longCut)} меньше`}`;
    },
    // урок финала (в ценах старта): x — { paid, saved, benefit, share, pensionRate }; вывод — по ставке госпенсии страны
    lesson: (x) => {
      let t = x.paid >= 1 ? `Налогов на доход от вложений за партию уплачено ${money(x.paid)}` : 'Налогов на доход от вложений почти не уплачено';
      if (x.saved >= 1) t += `, а льгота за долгое владение сберегла ${money(x.saved)}`;
      t += ' (в ценах старта).';
      if (x.benefit >= 1) t += ` Пособий по безработице получено ${money(x.benefit)}.`;
      t += ` Госпенсия покрывает ${pct0(x.share)} расходов на пенсии.`;
      if (x.pensionRate >= 0.5) return t + ' За высокие налоги здесь получены пенсия и медицина: государство берёт больше, но и большую часть старости покрывает само.';
      if (x.pensionRate >= 0.3) return t + ' Государство здесь даёт часть пенсии и помощи, остальное — сам: подушка и свои сбережения обязательны.';
      return t + ' Налоги здесь низкие, но и государство почти ничего не даёт: подушку, страховку и пенсию приходится строить самому.';
    },
  };

  // ---------- Социалка ----------
  // Пособие по безработице: подпись вариантов «Сокращения», итог выбора, строка бюджета
  const SOCIAL_TEXT = {
    benefitNote: (x) => (x >= 1000 ? `пособие по безработице ${money(x)}` : 'пособия почти нет'),
    benefitResult: (x) => (x >= 1000 ? `Пособие по безработице этого года — ${money(x)}.` : 'Пособия почти нет.'),
    row: 'Пособие по безработице',
  };

  // ---------- Крупные решения (плитки и окна, compact-main-screen) ----------
  // Короткая сумма для плитки: «5 млн», «1,25 млн», «600 тыс»
  const short = (x) => money(x).replace(/,(\d)0 /, ',$1 ').replace(',0 ', ' ').replace(' ₽', '');
  const DECISION_TEXT = {
    title: 'Крупные решения', hint: 'нажми, чтобы открыть',
    cancel: 'Отмена', min: 'мин.', close: 'Закрыть',
    closed: 'Сейчас решения недоступны',
    home: {
      icon: '🏠', name: 'Квартира', title: 'Купить квартиру',
      line: (price, minDown) => `${short(price)} · взнос от ${short(minDown)}`,
      text: (price, minDown, rate, years) => `Цена ${money(price)}. Взнос от ${money(minDown)}, остальное — ипотека под ${pct(rate)} на ${years} лет.`,
      field: 'Первый взнос', confirm: 'Купить',
      noAmount: 'Введи первый взнос или нажми «мин.»',
      low: (min) => `Мало: нужно минимум ${money(min)}.`,
      cashCut: (cash) => `Наличных только ${money(cash)} — взнос будет ${money(cash)}.`,
      full: 'Покупка без ипотеки.',
      preview: (loan, month, over, years) => `Ипотека ${money(loan)} · платёж ≈ ${money(month)}/мес, переплата за ${years} лет ≈ ${money(over)}.`,
    },
    own: {
      icon: '🏠', name: 'Своя квартира', title: 'Своя квартира',
      line: (value) => `стоит ${short(value)}`,
      text: (cost) => `При продаже −${pct(cost, 0)} на сделку, ипотека гасится из выручки, дальше — снова аренда.`,
      preview: (proceeds, mortgage, net) => `Выручка ${money(proceeds)} · ипотека ${money(mortgage)} · на руки ${money(net)}`,
      short: 'Если выручки не хватит на ипотеку, разница возьмётся из сбережений, а потом уйдёт в кредитку.',
      confirm: 'Продать',
    },
    loan: {
      icon: '💳', name: 'Потребкредит', title: 'Потребкредит',
      line: (max, rate) => `до ${short(max)} · ${pct(rate)}`,
      text: (max, rate, years) => `До ${money(max)} под ${pct(rate)} на ${years} ${yearsWord(years)}.`,
      field: 'Сумма кредита', confirm: 'Взять',
      noAmount: 'Введи сумму кредита',
      preview: (a, month, over) => `Кредит ${money(a)} · платёж ≈ ${money(month)}/мес, переплата ≈ ${money(over)}.`,
      capped: (max) => ` Больше ${money(max)} банк не даст.`,
      min: 'Банк даёт от 10 тыс ₽.',
      refused: 'Банк не даст: слишком большая долговая нагрузка',
      bankrupt: 'После банкротства банки 5 лет не дают кредиты',
    },
    course: {
      icon: '🎓', name: 'Обучение', title: 'Обучение',
      line: (cost, chance) => `${short(cost)} · шанс ${pct(chance, 0)}`,
      text: (cost, chance, boost) => `${money(cost)}. С шансом ${pct(chance, 0)} зарплата вырастет на ${pct(boost, 0)}. Прибавка — в конце года.`,
      confirm: 'Учиться',
      doneLine: 'оплачено ✓', doneText: (n) => `Обучение уже оплачено в этом году. Следующее — через ${n} г.`,
    },
    job: {
      icon: '🔎', name: 'Искать работу', title: 'Искать работу получше',
      line: (chance) => `шанс ~${pct(chance, 0)}`,
      text: (chance, n) => `Шанс ~${pct(chance, 0)} найти место с зарплатой выше. Неудача ничего не стоит, но снова искать можно через ${n} г.`,
      confirm: 'Искать',
      doneLine: 'в этом году ✓', doneText: (n) => `Работу уже искали в этом году. Снова — через ${n} г.`,
      partTime: 'сначала закрепиться на текущем месте',
    },
    dms: {
      icon: '🩺', name: 'ДМС', title: 'ДМС',
      line: (cost) => `${short(cost)} ₽ в год`,
      text: (cost, cover) => `${money(cost)} в год. Покрывает ${pct(cover, 0)} расходов на лечение.`,
      on: 'Оформить', off: 'Отключить', onLine: 'включено ✓',
    },
    life: {
      icon: '🛡️', name: 'Страховка жизни', title: 'Страховка жизни',
      line: (cost) => `${short(cost)} ₽ в год`,
      on: 'Оформить', off: 'Отключить', onLine: 'включено ✓',
    },
    later: (n) => `через ${n} г.`,
    // термины словаря у заголовков окон решений и у строки «Платежи по кредитам» бюджета
    terms: { home: 'mortgage', loan: 'annuity', course: 'human', dms: 'insurance', life: 'lifeInsurance' },
  };

  // ---------- Окно «Экономика» (compact-main-screen) ----------
  const ECONOMY_TEXT = {
    title: 'Экономика', more: 'Подробнее →', close: 'Закрыть', crisis: 'кризис',
    regime: 'Режим', key: 'Ключевая ставка', deposits: 'Вклады', card: 'Кредитка', mortgage: 'Ипотека',
    lastH: 'Прошлый год', inflation: 'Инфляция', stocks: 'Акции', house: 'Недвижимость', prices: 'Цены с начала',
    first: 'Доходность акций и инфляцию этого года ты узнаешь только в конце года — как в жизни.',
    ratesH: 'Ставки года',
  };
  // Советник и журнал на экране
  const SCREEN_TEXT = {
    more: (n) => `ещё ${n} →`, all: 'весь →', adviceTitle: 'Советы', journalTitle: 'Журнал', close: 'Закрыть',
    chartTitle: 'Капитал по годам', chartSub: 'в ценах старта',
  };

  const LIFESTYLES = [
    { id: 'frugal',  name: 'Экономный',   mult: 0.65, housing: 0.8, happy: -10, desc: 'Готовишь дома, без лишних трат' },
    { id: 'normal',  name: 'Обычный',     mult: 1.0,  housing: 1.0, happy: 0,   desc: 'Кафе по выходным, отпуск раз в год' },
    { id: 'comfort', name: 'Комфортный',  mult: 1.5,  housing: 1.4, happy: 6,   desc: 'Хорошая квартира, такси, путешествия' },
    { id: 'lux',     name: 'Роскошный',   mult: 2.3,  housing: 2.0, happy: 9,   desc: 'Брендовые вещи, рестораны, лучшие курорты' },
  ];

  // ---------- Лента года ----------
  // Названия месяцев (индекс 1–12): name — «Март», to — «до марта», short — подпись на ленте
  const MONTHS = [null, ...'январь февраль март апрель май июнь июль август сентябрь октябрь ноябрь декабрь'.split(' ').map((name, i) => ({
    name: name[0].toUpperCase() + name.slice(1),
    to: 'января февраля марта апреля мая июня июля августа сентября октября ноября декабря'.split(' ')[i],
    short: 'янв фев мар апр май июн июл авг сен окт ноя дек'.split(' ')[i],
  }))];
  const TIMELINE_TEXT = {
    live: 'Прожить год →',
    busy: 'Год идёт: действия откроются в следующем году',
    play: '▶ Дальше', pause: '⏸ Пауза', skip: 'Пропустить до события',
    cards: 'Ждут ответа',
    answerBy: (m) => `ответить до ${MONTHS[m].to}`,
    later: 'Ответить позже',
    countdown: (sec) => `Решай быстрее: ${sec} с`,
    toastHint: 'Нажми, чтобы прочитать урок',
    // События года (year-events-recap): подписи источников оплаты (ключи — как в Engine.wallet)
    paid: { cash: 'наличные', fund: 'фонд', deposit: 'вклад', fx: 'валютный счёт', terms: 'срочные вклады', bonds: 'облигации', stocks: 'акции', shares: 'акции компаний', abroad: 'зарубежный индекс', home: 'квартира', card: 'кредитка', loans: 'кредиты' },
    debtKeys: ['card', 'loans'],
    recapTitle: 'Что случилось',
    recapLine: 'События года',
    newsMonth: 'новости года',
    paidFrom: 'Чем заплачено',
    paidDebt: 'в долг',
    paidGot: 'Куда пришло',
    bigOk: 'Понятно',
    // «наличные 50 тыс ₽, вклад 20 тыс ₽ · в долг: кредитка 20 тыс ₽» — только ушедшее с активов и выросший долг;
    // при плюсе события — куда пришли деньги. Пустая строка, если показывать нечего.
    paidText(paid, total) {
      const T = TIMELINE_TEXT, out = [], debt = [], got = [];
      Object.keys(T.paid).forEach(k => {
        const v = paid && paid[k];
        if (!v) return;
        if (T.debtKeys.includes(k)) { if (v > 0) debt.push(T.paid[k] + ' ' + money(v)); }
        else if (v < 0) out.push(T.paid[k] + ' ' + money(-v));
        else got.push(T.paid[k] + ' ' + money(v));
      });
      if (total > 0) return got.length ? T.paidGot + ': ' + got.join(', ') : '';
      const debtText = debt.length ? T.paidDebt + ': ' + debt.join(', ') : '';
      if (!out.length) return debtText ? debtText[0].toUpperCase() + debtText.slice(1) : '';
      return T.paidFrom + ': ' + out.join(', ') + (debtText ? ' · ' + debtText : '');
    },
  };
  const SCAM_SECONDS = 15;   // отсчёт ложной срочности в окне (время интерфейса, не экономика)

  // ---------- События ----------
  // text(s, g, p), choices(s, g, p) -> [{label, note?, disabled?, run(s, g, p) -> string}]
  // g — API движка (pay, gain, happy, loan, r, rand, money...)
  // p — параметры, зафиксированные в момент выпадения события (init)
  // family: 'v1' | 'full' — событие только для этого режима семьи (нет поля — для обоих);
  // slot: 5 | 6 — семейное место в очереди года (такие события не попадают в пул случайных)
  // phase: 'start' — новость года: окно до планирования, без срока ответа
  // due — срок ответа события ленты: 0 — «сейчас»; N — N месяцев от появления; { by: M } — до месяца M;
  //   'scam' — ложная срочность: timeout — индекс безопасного варианта, timeoutText — текст истечения.
  //   Нет поля — событие с одним вариантом (уведомление). Срок не позже декабря.
  const EVENTS = [
    {
      id: 'regimeChange', phase: 'start', forced: true, icon: '🌦️', title: 'Экономика меняется',
      // broker — строка движка о переводах к брокеру и заморозке (с «Инвестора», изоляция и валютный контроль), иначе null
      init: (s, g) => ({ regime: s.macro.regime, prev: s.prevMacro ? s.prevMacro.regime : null, broker: g.brokerNews() }),
      text: (s, g, p) => {
        const R = REGIMES[p.regime], P = p.prev && REGIMES[p.prev];
        return `${P ? `Период «${P.name}» закончился. ` : ''}Экономика вошла в новый режим: **${R.name}**. ${R.desc} Сколько он продлится, не знает никто.` +
          (p.broker ? ` **Брокер:** ${p.broker}` : '');
      },
      choices: () => [
        { label: 'Понятно', run: (s, g, p) => `Новый режим: «${REGIMES[p.regime].name}». Проверь подушку, долги и то, куда вложены деньги.` },
      ],
      lesson: (s, g, p) => REGIMES[p.regime].lesson,
    },
    {
      id: 'crisis', phase: 'start', forced: true, icon: '📉', title: 'Кризис на рынке',
      text: (s, g) => {
        const m = s.macro;
        let t = `Новости кричат о кризисе. Индекс акций упал на ${pct(-m.stockShock, 0)}, цены растут быстрее, компании режут бюджеты.`;
        if (m.stockLoss < 0) t += ` Твой портфель «похудел» на ${money(-m.stockLoss)}.`;
        return t;
      },
      choices: (s) => s.stocks > 0 ? [
        { label: 'Продать все акции, пока не стало хуже', run: (s, g) => {
          const v = s.stocks; s.cash += v; g.take('stocks', v); s.stats.panicSold++;
          g.happy(2);
          return `Акции проданы за ${money(v)}. Убыток зафиксирован навсегда: если рынок восстановится, это будет уже без тебя.`;
        } },
        { label: 'Ничего не делать и ждать', run: (s, g) => { g.happy(-3); return 'Нервно, но ты держишь. Бумажный убыток остаётся бумажным, пока акции не проданы.'; } },
        { label: 'Докупить акций на «распродаже»', note: 'Переведи деньги в окне «Портфель»', run: (s, g) => { s.flags.boughtDip = true; return 'Хладнокровно. Переведи свободные деньги в акции в окне «Портфель»: сейчас они дешевле обычного.'; } },
      ] : [
        { label: 'Понятно', run: () => 'У тебя нет акций, но кризис ударит по зарплатам и ценам. Проверь подушку безопасности.' },
      ],
      lesson: 'Кризисы случаются примерно раз в 7–10 лет. Широкий индекс акций исторически восстанавливался после каждого падения, обычно за несколько лет. Продажа в панике превращает временный убыток в настоящий. Деньги, которые могут понадобиться в ближайшие 1–3 года, держи на вкладе, а не в акциях.',
    },
    {
      // «Тревожные новости» (add-single-stocks): сигналы этого года и банкротства по компаниям из портфеля игрока.
      // Очередь ставит её сразу после «Кризиса» без бросков (s.macro.firmNews от движка); пункты фиксируются в init
      id: 'firmNews', phase: 'start', forced: true, icon: '⚠️', title: 'Тревожные новости',
      init: (s) => ({ items: ((s.macro && s.macro.firmNews) || []).map((x) => Object.assign({}, x)) }),
      text: (s, g, p) => `${FIRM_TEXT.news.intro} ${p.items.map(FIRM_TEXT.news.item).join(' ')}`,
      choices: (s, g, p) => (p.items.some((x) => x.kind === 'signal') ? [
        { label: FIRM_TEXT.news.sell, run: (s, g, p) => {
          const r = g.sellSignalled(p.items.filter((x) => x.kind === 'signal').map((x) => x.id));
          return r.amount >= 1 ? FIRM_TEXT.news.sold(r.amount) + r.note : FIRM_TEXT.news.held;
        } },
        { label: FIRM_TEXT.news.hold, run: () => FIRM_TEXT.news.held },
      ] : [
        { label: FIRM_TEXT.news.ok, run: () => FIRM_TEXT.news.okText },
      ]),
      lesson: FIRM_TEXT.news.lesson,
    },
    {
      id: 'layoff', due: 0, forced: true, icon: '📦', title: 'Сокращение',
      text: (s, g) => {
        const months = s.macro ? Math.floor((s.cash + g.value('fund') + s.deposit + g.value('fx')) / Math.max(1, g.monthSpend())) : 0;
        return `Компания сокращает штат, и ты в списке. Твоих сбережений хватит примерно на ${months} мес. жизни.`;
      },
      // в стране с социалкой выбор назначает пособие этого года (до изменения зарплаты) и называет его в подписи; в «Обычной» — как в v1
      choices: (s, g) => {
        const note = (base, emp) => (g.social() ? `${base}; ${SOCIAL_TEXT.benefitNote(g.benefitQuote(emp))}` : base);
        const paid = (g, emp) => (g.social() ? ' ' + SOCIAL_TEXT.benefitResult(g.benefit(emp)) : '');
        return [
          { label: 'Быстро устроиться куда возьмут', note: note('−15% к зарплате, но почти без перерыва', 0.85), run: (s, g) => {
            const b = paid(g, 0.85);
            s.employed = Math.min(s.employed, 0.85); s.salary = Math.round(s.salary * 0.85);
            return 'Через пару месяцев ты снова работаешь. Платят меньше, зато без долгой паузы.' + b;
          } },
          { label: 'Искать хорошую работу', note: note('Полгода без зарплаты, потом не хуже прежней', 0.5), run: (s, g) => {
            const b = paid(g, 0.5);
            s.employed = Math.min(s.employed, 0.5);
            const k = 1 + g.rand() * 0.12; s.salary = Math.round(s.salary * k);
            return `Полгода поиска, и место находится${k > 1.04 ? ' даже лучше прежнего' : ' не хуже прежнего'}. Главное, чтобы хватило денег на эти полгода.` + b;
          } },
        ];
      },
      lesson: 'Подушка безопасности — это 3–6 месяцев расходов на вкладе, который можно снять в любой момент. Она превращает сокращение из катастрофы в неприятность и даёт время найти хорошую работу, а не первую попавшуюся.',
    },
    {
      id: 'debtCrisis', phase: 'start', forced: true, icon: '⛓️', title: 'Банк требует вернуть долг',
      text: (s) => `Долг по кредитке вырос до ${money(s.card)} — это больше годового дохода. Банк заблокировал карту, звонят коллекторы.`,
      choices: (s, g) => [
        { label: 'Реструктуризация', disabled: g.tooDeep(), note: g.tooDeep() ? 'Банк отказал: долги больше трёх годовых доходов' : 'Долг станет кредитом на 7 лет под меньший процент', run: (s, g) => {
          const a = s.card; s.card = 0;
          if (s.stats.startCard && s.stats.startCardFreeAge == null) s.stats.startCardLost = true;   // стартовый долг «Должника» закрыт не сам
          const l = g.loan('Реструктуризация', a, s.macro.keyRate + 0.06, 7, 'consumer'); g.happy(-8);
          return `Долг ${money(a)} превращён в кредит: ${money(l.payment)} в год на 7 лет. Придётся затянуть пояс.`;
        } },
        { label: 'Банкротство', note: 'Долги спишут, но заберут все сбережения и акции; кредиты не дадут 5 лет', run: (s, g) => {
          const debt = s.card + s.loans.filter((l) => l.kind !== 'mortgage').reduce((a, l) => a + l.balance, 0);
          // изымается всё финансовое: наличные, фонд, вклад, валюта, срочные вклады, облигации, акции, зарубежный индекс
          // (на «Новичке» новых позиций нет); изъятие — не продажа: налога с него нет (g.seize)
          // акции компаний (страна с компаниями, «Инвестор») — тоже; без позиций — 0
          const fx = g.value('fx'), fund = g.value('fund'), terms = g.value('terms'), bonds = g.value('bonds'), abroad = g.value('abroad'), shares = g.value('shares');
          const seized = s.cash + fund + s.deposit + fx + terms + bonds + s.stocks + shares + abroad;
          s.cash = 0; ['fund', 'deposit', 'fx', 'terms', 'bonds', 'stocks', 'shares', 'abroad'].forEach((k) => g.seize(k)); s.card = 0;
          if (s.stats.startCard && s.stats.startCardFreeAge == null) s.stats.startCardLost = true;   // стартовый долг «Должника» закрыт не сам
          s.loans = s.loans.filter((l) => l.kind === 'mortgage');
          s.flags.bankruptYear = s.year; s.stats.bankrupt = (s.stats.bankrupt || 0) + 1; g.happy(-15);
          return `Суд списал долги на ${money(debt)}. Забрали всё, что было: ${money(seized)}. Пять лет банки не дадут кредит, а репутация испорчена.`;
        } },
      ],
      lesson: 'Долг по кредитке под 25–30% растёт как снежный ком: через 3 года без платежей он удваивается. Реструктуризация снижает ставку, но не убирает долг. Банкротство — крайняя мера с тяжёлыми последствиями. Лучшая защита — жить по средствам и не допускать минуса.',
    },
    {
      id: 'pyramid', due: 'scam', icon: '🔺', title: '«Инвестпроект» от друга', weight: 3, once: true,
      timeout: 1, timeoutText: 'Пока ты думаешь, «набор закрылся», а деньги остались при тебе. Спешка и давление — главный признак мошенника: честное вложение можно спокойно обдумать. Промолчать было правильно.',
      cond: (s) => s.age < 50,
      init: (s, g) => ({ amount: g.r(100000) }),
      text: (s, g, p) => `Старый знакомый в восторге: «Проект платит 30% в месяц! Мне уже пришли выплаты, всё работает. Но набор закрывается в пятницу, решай быстрее». Минимальный вход ${money(p.amount)}.`,
      choices: () => [
        { label: 'Вложить', run: (s, g, p) => {
          g.pay(p.amount); s.stats.scams++; g.happy(-6);
          return 'Первые два месяца приходили «выплаты». Потом сайт исчез, чат удалили. Деньги потеряны.';
        } },
        { label: 'Отказаться', run: () => 'Через полгода проект исчез вместе с деньгами вкладчиков. Знакомый тоже всё потерял.' },
      ],
      lesson: 'Финансовая пирамида платит старым участникам деньгами новых и рушится, когда новые заканчиваются. Признаки: обещанная высокая доходность, спешка, «приведи друга». Для сравнения: реальная долгосрочная доходность акций около 5–7% в год сверх инфляции, а не 30% в месяц.',
    },
    {
      id: 'scam', due: 'scam', icon: '📞', title: 'Звонок из «службы безопасности банка»', weight: 2, once: true,
      timeout: 1, timeoutText: 'Время вышло, звонок оборвался, и это лучший исход. Срочность и давление — главный признак мошенника: настоящий банк подождёт, пока ты перезвонишь по официальному номеру. Промолчать было правильно.',
      cond: (s, g) => s.cash + s.deposit > g.r(50000),
      text: () => 'Вежливый голос: «На ваше имя пытаются оформить кредит. Чтобы защитить деньги, переведите их на безопасный резервный счёт. Код из СМС никому не сообщайте… кроме меня».',
      choices: () => [
        { label: 'Перевести деньги на «безопасный счёт»', run: (s, g) => {
          let lost = Math.min(s.cash + s.deposit, g.r(500000));
          const fromDep = Math.min(s.deposit, lost); g.take('deposit', fromDep); s.cash -= (lost - fromDep);
          s.stats.scams++; g.happy(-8);
          return `«Безопасный счёт» принадлежал мошенникам. Потеряно ${money(lost)}.`;
        } },
        { label: 'Положить трубку и перезвонить в банк', run: () => 'По номеру с обратной стороны карты тебе сказали, что никакой угрозы нет. Это были мошенники.' },
      ],
      lesson: 'Настоящий банк никогда не просит переводить деньги на «безопасный счёт» и не спрашивает коды из СМС. Любая срочность и давление — признак мошенничества. Положи трубку и перезвони в банк по официальному номеру.',
    },
    {
      id: 'hype', due: 'scam', icon: '🚀', title: 'Монета, которая выросла в 10 раз', weight: 2,
      timeout: 1, timeoutText: 'Пока ты думаешь, шум в чате стих. «Успей, пока не поздно» — главный признак мошенника или пузыря: хорошее вложение не требует решать за минуту. Промолчать было правильно.',
      cond: (s) => s.age < 55,
      init: (s, g) => ({ amount: g.r(200000) }),
      text: (s, g, p) => `В рабочем чате только и разговоров, что про новую криптомонету: за полгода она выросла в 10 раз. Коллега уже купил новую машину. Вложишь ${money(p.amount)}?`,
      choices: () => [
        { label: 'Вложить, пока не поздно', run: (s, g, p) => {
          g.pay(p.amount);
          if (g.rand() < 0.2) { g.gain(p.amount * 4); g.happy(6); return `Повезло: монета выросла ещё, и удалось продать её за ${money(p.amount * 4)}. Но это была рулетка.`; }
          g.gain(Math.round(p.amount * 0.15)); g.happy(-5);
          return `Через месяц монета обвалилась на 85%. Осталось ${money(p.amount * 0.15)}.`;
        } },
        { label: 'Пропустить', run: () => 'Ты при своих. Через пару месяцев монета упала, и в чате стало тихо.' },
      ],
      lesson: 'Когда о чём-то «говорят все», рост обычно уже позади. Это спекуляция, а не инвестиция: результат зависит от удачи, а не от роста экономики. Если хочется рискнуть, бери сумму, которую не жалко потерять, — не больше нескольких процентов капитала.',
    },
    {
      id: 'lottery', due: 1, icon: '🎟️', title: 'Лотерея с джекпотом', weight: 2,
      init: (s, g) => ({ cost: g.r(20000), prize: g.r(5000000) }),
      text: (s, g, p) => `Супертираж: джекпот ${money(p.prize)}! Пачка билетов стоит ${money(p.cost)}.`,
      choices: () => [
        { label: 'Купить билеты', run: (s, g, p) => {
          g.pay(p.cost);
          if (g.rand() < 0.001) { g.gain(p.prize); g.happy(15); return 'Невероятно — джекпот твой! Шанс был примерно 1 к 1000.'; }
          g.happy(-1); return 'Пара мелких выигрышей и ничего крупного. Деньги ушли.';
        } },
        { label: 'Не покупать', run: () => 'Деньги и нервы сэкономлены.' },
      ],
      lesson: 'Лотереи возвращают игрокам примерно половину собранного, остальное забирает организатор. Средний результат игрока всегда отрицательный. Это развлечение за деньги, а не способ разбогатеть.',
    },
    {
      id: 'car', due: 3, icon: '🚗', title: 'Хочется машину', weight: 3,
      cond: (s) => !s.car && s.age >= 24 && s.age <= 56,
      init: (s, g) => ({ price: g.r(1200000) }),
      text: (s, g, p) => `Друзья давно ездят на своих машинах. Хорошая новая машина стоит ${money(p.price)}, плюс бензин, страховка и ремонт: около ${money(g.r(70000))} в год.`,
      choices: (s, g, p) => [
        { label: 'Купить за свои', disabled: s.cash + s.deposit < p.price, note: s.cash + s.deposit < p.price ? 'Не хватает денег' : 'Деньги со счёта и вклада', run: (s, g, p) => {
          g.pay(p.price); s.car = true; g.happy(8); return 'Новая машина! Свобода передвижения… и новая строка расходов.';
        } },
        { label: 'Взять автокредит на 5 лет', run: (s, g, p) => {
          const l = g.loan('Автокредит', p.price, s.macro.keyRate + 0.05, 5, 'consumer'); s.car = true; g.happy(8);
          return `Машина твоя, платёж ${money(l.payment)} в год. Переплата за 5 лет составит около ${money(l.payment * 5 - p.price)}.`;
        } },
        { label: 'Обойтись без машины', run: (s, g) => { g.happy(-2); return 'Метро, такси и каршеринг — тоже вариант.'; } },
      ],
      lesson: 'Машина — это пассив: она дешевеет на 10–15% в год и требует денег на содержание. Это нормальная покупка, если она нужна, но не вложение. Автокредит делает её дороже на сумму процентов.',
    },
    {
      id: 'gadget', due: 1, icon: '📱', title: 'Новый флагман', weight: 3,
      init: (s, g) => ({ price: g.r(120000) }),
      text: (s, g, p) => `Вышел новый смартфон за ${money(p.price)}. Твой ещё работает, но уже не такой быстрый. Магазин предлагает «удобный кредит на 2 года».`,
      choices: () => [
        { label: 'Купить сразу', run: (s, g, p) => { g.pay(p.price); g.happy(3); return 'Новый телефон радует… примерно месяц.'; } },
        { label: 'Взять в кредит', run: (s, g, p) => {
          const l = g.loan('Кредит на телефон', p.price, s.macro.keyRate + 0.12, 2, 'consumer'); g.happy(3);
          return `Платёж ${money(l.payment)} в год. В итоге телефон обойдётся в ${money(l.payment * 2)}.`;
        } },
        { label: 'Старый ещё поработает', run: (s, g) => { g.happy(-1); return 'Через неделю ты уже не вспоминаешь о новинке.'; } },
      ],
      lesson: 'Небольшие кредиты на вещи — главный способ незаметно начать жить не по средствам. «Рассрочка» часто прячет переплату в цене, страховке или комиссиях. Простое правило: если не можешь купить вещь сразу, значит, пока не можешь её себе позволить.',
    },
    {
      id: 'illness', due: 0, icon: '🤒', title: 'Серьёзная болезнь', weight: 3,
      init: (s, g) => ({ cost: g.r(120000) }),
      text: (s, g, p) => `Нужно лечение. В хорошей платной клинике оно стоит около ${money(p.cost)}.` + (s.insurance ? ' У тебя есть ДМС.' : ''),
      choices: (s) => s.insurance ? [
        { label: 'Лечиться по ДМС', run: (s, g, p) => { const c = Math.round(p.cost * (1 - g.C.insuranceCover)); g.pay(c); return `Страховка покрыла большую часть, доплата — ${money(c)}.`; } },
      ] : [
        { label: 'Платная клиника', run: (s, g, p) => { g.pay(p.cost); g.happy(-2); return `Быстро и качественно, но минус ${money(p.cost)}.`; } },
        { label: 'Бесплатная медицина', note: 'Дольше: потеряешь часть дохода', run: (s, g) => {
          s.employed = Math.max(0, s.employed - 0.15); g.happy(-6);
          return 'Очереди, больничный, восстановление затянулось. За это время часть зарплаты потеряна.';
        } },
      ],
      lesson: 'Страховка — это небольшая регулярная плата, чтобы редкое крупное событие не разрушило бюджет. Она выгодна для того, что трудно оплатить из своего кармана. Мелкие траты разумнее покрывать из подушки.',
    },
    {
      id: 'repair', due: 0, icon: '💧', title: 'Потоп от соседей', weight: 3,
      init: (s, g) => ({ cost: g.r(70000) }),
      text: (s, g, p) => `Соседи сверху тебя затопили, а виновных не найти. Ремонт и новая техника обойдутся в ${money(p.cost)}.`,
      choices: () => [
        { label: 'Заплатить', run: (s, g, p) => {
          const card = g.pay(p.cost);
          return card > 0 ? 'Сбережений не хватило, часть ушла на кредитку.' : 'Неприятно, но сбережения выручили.';
        } },
      ],
      lesson: 'Непредвиденные расходы — не случайность, а закономерность: что-то обязательно случается каждые пару лет. Подушка безопасности нужна именно для таких моментов, чтобы не платить проценты по кредитке.',
    },
    {
      id: 'bonus', due: 2, icon: '🎁', title: 'Годовая премия', weight: 3,
      cond: (s) => s.employed >= 1,
      init: (s) => ({ amount: Math.round(s.salary * 0.15 / 1000) * 1000 }),
      text: (s, g, p) => `Год выдался удачным, и тебе выписали премию ${money(p.amount)}!`,
      choices: () => [
        { label: 'Отпуск мечты', run: (s, g) => { g.happy(7); return 'Две недели на море. Воспоминания на годы.'; } },
        { label: 'Половину на отдых, половину отложить', run: (s, g, p) => { g.gain(Math.round(p.amount / 2)); g.happy(4); return 'Хороший компромисс: и отдых, и капитал подрос.'; } },
        { label: 'Всё отложить', run: (s, g, p) => { g.gain(p.amount); g.happy(1); return 'Деньги поступили на счёт. Не забудь их вложить.'; } },
      ],
      lesson: 'Неожиданные деньги — хороший шанс ускорить накопления: к ним ещё нет привычки, и их не так жалко. Многие откладывают хотя бы половину, а вторую тратят с удовольствием. Радость тоже имеет ценность.',
    },
    {
      id: 'inheritance', due: 3, icon: '📜', title: 'Наследство', weight: 1, once: true,
      cond: (s) => s.age >= 35,
      init: (s, g) => ({ amount: g.r(300000 + g.rand() * 1200000) }),
      text: (s, g, p) => `Дальний родственник оставил тебе ${money(p.amount)}.`,
      choices: () => [
        // в браке полной семьи оставленное себе добавляется к личной доле (g.addPersonal; иначе ничего не делает)
        { label: 'Всё в копилку', run: (s, g, p) => { g.gain(p.amount); g.addPersonal(p.amount); return 'Деньги на счёте. Распорядись ими с умом.'; } },
        { label: 'Треть потратить на мечту', run: (s, g, p) => { const kept = Math.round(p.amount * 2 / 3); g.gain(kept); g.addPersonal(kept); g.happy(5); return 'Давняя мечта исполнена, остальное отложено.'; } },
      ],
      lesson: 'Крупные внезапные деньги часто быстро исчезают: так случается даже с выигравшими в лотерею. Хорошая привычка — ничего не решать первый месяц, сначала закрыть дорогие долги и подушку, а потом вкладывать.',
    },
    {
      id: 'friendLoan', due: 1, icon: '🤝', title: 'Друг просит в долг', weight: 2,
      init: (s, g) => ({ amount: g.r(100000) }),
      text: (s, g, p) => `Близкий друг в трудной ситуации и просит ${money(p.amount)} «до конца года».`,
      choices: () => [
        { label: 'Дать в долг', run: (s, g, p) => {
          g.pay(p.amount);
          if (g.rand() < 0.5) { s.extraIncome += p.amount; g.happy(2); return 'Друг благодарен и обещает вернуть в конце года. (Сумма придёт вместе с доходами года.)'; }
          g.happy(-3); return 'Друг перестал отвечать на звонки. Похоже, денег ты не увидишь.';
        } },
        { label: 'Вежливо отказать', run: (s, g) => { g.happy(-2); return 'Друг расстроился, но понял.'; } },
      ],
      lesson: 'Давай в долг только ту сумму, которую не жалко потерять, и считай её скорее подарком. Невозвращённый долг часто стоит дороже денег: он стоит дружбы.',
    },
    {
      // только в режиме семьи 'v1': в полной семье родители — модель (события parentsHelp, parentsAsk и др.)
      id: 'parents', due: 1, icon: '👵', title: 'Родителям нужна помощь', weight: 2, family: 'v1',
      cond: (s) => s.age >= 30,
      init: (s, g) => ({ amount: g.r(150000) }),
      text: (s, g, p) => `Родителям нужна операция или срочный ремонт. Не хватает ${money(p.amount)}.`,
      choices: () => [
        { label: 'Помочь полностью', run: (s, g, p) => { g.pay(p.amount); g.happy(3); return 'Родители очень благодарны.'; } },
        { label: 'Помочь частично', run: (s, g, p) => { g.pay(Math.round(p.amount / 2)); g.happy(1); return 'Остальное родители нашли сами.'; } },
        { label: 'Не могу сейчас', run: (s, g) => { g.happy(-5); return 'Тяжёлый разговор. Осадок остался.'; } },
      ],
      lesson: 'С возрастом появляются обязательства перед близкими. Это ещё одна причина держать подушку безопасности: она позволяет помочь, не влезая в долги.',
    },
    {
      id: 'wedding', due: 2, icon: '💍', title: 'Свадьба!', weight: 4, once: true, family: 'v1',
      cond: (s) => !s.partner && s.age >= 24 && s.age <= 40,
      text: () => 'Ты встречаешь своего человека, и вы решаете пожениться. Как отметить?',
      choices: (s, g) => [
        { label: `Пышная свадьба (${money(g.r(1000000))})`, run: (s, g) => { g.pay(g.r(1000000)); g.marry(); g.happy(10); return 'Праздник на 100 гостей. Будет что вспомнить.'; } },
        { label: `Скромное торжество (${money(g.r(250000))})`, run: (s, g) => { g.pay(g.r(250000)); g.marry(); g.happy(8); return 'Тёплый вечер с самыми близкими.'; } },
        { label: `Просто расписаться (${money(g.r(30000))})`, run: (s, g) => { g.pay(g.r(30000)); g.marry(); g.happy(6); return 'Без шума, зато с хорошим стартом для семейного бюджета.'; } },
      ],
      lesson: 'Вдвоём жить дешевле, чем поодиночке: общее жильё и быт дают расходы примерно ×1.6, а не ×2. Но о деньгах нужно договариваться: общие цели, кто за что платит, сколько откладываете. Свадьба в кредит — частый способ начать семейную жизнь с долга.',
    },
    {
      id: 'kid', due: 3, icon: '👶', title: 'Задумались о ребёнке', weight: 4, family: 'v1',
      cond: (s) => s.partner && s.kids.length < 3 && s.age <= 44 && (s.kids.length === 0 || s.year - s.kids[s.kids.length - 1].born >= 2),
      text: (s, g) => `Вы обсуждаете пополнение в семье. Ребёнок — это около ${money(g.r(150000))} в год расходов на 18 лет, и в первый год партнёр почти не будет работать.`,
      choices: () => [
        { label: 'Да, пора!', run: (s, g) => {
          s.kids.push({ born: s.year }); if (s.partner) s.partner.employed = Math.min(s.partner.employed, 0.3); g.happy(8);
          return 'В семье пополнение! Бессонные ночи и много счастья.';
        } },
        { label: 'Пока подождём', run: () => 'Вы решили вернуться к этому разговору позже.' },
      ],
      lesson: 'Ребёнок — одно из самых важных и дорогих решений в жизни. Финансовая подготовка заранее (подушка, отсутствие дорогих долгов) делает этот период намного спокойнее. Доход семьи в первый год обычно падает.',
    },
    {
      id: 'relocation', due: 2, icon: '🧳', title: 'Повышение с переездом', weight: 2,
      cond: (s) => s.employed >= 1 && s.age < 50,
      init: (s, g) => ({ cost: g.r(100000) }),
      text: (s, g, p) => `Тебе предлагают должность в другом городе: зарплата +30%. Переезд обойдётся примерно в ${money(p.cost)}, придётся оставить друзей.`,
      // в полной семье переезд увозит от родителей (g.moveAway; в 'v1' ничего не делает, пометки нет)
      choices: (s, g) => [
        { label: 'Согласиться', note: g.parentsAlive() ? PARENTS_TEXT.farNote : undefined, run: (s, g, p) => { g.pay(p.cost); s.salary = Math.round(s.salary * 1.3); g.happy(-4); g.moveAway(); return 'Новый город, новая должность. Первое время одиноко, зато доход вырос.'; } },
        { label: 'Остаться', run: () => 'Ты остаёшься рядом с близкими.' },
      ],
      lesson: 'В молодости главный актив — не деньги, а **человеческий капитал**: навыки, опыт, способность зарабатывать. Вложения в карьеру часто дают больше, чем любые инвестиции. Но у каждого решения есть нематериальная цена.',
    },
    {
      id: 'rentHike', due: 1, icon: '🏠', title: 'Хозяин поднимает аренду', weight: 3,
      cond: (s) => !s.home,
      text: () => 'Хозяин квартиры говорит, что цены вокруг выросли, и поднимает аренду на 15%.',
      choices: (s, g) => [
        { label: 'Согласиться', run: (s) => { s.rentMult *= 1.15; return 'Аренда подорожала.'; } },
        { label: `Переехать подешевле (${money(g.r(30000))})`, run: (s, g) => { g.pay(g.r(30000)); s.rentMult *= 0.97; g.happy(-3); return 'Чуть дальше от центра, но дешевле.'; } },
      ],
      lesson: 'Аренда даёт гибкость: можно легко переехать, нет ремонтов и огромного долга. Но цена аренды растёт вместе с рынком. Своя квартира защищает от этого, зато привязывает к месту и обычно означает ипотеку.',
    },
    {
      id: 'subsidy', due: 3, icon: '🏢', title: 'Льготная ипотека', weight: 3, once: true,
      cond: (s) => !s.home && s.age <= 40,
      init: (s, g) => ({ price: Math.round(g.C.apartmentPrice * s.houseIndex / 1000) * 1000 }),
      text: (s, g, p) => {
        const loan = p.price * 0.8, pmt = g.annuity(loan, 0.06, 20);
        return `Государство запустило программу: ипотека под 6% вместо обычных ${pct(s.macro.keyRate + g.C.mortgageSpread)}. Квартира стоит ${money(p.price)}, взнос 20% = ${money(p.price * 0.2)}. Платёж ≈ ${money(pmt)} в год (${money(pmt / 12)}/мес) на 20 лет.`;
      },
      choices: (s, g, p) => [
        { label: 'Купить квартиру', disabled: s.cash + s.deposit < p.price * 0.2, note: s.cash + s.deposit < p.price * 0.2 ? 'Не хватает на первый взнос' : 'Взнос со счёта и вклада', run: (s, g, p) => {
          const down = Math.round(p.price * 0.2);
          if (s.cash < down) { const need = down - s.cash; g.take('deposit', need); s.cash += need; }
          g.buyHome(down, 0.06); g.happy(5);
          return 'Поздравляем со своей квартирой! Аренда больше не нужна, но впереди 20 лет платежей.';
        } },
        { label: 'Пока продолжу снимать', run: () => 'Решено: без большого долга.' },
      ],
      lesson: 'Ипотека — самый большой долг в жизни. Сравни ежемесячный платёж с арендой и посчитай переплату. Льготная ставка заметно снижает переплату. Важно, чтобы после платежа оставались деньги на подушку и жизнь.',
    },
    {
      id: 'taxRefund', due: 6, icon: '🧾', title: 'Налоговый вычет', weight: 6,
      cond: (s) => s.home && !s.flags.taxRefund,
      text: () => 'Коллега спрашивает: «А налоговый вычет за квартиру уже оформлен? Государство возвращает 13% от стоимости, до 260 тыс ₽».',
      choices: () => [
        { label: 'Подать документы', run: (s, g) => { s.flags.taxRefund = true; g.gain(260000); g.happy(2); return 'Пара вечеров с документами, и 260 тыс ₽ вернулись на счёт.'; } },
        { label: 'Слишком сложно, потом', run: () => 'Отложено на потом.' },
      ],
      lesson: 'Налоговые вычеты возвращают часть уплаченного подоходного налога (13%) за покупку жилья, лечение, обучение и инвестиции на ИИС. Многие просто не знают о них и теряют реальные деньги.',
    },
    {
      id: 'pensionTalk', icon: '👴', title: 'Разговор о пенсии', weight: 15, once: true,
      cond: (s) => s.age >= 45,
      text: (s, g) => {
        const pens = g.pension();
        return `Коллега показал расчёт: государственная пенсия — около 35% зарплаты, но не больше определённого потолка. Для тебя это около ${money(pens / 12)}/мес в нынешних деньгах. А сейчас ты тратишь около ${money(g.monthSpend())}/мес.`;
      },
      choices: () => [
        { label: 'Задуматься', run: () => 'До пенсии осталось меньше 20 лет. Самое время посчитать.' },
      ],
      lesson: '**Правило 4%:** с капитала можно снимать около 4% в год почти без риска его проесть. Значит, на каждые 100 тыс ₽ годовых расходов на пенсии нужно около 2,5 млн ₽ капитала (×25). Чем раньше начать откладывать, тем больше работает сложный процент.',
    },

    // ---------- Семья в режиме 'full' (места 5–6 очереди года) ----------
    {
      id: 'birth', due: 0, family: 'full', slot: 5, icon: '👶', title: 'Пополнение в семье',
      init: (s, g) => ({ chance: g.kidChance(), planned: s.household.kidPlans === 'ready' }),
      text: (s, g, p) => (p.planned ? 'В семье пополнение — долгожданный ребёнок! ' : 'Неожиданная новость: в семье будет ребёнок. Его не планировали, но жизнь решила по-своему. ') +
        `Первые 3 года малыш требует времени или денег, и расходы на него — около ${money(g.r(CONFIG.family.stages[0].care * g.spendMult()))} в год. Кто будет сидеть с ребёнком?`,
      // без партнёра (его не стало раньше в этом году) — только «Сижу я» и «Няня»
      choices: (s, g) => {
        const self = { label: 'Сижу я', note: 'Твой доход: 30% в первый год и 60% ещё два года, твоя карьера на паузе', run: (s, g, p) => { g.addKid(p, 'self'); g.happy(8); return 'Ты берёшь декрет. Три года зарплата меньше, а карьера стоит на месте.'; } };
        const nanny = { label: `Няня (${money(g.r(CONFIG.family.care.nanny.nanny))} в год)`, note: s.partner ? 'Оба работаете полностью, но 3 года платите няне' : 'Ты работаешь полностью, но 3 года платишь няне', run: (s, g, p) => { g.addKid(p, 'nanny'); g.happy(6); return s.partner ? 'С малышом сидит няня. Карьеры не страдают, но три года это заметная строка расходов.' : 'С малышом сидит няня. Работа не страдает, но три года это заметная строка расходов.'; } };
        // бабушка и дедушка — пока родители игрока здоровы и живут рядом; последним вариантом
        const gran = g.grandma() ? [{ label: CONFIG.family.care.grandma.name, note: PARENTS_TEXT.grandmaNote, run: (s, g, p) => { g.addKid(p, 'grandma'); g.happy(8); return PARENTS_TEXT.grandmaResult; } }] : [];
        if (!s.partner) return [self, nanny, ...gran];
        return [
          { label: 'Сидит партнёр', note: 'Доход партнёра: 30% в первый год и 60% ещё два года, карьера партнёра на паузе', run: (s, g, p) => { g.addKid(p, 'partner'); g.happy(8); return 'Партнёр берёт декрет. Семейный доход на три года ниже, зато ребёнок дома.'; } },
          self, nanny,
          { label: 'Оба на неполный день', note: 'Доход обоих 80% на 3 года, карьера вдвое медленнее', run: (s, g, p) => { g.addKid(p, 'part'); g.happy(8); return 'Вы делите заботу пополам: оба работаете меньше, и оба чаще дома.'; } },
          ...gran,
        ];
      },
      lesson: 'Ребёнок — главная статья расходов семьи на двадцать с лишним лет. Дороже всего в первые годы обходятся не вещи, а потерянный доход того, кто сидит с малышом, и пауза в карьере. Чем раньше появляется ребёнок, тем больше эти траты отнимают у капитала, который мог бы расти десятилетиями.',
    },
    {
      id: 'kinder', due: { by: 9 }, family: 'full', slot: 6, icon: '🧸', title: 'Детский сад',
      init: (s, g) => ({ kid: g.forkKid('kinder') }),
      text: (s, g, p) => `${kidWho(s, p.kid)} исполнилось 3 года — пора в детский сад. Государственный не стоит ничего сверх обычных трат, частный — ещё ${money(g.r(CONFIG.family.privateKinder))} в год до школы.`,
      choices: (s, g) => [
        { label: 'Государственный сад (как обычно)', run: (s, g, p) => { s.kids[p.kid].kinder = 'public'; return 'Обычный районный сад: воспитатели, друзья, каша по утрам.'; } },
        { label: `Частный сад (+${money(g.r(CONFIG.family.privateKinder))} в год)`, run: (s, g, p) => { s.kids[p.kid].kinder = 'private'; g.happy(1); return 'Маленькие группы и английский с трёх лет. И новая крупная строка в бюджете.'; } },
      ],
      lesson: 'Дорогой сад даёт ребёнку немного больше обычного, но намного меньше, чем стоит. Главное в эти годы — внимание взрослых, а не цена садика. Разница за четыре года — это первый взнос за машину или хороший старт для накоплений на вуз.',
    },
    {
      id: 'uni', due: { by: 8 }, family: 'full', slot: 6, icon: '🎓', title: 'Вуз',
      init: (s, g) => { const kid = g.forkKid('uni'); return { kid, admitted: g.rand() < g.uniChance(kid) }; },
      text: (s, g, p) => p.admitted
        ? `${kidWho(s, p.kid, true)} заканчивает школу и проходит на бюджетное место в вузе! Учёба бесплатная, на жизнь студента нужно около ${money(g.r(CONFIG.family.uniCare.budget * g.spendMult()))} в год до 22 лет.`
        : `${kidWho(s, p.kid, true)} заканчивает школу, но на бюджетное место баллов не хватает. Платный вуз — ещё ${money(g.r(CONFIG.family.paidUni))} в год сверх обычных трат на 5 лет. Можно и не идти в вуз: работать или учиться ремеслу.`,
      choices: (s, g, p) => p.admitted ? [
        { label: 'Бюджет (как обычно)', run: (s, g, p) => { const k = s.kids[p.kid]; k.uni = 'budget'; k.admitted = true; g.happy(3); return 'Студенческий билет и бесплатная учёба. Повод для гордости всей семьи.'; } },
        { label: 'Не идти в вуз', run: (s, g, p) => { const k = s.kids[p.kid]; k.uni = 'none'; k.admitted = true; return 'Вместо лекций — работа и своя дорога. Расходы на взрослеющего ребёнка меньше.'; } },
      ] : [
        { label: 'Не идти в вуз (как обычно)', run: (s, g, p) => { const k = s.kids[p.kid]; k.uni = 'none'; k.admitted = false; return 'Работа и курсы по профессии. Без диплома, зато без долгов и с опытом.'; } },
        { label: `Платный вуз (+${money(g.r(CONFIG.family.paidUni))} в год)`, run: (s, g, p) => { const k = s.kids[p.kid]; k.uni = 'paid'; k.admitted = false; g.happy(2); return 'Диплом будет, но пять лет это одна из самых крупных строк семейного бюджета.'; } },
      ],
      lesson: 'Образование — вложение в человеческий капитал ребёнка, но платный вуз окупается не всегда: важнее, чему и зачем учиться. Пять лет платной учёбы стоят как первый взнос за квартиру. Хорошие шансы на бюджет обычно дают не самые дорогие траты, а спокойное детство и внимание.',
    },
    {
      id: 'meet', due: 2, family: 'full', slot: 6, icon: '💞', title: 'Встреча',
      // зарплата и крепость будущего брака фиксируются вместе: одна встреча — один и тот же человек
      init: (s, g) => {
        const h = s.household;
        if (h.suitor) return { salary: h.suitor.salary, bond: h.suitor.bond, inLawGift: h.suitor.inLawGift || 0, again: true };
        const salary = g.partnerSalary();
        const bond = g.bondStart();
        // подарок родителей партнёра на свадьбу (один rand): примерно у половины пар
        const L = CONFIG.family.parents.inLaws, x = g.rand();
        return { salary, bond, inLawGift: x < L.giftChance ? g.r(L.giftBase + L.giftK * x) : 0, again: false };
      },
      text: (s, g, p) => (p.again ? 'Вы снова возвращаетесь к разговору, который отложили год назад. ' : 'Ты встречаешь человека, с которым хорошо и легко. ') +
        `Вы всерьёз думаете о свадьбе. Доход будущего партнёра — ${money(p.salary)} в год (${money(p.salary / 12)}/мес). Как поступить?`,
      choices: (s, g) => [
        { label: `Пышная свадьба (${money(g.r(1000000))})`, run: (s, g, p) => 'Праздник на 100 гостей. Будет что вспомнить.' + wedding(s, g, p, 1000000, 10) },
        { label: `Скромное торжество (${money(g.r(250000))})`, run: (s, g, p) => 'Тёплый вечер с самыми близкими.' + wedding(s, g, p, 250000, 8) },
        { label: `Просто расписаться (${money(g.r(30000))})`, run: (s, g, p) => 'Без шума, зато с хорошим стартом для семейного бюджета.' + wedding(s, g, p, 30000, 6) },
        { label: 'Отложить', note: 'Тот же человек и тот же разговор через год', run: (s, g, p) => { s.household.suitor = { salary: p.salary, bond: p.bond, inLawGift: p.inLawGift || 0 }; return 'Вы решаете не торопиться и вернуться к разговору через год.'; } },
        { label: 'Отказаться', note: 'Встретить кого-то ещё можно и позже', run: (s, g) => { s.household.suitor = null; g.happy(-2); return 'Пути расходятся. Грустно, но так бывает.'; } },
      ],
      lesson: 'Вдвоём жить дешевле, чем поодиночке: общее жильё и быт дают расходы примерно ×1.6, а не ×2. Доход партнёра — тоже часть семейного бюджета, и он не копирует твой. О деньгах нужно договариваться: общие цели, кто за что платит, сколько откладываете. Свадьба в кредит — частый способ начать семейную жизнь с долга.',
    },
    {
      id: 'kidTalk', due: 3, family: 'full', slot: 6, icon: '💬', title: 'Задумались о ребёнке',
      text: (s, g) => `Вы с партнёром всё чаще говорите о ребёнке. Это расходы на двадцать с лишним лет — около ${money(g.r(CONFIG.family.stages[0].care * g.spendMult()))} в год только на малыша — и три года, когда кто-то почти не работает. Сейчас ваши планы — «не сейчас».`,
      choices: () => [
        { label: 'Да, мы готовы', run: (s) => { s.household.kidPlans = 'ready'; return 'Планы на детей — «готовы». Теперь всё в руках судьбы.'; } },
        { label: 'Пока подождём', run: () => 'Вы решаете вернуться к этому разговору позже.' },
      ],
      lesson: 'Ребёнок — одно из самых важных и дорогих решений в жизни. Финансовая подготовка заранее (подушка, отсутствие дорогих долгов) делает первые годы намного спокойнее. Доход семьи в декрет обычно падает, а расходы растут.',
    },
    {
      // приходит сразу после свадьбы в событии «Встреча» (g.queueNext), в пул случайных не попадает
      id: 'prenup', due: 0, family: 'full', slot: 5, icon: '📝', title: 'Брачный договор',
      init: (s, g) => ({ cost: g.r(CONFIG.family.marriage.prenupCost) }),
      text: (s, g, p) => 'Перед общей жизнью можно договориться о деньгах на бумаге. С брачным договором при разводе общее имущество делится по тому, сколько каждый заработал в браке, а без договора — пополам. ' +
        `Нотариус и юрист — ${money(p.cost)}. Разговор не самый романтичный, но честный.`,
      choices: (s, g, p) => [
        { label: `Подписать договор (${money(p.cost)})`, note: 'При разводе — по доле заработанного в браке', run: (s, g, p) => {
          g.pay(p.cost); s.partner.prenup = true; g.happy(CONFIG.family.marriage.prenupHappy);
          return 'Договор подписан. Неловкий вечер, зато правила понятны заранее.';
        } },
        { label: 'Без договора (как обычно)', note: 'При разводе — пополам', run: () => 'Без бумаг: всё нажитое в браке общее.' },
      ],
      lesson: 'Брачный договор — не про недоверие, а про ясные правила. Он защищает того, кто больше зарабатывает, но работает в обе стороны: если в браке больше зарабатывает партнёр, с договором при разводе тебе достанется меньше половины. Деньги до брака и наследство и так остаются личными.',
    },
    {
      // место 5, ставится семейным слотом: брак распался (бросок шанса развода); modal — окно даже с одним вариантом
      id: 'divorce', due: 0, modal: true, family: 'full', slot: 5, icon: '💔', title: 'Развод',
      text: (s, g) => {
        const qt = g.divorceQuote('keep');
        const M = CONFIG.family.marriage;
        let t = 'Ссоры стали частью каждого дня, и вы решаете разойтись. ';
        t += qt.common >= 0 ? `Нажитое в браке — ${money(qt.common)}` : `Общих долгов, нажитых в браке, — ${money(-qt.common)}`;
        if (qt.personal > 0) t += `, а личное (то, что было до брака, и наследство) — ${money(qt.personal)}, оно не делится`;
        t += '. ' + (qt.prenup ? `По брачному договору партнёру достаётся ${pct(qt.q, 0)} общего.` : 'Договора нет: общее делится пополам.');
        t += ` Юрист и переезд — ${money(g.r(M.lawyer))}. С этого года доход партнёра больше не входит в бюджет.`;
        if (qt.commonHome) t += ' Что делать с общей квартирой?';
        return t;
      },
      choices: (s, g) => {
        const sell = g.divorceQuote('sell'), keep = g.divorceQuote('keep'), give = g.divorceQuote('give');
        const part = (x) => (x.share > 0 ? `партнёру ${money(x.share)}` : 'партнёр берёт на себя часть долгов');
        if (!keep.commonHome) return [
          { label: 'Разделить имущество', note: keep.T >= 0 ? `Партнёру ${money(keep.T)}` : `Партнёр берёт на себя ${money(-keep.T)} общих долгов`, run: (s, g) => divorceResult(g.divorce('none')) },
        ];
        return [
          { label: 'Продать и поделить', note: `Минус 3% на сделку, ипотека гасится, дальше аренда; ${part(sell)}`, run: (s, g) => divorceResult(g.divorce('sell')) },
          { label: 'Оставить квартиру себе', note: keep.T > 0 ? `Доля партнёра ${money(keep.T)} деньгами, если не хватит — кредитом; ипотека на тебе` : 'Ипотека целиком на тебе', run: (s, g) => divorceResult(g.divorce('keep')) },
          { label: 'Оставить квартиру партнёру', note: give.T >= 0 ? `Квартира с ипотекой — в счёт доли; доплатить ${money(give.T)}; дальше аренда` : `Квартира с ипотекой — в счёт доли; партнёр доплачивает ${money(-give.T)}; дальше аренда`, run: (s, g) => divorceResult(g.divorce('give')) },
        ];
      },
      lesson: 'Развод — один из самых тяжёлых финансовых ударов: делится капитал, пропадает второй доход, а расходы на детей остаются. Подушка безопасности особенно важна, когда есть иждивенцы. Дорогие долги — частая причина ссор: деньги не решают, будет ли брак счастливым, но долги и безденежье делают его труднее.',
    },
    {
      // место 5, сразу после развода: хотя бы один ребёнок по правилу опеки остаётся с бывшим партнёром
      id: 'custody', due: 0, family: 'full', slot: 5, icon: '⚖️', title: 'Опека',
      init: (s, g) => ({ kids: g.custodyKids(), cost: g.r(CONFIG.family.marriage.court) }),
      text: (s, g, p) => {
        const many = p.kids.length > 1;
        return `${many ? `Дети (${p.kids.length})` : 'Ребёнок'} по соглашению ${many ? 'остаются' : 'остаётся'} жить с бывшим партнёром: так решили по тому, кто был рядом в первые годы. ` +
          `Ты будешь видеться по выходным и платить алименты — 25–50% зарплаты, пока ${many ? 'детям' : 'ребёнку'} не исполнится 18. ` +
          `Можно оспорить в суде: это ${money(p.cost)}, а шанс выиграть — около ${pct(CONFIG.family.marriage.courtChance, 0)} по каждому ребёнку, без гарантии.`;
      },
      choices: (s, g, p) => [
        { label: 'Согласиться (как обычно)', note: 'Видеться по выходным и платить алименты', run: () => 'Тяжёлое решение, но без суда. Алименты появятся в бюджете отдельной строкой.' },
        { label: `Оспорить в суде (${money(p.cost)})`, note: 'Шанс по каждому ребёнку, деньги не вернутся', run: (s, g, p) => {
          const won = g.court(p.kids, p.cost);
          if (won === 0) return `Суд оставил решение в силе. ${money(p.cost)} потрачено, алименты остаются.`;
          if (won === p.kids.length) return p.kids.length > 1 ? 'Суд решил, что дети будут жить с тобой.' : 'Суд решил, что ребёнок будет жить с тобой.';
          return `Суд решил по-разному: часть детей будет жить с тобой (${won} из ${p.kids.length}).`;
        } },
      ],
      lesson: 'Суд — дорогой и непредсказуемый способ решать семейные споры. Алименты — это не наказание, а участие в расходах на ребёнка: обычно четверть зарплаты на одного и до половины на троих. Ребёнок, который живёт с другим родителем, всё равно остаётся твоим, но расходы и радость от него распределяются иначе.',
    },
    {
      // место 5: смерть партнёра (внезапная — бросок семейного слота, от болезни — g.queueNext из «Тяжёлого диагноза»);
      // modal — окно даже с одним вариантом; вдовство (g.widow) — при решении
      id: 'loss', due: 0, modal: true, family: 'full', slot: 5, icon: '🕯️', title: 'Утрата',
      text: (s, g) => HEALTH_TEXT.lossText(g.lossQuote()),
      choices: (s, g) => {
        const q = g.lossQuote();
        if (q.payout > 0 && q.mortgage > 0) return [
          { label: 'Погасить ипотеку выплатой', note: `Досрочно ${money(Math.min(q.payout, q.mortgage))}`, run: (s, g, p) => HEALTH_TEXT.lossResult(g.widow(p.cause, true)) },
          { label: 'Оставить деньги на вкладе', note: 'Запас на годы вперёд', run: (s, g, p) => HEALTH_TEXT.lossResult(g.widow(p.cause, false)) },
        ];
        return [{ label: 'Понятно', run: (s, g, p) => HEALTH_TEXT.lossResult(g.widow(p.cause, false)) }];
      },
      lesson: 'Утрату не застраховать. Страховка жизни защищает другое — бюджет семьи, когда один доход пропадает навсегда. Она стоит недорого, пока вы молоды, и важнее всего, когда есть дети и ипотека. Подушка безопасности помогает пережить первый, самый тяжёлый год.',
    },
    {
      // место 5, сразу после «Утраты»: малыш 0–2 лет, с которым сидел партнёр (p.kids — номера детей)
      id: 'soloCare', due: 0, family: 'full', slot: 5, icon: '🍼', title: 'Кто сидит с малышом',
      text: (s, g, p) => `С ${p.kids.length > 1 ? 'малышами' : 'малышом'} сидел партнёр. Теперь нужно решить, кто будет рядом до трёх лет.`,
      choices: (s, g) => [
        { label: 'Сижу я', note: 'Твой доход: 30–60% до трёх лет ребёнка, карьера на паузе', run: (s, g, p) => { g.setSitter(p.kids, 'self'); return 'Ты остаёшься дома с малышом. Доход меньше, зато вы вместе.'; } },
        { label: `Няня (${money(g.r(CONFIG.family.care.nanny.nanny))} в год)`, note: 'Ты работаешь полностью, а няне платишь до трёх лет ребёнка', run: (s, g, p) => { g.setSitter(p.kids, 'nanny'); return 'С малышом сидит няня. Доход сохраняется, но это заметная строка расходов.'; } },
        ...(g.grandma() ? [{ label: CONFIG.family.care.grandma.name, note: PARENTS_TEXT.grandmaNote, run: (s, g, p) => { g.setSitter(p.kids, 'grandma'); return PARENTS_TEXT.grandmaResult; } }] : []),
      ],
      lesson: 'Когда взрослый в семье один, время становится самым дефицитным ресурсом. Ребёнок до трёх лет требует либо твоего времени (и потерянного дохода), либо денег на няню. Подушка и страховка жизни дают возможность выбирать, а не соглашаться на то, что получится.',
    },
    {
      // место 5: тяжёлая болезнь игрока или партнёра (бросок семейного слота); p.who и p.cost фиксируются при выпадении
      id: 'diagnosis', due: 0, family: 'full', slot: 5, icon: '🏥', title: 'Тяжёлый диагноз',
      init: (s, g, q) => ({ who: q.who, cost: g.r(CONFIG.family.health.cost[0] + CONFIG.family.health.cost[1] * g.rand()) }),
      text: (s, g, p) => HEALTH_TEXT.diagnosisText(p, s.insurance, Math.round(p.cost * (1 - CONFIG.insuranceCover))),
      choices: (s, g, p) => {
        const dms = Math.round(p.cost * (1 - g.C.insuranceCover));
        const free = { label: 'Бесплатная медицина', note: HEALTH_TEXT.freeNote(g.freeEmp()), run: (s, g, p) => HEALTH_TEXT.treatResult(p, g.treat(p, 'free')) };
        return s.insurance ? [
          { label: `Лечиться по ДМС (доплата ${money(dms)})`, note: 'Шанс выздороветь выше; в этот год занятость 80%', run: (s, g, p) => HEALTH_TEXT.treatResult(p, g.treat(p, 'dms')) },
          free,
        ] : [
          { label: `Платная клиника (${money(p.cost)})`, note: 'Шанс выздороветь выше; в этот год занятость 80%', run: (s, g, p) => HEALTH_TEXT.treatResult(p, g.treat(p, 'paid')) },
          free,
        ];
      },
      lesson: 'Тяжёлая болезнь — тот случай, ради которого существуют подушка и страховки. Платное лечение повышает шанс выздороветь, но не гарантирует его: деньги покупают шанс, а не результат. Без подушки лечение уходит в долги, а инвалидность снижает доход навсегда. На этот случай страховка жизни выплачивает годовую зарплату того, кто болел.',
    },

    // ---------- Родители в режиме 'full' (места 5–6) ----------
    {
      // место 5: шаг «здоровы → нужна помощь» у бедных и средних родителей; шаг и уровень помощи — при ответе
      id: 'parentsHelp', due: 2, family: 'full', slot: 5, icon: '👵', title: 'Родителям нужна помощь',
      text: (s, g) => PARENTS_TEXT.helpText(g.parentSum(CONFIG.family.parents.help.some.amount), g.parentSum(CONFIG.family.parents.help.much.amount)),
      choices: (s, g) => {
        const H = CONFIG.family.parents.help;
        return [
          { label: `Помогать каждый месяц (${money(g.parentSum(H.some.amount))} в год)`, note: 'Шанс, что понадобится уход, чуть ниже', run: (s, g) => { g.parentsHelp('some'); g.happy(2); return PARENTS_TEXT.helpResult.some; } },
          { label: `Помогать щедро (${money(g.parentSum(H.much.amount))} в год)`, note: 'В 2,5 раза дороже, а шанс лишь немного лучше', run: (s, g) => { g.parentsHelp('much'); g.happy(3); return PARENTS_TEXT.helpResult.much; } },
          { label: 'Помогать, когда попросят (как обычно)', note: 'Без регулярной статьи в бюджете', run: (s, g) => { g.parentsHelp('none'); return PARENTS_TEXT.helpResult.none; } },
        ];
      },
      lesson: 'Родители сначала ресурс, потом забота. Регулярная помощь немного продлевает годы, когда родители справляются сами, но деньги покупают шанс, а не здоровье: щедрая помощь стоит намного дороже и почти не лучше обычной. Уровень помощи можно поменять на экране «Домохозяйство».',
    },
    {
      // место 5: шаг «нужна помощь → нужен уход»; sibling — помощь брата или сестры (один rand при выпадении)
      id: 'parentsCare', due: 2, family: 'full', slot: 5, icon: '🩺', title: 'Родителям нужен уход',
      init: (s, g) => ({ sibling: g.rand() < CONFIG.family.parents.sibling.chance }),
      text: (s, g, p) => {
        const P = CONFIG.family.parents, k = p.sibling ? P.sibling.cost : 1;
        return PARENTS_TEXT.careText(g.parentSum(P.cost.nurse * k), g.parentSum(P.cost.home * k), p.sibling, !s.parents.near);
      },
      choices: (s, g, p) => {
        const P = CONFIG.family.parents, k = p.sibling ? P.sibling.cost : 1;
        const far = !s.parents.near;
        const c = p.sibling ? P.sibling : P.selfCare;
        const own = (who) => far ? PARENTS_TEXT.farOption : `${who === 'self' ? 'Твоя' : 'Партнёра'} занятость ${Math.round(c.emp * 100)}%, карьера медленнее, стресс для брака`;
        const list = [
          { label: `Сиделка (${money(g.parentSum(P.cost.nurse * k))} в год)`, note: 'Дорого, зато работа не страдает', run: (s, g, p) => { g.parentsCare('nurse', p.sibling); return PARENTS_TEXT.careResult.nurse; } },
          { label: `Пансионат (${money(g.parentSum(P.cost.home * k))} в год)`, note: 'Дешевле сиделки, но на душе тяжело', run: (s, g, p) => { g.parentsCare('home', p.sibling); return PARENTS_TEXT.careResult.home; } },
          { label: 'Ухаживаю я', note: own('self'), disabled: far, run: (s, g, p) => { g.parentsCare('self', p.sibling); return PARENTS_TEXT.careResult.self; } },
        ];
        if (s.partner) list.push({ label: 'Ухаживает партнёр', note: own('partner'), disabled: far, run: (s, g, p) => { g.parentsCare('partner', p.sibling); return PARENTS_TEXT.careResult.partner; } });
        return list;
      },
      lesson: 'Уход за пожилыми родителями — тот же выбор, что с малышом: время или деньги. Сиделка стоит дорого, уход своими силами стоит карьеры, дохода и сил семьи. Обычно это случается в 45–55 лет — как раз когда дети учатся, а копить на свою пенсию уже пора всерьёз.',
    },
    {
      // место 5: всплеск у бедных и средних родителей, пока нужна помощь или уход (как parents v1)
      id: 'parentsAsk', due: 1, family: 'full', slot: 5, icon: '💊', title: 'Родителям нужны деньги',
      init: (s, g) => ({ amount: g.parentSum(CONFIG.family.parents.ask.amount) }),
      text: (s, g, p) => `Родителям нужны деньги: лекарства, обследование или срочный ремонт. Не хватает ${money(p.amount)}.`,
      choices: () => [
        { label: 'Помочь полностью', run: (s, g, p) => { g.pay(p.amount); g.parentSpent(p.amount); g.happy(3); return 'Родители очень благодарны.'; } },
        { label: 'Помочь частично', run: (s, g, p) => { const x = Math.round(p.amount / 2); g.pay(x); g.parentSpent(x); g.happy(1); return 'Остальное родители нашли сами.'; } },
        { label: 'Не могу сейчас', run: (s, g) => { g.happy(-5); return 'Тяжёлый разговор. Осадок остался.'; } },
      ],
      lesson: 'Пожилым родителям помощь нужна не только регулярно, но и внезапно. Подушка безопасности позволяет помочь, не влезая в долги.',
    },
    {
      // место 5: шаг «родителей не стало» (из ухода или сразу); modal — окно даже с одним вариантом
      id: 'parentsLoss', due: 0, modal: true, family: 'full', slot: 5, icon: '🕯️', title: 'Родителей не стало',
      init: (s, g) => ({ funeral: g.r(CONFIG.family.parents.funeral), inherit: g.r(CONFIG.family.parents.inherit[s.parents.wealth] || 0) }),
      text: (s, g, p) => PARENTS_TEXT.lossText(p),
      choices: () => [
        { label: 'Понятно', run: (s, g, p) => { g.parentsGone(p); return PARENTS_TEXT.lossResult(p); } },
      ],
      lesson: 'Утрату родителей не измерить деньгами. Но у неё есть и финансовая сторона: похороны, а иногда наследство. Наследство от родителей остаётся личным и при разводе не делится. Хорошая привычка — не принимать крупных решений о нём в первые месяцы.',
    },
    {
      // место 6: обеспеченные родители помогают с первым взносом (один раз за партию)
      id: 'parentsGift', due: 3, once: true, family: 'full', slot: 6, icon: '🔑', title: 'Родители помогут со взносом',
      cond: (s) => !s.home,
      init: (s, g) => ({ amount: Math.round(g.homePrice() * CONFIG.minDown / 1000) * 1000 }),
      text: (s, g, p) => `Родители предлагают помочь с первым взносом за квартиру: ${money(p.amount)} — пятая часть её цены. Это подарок, а не долг, и он останется твоим личным.`,
      choices: () => [
        { label: 'Принять помощь', note: 'Деньги на счёт, квартиру можно купить в «Крупных решениях»', run: (s, g, p) => { g.gain(p.amount); g.addPersonal(p.amount); s.parents.gift = true; g.happy(3); return `${money(p.amount)} на счёте. Самое время присмотреть квартиру.`; } },
        { label: 'Отказаться, спасибо', run: (s) => { s.parents.gift = true; return 'Родители не настаивают. Копить на квартиру своими силами — тоже решение.'; } },
      ],
      lesson: 'Помощь родителей с первым взносом — огромная фора: она экономит годы накоплений и аренды. Но квартира в ипотеке — всё равно долг на 20 лет, и решать, когда её покупать, лучше по своему бюджету, а не по подарку.',
    },
    {
      // место 6: эпизод с родителями партнёра; kind — 'baby' (помощь с общим малышом, уведомление) или 'ask' (просьба)
      id: 'inLaws', due: 2, family: 'full', slot: 6, icon: '👫', title: 'Родители партнёра',
      cond: (s) => !!s.partner,
      init: (s, g) => ({ kind: g.sharedBaby() ? 'baby' : 'ask', amount: g.r(CONFIG.family.parents.inLaws.amount) }),
      text: (s, g, p) => p.kind === 'baby'
        ? `Родители партнёра хотят помочь с малышом и дарят ${money(p.amount)}.`
        : `Родители партнёра просят о помощи: им не хватает ${money(p.amount)} на ремонт.`,
      choices: (s, g, p) => p.kind === 'baby' ? [
        { label: 'Спасибо!', run: (s, g, p) => { g.gain(p.amount); g.happy(2); return `${money(p.amount)} на счёте — помощь от родителей партнёра.`; } },
      ] : [
        { label: 'Помочь', run: (s, g, p) => { g.pay(p.amount); g.parentSpent(p.amount); g.happy(2); return 'Родители партнёра очень благодарны.'; } },
        { label: 'Помочь частично', run: (s, g, p) => { const x = Math.round(p.amount / 2); g.pay(x); g.parentSpent(x); return 'Остальное они нашли сами.'; } },
        { label: 'Отказать', note: 'Партнёру будет обидно', run: (s, g) => { const L = CONFIG.family.parents.inLaws; g.happy(L.refuseHappy); g.bondHit(L.refuseBond); return 'Неловкий разговор. Вслух никто ничего не говорит, но партнёру обидно.'; } },
      ],
      lesson: 'В браке родителей становится вдвое больше, и вместе с поддержкой приходят обязательства. О помощи родителям с обеих сторон лучше договориться заранее: сколько и из какого бюджета.',
    },
  ];

  // Свадьба в событии «Встреча»: плата, новый брак (зарплата и крепость из параметров), подарки родителей, затем «Брачный договор».
  // Подарок своих родителей — после слепка личной доли и в неё (g.addPersonal), подарок родителей партнёра — общий.
  // Возвращает текст о подарках (или '').
  function wedding(s, g, p, cost, happy) {
    g.pay(g.r(cost));
    g.wed(p.salary, p.bond);
    s.household.suitor = null;
    g.happy(happy);
    const own = g.parentsAlive() ? g.r(CONFIG.family.parents.weddingGift[s.parents.wealth] || 0) : 0;
    if (own > 0) { g.gain(own); g.addPersonal(own); }
    const theirs = p.inLawGift || 0;
    if (theirs > 0) g.gain(theirs);
    g.queueNext('prenup');
    return PARENTS_TEXT.giftText(own, theirs);
  }
  // Итог события «Развод»: r — сводка движка { T, share, loss, loan, lawyer, mode }
  function divorceResult(r) {
    let t = r.share > 0 ? `При разделе партнёру ушло ${money(r.share)}.` : 'Часть общих долгов партнёр берёт на себя.';
    if (r.T < 0) t += ` Ты получаешь ${money(-r.T)}.`;
    if (r.loss > 0) t += ` На продаже квартиры потеряно ${money(r.loss)}.`;
    if (r.loan > 0) t += ` Денег не хватило: ${money(r.loan)} оформлено кредитом «${MARRIAGE_TEXT.payoutLoan}».`;
    return t + ` Юрист и переезд — ${money(r.lawyer)}. Дальше — жизнь на один доход.`;
  }

  // «Ребёнку» / «Второму ребёнку» — кому из детей пришла развилка (nom — «Ребёнок» / «Второй ребёнок»)
  function kidWho(s, i, nom) {
    if (s.kids.length < 2) return nom ? 'Ребёнок' : 'Ребёнку';
    const ord = nom ? ['Первый', 'Второй', 'Третий', 'Четвёртый', 'Пятый', 'Шестой'] : ['Первому', 'Второму', 'Третьему', 'Четвёртому', 'Пятому', 'Шестому'];
    return `${ord[i] || `${i + 1}-${nom ? 'й' : 'му'}`} ${nom ? 'ребёнок' : 'ребёнку'}`;
  }

  // ---------- Тексты итогов о детях (режим 'full') ----------
  const FAMILY_TEXT = {
    // f: { spent, early, earlyIndex, lost } — в ценах старта; endAge — возраст конца партии
    lesson(f, endAge) {
      let t = `За детей заплачено ${money(f.spent)} в ценах старта`;
      if (f.early > 0) t += `, из них ${money(f.early)} — пока тебе не было 30. Эти ${money(f.early)}, вложенные в индекс акций, к ${endAge} годам стали бы ${money(f.earlyIndex)}`;
      t += '.';
      if (f.lost > 0) t += ` Ещё ${money(f.lost)} дохода семья недополучила в декрете.`;
      return t + ' Дети — главная статья расходов в жизни, и дороже всего обходятся деньги, потраченные рано: у них больше всего времени на сложный процент.';
    },
    // судьба одного ребёнка: k — объект ребёнка, age — возраст в конце партии
    fate(k, age) {
      const F = CONFIG.family;
      const head = `${age} ${yearsWord(age)}`;
      if (age < 3) return `${head}, ещё малыш`;
      if (age < 7) return `${head}, ещё дошкольник`;
      if (age < 18) return `${head}, ещё школьник`;
      const uni = { budget: 'бюджетное место в вузе', paid: 'платный вуз', none: 'без вуза' }[k.uni || 'none'];
      if (!k.outcome) return `${head}, ${uni}, ${k.uni === 'budget' || k.uni === 'paid' ? 'ещё учится' : 'ещё ищет своё дело'}`;
      if (k.outcome === 'own') return `${head}, ${uni}, к 22 годам стоит на ногах`;
      return `${head}, ${uni}, ${age > F.help.untilAge ? 'до 30 лет нужна была помощь семьи' : 'до 30 лет нужна помощь семьи'}`;
    },
    fates(list) {
      if (list.length === 1) return `Ребёнок: ${list[0]}.`;
      const ord = ['Первый', 'Второй', 'Третий', 'Четвёртый', 'Пятый', 'Шестой'];
      return 'Дети: ' + list.map((x, i) => `${(ord[i] || `${i + 1}-й`).toLowerCase()} — ${x}`).join('; ') + '.';
    },
  };

  // ---------- Экран «Домохозяйство» (режим 'full') ----------
  // Подписи строк и пометки; без рода игрока и партнёра
  const HOUSEHOLD_TEXT = {
    title: 'Домохозяйство',
    more: 'Подробнее',
    close: 'Закрыть',
    alone: 'Без партнёра',
    couple: 'Вы вдвоём',
    kidsCount: (n) => `дети: ${n}`,
    incomeH: 'Доход семьи',
    spendH: 'Куда уходят деньги',
    left: 'Остаётся',
    perMonth: 'в месяц',
    spendToggle: 'Траты на детей',
    plansToggle: 'Планы на детей',
    rows: {
      self: 'Ты', partner: 'Партнёр', extra: 'Возврат долга',
      living: 'Мы (быт)', housing: 'Жильё', kids: 'Дети', car: 'Машина', insurance: 'ДМС', loans: 'Кредиты',
      nanny: 'Няня',
    },
    notes: {
      leave: 'в декрете', partTime: 'неполный день',
      rent: 'аренда', home: 'своя квартира', homeMortgage: 'квартира и ипотека',
      loans: 'без ипотеки',
    },
    kid: (age) => `Ребёнок, ${age} ${yearsWord(age)}`,
    // подсказка советника: share — доля расходов на детей в доходе семьи
    advice: (share) => `На детей уходит ${pct(share, 0)} дохода семьи. Это нормально, но проверь ручку «Траты на детей» на экране «Домохозяйство»: «всё лучшее» почти не лучше «хорошо», а стоит намного дороже.`,
  };

  // ---------- Брак (режим 'full') ----------
  // Тексты без рода игрока и партнёра: у партнёра нет глаголов прошедшего времени
  const MARRIAGE_TEXT = {
    mood: { calm: 'спокойно', quarrels: 'бывают ссоры', tense: 'напряжённо' },
    moodH: 'В семье',
    // запись журнала при смене состояния брака
    moodLog: {
      calm: 'В семье снова спокойно: трудный период позади.',
      quarrels: 'В семье всё чаще ссоры: быт и деньги дают о себе знать.',
      tense: 'В семье стало напряжённо: ссоры почти каждую неделю.',
    },
    alimony: 'Алименты',
    payoutLoan: 'Выплата доли партнёру',
    apart: (n) => `${n === 1 ? 'живёт' : 'живут'} с другим родителем: ${n}`,
    apartH: 'Дети',
    // урок итогов: divorces — [{ age, cost }], paid / got — алименты за партию; всё в ценах старта
    lesson(divorces, paid, got) {
      const one = (d) => `Развод в ${d.age} ${yearsWord(d.age)} стоил ${money(d.cost)} в ценах старта`;
      let t = divorces.map(one).join('. ') + ': доля имущества, ушедшая при разделе, потери на продаже квартиры, юрист, переезд и суд.';
      if (paid > 0) t += ` Уплачено алиментов за партию — ${money(paid)}.`;
      if (got > 0) t += ` Получено алиментов за партию — ${money(got)}.`;
      return t + ' Развод — один из самых тяжёлых финансовых ударов: делится капитал, пропадает второй доход, а расходы на детей остаются. Поэтому подушка особенно важна, когда есть иждивенцы.';
    },
  };

  // ---------- Здоровье и утрата (режим 'full') ----------
  // Тексты бережные, без натурализма и без рода игрока и партнёра; «партнёра не стало», без причин и подробностей
  const HEALTH_TEXT = {
    lifeH: 'Страховка жизни',
    lifeDesc: (x) => `${money(x)} в год. Если партнёра не станет — 3 годовых дохода партнёра, при инвалидности — годовой доход того, кто болел. На шансы не влияет.`,
    lifeOn: 'Страховка жизни оформлена', lifeOff: 'Страховка жизни отключена',
    rows: { life: 'Страховка жизни', borrower: 'Страховка заёмщика' },
    notes: { disabled: 'инвалидность', borrower: ', страховка заёмщика' },
    // подпись варианта бесплатной медицины: занятость того, кто болеет, по стране
    freeNote: (emp) => `Без платы, но в этот год занятость ${Math.round(emp * 100)}%, а шанс выздороветь ниже`,
    advice: 'С тобой живут дети, а страховки жизни нет. От судьбы не застраховаться, а бюджет семьи — можно: если один доход пропадёт, страховка заменит его на несколько лет.',
    // p — параметры события { who, cost }; dms — доплата по ДМС
    diagnosisText(p, insured, dms) {
      const who = p.who === 'self' ? 'Обследование показывает у тебя тяжёлую болезнь.' : 'Обследование показывает у партнёра тяжёлую болезнь.';
      return `${who} Лечение займёт большую часть года. В хорошей платной клинике оно стоит ${money(p.cost)}` +
        (insured ? `, по ДМС доплата — ${money(dms)}. ` : '. ') +
        'Бесплатная медицина ничего не стоит, но лечение дольше, а шанс полностью выздороветь ниже. Деньги покупают шанс, а не результат.';
    },
    // r — итог движка { pay, outcome, salary0, salary, payout }
    treatResult(p, r) {
      const self = p.who === 'self';
      let t = r.pay > 0 ? `Лечение обошлось в ${money(r.pay)}. ` : 'Лечение бесплатное, но долгое. ';
      if (r.outcome === 'recover') t += self ? 'Оно помогло: болезнь отступила.' : 'Оно помогло: болезнь у партнёра отступила.';
      else if (r.outcome === 'disabled') {
        t += 'Болезнь отступила не до конца: остаётся инвалидность.';
        if (r.salary !== r.salary0) t += ` ${self ? 'Твоя зарплата' : 'Зарплата партнёра'} теперь ${money(r.salary)} в год вместо ${money(r.salary0)}.`;
        if (r.payout > 0) t += ` Страховка жизни выплатила ${money(r.payout)} — деньги на вкладе.`;
      } else t += 'Оно не помогло.';
      return t;
    },
    // q — lossQuote движка { salary, payout, borrower, mortgage, pension, kids, funeral }
    lossText(q) {
      let t = `Партнёра не стало. Рядом остаются близкие, но жизнь меняется, и деньги тоже. Доход партнёра — ${money(q.salary)} в год — больше не входит в бюджет.`;
      t += q.payout > 0 ? ` Страховка жизни выплачивает ${money(q.payout)}.` : ' Страховки жизни не было, выплаты нет.';
      if (q.borrower > 0) t += ` Страховка заёмщика гасит ипотеку — ${money(q.borrower)}.`;
      if (q.kids > 0) t += ` На ${q.kids > 1 ? `детей (${q.kids})` : 'ребёнка'} назначена пенсия по потере кормильца — ${money(q.pension)} в год до 18 лет.`;
      t += ` Похороны — ${money(q.funeral)}.`;
      if (q.payout > 0 && q.mortgage > 0) t += ` Остаток ипотеки — ${money(q.mortgage)}. Как распорядиться выплатой?`;
      return t;
    },
    lossResult(r) {
      let t = 'Дальше — жизнь на один доход.';
      if (r.repaid > 0) t += ` Из выплаты досрочно погашено ${money(r.repaid)} ипотеки.`;
      else if (r.payout > 0) t += ` Выплата ${money(r.payout)} лежит на вкладе.`;
      return t;
    },
    // урок итогов: ill — [{ age, who, outcome, cost, lost }], losses — [{ age, payout, mortgage, partnerSalary }]; в ценах старта
    lesson(ill, losses) {
      const OUT = { recover: 'выздоровление', disabled: 'инвалидность', death: 'партнёра не стало' };
      const parts = ill.map((x) => `Тяжёлая болезнь в ${x.age} ${yearsWord(x.age)} (${x.who === 'self' ? 'у тебя' : 'у партнёра'}, исход — ${OUT[x.outcome]}): лечение и потерянный доход — ${money(x.cost + x.lost)} в ценах старта`);
      losses.forEach((x) => {
        let t = `Партнёра не стало, когда тебе было ${x.age}: `;
        t += x.payout > 0 ? `страховка жизни выплатила ${money(x.payout)}` : `страховки жизни не было, и семья потеряла ${money(x.partnerSalary)} дохода в год`;
        if (x.mortgage > 0) t += `, страховка заёмщика погасила ипотеку на ${money(x.mortgage)}`;
        parts.push(t);
      });
      return parts.join('. ') + '. От судьбы не застраховаться, а бюджет семьи от её последствий — можно: подушка и страховка жизни превращают удар в трудный год, а не в долги на десятилетия.';
    },
  };

  // ---------- Родители (режим 'full') ----------
  // Тексты бережные, без натурализма и без рода игрока и партнёра; «родителей не стало», без подробностей
  const PARENTS_TEXT = {
    rowH: 'Родители',
    helpH: 'Помощь родителям',
    // шаг здоровья в карточке и на экране
    state: { well: 'здоровы', help: 'нужна помощь', care: 'нужен уход' },
    head: (state) => ({ well: 'родители здоровы', help: 'родителям нужна помощь', care: 'родителям нужен уход' }[state]),
    careName: { nurse: 'сиделка', home: 'пансионат', self: 'ухаживаешь ты', partner: 'ухаживает партнёр' },
    sibling: 'брат или сестра помогает',
    far: 'в другом городе',
    notes: { parentCare: 'уход за родителями' },
    farNote: 'Родители останутся в другом городе: ни бабушки для малыша, ни ухода своими силами',
    farOption: 'Недоступно: родители в другом городе',
    grandmaNote: 'Бесплатно, оба работаете полностью, пока родители здоровы и рядом',
    grandmaResult: 'С малышом сидят бабушка и дедушка. Работа не страдает, а у ребёнка любящие люди рядом.',
    grandmaLog: 'Родителям самим теперь нужна помощь: с малышом дальше сидит няня.',
    grandmaGoneLog: 'Бабушки и дедушки больше нет рядом: с малышом дальше сидит няня.',
    grandmaFarLog: 'Родители остались в другом городе: с малышом дальше сидит няня.',
    richLog: 'Родители постарели, но справляются сами: денег у них хватает.',
    // обеспеченным родителям на шаге «нужна помощь» переключателя нет
    noHelp: 'помощь не нужна',
    noHelpFail: 'Родители справляются сами: помощь не нужна',
    partnerGoneLog: 'За родителями больше некому ухаживать дома: теперь с ними сиделка.',
    moveLog: 'Родители остались в другом городе: теперь за ними ухаживает сиделка.',
    helpText: (some, much) => 'Родители заметно постарели: сил меньше, а пенсии хватает не на всё. Им нужна регулярная помощь. ' +
      `Помогать каждый месяц — ${money(some)} в год, щедро — ${money(much)} в год. Можно помогать только тогда, когда попросят.`,
    helpResult: {
      some: 'Ты помогаешь родителям каждый месяц. Уровень помощи можно поменять на экране «Домохозяйство».',
      much: 'Ты щедро помогаешь родителям. Уровень помощи можно поменять на экране «Домохозяйство».',
      none: 'Регулярной помощи нет: ты помогаешь, когда родители попросят. Это можно поменять на экране «Домохозяйство».',
    },
    careText(nurse, home, sibling, far) {
      let t = 'Родителям теперь нужен постоянный уход. ';
      if (sibling) t += 'Брат или сестра берёт часть ухода на себя, поэтому всё обойдётся вдвое дешевле. ';
      t += `Сиделка — ${money(nurse)} в год, пансионат — ${money(home)} в год: дешевле, но на душе тяжело. `;
      t += far ? 'Родители живут в другом городе, поэтому ухаживать своими силами не получится.'
        : 'Можно ухаживать своими силами: денег не нужно, но работать получится меньше, а карьера замедлится.';
      return t;
    },
    careResult: {
      nurse: 'К родителям приходит сиделка. Это заметная строка расходов, зато работа не страдает.',
      home: 'Родители переезжают в пансионат. Там о них заботятся, но навещать их тяжело.',
      self: 'Ты ухаживаешь за родителями своими силами. Работать получается меньше, но родители рядом.',
      partner: 'Партнёр берёт уход за родителями на себя. Доход семьи ниже, и это непросто для брака.',
    },
    // p — параметры события { funeral, inherit } в текущих ценах
    lossText(p) {
      let t = 'Родителей не стало. Это тяжёлая утрата, и сейчас важнее всего близкие рядом. ';
      t += `Похороны — ${money(p.funeral)}.`;
      t += p.inherit > 0 ? ` Родители оставили наследство — ${money(p.inherit)}. Оно остаётся твоим личным.` : ' Наследства нет.';
      return t;
    },
    lossResult: (p) => (p.inherit > 0 ? `Похороны оплачены, наследство ${money(p.inherit)} на счёте.` : 'Похороны оплачены.'),
    // подарки на свадьбу (текущие цены): own — своих родителей, theirs — родителей партнёра
    giftText(own, theirs) {
      const parts = [];
      if (own > 0) parts.push(`твои родители — ${money(own)} (это твоё личное)`);
      if (theirs > 0) parts.push(`родители партнёра — ${money(theirs)}`);
      return parts.length ? ` Подарки на свадьбу: ${parts.join(', ')}.` : '';
    },
    // урок итогов (в ценах старта): spent — на родителей за партию, lost — доход, потерянный в уходе своими силами,
    // sandParents / sandKids — на родителей и на детей в 45–55 лет, inherit — наследство, care — был ли уход
    lesson(f) {
      const parts = [];
      const what = f.care ? 'помощь, уход, внезапные траты и похороны' : f.peak === 'well' ? 'похороны' : 'помощь, внезапные траты и похороны';
      if (f.spent > 0) parts.push(`На родителей за партию ушло ${money(f.spent)} в ценах старта (${what})`);
      if (f.lost > 0) parts.push(`ещё ${money(f.lost)} дохода семья недополучила, пока ухаживала за родителями своими силами`);
      if (f.sandParents > 0 || f.sandKids > 0) parts.push(`в 45–55 лет на родителей ушло ${money(f.sandParents)}, а на детей — ${money(f.sandKids)}`);
      if (f.inherit > 0) parts.push(`наследство от родителей — ${money(f.inherit)}`);
      let t = parts.join('; ');
      t = t ? t[0].toUpperCase() + t.slice(1) + '. ' : '';
      return t + 'Поколение-сэндвич платит сразу за детей и за родителей — как раз в годы, когда пора копить на свою пенсию. Подушка и сбережения, начатые рано, делают эти годы спокойнее.';
    },
  };

  // ---------- Словарь ----------
  const GLOSSARY = [
    { id: 'inflation', term: 'Инфляция', text: 'Рост цен. Если инфляция 6%, через год на те же деньги можно купить на 6% меньше. Деньги «под матрасом» каждый год теряют ценность.' },
    { id: 'real', term: 'Реальные и номинальные деньги', text: 'Номинальные — сколько рублей. Реальные — сколько на них можно купить. В игре «реальный капитал» пересчитан в цены начала игры, чтобы честно сравнивать годы.' },
    { id: 'keyRate', term: 'Ключевая ставка', text: 'Ставка центробанка. От неё зависят проценты по вкладам и кредитам. Когда инфляция высокая, ЦБ поднимает ставку: кредиты дорожают, вклады становятся выгоднее.' },
    { id: 'deposit', term: 'Вклад', text: 'Деньги в банке под процент. Надёжно (вклады застрахованы до 1,4 млн ₽ в одном банке) и можно быстро снять. Но доходность обычно лишь немного выше инфляции.' },
    { id: 'stocks', term: 'Акции и индексный фонд', text: 'Акция — доля в компании. Индексный фонд — «корзина» из сотен компаний сразу. В долгую он в среднем растёт быстрее инфляции, но может сильно падать в отдельные годы.' },
    { id: 'cost', term: 'Цена покупки и прибыль', text: 'Цена покупки — сколько денег вложено в позицию. Прибыль — разница между тем, сколько позиция стоит сейчас, и ценой покупки. Если продать часть, цена покупки уменьшается на ту же долю (по средней цене). «За год» — что принёс рынок с прошлого хода: проценты, рост или падение акций и квартиры. Прибыль считается в рублях этого года, без поправки на инфляцию: реальный капитал — в карточке «Капитал».' },
    { id: 'fx', term: 'Валютный счёт и курс', text: 'Счёт в твёрдой валюте (в игре — условный доллар). Курс — сколько рублей стоит 1 $. Он растёт примерно на разницу между местной и мировой инфляцией, а при входе в кризис может подскочить на десятки процентов. Поэтому в стране с высокой инфляцией доллар защищает сбережения. Процентов на счёте нет: в стабильной стране, где инфляция низкая, а вклад приносит процент, доллар обычно проигрывает вкладу.' },
    { id: 'spread', term: 'Спред', text: 'Разница между курсом, по которому банк продаёт валюту, и курсом, по которому покупает. Это плата за каждый обмен: купить доллары и сразу продать — значит потерять спред (в игре 1–3% в зависимости от страны). Частые обмены «туда-обратно» съедают деньги.' },
    { id: 'fund', term: 'Фонд ликвидности', text: '«Умные наличные»: фонд, который вкладывает деньги в самые короткие и надёжные долги. Ставка — около ключевой (в игре ключевая − 0,75 п.п.), обычно выше, чем у вклада до востребования, а забрать деньги можно в любой момент без потерь. Хорошее место для подушки безопасности.' },
    { id: 'termDeposit', term: 'Срочный вклад', text: 'Вклад на срок (в игре 1 или 3 года): ставка выше обычной и зафиксирована на весь срок, даже если ключевая ставка потом упадёт. Цена — доступ к деньгам: если закрыть вклад досрочно, проценты текущего срока сгорают. В конце срока вклад продлевается по новой ставке или возвращается в наличные.' },
    { id: 'bonds', term: 'Облигации и процентный риск', text: 'Облигация — долг государства: каждый год приходит купон (фиксированный процент от номинала), а в конце срока возвращается номинал. Если ставки в стране выросли, новые облигации платят больше, и старые с низким купоном дешевеют; если ставки упали — дорожают. Это процентный риск, и он тем сильнее, чем длиннее срок. Поэтому длинные облигации выгодно покупать на пике ставок: купон зафиксирован надолго, а когда ставки снизятся, цена ещё и вырастет. Держать до погашения — номинал вернётся полностью.' },
    { id: 'tax', term: 'Налог на доход от вложений', text: 'В части стран государство берёт налог с дохода от вложений (в игре зарплата уже «на руки»). Проценты вклада и фонда, купоны облигаций и дивиденды компаний облагаются каждый год, проценты срочного вклада — в конце срока. Рост акций, валюты и цены облигаций облагается только при продаже: налог берётся с прибыли — выручки минус цена покупки проданной доли, а убыток продаж уменьшает прибыль продаж того же года. Льгота за долгое владение: если позиция в среднем держится 3 года и больше, налог с её прибыли меньше или его нет (зависит от страны). Средний год покупки считается по сумме покупок, поэтому докупка «молодит» позицию. Где льгота полная, убыток долгой позиции тоже не учитывается и прибыль коротких продаж не уменьшает. Налог списывается в конце года. Чем реже перекладываешь, тем больше денег остаётся работать.' },
    { id: 'social', term: 'Госпенсия и пособия', text: 'Что государство даёт взамен налогов. Госпенсия — доля зарплаты на пенсии с потолком; пособие по безработице после сокращения — доля потерянной зарплаты за год; бесплатная медицина — лечение без платы, но с меньшим шансом выздороветь и долгим перерывом в работе. Там, где налоги высокие, социалка обычно щедрее. Где налоги низкие, подушку, страховку и пенсию приходится строить самому.' },
    { id: 'broker', term: 'Зарубежный брокер', text: 'Счёт у брокера в другой стране: деньги вложены в мировой индекс акций, который не зависит от того, что творится в экономике твоей страны. Доходность считается в долларах, а в рублях позиция растёт ещё и вместе с курсом — поэтому при слабой местной экономике мировой рынок защищает сбережения. Цена — комиссия перевода и спред валюты в обе стороны (в игре 1–3% комиссии, в зависимости от страны): частые переводы «туда-обратно» съедают доходность. Переводить брокеру стоит деньги на годы вперёд, а не на месяц-другой.' },
    { id: 'declaration', term: 'Декларация', text: 'Налог с дохода у зарубежного брокера местный банк не удерживает — его нужно задекларировать (в игре — автоматически, без решений). Дивиденды облагаются каждый год, хотя остаются в позиции; прибыль продаж — в год продажи, в рублях: выручка минус цена покупки, вместе с ростом курса и комиссиями. Льготы за долгое владение здесь нет, а убыток продаж у брокера уменьшает только прибыль продаж у брокера того же года. Налог по декларации списывается в конце года вместе с обычным налогом.' },
    { id: 'isolation', term: 'Изоляция', text: 'Режим, в котором страна на годы отрезана от мировых рынков. Переводы за рубеж закрыты, а деньги, которые уже лежат у зарубежного брокера, могут заморозить. Внутри страны инфляция высокая, ставки тоже высокие, рынок акций слабый, зарплаты почти не растут. В игре изоляция бывает только в Сырьевой стране, длится 4–10 лет и вырастает из валютного кризиса или стагфляции. Вывести деньги заранее можно только в спокойные годы.' },
    { id: 'freeze', term: 'Заморозка активов', text: 'Деньги за рубежом видны на счёте и меняются вместе с рынком и курсом, но пользоваться ими нельзя: ни продать, ни вывести, ни заплатить по счетам. В игре при входе страны в изоляцию примерно в половине случаев замораживается всё свободное у брокера: чаще на 2–6 лет, иногда навсегда — тогда в итоге партии эти деньги не считаются. Защита — не держать всё в одной чужой стране.' },
    { id: 'control', term: 'Валютный контроль', text: 'Правила, которыми государство в кризис удерживает деньги в стране: перевести деньги за рубеж нельзя, а вернуть домой можно. В игре — в Хронической стране в валютный кризис и гиперинфляцию: к брокеру вносить нельзя, выводить можно, заморозки нет. Уводить деньги за рубеж стоит заранее, в спокойные годы.' },
    { id: 'shares', term: 'Акции отдельных компаний', text: 'Доля в одной компании, а не во всём рынке. Доходность разбросана гораздо сильнее, чем у индекса: компания может вырасти вдвое или обанкротиться, и тогда её акции обнулятся. Отрасли по-разному переживают режимы экономики: сырьё выигрывает от падения рубля, банки страдают в кризис, ритейл и энергетика спокойнее в рецессию. Выбрать «лучшую» компанию заранее почти никому не удаётся, поэтому в среднем отдельные акции проигрывают индексу, а одна неудачная компания может уничтожить портфель.' },
    { id: 'signals', term: 'Тревожные сигналы', text: 'Признаки беды компании, которые видны за 1–2 года до банкротства: директор продаёт свои акции, компания переносит отчётность, понижают рейтинг её облигаций, аудитор отказывается подписать отчёт, банки требуют вернуть кредиты. При сигнале цена сразу падает. Часть сигналов — ложные тревоги у здоровых компаний: по тексту сигнала их не отличить. Внимательный инвестор успевает выйти, но иногда продаёт зря.' },
    { id: 'dividends', term: 'Дивиденды', text: 'Часть прибыли, которую компания платит акционерам деньгами, обычно раз в год. Дивиденды облагаются налогом каждый год, даже если акции не продаются. В год беды компания дивидендов не платит. Высокие дивиденды не гарантия надёжности: цена акций при этом может падать.' },
    { id: 'diversification', term: 'Диверсификация', text: '«Не клади все яйца в одну корзину». Чем больше разных активов, тем меньше вред от провала одного из них. Индексный фонд — уже диверсифицированный портфель.' },
    { id: 'compound', term: 'Сложный процент', text: 'Проценты начисляются и на проценты. 100 тыс под 7% в год через 10 лет станут ~197 тыс, через 30 лет ~761 тыс, через 40 лет ~1,5 млн. Время — главный ингредиент.' },
    { id: 'cushion', term: 'Подушка безопасности', text: 'Запас на 3–6 месяцев расходов на вкладе или счёте. Нужна на случай потери работы, болезни или поломки, чтобы не влезать в долги.' },
    { id: 'card', term: 'Кредитная карта', text: 'Удобна, если гасить долг в льготный период. Если нет — один из самых дорогих долгов (в игре ключевая ставка +20%). В игре нехватка денег автоматически уходит в кредитку.' },
    { id: 'annuity', term: 'Аннуитетный кредит', text: 'Кредит с одинаковым платежом каждый период. В начале большая часть платежа — проценты. Досрочное погашение уменьшает долг и общую переплату.' },
    { id: 'mortgage', term: 'Ипотека', text: 'Кредит на жильё под залог этого жилья. Долгий (10–30 лет) и большой. Переплата по процентам может быть больше стоимости самой квартиры.' },
    { id: 'netWorth', term: 'Чистый капитал', text: 'Всё, что у тебя есть (деньги, вклады, акции, квартира), минус все долги. Главная мера финансового благополучия, важнее зарплаты.' },
    { id: 'insurance', term: 'Страхование', text: 'Платишь небольшую сумму регулярно, а страховая берёт на себя крупный редкий ущерб. Имеет смысл для того, что трудно оплатить из своего кармана.' },
    { id: 'lifeInsurance', term: 'Страховка жизни', text: 'Регулярный взнос, за который страховая выплачивает крупную сумму при утрате кормильца или инвалидности. Судьбу она не меняет, но защищает бюджет семьи: когда есть дети и ипотека, а один доход держит другой, выплата на несколько лет заменяет пропавший доход. Чем моложе, тем дешевле взнос.' },
    { id: 'pyramid', term: 'Финансовая пирамида', text: 'Схема, где «доход» старым участникам платят из денег новых. Обещает высокую гарантированную доходность и неизбежно рушится.' },
    { id: 'lifestyle', term: 'Инфляция образа жизни', text: 'Когда доходы растут, растут и траты, и денег всё равно «не хватает». Радость от нового уровня быстро проходит (гедонистическая адаптация), а расходы остаются.' },
    { id: 'human', term: 'Человеческий капитал', text: 'Твои знания, навыки и здоровье — то, что позволяет зарабатывать. В молодости это главный актив, и вложения в него (обучение, опыт) часто окупаются лучше всего.' },
    { id: 'rule4', term: 'Правило 4%', text: 'Из диверсифицированного капитала можно снимать около 4% в год, и с высокой вероятностью его хватит на всю пенсию. Нужный капитал = годовые расходы × 25.' },
    { id: 'passive', term: 'Пассивный доход', text: 'Доход, для которого не нужно работать: проценты, дивиденды, аренда. Когда пассивный доход покрывает расходы, наступает финансовая независимость.' },
    { id: 'regime', term: 'Режим экономики', text: 'Многолетняя «погода» в экономике: рост, стагнация, рецессия, стагфляция, валютный кризис, гиперинфляция или изоляция. Режим держится несколько лет и задаёт инфляцию, ставки, доходность акций и жилья, рост зарплат и риск сокращения. Сколько он продлится, заранее не знает никто.' },
    { id: 'stagflation', term: 'Стагфляция', text: 'Застой экономики вместе с высокой инфляцией. Цены растут быстро, а зарплаты и ставки по вкладам отстают. Сбережения в деньгах тихо теряют ценность год за годом.' },
    { id: 'hyper', term: 'Гиперинфляция', text: 'Инфляция в десятки и сотни процентов в год: цены удваиваются быстрее чем за год. Деньги и вклады обесцениваются, а ценность сохраняют реальные активы — жильё и доли в компаниях.' },
    { id: 'happiness', term: 'Счастье (в игре)', text: 'Растёт от комфорта, семьи, своего жилья и спокойствия за деньги. Падает от долгов и стресса. Цель игры — не только капитал, но и хорошая жизнь.' },
  ];

  root.GameData = { CONFIG, LIFESTYLES, EVENTS, MONTHS, TIMELINE_TEXT, SCAM_SECONDS, GLOSSARY, REGIMES, BAD_REGIMES, COUNTRIES, STARTS, DIFFICULTIES, ACTION_LEVELS, PORTFOLIO_GROUPS, INSTRUMENTS, PORTFOLIO_TEXT, DECISION_TEXT, ECONOMY_TEXT, SCREEN_TEXT, CURRENCY_TEXT, BROKER_TEXT, FIRM_TEXT, TAX_TEXT, SOCIAL_TEXT, FIXED_TEXT, FAMILY_TEXT, HOUSEHOLD_TEXT, MARRIAGE_TEXT, HEALTH_TEXT, PARENTS_TEXT, fmt };
})(typeof globalThis !== 'undefined' ? globalThis : window);
