'use strict';

/* ============================ Main: экраны, HUD, запуск ============================ */

const $ = id => document.getElementById(id);

const canvas = $('game');
const ctx2d = canvas.getContext('2d');
const game = new Game();

const els = {
  hud: $('hud'), menu: $('menu'), lobby: $('lobby'), gameover: $('gameover'), connLost: $('conn-lost'),
  pause: $('pause'),
  name0: $('name0'), name1: $('name1'), cats0: $('cats0'), cats1: $('cats1'),
  thp0: $('thp0'), thp1: $('thp1'), thp0f: $('thp0f'), thp1f: $('thp1f'),
  windArrow: $('wind-arrow'), windVal: $('wind-val'),
  turnName: $('turn-name'), turnTimer: $('turn-timer'),
  turnTbar: $('turn-tbar'), turnTbarf: $('turn-tbarf'),
  btnSkip: $('btn-skip'), btnMute: $('btn-mute'),
  toast: $('toast'),
  inpName: $('inp-name'), inpCode: $('inp-code'), inpServer: $('inp-server'),
  joinBox: $('join-box'), joinStatus: $('join-status'),
  roomsList: $('rooms-list'), roomsStatus: $('rooms-status'),
  createRoom: $('create-room'), inpRoomName: $('inp-room-name'),
  radOpen: $('rad-open'), radPrivate: $('rad-private'), createStatus: $('create-status'),
  roomCode: $('room-code'), lobbyStatus: $('lobby-status'), lobbySub: $('lobby-sub'),
  goTitle: $('go-title'), goSub: $('go-sub'), goStatus: $('go-status'), goStats: $('go-stats'),
  goCats: $('go-cats'), goWeapons: $('go-weapons'), pauseStats: $('pause-stats'), pauseTurn: $('pause-turn'),
  goRecord: $('go-record'), recordText: $('record-text'), btnRecReset: $('btn-rec-reset'),
  btnRematch: $('btn-rematch'), goSameMap: $('go-same-map'),
  chkShake: $('chk-shake'),
};

/* ---------- имя ---------- */
try {
  const saved = localStorage.getItem('catz-name');
  if (saved) els.inpName.value = saved;
} catch (e) {}
els.inpName.addEventListener('change', () => {
  try { localStorage.setItem('catz-name', els.inpName.value.trim() || 'Барсик'); } catch (e) {}
});
const myName = () => (els.inpName.value.trim() || 'Барсик').slice(0, 16);

/* ---------- косметика: выбор шляпы ----------
 * шляпа всякой команды — на всех трёх котов; хранится в localStorage,
 * в мультиплеер уезжает в hello/start (hats). Превью рисуется той же
 * drawHatOn, что и игра — выбор совпадает с тем, что на коте */
let myHat = 0;
try { myHat = clamp(parseInt(localStorage.getItem('catz-hat'), 10) || 0, 0, HATS.length - 1); } catch (e) {}

function drawHatPreview(cv, kind) {
  const c2 = cv.getContext('2d');
  const hx = 28, hy = 36;
  c2.save();
  // голова и ушки (упрощённый кот team 0)
  c2.fillStyle = '#e8a24c';
  c2.beginPath(); c2.arc(hx, hy, 13, 0, TAU); c2.fill();
  c2.beginPath();
  c2.moveTo(hx - 12, hy - 4); c2.lineTo(hx - 13, hy - 19); c2.lineTo(hx - 1, hy - 10); c2.closePath(); c2.fill();
  c2.beginPath();
  c2.moveTo(hx + 3, hy - 10); c2.lineTo(hx + 9, hy - 19); c2.lineTo(hx + 12, hy - 5); c2.closePath(); c2.fill();
  // глаза и нос
  c2.fillStyle = '#2e2418';
  c2.beginPath(); c2.ellipse(hx - 5, hy - 2, 2.2, 3, 0, 0, TAU); c2.fill();
  c2.beginPath(); c2.ellipse(hx + 5, hy - 2, 2.2, 3, 0, 0, TAU); c2.fill();
  c2.fillStyle = '#e8899a';
  c2.beginPath();
  c2.moveTo(hx + 9, hy + 2); c2.lineTo(hx + 12.5, hy + 3.5); c2.lineTo(hx + 9, hy + 5); c2.closePath(); c2.fill();
  // шляпа — с небольшим увеличением под размер превью
  c2.translate(hx, hy); c2.scale(1.25, 1.25); c2.translate(-hx, -hy);
  drawHatOn(c2, kind, 0.8, hx, hy, '#e05555');
  c2.restore();
}

/* ---------- выпадающие пикеры меню: шляпа и настройки боя ----------
 * Кнопка (.drop-btn) показывает только ВЫБРАННЫЙ вариант; по клику список
 * всех вариантов (.drop-list) выпадает ПОВЕРХ соседних полей (как табличка
 * дока оружия, но по клику). Список append'ится на body (position:fixed) —
 * не режется прокруткой панели и лежит поверх всего; координаты считает
 * positionDrop (под кнопкой, а если снизу не влезает — над ней). Открыт
 * максимум один список: клик по другой кнопке закрывает этот, клик мимо /
 * прокрутка панели / ресайз / смена экрана / Escape закрывают его.
 * items [{value,label,hint?,preview?(cv)}] — preview отрисовывает превью
 * (шляпы: drawHatPreview); opt.grid — список-табличка сеткой (шляпы).
 * Выбор хранится в localStorage (catz-hat / catz-mapsize / catz-cats /
 * catz-arsenal / catz-turn). В мультиплеере настройки гостя НЕ применяются:
 * хост уезжает гостю в start-сообщении (ms/cats/ar/tt), гость наследует
 * хоста (см. doJoin) — свои галочки в лобби игнорируются, в тултипе полей
 * это сказано. */
let openDrop = null; // {box, list} открытого пикера (null — все закрыты)

function closeDrop() {
  if (!openDrop) return;
  openDrop.box.classList.remove('open');
  openDrop.list.classList.add('hidden');
  openDrop = null;
}

function positionDrop(box, list) {
  const r = box.querySelector('.drop-btn').getBoundingClientRect();
  list.classList.remove('hidden');
  list.style.left = '-9999px'; // скрытая примерка: измеряем размер до установки
  const grid = list.classList.contains('grid-mode');
  if (!grid) list.style.width = r.width + 'px';
  const lw = list.offsetWidth, lh = list.offsetHeight;
  // обычный список по левому краю кнопки, сетка-табличка (шляпы) шире кнопки —
  // центрируем её по кнопке, чтобы не вылезать за край панели
  const anchor = grid ? r.left + r.width / 2 - lw / 2 : r.left;
  const left = Math.max(8, Math.min(anchor, window.innerWidth - lw - 8));
  let top = r.bottom + 6;
  if (top + lh > window.innerHeight - 8) top = Math.max(8, r.top - lh - 6); // снизу тесно — над кнопкой
  list.style.left = left + 'px';
  list.style.top = top + 'px';
}

document.addEventListener('click', e => {
  if (openDrop && !openDrop.box.contains(e.target) && !openDrop.list.contains(e.target)) closeDrop();
});
window.addEventListener('resize', closeDrop);
/* прокрутка anywhere закрывает список (координаты устаревают); прокрутку
   САМОГО списка не трогаем */
window.addEventListener('scroll', e => {
  if (openDrop && openDrop.list.contains(e.target)) return;
  closeDrop();
}, true);
window.addEventListener('keydown', e => {
  if (e.code === 'Escape' && openDrop) closeDrop();
});

function buildDropPicker(box, items, current, onPick, opt) {
  opt = opt || {};
  box.innerHTML = '';
  box.classList.add('drop');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'drop-btn';
  const val = document.createElement('span');
  val.className = 'drop-val';
  const arrow = document.createElement('span');
  arrow.className = 'drop-arrow';
  arrow.textContent = '▼';
  btn.appendChild(val);
  btn.appendChild(arrow);
  const list = document.createElement('div');
  list.className = 'drop-list hidden' + (opt.grid ? ' grid-mode' : '');
  list.setAttribute('role', 'listbox');

  let cur = current;
  const itemAt = v => items.find(it => it.value === v);
  const paintVal = () => {
    val.innerHTML = '';
    const it = itemAt(cur);
    if (it && it.preview) {
      const cv = document.createElement('canvas');
      cv.width = 56; cv.height = 56;
      it.preview(cv);
      val.appendChild(cv);
    }
    const s = document.createElement('span');
    s.textContent = it ? it.label : '';
    val.appendChild(s);
  };
  const paintSel = () => Array.prototype.forEach.call(list.children, (el, j) =>
    el.classList.toggle('sel', items[j].value === cur));

  items.forEach(it => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'drop-item';
    b.setAttribute('role', 'option');
    b.title = it.hint || it.label;
    if (it.preview) {
      const cv = document.createElement('canvas');
      cv.width = 56; cv.height = 56;
      it.preview(cv);
      b.appendChild(cv);
    }
    const txt = document.createElement('span');
    txt.className = 'di-txt';
    const lb = document.createElement('span');
    lb.className = 'di-label';
    lb.textContent = it.label;
    txt.appendChild(lb);
    if (it.hint) {
      const h = document.createElement('span');
      h.className = 'di-hint';
      h.textContent = it.hint;
      txt.appendChild(h);
    }
    b.appendChild(txt);
    b.addEventListener('click', () => {
      const prev = cur;
      cur = it.value;
      Sfx.click();
      onPick(it.value, prev);
      paintVal();
      paintSel();
      closeDrop();
    });
    list.appendChild(b);
  });

  btn.addEventListener('click', () => {
    const was = openDrop && openDrop.box === box;
    closeDrop();
    if (was) return; // повторный клик по открытой кнопке — просто закрыть
    openDrop = { box, list };
    box.classList.add('open');
    positionDrop(box, list);
  });

  box.appendChild(btn);
  document.body.appendChild(list); // на body: fixed-координаты от вьюпорта и без реза прокруткой панели
  paintVal();
  paintSel();
}

buildDropPicker($('hat-picker'),
  HATS.map((h, i) => ({ value: i, label: h.name, preview: cv => drawHatPreview(cv, i) })),
  myHat, (v, prev) => {
    myHat = v;
    try { localStorage.setItem('catz-hat', String(v)); } catch (e) {}
    if (v !== prev && ECHO_HATS[v]) menuEcho(ECHO_HATS[v]); // шёпот — только при СМЕНЕ шляпы
  }, { grid: true });

/* ---------- настройки боя: размер карты, коты, арсенал и время хода ----------
 * те же выпадающие пикеры, что и у шляп (buildDropPicker выше) */
const MAP_SIZES = [
  { k: 0.5, label: 'Малая', hint: 'половина обычной карты' },
  { k: 1, label: 'Средняя', hint: 'обычный размер карты' },
  { k: 1.5, label: 'Большая', hint: 'в полтора раза больше обычной' },
];
let myMapScale = 1;
try {
  const v = parseFloat(localStorage.getItem('catz-mapsize'));
  if (MAP_SIZES.some(s => s.k === v)) myMapScale = v;
} catch (e) {}
let myCatsPerTeam = 3;
try { myCatsPerTeam = parseInt(localStorage.getItem('catz-cats'), 10) === 5 ? 5 : 3; } catch (e) {}
/* стартовый арсенал: ключ ARSENALS из weapons.js (минимум/стандарт/полный/безлимитный) */
let myArsenal = 'rich';
try { const a = localStorage.getItem('catz-arsenal'); if (a && ARSENALS[a]) myArsenal = a; } catch (e) {}
/* длительность хода в секундах (TURN_TIMES/TURN_TIME_DEFAULT — game.js);
   значения валидируются по списку: битый localStorage — дефолт */
let myTurnTime = TURN_TIME_DEFAULT;
try {
  const v = parseInt(localStorage.getItem('catz-turn'), 10);
  if (TURN_TIMES.indexOf(v) >= 0) myTurnTime = v;
} catch (e) {}

buildDropPicker($('mapsize-picker'),
  MAP_SIZES.map(s => ({ value: s.k, label: s.label, hint: s.hint })),
  myMapScale, v => {
    myMapScale = v;
    try { localStorage.setItem('catz-mapsize', String(v)); } catch (e) {}
  });
buildDropPicker($('cats-picker'),
  [{ value: 3, label: '3 кота', hint: 'классическая расстановка' },
   { value: 5, label: '5 котов', hint: 'отряд побольше' }],
  myCatsPerTeam, v => {
    myCatsPerTeam = v;
    try { localStorage.setItem('catz-cats', String(v)); } catch (e) {}
  });
/* порядок вариантов — от минимума к безлимитному (наборы — ARSENALS в weapons.js) */
buildDropPicker($('arsenal-picker'),
  [{ value: 'min', label: 'Минимальный', hint: 'базука и рыба бесконечны, молоко и пулемёт по одному — остальное из ящиков' },
   { value: 'std', label: 'Стандартный', hint: 'урезанный старт: часть оружия спрятана — добывается ящиками припасов' },
   { value: 'rich', label: 'Богатый', hint: 'полный набор: все орудия с зарядками с самого старта (секреты — только из золотого сундука)' },
   { value: 'unlim', label: 'Безлимитный', hint: 'все орудия — с бесконечными зарядами (∞), секреты включительно: ничего не кончится и спрячется' }],
  myArsenal, v => {
    myArsenal = v;
    try { localStorage.setItem('catz-arsenal', v); } catch (e) {}
  });
/* длительность хода: когда время вышло, ход уходит сопернику без выстрела */
const TURN_HINTS = {
  10: 'быстрый бой — каждый ход на счету',
  20: 'по умолчанию: бодро, но успеть подумать можно',
  30: 'с запасом на раздумья',
  45: 'неспешный бой — как было раньше',
};
buildDropPicker($('turn-picker'),
  TURN_TIMES.map(t => ({ value: t, label: t + ' с', hint: TURN_HINTS[t] || '' })),
  myTurnTime, v => {
    myTurnTime = v;
    try { localStorage.setItem('catz-turn', String(v)); } catch (e) {}
  });

/* ---------- пасхалка «Кото-шёпот»: меню отзывается на имя и шляпу ----------
 * Меню тихо комментирует запоминающиеся имена и шляпы: под пикером шляп
 * появляется полоска (#menu-echo) с котом-репликой и звучит мурр/мяу.
 * Чисто локальный антураж меню: протокол не тронут (имя и шляпа уезжают в
 * бой как обычно — hello/start), вне меню полоска невидима (живёт внутри
 * оверлея меню). Триггеры — ТОЧНЫЕ совпадения после trim/toLowerCase:
 * обычное имя игрок наберёт случайно редко, а «содержит» срабатывало бы
 * на полуслове. Повтор одного и того же триггера не повторяется (дедуп
 * lastEchoName); шляпа шепчет только при СМЕНЕ выбора. */
const ECHO_NAMES = {
  'мурка': ['Мур-р-р… Это имя приносит удачу всей команде. 😸', () => Sfx.purr()],
  'васька': ['Васька — самый бесстрашный кот двора. 😼', () => Sfx.meow(0.8)],
  'барсик': ['Барсик! Легенда переулка и гордость рыбного двора. 😼', () => Sfx.meow(1)],
  'котаклизм': ['☄️ …Что-то золотое заблестело где-то вдали…', () => Sfx.teleport()],
  /* «Имена-легенды»: эти два не просто шепчут — ещё и перекрашивают отряд
     в бою (CAT_SKIN_BY_NAME/skinForName в game.js); ключи таблиц должны
     совпадать, реплика подсказывает про окрас */
  'бегемот': ['«Не шалю, никого не трогаю, примус починяю…» — и отряд станет ЧЁРНЫМ. 😼', () => Sfx.purr()],
  'матроскин': ['«Неправильно ты, Дядя Фёдор, бутерброд ешь…» — отряд станет СЕРЫМ ПОЛОСАТЫМ. 😼', () => Sfx.meow(0.9)],
};
const ECHO_HATS = {
  1: ['Джентльменский кот одет на войну со вкусом. 🎩', () => Sfx.meow(1.1)],
  4: ['Ваше величество, вся империя ждёт боя! 👑', () => Sfx.meow(1.4)],
  5: ['Слишком святый для такой войны… но мурр… 😇', () => Sfx.purr()],
  6: ['От этой шляпы исходит сернистое кокетство… 😈', () => Sfx.meow(0.65)],
  9: ['Жжжжж… Система вертикального взлёта готова. 🚁', () => Sfx.teleport()],
  10: ['Приготовился к любой северной погоде. ❄️', () => Sfx.meow(0.9)],
};
let echoTimer = 0;
let lastEchoName = '';
function menuEcho(entry) {
  const el = $('menu-echo');
  el.textContent = entry[0];
  el.classList.remove('hidden', 'echo-in');
  void el.offsetWidth; // рестарт анимации появления, если полоска уже была видна
  el.classList.add('echo-in');
  clearTimeout(echoTimer);
  echoTimer = setTimeout(() => el.classList.add('hidden'), 4500);
  try { entry[1](); } catch (e) {} // звук — не повод ронять меню
}
els.inpName.addEventListener('input', () => {
  const v = els.inpName.value.trim().toLowerCase();
  if (v === lastEchoName) return; // то же имя — шепот не повторяем
  lastEchoName = v;
  const e = ECHO_NAMES[v];
  if (e) menuEcho(e);
});

/* ---------- пасхалка «Заголовок отвечает»: секретная реакция на тапы ----------
 * Заголовок меню кликабелен: каждый тап покачивает его (titlePoke), и кот
 * отвечает репликой, которая от тапа к тапу нагнетает (та же полоска
 * #menu-echo, что у «Кото-шёпота»). ПЯТЬ тапов подряд (пауза больше 2 с
 * обрывает цепочку) — секрет: заголовок вспыхивает золотым свечением
 * (titleParty, ~2 с), появляется секретная реплика и звучит «кошачий
 * хор» — три мяу восходящей высоты и мурр. Чисто локальный антураж меню:
 * протокол не тронут (заголовок не часть боя), backToMenu сбрасывает
 * счётчик тапов и свечение. */
const TITLE_POKE_REPLIES = [
  ['Мя? Чего ты нажимаешь, человек? Заголовок — не кнопка… 🐾', () => Sfx.meow(0.85)],
  ['Эй-эй! Ещё пара тапов — и, может, что-нибудь случится… 😼', () => Sfx.meow(1)],
  ['Ну? Продолжай. Коты любят любопытных. 😼', () => Sfx.meow(1.15)],
  ['Почти… ЕЩЁ ОДИН ТАП — И СЕКРЕТ ТВОЙ! 🐱', () => Sfx.meow(1.3)],
];
const TITLE_SECRET = ['😻 ТАП-ТАП-ТАП-ТАП-ТАП! Секрет заголовка: во всех этих войнах коты на самом деле дерутся за право замурчать первыми. Мур-р-р! 🐾',
  () => { // «кошачий хор»: три мяу восходящей высоты + мурр (звук — не повод ронять меню)
    Sfx.meow(1);
    setTimeout(() => Sfx.meow(1.25), 140);
    setTimeout(() => Sfx.meow(1.5), 280);
    setTimeout(() => Sfx.purr(), 430);
  }];
let titlePokes = 0;
let titlePokeTimer = 0;  // сброс по таймауту (пауза между тапами > 2 с)
let titlePartyTimer = 0; // снять свечение по окончании анимации
function titleWobble(cls) {
  const el = $('menu-title');
  clearTimeout(titlePartyTimer);
  clearTimeout(trailOffTimer); // тап по заголовку гасит мерцание «золотого следа»
  el.classList.remove('poke', 'party', 'trail');
  void el.offsetWidth; // рестарт анимации, если класс уже висел
  el.classList.add(cls);
}
$('menu-title').addEventListener('click', () => {
  titlePokes++;
  clearTimeout(titlePokeTimer);
  titlePokeTimer = setTimeout(() => { titlePokes = 0; }, 2000); // цепочку не дожали — сброс
  if (titlePokes >= 5) {
    titlePokes = 0;
    clearTimeout(titlePokeTimer);
    titleWobble('party');
    titlePartyTimer = setTimeout(() => $('menu-title').classList.remove('party'), 2100);
    menuEcho(TITLE_SECRET);
  } else {
    titleWobble('poke');
    menuEcho(TITLE_POKE_REPLIES[titlePokes - 1]);
  }
});

/* ---------- пасхалка «Золотой след»: мерцание заголовка для знающих ----------
 * Если игрок уже отыскал секретное оружие (команда подобрала золотой ящик —
 * заряды SECRET_WI стали > 0; отметка ставится опросом в updateHUD и живёт в
 * localStorage), заголовок меню ИЗРЕДКА сам мерцает тёплым свечением (раз в
 * 40–60 с, пока меню открыто) — тихий след пасхалки для тех, кто уже знает.
 * Без звука и текста: мерцание — и есть послание (звуковое меню, оставленное
 * открытым, не должно самозвучать). Чисто локальный антураж: протокол не
 * тронут, на бой и мультиплеер не влияет. */
const SECRET_KEY = 'catz-secret';
let secretTrailMarked = false;
try { secretTrailMarked = localStorage.getItem(SECRET_KEY) === '1'; } catch (e) {}
function markSecretTrail() {
  if (secretTrailMarked) return;
  secretTrailMarked = true;
  try { localStorage.setItem(SECRET_KEY, '1'); } catch (e) {}
}
let trailTimer = 0;     // отложенный следующий замерцать
let trailOffTimer = 0;  // снять класс мерцания по окончании анимации
function titleTrailFlicker() {
  // мерцаем только в открытом меню и только если секрет уже найден
  if (!secretTrailMarked || els.menu.classList.contains('hidden')) return;
  const el = $('menu-title');
  el.classList.remove('trail');
  void el.offsetWidth; // рестарт анимации, если класс ещё висел
  el.classList.add('trail');
  clearTimeout(trailOffTimer);
  trailOffTimer = setTimeout(() => el.classList.remove('trail'), 3800);
}
function scheduleTitleTrail() {
  clearTimeout(trailTimer);
  trailTimer = setTimeout(() => {
    titleTrailFlicker();
    scheduleTitleTrail(); // цепь живёт всегда: условия проверит следующий вызов
  }, 40000 + Math.random() * 20000);
}
scheduleTitleTrail();

/* ---------- сервер мультиплеера ---------- */
try {
  const savedSrv = localStorage.getItem('catz-peer');
  if (savedSrv) els.inpServer.value = savedSrv;
} catch (e) {}

/* Свободный формат: '1.2.3.4', '1.2.3.4:9000', '1.2.3.4:9000/catwars',
   'ws://хост:порт/путь', 'wss://...'. Пусто — сервер по умолчанию. */
function readServerCfg() {
  let v = els.inpServer.value.trim();
  if (!v) return null;
  if (/\s/.test(v)) return 'bad';
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) {
    v = 'ws://' + v;
    if (!/:\d+/.test(v) && !v.includes('/', 5)) v += ':9000/catwars';
  }
  try { new URL(v); } catch (e) { return 'bad'; }
  return v;
}

function applyServerCfg() {
  const v = readServerCfg();
  if (v === 'bad') { toast('Неверный адрес сервера — проверяю формат'); return false; }
  try {
    if (v) localStorage.setItem('catz-peer', v);
    else localStorage.removeItem('catz-peer');
  } catch (e) {}
  return true;
}

/* ---------- масштабирование канваса ---------- */
const wrap = $('wrap');
/* Компактный HUD («адаптив на узких окнах»): канвас ужимается под окно, а HUD
   жил в фиксированных пикселях — на маленьком окне открытые док оружия и
   панели команд занимали непропорционально много игрового поля (док ~30%
   ширины при 900×540). Порог привязан к ТОМУ ЖЕ коэффициенту масштаба, что
   и канвас (а не к media-запросу по ширине окна): окно 1280×500 получает
   тот же компактный HUD, что и 900×540, — поле сжато одинаково. Класс вешается
   на body и пересчитывается на каждом resize вместе с fitCanvas; правила —
   в css/style.css (раздел «Компактный HUD»). На обычном десктопе (масштаб
   >= 0.82) ничего не меняется. */
const UI_COMPACT_SCALE = 0.82;
/* Масштаб канваса считается от innerWidth/innerHeight ОКНА. На телефоне
   начальные значения могут не соответствовать устоявшемуся viewport
   (полоса браузера доезжает после скрипта) — пересчёт завязан не только на
   resize: load, orientationchange и visualViewport.resize ловят устоявшийся
   viewport без прокрутки пользователем. Структура меню на телефонах
   (портрет/горизонталь) от JS НЕ зависит — там media-запросы в style.css. */
function fitCanvas() {
  const scale = Math.min(window.innerWidth / VIEW_W, window.innerHeight / VIEW_H);
  const w = Math.floor(VIEW_W * scale), h = Math.floor(VIEW_H * scale);
  wrap.style.width = w + 'px';
  wrap.style.height = h + 'px';
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  document.body.classList.toggle('compact', scale < UI_COMPACT_SCALE);
}
window.addEventListener('resize', fitCanvas);
window.addEventListener('orientationchange', fitCanvas);
window.addEventListener('load', fitCanvas);
if (window.visualViewport) window.visualViewport.addEventListener('resize', fitCanvas);
fitCanvas();

/* ---------- экраны ---------- */
function showScreen(name) {
  closeDrop(); // выпавший список пикера поверх боя не таскаем (переход по сети, старт матча)
  els.menu.classList.toggle('hidden', name !== 'menu');
  els.lobby.classList.toggle('hidden', name !== 'lobby');
  els.createRoom.classList.toggle('hidden', name !== 'createroom');
  els.gameover.classList.toggle('hidden', name !== 'gameover');
  els.connLost.classList.toggle('hidden', name !== 'connlost');
  els.hud.classList.toggle('hidden', name !== 'hud');
  /* оверлей паузы гасится ЛЮБЫМ переходом между экранами (безопасный сброс:
     старт матча, возврат в меню, конец боя) */
  els.pause.classList.toggle('hidden', name !== 'pause');
  /* список открытых комнат опрашивается ТОЛЬКО пока открыто меню с панелью
     подключения: бой/лобби — опрос стоит (иначе висел бы в фоне матча) */
  if (name === 'menu' && !els.joinBox.classList.contains('hidden')) {
    refreshRooms();
    scheduleRoomsRefresh();
  } else if (name !== 'menu') {
    stopRoomsRefresh();
  }
}

/* ---------- тосты: мини-очередь — боевые сообщения не перетирают друг друга ----------
   Тостов в бою много и они приходят пачкой (горение + ящик + отход + утопление…),
   а слот был один — новый замещал старый мгновенно, и половина текста терялась.
   Теперь: пока текущий тост в окне показа, новые становятся в очередь (ёмкость
   TOAST_Q_MAX; переполнение сбрасывает САМЫЙ СТАРЫЙ — свежее важнее); по
   истечении окна показывается следующий, КОРОЧЕ (TOAST_Q_MS — пачку не растягиваем);
   прождавшие дольше TOAST_STALE_MS выбрасываются (эхо старого боя не копим).
   Одиночный тост (очередь пуста) показывается как раньше — TOAST_MS. Очередь
   сбрасывается в новом матче (hudNewMatch) и возврате в меню (backToMenu) —
   тосты прошлой партии не тащим. Флаг «окно занято» (toastShown) ВНУТРЕННИЙ, не
   DOM-класс: headless-стабы не парсят index.html (там у #toast стартовый
   class="hidden"). DOM-local: протокол не тронут; обе стороны MP строят свою
   очередь из тех же событий снапшота (конвенция: тосты локальны). */
const TOAST_MS = 2200;        // окно показа «одиночного» тоста
const TOAST_Q_MS = 1500;      // окно показа тоста из очереди (пачкой — короче)
const TOAST_Q_MAX = 3;        // ёмкость очереди
const TOAST_STALE_MS = 4000;  // прождать дольше — выбросить
let toastTimer = 0;
let toastQueue = [];
let toastShown = false;
function toast(msg) {
  if (toastShown) { // текущий тост на экране — не перетираем, станем в очередь
    toastQueue.push({ msg, t: performance.now() });
    if (toastQueue.length > TOAST_Q_MAX) toastQueue.shift(); // переполнение — самый старый
    return;
  }
  _showToast(msg, TOAST_MS);
}
function _showToast(msg, ms) {
  els.toast.textContent = msg;
  els.toast.classList.remove('hidden');
  toastShown = true;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(toastNext, ms);
}
function toastNext() {
  const now = performance.now();
  while (toastQueue.length && now - toastQueue[0].t > TOAST_STALE_MS) toastQueue.shift(); // устарел — выброс
  if (!toastQueue.length) {
    els.toast.classList.add('hidden');
    toastShown = false;
    return;
  }
  const it = toastQueue.shift();
  _showToast(it.msg, TOAST_Q_MS);
}
/* сброс окна и очереди (новый матч / меню): тосты прошлой партии не тащим */
function toastReset() {
  clearTimeout(toastTimer);
  toastQueue = [];
  toastShown = false;
  els.toast.classList.add('hidden');
}
game.onToast = toast;

/* ---------- оружие: док-меню справа (сетка ячеек) ---------- */
const wdockList = $('wdock-list');
/* Кнопки по ИНДЕКСАМ таблицы, а не по позиции в DOM: ряды меняют только
   визуальный порядок, индексы/hotkeys таблицы не сдвигаются. */
let wdockButtons = [];
/* DOM-ряды дока и количество колонок. Названия групп здесь не хранятся:
   они нужны только внутренней навигации по клавишам 1–9. */
let wdockRows = [];
let wdockCols = 6;
/* подсказка к оружию: появляется при наведении на ячейку, живёт слева от дока */
const wdockTip = document.createElement('div');
wdockTip.id = 'wdock-tip';
wdockTip.className = 'hidden';
$('wdock').appendChild(wdockTip);
let tipIdx = -1; // индекс оружия под курсором (-1 — подсказки нет)
function showWeaponTip(i, b) {
  tipIdx = i;
  updateWeaponTip();
  wdockTip.classList.remove('hidden');
  // центрируем у ячейки по вертикали, держим в пределах экрана
  const dockR = $('wdock').getBoundingClientRect();
  const bR = b.getBoundingClientRect();
  let top = bR.top + bR.height / 2 - wdockTip.offsetHeight / 2;
  top = clamp(top, 8, window.innerHeight - wdockTip.offsetHeight - 8);
  wdockTip.style.top = (top - dockR.top) + 'px';
}
function hideWeaponTip() { tipIdx = -1; wdockTip.classList.add('hidden'); }
function updateWeaponTip() {
  if (tipIdx < 0 || !WEAPONS[tipIdx]) return;
  const w = WEAPONS[tipIdx];
  const c = game.cats.length ? game.invCat() : null; // инвентарь локального игрока
  const n = c ? c.ammo[tipIdx] : w.ammo;
  wdockTip.innerHTML = '<div class="t-h">' + iconHTML(w, '') + ' ' + w.name + '</div>' +
    '<div class="t-hint">' + w.hint + '</div>' +
    '<div class="t-am">Заряды: ' + (n === Infinity ? '∞' : String(Math.max(0, n | 0))) + '</div>';
}
/* векторный жук для UI: эмодзи 🪲 на части систем превращается в пустой
   квадрат, поэтому иконка — инлайновый SVG (data-URI) */
const BUG_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">' +
  '<g fill="none" stroke="#20401f" stroke-width="1.5" stroke-linecap="round">' +
  '<path d="M8 15l-2 4M12 16v4M16 15l2 4"/></g>' +
  '<ellipse cx="11" cy="11" rx="8" ry="6" fill="#2f7d3a" stroke="#1d5426" stroke-width="1.2"/>' +
  '<path d="M11 5.5v11" fill="none" stroke="#1d5426" stroke-width="1.2"/>' +
  '<circle cx="7" cy="10" r="1.5" fill="#1d5426"/>' +
  '<circle cx="14.5" cy="12.5" r="1.3" fill="#1d5426"/>' +
  '<circle cx="19.5" cy="9.5" r="3.5" fill="#264f2c"/>' +
  '<g fill="none" stroke="#264f2c" stroke-width="1.3" stroke-linecap="round">' +
  '<path d="M21 6.5l2.2-2M19.8 6l1.6-3"/></g>' +
  '<circle cx="20.8" cy="9" r="1.1" fill="#fff"/></svg>';
const BUG_ICON_SRC = 'data:image/svg+xml,' + encodeURIComponent(BUG_SVG);

/* рыбный бумеранг для UI: эмодзи 🪃 (Unicode 13) есть не на всех системах —
   иконка инлайновая SVG (data-URI), прецедент жука: деревянная дуга с
   красными концами и рыбкой на леске */
const BOOM_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">' +
  '<path d="M4 5 Q8 15 13 16 Q18 17 21 12" fill="none" stroke="#6e4623" stroke-width="5.5" stroke-linecap="round"/>' +
  '<path d="M4 5 Q8 15 13 16 Q18 17 21 12" fill="none" stroke="#c98d4b" stroke-width="3" stroke-linecap="round"/>' +
  '<circle cx="4.8" cy="5.8" r="1.3" fill="#e05545"/>' +
  '<circle cx="20.2" cy="12.8" r="1.3" fill="#e05545"/>' +
  '<path d="M20 14 L19.4 17.4" stroke="#e8e8e8" stroke-width="0.8"/>' +
  '<ellipse cx="19.2" cy="19" rx="2.5" ry="1.5" fill="#6fb7e8"/>' +
  '<path d="M16.9 19 L15.2 17.8 L15.2 20.2 Z" fill="#6fb7e8"/>' +
  '<circle cx="20.1" cy="18.6" r="0.5" fill="#1e3a52"/></svg>';
const BOOM_ICON_SRC = 'data:image/svg+xml,' + encodeURIComponent(BOOM_SVG);

/* снежный ком для UI: эмодзи ❄️ — снежинка (не ком), ⛄/☃️ — снеговик;
   иконка инлайновая SVG (data-URI), прецедент жука/бумеранга: белый ком
   с голубоватой тенью, бликом и снежными крапинками */
const SNOW_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">' +
  '<circle cx="12" cy="12" r="9" fill="#eef4ff" stroke="#8fa9c9" stroke-width="1.2"/>' +
  '<ellipse cx="8.8" cy="8.2" rx="2.7" ry="1.6" fill="#ffffff" transform="rotate(-28 8.8 8.2)"/>' +
  '<circle cx="15.2" cy="10.6" r="1.35" fill="#b3c9e4"/>' +
  '<circle cx="9.8" cy="15.2" r="1.1" fill="#b3c9e4"/>' +
  '<circle cx="15.8" cy="15.6" r="0.85" fill="#c6d8ee"/></svg>';
const SNOW_ICON_SRC = 'data:image/svg+xml,' + encodeURIComponent(SNOW_SVG);

/* двустволка для UI: у мяу-пулемёта в доке уже 🔫 — иконка двустволки
   инлайновая SVG (data-URI), прецедент жука/бумеранга/кома: два ствола
   столбиком (обрез), деревянная ложа и скоба спусковой скобы */
const DBL_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">' +
  '<rect x="5.5" y="7.8" width="16.5" height="3" rx="1" fill="#3c414d"/>' +
  '<rect x="5.5" y="11.4" width="16.5" height="3" rx="1" fill="#272b33"/>' +
  '<rect x="19.6" y="7.2" width="2.4" height="7.8" rx="1.1" fill="#6a7280"/>' +
  '<path d="M6.5 8.2 L2.6 11.6 L2.6 16.8 L5.6 16.8 L8.6 14 Z" fill="#6e4623"/>' +
  '<path d="M6.5 8.2 L4 10.4 L5.6 12 L8.2 9.8 Z" fill="#8a5a30"/>' +
  '<circle cx="10" cy="16" r="1.7" fill="none" stroke="#272b33" stroke-width="1.1"/></svg>';
const DBL_ICON_SRC = 'data:image/svg+xml,' + encodeURIComponent(DBL_SVG);

/* травмат для UI: компактный пистолет с резиновой пулей — отдельная SVG,
   чтобы не путать его с 🔫 у пулемёта и двустволки */
const TRAUMAT_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">' +
  '<path d="M4 7 H18 V11 H12 L11 14 H8 L7 20 H3 L4 11 Z" fill="#596273" stroke="#272b33" stroke-width="1"/>' +
  '<rect x="15" y="8" width="6" height="3" rx="1" fill="#8b96a8"/>' +
  '<path d="M8 12 L11 12 L10 16 L7 16 Z" fill="#272b33"/>' +
  '<path d="M5 8 H14" stroke="#aab4c4" stroke-width="1"/>' +
  '<circle cx="19" cy="5" r="2" fill="#d98c8c" stroke="#7d4545" stroke-width=".8"/></svg>';
const TRAUMAT_ICON_SRC = 'data:image/svg+xml,' + encodeURIComponent(TRAUMAT_SVG);

/* «Флак» для UI: короткий гранатомёт и веер дроби — векторная иконка вместо
   эмодзи, чтобы не зависеть от шрифта системы */
const FLAK_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">' +
  '<path d="M3 9 H16 V14 H3 Z" fill="#596273" stroke="#272b33" stroke-width="1"/>' +
  '<path d="M16 8 H21 V15 H16 Z" fill="#8b96a8" stroke="#272b33" stroke-width="1"/>' +
  '<path d="M5 14 L3 20 H7 L9 14 Z" fill="#6e4623"/>' +
  '<circle cx="7" cy="11.5" r="1.4" fill="#d7a84e"/>' +
  '<g fill="#ffd76a"><circle cx="20" cy="4" r="1.2"/><circle cx="22" cy="7" r="1"/><circle cx="18" cy="6" r="1"/></g></svg>';
const FLAK_ICON_SRC = 'data:image/svg+xml,' + encodeURIComponent(FLAK_SVG);

/* иконка оружия: у жука, рыбного бумеранга, снежного кома, двустволки,
   травмата и флака — картинка, у остальных — символ эмодзи */
function iconHTML(w, cls) {
  const cl = cls ? ' class="' + cls + '"' : '';
  if (w.bug) return '<img' + cl + ' src="' + BUG_ICON_SRC + '" alt="Супер-жук">';
  if (w.boomerang) return '<img' + cl + ' src="' + BOOM_ICON_SRC + '" alt="Рыбный бумеранг">';
  if (w.snow) return '<img' + cl + ' src="' + SNOW_ICON_SRC + '" alt="Снежный ком">';
  if (w.shotgun) return '<img' + cl + ' src="' + DBL_ICON_SRC + '" alt="Двустволка">';
  if (w.traumat) return '<img' + cl + ' src="' + TRAUMAT_ICON_SRC + '" alt="Травмат">';
  if (w.flak) return '<img' + cl + ' src="' + FLAK_ICON_SRC + '" alt="Флак">';
  return '<span' + cl + '>' + w.icon + '</span>';
}
/* Порядок для Q/E и автоперехода при кончившихся зарядах. Таблица WEAPONS
   остаётся канонической для индексов, статистики и старых хоткеев:
   weapon.dockBefore лишь переносит ячейку перед якорем. Визуальные ряды
   строятся отдельно через weaponDockGroups(), поэтому этот порядок не
   определяет расположение ячеек в доке. */
function weaponDockOrder() {
  const order = WEAPONS.map((w, i) => i);
  for (let i = 0; i < WEAPONS.length; i++) {
    const anchorKey = WEAPONS[i].dockBefore;
    if (!anchorKey) continue;
    const anchor = WEAPONS.findIndex(w => w.key === anchorKey);
    const from = order.indexOf(i);
    if (anchor < 0 || anchor === i || from < 0) continue;
    order.splice(from, 1);
    order.splice(order.indexOf(anchor), 0, i);
  }
  return order;
}
/* Логические ряды по ключам оружия. Название группы намеренно не переносится
   в DOM: оно нужно только внутренней навигации и тестам. Неизвестное новое
   оружие не теряется — попадает в служебный ряд «other» в конце. */
function weaponDockGroups() {
  const byKey = new Map();
  WEAPONS.forEach((w, i) => byKey.set(w.key, i));
  const used = new Set();
  const defs = typeof WEAPON_GROUPS !== 'undefined' ? WEAPON_GROUPS : [];
  const groups = defs.map(g => {
    const items = [];
    (g.weapons || []).forEach(key => {
      const i = byKey.get(key);
      if (i !== undefined && !used.has(i)) {
        items.push(i);
        used.add(i);
      }
    });
    return { key: g.key, items };
  });
  const rest = [];
  WEAPONS.forEach((w, i) => { if (!used.has(i)) rest.push(i); });
  if (rest.length) groups.push({ key: 'other', items: rest });
  return groups;
}
function weaponDockColumns(groups) {
  let cols = 6; // максимум в текущих рядах — шесть в модификаторах поведения
  groups.forEach(g => { if (g.items.length > cols) cols = g.items.length; });
  return cols;
}
/* Клавиши 1–9: повторное нажатие листает доступные стволы своего ряда.
   Памяти последнего выбранного по ряду нет: если текущая пушка из другого
   ряда, сразу берём первую доступную в этом ряду. */
function cycleWeaponGroup(groupIndex, dir) {
  const group = weaponDockGroups()[groupIndex];
  if (!group || !group.items.length) return;
  dir = dir === -1 ? -1 : 1;
  const inv = game.cats.length ? game.invCat() : null;
  const available = group.items.filter(i => {
    const n = inv ? inv.ammo[i] : WEAPONS[i].ammo;
    const hasAmmo = n === Infinity || n > 0;
    return hasAmmo && (!game.dblLock || WEAPONS[i].shotgun);
  });
  if (!available.length) {
    toast('В этом ряду нет доступных стволов');
    return;
  }
  const at = available.indexOf(game.selectedWeapon);
  let next;
  if (at < 0) next = dir < 0 ? available[available.length - 1] : available[0];
  else next = available[(at + dir + available.length) % available.length];
  selectWeapon(next);
}
function buildWeaponDock() {
  hideWeaponTip();
  wdockList.innerHTML = '';
  wdockButtons = [];
  wdockRows = [];
  const groups = weaponDockGroups();
  wdockCols = weaponDockColumns(groups);
  if (wdockList.style.setProperty) wdockList.style.setProperty('--wdock-cols', String(wdockCols));
  else wdockList.style['--wdock-cols'] = String(wdockCols); // лёгкие DOM-заглушки в headless-тестах
  groups.forEach((group, groupIndex) => {
    const row = document.createElement('div');
    row.className = 'wgroup';
    row.dataset.group = group.key; // служебный атрибут, не видимый текст
    /* Узкая полоса слева — только подсказка клавиши. Название ряда не
       показываем; служебный ряд other получает нейтральный маркер. */
    const number = document.createElement('span');
    number.className = 'wgroup-num';
    number.textContent = groupIndex < 9 ? String(groupIndex + 1) : '•';
    if (groupIndex < 9) number.title = 'Клавиша ' + String(groupIndex + 1);
    row.appendChild(number);
    const items = document.createElement('div');
    items.className = 'wgroup-items';
    group.items.forEach(i => {
      const w = WEAPONS[i];
      const b = document.createElement('button');
      b.type = 'button';
      // секретное оружие (флаг secret) — золотая ячейка: в доке её не видно,
      // пока зарядов 0 (refreshWeaponBtns прячет пустые); после золотого ящика
      // ячейка появляется — золотая рамка и свечение выделяют её
      b.className = 'witem' + (w.secret ? ' golden' : '');
      b.dataset.weaponIndex = String(i);
      /* Цифры 1–9 относятся к рядам, а не к позициям таблицы, поэтому
         старые подсказки на отдельных ячейках больше не показываем. */
      b.innerHTML = iconHTML(w, 'ic') + '<b class="ct"></b>';
      b.addEventListener('click', () => selectWeapon(i));
      b.addEventListener('mouseenter', () => showWeaponTip(i, b));
      b.addEventListener('mouseleave', hideWeaponTip);
      wdockButtons[i] = b;
      items.appendChild(b);
    });
    /* Пустые ячейки справа добивают ряд до общей ширины. refreshWeaponBtns
       показывает только нужное число заглушек с учётом кончившихся зарядов. */
    const placeholders = [];
    for (let slot = 0; slot < wdockCols; slot++) {
      const ph = document.createElement('span');
      ph.className = 'witem wempty';
      ph.setAttribute('aria-hidden', 'true');
      items.appendChild(ph);
      placeholders.push(ph);
    }
    row.appendChild(items);
    wdockList.appendChild(row);
    wdockRows.push({ key: group.key, items: group.items, el: row, number, placeholders });
  });
}
buildWeaponDock();
$('wdock').addEventListener('mouseleave', hideWeaponTip);
$('wdock-cur').addEventListener('click', () => $('wdock').classList.toggle('open'));
/* тип последнего указателя (capture-слушатель ниже): на тач-устройствах док
   оружия закрывается выбором/тапом по полю — эмулированный :hover и всплывшая
   по тапу подсказка иначе оставались бы висеть */
let lastPtrTouch = false;
window.addEventListener('pointerdown', e => { lastPtrTouch = e.pointerType !== 'mouse'; }, true);

function selectWeapon(i) {
  i = clamp(i, 0, WEAPONS.length - 1);
  const active = game.cats.length ? game.activeCat() : null;
  if (active && active.jetActive) { toast('Ранец включён — завершите ход (Enter)'); return; }
  /* двустволка: после первого выстрела ход НЕ завершён, но выбор зафиксирован
     — сменить оружие в этом ходу нельзя (доступен только второй ствол; кот при
     этом полноценно ходит). Ту же проверку держит tryFire на симуляторе */
  if (game.dblLock && !WEAPONS[i].shotgun) { toast('Двустволка: сначала второй ствол!'); return; }
  const c = game.cats.length ? game.invCat() : null; // инвентарь локального игрока
  /* двустволка при фиксации доступна и с 0 зарядов: второй ствол бесплатен
     (заряд списан первым выстрелом) — блок «заряды кончились» её не касается */
  if (c && !game.dblLock && !(c.ammo[i] > 0)) { toast(WEAPONS[i].name + ' — заряды кончились'); return; }
  // смена оружия снимает выбор квантового котика (кольцо не должно висеть)
  if (game.swapPick || game.swapPickB) { game.swapPick = null; game.swapPickB = null; }
  game.selectedWeapon = i;
  Sfx.click();
  // телефон: выбор оружия закрывает док (открыт тапом по wdock-cur) и гасит
  // всплывшую по эмулированному наведению подсказку
  $('wdock').classList.remove('open');
  if (lastPtrTouch) hideWeaponTip();
  refreshWeaponBtns();
  updateBeamSpin();
  applyJetpackInput();
  applyKeyDir(); // гость без жетона сразу передаёт хосту снятие обычной ходьбы
}
function refreshWeaponBtns() {
  const c = game.cats.length ? game.invCat() : null; // инвентарь локального игрока
  /* двустволка зафиксирована (первый выстрел был): остальные ячейки дока
     приглушены — выбор недоступен (блок в selectWeapon), выбран только ствол */
  $('wdock').classList.toggle('dbl-lock', !!game.dblLock);
  // выбранное оружие кончилось — автопереход к следующему доступному
  // (при фиксации двустволки выбор НЕ уводим: ствол остаётся выбран —
  // второй ствол бесплатен, nextTurn снимет фиксацию)
  if (c && !game.dblLock && !(c.ammo[game.selectedWeapon] > 0)) {
    const order = weaponDockOrder();
    const at = order.indexOf(game.selectedWeapon);
    for (let k = 1; k <= order.length; k++) {
      const j = order[(at + k + order.length) % order.length];
      if (c.ammo[j] > 0) { game.selectedWeapon = j; updateBeamSpin(); break; }
    }
  }
  const hiddenByIndex = [];
  for (let i = 0; i < WEAPONS.length; i++) {
    const item = wdockButtons[i];
    if (!item) continue;
    item.classList.toggle('sel', i === game.selectedWeapon);
    const n = c ? c.ammo[i] : WEAPONS[i].ammo;
    const ct = item.querySelector('.ct');
    if (ct) ct.textContent = n === Infinity ? '∞' : String(Math.max(0, n | 0));
    /* оружие с 0 зарядов прячется из дока целиком (а не тускнеет);
       бесконечное (рыба, базука) видно всегда; двустволка при фиксации
       видна и с 0 зарядов — второй ствол бесплатен */
    const hidden = !(n === Infinity || n > 0) && !(game.dblLock && WEAPONS[i].shotgun);
    hiddenByIndex[i] = hidden;
    item.style.display = hidden ? 'none' : '';
    if (hidden && tipIdx === i) hideWeaponTip();
  }
  /* Пустые по зарядам ряды полностью скрыты. В неполном ряду справа
     остаются пустые ячейки, чтобы сетка не «прыгала» при расходе. */
  wdockRows.forEach(row => {
    let visible = 0;
    row.items.forEach(i => { if (!hiddenByIndex[i]) visible++; });
    row.el.classList.toggle('empty', visible === 0);
    row.el.style.display = visible ? '' : 'none';
    const emptyCount = visible ? Math.max(0, wdockCols - visible) : 0;
    row.placeholders.forEach((ph, slot) => {
      ph.style.display = slot < emptyCount ? '' : 'none';
    });
  });
  const w = WEAPONS[game.selectedWeapon];
  $('wdock-icon').innerHTML = iconHTML(w, '');
  $('wdock-name').textContent = w.name;
  if (tipIdx >= 0) updateWeaponTip(); // подсказка открыта — обновить заряды в ней
}

/* ---------- HUD ---------- */
let hudSig = '';

/* Красная вспышка чипа при падении hp («Сочность 9»): если hp упало с прошлой
   перерисовки, чип получает класс .hurt (CSS-анимация chipHurt — одноразовая)
   на CHIP_HURT_MS. Класс навешивается ПРИ СБОРКЕ HTML, а не через setTimeout:
   если окно ещё не истекло, а HUD перерисовался (например, тикнул таймер),
   новый чип класс сохраняет и вспышка не обрывается; по истечении окна класс
   уже не навешивается. Урон читается краем глаза на панели команды. HUD
   DOM-local: в мультиплеере обе стороны вспыхивают своими панелями из одних
   и тех же данных снапшотов — протокол не тронут */
const CHIP_HURT_MS = 600; // окно вспышки (CSS-анимация .55 с — с небольшим запасом)
/* Зелёная волна чипа при ЛЕЧЕНИИ («Сочность 10»): парный отклик к красной
   вспышке — если hp выросло (молоко, heal 30), чип получает класс .heal
   (CSS-анимация chipHeal — мягкая зелёная пульсация без тряски) на
   CHIP_HEAL_MS. Та же сверка hp с прошлой перерисовкой и то же окно; если
   окна урона и лечения открыты одновременно (попадание и тут же молоко),
   приоритет у урона — зелёная не перекрывает тревогу, а доигрывает после */
const CHIP_HEAL_MS = 600;
let hudPrevHp = null;     // hp на прошлой перерисовке (индексация как game.cats)
let hudHurtUntil = null;  // до какого момента (мс, performance.now) чип держит .hurt
let hudHealUntil = null;  // …и .heal (зелёная волна лечения)

/* «Берёт лид по урону»: если кот отъёмает лидерство по урону у напарника
   (teamMvp сменился на другого кота, и разрыв — не меньше MVP_LEAD_MIN_GAP),
   всплывает тост и тихий акцент Sfx.lead(). ОДИН РАЗ на команду за матч:
   повторные перехваты лидера тот же матч уже не анонсируют (иначе тост шумел
   бы на каждом «качественном» изменении цифр). Первая кровь НЕ анонсируется —
   лидера ещё не было, отъемать нечего. DOM-local: в MP урон едет снапшотом
   (9-е поле массива кота), поэтому обе стороны видят один и тот же тост из
   одних и тех же данных — протокол не тронут */
const MVP_LEAD_MIN_GAP = 5;        // минимальный разрыв, чтобы перехват стоило объявлять
let mvpLeadPrev = [null, null];    // текущий лидер по урону каждой команды (кот или null)
let mvpLeadDone = [false, false];  // тост этой команды уже прозвучал в этом матче

/* Новый матч (старт/реванш на любой из сторон): сбрасываем и сигнатуру,
   и состояние вспышек. Без сброса hp павших котов прошлой партии (0) при
   спавне новой «вылечится» до 100 — чипы ложно вспыхнули бы зелёным */
function hudNewMatch() {
  hudSig = '';
  hudPrevHp = null;
  hudHurtUntil = null;
  hudHealUntil = null;
  mvpLeadPrev = [null, null]; // лидеры прошлой партии не переезжают
  mvpLeadDone = [false, false];
  toastReset(); // очередь тостов прошлой партии в новый бой не переезжает
}

function teamLabel(t) {
  if (t === 0) return '🔴 ' + TEAM_NAMES[0] + (game.names[0] ? ' · ' + game.names[0] : '');
  if (game.mode === 'ai') return '🤖 ' + TEAM_NAMES[1] + ' · боты';
  return '🔵 ' + TEAM_NAMES[1] + (game.names[1] ? ' · ' + game.names[1] : '');
}

/* Суммарная полоса HP отряда (идея бэклога №21): glance-ощущение «сколько
   ресурса осталось у ОТРЯДА» — оценить перевес, не перечитывая 3–5 чипов.
   Ширина = Σ hp ЖИВЫХ котов / (CATS_PER_TEAM × 100): мёртвых отсекает фильтр
   alive (упавший за карту кот hp НЕ обнуляет — смерть его не «лечит» в
   знаменателе), знаменатель не меняется — полоса убывает и от урона, и от
   потерь. Тон — тот же язык, что у hp-полосок чипов: зелёный → жёлтый (≤60%)
   → красный (≤30%); тултип несёт точные числа. Зовётся из updateHUD при
   перерисовке (hp входит в sig — записи ровно на изменениях, без каждого
   кадра). DOM-local: hp едет снапшотом (5-е поле массива кота), обе стороны
   MP рисуют из своих данных — протокол не тронут */
function setTeamHpBar(t, sum) {
  const box = t === 0 ? els.thp0 : els.thp1;
  const fill = t === 0 ? els.thp0f : els.thp1f;
  const max = CATS_PER_TEAM * 100;
  const pct = clamp(sum, 0, max) / max;
  fill.style.width = (pct * 100).toFixed(1) + '%';
  fill.className = pct <= 0.3 ? 'low' : pct <= 0.6 ? 'mid' : '';
  box.title = 'HP отряда: ' + Math.round(sum) + ' / ' + max;
}
/* Полоса убывания времени хода под строкой хода (идея бэклога №20):
   glance-ощущение «сколько осталось хода» — число (#turn-timer) показывает
   секунды, полоса — дробную долю отсчёта, полная в начале хода и тающая к 0.
   ПОЛОСА СЛЕДУЕТ ЗА ЧИСЛОМ: в фазе aim ширина = timer / TURN_TIME; в окне
   отхода (flight + retreatT > 0) число показывает обратный отсчёт отхода —
   полоса показывает retreatT / RETREAT_T (окно отхода — тоже живой отсчёт;
   статичная полоса замороженного таймера в полёте была бы мёртвым грузом).
   В остальных фазах (полёт без отхода, развозка, указка) число — «—»,
   полоса скрыта (отсчёта нет). Обновляется КАЖДЫЙ кадр прямой записью
   style.width — ВЫЗОВ ДО sig-проверки updateHUD: в сигнатуре только целые
   секунды (Math.ceil), дробная часть их не меняет, и при совпавшей сигнатуре
   updateHUD выходит рано — полоса обязана обновиться до этого выхода.
   НЕ краснеет — контраст с .urgent-числом намеренный: тревогу выражает
   число, полоса лишь информирует (золотая, как число). На паузе update
   заморожен — полоса замирает (конвенция «Атмосфера 5»). MP: обе стороны рисуют из
   своего таймера (симулятор — дробями, наблюдатель — целыми секундами tl
   снапшота, полоса шагает раз в секунду — деградация мягкая); ПРОТОКОЛ НЕ
   ТРОНУТ. DOM-local */
function setTurnBar() {
  const show = game.state === 'playing' &&
    (game.phase === 'aim' || (game.phase === 'flight' && game.retreatT > 0));
  els.turnTbar.classList.toggle('hidden', !show);
  if (!show) return;
  const frac = game.phase === 'aim'
    ? clamp(game.timer / TURN_TIME, 0, 1)
    : clamp(game.retreatT / RETREAT_T, 0, 1);
  els.turnTbarf.style.width = (frac * 100).toFixed(1) + '%';
}
function updateHUD() {
  if (!game.terrain) return;
  setTurnBar(); // полоса отсчёта — каждый кадр, до sig-проверки (см. выше)
  /* «Золотой след»: команда подобрала золотой ящик (заряды секрета > 0) —
     отметка в localStorage для мерцания заголовка в меню («Золотой след»
     выше по коду). «Своя» команда — как у счёта рекорда: гостю принадлежит
     команда 1, во всех остальных режимах — 0 (бот секрет не находит за
     игрока). В «Безлимитном» арсенале отметку НЕ ставим: у секрета ∞ с
     самого старта — это не находка из сундука. Опрос дёшев: один индекс
     в общем пуле зарядов */
  if (SECRET_WI >= 0 && !secretTrailMarked && game.cats.length && game.arsenal !== 'unlim') {
    const myTeam = game.mode === 'guest' ? 1 : 0;
    if (game.catAt(myTeam, 0).ammo[SECRET_WI] > 0) markSecretTrail();
  }
  // сигнатура — перерисовываем HUD только при изменениях (личный урон включён:
  // плашка «⚔N» на чипе перерисовывается ровно когда урон изменился)
  const sig = [
    game.names.join('|'), game.mode, game.turnTeam, game.turnIdx, game.phase,
    Math.ceil(game.timer), game.retreatT > 0 ? Math.ceil(game.retreatT) : 0,
    game.timerStarted ? 1 : 0, game.wind.toFixed(1), game.selectedWeapon, game.dblLock ? 1 : 0,
    game.cats.map(c => (c.alive ? '' : 'x') + c.hp + (c.dmg > 0 ? ':' + Math.round(c.dmg) : '')).join(','),
    game.cats.map(c => c.ammo.join('.')).join('|'),
  ].join('#');
  if (sig === hudSig) return;
  hudSig = sig;
  const nowMs = performance.now();

  // изменение hp с прошлой перерисовки — открыть окно вспышки:
  // падение — .hurt (красная), рост у живого — .heal (зелёная волна)
  const nCats = game.cats.length;
  if (!hudPrevHp || hudPrevHp.length !== nCats) {
    // первая перерисовка (или состав котов сменился) — запоминаем hp без вспышки
    hudPrevHp = game.cats.map(c => c.hp);
    hudHurtUntil = new Array(nCats).fill(0);
    hudHealUntil = new Array(nCats).fill(0);
  } else {
    for (let i = 0; i < nCats; i++) {
      const hp = game.cats[i].hp;
      if (hp < hudPrevHp[i]) hudHurtUntil[i] = nowMs + CHIP_HURT_MS;
      else if (hp > hudPrevHp[i] && game.cats[i].alive) hudHealUntil[i] = nowMs + CHIP_HEAL_MS;
      hudPrevHp[i] = hp;
    }
  }

  els.name0.textContent = teamLabel(0);
  els.name1.textContent = teamLabel(1);

  // MVP каждой команды (самый результативный по Cat.dmg) — золотой акцент чипа,
  // синхронно с «🏆 MVP матча» финального экрана (teamMvp — тот же источник данных;
  // в MP урон едет снапшотом, поэтому акцент одинаков у обеих сторон)
  const mvps = [teamMvp(0), teamMvp(1)];
  checkMvpLead(mvps); // перехват лидера по урону — тост «берёт лид» (один раз на команду)

  // чипсы котов
  for (let t = 0; t < 2; t++) {
    const row = t === 0 ? els.cats0 : els.cats1;
    let html = '';
    let hpSum = 0; // суммарное HP отряда для полосы под чипами (идея №21)
    for (let i = 0; i < CATS_PER_TEAM; i++) {
      const c = game.catAt(t, i);
      // в сумму входят ТОЛЬКО живые: упавший за карту кот hp не обнуляет
      // (смерть его не «лечит»), а знаменатель полосы неизменен
      if (c.alive) hpSum += clamp(c.hp, 0, 100);
      const active = game.state === 'playing' && game.phase !== 'over' && game.turnTeam === t && game.turnIdx === i;
      const hurt = nowMs < hudHurtUntil[t * CATS_PER_TEAM + i]; // ударило — вспыхивает красным
      const heal = !hurt && nowMs < hudHealUntil[t * CATS_PER_TEAM + i]; // вылечено — зелёная волна
      // личный урон («MVP матча» в реальном времени): плашка «⚔N» в левом верхнем
      // углу (значок причины смерти — в правом, не мешают); у самого результативного
      // кота команды чип золотой (.mvp). Нулевой урон — ни плашки, ни акцента
      const dmgN = Math.round(c.dmg || 0);
      const isMvp = dmgN > 0 && mvps[t] === c;
      const cls = 'cat-chip' + (c.alive ? '' : ' dead') + (active ? ' active' : '') + (isMvp ? ' mvp' : '') + (c.hp <= 30 ? ' low' : c.hp <= 60 ? ' mid' : '') + (hurt ? ' hurt' : heal ? ' heal' : '');
      // тултип мёртвого чипа — имя + причина смерти: чем закончился кот, видно,
      // не отводя взгляд от HUD (живым — просто имя, как раньше); плюс значок
      // причины в углу чипа — виден сразу, без наведения (тот же набор, что
      // на финальном экране). Обёртка .chip-face нужна, чтобы посерение мёртвого
      // чипа (CSS-фильтр) не трогало цветной значок
      let tip = c.name;
      let badge = '';
      if (!c.alive) {
        const info = deathCauseInfo(c.deathCause); // неизвестный/пустой код → без суффикса и значка
        if (info) {
          tip += ' — ' + info[1] + ' ' + info[2];
          badge = '<span class="chip-cause c-' + info[0] + '">' + info[1] + '</span>';
        }
      }
      if (dmgN > 0) tip += ' · ⚔️ ' + dmgN; // сколько кот нанес сам — в тултипе и плашкой
      // полученный урон (🛡) — только в тултипе: на лице чипа и так две плашки
      // (⚔ и значок причины), третья загромождает; hp и так видно по полоске
      const takenN = Math.round(c.dmgTaken || 0);
      if (takenN > 0) tip += ' · 🛡️ ' + takenN;
      const dmgBadge = dmgN > 0 ? '<span class="chip-dmg">⚔' + dmgN + '</span>' : '';
      html += '<div class="' + cls + '" title="' + escAttr(tip) + '">' +
        '<div class="chip-face">' + (c.alive ? '🐱' : '😿') +
        '<div class="hpbar"><i style="width:' + clamp(c.hp, 0, 100) + '%"></i></div></div>' +
        badge + dmgBadge + '</div>';
    }
    row.innerHTML = html;
    setTeamHpBar(t, hpSum); // полоса суммарного HP отряда (идея №21)
  }

  // ветер
  const w = game.wind;
  els.windArrow.textContent = Math.abs(w) < 0.15 ? '·' : (w > 0 ? '→→' : '←←');
  els.windVal.textContent = Math.abs(w).toFixed(1);

  // ход
  const active = game.activeCat();
  let tn = active ? active.name : '—';
  if (game.phase === 'supply') tn = 'Развозка припасов…';
  if (game.phase === 'pointer') tn = 'Приманка-указка…';
  if (game.phase === 'flight' && game.retreatT > 0) tn = (active ? active.name + ' — ' : '') + 'отход…';
  // двустволка: первый выстрел был — ход продолжается, зафиксирован второй ствол
  if (game.dblLock && game.phase === 'aim') tn += ' — второй ствол';
  if (active && active.jetActive && game.phase === 'aim') tn += ' — ранец · топливо ' + Math.ceil(active.jetFuel) + '%';
  if (game.mode === 'ai' && game.turnTeam === 1 && game.phase === 'aim') tn += ' думает…';
  if (game.mode === 'guest' && game.turnTeam === 1 && game.phase === 'aim') tn += ' (ты)';
  if (game.mode === 'host' && game.turnTeam === 0 && game.phase === 'aim') tn += ' (ты)';
  els.turnName.textContent = tn;

  const tl = Math.max(0, Math.ceil(game.timer));
  // в «отходе» таймер показывает остаток секунд свободной ходьбы, а не ходовой таймер
  els.turnTimer.textContent = game.phase === 'aim' ? tl : (game.retreatT > 0 ? Math.max(0, Math.ceil(game.retreatT)) : '—');
  els.turnTimer.classList.toggle('urgent', game.phase === 'aim' && game.timerStarted && tl <= 10);

  els.btnSkip.disabled = !game.canLocalControl() || game.phase !== 'aim';
  refreshWeaponBtns();
}

/* ---------- серия матчей (личный рекорд) ----------
 * победы/поражения этого игрока копятся между матчами и живут в
 * localStorage. «Свой» для счёта: в гостевом мультиплеере — команда 1,
 * во всех остальных режимах — команда 0 (в хот-ситах профиль/имя у
 * первого игрока, значит и его рекорд). streak > 0 — подряд побед,
 * < 0 — подряд поражений; недоигранные матчи (вышел в меню, оборвалась
 * связь) в рекорд не пишутся. */
const REC_KEY = 'catz-record';
let record = { w: 0, l: 0, streak: 0 };

/* русская множественность: plural(5, ['победа','победы','побед']) */
function plural(n, forms) {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return forms[2];
  if (b > 1 && b < 5) return forms[1];
  if (b === 1) return forms[0];
  return forms[2];
}

function loadRecord() {
  try {
    const r = JSON.parse(localStorage.getItem(REC_KEY));
    if (r && isFinite(r.w) && isFinite(r.l)) {
      record = { w: Math.max(0, r.w | 0), l: Math.max(0, r.l | 0), streak: r.streak | 0 };
    }
  } catch (e) {}
}

function saveRecord() {
  try { localStorage.setItem(REC_KEY, JSON.stringify(record)); } catch (e) {}
}

function resetRecord() {
  record = { w: 0, l: 0, streak: 0 };
  saveRecord();
}

/* результат матча в рекорд; null — если режим не игровой (защита) */
function recordMatchResult(winner) {
  const modes = ['ai', 'hotseat', 'host', 'guest'];
  if (modes.indexOf(game.mode) < 0) return null;
  const myTeam = game.mode === 'guest' ? 1 : 0;
  const win = winner === myTeam;
  if (win) { record.w++; record.streak = record.streak > 0 ? record.streak + 1 : 1; }
  else { record.l++; record.streak = record.streak < 0 ? record.streak - 1 : -1; }
  saveRecord();
  return win;
}

const WORDS_WIN = ['победа', 'победы', 'побед'];
const WORDS_LOSE = ['поражение', 'поражения', 'поражений'];

/* «· 🔥 3 победы подряд» / «· ❄️ 2 поражения подряд» / '' */
function streakSuffix() {
  if (record.streak >= 2) return ' · 🔥 ' + record.streak + ' ' + plural(record.streak, WORDS_WIN) + ' подряд';
  if (record.streak <= -2) return ' · ❄️ ' + (-record.streak) + ' ' + plural(record.streak, WORDS_LOSE) + ' подряд';
  return '';
}

function recordLineText() {
  if (!record.w && !record.l) return '🐾 Серии пока нет — сыграй первый бой!';
  return '🏆 Серия: ' + record.w + ' ' + plural(record.w, WORDS_WIN) +
    ' · ' + record.l + ' ' + plural(record.l, WORDS_LOSE) + streakSuffix();
}

function updateRecordLine() {
  els.recordText.textContent = recordLineText();
}

loadRecord();
updateRecordLine();
els.btnRecReset.addEventListener('click', () => {
  Sfx.click();
  resetRecord();
  updateRecordLine();
  toast('Рекорд обнулён — впереди новая серия!');
});

/* ---------- конец матча ---------- */

/* разбивка причин смертей для финального экрана и значков HUD: коды совпадают
   с полем `c` события 'die' (game.js), порядок фиксированный — показываем
   только ненулевые причины; «Взрыв» — сборная солянка оружия (взрывы, молния,
   пули). Запись = [код, иконка, название]: иконка едет и в текстовые метки,
   и в значок причины на мёртвом чипе HUD. «Лава» и «Огонь» — разные причины:
   механика горения у них общая, но игрок должен видеть, что именно сожгло
   кота (лава льётся с неба, огонь — струя огнемёта и залитая им земля) */
const DEATH_CAUSES = [
  ['boom', '💥', 'Взрыв'],
  ['water', '🌊', 'Утопление'],
  ['lava', '🌋', 'Лава'],
  ['fire', '🔥', 'Огонь'],
  ['mimic', '🦷', 'Мимик'],
  ['fall', '⬇️', 'Падение'],
  ['poison', '☠️', 'Яд'],
];

/* запись причины по коду (или null для неизвестного/пустого); единый источник
   для меток, тултипов и значков. Вызывается из updateHUD только в рантайме
   (rAF-цикл), поэтому обращение к DEATH_CAUSES выше по коду безопасно */
function deathCauseInfo(code) {
  for (const row of DEATH_CAUSES) if (row[0] === code) return row;
  return null;
}

/* метка причины смерти по коду — «💥 Взрыв» для тултипа чипа и разбивок;
   неизвестный/пустой код → пустая строка (тогда просто имя) */
function deathCauseLabel(code) {
  const r = deathCauseInfo(code);
  return r ? r[1] + ' ' + r[2] : '';
}

/* экранирование текста для HTML: имена котов — свободный ввод игрока,
   кавычка/угловая скобка раньше времени закрыла бы атрибут или тег
   (годится и для текстовых узлов — экранируются & < > ") */
function escAttr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/* «MVP матча»: самый результативный кот команды — максимум нанесённого ею
   урона (Cat.dmg; в MP поле синхронизируется снапшотом, поэтому разбивка
   одинакова у хост и гостя и во всех режимах). Команда без урона → null
   (MVP не объявляется, чтобы нулевая строка не засоряла экран) */
function teamMvp(t) {
  let best = null;
  for (let i = 0; i < CATS_PER_TEAM; i++) {
    const c = game.catAt(t, i);
    if (c && c.dmg > 0 && (!best || c.dmg > best.dmg)) best = c;
  }
  return best;
}

/* Смена лидера по урону — тост «берёт лид» (см. состояние mvpLead* в HUD-секции).
   Зовётся из updateHUD после вычисления mvps: перерисовка бывает ровно когда
   урон изменился (dmg входит в сигнатуру), поэтому проверка дешёвая.
   Лидер запоминается ВСЕГДА (даже когда разрыв мал и тост не звучит) — иначе
   застрявший на полпути prev анонсировал бы «перехват» позже зря.
   В MP роли не играют: dmg едет снапшотом, хост/гость/наблюдатели видят одни
   и те же цифры — тост одинаков у всех, жетон и судейство ходов не тронуты */
function checkMvpLead(mvps) {
  if (game.state !== 'playing') return; // после боя лид меняет только финальная строка — тост не нужен
  for (let t = 0; t < 2; t++) {
    const prev = mvpLeadPrev[t];
    const cur = mvps[t];
    mvpLeadPrev[t] = cur;
    if (!prev || !cur || prev === cur || mvpLeadDone[t]) continue;
    if (cur.dmg < prev.dmg + MVP_LEAD_MIN_GAP) continue; // разрыв мал — не шумим
    mvpLeadDone[t] = true;
    game.toast('⚔️ ' + cur.name + ' берёт лид по урону!');
    Sfx.lead();
  }
}

/* «Коты» финального экрана — разбивка «кто чем закончил» ПО КАЖДОМУ коту:
   выживший — с остатком hp (🐱 — ❤️ N), павший — с причиной (😿 — 💥 Взрыв /
   🔥 Лава / …); у каждого с уроном — «⚔️ N» (сколько нанес сам), у каждого
   «пинавшего» — «🛡️ N» (сколько получил сам), а самому результативному
   коту команды — золотая строка с 🏆. deathCause и dmg лежат
   у кота ЛОКАЛЬНО у обеих сторон (симулятор считает в damageCat, наблюдатель
   получает из тех же событий и снапшота), поэтому разбивка одинакова у хост
   и гостя. Имена (в т.ч. ввод игрока) экранируются. Пустой состав → '' (блок
   скроется) */
function rosterHtml() {
  if (!game.cats || !game.cats.length) return '';
  const mvps = [teamMvp(0), teamMvp(1)];
  let html = '<div class="roster-grid">';
  for (let t = 0; t < 2; t++) {
    html += '<div class="roster-team"><div class="roster-head">' + escAttr(teamLabel(t)) + '</div>';
    for (let i = 0; i < CATS_PER_TEAM; i++) {
      const c = game.catAt(t, i);
      if (!c) continue;
      const isMvp = mvps[t] === c;
      /* числовые сегменты — в span.rb (white-space: nowrap): строка может
         переноситься (имена — свободный ввод, с 🛡 строки длиннее), но не
         рвать «иконка + число» пополам */
      let row;
      if (c.alive) {
        row = (isMvp ? '🏆 ' : '🐱 ') + escAttr(c.name) + ' — <span class="rb">❤️ ' + Math.max(0, Math.round(c.hp)) + '</span>';
      } else {
        const dl = deathCauseLabel(c.deathCause); // неизвестный код → просто имя
        row = (isMvp ? '🏆 ' : '😿 ') + escAttr(c.name) + (dl ? ' — ' + dl : '');
      }
      if (c.dmg > 0) row += ' · <span class="rb">⚔️ ' + Math.round(c.dmg) + '</span>';
      // полученный урон за матч (🛡): кто сколько пинали — рядом с нанесённым
      // (у павших строка приглушена тем же классом .dead — счётчик виден)
      if (c.dmgTaken > 0) row += ' · <span class="rb">🛡️ ' + Math.round(c.dmgTaken) + '</span>';
      html += '<div class="roster-row' + (c.alive ? '' : ' dead') + (isMvp ? ' mvp' : '') + '">' + row + '</div>';
    }
    html += '</div>';
  }
  return html + '</div>';
}

/* «Любимое оружие» финального экрана — память арсенала (идея №63): топ-3
   орудий по числу выстрелов ЗА ВСЕ матчи (счётчик catz-wstats в localStorage,
   game.js: копится в tryFire/placeBeam при своих выстрелах). Иконка — та же
   iconHTML, что у дока (прецедент: ячейки дока/подсказка); имя — из ТЕКУЩЕЙ
   таблицы WEAPONS (индексы внутри партии согласованы — таблица хоста едет
   гостю в wp; между партиями с разными таблицами допустимый шум, см. game.js).
   Нулевые пропуски; блок пуст ('') — если выстрелов ещё не было (приём
   секрета/MVP: нулевая строка не анонсировала бы). Имена экранируются */
function favoriteWeaponsHtml() {
  const arr = wstatsLoad();
  const idx = [];
  for (let i = 0; i < arr.length; i++) if (arr[i] > 0 && WEAPONS[i]) idx.push(i);
  if (!idx.length) return '';
  idx.sort((a, b) => arr[b] - arr[a]); // по убыванию; ничьи — по индексу (сортировка устойчива)
  let html = '<div class="roster-team"><div class="roster-head">🎖️ Любимое оружие — за все матчи</div>';
  for (let k = 0; k < idx.length && k < 3; k++) {
    const i = idx[k], w = WEAPONS[i];
    html += '<div class="roster-row fav-row">' + iconHTML(w, 'ic') + ' ' + escAttr(w.name) +
      ' — <span class="rb">×' + arr[i] + '</span></div>';
  }
  return html + '</div>';
}

game.onOver = winner => {
  els.goTitle.textContent = '🏆 Победили ' + TEAM_NAMES[winner] + '!';
  els.goSub.textContent = winner === 0
    ? 'Мяучание торжествует! 😸'
    : (game.mode === 'ai' ? 'Дворовые-боты сыграли нагло… Реванш?' : 'Было весело! Кошек не жаль. Реванш?');
  // статистика боя: урон/фраги/выстрелы по командам + применения секрета +
  // потери и причины смертей
  const s = game.stats;
  let hasMvp = false; // была ли строка «🏆 MVP матча» (золотой акцент финального экрана)
  if (s) {
    let html = 'Урон: 🔴 ' + Math.round(s.dmg[0]) + ' · 🔵 ' + Math.round(s.dmg[1]) +
      '<br>Фраги: 🔴 ' + s.kills[0] + ' · 🔵 ' + s.kills[1] +
      '<br>Выстрелов: 🔴 ' + s.shots[0] + ' · 🔵 ' + s.shots[1] +
      '<br>Потери: 🔴 ' + s.deaths[0] + ' · 🔵 ' + s.deaths[1];
    /* MVP матча: самые результативные коты команд (Cat.dmg — в MP синхронизируется
       снапшотом, разбивка одинакова у обеих сторон); строка скрыта, если ни одна
       команда не нанесла урона — тот же приём, что у «Котаклизма», без спама нулями.
       Обёрнута в .go-mvp — золотое мерцание героя боя (style.css, синхронно с
       конфетти-залпом ниже) */
    const mvps = [teamMvp(0), teamMvp(1)].filter(Boolean);
    if (mvps.length) {
      hasMvp = true;
      html += '<br><span class="go-mvp">🏆 MVP матча: ' +
        mvps.map(c => (c.team === 0 ? '🔴 ' : '🔵 ') + escAttr(c.name) + ' — ' + Math.round(c.dmg)).join(' · ') + '</span>';
    }
    /* счётчик секрета: только если «Котаклизм» применяли — нулевая строка
       «анонсировала» бы секрет тем, кто его ещё не видел */
    if (s.secrets && s.secrets[0] + s.secrets[1] > 0)
      html += '<br>☄️ Котаклизм: 🔴 ' + s.secrets[0] + ' · 🔵 ' + s.secrets[1];
    const causes = [];
    for (const row of DEATH_CAUSES) if (s.causes[row[0]]) causes.push(deathCauseLabel(row[0]) + ' ×' + s.causes[row[0]]);
    if (causes.length) html += '<br>Причины смертей: ' + causes.join(' · ');
    els.goStats.innerHTML = html;
  } else {
    els.goStats.innerHTML = '';
  }
  // «Коты»: чем закончил каждый — выжившие с hp, павшие с причиной
  const roster = rosterHtml();
  els.goCats.innerHTML = roster;
  els.goCats.classList.toggle('hidden', !roster);
  // память арсенала: любимое оружие за все матчи (топ-3; блок скрыт, если
  // выстрелов ещё не было — приём секрета/MVP)
  const fav = favoriteWeaponsHtml();
  els.goWeapons.innerHTML = fav;
  els.goWeapons.classList.toggle('hidden', !fav);
  // личный рекорд серии: обновляем и показываем на финальном экране
  const recWin = recordMatchResult(winner);
  els.goRecord.textContent = recWin === null ? '' :
    (recWin ? '😸 Победа! ' : '😿 Поражение. ') +
    'Рекорд: ' + record.w + ' ' + plural(record.w, WORDS_WIN) + ' — ' +
    record.l + ' ' + plural(record.l, WORDS_LOSE) + streakSuffix();
  els.goStatus.textContent = '';
  els.goSameMap.checked = false; // выбор «та же карта» — на один реванш, в свежем экране снят
  if (game.mode === 'guest') els.btnRematch.disabled = false;
  /* золотой акцент MVP: когда появляется финальный экран со строкой «🏆 MVP
     матча» — золотой конфетти-залп на канвасе (виден сквозь полупрозрачный
     оверлей вокруг панели) и короткий звонкий «блинг» (Sfx.gold). Чисто
     локальный визуал: протокол не тронут, в мультиплеере срабатывает у обеих
     сторон (dmg едет снапшотом — MVP у хост и гостя одинаковый) */
  setTimeout(() => {
    showScreen('gameover');
    if (hasMvp) {
      game.spawnConfetti(game.cam.x - 100, game.cam.x + VIEW_W + 100, game.cam.y, true);
      Sfx.gold();
    }
  }, 900);
};

game.onRematch = sameMap => {
  hudNewMatch();
  showScreen('hud');
  toast(sameMap ? 'Реванш на той же карте! Мяу!' : 'Новый бой! Мяу!');
};

/* ---------- кнопки меню ---------- */

/* версия в подвале меню (идея бэклога №68): в MP версии сверяются при
   рукопожатии (Net.verOk) — при несовпадении обе стороны получают
   «обновите версию» вместо боя, и строчка позволяет сравнить СВОЮ версию
   с сообщением соперника. Чисто DOM: текст из GAME_VERSION (util.js),
   протокол не тронут */
$('menu-version').textContent = 'v' + GAME_VERSION;

$('btn-howto').addEventListener('click', () => {
  $('howto').classList.toggle('hidden');
  Sfx.click();
});

$('btn-ai').addEventListener('click', () => { Sfx.click(); startLocal('ai'); });
$('btn-hotseat').addEventListener('click', () => { Sfx.click(); startLocal('hotseat'); });

/* seed — необязательный: реванш «та же карта» передаёт seed прошлой партии
   (иначе startMatch перекатает случайный). Клик из меню его не несёт. */
function startLocal(mode, seed) {
  Net.reset();
  const names = mode === 'hotseat' ? [myName(), 'Игрок 2'] : [myName(), ''];
  // своя шляпа — себе; сопернику (бот/игрок 2) — случайная для настроения
  const hats = [myHat, (Math.random() * HATS.length) | 0];
  // настройки боя из меню: размер карты, коты, арсенал и длительность хода
  game.startMatch({ mode, names, hats, mapScale: myMapScale, catsPerTeam: myCatsPerTeam, arsenal: myArsenal, turnTime: myTurnTime, seed });
  hudNewMatch();
  showScreen('hud');
  toast((mode === 'ai' ? 'Цель — разгромить команду бота!' : 'Игрок 1 и Игрок 2 делят клавиатуру!') +
    (seed !== undefined ? ' Та же карта!' : ''));
}

$('btn-menu').addEventListener('click', () => { Sfx.click(); backToMenu(); });
$('btn-lost-menu').addEventListener('click', () => { Sfx.click(); backToMenu(); });

function backToMenu() {
  Net.reset();
  game.state = 'menu';
  game.paused = false;
  game.timerStarted = false;
  game.terrain = null;
  game.weather = 'clear'; // дождь прошлой партии в меню не продолжаем
  clearTimeout(echoTimer); // вчерашний шёпот в свежее меню не тащим
  $('menu-echo').classList.add('hidden');
  titlePokes = 0; // цепочку тапов по заголовку в свежее меню не тащим
  clearTimeout(titlePokeTimer);
  clearTimeout(titlePartyTimer);
  clearTimeout(trailOffTimer); // мерцание «золотого следа» в свежее меню не тащим
  $('menu-title').classList.remove('poke', 'party', 'trail');
  Sfx.muffle(false); // выход из паузы в меню: звук не должен остаться приглушённым
  Sfx.rain(false);
  Sfx.holeHum(false);
  Sfx.planeHum(false);
  Sfx.bugBuzz(false); game._bugBuzzOn = false; // жук прошлой партии в меню не жужжит
  Sfx.mouseRustle(false); game._mouseRustleOn = false; // мышь прошлой партии в меню не шуршит
  Sfx.flameRoar(false); game._flameRoarOn = false; // струя огнемёта прошлой партии в меню не ревёт
  Sfx.wind(-1); game._windLvl = -1; // ветер прошлой партии в меню не воет
  game.particles = []; game.floaters = []; // конфетти (в т.ч. золотой залп MVP) в свежее меню не докручиваем
  toastReset(); // тосты прошлой партии (и очередь) в меню не тащим
  game.swapPick = null; game.swapPickB = null; // выбор квантового котика в меню не тащим
  game.dblLock = false; // фиксация двустволки в меню не тащим
  game._resetJetpackTurn(); // режим ранца и остаток бака в меню не тащим
  game.zapPending = null; // зарядка молнии в меню не тащим
  game.beams = []; game.railCam = null; game.molotovDrops = []; // лучи, показ рейлгана и капельки коктейля в меню не тащим
  game.hitmarkers = []; // хит-маркеры «твоё попадание зашло» в меню не тащим
  game.shotPath = []; // шлейфы прошлой партии в меню не тащим
  game.aiAim = null; game.foeAim = null; // блокировка выстрела ИИ и прицел врага в меню не тащим
  updateRecordLine(); // серия могла измениться этим матчем
  showScreen('menu');
}

/* ---------- пауза (одиночные режимы: ИИ / хот-сит) ----------
 * Esc замораживает всю симуляцию (game.paused): таймер хода, ИИ, снаряды и
 * камера стоят; рендер продолжается, картина за размытым оверлеем видна.
 * В мультиплеере пауза НЕ ставится: симулирует машина того, ЧЕЙ ХОЙ (жетон),
 * и заморозка одной стороны сорвала бы бой обеим. */

/* боевая сводка на экране паузы: тот же срез game.stats, что и на финальном
   экране (урон/фраги/выстрелы/потери по командам + применения секрета +
   ненулевые причины смертей).
   Симуляция на паузе заморожена — цифры не меняются, пока оверлей открыт,
   поэтому сводка собирается один раз в pauseGame и живёт до «Продолжить».
   Чисто DOM-local: протокол не тронут; пауза существует только в одиночных
   режимах (togglePause и автопауза по blur закрыты для host/guest), поэтому
   в мультиплеере блок никогда не показывается. Пустой stats (защита) → '' */
function pauseStatsHtml() {
  const s = game.stats;
  if (!s) return '';
  const row = (label, a, b) =>
    '<div class="ps-row"><span>' + label + '</span><b>🔴 ' + a + ' · 🔵 ' + b + '</b></div>';
  let html = '<div class="ps-head">⚔️ Боевая сводка</div><div class="ps-rows">';
  html += row('Урон', Math.round(s.dmg[0]), Math.round(s.dmg[1]));
  html += row('Фраги', s.kills[0], s.kills[1]);
  html += row('Выстрелы', s.shots[0], s.shots[1]);
  html += row('Потери', s.deaths[0], s.deaths[1]);
  /* секрет — только если применяли: нулевая строка была бы спойлером */
  if (s.secrets && s.secrets[0] + s.secrets[1] > 0)
    html += row('☄️ Котаклизм', s.secrets[0], s.secrets[1]);
  html += '</div>';
  /* MVP матча — та же строка, что и на финальном экране (самые результативные
     коты команд); скрыта, если урона не было */
  const mvps = [teamMvp(0), teamMvp(1)].filter(Boolean);
  if (mvps.length)
    html += '<div class="ps-causes ps-mvp">🏆 MVP: ' +
      mvps.map(c => (c.team === 0 ? '🔴 ' : '🔵 ') + escAttr(c.name) + ' — ' + Math.round(c.dmg)).join(' · ') + '</div>';
  const causes = [];
  for (const r of DEATH_CAUSES) if (s.causes[r[0]]) causes.push(deathCauseLabel(r[0]) + ' ×' + s.causes[r[0]]);
  if (causes.length) html += '<div class="ps-causes">Причины смертей: ' + causes.join(' · ') + '</div>';
  return html;
}

/* «чей ход» на экране паузы — строка под заголовком ⏸: те же данные, что у
   строки хода в HUD (game.turnTeam/turnIdx/phase/timer + teamLabel), но одним
   снимком на момент паузы: видно, ЧЕЙ ход заморозился, что происходит на поле
   (развозка / указка / снаряд в полёте) и сколько секунд осталось на раздумья.
   Симуляция на паузе заморожена — строка не меняется, пока оверлей открыт.
   Имена (в т.ч. ввод игрока) экранируются. Чисто DOM-local: протокол не
   тронут; пауза существует только в одиночных режимах (togglePause и автопауза
   по blur закрыты для host/guest), поэтому в мультиплеере блок никогда не
   показывается. Не в игре / пустой состав (защита) → '' и блок скрыт */
function pauseTurnHtml() {
  if (game.state !== 'playing' || !game.terrain || !game.cats.length) return '';
  const t = game.turnTeam;
  let val;
  if (game.phase === 'supply') {
    val = '🚁 Развозка припасов…';
  } else if (game.phase === 'pointer') {
    val = '🎯 Приманка-указка…';
  } else {
    const active = game.activeCat();
    val = escAttr(teamLabel(t)) + (active ? ' · ' + escAttr(active.name) : '');
    if (game.phase === 'aim') {
      /* бот «думает» — та же пометка, что у строки хода в HUD; двустволка:
         первый выстрел был — ход продолжается, оружие зафиксировано */
      if (game.mode === 'ai' && t === 1) val += ' — думает…';
      else if (game.dblLock) val += ' — второй ствол';
      val += ' · ⏳ ' + Math.max(0, Math.ceil(game.timer)) + ' с';
    } else if (game.phase === 'flight') {
      /* снаряд в полёте — почему ход ещё не закончился, видно без карты;
         открытое «отход»-окно показывается остатком секунд */
      val += game.retreatT > 0
        ? ' (снаряд в полёте · отход ' + Math.max(0, Math.ceil(game.retreatT)) + ' с)'
        : ' (снаряд в полёте)';
    }
  }
  return '<span class="pt-label">Сейчас ход:</span> <b>' + val + '</b>';
}

function pauseGame() {
  game.paused = true;
  game.aim.charging = false; // заряд не должен выстрелить после снятия паузы
  game.aim.power = 0;
  game.keyJump = false;
  Sfx.muffle(true);  // весь бой глухнет — пауза слышна, а не только видна
  Sfx.breath(true);  // мягкий «выдох» — слышимый акцент погружения «под воду»:
                     // сам выдох тонет вместе с закрывающимся muffle-фильтром
  /* Лупы на паузе НЕ останавливаются: дождь, гул самолёта, гудение чёрной
     дыры и жужжание жука — как и вой ветра, живущий на паузе с «Атмосферы
     4». Все лупы сходятся в master ЗА muffle-фильтром, поэтому на паузе
     продолжают звучать приглушёнными и «дышащими» — единый подводный
     призвук паузы вместо рваной тишины «замолкло/зазвучало». Симуляция
     заморожена, поэтому состояния лупов не меняются, и на «Продолжить»
     ничего перезапускать не нужно (guard'ы _humOn/_bugBuzzOn сверят
     состояние сами). Уровни/панорама ветра тоже замораживаются как всё в
     симуляции; после «Продолжить» update перезацелит луп ветра свежими
     значениями (resumeGame сбрасывает _windLvl) */
  /* сводка боя: снимок stats на момент паузы (симуляция заморожена — пока
     оверлей открыт, цифры не изменятся); пустой stats → блок скрыт */
  const psHtml = pauseStatsHtml();
  els.pauseStats.innerHTML = psHtml;
  els.pauseStats.classList.toggle('hidden', !psHtml);
  /* «чей ход»: снимок turnTeam/phase/timer на момент паузы — под заголовком
     видно, чей ход заморозился; вне игры (защита) → блок скрыт */
  const ptHtml = pauseTurnHtml();
  els.pauseTurn.innerHTML = ptHtml;
  els.pauseTurn.classList.toggle('hidden', !ptHtml);
  els.pause.classList.remove('hidden');
}

function resumeGame() {
  game.paused = false;
  Sfx.muffle(false); // фильтр открыт — бой зазвучал в полную силу
  Sfx.breath(false); // мягкий «вдох» — бой просыпается вместе с открывающимся фильтром
  els.pause.classList.add('hidden');
  /* лупы на паузе не останавливались (см. pauseGame) — перезапускать нечего:
     гул самолёта/чёрной дыры и жужжание жука живут до своих естественных
     концов (самолёт ушёл, воронка схлопнулась, жук взорвался), а guard'ы
     _humOn/_bugBuzzOn в update/applySnapshot сверят состояние сами */
  game._windLvl = -1; // вой ветра перезацелится свежими значениями на следующем кадре (луп на паузе жив)
}

function togglePause() {
  if (game.state !== 'playing') return;
  if (game.paused) { resumeGame(); return; }
  if (game.mode === 'host' || game.mode === 'guest') {
    toast('Пауза в мультиплеере недоступна — бой идёт у обеих сторон');
    return;
  }
  pauseGame();
}

/* клики «Продолжить»/«В меню» — ПОСЛЕ снятия приглушения: сама кнопка
   звенит в полную силу и «пробуждает» бой, а не глухо глохнет под оверлеем */
$('btn-resume').addEventListener('click', () => { resumeGame(); Sfx.click(); });
$('btn-pause-menu').addEventListener('click', () => { backToMenu(); Sfx.click(); });
/* кнопка паузы в HUD — для тач-устройств, где клавиатуры (и Esc) нет;
   в мультиплеере togglePause покажет тост-подсказку, как и Esc */
$('btn-pause').addEventListener('click', () => { Sfx.click(); togglePause(); });

/* ---------- реванш ---------- */
/* «🗺️ Та же карта» (чекбокс над кнопкой): реванш на ландшафте прошлой
   партии. Хост перестартовывает с тем же seed (restartRematch), гость
   передаёт выбор в rematch-ask (same) — карта приедет тем же PNG-путём,
   протокол расширен обратно совместимо (старый хост флаг проигнорирует);
   в одиночных режимах seed уходит в startMatch. Выбор — на один раз:
   чекбокс снимается при показе финального экрана (onOver). */
els.btnRematch.addEventListener('click', () => {
  Sfx.click();
  const same = els.goSameMap.checked;
  if (game.mode === 'host') {
    game.restartRematch(same);
  } else if (game.mode === 'guest') {
    Net.send({ s: 'rematch-ask', same: same ? 1 : 0 });
    els.btnRematch.disabled = true;
    els.goStatus.textContent = 'Запросил реванш, ждём хоста…';
  } else {
    startLocal(game.mode, same ? game.seed : undefined);
  }
});

/* ---------- звук ---------- */
/* Переключение мьют — ЕДИНЫЙ путь для кнопки и клавиши M: флаг Sfx, иконка
   и сохранение в localStorage (catz-mute, тот же паттерн, что у catz-hat/
   catz-arsenal) — мьют переживает перезагрузку страницы. Чтение при старте
   — ниже, в этой же секции. try/catch: приватный режим бросает на setItem */
function toggleMuteUI() {
  const m = Sfx.toggleMute();
  els.btnMute.textContent = m ? '🔇' : '🔊';
  try { localStorage.setItem('catz-mute', m ? '1' : '0'); } catch (e) {}
}
els.btnMute.addEventListener('click', toggleMuteUI);
/* Чтение мьют при старте: '1' — звук выключен (Sfx.muted + иконка 🔇).
   Мастер-гейн подхватит состояние в ensure() — создаст Gain со значением 0
   (лупы флагом не гейтятся и полагаются на гейн; см. комментарий там). Битое
   значение — молчаливый дефолт «звук включён», как у прочих пикеров */
try {
  if (localStorage.getItem('catz-mute') === '1') {
    Sfx.muted = true;
    els.btnMute.textContent = '🔇';
  }
} catch (e) {}

/* ---------- комфорт: тряска камеры ---------- */
/* Чекбокс «Тряска камеры» в меню: множитель стоит в ЕДИНСТВЕННОЙ точке
   присвоения shakeX/shakeY (game.js update) — при выключенном кадр не трясёт,
   а сама величина shake тает как раньше (взрыв виден по частицам/звуку).
   Настройка локальная: в MP камера локальна у обеих сторон — протокол не
   тронут. Хранится в localStorage (catz-shake, тот же паттерн, что у
   catz-mute): '0' — выключена; пустое/битое значение — дефолт «включена»
   (прежнее поведение). try/catch: приватный режим бросает на setItem */
try {
  if (localStorage.getItem('catz-shake') === '0') game.shakeOn = false;
} catch (e) {}
els.chkShake.checked = game.shakeOn;
els.chkShake.addEventListener('change', () => {
  game.shakeOn = els.chkShake.checked;
  try { localStorage.setItem('catz-shake', game.shakeOn ? '1' : '0'); } catch (e) {}
});

/* ============================ Ввод: клавиатура ============================ */

const keysDown = new Set();
/* удержание тач-кнопки хода (main.js bindTcHold): touchDir складывается с
   клавиатурами в keyDirFromKeys — клавиатура и тач-контролы не мешают друг
   другу; blur сбрасывает (палец мог «уехать» вместе со сворачиванием окна) */
let touchDir = 0;
let touchJetUp = false; // тач-кнопка вверх работает как тяга ранца, а не прыжок

function buildSelected() {
  const w = WEAPONS[game.selectedWeapon];
  return !!(game.terrain && w && w.build);
}

function keyDirFromKeys() {
  // Ранец занимает все направления: обычная ходьба не смешивается с тягой.
  if (game.jetpackMode()) return 0;
  // пока держим балку, A/D крутят её, а кот ходит стрелками; летящий
  // супер-жук забирает A/D на рульёж — в «отходе» кот при нём тоже ходит
  // стрелками (иначе WASD и поворот жука дрались бы за одну клавишу)
  const wasd = !buildSelected() && !game.bugFlying();
  let d = touchDir;
  if (keysDown.has('ArrowLeft') || (wasd && keysDown.has('KeyA'))) d -= 1;
  if (keysDown.has('ArrowRight') || (wasd && keysDown.has('KeyD'))) d += 1;
  return d;
}

/* Вектор тяги ранца: WASD и стрелки, диагональ нормализована. Направление
   само ранец не включает: первичное включение — только нажатие выстрела. */
function keyThrustFromKeys() {
  if (!game.jetpackMode()) return { x: 0, y: 0 };
  let x = touchDir, y = touchJetUp ? -1 : 0;
  if (keysDown.has('ArrowLeft') || keysDown.has('KeyA')) x -= 1;
  if (keysDown.has('ArrowRight') || keysDown.has('KeyD')) x += 1;
  if (keysDown.has('ArrowUp') || keysDown.has('KeyW')) y -= 1;
  if (keysDown.has('ArrowDown') || keysDown.has('KeyS')) y += 1;
  const len = Math.hypot(x, y);
  if (len > 1) { x /= len; y /= len; }
  return { x, y };
}

function sendGuestJetMove(x, y) {
  if (game.mode === 'guest' && Net.connected && !game.isSim()) {
    Net.send({ s: 'i', k: 'jetMove', x, y });
  }
}

/* Пересчёт тяги после клавиш/тача. Направления только синхронизируют вектор:
   первичное включение ранца выполняется нажатием выстрела в pointerdown,
   поэтому статистика выстрелов и wstats остаются нетронутыми. Гость без
   жетона передаёт вектор хосту (запасной путь симуляции). */
function applyJetpackInput() {
  const v = keyThrustFromKeys();
  const changed = v.x !== game.keyThrustX || v.y !== game.keyThrustY;
  game.keyThrustX = v.x; game.keyThrustY = v.y;
  if (changed) sendGuestJetMove(v.x, v.y);
}

/* пересчёт game.keyDir после ЛЮБОГО изменения ввода (клавиши, тач-кнопки)
   и отправка направления хосту для гостя без жетона */
function applyKeyDir() {
  const nd = keyDirFromKeys();
  if (nd !== game.keyDir) { game.keyDir = nd; sendGuestMv(nd); }
}

/* направление поворота балки с A/D (0 — не крутится) */
function updateBeamSpin() {
  let s = 0;
  if (buildSelected()) {
    if (keysDown.has('KeyA')) s -= 1;
    if (keysDown.has('KeyD')) s += 1;
  }
  game.beamSpin = s;
}

/* поворот супер-жука в полёте с A/D И тач-кнопок хода (0 — не поворачивает).
   На тач-телефонах клавиш нет, и ◀▶ — единственный ввод: пока свой жук в
   полёте, они рулят жуком (и заодно ходят котом в окне «отхода» — на десктопе
   те же функции разведены по клавишам: A/D руль, стрелки ход; здесь одна
   пара кнопок на оба, иначе жук на телефоне не повернуть вовсе). Гость без
   жетона рулит хосту через mv (guestDir) — тот же touchDir едет в keyDir */
function updateBugSteer() {
  let s = 0;
  if (game.bugFlying()) {
    s += touchDir;
    if (keysDown.has('KeyA')) s -= 1;
    if (keysDown.has('KeyD')) s += 1;
  }
  game.bugSteer = s;
}

function sendGuestMv(d) {
  if (game.mode === 'guest' && Net.connected) Net.send({ s: 'i', k: 'mv', d });
}

window.addEventListener('keydown', e => {
  const tag = e.target && e.target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  Sfx.ensure();
  const c = e.code;
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(c)) e.preventDefault();
  const isNew = !e.repeat;
  /* Esc: снятие/установка паузы (в мультиплеере — подсказка). Работает
     всегда, пока идёт бой; остальные клавиши на паузе игру не тревожат */
  if (isNew && c === 'Escape') { togglePause(); return; }
  if (game.paused) return;
  keysDown.add(c);
  updateBeamSpin();
  updateBugSteer();

  applyJetpackInput();
  applyKeyDir();

  if (isNew && !game.jetpackMode() && (c === 'KeyW' || c === 'ArrowUp' || c === 'Space')) {
    game.keyJump = true;
    // прыжок шлём и в «отходе» (гость без жетона — запасной ввод хосту)
    if (game.mode === 'guest' && Net.connected && game.canMoveLocal()) Net.send({ s: 'i', k: 'jump' });
  }
  /* 1–9 — ряды дока: повторное нажатие листает доступные стволы внутри
     соответствующего ряда. Если выбранная пушка из другого ряда, первый
     нажатие выбирает первую доступную в этом ряду (памяти по рядам нет).
     Shift+9 — старый хоткей 9, 0 (и Shift+0) — старый хоткей 0. */
  if (isNew && /^Digit[1-9]$/.test(c) && !(c === 'Digit9' && e.shiftKey)) {
    cycleWeaponGroup(+c.slice(5) - 1, 1);
  }
  if (isNew && (c === 'Digit0' || (c === 'Digit9' && e.shiftKey))) {
    selectWeapon(c === 'Digit0' ? 9 : 8);
  }
  /* Q/E листают оружие ЦИКЛОМ ПО ДОСТУПНЫМ: с нулём зарядов ячейка в доке
     спрятана, и раньше листание упиралось в неё тостом «заряды кончились»
     (секретное оружие в конце таблицы — частый случай); теперь пустые
     индексы перешагиваются, тост остаётся только для клика по ячейке */
  if (isNew && (c === 'KeyQ' || c === 'KeyE')) {
    const dir = c === 'KeyE' ? 1 : -1;
    const inv = game.cats.length ? game.invCat() : null;
    const order = weaponDockOrder();
    let at = order.indexOf(game.selectedWeapon);
    let j = game.selectedWeapon;
    for (let k = 0; k < order.length; k++) {
      at = (at + dir + order.length) % order.length;
      j = order[at];
      if (!inv || inv.ammo[j] > 0) break;
    }
    selectWeapon(j);
  }
  if (isNew && c === 'Enter' && game.state === 'playing' && game.canLocalControl() && game.phase === 'aim') {
    // жетон у нас — пропускаем локально; иначе (гость без жетона) — просим хост
    if (game.isSim()) game.skipTurn();
    else if (game.mode === 'guest' && Net.connected) Net.send({ s: 'i', k: 'skip' });
  }
  if (isNew && c === 'KeyM') toggleMuteUI();
});

window.addEventListener('keyup', e => {
  keysDown.delete(e.code);
  updateBeamSpin();
  updateBugSteer();
  applyJetpackInput();
  applyKeyDir();
});

window.addEventListener('blur', () => {
  keysDown.clear();
  touchDir = 0;
  touchJetUp = false;
  updateBeamSpin();
  updateBugSteer();
  applyJetpackInput();
  game.keyDir = 0;
  game.keyThrustX = 0; game.keyThrustY = 0;
  sendGuestJetMove(0, 0);
  game.aim.charging = false;
  /* автопауза: окно потеряло фокус (alt-tab, звонок на телефоне) — в
     одиночных режимах замораживаем бой, чтобы таймер хода не сгорел, пока
     игрока нет; вернувшись, игрок снимает паузу сам. В мультиплеере не
     ставим: симулирует машина того, ЧЕЙ ХОЙ, заморозка сорвала бы бой */
  if (game.state === 'playing' && !game.paused && (game.mode === 'ai' || game.mode === 'hotseat')) pauseGame();
});

/* ============================ Ввод: мышь/палец ============================ */

function toWorld(e) {
  const r = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - r.left) * (VIEW_W / r.width) + game.cam.x,
    y: (e.clientY - r.top) * (VIEW_H / r.height) + game.cam.y,
  };
}

function updateAimFromPointer(e) {
  const c = game.activeCat();
  if (!c || !c.alive) return;
  const w = toWorld(e);
  const dx = w.x - c.x, dy = w.y - (c.y - 4);
  if (dx * dx + dy * dy > 36) {
    let ang = Math.atan2(dy, dx);
    game.aim.angle = ang;
  }
}

function clampAimPoint(w) {
  return { x: clamp(w.x, 0, WORLD_W), y: clamp(w.y, 0, WORLD_H) };
}

let lastPtSend = 0;
/* pointermove на window, а не на canvas: когда курсор над доком оружия
   (правый край — именно туда целят в противника), док перехватывает
   событие (pointer-events: auto, раскрывается по наведению) и на canvas
   оно не приходит — aim.screen застывал, и прокрутка камеры за курсором
   останавливалась. Здесь же — toWorld/aim.angle для дока не важны,
   но и не вредны: прицел продолжает смотреть туда, где курсор */
window.addEventListener('pointermove', e => {
  if (!game.terrain || game.state !== 'playing' || game.paused) return;
  game.aim.screen = { x: e.clientX, y: e.clientY };
  game.beamAt = clampAimPoint(toWorld(e));   // превью балки следует за курсором
  // авиаудар/лава/молния/телепорт/котаклизм: прицел тянется курсором
  if (game.aim.charging && (WEAPONS[game.selectedWeapon].plane || WEAPONS[game.selectedWeapon].lava || WEAPONS[game.selectedWeapon].zap || WEAPONS[game.selectedWeapon].teleport || WEAPONS[game.selectedWeapon].meteor)) game.airTarget = clampAimPoint(toWorld(e));
  /* лазерная указка: точка едет за курсором (хост двигает сам, гость шлёт
     координаты хосту — дросселим ~20 Гц, чтобы не забивать канал) */
  if (game.phase === 'pointer' && game.pointer && (game.mode !== 'ai' || game.turnTeam === 0)) {
    const wpt = clampAimPoint(toWorld(e));
    if (game.mode === 'guest' && !game.isSim()) {
      // гость шлёт координаты, когда точку симулирует хост
      const now = performance.now();
      if (Net.connected && now - lastPtSend > 50) {
        lastPtSend = now;
        Net.send({ s: 'i', k: 'pt', x: Math.round(wpt.x), y: Math.round(wpt.y) });
      }
    } else {
      // жетон у нас (или одиночка) — точка наша, курсор локальный
      game.pointer.tx = wpt.x; game.pointer.ty = wpt.y;
    }
  }
  updateAimFromPointer(e);
});


/* ---------- тач-жесты на поле (телефоны) ----------
 * Мышь: зажатие + таскание = набор силы, отпускание = выстрел (не тронуто).
 * Касание: нажатие+таскание БЕЗ предыдущего тапа = прокрутка камеры —
 * заряд НЕ набирается, общий pointermove ведёт aim.screen, и камера фазы
 * прицела едет за серединой «кот + точка прицела». Чтобы выстрелить: тап по
 * экрану (взводит следующий press на TAP_ARM_MS), затем снова нажатие+таскание
 * — это обычный жест «заряд-довёл-отпустил». Тап-оружия
 * (swap/build/pointer) работают ОДИН тап без взвода: они срабатывают на
 * нажатии, а последующее таскание лишь прокручивает. fixedPow (рыбомёт,
 * травмат, стрелковое, авиаудары, телепорт) удерживает кнопку до отпускания;
 * на тач один тап тоже стреляет при отпускании, без предварительного взвода.
 * Простой тап обычного зарядного оружия «нулевого» выстрела не даёт
 * (pointerup ниже). */
const TAP_ARM_MS = 1200;     // окно между тапом-взводом и нажатием выстрела
const TOUCH_SLOP = 10;       // px: таскание дальше — это прокрутка, не тап
const TOUCH_TAP_MS = 250;    // нажатие короче этого и без slop — тап
let tapArmedUntil = 0;
let touchGest = null;        // {x, y, t, mode:'pan'|'fire'} текущего касания
const isTouchPtr = e => !!(e.pointerType && e.pointerType !== 'mouse');

canvas.addEventListener('pointerdown', e => {
  Sfx.ensure();
  if (e.button !== undefined && e.button !== 0) return;
  if (!game.terrain || game.state !== 'playing') return;
  // тап по полю (телефон) — раскрытый док оружия закрывается
  if (lastPtrTouch) $('wdock').classList.remove('open');
  // фаза припасов: кликать некуда
  if (game.phase === 'supply') return;
  /* лазерная указка: фаза точки — клик гасит точку досрочно (для тех,
     кому не нужен весь хвост таймера) */
  if (game.phase === 'pointer') {
    if ((game.mode !== 'ai' || game.turnTeam === 0) && game.pointer) game.pointer.t = 0;
    return;
  }
  /* «Флак»: повторное нажатие во время полёта — подрыв дробью. Именно
     pointerdown, а не pointerup: отпускание после выстрела не должно
     срабатывать повторно. Гость без жетона шлёт fallback хосту */
  const flakShot = game.phase === 'flight' && game.flakRunner ? game.flakRunner() : null;
  if (flakShot) {
    if (game.isSim()) game.detonateFlak(flakShot);
    else if (game.mode === 'guest' && Net.connected) Net.send({ s: 'i', k: 'flak' });
    return;
  }
  /* супер-жук: второй клик, пока жук бежит, — взлёт */
  if (game.phase === 'flight' && game.bugRunner()) {
    if (game.isSim()) {
      game.launchBug(game.bugRunner()); // жетон у нас — взлетаем локально
    } else if (game.mode === 'guest' && Net.connected) {
      Net.send({ s: 'i', k: 'fly' });
    }
    return;
  }
  if (game.phase !== 'aim') return;
  if (!game.canLocalControl()) return;
  const c = game.activeCat();
  if (!c || !c.alive || c.lockT > 0) return;
  if (c.jetActive) { toast('Ранец включён — полёт вместо выстрела (Enter завершает ход)'); return; }
  /* Первичное включение ранца — именно нажатие выстрела (pointerdown),
     а не направление и не отпускание: снаряд и выстрел не создаются. */
  if (WEAPONS[game.selectedWeapon].jetpack) {
    if (c.jetUsed) { toast('Реактивный ранец уже использован в этом ходу'); return; }
    if (game.isSim()) game.activateJetpack(c, 0, 0);
    else if (game.mode === 'guest' && Net.connected) Net.send({ s: 'i', k: 'jet', x: 0, y: 0 });
    return;
  }
  /* тач-гейт (см. TAP_ARM_MS выше): без взвода нажатие заряжающегося оружия
     — это прокрутка камеры, а не заряд; взвод снимается этим нажатием */
  if (isTouchPtr(e)) {
    const wsel = WEAPONS[game.selectedWeapon];
    const tapWeapon = !!(wsel.swap || wsel.build || wsel.pointer || wsel.fixedPow);
    if (!tapWeapon && performance.now() >= tapArmedUntil) {
      touchGest = { x: e.clientX, y: e.clientY, t: performance.now(), mode: 'pan' };
      return;
    }
    tapArmedUntil = 0;
    touchGest = { x: e.clientX, y: e.clientY, t: performance.now(), mode: 'fire' };
  }
  updateAimFromPointer(e);
  /* квантовый котик: два клика — два кота меняются местами; набор силы не
     нужен (как у указки/балки). Жетон у нас — выбираем и меняем локально;
     гость без жетона: первый клик — локальный выбор, второй — индексы пары
     хосту (он проверит живость и поменяет сам) */
  if (WEAPONS[game.selectedWeapon].swap) {
    const wpt = clampAimPoint(toWorld(e));
    const wi = game.selectedWeapon;
    if (game.isSim()) {
      game.pickSwap(wpt.x, wpt.y, wi);
    } else if (game.mode === 'guest' && Net.connected) {
      if (!game.swapPick) {
        const c1 = game.swapPickCat(wpt.x, wpt.y, wi);
        if (c1) { game.swapPick = c1; toast('Квантовый котик: ' + c1.name + ' в ловушке — кликни второго кота'); }
        else toast('Кликни по коту — квантовый котик его хватает');
      } else {
        const c2 = game.swapPickCat(wpt.x, wpt.y, wi);
        if (c2 && c2 !== game.swapPick) {
          const c1 = game.swapPick;
          game.swapPick = null;
          Net.send({ s: 'i', k: 'fire', a: 0, pw: 0, w: wi, s1: [c1.team, c1.idx], s2: [c2.team, c2.idx] });
        } else if (c2 === game.swapPick) {
          game.swapPick = null;
          toast('Кот вышел из ловушки — выбор снят');
        } else {
          toast('А теперь — по ВТОРОМУ коту');
        }
      }
    }
    return;
  }
  if (WEAPONS[game.selectedWeapon].build) {
    // клик ставит балку: жетон у нас — красим локально, иначе координаты хосту
    game.beamAt = clampAimPoint(toWorld(e));
    if (game.isSim()) {
      game.placeBeam(game.beamAt.x, game.beamAt.y, game.beamAng);
    } else if (game.mode === 'guest' && Net.connected) {
      Net.send({ s: 'i', k: 'build', bx: Math.round(game.beamAt.x), by: Math.round(game.beamAt.y), ba: +game.beamAng.toFixed(3) });
    }
    return;
  }
  /* лазерная указка: выстрел по нажатию — набор силы не нужен; гость
     шлёт курсор в tg, хост родит там точку */
  if (WEAPONS[game.selectedWeapon].pointer) {
    const wpt = clampAimPoint(toWorld(e));
    if (game.isSim()) {
      // жетон у нас — точка родится и будет симулироваться локально
      game.pointerAt = wpt;
      game.tryFire(game.turnTeam, game.aim.angle, 50, game.selectedWeapon);
    } else if (game.mode === 'guest' && Net.connected) {
      Net.send({
        s: 'i', k: 'fire',
        a: +(game.aim.angle * 180 / Math.PI).toFixed(1), pw: 50,
        w: game.selectedWeapon, tg: [Math.round(wpt.x), Math.round(wpt.y)],
      });
    }
    return;
  }
  /* fixedPow (стрелковое, рыбомёт, артобстрел, авиаудары, телепорт):
     сила не регулируется, но кнопка удерживается до ОТПУСКАНИЯ. Не возвращаемся
     здесь: общий блок ниже включает charging/capture, а pointerup стреляет с
     pw=100. Указка/балка/квантовый котик имеют отдельные клики выше и не
     относятся к этой ветке. */
  if (WEAPONS[game.selectedWeapon].plane || WEAPONS[game.selectedWeapon].lava || WEAPONS[game.selectedWeapon].zap || WEAPONS[game.selectedWeapon].teleport || WEAPONS[game.selectedWeapon].meteor) game.airTarget = clampAimPoint(toWorld(e));
  game.aim.charging = true;
  game.aim.power = 0;
  game.aim.chargeDir = 1;
  try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
});

/* Конец тач-жеста: тап по экрану взводит следующее нажатие на выстрел;
   тап-жест выстрела без таскания — не «нулевой» выстрел. Этот слушатель
   стоит ВЫШЕ общего «выстрел по pointerup» ниже — отмена заряда должна
   успеть до него (оба на window, порядок регистрации = порядок вызова). */
window.addEventListener('pointerup', e => {
  if (!touchGest || !isTouchPtr(e)) return;
  const g = touchGest;
  touchGest = null;
  const dt = performance.now() - g.t;
  const moved = Math.hypot(e.clientX - g.x, e.clientY - g.y) > TOUCH_SLOP;
  const tap = !moved && dt < TOUCH_TAP_MS;
  if (g.mode === 'pan') {
    if (tap) tapArmedUntil = performance.now() + TAP_ARM_MS; // тап взводит выстрел
    return;
  }
  /* Обычный зарядный выстрел простым тапом не стреляет (защита от нулевой
     силы). fixedPow на тач, наоборот, отпускается сразу: один тап = нажатие +
     отпускание, поэтому фиксированную силу не сбрасываем. */
  const fixedPowTap = WEAPONS[game.selectedWeapon] && WEAPONS[game.selectedWeapon].fixedPow;
  if (tap && game.aim.charging && !fixedPowTap) { game.aim.charging = false; game.aim.power = 0; }
});
window.addEventListener('pointercancel', e => {
  /* Отмена жеста не должна превращаться в выстрел при последующем
     pointerup. Это важно и для мыши: touchGest у неё null, поэтому прежний
     гейт по mode:'fire' пропускал pointercancel мыши. */
  if (game.aim.charging && (!isTouchPtr(e) || !touchGest || touchGest.mode === 'fire')) {
    game.aim.charging = false;
    game.aim.power = 0;
  }
  touchGest = null;
});

window.addEventListener('pointerup', () => {
  if (!game.aim.charging) return;
  game.aim.charging = false;
  const power = game.aim.power;
  game.aim.power = 0;
  if (!game.terrain || game.state !== 'playing' || game.phase !== 'aim' || !game.canLocalControl()) return;
  const angle = game.aim.angle;
  const w = WEAPONS[game.selectedWeapon];
  const shotPower = w && w.fixedPow ? 100 : Math.max(MIN_POWER, power);
  if (game.isSim()) {
    // жетон у нас — выстрел сразу в локальной симуляции, без ожидания хоста
    game.tryFire(game.turnTeam, angle, shotPower, game.selectedWeapon);
  } else if (game.mode === 'guest' && Net.connected) {
    Net.send({
      s: 'i', k: 'fire',
      a: +(angle * 180 / Math.PI).toFixed(1),
      pw: Math.round(shotPower),
      w: game.selectedWeapon,
      tg: game.airTarget ? [Math.round(game.airTarget.x), Math.round(game.airTarget.y)] : null,
    });
  }
});

/* Правый клик во время зарядки — ОТМЕНА выстрела: отпускание ЛКМ всегда
   стреляет, а другого способа отмены нет (в MP пауза закрыта тостом). Ловим
   именно legacy mousedown, а не pointerdown/pointerup: пока ЛКМ зажат,
   браузер НЕ посылает pointer-события на вторую кнопку мыши (chorded-клики —
   проверено в Chrome через CDP), а mousedown приходит при любом составе
   зажатых кнопок. Контекстное меню канваса и так подавлено (ниже). */
window.addEventListener('mousedown', e => {
  if (e.button !== 2 || !game.aim.charging) return;
  game.aim.charging = false;
  game.aim.power = 0;
  toast('Выстрел отменён');
});

canvas.addEventListener('contextmenu', e => e.preventDefault());

/* ---------- тач-контролы телефонов: ход и прыжок ----------
   Кнопки видны под media (pointer: coarse) (style.css); удержание = нажатие
   клавиши: touchDir складывается в keyDirFromKeys, прыжок — как KeyW
   (game.keyJump + запасной ввод хосту для гостя без жетона). Отпускание —
   pointerup/cancel/leave; у тач-указателей implicit capture держит события
   на кнопке, даже если палец уехал в сторону */
function tcHold(d) {
  touchDir = d;
  applyJetpackInput();
  applyKeyDir();
  updateBugSteer(); // тач-кнопки рулят и летящим жуком (см. updateBugSteer)
}
function bindTcHold(id, d) {
  const b = $(id);
  b.addEventListener('pointerdown', e => { e.preventDefault(); Sfx.ensure(); tcHold(d); });
  const up = () => { if (touchDir === d) tcHold(0); };
  b.addEventListener('pointerup', up);
  b.addEventListener('pointercancel', up);
  b.addEventListener('pointerleave', up);
}
bindTcHold('tc-left', -1);
bindTcHold('tc-right', 1);
$('tc-jump').addEventListener('pointerdown', e => {
  e.preventDefault();
  Sfx.ensure();
  if (game.paused) return;
  if (game.jetpackMode()) {
    touchJetUp = true;
    applyJetpackInput();
    applyKeyDir();
    return;
  }
  game.keyJump = true;
  // прыжок шлём и в «отходе» (гость без жетона — запасной ввод хосту)
  if (game.mode === 'guest' && Net.connected && game.canMoveLocal()) Net.send({ s: 'i', k: 'jump' });
});
const tcJumpUp = () => {
  if (!touchJetUp) return;
  touchJetUp = false;
  applyJetpackInput();
  applyKeyDir();
};
$('tc-jump').addEventListener('pointerup', tcJumpUp);
$('tc-jump').addEventListener('pointercancel', tcJumpUp);
$('tc-jump').addEventListener('pointerleave', tcJumpUp);

/* ============================ Сеть: сценарии ============================ */

let guestName = 'Соперник';
let guestHat = 0; // шляпа гостя (прилетает в hello до старта матча)

function netLost() {
  if (game.state !== 'menu') showScreen('connlost');
}

/* ---------- хост: диалог «Новая комната» → лобби ----------
 * Тип комнаты выбирается в диалоге: ОТКРЫТАЯ (имя — видна в списке
 * подключений на этом сервере) или ПРИВАТНАЯ (случайный код, как раньше).
 * id открытой комнаты = catwars-r-<hex(имя)> (Net.roomIdFromName) */
$('btn-host').addEventListener('click', () => {
  Sfx.click();
  if (!Net.available()) { toast('PeerJS не загрузился — для мультиплеера нужен интернет'); return; }
  if (!applyServerCfg()) return;
  setCreateStatus('');
  showScreen('createroom');
  setTimeout(() => els.inpRoomName.focus(), 60);
});

function setCreateStatus(text, err) {
  els.createStatus.textContent = text;
  els.createStatus.classList.toggle('err', !!err);
}

$('btn-create-back').addEventListener('click', () => { Sfx.click(); showScreen('menu'); });

$('btn-do-create').addEventListener('click', () => {
  Sfx.click();
  const name = els.inpRoomName.value.trim();
  if (els.radOpen.checked && !name) { setCreateStatus('Введи название открытой комнаты', true); return; }
  startHost(els.radOpen.checked ? name.slice(0, 24) : null);
});
els.inpRoomName.addEventListener('keydown', e => { if (e.key === 'Enter') $('btn-do-create').click(); });

function startHost(roomName) {
  showScreen('lobby');
  els.roomCode.classList.toggle('name', !!roomName);
  els.roomCode.textContent = roomName ? '«' + roomName + '»' : '----';
  els.lobbySub.textContent = roomName
    ? 'Открытая комната: соперник найдёт её в списке «Подключиться».'
    : 'Продиктуй другу этот код — он нажмёт «Подключиться» и введёт код:';
  els.lobbyStatus.textContent = roomName ? 'Создаём открытую комнату…' : 'Создаём комнату…';
  els.lobbyStatus.classList.remove('err');

  let guestOk = false; // hello получен и версии совпали — бой можно начинать
  Net.onMessage = m => {
    if (m && m.s === 'hello') {
      // сначала отправляем свою версию гостю (тот сверяет её в ветке 'ver'),
      // потом проверяем версию гостя: при несовпадении бой не начинаем и показываем сообщение об обновлении
      Net.send({ s: 'ver', v: GAME_VERSION });
      if (!Net.verOk(m.v)) {
        els.lobbyStatus.textContent = 'Обновите версию: у соперника ' + (m.v || 'старая версия') + ', у вас ' + GAME_VERSION + '.';
        els.lobbyStatus.classList.add('err');
        return;
      }
      guestName = String(m.name || 'Соперник').slice(0, 16);
      guestHat = clamp(m.hat | 0, 0, HATS.length - 1);
      guestOk = true;
    }
    game.handleNetMsg(m);
  };
  Net.onClose = netLost;
  Net.onError = text => { els.lobbyStatus.textContent = text; els.lobbyStatus.classList.add('err'); };
  Net.onIncoming = () => {
    els.lobbyStatus.textContent = 'Соперник подключился! Начинаем бой…';
    setTimeout(() => {
      if (!Net.connected || !guestOk) return; // пользователь вышел из лобби — reset() уже рвёт связь; версии не совпали — hello отвергнут
      const names = [myName(), guestName];
      // шляпы обеих сторон уезжают гостю в start-сообщении (sendStart);
      // настройки боя (размер карты, коты, арсенал, время хода) — тоже с хоста
      game.startMatch({
        mode: 'host', names, hats: [myHat, guestHat],
        mapScale: myMapScale, catsPerTeam: myCatsPerTeam, arsenal: myArsenal, turnTime: myTurnTime,
      });
      game.sendStart(); // уровень уезжает гостю PNG-снапшотом
      hudNewMatch();
      showScreen('hud');
      toast('Бой начался! Ты за команду «' + TEAM_NAMES[0] + '» 🔴');
    }, 700);
  };

  Net.host(code => {
    // открытая: code === имя комнаты; приватная: случайный 4-символьный код
    els.roomCode.textContent = roomName ? '«' + code + '»' : code;
    els.lobbyStatus.textContent = 'Ждём кота-соперника…';
  }, 0, roomName);
}

$('btn-lobby-back').addEventListener('click', () => {
  Sfx.click();
  Net.reset();
  showScreen('menu');
});

/* ---------- гость: список открытых комнат + вход по коду ---------- */
const ROOMS_POLL_MS = 4000; // как часто обновлять список открытых комнат
let roomsTimer = 0;

$('btn-join').addEventListener('click', () => {
  Sfx.click();
  els.joinBox.classList.toggle('hidden');
  if (!els.joinBox.classList.contains('hidden')) {
    applyServerCfg(); // адрес сервера из поля — в конфиг (restBase его читает)
    els.inpCode.focus();
    refreshRooms();
    scheduleRoomsRefresh();
  } else {
    stopRoomsRefresh();
  }
});

function scheduleRoomsRefresh() {
  stopRoomsRefresh();
  roomsTimer = setTimeout(() => {
    roomsTimer = 0;
    // меню закрылось или панель свёрнута (бой начался) — опрос не продолжаем
    if (els.joinBox.classList.contains('hidden') || els.menu.classList.contains('hidden')) return;
    refreshRooms();
    scheduleRoomsRefresh();
  }, ROOMS_POLL_MS);
}

function stopRoomsRefresh() {
  if (roomsTimer) { clearTimeout(roomsTimer); roomsTimer = 0; }
}

function refreshRooms() {
  if (!Net.available()) { setRoomsStatus('PeerJS не загрузился — для мультиплеера нужен интернет', true); return; }
  setRoomsStatus('Обновляем список…');
  Net.listRooms((rooms, err) => {
    if (els.joinBox.classList.contains('hidden')) return; // панель закрыли, пока ждали
    if (err) { renderRoomsEmpty(); setRoomsStatus(err, true); return; }
    renderRooms(rooms);
    setRoomsStatus('');
  });
}

function setRoomsStatus(text, err) {
  els.roomsStatus.textContent = text;
  els.roomsStatus.classList.toggle('err', !!err);
}

function renderRoomsEmpty(msg) {
  els.roomsList.textContent = '';
  const d = document.createElement('div');
  d.className = 'rooms-empty';
  d.textContent = msg || 'Пока нет открытых комнат — создай свою!';
  els.roomsList.appendChild(d);
}

function renderRooms(rooms) {
  els.roomsList.textContent = '';
  if (!rooms.length) { renderRoomsEmpty(); return; }
  for (const r of rooms) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'room-item';
    b.textContent = '🐱 ' + r.name; // textContent: имя с сервера — не разметка
    b.title = 'Подключиться к комнате «' + r.name + '»';
    b.addEventListener('click', () => doJoinRoom(r));
    els.roomsList.appendChild(b);
  }
}

$('btn-rooms-refresh').addEventListener('click', () => { Sfx.click(); refreshRooms(); });

function setJoinStatus(text, err) {
  els.joinStatus.textContent = text;
  els.joinStatus.classList.toggle('err', !!err);
  $('btn-do-join').disabled = false; // повторная попытка всегда возможна
}

/* подключение активно: страховочный таймаут (комната занята — хост молча
   закрыл соединение, или рукопожатие висит) — раньше игрок мог ждать в
   «Подключаемся…» бесконечно */
let joining = false;
let joinTimer = 0;
const JOIN_TIMEOUT_MS = 12000;

function armJoinTimer() {
  if (joinTimer) clearTimeout(joinTimer);
  joinTimer = setTimeout(() => {
    joinTimer = 0;
    if (joining && game.state === 'menu') joinFail('Не удалось подключиться: комната занята, закрыта или не отвечает.');
  }, JOIN_TIMEOUT_MS);
}

function joinFail(text) {
  joining = false;
  if (joinTimer) { clearTimeout(joinTimer); joinTimer = 0; }
  setJoinStatus(text, true);
  refreshRooms(); // комната могла закрыться — обновляем список
}

/* общий провод гостя (и для кода, и для клика по открытой комнате) */
function wireGuest() {
  /* Версии не совпали (в ver/start хоста нет v или оно отличается от нашего):
     в бой не идём — вместо этого показываем сообщение об обновлении */
  const verBad = m => joinFail('Обновите версию: у хоста ' + (m.v || 'старая версия') + ', у вас ' + GAME_VERSION + '.');

  Net.onMessage = m => {
    if (m && m.s === 'ver') {
      // хост ответил на hello своей версией — сверяем до боя
      if (!Net.verOk(m.v)) { verBad(m); return; }
    }
    if (m && m.s === 'start') {
      /* Вторая линия обороны: старый хост не шлёт ver и не кладёт v в start —
         гость бой тоже не начинает (сторону хоста не починить:
         старый код о проверке не знает) */
      if (!Net.verOk(m.v)) { verBad(m); return; }
      joining = false;
      if (joinTimer) { clearTimeout(joinTimer); joinTimer = 0; }
      const go = terrain => {
        // таблица баланса от хоста: действует только на эту партию
        // (локальный weapons.js не переписываем)
        if (m.wp) { setWeaponsTable(m.wp); buildWeaponDock(); }
        // шляпы и погода — тоже от хоста (иначе у сторон разные коты/дождь);
        // настройки боя (ms — масштаб карты, cats — коты, ar — арсенал,
        // tt — длительность хода) гость наследует от хоста: свои локальные
        // галочки меню игнорируются (старый хост без tt/ar — дефолты)
        game.startMatch({
          mode: 'guest', seed: m.seed, names: m.names || ['Хост', 'Гость'], terrain,
          hats: m.hats, weather: m.wx ? 'rain' : 'clear',
          mapScale: m.ms !== undefined ? m.ms : 1,
          catsPerTeam: m.cats === 5 ? 5 : 3,
          arsenal: (m.ar && ARSENALS[m.ar]) ? m.ar : 'rich',
          turnTime: TURN_TIMES.indexOf(m.tt) >= 0 ? m.tt : TURN_TIME_DEFAULT,
          // стартовые мины раскладывает хост (поле mn): гость не генерирует
          // заново — позиции должны совпасть с хостовыми; старый хост без mn
          // даёт пустой список (мин у гостя просто не будет до первого снапшота)
          mines: Array.isArray(m.mn) ? m.mn : [],
        });
        hudNewMatch();
        showScreen('hud');
        toast('Подключился! Ты за команду «' + TEAM_NAMES[1] + '» 🔵');
      };
      if (m.png) {
        setJoinStatus('Уровень получен, рисуем карту…');
        // размер мира должен примениться ДО декода: у fromPNG размеры по
        // умолчанию — текущие WORLD_W/H, т.е. карта гостя совпадёт с хостовой
        setWorldSize(m.ms !== undefined ? m.ms : 1);
        Terrain.fromPNG(m.png).then(go, () => go(null)); // не декодировался — из seed
      } else go(null);
    }
    game.handleNetMsg(m);
  };
  Net.onOpen = () => {
    joining = false;
    if (joinTimer) { clearTimeout(joinTimer); joinTimer = 0; }
    Net.send({ s: 'hello', name: myName(), hat: myHat, v: GAME_VERSION });
    setJoinStatus('Соединение установлено, ждём старта…');
  };
  Net.onClose = () => {
    // связь оборвалась ДО начала боя: комната занята/закрыта — говорим в панели
    if (joining && game.state === 'menu') { joinFail('Не удалось подключиться: комната занята или уже закрыта.'); return; }
    netLost();
  };
  Net.onError = text => { if (joining) joinFail(text); else setJoinStatus(text, true); };
}

function doJoin() {
  const code = els.inpCode.value.trim();
  if (code.length < 4) { setJoinStatus('Введи код комнаты (4 символа)', true); return; }
  if (!Net.available()) { setJoinStatus('PeerJS не загрузился — нужен интернет', true); return; }
  if (!applyServerCfg()) { setJoinStatus('Неверный адрес сервера в поле выше', true); return; }
  setJoinStatus('Подключаемся…');
  $('btn-do-join').disabled = true;
  joining = true;
  armJoinTimer();
  wireGuest();
  Net.join(code);
}

/* клик по открытой комнате из списка */
function doJoinRoom(room) {
  if (joining) return; // уже подключаемся — второй клик игнорируем
  if (!Net.available()) { setJoinStatus('PeerJS не загрузился — нужен интернет', true); return; }
  if (!applyServerCfg()) { setJoinStatus('Неверный адрес сервера в поле выше', true); return; }
  setJoinStatus('Подключаемся к комнате «' + room.name + '»…');
  $('btn-do-join').disabled = true;
  joining = true;
  armJoinTimer();
  wireGuest();
  Net.joinRoom(room.id);
}

$('btn-do-join').addEventListener('click', doJoin);
els.inpCode.addEventListener('keydown', e => { if (e.key === 'Enter') doJoin(); });

/* ============================ Главный цикл ============================ */

let lastT = performance.now();
function frame(now) {
  let dt = (now - lastT) / 1000;
  lastT = now;
  if (!(dt > 0)) dt = 0.016;
  if (dt > 0.05) dt = 0.05;
  /* Пересчитываем удерживаемые клавиши каждый кадр: после пустого бака
     обычная ходьба должна вернуться без повторного нажатия. Первичное включение
     ранца по-прежнему остаётся только за нажатием выстрела. */
  applyJetpackInput();
  applyKeyDir();
  game.update(dt);
  game.render();
  /* Сторож голоса набора силы («тетива»): заряд снимается откуда угодно
     (выстрел, сбросы конца хода, пауза, меню, конец матча) — вместо обвязки
     chargeStop в ~15 местах сброса одна проверка здесь покрывает все случаи:
     chargeStart/charge/chargeStop идемпотентны. Голос звучит ТОЛЬКО у
     оружия, реально использующего силу (пулемёт, ОГНЕМЁТ, авиа-группа plane/lava/zap/
     teleport/meteor, fixedPow, swap/build/pointer — их сила на выстрел не
     влияет, и тянущееся «натяжение» им бы врали; у fixedPow, включая рейлган,
     голос набора силы тоже не включается); высоту ведёт aim.power,
     который наполняют updateCharge (симулятор) и updateGuest (гость с жетоном) */
  if (game.aim.charging) {
    const wS = WEAPONS[game.selectedWeapon];
    const powWeapon = !(wS.burst || wS.flame || wS.plane || wS.lava || wS.zap || wS.teleport ||
      wS.meteor || wS.fixedPow || wS.swap || wS.build || wS.pointer);
    if (powWeapon) { Sfx.chargeStart(); Sfx.charge(game.aim.power); }
    else Sfx.chargeStop();
  } else Sfx.chargeStop();
  if (game.state !== 'menu') updateHUD();
  requestAnimationFrame(frame);
}

showScreen('menu');
requestAnimationFrame(frame);
