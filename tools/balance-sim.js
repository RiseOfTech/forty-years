/* Баланс: 4 стратегии ботов × 200 партий. Запуск: node tools/balance-sim.js */
const E = require('../js/engine.js');
const bad = (s) => { for (const k of ['cash','deposit','stocks','card','salary','happiness','priceIndex']) if (!isFinite(s[k])) return k; if (s.cash < -1) return 'negcash'; return null; };
const strategies = {
  spender: (s) => { E.act(s,'lifestyle',3); },
  saver: (s) => { E.act(s,'lifestyle',1); E.act(s,'payCard',s.cash); E.act(s,'deposit',s.cash); },
  typical: (s) => {
    let best=0; for(let i=0;i<4;i++){ s.lifestyle=i; const b=E.budget(s); if(b.balance>=0.1*b.income) best=i; }
    E.act(s,'lifestyle',best); E.act(s,'payCard',s.cash); E.act(s,'deposit',s.cash);
  },
  investor: (s) => {
    E.act(s,'lifestyle',1); E.act(s,'payCard',s.cash);
    const b=E.budget(s); const cushion=(b.expenses+b.loans)/2;
    if (s.deposit < cushion) E.act(s,'deposit',Math.min(s.cash,cushion-s.deposit));
    if (s.cooldowns.course===0 && s.age<45) E.act(s,'course');
    if (s.cooldowns.job===0 && s.age<50) E.act(s,'jobHunt');
    E.act(s,'buyStocks',s.cash);
  },
};
for (const [name, strat] of Object.entries(strategies)) {
  const res=[]; const grades={};
  for (let i=0;i<200;i++){
    const s=E.newGame(1000+i);
    while(!s.over){
      let guard=0;
      while(s.pending.length && guard++<10){ const ev=E.currentEvent(s); let idx=ev.choices.findIndex(c=>!c.disabled); if(name==='investor'){ const n=ev.choices.length; idx = ev.choices.findIndex((c,j)=>!c.disabled && (/Отказ|Пропуст|Не покуп|Положить|Ничего|Обойтись|Старый|Всё в|Всё отлож|Вежливо|Остаться|Подать|Купить квартиру/.test(c.label))); if(idx<0) idx=ev.choices.findIndex(c=>!c.disabled);} const r=E.resolveEvent(s,idx); if(!r) throw new Error('resolve failed '+ev.id); }
      strat(s);
      const r=E.endYear(s); if(!r) throw new Error('endYear null');
      const b=bad(s); if(b) throw new Error(name+' seed '+(1000+i)+' bad '+b+' age '+s.age);
    }
    res.push(s.final); grades[s.final.grade.title]=(grades[s.final.grade.title]||0)+1;
  }
  const med=a=>{a=[...a].sort((x,y)=>x-y);return a[a.length>>1]};
  console.log(name.padEnd(9),'median NW real',Math.round(med(res.map(f=>f.netWorthReal))/1e3)+'k','cov',med(res.map(f=>f.coverage)).toFixed(2),'happy',med(res.map(f=>f.avgHappy)).toFixed(0),'twin',Math.round(med(res.map(f=>f.twinReal))/1e3)+'k','PI',med(res.map(f=>f.priceIndex)).toFixed(1));
  console.log('   ',JSON.stringify(grades));
}
