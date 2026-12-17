/* Headless-проверка «нервного тика» сундука-мимика (идея №80 бэклога):
   единственный видимый признак мимика — едва заметный зуб из-под крышки;
   ПРИЗЕМЛИВШИЙСЯ мимик изредка дёргается (раз в 4–7 с на ~0.25 с крышка
   подпрыгивает на 1–2 px и зуб на миг становится заметнее). Фаза — ЧИСТАЯ
   функция this.time и Math.round(cr.x): состояние не вводится, протокол не
   тронут, обе стороны MP считаются из одних и тех же данных.
   Проверки:
   - структура: константы MIMIC_TWITCH_* в render.js, гейт landed && mimic,
     drawCrate по-прежнему вызывается из render();
   - фаза: у приземлившегося мимика есть окна тика; длительность ≈ 0.25 с,
     пик крышки ≈ MIMIC_TWITCH_LIFT/10, промежуток между тиками ∈ [4, 7] с,
     за окнами open === 0 (тик РЕЖЕ, чем «подсказка» — баланс из идеи);
   - детерминизм: одно время + один x → одинаковые вызовы (пауза/пересчёт
     кадра не дрейфуют); разные x → разные фазы (сундуки не дрожат хором);
   - зуб: вне тика альфа ровно 0.8 и кончик y=1 (регрессия прежнего вида),
     на пике тика альфа → 1 и кончик вытянут (зуб «заметнее на миг»);
   - гейты: не-мимик, падающий мимик и золотой ящик — тишина (open === 0
     всегда); зуб у не-мимика не рисуется вовсе;
   - состояние: drawCrate НЕ мутирует cr (никаких полей тика в сундуке);
   - протокол: sc снапшота — те же 5 полей (Math.round по x/y);
   - смоук: 4 вида ящиков × 30 времён без исключений + 120 кадров update().
   На HEAD без фичи констант и окон тика нет — проверки фичи падают без
   крахов (typeof-гейты, захват open через обёртку _chestLid работает в обе
   стороны). грузит js/util.js + weapons.js + terrain.js + game.js + fx.js +
   ai.js + crates.js + combat.js + render.js в vm (DOM-заглушки) — образец
   test-hitmarker.js. */
'use strict';
const fs = require('fs');
const vm = require('vm');
const path = require('path');

let pass = 0, fail = 0;
function t(name, cond, detail) {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { fail++; console.log('FAIL  ' + name + (detail ? ' — ' + detail : '')); }
}

/* ---- записывающий ctx (как в test-hitmarker): вызовы уходят в calls ---- */
function mkRecCtx(calls) {
  const target = {};
  return new Proxy(target, {
    get(tg, p) {
      if (p in tg) return tg[p];
      if (p === 'createRadialGradient' || p === 'createLinearGradient')
        return () => ({ addColorStop() {} });
      return (...args) => { calls.push({ op: p, args }); };
    },
    set(tg, p, v) { tg[p] = v; calls.push({ op: 'set:' + p, value: v }); return true; },
  });
}
const calls = [];
const recCtx = mkRecCtx(calls);
/* no-op ctx для смоука */
const fakeCtx = new Proxy({}, {
  get(tg, p) {
    if (p === 'createRadialGradient' || p === 'createLinearGradient')
      return () => ({ addColorStop() {} });
    if (typeof p === 'string' && !(p in tg)) return () => {};
    return tg[p];
  },
  set(tg, p, v) { tg[p] = v; return true; },
});
const fakeCanvas = { width: 1280, height: 720, getContext: () => fakeCtx, style: {} };

const ctx = vm.createContext({
  console,
  calls,
  __recCtx: recCtx,
  document: {
    getElementById: () => fakeCanvas,
    createElement: () => ({ width: 0, height: 0, getContext: () => mkRecCtx([]), style: {} }),
    addEventListener: () => {},
    body: { appendChild() {}, style: {} },
  },
  window: { addEventListener: () => {}, devicePixelRatio: 1 },
  localStorage: { getItem: () => null, setItem: () => {} },
  performance: { now: () => 0 },
});
const root = path.join(__dirname, '..');
for (const f of ['util.js', 'weapons.js', 'terrain.js', 'game.js', 'fx.js', 'ai.js', 'crates.js', 'combat.js', 'render.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, 'js', f), 'utf8'), ctx, { filename: f });
}

/* глушим звук (конвенция отладки) */
vm.runInContext(`Sfx.ensure = function () { return false; };`, ctx);
const ev = (expr) => vm.runInContext(expr, ctx);

/* ---- хелперы в контексте ---- */
vm.runInContext(`
  /* захват open крышки: drawCrate зовёт _chestLid ровно один раз за кадр */
  globalThis.__lidOpens = [];
  (function () {
    const orig = Game.prototype._chestLid;
    Game.prototype._chestLid = function (c2, open, jaw, gold) {
      globalThis.__lidOpens.push(open);
      return orig.call(this, c2, open, jaw, gold);
    };
  })();
  /* нарисовать ящик при времени time; вернуть open крышки, альфу и кончик зуба */
  globalThis.drawCrateAt = function (time, cr) {
    calls.length = 0;
    globalThis.__lidOpens.length = 0;
    const g = Object.create(Game.prototype);
    g.time = time;
    g.drawCrate(globalThis.__recCtx, cr);
    let toothAlpha = null, toothTipY = null;
    for (const c of calls) {
      if (c.op === 'set:fillStyle' && String(c.value).indexOf('rgba(242,238,228') === 0) {
        const m = String(c.value).match(/rgba\\(242,238,228,([\\d.]+)\\)/);
        if (m) toothAlpha = parseFloat(m[1]);
      }
      if (c.op === 'lineTo' && c.args[0] === 6.5) toothTipY = c.args[1];
    }
    return {
      open: globalThis.__lidOpens.length ? globalThis.__lidOpens[globalThis.__lidOpens.length - 1] : 0,
      lidN: globalThis.__lidOpens.length,
      toothAlpha, toothTipY,
    };
  };
  /* скан окна тика:[list {start, end, max}] на [t0, t1] с шагом step */
  globalThis.scanWindows = function (cr, t0, t1, step) {
    const wins = [];
    let cur = null;
    for (let time = t0; time <= t1 + 1e-9; time += step) {
      const open = globalThis.drawCrateAt(time, cr).open;
      if (open > 0) {
        if (!cur) cur = { start: time, end: time, max: open };
        else { cur.end = time; cur.max = Math.max(cur.max, open); }
      } else if (cur) { wins.push(cur); cur = null; }
    }
    if (cur) wins.push(cur);
    return wins;
  };
  /* игра-заглушка для снапшота (образец test-hitmarker: ровная земля) */
  globalThis.mkGame = function (mode) {
    const g = new Game();
    g.state = 'playing'; g.phase = 'aim'; g.mode = mode || 'ai';
    g.turnTeam = 0; g.turnIdx = 0;
    g.terrain = {
      w: 5200, h: 1500,
      isSolid: (x, y) => y >= 600,
      groundY: (x, fromY, maxDrop) => {
        const y0 = Math.max(0, fromY | 0);
        const y1 = Math.min(1500, (fromY + (maxDrop === undefined ? 500 : maxDrop)) | 0);
        for (let y = y0; y < y1; y++) if (y >= 600) return y;
        return null;
      },
      slipProfile: () => ({ hw: 10, cols: [] }),
      explode: () => ({ removed: 0, floods: [] }),
      surfaceY: () => 600,
    };
    g.onToast = () => {};
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
    g.wind = 0;
    g.crateWait = 999; g.turnCount = 0;
    return g;
  };
  globalThis.mkCrate = function (over) {
    return Object.assign({ x: 1234, y: 500, vy: 0, t: 0, landed: true, mimic: false, golden: false, w: 3 }, over || {});
  };
  globalThis.CONST = function (name) {
    try { return eval(name); } catch (e) { return null; }
  };
`, ctx);

/* =====================================================================
   0. Структура: константы, гейт, вызов из render()
   ===================================================================== */
const srcRender = fs.readFileSync(path.join(root, 'js', 'render.js'), 'utf8');
t('структура: константы MIMIC_TWITCH_MIN/MAX/T/LIFT в render.js',
  srcRender.includes('const MIMIC_TWITCH_MIN') && srcRender.includes('const MIMIC_TWITCH_MAX') &&
  srcRender.includes('const MIMIC_TWITCH_T') && srcRender.includes('const MIMIC_TWITCH_LIFT'));
t('структура: гейт тика — landed && mimic',
  /if \(cr\.landed && cr\.mimic\)/.test(srcRender));
t('структура: фаза от this.time и округлённого x (детерминизм, конвенция визуала)',
  srcRender.includes('Math.imul(Math.round(cr.x)') && srcRender.includes('this.time + off'));
t('структура: render() по-прежнему зовёт drawCrate для каждого ящика',
  srcRender.includes('for (const cr of this.crates) this.drawCrate(ctx, cr);'));
const cMin = ev('CONST("MIMIC_TWITCH_MIN")'), cMax = ev('CONST("MIMIC_TWITCH_MAX")');
const cT = ev('CONST("MIMIC_TWITCH_T")'), cLift = ev('CONST("MIMIC_TWITCH_LIFT")');
t('структура: значения констант — тик РЕЖЕ и СКРОМНЕЕ «подсказки» (4–7 с, 0.25 с, ≤2 px)',
  cMin !== null && cMax !== null && cT !== null && cLift !== null &&
  cMin >= 3 && cMin <= 5 && cMax >= 6 && cMax <= 9 && cT > 0.1 && cT <= 0.4 && cLift > 0.5 && cLift <= 2.5,
  `min=${cMin} max=${cMax} T=${cT} lift=${cLift}`);

/* =====================================================================
   1. Фаза тика: окна, длительность, пик, промежуток, детерминизм
   ===================================================================== */
const s1 = ev(`
  globalThis.e1 = (function () {
    const out = {};
    const cr = mkCrate({ mimic: true });
    const step = 0.005;
    const wins = scanWindows(cr, 0, 15, step);
    out.nWin = wins.length;
    out.durs = wins.map(w => w.end - w.start);
    out.maxes = wins.map(w => w.max);
    out.gaps = wins.slice(1).map((w, i) => w.start - wins[i].start);
    /* детерминизм: одно время + один x → одинаковые вызовы */
    const a = drawCrateAt(2.345, cr), b = drawCrateAt(2.345, mkCrate({ mimic: true }));
    out.det = a.open === b.open && a.toothAlpha === b.toothAlpha && a.toothTipY === b.toothTipY;
    /* разные x — разные фазы: сундуки не дрожат хором */
    const starts = new Set(), gapsSet = new Set();
    for (let x = 1000; x < 1050; x++) {
      const w = scanWindows(mkCrate({ mimic: true, x }), 0, 15, 0.02);
      if (w.length) { starts.add(Math.round(w[0].start * 20) / 20); if (w.length > 1) gapsSet.add(Math.round((w[1].start - w[0].start) * 20) / 20); }
    }
    out.distinctStarts = starts.size;
    out.distinctGaps = gapsSet.size;
    return out;
  })();
`);
t('фаза: у приземлившегося мимика за 15 с есть 2–4 тика (промежуток 4–7 с)',
  s1.nWin >= 2 && s1.nWin <= 4, 'окон: ' + s1.nWin);
t('фаза: длительность каждого тика ≈ MIMIC_TWITCH_T (0.25 с ± шаг)',
  s1.durs.length > 0 && s1.durs.every(d => Math.abs(d - (cT || 0.25)) <= 0.02),
  'длительности: ' + JSON.stringify(s1.durs));
t('фаза: пик крышки на каждом тике ≈ MIMIC_TWITCH_LIFT/10 (sin-горб полный)',
  s1.maxes.length > 0 && s1.maxes.every(mx => mx >= (cLift || 1.6) / 10 - 0.005 && mx <= (cLift || 1.6) / 10 + 0.0001),
  'пики: ' + JSON.stringify(s1.maxes));
t('фаза: промежуток между тиками ∈ [4, 7] с (редкий тик — баланс из идеи)',
  s1.gaps.length > 0 && s1.gaps.every(gp => gp >= (cMin || 4) - 0.02 && gp <= (cMax || 7) + 0.02),
  'промежутки: ' + JSON.stringify(s1.gaps));
t('детерминизм: одно время + один x → одинаковые вызовы (пауза не дрейфует)',
  s1.det === true);
t('разные x — разные фазы (50 сундуков: starts/gaps различаются — не хором)',
  s1.distinctStarts >= 2 && s1.distinctGaps >= 2,
  `starts=${s1.distinctStarts} gaps=${s1.distinctGaps}`);

/* =====================================================================
   2. Зуб: вне тика прежний вид, на пике — заметнее
   ===================================================================== */
const s2 = ev(`
  globalThis.e2 = (function () {
    const out = {};
    const cr = mkCrate({ mimic: true });
    /* найти момент пика тика */
    const wins = scanWindows(cr, 0, 15, 0.005);
    let peakT = null, peakMax = -1;
    for (const w of wins) {
      /* пик синуса — середина окна */
      const mid = (w.start + w.end) / 2;
      const r = drawCrateAt(mid, cr);
      if (r.open > peakMax) { peakMax = r.open; peakT = mid; }
    }
    out.peakT = peakT;
    if (peakT !== null) {
      const pk = drawCrateAt(peakT, cr);
      out.peakAlpha = pk.toothAlpha; out.peakTipY = pk.toothTipY; out.peakOpen = pk.open;
    }
    /* вне тика: альфа ровно 0.8, кончик y=1, open=0 (регрессия прежнего вида) */
    let offN = 0, offBad = 0;
    for (let time = 0; time < 15; time += 0.037) {
      const r = drawCrateAt(time, cr);
      if (r.open > 0) continue;
      offN++;
      if (r.toothAlpha !== 0.8 || r.toothTipY !== 1) offBad++;
    }
    out.offN = offN; out.offBad = offBad;
    /* lid вызывается ровно один раз за кадр (обёртка не копит лишнего) */
    out.lidN = drawCrateAt(peakT === null ? 1 : peakT, cr).lidN;
    return out;
  })();
`);
t('зуб: на пике тика альфа → ~1 (зуб «заметнее на миг»)',
  s2.peakAlpha !== null && s2.peakAlpha >= 0.99, 'альфа пика: ' + s2.peakAlpha);
t('зуб: на пике тика кончик вытянут (y > 2)',
  s2.peakTipY !== null && s2.peakTipY > 2, 'кончик пика: ' + s2.peakTipY);
t('зуб: вне тика альфа ровно 0.8 и кончик y=1 (прежний вид — регрессия)',
  s2.offN > 100 && s2.offBad === 0, `вне тика выборок: ${s2.offN}, отклонений: ${s2.offBad}`);
t('крышка: _chestLid зовётся ровно один раз за кадр', s2.lidN === 1);

/* =====================================================================
   3. Гейты: не-мимик, падающий мимик, золотой — тишина
   ===================================================================== */
const s3 = ev(`
  globalThis.e3 = (function () {
    const out = {};
    const scan = cr => {
      let bad = 0, tooth = 0;
      for (let time = 0; time < 15; time += 0.037) {
        const r = drawCrateAt(time, cr);
        if (r.open !== 0) bad++;
        if (r.toothAlpha !== null) tooth++;
      }
      return { bad, tooth };
    };
    out.plain = scan(mkCrate({ mimic: false }));            // обычный ящик
    out.falling = scan(mkCrate({ mimic: true, landed: false })); // падающий мимик (в полёте и так покачивается)
    out.golden = scan(mkCrate({ mimic: false, golden: true }));  // золотой (мимиком не бывает)
    return out;
  })();
`);
t('гейт: обычный ящик — тика нет (open === 0 все 15 с)', s3.plain.bad === 0);
t('гейт: у обычного ящика зуба нет вовсе', s3.plain.tooth === 0);
t('гейт: падающий мимик — тика нет ( landed-гейт; в полёте ящик и так покачивается)', s3.falling.bad === 0);
t('гейт: золотой ящик — тика нет', s3.golden.bad === 0);

/* =====================================================================
   4. Состояние и протокол: cr не мутируется, sc — те же 5 полей
   ===================================================================== */
const s4 = ev(`
  globalThis.e4 = (function () {
    const out = {};
    const cr = mkCrate({ mimic: true, x: 1234.567, y: 500.6 });
    const before = JSON.stringify(cr);
    drawCrateAt(2.5, cr);
    drawCrateAt(4.9, cr);
    out.noMutate = JSON.stringify(cr) === before;
    const g = mkGame('host');
    g.crates = [cr];
    const snap = g.buildSnapshot();
    out.scLen = snap.sc && snap.sc[0] ? snap.sc[0].length : -1;
    out.scVals = snap.sc && snap.sc[0] ? snap.sc[0] : null;
    return out;
  })();
`);
t('состояние: drawCrate НЕ мутирует cr (полей тика в сундуке нет)', s4.noMutate === true);
t('протокол: sc снапшота — те же 5 полей (Math.round по x/y)',
  s4.scLen === 5 && s4.scVals && s4.scVals[0] === 1235 && s4.scVals[1] === 501 &&
  s4.scVals[2] === 1 && s4.scVals[3] === 1 && s4.scVals[4] === 0,
  JSON.stringify(s4.scVals));

/* =====================================================================
   5. Смоук: 4 вида ящиков × 30 времён + 120 кадров update() — без ошибок
   ===================================================================== */
let smokeErr = null, smokeRes = null;
try {
  smokeRes = ev(`
    (function () {
      const kinds = [
        mkCrate({ mimic: true }),
        mkCrate({ mimic: false }),
        mkCrate({ mimic: true, landed: false }),
        mkCrate({ mimic: false, golden: true }),
      ];
      let err = null;
      try {
        for (const cr of kinds)
          for (let i = 0; i < 30; i++) drawCrateAt(i * 0.37 + 0.11, cr);
        const g = mkGame('ai');
        g.crates = kinds.map(cr => mkCrate(cr));
        for (let i = 0; i < 120; i++) g.update(1 / 60);
      } catch (e) { err = String(e); }
      return { err };
    })()
  `);
} catch (e) { smokeErr = e; }
t('смоук: 4 вида ящиков × 30 времён + 120 кадров update() — без ошибок',
  smokeErr === null && smokeRes !== null && smokeRes.err === null,
  smokeErr ? String(smokeErr.message) : (smokeRes ? smokeRes.err : 'нет результата'));

console.log('\n' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
