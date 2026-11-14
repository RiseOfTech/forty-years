/* Баланс «Сорока лет».
   node tools/balance-sim.js [--country <id|all>] [--start <id|all>] [--runs <n>] [--seed <n>]
   node tools/balance-sim.js --legacy   — регрессия v1 в стране «Обычная» */
'use strict';
const E = require('../js/engine.js');

// ---------- Параметры ----------
function parseArgs(argv) {
  const o = { country: 'all', start: 'all', runs: 200, seed: 1000, legacy: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--legacy') o.legacy = true;
    else if (a === '--country') o.country = argv[++i];
    else if (a === '--start') o.start = argv[++i];
    else if (a === '--runs') o.runs = parseInt(argv[++i], 10);
    else if (a === '--seed') o.seed = parseInt(argv[++i], 10);
    else { console.error('Неизвестный параметр: ' + a); process.exit(2); }
  }
  if (!(o.runs > 0) || !isFinite(o.seed)) { console.error('Неверные --runs или --seed'); process.exit(2); }
  return o;
}

const med = (a) => { a = [...a].sort((x, y) => x - y); return a[a.length >> 1]; };
const p10 = (a) => { a = [...a].sort((x, y) => x - y); return a[Math.floor(a.length * 0.1)]; };

// ---------- Регрессия v1 ----------
// Прежние 4 бота с прежней логикой событий, сиды 1000–1199. Код ботов не менять:
// любое отличие ломает сравнение с записанной таблицей.
const LEGACY_EXPECTED = {
  spender: { nw: -846375, cov: 0.326, happy: 36.44, twin: 11550554, pi: 13.7341, sum: 149835091,
    grades: { 'В долговой яме': 130, 'Придётся работать дальше': 31, 'Бедная старость': 29, 'Обеспеченная пенсия': 5, 'Скромная пенсия': 5 } },
  saver: { nw: 27408279, cov: 2.1071, happy: 60.18, twin: 13097991, pi: 13.3744, sum: 5582085600,
    grades: { 'Финансовая свобода': 155, 'Скромная пенсия': 10, 'Придётся работать дальше': 4, 'Обеспеченная пенсия': 30, 'Бедная старость': 1 } },
  typical: { nw: 11879622, cov: 0.8448, happy: 64.81, twin: 12506873, pi: 13.3744, sum: 2701496977,
    grades: { 'Обеспеченная пенсия': 33, 'Скромная пенсия': 121, 'Придётся работать дальше': 37, 'Финансовая свобода': 9 } },
  investor: { nw: 88495886, cov: 6.1487, happy: 61.54, twin: 19585688, pi: 13.0772, sum: 20287128151,
    grades: { 'Финансовая свобода': 198, 'Обеспеченная пенсия': 2 } },
};

function legacyBad(s) {
  for (const k of ['cash', 'deposit', 'stocks', 'card', 'salary', 'happiness', 'priceIndex']) if (!isFinite(s[k])) return k;
  if (s.cash < -1) return 'negcash';
  return null;
}

const LEGACY_BOTS = {
  spender: (s) => { E.act(s, 'lifestyle', 3); },
  saver: (s) => { E.act(s, 'lifestyle', 1); E.act(s, 'payCard', s.cash); E.act(s, 'deposit', s.cash); },
  typical: (s) => {
    let best = 0; for (let i = 0; i < 4; i++) { s.lifestyle = i; const b = E.budget(s); if (b.balance >= 0.1 * b.income) best = i; }
    E.act(s, 'lifestyle', best); E.act(s, 'payCard', s.cash); E.act(s, 'deposit', s.cash);
  },
  investor: (s) => {
    E.act(s, 'lifestyle', 1); E.act(s, 'payCard', s.cash);
    const b = E.budget(s); const cushion = (b.expenses + b.loans) / 2;
    if (s.deposit < cushion) E.act(s, 'deposit', Math.min(s.cash, cushion - s.deposit));
    if (s.cooldowns.course === 0 && s.age < 45) E.act(s, 'course');
    if (s.cooldowns.job === 0 && s.age < 50) E.act(s, 'jobHunt');
    E.act(s, 'buyStocks', s.cash);
  },
};
const LEGACY_PICK = /Отказ|Пропуст|Не покуп|Положить|Ничего|Обойтись|Старый|Всё в|Всё отлож|Вежливо|Остаться|Подать|Купить квартиру/;

function runLegacy() {
  const out = {};
  for (const [name, strat] of Object.entries(LEGACY_BOTS)) {
    const res = []; const grades = {};
    for (let i = 0; i < 200; i++) {
      const s = E.newGame(1000 + i);
      while (!s.over) {
        let guard = 0;
        while (s.pending.length && guard++ < 10) {
          const ev = E.currentEvent(s);
          let idx = ev.choices.findIndex((c) => !c.disabled);
          if (name === 'investor') {
            idx = ev.choices.findIndex((c) => !c.disabled && LEGACY_PICK.test(c.label));
            if (idx < 0) idx = ev.choices.findIndex((c) => !c.disabled);
          }
          if (!E.resolveEvent(s, idx)) throw new Error('resolve failed ' + ev.id);
        }
        strat(s);
        if (!E.endYear(s)) throw new Error('endYear null');
        const b = legacyBad(s); if (b) throw new Error(name + ' seed ' + (1000 + i) + ' bad ' + b + ' age ' + s.age);
      }
      res.push(s.final); grades[s.final.grade.title] = (grades[s.final.grade.title] || 0) + 1;
    }
    out[name] = {
      nw: Math.round(med(res.map((f) => f.netWorthReal))),
      cov: +med(res.map((f) => f.coverage)).toFixed(4),
      happy: +med(res.map((f) => f.avgHappy)).toFixed(2),
      twin: Math.round(med(res.map((f) => f.twinReal))),
      pi: +med(res.map((f) => f.priceIndex)).toFixed(4),
      sum: res.reduce((a, f) => a + Math.round(f.netWorthReal), 0),
      grades,
    };
  }
  return out;
}

function legacyMain() {
  const got = runLegacy();
  let fails = 0;
  for (const [name, r] of Object.entries(got)) {
    console.log(name.padEnd(9), 'median NW real', Math.round(r.nw / 1e3) + 'k', 'cov', r.cov.toFixed(2), 'happy', r.happy.toFixed(0),
      'twin', Math.round(r.twin / 1e3) + 'k', 'PI', r.pi.toFixed(1));
    console.log('   ', JSON.stringify(r.grades));
    const exp = LEGACY_EXPECTED[name];
    if (!exp) { console.log('    нет записанной таблицы:', JSON.stringify(r)); fails++; continue; }
    for (const k of ['nw', 'cov', 'happy', 'twin', 'pi', 'sum']) {
      if (r[k] !== exp[k]) { console.log(`    РАСХОЖДЕНИЕ ${k}: ожидалось ${exp[k]}, получено ${r[k]}`); fails++; }
    }
    const keys = new Set([...Object.keys(exp.grades), ...Object.keys(r.grades)]);
    for (const g of keys) {
      if ((exp.grades[g] || 0) !== (r.grades[g] || 0)) { console.log(`    РАСХОЖДЕНИЕ звание «${g}»: ожидалось ${exp.grades[g] || 0}, получено ${r.grades[g] || 0}`); fails++; }
    }
  }
  console.log(fails ? `\nLEGACY FAIL: ${fails} расхождений с v1` : '\nLEGACY PASS: совпадает с v1');
  process.exit(fails ? 1 : 0);
}

// ---------- Обычный прогон: страны × сценарии × боты ----------
const D = globalThis.GameData;
// ключи «чем заплачено», где рост — это долг (кредитка, кредиты)
const DEBT_KEYS = new Set(D.TIMELINE_TEXT.debtKeys);
const COUNTRY_IDS = Object.keys(D.COUNTRIES);
const START_IDS = Object.keys(D.STARTS);
const BAD = new Set(D.BAD_REGIMES);
// Целевые коридоры критерия 5 (доля плохих лет, средняя плохая полоса в годах), допуск ±30%
const TARGETS = { stable: { bad: 0.08, streak: 1.2 }, commodity: { bad: 0.35, streak: 3.5 }, chronic: { bad: 0.80, streak: 10 } };
const TOL = 0.3;
const MIN_CHRONIC_COVERAGE = 0.7;
const MIN_START_COVERAGE = 0.5;   // критерий 6: сценарий проходим
const MAX_TWO_DIVORCES = 0.05;    // критерий 8: нет спирали «развод → стресс → развод»
const LOSS_BAND = [0.02, 0.10];   // критерий 9: доля партий базовых ботов с утратой партнёра
const CARE_BAND = [0.30, 0.85];   // критерий 10: доля партий базовых ботов, где родителям нужен был уход
const ISO_BAND = [0.25, 0.45];    // критерий 15: доля партий Сырьевой с изоляцией (базовые боты)
const ONE_STOCK_P10 = 0.5;        // критерий 16: P10 oneStock не выше этой доли P10 investor

// Проверка данных стран с режимами. Возвращает список ошибок «страна, строка: что не так».
function validateCountries() {
  const errs = [];
  const EPS = 1e-9;
  const sum = (row) => Object.values(row).reduce((a, x) => a + x, 0);
  // фиксированный доход: сроки облигаций по возрастанию, сроки срочных вкладов — 1 и 3, параметры кривой конечны
  const X = D.CONFIG.fixed;
  if (!X) errs.push('CONFIG.fixed: нет параметров фиксированного дохода');
  else {
    if (!Array.isArray(X.bondTerms) || !X.bondTerms.length || X.bondTerms.some((t, i) => !(Number.isInteger(t) && t > 0) || (i && t <= X.bondTerms[i - 1])))
      errs.push(`CONFIG.fixed.bondTerms: ${JSON.stringify(X.bondTerms)} — нужны целые сроки по возрастанию`);
    if (Object.keys(X.termPremium || {}).join() !== '1,3') errs.push(`CONFIG.fixed.termPremium: сроки ${Object.keys(X.termPremium || {}).join()} вместо 1,3`);
    for (const k of ['fundFee', 'minRate', 'tau', 'slope', 'minYield']) if (!Number.isFinite(X[k])) errs.push(`CONFIG.fixed.${k}: ${X[k]}`);
    if (!(X.tau > 0)) errs.push(`CONFIG.fixed.tau: ${X.tau} ≤ 0`);
  }
  // мировой рынок (зарубежный брокер): средняя и разброс конечны, разброс и дивиденды ≥ 0, шанс кризиса 0–1,
  // обвал — два числа 0–1 по возрастанию, порог между кризисами — целое > 0
  const W = D.CONFIG.world;
  if (!W) errs.push('CONFIG.world (мировой рынок): нет параметров');
  else {
    const fin = (k) => Number.isFinite(W[k]);
    for (const k of ['real', 'sd', 'div', 'floor', 'rebound', 'expect']) if (!fin(k)) errs.push(`CONFIG.world (мировой рынок).${k}: ${W[k]}`);
    if (!(W.sd >= 0)) errs.push(`CONFIG.world (мировой рынок).sd: ${W.sd} < 0`);
    if (!(W.div >= 0)) errs.push(`CONFIG.world (мировой рынок).div: ${W.div} < 0`);
    if (!(W.crisis >= 0 && W.crisis <= 1)) errs.push(`CONFIG.world (мировой рынок).crisis: ${W.crisis} вне 0–1`);
    const sh = W.shock;
    if (!Array.isArray(sh) || sh.length !== 2 || !(sh[0] >= 0 && sh[0] <= sh[1] && sh[1] <= 1))
      errs.push(`CONFIG.world (мировой рынок).shock: ${JSON.stringify(sh)} — нужны два числа 0–1 по возрастанию`);
    if (!(Number.isInteger(W.gap) && W.gap > 0)) errs.push(`CONFIG.world (мировой рынок).gap: ${W.gap} — нужно целое число лет > 0`);
    if (!(Number.isInteger(W.reboundYears) && W.reboundYears >= 0)) errs.push(`CONFIG.world (мировой рынок).reboundYears: ${W.reboundYears}`);
  }
  for (const [cid, K] of Object.entries(D.COUNTRIES)) {
    // долгосрочная ставка облигаций — у каждой страны, включая «Обычную»
    const L = K.bonds && K.bonds.longRate;
    if (!(L >= 0 && L <= 1)) errs.push(`${cid}, bonds.longRate: ${L} вне 0–1`);
    // брокер — только у страны с валютой, комиссия перевода 0–0,1
    if (K.broker) {
      if (!K.fx) errs.push(`${cid}, broker (брокер): блок брокера у страны без валюты`);
      if (!(Number.isFinite(K.broker.fee) && K.broker.fee >= 0 && K.broker.fee <= 0.1)) errs.push(`${cid}, broker.fee (брокер): ${K.broker.fee} вне 0–0,1`);
      // закрытые переводы — режимы страны; причина — изоляция или валютный контроль; заморозка — только при закрытом режиме
      const B = K.broker, own = new Set(K.regimes || []);
      if (B.closed != null) {
        if (!Array.isArray(B.closed) || !B.closed.length) errs.push(`${cid}, broker.closed (брокер): ${JSON.stringify(B.closed)} — нужен непустой список режимов`);
        else B.closed.forEach((rid) => { if (!own.has(rid)) errs.push(`${cid}, broker.closed (брокер): режим «${rid}» не входит в набор режимов страны`); });
        if (!['isolation', 'control'].includes(B.why)) errs.push(`${cid}, broker.why (брокер): ${B.why} — нужно isolation или control`);
      }
      if (B.freeze != null) {
        const Z = B.freeze, in01 = (x) => Number.isFinite(x) && x >= 0 && x <= 1;
        if (!(Array.isArray(B.closed) && B.closed.length)) errs.push(`${cid}, broker.freeze (брокер): заморозка без закрытых режимов`);
        if (!in01(Z.chance)) errs.push(`${cid}, broker.freeze.chance (брокер): ${Z.chance} вне 0–1`);
        if (!in01(Z.forever)) errs.push(`${cid}, broker.freeze.forever (брокер): ${Z.forever} вне 0–1`);
        const y = Z.years;
        if (!Array.isArray(y) || y.length !== 2 || !y.every((n) => Number.isInteger(n) && n > 0) || y[0] > y[1])
          errs.push(`${cid}, broker.freeze.years (брокер): ${JSON.stringify(y)} — нужны два целых числа лет > 0 по возрастанию`);
      }
    }
    // налог, социалка и брокер: у «Обычной» блоков нет (экономика v1)
    if (K.classic) {
      if (K.tax) errs.push(`${cid}, tax: у «Обычной» блока налога быть не должно`);
      if (K.social) errs.push(`${cid}, social: у «Обычной» блока социалки быть не должно`);
      if (K.broker) errs.push(`${cid}, broker (брокер): у «Обычной» блока брокера быть не должно`);
      continue;
    }
    const in01 = (x) => Number.isFinite(x) && x >= 0 && x <= 1;
    const T = K.tax;
    if (!T) errs.push(`${cid}, tax: нет блока налога`);
    else {
      if (!in01(T.rate)) errs.push(`${cid}, tax.rate: ${T.rate} вне 0–1`);
      if (!(Number.isInteger(T.longYears) && T.longYears > 0)) errs.push(`${cid}, tax.longYears: ${T.longYears} — нужно целое число лет > 0`);
      if (!in01(T.longCut)) errs.push(`${cid}, tax.longCut: ${T.longCut} вне 0–1`);
    }
    const S = K.social;
    if (!S) errs.push(`${cid}, social: нет блока социалки`);
    else {
      const P = S.pension || {}, U = S.unemployment || {}, M = S.medicine || {}, fr = M.free || {};
      if (!in01(P.rate)) errs.push(`${cid}, social.pension.rate: ${P.rate} вне 0–1`);
      if (!(P.cap > 0)) errs.push(`${cid}, social.pension.cap: ${P.cap} ≤ 0`);
      if (!in01(U.replace)) errs.push(`${cid}, social.unemployment.replace: ${U.replace} вне 0–1`);
      if (!(U.cap > 0)) errs.push(`${cid}, social.unemployment.cap: ${U.cap} ≤ 0`);
      const o = fr.odds;
      if (!Array.isArray(o) || o.length !== 3 || o.some((x) => !(Number.isFinite(x) && x >= 0)) || Math.abs(o.reduce((a, x) => a + x, 0) - 1) > EPS)
        errs.push(`${cid}, social.medicine (медицина): шансы бесплатного лечения ${JSON.stringify(o)} — нужны три числа ≥ 0 с суммой 1`);
      if (!in01(fr.emp)) errs.push(`${cid}, social.medicine (медицина): занятость бесплатного лечения ${fr.emp} вне 0–1`);
      if (!(M.dms > 0)) errs.push(`${cid}, social.medicine (медицина): множитель ДМС ${M.dms} ≤ 0`);
    }
    const own = new Set(K.regimes || []);
    const known = (rid, where) => {
      if (!D.REGIMES[rid]) errs.push(`${cid}, ${where}: режима «${rid}» нет в данных`);
      else if (!own.has(rid)) errs.push(`${cid}, ${where}: режим «${rid}» не входит в набор режимов страны`);
    };
    if (!own.size) errs.push(`${cid}: пустой набор режимов`);
    for (const rid of own) {
      if (!D.REGIMES[rid]) errs.push(`${cid}, regimes: режима «${rid}» нет в данных`);
      if (!K.matrix || !K.matrix[rid]) errs.push(`${cid}, matrix: нет строки ${rid}`);
      if (!K.duration || !K.duration[rid]) errs.push(`${cid}, duration: нет длительности ${rid}`);
    }
    const st = K.start || {};
    Object.keys(st).forEach((rid) => known(rid, 'start'));
    if (Math.abs(sum(st) - 1) > EPS) errs.push(`${cid}, start: сумма ${sum(st)} вместо 1`);
    for (const [rid, row] of Object.entries(K.matrix || {})) {
      known(rid, 'matrix');
      for (const to of Object.keys(row)) {
        if (to === rid) errs.push(`${cid}, ${rid}: переход режима в себя`);
        else known(to, `строка ${rid}`);
      }
      if (Math.abs(sum(row) - 1) > EPS) errs.push(`${cid}, ${rid}: сумма строки ${sum(row)} вместо 1`);
    }
    Object.keys(K.duration || {}).forEach((rid) => known(rid, 'duration'));
    // валюта: спред 0,5–5%, шум ≥ 0, возврат 0–1, прыжки — по режимам страны, a ≤ b
    if (K.fx) {
      const X = K.fx;
      if (!(X.spread >= 0.005 && X.spread <= 0.05)) errs.push(`${cid}, fx.spread: ${X.spread} вне 0,005–0,05`);
      if (!(X.sd >= 0)) errs.push(`${cid}, fx.sd: ${X.sd} < 0`);
      if (!(X.revert >= 0 && X.revert <= 1)) errs.push(`${cid}, fx.revert: ${X.revert} вне 0–1`);
      for (const [rid, ab] of Object.entries(X.jumps || {})) {
        known(rid, 'fx.jumps');
        if (!Array.isArray(ab) || ab.length !== 2 || !(ab[0] <= ab[1]) || !(ab[0] > -1)) errs.push(`${cid}, fx.jumps.${rid}: ${JSON.stringify(ab)}`);
      }
    }
  }
  // компании местного рынка (add-single-stocks)
  errs.push(...validateFirms());
  return errs;
}

// Долг ленты: суммы конечные, 0 ≤ part ≤ card (проверяется и перед endYear)
function laneDebtCheck(s) {
  const L = s.laneDebt;
  if (!L || !Number.isFinite(L.card) || !Number.isFinite(L.part) || L.part < 0 || L.part > L.card + 1e-6) return 'laneDebt=' + JSON.stringify(L);
  return null;
}

// Целостность компаний и позиций по ним (после каждого года). В стране без компаний — ни компаний, ни позиций.
// В стране с компаниями: шесть мест по порядку отраслей, скрытые параметры и цены конечные, беда не дольше years[1] лет,
// у пустого места год выхода новой компании не раньше следующего года, банкротств без беды нет; позиции — только у компаний
// на рынке, стоимость и цена покупки конечные ≥ 0 (цена покупки 0 при нулевой стоимости), средний год покупки при позиции
// и не позже текущего года, ниже «Инвестора» позиций нет.
function firmsCheck(s) {
  const F = D.CONFIG.firms, num = (x) => Number.isFinite(x);
  const ids = Object.keys(s.shares || {});
  if (!hasFirms(s.country)) {
    if (s.firms !== null) return 'компании в стране без компаний: ' + JSON.stringify(s.firms).slice(0, 200);
    if (ids.length) return 'позиции по компаниям в стране без компаний: ' + ids.join(',');
    return null;
  }
  if (!Array.isArray(s.firms) || s.firms.length !== F.order.length) return `компаний и пустых мест ${s.firms && s.firms.length} вместо ${F.order.length}`;
  for (let i = 0; i < s.firms.length; i++) {
    const f = s.firms[i], w = `компания ${i} (${f.sector}, #${f.id})`;
    if (f.slot !== i || f.sector !== F.order[i]) return `${w}: место ${f.slot}, отрасль ${f.sector} вместо ${F.order[i]}`;
    if (!['low', 'mid', 'high'].includes(f.debt) || !num(f.quality) || f.quality < 0 || f.quality > 1) return `${w}: долг ${f.debt}, качество ${f.quality}`;
    if (!['ok', 'trouble', 'gone'].includes(f.state)) return `${w}: состояние ${f.state}`;
    if (f.ret !== null && !num(f.ret)) return `${w}: ret=${f.ret}`;
    if (f.state === 'trouble' && !(Number.isInteger(f.left) && f.left >= 0 && f.left < F.trouble.years[1])) return `${w}: беда, осталось ${f.left} лет`;
    if (f.state === 'gone' && !(num(f.relist) && (f.relist > s.year || (s.over && f.relist >= s.year)))) return `${w}: пустое место, выход ${f.relist} при годе ${s.year}`;
    if (f.signal && !(num(f.signal.year) && f.signal.year <= s.year && num(f.signal.dip) && f.signal.dip > 0 && f.signal.dip < 1)) return `${w}: сигнал ${JSON.stringify(f.signal)}`;
  }
  if (s.stats.bustNoSignal !== 0) return `банкротств без беды и сигнала: ${s.stats.bustNoSignal}`;
  const lvl = (D.DIFFICULTIES.find((d) => d.id === s.difficulty) || {}).level;
  if (lvl < 3 && ids.length) return `позиции по компаниям на уровне ${s.difficulty}: ${ids.join(',')}`;
  for (const id of ids) {
    const p = s.shares[id], f = s.firms.find((x) => x.id === +id);
    if (!f || f.state === 'gone') return `позиция по компании #${id} вне рынка`;
    if (!num(p.value) || p.value < 0 || !num(p.cost) || p.cost < 0) return `позиция #${id}: стоимость ${p.value}, цена покупки ${p.cost}`;
    if (p.value < 1 && p.cost !== 0) return `позиция #${id}: цена покупки ${p.cost} при стоимости ${p.value}`;
    if (p.cost > 0 ? !(num(p.held) && p.held >= 1 && p.held <= s.year) : p.held != null && !(p.held <= s.year)) return `позиция #${id}: средний год покупки ${p.held} при годе ${s.year}`;
  }
  for (const k of ['firmTroubles', 'firmBusts', 'firmSignals', 'firmFalse', 'sharesBought', 'sharesSold', 'sharesLost', 'sharesDiv', 'bustsHeld', 'signalsHeld', 'signalSales', 'signalSalesFalse'])
    if (!num(s.stats[k]) || s.stats[k] < 0) return `stats.${k}=${s.stats[k]}`;
  return null;
}

// Проверка данных компаний (до прогона): отрасли — шесть, наклон для каждого режима, обвал > 0, шум и дивиденды 0–1,
// названия есть, среднее наклонов по модулю ≤ 2 п.п. в каждом режиме; беда и сигналы — шансы 0–1, множители ≥ 1,
// диапазоны по возрастанию, тексты сигналов есть. Возвращает список ошибок «блок, строка: что не так».
function validateFirms() {
  const errs = [], F = D.CONFIG.firms, in01 = (x) => Number.isFinite(x) && x >= 0 && x <= 1;
  if (!F) return ['CONFIG.firms (компании): нет параметров'];
  const regs = Object.keys(D.REGIMES);
  if (!Array.isArray(F.order) || F.order.length !== 6 || new Set(F.order).size !== 6) errs.push(`CONFIG.firms.order (отрасли): ${JSON.stringify(F.order)} — нужно шесть разных отраслей`);
  for (const k of F.order || []) {
    const S = F.sectors && F.sectors[k], w = `CONFIG.firms.sectors.${k} (отрасль)`;
    if (!S) { errs.push(`${w}: нет данных`); continue; }
    if (!(Number.isFinite(S.shock) && S.shock > 0)) errs.push(`${w}.shock: ${S.shock} — нужен множитель обвала > 0`);
    if (!in01(S.noise)) errs.push(`${w}.noise: ${S.noise} вне 0–1`);
    if (!in01(S.div)) errs.push(`${w}.div: ${S.div} вне 0–1`);
    const dw = S.debt || {};
    if (!['low', 'mid', 'high'].every((d) => in01(dw[d])) || Math.abs(dw.low + dw.mid + dw.high - 1) > 1e-9) errs.push(`${w}.debt: ${JSON.stringify(S.debt)} — нужны три веса 0–1 с суммой 1`);
    for (const r of regs) if (!Number.isFinite((S.tilt || {})[r])) errs.push(`${w}.tilt: нет наклона для режима ${r}`);
    const names = D.FIRM_TEXT.names[k];
    if (!Array.isArray(names) || !names.length) errs.push(`FIRM_TEXT.names.${k} (отрасль): пустой список названий`);
  }
  for (const r of regs) {
    const t = (F.order || []).map((k) => (F.sectors[k] && F.sectors[k].tilt ? F.sectors[k].tilt[r] : NaN));
    const avg = t.reduce((a, x) => a + x, 0) / t.length;
    if (Number.isFinite(avg) && Math.abs(avg) > 0.02 + 1e-9) errs.push(`CONFIG.firms наклоны в режиме ${r}: ${t.join(', ')} — среднее ${avg.toFixed(3)} по модулю > 0,02`);
  }
  const T = F.trouble || {}, B = F.bust || {}, G = F.signal || {};
  const range = (ab, ok) => Array.isArray(ab) && ab.length === 2 && ab.every(ok) && ab[0] <= ab[1];
  const yrs = (n) => Number.isInteger(n) && n > 0;
  const frac = (x) => Number.isFinite(x) && x >= 0 && x < 1;
  if (!in01(T.base)) errs.push(`CONFIG.firms.trouble (беда).base: ${T.base} вне 0–1`);
  if (!['low', 'mid', 'high'].every((d) => Number.isFinite((T.debt || {})[d]) && T.debt[d] >= 0)) errs.push(`CONFIG.firms.trouble (беда).debt: ${JSON.stringify(T.debt)}`);
  if (!(Number.isFinite(T.qualityTop) && T.qualityTop >= 1)) errs.push(`CONFIG.firms.trouble (беда).qualityTop: ${T.qualityTop} < 1`);
  if (!(T.entry >= 1)) errs.push(`CONFIG.firms.trouble (беда).entry: ${T.entry} < 1`);
  if (!(T.bad >= 1)) errs.push(`CONFIG.firms.trouble (беда).bad: ${T.bad} < 1`);
  if (!range(T.years, yrs)) errs.push(`CONFIG.firms.trouble (беда).years: ${JSON.stringify(T.years)} — нужны целые годы > 0 по возрастанию`);
  if (!(Number.isFinite(T.penalty) && T.penalty <= 0 && T.penalty > -1)) errs.push(`CONFIG.firms.trouble (беда).penalty: ${T.penalty}`);
  // худший шанс беды (высокий долг, качество 0, год входа) — не больше 1
  const worst = T.base * Math.max(...Object.values(T.debt || { x: 0 })) * T.qualityTop * T.entry;
  if (!(worst <= 1)) errs.push(`CONFIG.firms.trouble (беда): наибольший шанс беды ${worst} > 1`);
  if (!in01(B.chance) || !in01(B.high) || !(B.chance + B.high <= 1)) errs.push(`CONFIG.firms.bust (банкротство).chance/high: ${B.chance} + ${B.high} вне 0–1`);
  if (!range(B.bounce, frac)) errs.push(`CONFIG.firms.bust (банкротство).bounce: ${JSON.stringify(B.bounce)} — нужны две доли 0–1 по возрастанию`);
  if (!range(G.dip, frac)) errs.push(`CONFIG.firms.signal (сигналы).dip: ${JSON.stringify(G.dip)} — нужны две доли 0–1 по возрастанию`);
  if (!range(G.falseDip, frac)) errs.push(`CONFIG.firms.signal (сигналы).falseDip: ${JSON.stringify(G.falseDip)} — нужны две доли 0–1 по возрастанию`);
  if (!in01(G.falseChance) || !(G.falseBad >= 1) || !(G.falseChance * G.falseBad <= 1)) errs.push(`CONFIG.firms.signal (сигналы).falseChance/falseBad: ${G.falseChance} × ${G.falseBad}`);
  if (!yrs(G.show)) errs.push(`CONFIG.firms.signal (сигналы).show: ${G.show} — нужно целое число лет > 0`);
  if (!range(F.relist, yrs)) errs.push(`CONFIG.firms.relist (новая компания): ${JSON.stringify(F.relist)} — нужны целые годы > 0 по возрастанию`);
  if (!Array.isArray(D.FIRM_TEXT.signals) || !D.FIRM_TEXT.signals.length) errs.push('FIRM_TEXT.signals (сигналы): пустой список текстов');
  return errs;
}

// Проверка целостности после каждого года
function integrity(s) {
  for (const k of ['cash', 'deposit', 'stocks', 'card', 'salary', 'happiness', 'priceIndex']) if (!Number.isFinite(s[k])) return k + '=' + s[k];
  for (const l of s.loans) if (!Number.isFinite(l.balance)) return 'loan «' + l.name + '»=' + l.balance;
  // цена покупки вклада и акций: конечна, ≥ 0, 0 при нулевой стоимости
  for (const k of ['deposit', 'stocks']) {
    const c = s.cost && s.cost[k];
    if (!Number.isFinite(c) || c < 0) return `cost.${k}=${c}`;
    if (s[k] < 1 && c !== 0) return `cost.${k}=${c} при ${k}=${s[k]}`;
  }
  // валюта: в стране без валюты состояния курса нет; в стране с валютой курс > 0, отклонение конечно, доллары ≥ 0,
  // цена покупки валютного счёта по правилу позиций
  const hasFx = !!D.COUNTRIES[s.country].fx;
  if (!hasFx && s.fx !== null) return 'fx в стране без валюты: ' + JSON.stringify(s.fx);
  if (hasFx) {
    const f = s.fx;
    if (!f) return 'нет fx в стране с валютой';
    if (!Number.isFinite(f.rate) || !(f.rate > 0)) return 'fx.rate=' + f.rate;
    if (!Number.isFinite(f.dev)) return 'fx.dev=' + f.dev;
    if (!Number.isFinite(f.units) || f.units < 0) return 'fx.units=' + f.units;
    const c = s.cost.fx;
    if (!Number.isFinite(c) || c < 0) return 'cost.fx=' + c;
    if (E.fxValue(s) < 1 && c !== 0) return `cost.fx=${c} при стоимости ${E.fxValue(s)}`;
  } else if (s.cost.fx !== 0) return 'cost.fx=' + s.cost.fx + ' в стране без валюты';
  // зарубежный брокер и мировой рынок: есть ровно в стране с брокером; доллары ≥ 0, цена покупки по правилу позиций,
  // ниже «Инвестора» позиция пуста; мировой рынок — конечные числа, отскок ≥ 0
  const hasBroker = !!D.COUNTRIES[s.country].broker && hasFx;
  if (!hasBroker && (s.abroad !== null || s.world !== null)) return 'брокер в стране без брокера: ' + JSON.stringify({ abroad: s.abroad, world: s.world });
  if (hasBroker) {
    const A = s.abroad, W = s.world;
    if (!A || !W) return 'нет брокера или мирового рынка в стране с брокером';
    // целостность заморозки: три части конечные и ≥ 0; срок разморозки — только при временной части и не раньше следующего года;
    // в стране без заморозки замороженного нет; ниже «Инвестора» у брокера пусто во всех частях
    for (const k of ['usd', 'temp', 'lost']) if (!Number.isFinite(A[k]) || A[k] < 0) return `abroad.${k}=${A[k]}`;
    if (!Number.isFinite(A.until)) return 'abroad.until=' + A.until;
    // после последнего хода (s.over) нового года нет — разморозка «в начале года» не наступает, срок может совпасть с годом
    if (A.temp > 0 ? !(A.until > s.year || (s.over && A.until === s.year)) : A.until !== 0) return `abroad.until=${A.until} при temp=${A.temp}, год ${s.year}`;
    if (!D.COUNTRIES[s.country].broker.freeze && (A.temp !== 0 || A.lost !== 0)) return `заморожено в стране без заморозки: temp=${A.temp}, lost=${A.lost}`;
    const c = s.cost.abroad;
    if (!Number.isFinite(c) || c < 0) return 'cost.abroad=' + c;
    if (E.abroadValue(s) < 1 && c !== 0) return `cost.abroad=${c} при стоимости ${E.abroadValue(s)}`;
    if (!((D.DIFFICULTIES.find((d) => d.id === s.difficulty) || {}).level >= 3) && (A.usd !== 0 || A.temp !== 0 || A.lost !== 0)) return `брокер не пуст на уровне ${s.difficulty}: ${JSON.stringify(A)}`;
    if ((W.last !== null && !Number.isFinite(W.last)) || !Number.isFinite(W.rebound) || W.rebound < 0 || !Number.isFinite(W.lastCrisis) || typeof W.crisis !== 'boolean')
      return 'мировой рынок: ' + JSON.stringify(W);
  } else if (s.cost.abroad !== 0) return 'cost.abroad=' + s.cost.abroad + ' в стране без брокера';
  for (const k of ['abroadBought', 'abroadSold', 'abroadFees', 'taxDecl', 'worldCrises']) if (!Number.isFinite(s.stats[k]) || s.stats[k] < 0) return `stats.${k}=${s.stats[k]}`;
  const fb = firmsCheck(s);
  if (fb) return fb;
  for (const k of ['realAbroad', 'worldX']) if (!Number.isFinite(s.stats[k]) || !(s.stats[k] > 0)) return `stats.${k}=${s.stats[k]}`;
  // фиксированный доход: фонд — по правилу цены покупки; срочные вклады и выпуски — сроки из списка, числа конечны,
  // год конца срока не раньше текущего (вклад с продлением в последнем году партии продлевать уже некуда)
  if (!Number.isFinite(s.fund) || s.fund < 0) return 'fund=' + s.fund;
  {
    const c = s.cost.fund;
    if (!Number.isFinite(c) || c < 0) return 'cost.fund=' + c;
    if (s.fund < 1 && c !== 0) return `cost.fund=${c} при fund=${s.fund}`;
  }
  const X = E.CONFIG.fixed;
  const num = (x) => Number.isFinite(x);
  for (const l of s.terms) {
    const w = `срочный вклад #${l.id}`;
    if (!(l.term in X.termPremium)) return `${w}: срок ${l.term}`;
    if (!num(l.rate)) return `${w}: ставка ${l.rate}`;
    if (!num(l.base) || !(l.base > 0)) return `${w}: на начало срока ${l.base}`;
    if (!num(l.value) || l.value < l.base - 1) return `${w}: стоимость ${l.value} < ${l.base}`;
    if (!num(l.cost) || l.cost < 0) return `${w}: цена покупки ${l.cost}`;
    if (!num(l.ends) || (l.ends < s.year && !(s.over && l.renew))) return `${w}: конец срока ${l.ends} при годе ${s.year}`;
  }
  for (const b of s.bonds) {
    const w = `выпуск #${b.id}`;
    if (!X.bondTerms.includes(b.term)) return `${w}: срок ${b.term}`;
    if (!num(b.coupon)) return `${w}: купон ${b.coupon}`;
    if (!num(b.face) || !(b.face > 0)) return `${w}: номинал ${b.face}`;
    if (!num(b.value) || !(b.value > 0)) return `${w}: стоимость ${b.value}`;
    if (!num(b.cost) || b.cost < 0) return `${w}: цена покупки ${b.cost}`;
    if (!num(b.ends) || b.ends < s.year) return `${w}: погашение ${b.ends} в прошлом (год ${s.year})`;
  }
  if (s.difficulty === 'novice' && (s.fund !== 0 || s.terms.length || s.bonds.length)) return 'фонд или лоты на «Новичке»';
  // налоги и социалка: в стране без налога счётчиков нет; в стране с налогом счётчики года конечны (доход ≥ 0),
  // статистика налогов и пособий конечна и ≥ 0; средний год покупки — только при позиции и в пределах 1…текущий год
  const K = D.COUNTRIES[s.country];
  if (!K.tax && s.tax !== null) return 'налог в стране без налога: ' + JSON.stringify(s.tax);
  if (K.tax) {
    const T = s.tax;
    if (!T || !num(T.income) || T.income < 0 || !num(T.short) || !num(T.long) || !num(T.div) || T.div < 0 || !num(T.abroad)) return 'счётчики налога: ' + JSON.stringify(T);
  }
  for (const k of ['taxPaid', 'taxIncome', 'taxSales', 'taxSaved', 'benefitGot']) if (!num(s.stats[k]) || s.stats[k] < 0) return `stats.${k}=${s.stats[k]}`;
  if (!num(s.benefit) || s.benefit < 0) return 'benefit=' + s.benefit;
  for (const k of ['stocks', 'fx']) {
    const h = s.held[k], has = s.cost[k] > 0;
    if (has !== (h != null)) return `held.${k}=${h} при цене покупки ${s.cost[k]}`;
    if (h != null && (!num(h) || h < 1 || h > s.year)) return `held.${k}=${h} при годе ${s.year}`;
  }
  // после endYear долг ленты обнулён, у кредитов нет месяца ленты
  const ld = laneDebtCheck(s);
  if (ld) return ld;
  if (s.laneDebt.card !== 0 || s.laneDebt.part !== 0) return 'laneDebt не обнулён: ' + JSON.stringify(s.laneDebt);
  for (const l of s.loans) if (l.month != null) return 'loan «' + l.name + '».month=' + l.month;
  if (s.home && !Number.isFinite(s.home.value)) return 'home=' + s.home.value;
  if (s.partner && !Number.isFinite(s.partner.salary)) return 'partner.salary=' + s.partner.salary;
  // полная семья: потоки домохозяйства и шансы детей
  if (s.household) {
    for (const f of s.household.flows) if (!Number.isFinite(f.amount)) return 'flow «' + f.label + '»=' + f.amount;
    for (let i = 0; i < s.kids.length; i++) if (!Number.isFinite(s.kids[i].chance)) return 'kids[' + i + '].chance=' + s.kids[i].chance;
    // брак: крепость 0–100, личная доля и счётчики заработанного конечны
    const p = s.partner;
    if (p && p.bond != null) {
      if (!Number.isFinite(p.bond) || p.bond < 0 || p.bond > 100) return 'partner.bond=' + p.bond;
      if (!Number.isFinite(p.personal)) return 'partner.personal=' + p.personal;
      if (!Number.isFinite(p.earned.self) || !Number.isFinite(p.earned.partner)) return 'partner.earned=' + JSON.stringify(p.earned);
    }
    // здоровье: суммы в истории болезней и утрат конечные и не отрицательные, после утраты партнёра нет
    const hl = s.health;
    const bad = (x) => !Number.isFinite(x) || x < 0;
    for (let i = 0; i < hl.ill.length; i++) {
      const x = hl.ill[i];
      if (bad(x.cost) || bad(x.lost)) return `health.ill[${i}]: cost=${x.cost}, lost=${x.lost}`;
    }
    for (let i = 0; i < hl.losses.length; i++) {
      const x = hl.losses[i];
      if (bad(x.payout) || bad(x.mortgage) || bad(x.partnerSalary)) return `health.losses[${i}]=` + JSON.stringify(x);
    }
    // год утраты только что прожит (запись с возрастом прошлого года), а партнёр есть
    const last = hl.losses[hl.losses.length - 1];
    if (last && last.age === s.age - 1 && s.partner) return 'партнёр есть после утраты';
    // родители: шаг из допустимых, возраст и траты конечные (траты ≥ 0), уход только в шаге care,
    // уход своими силами только рядом, уход партнёра только при партнёре
    const P = s.parents;
    if (!P) return 'нет родителей в полной семье';
    if (!['well', 'help', 'care', 'gone'].includes(P.state)) return 'parents.state=' + P.state;
    if (!Number.isFinite(E.parentAge(s))) return 'возраст родителей=' + E.parentAge(s);
    for (const k of ['parentSpent', 'parentLost', 'sandParents', 'sandKids', 'sandIncome']) if (bad(s.stats[k])) return `stats.${k}=${s.stats[k]}`;
    if (bad(P.inherit)) return 'parents.inherit=' + P.inherit;
    if (P.state === 'care' ? !['nurse', 'home', 'self', 'partner'].includes(P.care) : P.care != null) return `уход «${P.care}» при шаге ${P.state}`;
    if ((P.care === 'self' || P.care === 'partner') && !P.near) return `уход своими силами (${P.care}) далеко от родителей`;
    if (P.care === 'partner' && !s.partner) return 'уход партнёра без партнёра';
    // бабушка и дедушка сидят с малышом только пока родители здоровы и рядом
    const gran = s.kids.findIndex((k) => k.sitter === 'grandma' && s.year - k.born >= 0 && s.year - k.born < E.CONFIG.family.careYears);
    if (gran >= 0 && !(P.state === 'well' && P.near)) return `kids[${gran}] с бабушкой при родителях ${P.state}${P.near ? '' : ', далеко'}`;
  }
  if (s.cash < -1) return 'cash<0 (' + s.cash + ')';
  return null;
}

// Лента года в начале хода: фаза 'news' или 'plan' (как в очереди), бегунок в январе, у новостей нет месяца,
// у событий ленты месяц 2–12, срок не раньше месяца и не позже декабря, месяцы по неубыванию в порядке очереди
function timelineCheck(s) {
  const news = s.pending.filter((id) => E.currentEvent(s, id).kind === 'news');
  const want = news.length ? 'news' : 'plan';
  if (s.phase !== want) return `фаза ${s.phase}, ожидалась ${want}`;
  if (s.cursor !== 1) return 'cursor=' + s.cursor;
  let prev = 2;
  for (const id of s.pending) {
    const w = s.when[id];
    if (news.includes(id)) { if (w) return `у новости ${id} есть месяц`; continue; }
    if (!w || !(w.month >= prev && w.month <= 12 && w.due >= w.month && w.due <= 12)) return `месяц события ${id}: ${JSON.stringify(w)}`;
    prev = w.month;
  }
  return null;
}

// Экран «Домохозяйство» сходится с бюджетом года (только полная семья): «Остаётся» = баланс, суммы строк дохода,
// статей и подстрок детей — с точностью до 1 ₽ на слагаемую строку (округление), без NaN в суммах и долях
function screenCheck(s) {
  const h = E.householdScreen(s);
  if (!h) return null;
  const b = E.budget(s);
  const sum = (rows) => rows.reduce((a, r) => a + r.year, 0);
  const all = [...h.income.rows, ...h.spend.rows, ...h.spend.rows.flatMap((r) => r.sub)];
  for (const r of all) if (!Number.isFinite(r.year) || !Number.isFinite(r.month)) return `экран: строка «${r.label}» = ${r.year} / ${r.month} в месяц`;
  for (const r of h.spend.rows) if (r.share !== null && !Number.isFinite(r.share)) return `экран: доля «${r.label}» = ${r.share}`;
  if (h.left.year !== b.balance) return `экран: «Остаётся» ${h.left.year} ≠ баланс бюджета ${b.balance}`;
  const near = (rows, total) => Math.abs(sum(rows) - total) <= rows.length;
  if (!near(h.income.rows, b.income)) return `экран: строки дохода ${sum(h.income.rows)} ≠ доход ${b.income}`;
  if (!near(h.spend.rows, b.expenses + b.loans)) return `экран: статьи ${sum(h.spend.rows)} ≠ расходы и платежи ${b.expenses + b.loans}`;
  const kids = h.spend.rows.find((r) => r.id === 'kids');
  if (kids && !near(kids.sub, kids.year)) return `экран: подстроки детей ${sum(kids.sub)} ≠ «Дети» ${kids.year}`;
  return null;
}

// Представления экрана-пульта (compact-main-screen): доходность портфеля и инфляция, плитки и окна крупных решений
// (квартира: 0, минимум, цена; кредит: 0, 10 тыс, лимит, лимит × 2), цены уровней жизни — все числа конечные,
// а состояние партии и поток RNG после чтений те же (снимок JSON до и после)
function finiteDeep(o, path) {
  if (typeof o === 'number') return Number.isFinite(o) ? null : `${path} = ${o}`;
  if (o && typeof o === 'object') {
    for (const k of Object.keys(o)) { const r = finiteDeep(o[k], `${path}.${k}`); if (r) return r; }
  }
  return null;
}
function viewsCheck(s) {
  const snap = JSON.stringify(s);
  const p = E.portfolio(s);
  const views = { yield: p.yield, card: { working: p.working, cashIdle: p.cashIdle, shares: p.shares }, tiles: E.decisions(s), levels: E.lifestyles(s) };
  if (!Number.isFinite(p.yield.rate) || !Number.isFinite(p.yield.inflation)) return `экран: доходность ${p.yield.rate}, инфляция ${p.yield.inflation}`;
  const price = E.homePrice(s), max = E.maxConsumerLoan(s);
  [0, Math.ceil(price * E.CONFIG.minDown), price].forEach((a, i) => { views['home' + i] = E.decisionView(s, 'home', { amount: a }); });
  [0, 10000, max, max * 2].forEach((a, i) => { views['loan' + i] = E.decisionView(s, 'loan', { amount: a }); });
  ['course', 'job', 'dms', 'life'].forEach((id) => { views[id] = E.decisionView(s, id, {}); });
  const bad = finiteDeep(views, 'экран');
  if (bad) return bad;
  if (JSON.stringify(s) !== snap) return 'экран: чтения представлений изменили состояние или RNG';
  return null;
}

// Общая разумная политика событий: отказ от сомнительного, без лишних трат и кредитов
// здоровье: платная клиника или ДМС, выплата после утраты — на вклад, малыш без партнёра — няня
// родители: помощь «как обычно», всплески частично, уход — сиделка, помощь со взносом принимают, родителям партнёра — частично
const SAFE = /Сиделка|Принять помощь|Сидит партнёр|Оставить деньги на вкладе|Няня|как обычно|Отказ|Пропуст|Не покуп|Положить трубку|Ничего не делать|Обойтись|Старый|Всё в|Всё отлож|Вежливо|Остаться|Подать|Пока продолжу|Понятно|Задуматься|Заплатить|Лечиться по ДМС|Платная клиника|Помочь частично|Просто расписаться|Пока подождём|Согласиться|Реструктуризация|Без договора|Продать и поделить/;
function pickSafe(ev, prefer) {
  const ok = (c) => !c.disabled;
  let i = prefer ? ev.choices.findIndex((c) => ok(c) && prefer.test(c.label)) : -1;
  if (i < 0) i = ev.choices.findIndex((c) => ok(c) && SAFE.test(c.label));
  if (i < 0) i = ev.choices.findIndex(ok);
  return i;
}

// Общий слой карьеры (все, кроме spender): обучение раз в 5 лет до 45, поиск работы раз в 3 года до 50.
// Расписание по возрасту, а не по исходу: в год сокращения поиск невозможен и пропускается, а не сдвигается,
// чтобы у всех ботов был один и тот же план карьеры.
function career(s, ctx) {
  const y = s.age - s.startAge;
  if (y % E.CONFIG.courseCooldown === 0 && s.age < 45) { ctx.courses++; E.act(s, 'course'); }
  if (y % E.CONFIG.jobCooldown === 0 && s.age < 50) { ctx.jobs++; if (s.employed >= 1) E.act(s, 'jobHunt'); }
}
const cushionOf = (s) => { const b = E.budget(s); return (b.expenses + b.loans) / 2; };
function topUpCushion(s) {
  const c = cushionOf(s);
  if (s.deposit < c) E.act(s, 'deposit', Math.min(s.cash, c - s.deposit));
  return c;
}
function investRest(s) { if (s.cash > 0) E.act(s, 'buyStocks', s.cash); }

// Семейные события полной семьи (в том числе родители): все боты решают их общей политикой (женятся при первой встрече, сидит партнёр, «как обычно»)
const FAMILY_EVENTS = new Set(D.EVENTS.filter((e) => e.family === 'full').map((e) => e.id));

// Базовые боты: различаются распоряжением деньгами; семья — по умолчанию (планы «не сейчас», траты «хорошо»)
const BASE_BOTS = {
  spender: {
    desc: 'всегда «Роскошный», ничего не копит',
    career: false,
    event: (s, ev) => FAMILY_EVENTS.has(ev.id) ? pickSafe(ev) : ev.choices.findIndex((c) => !c.disabled),
    year: (s) => { E.act(s, 'lifestyle', 3); },
  },
  cash: {
    desc: '«Обычный», всё держит наличными',
    year: (s) => { E.act(s, 'lifestyle', 1); E.act(s, 'payCard', s.cash); },
  },
  saver: {
    desc: '«Обычный», всё на вклад',
    year: (s) => { E.act(s, 'lifestyle', 1); E.act(s, 'payCard', s.cash); E.act(s, 'deposit', s.cash); },
  },
  investor: {
    desc: 'подушка на вкладе, остальное в акции',
    year: (s) => { E.act(s, 'lifestyle', 1); E.act(s, 'payCard', s.cash); topUpCushion(s); investRest(s); },
  },
  balanced: {
    desc: 'подушка, остальное 60/40 акции/вклад, после 50 лет 30/70',
    year: (s) => {
      E.act(s, 'lifestyle', 1); E.act(s, 'payCard', s.cash);
      const c = topUpCushion(s);
      const share = s.age < 50 ? 0.6 : 0.3;
      const pool = s.stocks + Math.max(0, s.deposit - c) + s.cash;
      const want = share * pool;
      if (s.stocks > want && !s.macro.crisis) { E.act(s, 'sellStocks', s.stocks - want); }
      else if (s.stocks < want) E.act(s, 'buyStocks', Math.min(s.cash, want - s.stocks));
      if (s.cash > 0) E.act(s, 'deposit', s.cash);
    },
  },
  homeowner: {
    desc: 'копит на взнос и как можно раньше покупает квартиру, остальное на вклад',
    prefer: /Купить квартиру/,
    year: (s) => {
      E.act(s, 'lifestyle', 1); E.act(s, 'payCard', s.cash);
      if (!s.home) {
        const down = Math.ceil(E.homePrice(s) * E.CONFIG.minDown / 1000) * 1000;
        if (s.cash + s.deposit >= down) {
          if (s.cash < down) E.act(s, 'withdraw', down - s.cash);
          E.act(s, 'buyHome', down);
        }
      }
      if (s.cash > 0) E.act(s, 'deposit', s.cash);
    },
  },
  panic: {
    desc: 'как investor, но в кризис продаёт все акции и 2 года держит деньги на вкладе',
    prefer: /Продать все акции/,
    year: (s, ctx) => {
      E.act(s, 'lifestyle', 1); E.act(s, 'payCard', s.cash);
      if (s.macro.crisis) ctx.outUntil = s.year + 1;
      topUpCushion(s);
      if (ctx.outUntil && s.year <= ctx.outUntil) { if (s.cash > 0) E.act(s, 'deposit', s.cash); return; }
      if (ctx.outUntil) { const extra = s.deposit - cushionOf(s); if (extra > 0) E.act(s, 'withdraw', extra); ctx.outUntil = 0; }
      investRest(s);
    },
  },
};

// Семейные боты: деньги как у investor, различаются только семьёй. Прогоняются только в странах с семьёй 'full'.
const investorYear = BASE_BOTS.investor.year;
const FAMILY_BOTS = {
  earlyKid: {
    desc: 'как investor; планы «готовы» с начала, после первого ребёнка «не сейчас»',
    family: (s) => E.act(s, 'kidPlans', s.kids.length ? 'notNow' : 'ready'),
    year: investorYear,
  },
  childfree: {
    desc: 'как investor; планы всегда «не сейчас»',
    family: (s) => E.act(s, 'kidPlans', 'notNow'),
    year: investorYear,
  },
  manyKids: {
    desc: 'как investor; планы «готовы», пока детей меньше трёх',
    family: (s) => E.act(s, 'kidPlans', s.kids.length < 3 ? 'ready' : 'notNow'),
    year: investorYear,
  },
  bestForKids: {
    desc: 'как earlyKid, но траты на детей «всё лучшее»',
    family: (s) => { E.act(s, 'kidPlans', s.kids.length ? 'notNow' : 'ready'); E.act(s, 'kidSpend', 'best'); },
    year: investorYear,
  },
  prenup: {
    desc: 'как investor, но всегда подписывает брачный договор',
    prefer: /Подписать договор/,
    year: investorYear,
  },
  lifeInsured: {
    desc: 'как investor, но страховка жизни включена всю партию',
    family: (s) => { if (!s.health.life) E.act(s, 'lifeInsurance'); },
    year: investorYear,
  },
  noCushion: {
    desc: 'как investor, но без подушки: все свободные деньги в акции',
    year: (s) => { E.act(s, 'lifestyle', 1); E.act(s, 'payCard', s.cash); investRest(s); },
  },
  selfCare: {
    desc: 'как investor, но ухаживает за родителями сам (далеко — сиделка)',
    prefer: /Ухаживаю я/,
    year: investorYear,
  },
};
// Валютные боты: уровень «Вкладчик», семья и карьера как у базовых, только в странах с валютой.
const FX_BOTS = {
  fxAll: {
    desc: 'как saver, но все свободные деньги в валюту, вклада не держит',
    difficulty: 'depositor',
    year: (s) => { E.act(s, 'lifestyle', 1); E.act(s, 'payCard', s.cash); if (s.cash > 0) E.act(s, 'buyFx', s.cash); },
  },
  fxHalf: {
    desc: 'подушка на вкладе, остальное пополам на вклад и в валюту',
    difficulty: 'depositor',
    year: (s) => {
      E.act(s, 'lifestyle', 1); E.act(s, 'payCard', s.cash); topUpCushion(s);
      if (s.cash > 0) E.act(s, 'deposit', Math.round(s.cash / 2));
      if (s.cash > 0) E.act(s, 'buyFx', s.cash);
    },
  },
};
// Боты фиксированного дохода: уровень «Вкладчик», семья и карьера как у базовых, во всех странах.
// Подушка — в фонде ликвидности (полгода расходов), купоны и погашения приходят в наличные и вкладываются снова.
function topUpFund(s) {
  const c = cushionOf(s);
  if (s.fund < c) E.act(s, 'buyFund', Math.min(s.cash, c - s.fund));
  return c;
}
const FIXED_BOTS = {
  fundSaver: {
    desc: 'как saver, но все свободные деньги в фонд ликвидности',
    difficulty: 'depositor',
    year: (s) => { E.act(s, 'lifestyle', 1); E.act(s, 'payCard', s.cash); if (s.cash > 0) E.act(s, 'buyFund', s.cash); },
  },
  termLock: {
    desc: 'подушка в фонде, остальное — срочный вклад на 3 года с продлением',
    difficulty: 'depositor',
    year: (s) => { E.act(s, 'lifestyle', 1); E.act(s, 'payCard', s.cash); topUpFund(s); if (s.cash > 0) E.act(s, 'openTerm', s.cash, 3); },
  },
  bondLadder: {
    desc: 'подушка в фонде, остальное каждый год — облигации на 5 лет',
    difficulty: 'depositor',
    year: (s) => { E.act(s, 'lifestyle', 1); E.act(s, 'payCard', s.cash); topUpFund(s); if (s.cash > 0) E.act(s, 'buyBond', s.cash, 5); },
  },
};
// Налоговый бот: «Новичок», семья и карьера как у базовых, во всех странах. Как investor, но в начале распоряжения деньгами
// продаёт весь индекс и сразу покупает его снова на ту же сумму: фиксирует прибыль (налог с продаж) и сбрасывает срок владения.
// В стране без налога он совпадает с investor до цифры (перекладывание не меняет ни денег, ни RNG).
const TAX_BOTS = {
  churn: {
    desc: 'как investor, но каждый ход продаёт весь индекс и покупает снова',
    year: (s) => {
      if (s.stocks > 0) { const a = s.stocks; E.act(s, 'sellStocks', a); E.act(s, 'buyStocks', a); }
      investorYear(s);
    },
  },
};
// Боты брокера: «Инвестор», семья и карьера как у базовых, только в странах с брокером. Как investor, но рост — у брокера.
// Переводы закрыты (изоляция, валютный контроль) — то, что шло бы к брокеру, идёт на валютный счёт; накопленное не продаётся.
// Неудачная покупка состояние не меняет и в нагрузку планирования не входит.
function buyAbroadOrFx(s, x) {
  if (!(x > 0)) return;
  const r = E.act(s, 'buyAbroad', x);
  if (!r.ok && !E.brokerOpen(s)) E.act(s, 'buyFx', x);
}
const BROKER_BOTS = {
  foreignAll: {
    desc: 'как investor, но всё сверх подушки — в зарубежный индекс (переводы закрыты — в валюту), местного индекса не держит',
    difficulty: 'investor',
    year: (s) => { E.act(s, 'lifestyle', 1); E.act(s, 'payCard', s.cash); topUpCushion(s); buyAbroadOrFx(s, s.cash); },
  },
  foreignHalf: {
    desc: 'подушка на вкладе, остальное пополам в местный и зарубежный индекс (переводы закрыты — в валюту)',
    difficulty: 'investor',
    year: (s) => {
      E.act(s, 'lifestyle', 1); E.act(s, 'payCard', s.cash); topUpCushion(s);
      if (s.cash > 0) E.act(s, 'buyStocks', Math.round(s.cash / 2));
      buyAbroadOrFx(s, s.cash);
    },
  },
};
// Боты отдельных акций: «Инвестор», семья и карьера как у базовых, подушка на вкладе как у investor, только в странах
// с компаниями. Компания выбирается по Engine.sharesView (то, что видит игрок): лучший рост цены за прошлый год (у компании
// без полного года на рынке — 0), при равенстве — первая по порядку отраслей. Нет подходящей компании — деньги в индекс.
// Неудачная покупка состояние не меняет и в нагрузку планирования не входит.
const NEWS_SELL = new RegExp('^' + D.FIRM_TEXT.news.sell + '$'), NEWS_HOLD = new RegExp('^' + D.FIRM_TEXT.news.hold + '$');
function bestFirm(s, skipSignal) {
  const v = E.sharesView(s);
  if (!v) return null;
  let best = null;
  for (const r of v.rows) {
    if (r.gone || (skipSignal && r.signal)) continue;   // значок виден в год сигнала и следующий — «сигнал этого или прошлого года»
    const ret = r.ret == null ? 0 : r.ret;
    if (!best || ret > best.ret) best = { id: r.id, ret };
  }
  return best && best.id;
}
function buySharesOrIndex(s, id) {
  if (!(s.cash > 0)) return;
  if (id != null && E.act(s, 'buyShares', s.cash, id).ok) return;
  investRest(s);
}
const sharesStart = (s) => { E.act(s, 'lifestyle', 1); E.act(s, 'payCard', s.cash); topUpCushion(s); };
const SHARE_BOTS = {
  stockPicker: {
    desc: 'как investor, но всё сверх подушки — в компанию с лучшим ростом за прошлый год; ничего не продаёт, по сигналу держит',
    difficulty: 'investor',
    prefer: NEWS_HOLD,
    year: (s) => { sharesStart(s); buySharesOrIndex(s, bestFirm(s, false)); },
  },
  insiderWatcher: {
    desc: 'как stockPicker, но по сигналу продаёт и не покупает компании с сигналом этого или прошлого года',
    difficulty: 'investor',
    prefer: NEWS_SELL,
    year: (s) => { sharesStart(s); buySharesOrIndex(s, bestFirm(s, true)); },
  },
  oneStock: {
    desc: 'как investor, но всё сверх подушки — в первую по порядку отраслей компанию (место пустует — в индекс); по сигналу держит',
    difficulty: 'investor',
    prefer: NEWS_HOLD,
    year: (s) => {
      sharesStart(s);
      const f = s.firms[0];
      buySharesOrIndex(s, f.state === 'gone' ? null : f.id);
    },
  },
};
const BOTS = Object.assign({}, BASE_BOTS, FAMILY_BOTS, FX_BOTS, FIXED_BOTS, TAX_BOTS, BROKER_BOTS, SHARE_BOTS);
const familyFull = (country) => D.COUNTRIES[country].family === 'full';
const hasFx = (country) => !!D.COUNTRIES[country].fx;
const hasTax = (country) => !!D.COUNTRIES[country].tax;
const hasBroker = (country) => hasFx(country) && !!D.COUNTRIES[country].broker;
// компании — в каждой стране с режимами (тот же признак, по которому движок заводит s.firms)
const hasFirms = (country) => !D.COUNTRIES[country].classic;
const botsFor = (country) => [...Object.keys(BASE_BOTS), ...(familyFull(country) ? Object.keys(FAMILY_BOTS) : []),
  ...(hasFx(country) ? Object.keys(FX_BOTS) : []), ...Object.keys(FIXED_BOTS), ...Object.keys(TAX_BOTS),
  ...(hasBroker(country) ? Object.keys(BROKER_BOTS) : []), ...(hasFirms(country) ? Object.keys(SHARE_BOTS) : [])];

// Нагрузка планирования (вне критериев). Решение — действие бота, изменившее состояние: успешный вызов E.act, кроме
// повторного выбора уже выбранного уровня, и поиск работы без успеха (он тоже тратит попытку). Счётчик оборачивает E.act
// на время шага 2 и снимается в stop().
const SAME = {
  lifestyle: (s, x) => s.lifestyle === x,
  kidSpend: (s, x) => !!s.household && s.household.kidSpend === x,
  kidPlans: (s, x) => !!s.household && s.household.kidPlans === x,
  parentHelp: (s, x) => !!s.parents && s.parents.help === x,
};
function planCounter(s) {
  const act = E.act;
  const c = { n: 0, stop: () => { E.act = act; } };
  E.act = (st, name, ...args) => {
    const same = st === s && SAME[name] && SAME[name](st, args[0]);
    const job0 = st.cooldowns.job;
    const r = act(st, name, ...args);
    if (st === s && !same && (r.ok || (name === 'jobHunt' && st.cooldowns.job !== job0))) c.n++;
    return r;
  };
  return c;
}
// Переводы хода совпали с прошлым ходом по видам и порядку, доли — с точностью 0,1: с кнопкой «Как в прошлом году»
// они — одно решение
function sameAsLast(s) {
  const a = s.plan.moves, b = s.lastPlan;
  // вид перевода — действие и его аргументы после суммы (срок, продление)
  return a.length > 0 && a.length === b.length && a.every((m, i) => m.act === b[i].act && JSON.stringify(m.opt) === JSON.stringify(b[i].opt) &&
    Math.abs(m.share - b[i].share) <= 0.1 + 1e-9);
}
function planLoad(s, ctx, n) {
  const rep = sameAsLast(s) ? n - (s.plan.moves.length - 1) : n;
  ctx.load.plan += n; ctx.load.planRep += rep;
  if (rep > 3) ctx.load.plan3++;
}

function playGame(botName, country, start, seed) {
  const bot = BOTS[botName];
  const s = E.newGame(seed, { country, start, difficulty: bot.difficulty || 'novice' });
  const ctx = { courses: 0, jobs: 0, outUntil: 0, regimes: [], events: 0, familyEvents: 0, years: 0, kidHint: 0,
    load: { news: 0, dec: 0, toast: 0, big: 0, dec3: 0, now2: 0, plan: 0, planRep: 0, plan3: 0 } };
  const where = `${botName}/${country}/${start}/сид ${seed}`;
  const fail = (age, msg) => { throw new Error(`Нарушена целостность: бот ${botName}, страна ${country}, сценарий ${start}, сид ${seed}, возраст ${age}: ${msg}`); };
  let guard = 0;
  const solve = (ev) => {
    if (guard++ > 10) throw new Error(`${where}/возраст ${s.age}: зациклились события`);
    const idx = bot.event ? bot.event(s, ev) : pickSafe(ev, bot.prefer);
    ctx.events++; if (FAMILY_EVENTS.has(ev.id)) ctx.familyEvents++;
    const r = E.resolveEvent(s, idx, ev.id);
    if (!r) throw new Error(`${where}/возраст ${s.age}: не удалось решить событие ${ev.id}`);
    // события года: запись есть, деньги события = рост активов − рост долгов (каждый ключ округлён до рубля)
    const rec = s.yearEvents[s.yearEvents.length - 1];
    if (!rec || rec.id !== ev.id || rec.money !== r.money) fail(s.age, `нет записи события года ${ev.id}`);
    const sum = Object.keys(r.paid).reduce((a, k) => a + (DEBT_KEYS.has(k) ? -r.paid[k] : r.paid[k]), 0);
    if (!isFinite(r.money) || Math.abs(sum - r.money) > 10) fail(s.age, `событие ${ev.id}: деньги ${r.money}, по источникам ${sum}`);
    return r;
  };
  ctx.y1 = []; ctx.y10 = [];
  while (!s.over) {
    ctx.regimes.push(s.macro.regime);
    // доходности облигаций года (для статистики фиксированного дохода)
    ctx.y1.push(s.macro.bondYields[1]); ctx.y10.push(s.macro.bondYields[10]);
    const age = s.age;
    const tl = timelineCheck(s);
    if (tl) fail(age, tl);
    guard = 0;
    // 1. новости года по порядку
    let ev, news = 0;
    while ((ev = E.currentEvent(s)) && ev.kind === 'news') { ctx.load.news++; news++; solve(ev); }
    if (s.phase !== 'plan') fail(age, `после новостей фаза ${s.phase}`);
    // 2. планирование: обучение, поиск работы, семья, деньги; решения считаются вокруг E.act
    const counter = planCounter(s);
    try {
      if (bot.career !== false) career(s, ctx);
      if (bot.family) bot.family(s);
      bot.year(s, ctx);
    } finally { counter.stop(); }
    planLoad(s, ctx, news + counter.n);
    ctx.years++;
    // представления экрана-пульта при планировании — каждый ход
    const vc = viewsCheck(s);
    if (vc) fail(age, vc);
    // экран «Домохозяйство» и подсказка о детях — по бюджету после планирования
    if (s.household) {
      const sc = screenCheck(s);
      if (sc) fail(age, sc);
      if (E.advice(s).some((a) => a.id === 'kids')) ctx.kidHint++;
    }
    // 3. лента: проверка условий, события по порядку очереди
    if (!E.liveYear(s)) fail(age, 'liveYear отказал');
    if (E.act(s, 'lifestyle', s.lifestyle).ok) fail(age, 'действие разрешено на ленте');
    let dec = 0, now = 0;
    while ((ev = E.currentEvent(s))) {
      if (ev.kind === 'news') fail(age, `новость ${ev.id} на ленте`);
      const c0 = s.cursor, stop = E.advance(s, 12);
      const at = ev.stop;
      if (!(stop >= c0 && stop <= 12 && stop <= Math.max(at, c0))) fail(age, `бегунок ${c0} → ${stop}, событие ${ev.id} в ${ev.month}, срок ${ev.deadline}`);
      if (ev.kind === 'toast') ctx.load.toast++; else dec++;
      if (ev.kind === 'now') now++;
      const r = solve(ev);
      // крупное уведомление — остановка ленты окном (year-events-recap)
      if (ev.kind === 'toast' && r.big) ctx.load.big++;
    }
    if (E.advance(s, 12) !== 12) fail(age, `бегунок не дошёл до декабря: ${s.cursor}`);
    ctx.load.dec += dec;
    if (dec >= 3) ctx.load.dec3++;
    if (now >= 2) ctx.load.now2++;
    if (s.pending.length) fail(age, `очередь не пуста перед endYear: ${s.pending.join(', ')}`);
    const ld = laneDebtCheck(s);
    if (ld) fail(age, ld);
    if (!E.endYear(s)) throw new Error(`${where}/возраст ${age}: endYear вернул null`);
    const b = integrity(s);
    if (b) throw new Error(`Нарушена целостность: бот ${botName}, страна ${country}, сценарий ${start}, сид ${seed}, возраст ${age}: ${b}`);
  }
  ctx.kids = s.kids.length;
  ctx.cardYears = s.stats.cardYears;
  // валюта: рост курса за партию, число прыжков, доля валюты в ликвидных сбережениях в конце
  if (s.fx) {
    const liquid = s.cash + s.deposit + E.fxValue(s) + s.stocks;
    ctx.fx = { rateX: s.fx.rate / E.CONFIG.fx.startRate, jumps: s.stats.fxJumps, share: liquid > 0 ? E.fxValue(s) / liquid : 0 };
  }
  return { final: s.final, ctx };
}

const fmtM = (x) => (x / 1e6).toFixed(1).replace('.', ',') + ' млн';
const pad = (x, n) => String(x).padEnd(n);
const lpad = (x, n) => String(x).padStart(n);

function regimeStats(games) {
  const counts = {}; let total = 0, bad = 0; const streaks = [];
  for (const g of games) {
    let run = 0;
    for (const r of g.ctx.regimes) {
      counts[r] = (counts[r] || 0) + 1; total++;
      if (BAD.has(r)) { bad++; run++; } else { if (run) streaks.push(run); run = 0; }
    }
    if (run) streaks.push(run);
  }
  return {
    share: Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, v / total])),
    bad: bad / total,
    streak: streaks.length ? streaks.reduce((a, b) => a + b, 0) / streaks.length : 0,
    pi: med(games.map((g) => g.final.priceIndex)),
  };
}

// Прогон одного сценария в одной стране. Статистика режимов — только по «Выпускнику».
function runCountry(country, start, runs, seed) {
  const rows = {}; const all = []; const fxGames = []; const fixedGames = []; const brokerGames = []; const shareGames = []; const byBot = {};
  for (const name of botsFor(country)) {
    const games = [];
    for (let i = 0; i < runs; i++) games.push(playGame(name, country, start, seed + i));
    byBot[name] = games;
    const f = games.map((g) => g.final);
    const grades = {};
    f.forEach((x) => (grades[x.grade.title] = (grades[x.grade.title] || 0) + 1));
    const top = Object.entries(grades).sort((a, b) => b[1] - a[1])[0];
    rows[name] = {
      nw: med(f.map((x) => x.netWorthReal)), p10: p10(f.map((x) => x.netWorthReal)),
      cov: med(f.map((x) => x.coverage)), happy: med(f.map((x) => x.avgHappy)),
      twin: f.filter((x) => x.netWorthReal >= x.twinReal).length / runs,
      freeAges: f.map((x) => x.startCardFreeAge).filter((a) => a != null),
      grade: `${top[0]} (${Math.round(top[1] / runs * 100)}%)`,
      courses: games.map((g) => g.ctx.courses), jobs: games.map((g) => g.ctx.jobs),
      kids: games.reduce((a, g) => a + g.ctx.kids, 0) / runs,
      kidSpent: f.reduce((a, x) => a + (x.kidSpent || 0), 0) / runs,
      kidHint: games.reduce((a, g) => a + g.ctx.kidHint, 0) / games.reduce((a, g) => a + g.ctx.years, 0),
    };
    // разводы: доля партий с разводом и средняя цена одного развода (в ценах старта)
    const divs = f.flatMap((x) => x.divorces || []);
    rows[name].divorced = f.filter((x) => x.divorces && x.divorces.length).length / runs;
    rows[name].divorceCost = divs.length ? divs.reduce((a, d) => a + d.cost, 0) / divs.length : 0;
    // здоровье: партии с утратой — медиана капитала, среднее число лет с кредиткой, число партий
    const lost = games.filter((g) => g.final.losses && g.final.losses.length);
    rows[name].loss = { n: lost.length, nw: lost.length ? med(lost.map((g) => g.final.netWorthReal)) : null,
      card: lost.length ? lost.reduce((a, g) => a + g.ctx.cardYears, 0) / lost.length : null };
    // родители: партии, где был уход, — медиана капитала, средний доход, потерянный в уходе, число партий
    const cared = games.filter((g) => g.final.parents && g.final.parents.peak === 'care');
    rows[name].care = { n: cared.length, nw: cared.length ? med(cared.map((g) => g.final.netWorthReal)) : null,
      lost: cared.length ? cared.reduce((a, g) => a + g.final.parents.lost, 0) / cared.length : null };
    // события в год считаются по базовым ботам, чтобы семейные боты не сдвигали оценку длины хода
    if (BASE_BOTS[name]) all.push(...games.map((g) => Object.assign(g, { bot: name })));
    if (FX_BOTS[name]) fxGames.push(...games.map((g) => Object.assign(g, { bot: name })));
    if (FIXED_BOTS[name]) fixedGames.push(...games.map((g) => Object.assign(g, { bot: name })));
    if (BROKER_BOTS[name]) brokerGames.push(...games.map((g) => Object.assign(g, { bot: name })));
    if (SHARE_BOTS[name]) shareGames.push(...games.map((g) => Object.assign(g, { bot: name })));
    if (games[0].ctx.fx) rows[name].fxShare = med(games.map((g) => g.ctx.fx.share));
    // налоги и социалка (страны с режимами): медианы уплаченного налога и сбережённого льготой, пособия, доля госпенсии в покрытии
    if (f[0].taxes) rows[name].tax = { paid: med(f.map((x) => x.taxes.paid)), saved: med(f.map((x) => x.taxes.saved)),
      benefit: f.reduce((a, x) => a + x.taxes.benefit, 0) / runs, share: med(f.map((x) => x.taxes.share)) };
  }
  // налоги и социалка по «Выпускнику» в стране с налогом: базовые боты вместе — средние пособия и медиана доли госпенсии
  const taxStats = start === 'graduate' && hasTax(country) ? {
    benefit: all.reduce((a, g) => a + g.final.taxes.benefit, 0) / all.length,
    share: med(all.map((g) => g.final.taxes.share)),
    paid: med(all.map((g) => g.final.taxes.paid)), saved: med(all.map((g) => g.final.taxes.saved)),
  } : null;
  // нагрузка планирования валютных ботов — отдельно (вне критериев)
  const fxYears = fxGames.reduce((a, g) => a + g.ctx.years, 0);
  const FL = (k) => fxGames.reduce((a, g) => a + g.ctx.load[k], 0) / fxYears;
  const fxLoad = fxGames.length ? { plan: FL('plan'), planRep: FL('planRep'), plan3: FL('plan3') } : null;
  // курс по «Выпускнику» (партии fxAll): рост курса и цен за партию, доля лет с прыжком, доля валюты в сбережениях у валютных ботов
  const fxAllGames = fxGames.filter((g) => g.bot === 'fxAll');
  const fxStats = start === 'graduate' && fxAllGames.length ? {
    rateX: med(fxAllGames.map((g) => g.ctx.fx.rateX)), pi: med(fxAllGames.map((g) => g.final.priceIndex)),
    jumpYears: fxAllGames.reduce((a, g) => a + g.ctx.fx.jumps, 0) / fxAllGames.reduce((a, g) => a + g.ctx.years, 0),
    share: Object.fromEntries(Object.keys(FX_BOTS).map((b) => [b, rows[b].fxShare])),
  } : null;
  // нагрузка планирования ботов фиксированного дохода — отдельно (вне критериев)
  const fiYears = fixedGames.reduce((a, g) => a + g.ctx.years, 0);
  const FIL = (k) => fixedGames.reduce((a, g) => a + g.ctx.load[k], 0) / fiYears;
  const fixedLoad = fixedGames.length ? { plan: FIL('plan'), planRep: FIL('planRep'), plan3: FIL('plan3') } : null;
  // фиксированный доход по «Выпускнику»: купоны и проценты срочных вкладов, результат продаж облигаций, сгоревшие проценты
  // (медианы за партию, в ценах старта) у termLock и bondLadder; медианные доходности на 1 и 10 лет по всем годам партий bondLadder
  const fixedStats = start === 'graduate' && fixedGames.length ? {
    bots: Object.fromEntries(['termLock', 'bondLadder'].map((b) => {
      const fx = fixedGames.filter((g) => g.bot === b).map((g) => g.final.fixed);
      return [b, { income: med(fx.map((x) => x.coupons + x.termInterest)), sold: med(fx.map((x) => x.bondSold)), lost: med(fx.map((x) => x.termLost)) }];
    })),
    y1: med(fixedGames.filter((g) => g.bot === 'bondLadder').flatMap((g) => g.ctx.y1)),
    y10: med(fixedGames.filter((g) => g.bot === 'bondLadder').flatMap((g) => g.ctx.y10)),
  } : null;
  // нагрузка планирования ботов брокера — отдельно (вне критериев)
  const brYears = brokerGames.reduce((a, g) => a + g.ctx.years, 0);
  const BRL = (k) => brokerGames.reduce((a, g) => a + g.ctx.load[k], 0) / brYears;
  const brokerLoad = brokerGames.length ? { plan: BRL('plan'), planRep: BRL('planRep'), plan3: BRL('plan3') } : null;
  // мировой рынок по «Выпускнику» (партии foreignAll): средняя реальная доходность в $ за год (геометрическая, с кризисами),
  // доля лет с мировым кризисом, рост мирового и местного индекса за партию в реальных ₽, комиссии и спред, декларация (в ценах старта)
  const faGames = brokerGames.filter((g) => g.bot === 'foreignAll');
  const worldStats = start === 'graduate' && faGames.length ? (() => {
    const A = faGames.map((g) => g.final.abroad);
    return {
      real: med(A.map((x) => Math.pow(x.worldX, 1 / x.years) - 1)),
      crisisYears: A.reduce((a, x) => a + x.crises, 0) / A.reduce((a, x) => a + x.years, 0),
      realAbroad: med(A.map((x) => x.realAbroad)), realStock: med(A.map((x) => x.realStock)),
      fees: med(A.map((x) => x.fees)), decl: med(A.map((x) => x.decl)),
    };
  })() : null;
  // ограничения на деньги за рубежом по «Выпускнику» (вне критериев, кроме 15): в стране с заморозкой — доля партий базовых ботов
  // с изоляцией и лет в ней за партию, у ботов брокера — доли партий с заморозкой и навсегда, медианы замороженного и потерянного
  // (в ценах старта, по партиям с заморозкой), медианы капитала ботов в партиях с изоляцией и без неё; в стране с закрытыми
  // переводами без заморозки — доля лет с закрытыми переводами (базовые боты)
  const B0 = D.COUNTRIES[country].broker;
  const closedSet = new Set((B0 && B0.closed) || []);
  const isoOf = (g) => g.ctx.regimes.includes('isolation');
  const isoStats = start === 'graduate' && B0 && B0.freeze ? (() => {
    const share = all.filter(isoOf).length / all.length;
    const years = all.reduce((a, g) => a + g.ctx.regimes.filter((r) => r === 'isolation').length, 0) / all.length;
    const brk = Object.fromEntries(Object.keys(BROKER_BOTS).map((b) => {
      const F = byBot[b].map((g) => g.final.abroad.frozen);
      const hit = F.filter((x) => x.freezes > 0);
      return [b, { froze: hit.length / F.length, lost: F.filter((x) => x.lost >= 1).length / F.length,
        frozen: hit.length ? med(hit.map((x) => x.frozen)) : 0, lostM: hit.length ? med(hit.map((x) => x.lost)) : 0 }];
    }));
    const split = Object.fromEntries(['investor', 'foreignAll', 'foreignHalf', 'fxAll'].map((b) => {
      const gs = byBot[b], iso = gs.filter(isoOf), no = gs.filter((g) => !isoOf(g));
      return [b, { iso: iso.length ? med(iso.map((g) => g.final.netWorthReal)) : null, no: no.length ? med(no.map((g) => g.final.netWorthReal)) : null, n: iso.length }];
    }));
    return { share, years, brk, split };
  })() : null;
  // нагрузка планирования ботов отдельных акций — отдельно (вне критериев)
  const shYears = shareGames.reduce((a, g) => a + g.ctx.years, 0);
  const SHL = (k) => shareGames.reduce((a, g) => a + g.ctx.load[k], 0) / shYears;
  const shareLoad = shareGames.length ? { plan: SHL('plan'), planRep: SHL('planRep'), plan3: SHL('plan3') } : null;
  // акции компаний по «Выпускнику» (вне критериев, кроме 16): рынок — по партиям investor (рынок от позиций не зависит):
  // бед и банкротств за партию, доля бед с банкротством, сигналов за партию, доля ложных тревог; капитал и P10 четырёх ботов;
  // у ботов отдельных акций — медианы банкротств в портфеле, потерянного и дивидендов (в ценах старта), у insiderWatcher —
  // среднее число продаж по сигналу и доля из них по ложным тревогам
  const firmStats = start === 'graduate' && shareGames.length ? (() => {
    const M = byBot.investor.map((g) => g.final.shares.market);
    const sum = (k) => M.reduce((a, x) => a + x[k], 0);
    const bots = Object.fromEntries(Object.keys(SHARE_BOTS).map((b) => {
      const X = byBot[b].map((g) => g.final.shares);
      const sales = X.reduce((a, x) => a + x.sales, 0);
      return [b, { busts: med(X.map((x) => x.busts)), lost: med(X.map((x) => x.lost)), div: med(X.map((x) => x.div)),
        sales: sales / X.length, salesFalse: sales ? X.reduce((a, x) => a + x.salesFalse, 0) / sales : 0 }];
    }));
    return { troubles: sum('troubles') / M.length, busts: sum('busts') / M.length, bustShare: sum('troubles') ? sum('busts') / sum('troubles') : 0,
      signals: sum('signals') / M.length, fake: sum('signals') ? sum('fake') / sum('signals') : 0, noSignal: sum('noSignal'),
      nw: Object.fromEntries(['investor', ...Object.keys(SHARE_BOTS)].map((b) => [b, { nw: rows[b].nw, p10: rows[b].p10 }])), bots };
  })() : null;
  const closedStats = start === 'graduate' && closedSet.size && !(B0 && B0.freeze) ? {
    share: all.reduce((a, g) => a + g.ctx.regimes.filter((r) => closedSet.has(r)).length, 0) / all.reduce((a, g) => a + g.ctx.regimes.length, 0),
  } : null;
  // лучший бот и критерии 1–13 — только по базовым ботам; лучший по всем ботам страны — для критерия 14
  const best = Object.keys(BASE_BOTS).sort((a, b) => rows[b].cov - rows[a].cov)[0];
  const bestAll = Object.keys(rows).sort((a, b) => rows[b].cov - rows[a].cov)[0];
  const years = all.reduce((a, g) => a + g.ctx.years, 0);
  const events = { perYear: all.reduce((a, g) => a + g.ctx.events, 0) / years, family: all.reduce((a, g) => a + g.ctx.familyEvents, 0) / years };
  // нагрузка событиями на ленте (базовые боты): новости, решения (без уведомлений) и уведомления в год, доли тяжёлых лет
  const L = (k) => all.reduce((a, g) => a + g.ctx.load[k], 0) / years;
  const load = { news: L('news'), dec: L('dec'), toast: L('toast'), big: L('big'), dec3: L('dec3'), now2: L('now2'), plan: L('plan'), planRep: L('planRep'), plan3: L('plan3') };
  const family = familyFull(country);
  return { rows, best, bestAll, runs, events, load, fxLoad, fxStats, fixedLoad, fixedStats, brokerLoad, worldStats, taxStats, isoStats, closedStats, shareLoad, firmStats, family, marriage: family ? marriageStats(all) : null, health: family ? healthStats(all) : null,
    parents: family ? parentStats(all) : null,
    regimes: D.COUNTRIES[country].classic || start !== 'graduate' ? null : regimeStats(all) };
}

// Браки базовых ботов: квадранты (развода не было / был × капитал не ниже / ниже медианы базовых ботов), доля партий с ≥ 2 разводами —
// по всем базовым ботам и без spender (критерий 8: у spender долг и несчастье каждый год, его спираль — урок стратегии, а не дефект механики)
function marriageStats(games) {
  const m = med(games.map((g) => g.final.netWorthReal));
  const q = { keptRich: 0, keptPoor: 0, splitRich: 0, splitPoor: 0 };
  let two = 0, divorced = 0, twoNs = 0, ns = 0;
  for (const g of games) {
    const x = g.final, n = (x.divorces || []).length;
    if (n) divorced++;
    if (n >= 2) two++;
    if (g.bot !== 'spender') { ns++; if (n >= 2) twoNs++; }
    const rich = x.netWorthReal >= m;
    q[(n ? 'split' : 'kept') + (rich ? 'Rich' : 'Poor')]++;
  }
  return { quad: q, median: m, divorced: divorced / games.length, two: two / games.length, twoNoSpender: ns ? twoNs / ns : 0, n: games.length };
}

// Здоровье базовых ботов: тяжёлых болезней за партию, доли партий с инвалидностью и с утратой партнёра (критерий 9)
function healthStats(games) {
  const n = games.length;
  const ill = games.reduce((a, g) => a + (g.final.ill || []).length, 0) / n;
  const disabled = games.filter((g) => (g.final.ill || []).some((x) => x.outcome === 'disabled')).length / n;
  const loss = games.filter((g) => (g.final.losses || []).length).length / n;
  const sudden = games.filter((g) => (g.final.losses || []).some((x) => x.cause === 'sudden')).length / n;
  return { ill, disabled, loss, sudden, n };
}

// Родители у базовых ботов: доли партий с помощью (шаг help или дальше), уходом и утратой (критерий 10), средние траты
// и наследство за партию, средний возраст игрока при начале ухода, нагрузка «сэндвича» — средняя по партиям доля дохода семьи
// в 45–55 лет, ушедшая на детей и родителей
function parentStats(games) {
  const n = games.length;
  const P = games.map((g) => g.final.parents).filter(Boolean);
  const share = (f) => P.filter(f).length / n;
  const ages = P.filter((x) => x.careAge != null).map((x) => x.careAge);
  const sand = P.filter((x) => x.sandIncome > 0).map((x) => (x.sandParents + x.sandKids) / x.sandIncome);
  const sandP = P.filter((x) => x.sandIncome > 0).map((x) => x.sandParents / x.sandIncome);
  const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
  return {
    help: share((x) => x.peak !== 'well'), care: share((x) => x.peak === 'care'), gone: share((x) => x.goneAge != null),
    spent: avg(P.map((x) => x.spent)), inherit: avg(P.map((x) => x.inherit)),
    careAge: ages.length ? avg(ages) : null, careMid: ages.length ? ages.filter((a) => a >= 40 && a <= 58).length / ages.length : null,
    sandwich: sand.length ? avg(sand) : null, sandParents: sandP.length ? avg(sandP) : null, n,
  };
}

function printCountryHead(id) {
  const K = D.COUNTRIES[id];
  console.log(`\n=== ${K.name}${K.motif ? ' (' + K.motif + ')' : ''} [${id}] ===`);
}

function printCountry(id, start, r) {
  console.log(`\n--- ${D.STARTS[start].name} [${start}], партий на бота: ${r.runs} ---`);
  console.log(pad('бот', 10) + lpad('капитал', 11) + lpad('P10', 11) + lpad('покрытие', 10) + lpad('счастье', 9) + lpad('двойник', 9) + '  частое звание');
  for (const [name, x] of Object.entries(r.rows)) {
    console.log(pad(name, 10) + lpad(fmtM(x.nw), 11) + lpad(fmtM(x.p10), 11) + lpad(x.cov.toFixed(2), 10) + lpad(x.happy.toFixed(0), 9) +
      lpad(Math.round(x.twin * 100) + '%', 9) + '  ' + x.grade);
  }
  console.log(`лучший бот (по медиане покрытия): ${r.best}; по всем ботам: ${r.bestAll}`);
  if (r.family) {
    console.log('дети (среднее число / средние траты за партию, млн в ценах старта): ' +
      Object.entries(r.rows).map(([name, x]) => `${name} ${x.kids.toFixed(1).replace('.', ',')} / ${fmtM(x.kidSpent).replace(' млн', '')}`).join(', '));
    console.log('подсказка о детях (доля лет, семейные боты): ' +
      Object.keys(FAMILY_BOTS).map((name) => `${name} ${Math.round(r.rows[name].kidHint * 100)}%`).join(', '));
    console.log('развод (доля партий / средняя цена, млн в ценах старта): ' +
      Object.entries(r.rows).map(([name, x]) => `${name} ${Math.round(x.divorced * 100)}% / ${fmtM(x.divorceCost).replace(' млн', '')}`).join(', '));
    const mq = r.marriage, Q = mq.quad, pc = (x) => Math.round(x / mq.n * 100) + '%';
    console.log(`браки базовых ботов (медиана капитала ${fmtM(mq.median)}): без развода и ≥ медианы ${pc(Q.keptRich)}, без развода и ниже ${pc(Q.keptPoor)}, ` +
      `развод и ≥ медианы ${pc(Q.splitRich)}, развод и ниже ${pc(Q.splitPoor)}; с разводом ${Math.round(mq.divorced * 100)}%, ` +
      `с двумя и больше ${(mq.two * 100).toFixed(1).replace('.', ',')}% (без spender ${(mq.twoNoSpender * 100).toFixed(1).replace('.', ',')}%)`);
    const hs = r.health, p1 = (x) => (x * 100).toFixed(1).replace('.', ',') + '%';
    console.log(`здоровье базовых ботов: тяжёлых болезней за партию ${hs.ill.toFixed(2).replace('.', ',')}, партий с инвалидностью ${p1(hs.disabled)}, ` +
      `с утратой партнёра ${p1(hs.loss)} (внезапной ${p1(hs.sudden)})`);
    console.log('в партиях с утратой (медиана капитала / лет с кредиткой / партий): ' + ['investor', 'lifeInsured', 'noCushion'].map((name) => {
      const x = r.rows[name].loss;
      return `${name} ${x.n ? fmtM(x.nw) : '—'} / ${x.n ? x.card.toFixed(1).replace('.', ',') : '—'} / ${x.n}`;
    }).join(', '));
    const ps = r.parents, p0 = (x) => (x == null ? '—' : Math.round(x * 100) + '%');
    console.log(`родители (базовые боты): помощь ${p0(ps.help)}, уход ${p0(ps.care)}, утрата ${p0(ps.gone)}; траты за партию ${fmtM(ps.spent)}, ` +
      `наследство ${fmtM(ps.inherit)}; начало ухода в среднем в ${ps.careAge == null ? '—' : ps.careAge.toFixed(0)} лет (в 40–58 — ${p0(ps.careMid)}); ` +
      `«сэндвич» 45–55: дети и родители ${p0(ps.sandwich)} дохода семьи (родители ${p0(ps.sandParents)})`);
    console.log('в партиях с уходом (медиана капитала / доход, потерянный в уходе / партий): ' + ['investor', 'selfCare'].map((name) => {
      const x = r.rows[name].care;
      return `${name} ${x.n ? fmtM(x.nw) : '—'} / ${x.n ? fmtM(x.lost) : '—'} / ${x.n}`;
    }).join(', '));
  }
  console.log(`событий в год (базовые боты): ${r.events.perYear.toFixed(2).replace('.', ',')}` + (r.family ? `, из них семейных ${r.events.family.toFixed(2).replace('.', ',')}` : ''));
  if (start === 'graduate') {
    const n = (x) => x.toFixed(2).replace('.', ','), p = (x) => (x * 100).toFixed(1).replace('.', ',') + '%';
    const L = r.load;
    console.log(`нагрузка (базовые боты, вне критериев): новостей в год ${n(L.news)}, решений на ленте ${n(L.dec)}, уведомлений ${n(L.toast)}, из них крупных ${n(L.big)}; ` +
      `лет с ≥3 решениями ${p(L.dec3)}, лет с ≥2 «сейчас» ${p(L.now2)}`);
    console.log(`нагрузка планирования (базовые боты, вне критериев): решений за ход ${n(L.plan)} без повтора, ${n(L.planRep)} с «Как в прошлом году»; ` +
      `ходов с >3 решениями с повтором ${p(L.plan3)} (ориентир ≤ 3 за ход)`);
    if (r.fxLoad) {
      const F = r.fxLoad;
      console.log(`нагрузка планирования (валютные боты, вне критериев): решений за ход ${n(F.plan)} без повтора, ${n(F.planRep)} с «Как в прошлом году»; ` +
        `ходов с >3 решениями с повтором ${p(F.plan3)}`);
    }
    if (r.fxStats) {
      const X = r.fxStats, x = (v) => '×' + (v < 100 ? v.toFixed(1).replace('.', ',') : Math.round(v));
      console.log(`курс (партии fxAll): рост курса за партию ${x(X.rateX)} против роста цен ${x(X.pi)}, лет с прыжком ${p(X.jumpYears)}; ` +
        'доля валюты в сбережениях в конце: ' + Object.entries(X.share).map(([b, v]) => `${b} ${Math.round(v * 100)}%`).join(', '));
    }
    if (r.fixedLoad) {
      const F = r.fixedLoad;
      console.log(`нагрузка планирования (боты фиксированного дохода, вне критериев): решений за ход ${n(F.plan)} без повтора, ${n(F.planRep)} с «Как в прошлом году»; ` +
        `ходов с >3 решениями с повтором ${p(F.plan3)}`);
    }
    if (r.fixedStats) {
      const X = r.fixedStats;
      console.log('фиксированный доход (медианы за партию, млн в ценах старта; купоны и проценты / продажи облигаций / сгорело): ' +
        Object.entries(X.bots).map(([b, v]) => `${b} ${fmtM(v.income).replace(' млн', '')} / ${fmtM(v.sold).replace(' млн', '')} / ${fmtM(v.lost).replace(' млн', '')}`).join(', ') +
        `; доходность облигаций (медиана по годам): 1 год ${p(X.y1)}, 10 лет ${p(X.y10)}`);
    }
    if (r.brokerLoad) {
      const F = r.brokerLoad;
      console.log(`нагрузка планирования (боты брокера, вне критериев): решений за ход ${n(F.plan)} без повтора, ${n(F.planRep)} с «Как в прошлом году»; ` +
        `ходов с >3 решениями с повтором ${p(F.plan3)} (ориентир ≤ 3 за ход)`);
    }
    if (r.worldStats) {
      const W = r.worldStats, x = (v) => '×' + (v < 100 ? v.toFixed(1).replace('.', ',') : Math.round(v));
      console.log(`мировой рынок (партии foreignAll, медианы): реальная доходность в $ ${p(W.real)} в год, лет с мировым кризисом ${p(W.crisisYears)}; ` +
        `за партию в реальных ₽ мировой индекс ${x(W.realAbroad)}, местный ${x(W.realStock)}; комиссии и спред ${fmtM(W.fees)}, декларация ${fmtM(W.decl)}`);
    }
    if (r.taxStats) {
      const T = r.taxStats, m = (v) => fmtM(v).replace(' млн', '');
      const who = [...Object.keys(BASE_BOTS), 'churn', 'fxAll', 'bondLadder', 'foreignAll'].filter((b) => r.rows[b] && r.rows[b].tax);
      console.log('налоги (медианы за партию, млн в ценах старта; уплачено / сберегла льгота): ' +
        who.map((b) => `${b} ${m(r.rows[b].tax.paid)} / ${m(r.rows[b].tax.saved)}`).join(', '));
      console.log(`социалка (базовые боты): пособий за партию в среднем ${fmtM(T.benefit)}, доля госпенсии в покрытии (медиана) ${p(T.share)}; ` +
        `капитал investor ${fmtM(r.rows.investor.nw)} против churn ${fmtM(r.rows.churn.nw)}`);
    }
    if (r.isoStats) {
      const X = r.isoStats, m = (v) => (v == null ? '—' : fmtM(v).replace(' млн', ''));
      console.log(`изоляция (базовые боты): партий с изоляцией ${p(X.share)}, лет в изоляции за партию ${n(X.years)}; заморозки у ботов брокера ` +
        '(партий с заморозкой / с потерей навсегда / медианы заморожено и потеряно, млн в ценах старта): ' +
        Object.entries(X.brk).map(([b, v]) => `${b} ${p(v.froze)} / ${p(v.lost)} / ${m(v.frozen)} и ${m(v.lostM)}`).join(', '));
      console.log('капитал в партиях с изоляцией и без (медианы, млн; партий с изоляцией): ' +
        Object.entries(X.split).map(([b, v]) => `${b} ${m(v.iso)} / ${m(v.no)} (${v.n})`).join(', '));
    }
    if (r.closedStats) console.log(`валютный контроль: лет с закрытыми переводами к брокеру (базовые боты) ${p(r.closedStats.share)}`);
    if (r.shareLoad) {
      const F = r.shareLoad;
      console.log(`нагрузка планирования (боты отдельных акций, вне критериев): решений за ход ${n(F.plan)} без повтора, ${n(F.planRep)} с «Как в прошлом году»; ` +
        `ходов с >3 решениями с повтором ${p(F.plan3)} (ориентир ≤ 3 за ход)`);
    }
    if (r.firmStats) {
      const X = r.firmStats, m = (v) => fmtM(v).replace(' млн', '');
      console.log(`акции компаний (рынок, за партию): бед ${n(X.troubles)}, банкротств ${n(X.busts)} (${p(X.bustShare)} бед), сигналов ${n(X.signals)}, ` +
        `ложных тревог ${p(X.fake)}, банкротств без сигнала ${X.noSignal}; капитал / P10: ` +
        Object.entries(X.nw).map(([b, v]) => `${b} ${m(v.nw)} / ${m(v.p10)}`).join(', '));
      console.log('боты отдельных акций (медианы за партию; банкротств в портфеле / потеряно / дивиденды, млн в ценах старта): ' +
        Object.entries(X.bots).map(([b, v]) => `${b} ${v.busts} / ${m(v.lost)} / ${m(v.div)}`).join(', ') +
        `; insiderWatcher: продаж по сигналу ${n(X.bots.insiderWatcher.sales)} за партию, из них по ложной тревоге ${p(X.bots.insiderWatcher.salesFalse)}`);
    }
  }
  // «Должник»: медиана возраста, в котором бот сам закрыл стартовый долг (только по закрывшим), и доля партий без закрытия
  if (start === 'debtor') {
    const parts = Object.entries(r.rows).map(([name, x]) => {
      const never = Math.round((1 - x.freeAges.length / r.runs) * 100);
      return `${name} — ${x.freeAges.length ? med(x.freeAges) : 'нет'} (без закрытия ${never}%)`;
    });
    console.log(`стартовый долг закрыт (медиана возраста): ${parts.join(', ')}`);
  }
  if (r.regimes) {
    const g = r.regimes;
    const share = Object.entries(g.share).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${D.REGIMES[k].name} ${(v * 100).toFixed(0)}%`).join(', ');
    console.log(`режимы: ${share}`);
    console.log(`плохие годы: ${(g.bad * 100).toFixed(0)}%, средняя плохая полоса ${g.streak.toFixed(1)} г., медианный рост цен ×${g.pi < 100 ? g.pi.toFixed(1) : Math.round(g.pi)}`);
  }
}

// res[страна][сценарий]. Критерии 1–5 — по «Выпускнику», 6 — по остальным сценариям.
function criteria(all) {
  const res = Object.fromEntries(COUNTRY_IDS.map((c) => [c, all[c].graduate]));
  const out = [];
  const add = (name, pass, detail) => out.push({ name, pass, detail });
  const regimeIds = COUNTRY_IDS.filter((c) => !D.COUNTRIES[c].classic);
  const bests = regimeIds.map((c) => res[c].best);
  add('1. лучший бот зависит от страны', new Set(bests).size > 1, regimeIds.map((c, i) => `${c}: ${bests[i]}`).join(', '));
  add('2. медиана капитала spender < 0 везде', COUNTRY_IDS.every((c) => res[c].rows.spender.nw < 0),
    COUNTRY_IDS.map((c) => `${c}: ${fmtM(res[c].rows.spender.nw)}`).join(', '));
  add('3. panic беднее investor везде', COUNTRY_IDS.every((c) => res[c].rows.panic.nw < res[c].rows.investor.nw),
    COUNTRY_IDS.map((c) => `${c}: ${fmtM(res[c].rows.panic.nw)} < ${fmtM(res[c].rows.investor.nw)}`).join(', '));
  const ch = res.chronic.rows[res.chronic.best].cov;
  add(`4. в chronic покрытие лучшего бота ≥ ${MIN_CHRONIC_COVERAGE}`, ch >= MIN_CHRONIC_COVERAGE, `${res.chronic.best}: ${ch.toFixed(2)}`);
  const inBand = (v, t) => v >= t * (1 - TOL) && v <= t * (1 + TOL);
  add('5. плохие годы и полосы в коридорах ±30%', regimeIds.every((c) => inBand(res[c].regimes.bad, TARGETS[c].bad) && inBand(res[c].regimes.streak, TARGETS[c].streak)),
    regimeIds.map((c) => `${c}: ${(res[c].regimes.bad * 100).toFixed(0)}% (цель ${TARGETS[c].bad * 100}%), ${res[c].regimes.streak.toFixed(1)} г. (цель ${TARGETS[c].streak})`).join('; '));
  const cells = [];
  for (const st of START_IDS.filter((x) => x !== 'graduate')) {
    for (const c of COUNTRY_IDS) {
      const r = all[c][st];
      cells.push({ c, st, best: r.best, cov: r.rows[r.best].cov });
    }
  }
  const bad6 = cells.filter((x) => x.cov < MIN_START_COVERAGE);
  add(`6. каждый сценарий проходим: покрытие лучшего бота ≥ ${MIN_START_COVERAGE}`, bad6.length === 0,
    (bad6.length ? 'не проходимы: ' + bad6.map((x) => `${D.COUNTRIES[x.c].name} + ${D.STARTS[x.st].name} (${x.best}: ${x.cov.toFixed(2)})`).join(', ') + '; все: ' : '') +
    cells.map((x) => `${x.c}/${x.st}: ${x.best} ${x.cov.toFixed(2)}`).join(', '));
  // 7–8: браки базовых ботов в странах с полной семьёй, «Выпускник»
  const famIds = COUNTRY_IDS.filter((c) => familyFull(c));
  const QN = { keptRich: 'без развода, ≥ медианы', keptPoor: 'без развода, ниже медианы', splitRich: 'развод, ≥ медианы', splitPoor: 'развод, ниже медианы' };
  const empty = famIds.flatMap((c) => Object.keys(QN).filter((k) => res[c].marriage.quad[k] === 0).map((k) => `${D.COUNTRIES[c].name}: ${QN[k]}`));
  add('7. в странах с полной семьёй непусты все четыре квадранта браков', empty.length === 0,
    (empty.length ? 'пустые: ' + empty.join(', ') + '; ' : '') + famIds.map((c) => `${c}: ` + Object.keys(QN).map((k) => res[c].marriage.quad[k]).join('/')).join(', '));
  add(`8. партий с двумя разводами и больше ≤ ${MAX_TWO_DIVORCES * 100}% (базовые боты без spender)`, famIds.every((c) => res[c].marriage.twoNoSpender <= MAX_TWO_DIVORCES),
    famIds.map((c) => `${c}: ${(res[c].marriage.twoNoSpender * 100).toFixed(1)}% (со spender ${(res[c].marriage.two * 100).toFixed(1)}%)`).join(', '));
  // 9: утрата партнёра у базовых ботов — в коридоре в каждой стране с полной семьёй, в Сырьевой чаще, чем в Стабильной
  const lossOf = (c) => res[c].health.loss;
  const outBand = famIds.filter((c) => lossOf(c) < LOSS_BAND[0] || lossOf(c) > LOSS_BAND[1]);
  const order9 = !res.commodity || !res.stable || lossOf('commodity') > lossOf('stable');
  add(`9. утрата партнёра у базовых ботов ${LOSS_BAND[0] * 100}–${LOSS_BAND[1] * 100}% и в Сырьевой чаще, чем в Стабильной`, outBand.length === 0 && order9,
    (outBand.length ? 'вне коридора: ' + outBand.map((c) => `${D.COUNTRIES[c].name} ${(lossOf(c) * 100).toFixed(1)}%`).join(', ') + '; ' : '') +
    (order9 ? '' : 'в Сырьевой не чаще, чем в Стабильной; ') + famIds.map((c) => `${c}: ${(lossOf(c) * 100).toFixed(1)}%`).join(', '));
  // 10: уход за родителями у базовых ботов — в коридоре в каждой стране с полной семьёй, траты на родителей в Хронической выше, чем в Стабильной
  const careOf = (c) => res[c].parents.care, spentOf = (c) => res[c].parents.spent;
  const out10 = famIds.filter((c) => careOf(c) < CARE_BAND[0] || careOf(c) > CARE_BAND[1]);
  const order10 = !res.chronic || !res.stable || spentOf('chronic') > spentOf('stable');
  add(`10. уход за родителями у базовых ботов ${CARE_BAND[0] * 100}–${CARE_BAND[1] * 100}% и траты на родителей в Хронической выше, чем в Стабильной`, out10.length === 0 && order10,
    (out10.length ? 'вне коридора: ' + out10.map((c) => `${D.COUNTRIES[c].name} ${(careOf(c) * 100).toFixed(1)}%`).join(', ') + '; ' : '') +
    (order10 ? '' : 'в Хронической траты не выше, чем в Стабильной; ') + famIds.map((c) => `${c}: ${(careOf(c) * 100).toFixed(1)}%, ${fmtM(spentOf(c))}`).join(', '));
  // 11: валюта защищает в Хронической и проигрывает вкладу в Стабильной (медианы реального капитала fxAll и saver); Сырьевая — для справки
  const fxIds = COUNTRY_IDS.filter((c) => hasFx(c));
  const fxv = (c) => res[c].rows.fxAll.nw, sv = (c) => res[c].rows.saver.nw;
  add('11. fxAll богаче saver в Хронической и беднее в Стабильной', fxv('chronic') > sv('chronic') && fxv('stable') < sv('stable'),
    fxIds.map((c) => `${c}${c === 'commodity' ? ' (справка)' : ''}: fxAll ${fmtM(fxv(c))} / saver ${fmtM(sv(c))}`).join(', '));
  // 12: облигации лучше вклада при спокойных ставках (Стабильная) и проигрывают валюте при хронической инфляции;
  // Сырьевая, «Обычная» и fundSaver против saver — для справки
  const bl = (c) => res[c].rows.bondLadder.nw, fa = (c) => res[c].rows.fundSaver.nw;
  add('12. bondLadder богаче saver в Стабильной и беднее fxAll в Хронической', bl('stable') > sv('stable') && bl('chronic') < fxv('chronic'),
    `stable: bondLadder ${fmtM(bl('stable'))} / saver ${fmtM(sv('stable'))}; chronic: bondLadder ${fmtM(bl('chronic'))} / fxAll ${fmtM(fxv('chronic'))}; ` +
    'справка: ' + COUNTRY_IDS.filter((c) => c === 'commodity' || c === 'classic').map((c) => `${c}: bondLadder ${fmtM(bl(c))} / saver ${fmtM(sv(c))}`).join(', ') +
    '; fundSaver / saver: ' + COUNTRY_IDS.map((c) => `${c} ${fmtM(fa(c))} / ${fmtM(sv(c))}`).join(', '));
  // 13: частые перекладывания платят налог (churn беднее investor в Стабильной и Сырьевой; Хроническая — для справки),
  // а доля госпенсии в покрытии у базовых ботов растёт в порядке Хроническая < Сырьевая < Стабильная
  const ch13 = (c) => res[c].rows.churn.nw, inv = (c) => res[c].rows.investor.nw, sh = (c) => res[c].taxStats.share;
  const pass13 = ch13('stable') < inv('stable') && ch13('commodity') < inv('commodity') && sh('chronic') < sh('commodity') && sh('commodity') < sh('stable');
  const pc = (x) => (x * 100).toFixed(1).replace('.', ',') + '%';
  add('13. churn беднее investor в Стабильной и Сырьевой, доля госпенсии: Хроническая < Сырьевая < Стабильная', pass13,
    regimeIds.map((c) => `${c}${c === 'chronic' ? ' (справка)' : ''}: churn ${fmtM(ch13(c))} / investor ${fmtM(inv(c))}`).join(', ') +
    '; доля госпенсии: ' + regimeIds.map((c) => `${c} ${pc(sh(c))}`).join(', '));
  // 14: мировой рынок спасает от слабой экономики (foreignAll богаче investor в Хронической), а в сильной комиссии и декларация
  // делают его хуже своего индекса (беднее в Стабильной); лучший бот по всем ботам страны — не один и тот же везде.
  // Сырьевая и foreignHalf — для справки
  const fw = (c) => res[c].rows.foreignAll.nw, fh = (c) => res[c].rows.foreignHalf.nw;
  const bestsAll = regimeIds.map((c) => res[c].bestAll);
  add('14. foreignAll богаче investor в Хронической и беднее в Стабильной, лучший по всем ботам зависит от страны',
    fw('chronic') > inv('chronic') && fw('stable') < inv('stable') && new Set(bestsAll).size > 1,
    regimeIds.map((c) => `${c}${c === 'commodity' ? ' (справка)' : ''}: foreignAll ${fmtM(fw(c))} / investor ${fmtM(inv(c))} (foreignHalf ${fmtM(fh(c))})`).join(', ') +
    '; лучший по всем ботам: ' + regimeIds.map((c, i) => `${c}: ${bestsAll[i]}`).join(', '));
  // 15: изоляция в 25–45% партий Сырьевой (базовые боты); в партиях Сырьевой с изоляцией медиана foreignHalf не ниже foreignAll
  // (деньги в одной чужой стране — тоже риск одной страны: диверсификация по юрисдикциям окупается там, где этот риск случился).
  // По всем партиям, foreignHalf против investor и P10 — для справки (решение автора 2026-11-14, BALANCE.md)
  const iso = res.commodity.isoStats, S15 = iso.split, brIds = COUNTRY_IDS.filter((c) => hasBroker(c));
  add(`15. изоляция в ${ISO_BAND[0] * 100}–${ISO_BAND[1] * 100}% партий Сырьевой, в партиях с изоляцией foreignHalf ≥ foreignAll`,
    iso.share >= ISO_BAND[0] && iso.share <= ISO_BAND[1] && S15.foreignHalf.iso >= S15.foreignAll.iso,
    `изоляция в ${(iso.share * 100).toFixed(1)}% партий; с изоляцией (${S15.foreignAll.n}): foreignHalf ${fmtM(S15.foreignHalf.iso)} / foreignAll ${fmtM(S15.foreignAll.iso)}; ` +
    `справка — все партии commodity: foreignHalf ${fmtM(fh('commodity'))} / foreignAll ${fmtM(fw('commodity'))}, P10 ${fmtM(res.commodity.rows.foreignHalf.p10)} / ${fmtM(res.commodity.rows.foreignAll.p10)}; ` +
    'foreignHalf / investor: ' + brIds.map((c) => `${c} ${fmtM(fh(c))} / ${fmtM(inv(c))}`).join(', '));
  // 16: выбор акций в среднем проигрывает индексу (stockPicker беднее investor), сигналы стоят внимания (insiderWatcher богаче
  // stockPicker), одна компания может уничтожить портфель (P10 oneStock ≤ ONE_STOCK_P10 × P10 investor) — в каждой стране с режимами
  const R16 = (c, b) => res[c].rows[b];
  const pass16 = regimeIds.every((c) => R16(c, 'stockPicker').nw < inv(c) && R16(c, 'insiderWatcher').nw > R16(c, 'stockPicker').nw &&
    R16(c, 'oneStock').p10 <= ONE_STOCK_P10 * R16(c, 'investor').p10);
  add(`16. stockPicker беднее investor, insiderWatcher богаче stockPicker, P10 oneStock ≤ ${ONE_STOCK_P10} × P10 investor — в каждой стране с режимами`, pass16,
    regimeIds.map((c) => `${c}: stockPicker ${fmtM(R16(c, 'stockPicker').nw)} / investor ${fmtM(inv(c))} / insiderWatcher ${fmtM(R16(c, 'insiderWatcher').nw)}, ` +
      `P10 oneStock ${fmtM(R16(c, 'oneStock').p10)} / investor ${fmtM(R16(c, 'investor').p10)}`).join('; '));
  return out;
}

function main(o) {
  const errs = validateCountries();
  if (errs.length) { console.error('Ошибка в данных стран:\n  ' + errs.join('\n  ')); process.exit(2); }
  const ids = o.country === 'all' ? COUNTRY_IDS : [o.country];
  for (const c of ids) if (!D.COUNTRIES[c]) { console.error('Неизвестная страна: ' + c + ' (есть: ' + COUNTRY_IDS.join(', ') + ')'); process.exit(2); }
  const starts = o.start === 'all' ? START_IDS : [o.start];
  for (const st of starts) if (!D.STARTS[st]) { console.error('Неизвестный сценарий: ' + st + ' (есть: ' + START_IDS.join(', ') + ')'); process.exit(2); }
  console.log(`Боты: ${Object.keys(BASE_BOTS).length} базовых + ${Object.keys(FAMILY_BOTS).length} семейных (только в странах с полной семьёй) + ` +
    `${Object.keys(FX_BOTS).length} валютных («Вкладчик», только в странах с валютой) + ${Object.keys(FIXED_BOTS).length} фиксированного дохода («Вкладчик», все страны) + ${Object.keys(TAX_BOTS).length} налоговый (churn, все страны) + ${Object.keys(BROKER_BOTS).length} брокера («Инвестор», страны с брокером) + ${Object.keys(SHARE_BOTS).length} отдельных акций («Инвестор», страны с компаниями), партий на бота: ${o.runs}, сиды ${o.seed}–${o.seed + o.runs - 1}, сценарии: ${starts.join(', ')}`);
  const res = {};
  for (const c of ids) {
    printCountryHead(c);
    res[c] = {};
    for (const st of starts) { res[c][st] = runCountry(c, st, o.runs, o.seed); printCountry(c, st, res[c][st]); }
  }
  if (o.country !== 'all' || o.start !== 'all') { console.log('\nКритерии баланса проверяются только при прогоне по всем странам и всем сценариям.'); return 0; }
  console.log('\n=== Критерии баланса ===');
  const cr = criteria(res);
  for (const x of cr) console.log(`${x.pass ? 'PASS' : 'FAIL'}  ${x.name}\n      ${x.detail}`);
  const failed = cr.filter((x) => !x.pass).length;
  console.log(failed ? `\nFAIL: не выполнено критериев — ${failed}` : '\nPASS: все критерии выполнены');
  return failed ? 1 : 0;
}

// ---------- Точка входа ----------
if (require.main === module) {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.legacy) {
    const errs = validateCountries();
    if (errs.length) { console.error('Ошибка в данных стран:\n  ' + errs.join('\n  ')); process.exit(2); }
    legacyMain();
  }
  else {
    try { process.exitCode = main(opts); }
    catch (e) { console.error('\nОШИБКА: ' + e.message); process.exit(1); }
  }
}

module.exports = { BOTS, BASE_BOTS, FAMILY_BOTS, FX_BOTS, FIXED_BOTS, TAX_BOTS, BROKER_BOTS, SHARE_BOTS, playGame, integrity, firmsCheck, screenCheck, runCountry, criteria, printCountry, validateCountries, validateFirms };
