/* Headless-проверка реванша «та же карта» (идея бэклога improvements.md №6):
   - restartRematch(sameMap): false — новый seed и новая карта (как было);
     true — тот же seed (this.seed переживает конец матча) и ТОТ ЖЕ
     ландшафт (генерация детерминирована от seed) + те же клички котят
     (rollNames от seed, 1.0.24);
   - handleNetMsg: 'rematch-ask' с same:1 — хост перестартует той же картой;
     без поля (старый гость) и с same:0 — новая карта (обратная совместимость
     протокола в обе стороны);
   - sendStart: реванш шлёт ПОЛНЫЙ start (seed/names/wp/v/hats/ms/cats/ar/tt/mn)
     — регрессия: гость получает карту тем же PNG-путём;
   -onRematch получает флаг sameMap (тост «та же карта» в main.js);
   - структура: чекбокс #go-same-map в index.html, стиль .go-same, проводка
     main.js (els, клик-реванш по режимам, startLocal(mode, seed), сброс
     чекбокса в onOver, наследование seed гостем);
   - смоук: 30 кадров update после реванша той же картой — без исключений.
   грузит js/util.js + weapons.js + terrain.js + game.js + fx.js + ai.js +
   crates.js + combat.js + render.js в vm (DOM-заглушки, Net-стаб,
   ImageData-стаб, setWorldSize(0.5) для скорости) — образец test-catnames.js. */
'use strict';
const fs = require('fs');
const vm = require('vm');
const path = require('path');

let pass = 0, fail = 0;
function t(name, cond) {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { fail++; console.log('FAIL  ' + name); }
}

const root = path.join(__dirname, '..');
const src = f => fs.readFileSync(path.join(root, f), 'utf8');

/* ---------- структурные проверки (исходники) ---------- */
const html = src('index.html');
const mainSrc = src('js/main.js');
const css = src('css/style.css');

t('index.html: чекбокс #go-same-map в финальном экране (label.go-same)',
  /id="go-same-map"/.test(html) && /class="go-same"/.test(html));
t('style.css: правило .go-same (+compact) существует',
  /\.go-same\s*\{/.test(css) && /body\.compact \.go-same/.test(css));
t('main.js: els.goSameMap привязан к чекбоксу',
  /goSameMap:\s*\$\('go-same-map'\)/.test(mainSrc));
t('main.js: клик реванша читает чекбокс и ведёт его во все три режима',
  /const same = els\.goSameMap\.checked;/.test(mainSrc) &&
  /game\.restartRematch\(same\)/.test(mainSrc) &&
  /s:\s*'rematch-ask',\s*same:\s*same \? 1 : 0/.test(mainSrc) &&
  /startLocal\(game\.mode,\s*same \? game\.seed : undefined\)/.test(mainSrc));
t('main.js: startLocal(mode, seed) — seed уходит в startMatch',
  /function startLocal\(mode, seed\)/.test(mainSrc) &&
  /turnTime: myTurnTime, seed \}/.test(mainSrc));
t('main.js: onOver снимает чекбокс (выбор — на один реванш)',
  /els\.goSameMap\.checked = false;/.test(mainSrc));
t('main.js: гость наследует seed хоста из start-сообщения (регрессия)',
  /seed: m\.seed/.test(mainSrc));

/* ---------- vm: загрузка игры со стабами ---------- */
function mkRecCtx() {
  const target = {};
  return new Proxy(target, {
    get(tg, p) {
      if (p in tg) return tg[p];
      if (p === 'createRadialGradient' || p === 'createLinearGradient')
        return () => ({ addColorStop() {} });
      /*.getImageData в штампам (terrain._stampShape): растеризации в стабе
        нет — прозрачные пиксели; генерация остаётся детерминированной от seed */
      if (p === 'getImageData')
        return (x, y, w, h) => ({
          width: w, height: h,
          data: new Uint8ClampedArray(Math.max(0, w | 0) * Math.max(0, h | 0) * 4),
        });
      return (...args) => args;
    },
    set(tg, p, v) { tg[p] = v; return true; },
  });
}
const fakeCanvas = () => ({ width: 0, height: 0, getContext: () => mkRecCtx(), style: {} });

const sent = []; // перехваченные Net.send-сообщения
const ctx = vm.createContext({
  console,
  sent,
  document: {
    getElementById: () => fakeCanvas(),
    createElement: () => fakeCanvas(),
    addEventListener: () => {},
    body: { appendChild() {}, style: {} },
  },
  window: { addEventListener: () => {}, devicePixelRatio: 1 },
  localStorage: { getItem: () => null, setItem: () => {} },
  performance: { now: () => 0 },
  // ImageData — конструктор с .data (слои океана в generate его зовут)
  ImageData: class ImageData {
    constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); }
  },
  // Net-стаб: send пишет в sent, connected true (сторож/жетон не мешают)
  Net: { connected: true, send(m) { sent.push(m); }, reset() {} },
});
for (const f of ['util.js', 'props.js', 'terrain.js', 'weapons.js', 'game.js', 'fx.js', 'ai.js', 'crates.js', 'combat.js', 'render.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, 'js', f), 'utf8'), ctx, { filename: f });
}
/* глушим звук (конвенция отладки) */
vm.runInContext(`Sfx.ensure = function () { return false; };`, ctx);
const ev = expr => vm.runInContext(expr, ctx);

/* ---------- хелперы в контексте ---------- */
ev(`
  globalThis.game = new Game();
  /* карта вдвое меньше — генерация в 4 раза быстрее, семантика та же */
  setWorldSize(0.5);
  /* детерминированный Math.random: seed'ы реванша предсказуемы */
  globalThis.setRand = v => { Math.random = () => v; };
  /* контрольная сумма ландшафта: детерминирована от seed (mulberry32) */
  globalThis.sumHash = function (g) {
    const d = g.terrain.data; let h = 0;
    for (let i = 0; i < d.length; i += 997) h = (h * 31 + d[i]) | 0;
    return h;
  };
  /* toPNG в headless нет (toBlob) — патчим ПРОТОТИП один раз (каждый
     startMatch создаёт новый Terrain): синтетический thenable, sendStart
     отрабатывает синхронно и кладёт start в перехватчик */
  Terrain.prototype.toPNG = function () {
    return { then: function (ok) { ok('PNGSTUB'); return this; } };
  };
  globalThis.lastStart = function () {
    for (let i = sent.length - 1; i >= 0; i--) if (sent[i].s === 'start') return sent[i];
    return null;
  };
  globalThis.catNames = g => g.cats.map(c => c.team + ':' + c.name).join('|');
`);

/* ---------- поведение ---------- */
const S1 = 123456789;
ev(`setRand(0.42); game.startMatch({ mode: 'host', seed: ${S1}, names: ['Тест', 'Боты'] });`);
const seed1 = ev('game.seed');
const hash1 = ev('sumHash(game)');
const names1 = ev('catNames(game)');
t('startMatch: seed сохранён, ландшафт сгенерирован (хэш нетривиален)',
  seed1 === S1 && hash1 !== 0);
t('startMatch: у котов есть клички (поток rollNames от seed)', names1.length > 0);

/* реванш с НОВОЙ картой (sameMap = false) — как было до фичи */
ev(`setRand(0.77); sent.length = 0; game.onRematch = s => sent.push({ rematchFlag: s });
    game.restartRematch(false);`);
const seed2 = ev('game.seed');
const hash2 = ev('sumHash(game)');
t('restartRematch(false): новый seed (отличный от прошлого)', seed2 !== seed1);
t('restartRematch(false): новая карта (хэш ландшафта изменился)', hash2 !== hash1);
t('restartRematch(false): onRematch(false) — тост «Новый бой»',
  ev(`sent.some(m => m.rematchFlag === false)`));
t('restartRematch(false): start-сообщение несёт новый seed',
  ev(`lastStart() && lastStart().seed === ${seed2}`));
const names2 = ev('catNames(game)'); // клички партии со seed2 — для сравления ниже

/* реванш на ТОЙ ЖЕ карте (sameMap = true) */
ev(`setRand(0.11); sent.length = 0; game.restartRematch(true);`);
const seed3 = ev('game.seed');
const hash3 = ev('sumHash(game)');
const names3 = ev('catNames(game)');
t('restartRematch(true): seed НЕ перекатан (та же карта)', seed3 === seed2);
t('restartRematch(true): ландшафт идентичен (хэш совпал — детерминизм seed)', hash3 === hash2);
t('restartRematch(true): клички котят те же, что в прошлой партии (rollNames от seed)',
  names3 === names2 && names3.length > 0);
t('restartRematch(true): onRematch(true)', ev(`sent.some(m => m.rematchFlag === true)`));
t('restartRematch(true): start-сообщение несёт тот же seed',
  ev(`lastStart() && lastStart().seed === ${seed3}`));
t('restartRematch: имена отрядов переживают реванш', ev(`game.names[0] === 'Тест' && game.names[1] === 'Боты'`));

/* полный состав start-сообщения реванша (регрессия PNG-пути гостя) */
t('start реванша полный: seed/names/wp/v/hats/ms/cats/ar/tt/mn на месте',
  ev(`(function () { const s = lastStart(); return !!(s && s.seed !== undefined && Array.isArray(s.names) &&
    Array.isArray(s.wp) && s.wp.length === WEAPONS.length && s.v === GAME_VERSION &&
    Array.isArray(s.hats) && s.ms !== undefined && s.cats !== undefined &&
    s.ar !== undefined && s.tt !== undefined && Array.isArray(s.mn)); })()`));

/* 'rematch-ask' от гостя: same:1 — та же карта; без поля / same:0 — новая */
ev(`setRand(0.55); sent.length = 0; game.handleNetMsg({ s: 'rematch-ask', same: 1 });`);
t('rematch-ask {same:1}: хост перестартует той же картой',
  ev(`game.seed === ${seed3} && sumHash(game) === ${hash3}`));
ev(`setRand(0.31); sent.length = 0; game.handleNetMsg({ s: 'rematch-ask' });`);
const seedAskOld = ev('game.seed');
t('rematch-ask без поля (старый гость): новая карта — совместимость',
  seedAskOld !== seed3 && ev(`sumHash(game) !== ${hash3}`));
ev(`setRand(0.63); sent.length = 0; game.handleNetMsg({ s: 'rematch-ask', same: 0 });`);
t('rematch-ask {same:0}: явный отказ — новая карта', ev(`game.seed !== ${seedAskOld}`));

/* смоук: 30 кадров симуляции после реванша той же картой */
ev(`game.restartRematch(true);`);
let smokeErr = null;
try {
  ev(`for (let i = 0; i < 30; i++) game.update(1 / 60);`);
} catch (e) { smokeErr = e; }
t('смоук: 30 кадров update после реванша — без исключений', smokeErr === null);

console.log('---');
console.log('PASS: ' + pass + '  FAIL: ' + fail);
process.exit(fail ? 1 : 0);
