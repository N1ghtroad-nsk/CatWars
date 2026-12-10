'use strict';

/* ============================ Константы ============================ */

const VIEW_W = 1280, VIEW_H = 720;
/* Котов в команде — НАСТРАИВАЕМЫЕ (меню «Котов в команде»: 3 или 5). В
   мультиплеере гость наследует число от хоста (поле cats start-сообщения):
   startMatch применяет opts.catsPerTeam ДО spawnCats, catAt/инвентарь/HUD
   индексируются через эту же переменную. */
let CATS_PER_TEAM = 3;
/* Длительность хода в секундах — НАСТРАИВАЕМАЯ (меню «Длительность хода»:
   10/20/30/45, по умолчанию 20). В мультиплеере гость наследует от хоста
   (поле tt start-сообщения): startMatch применяет opts.turnTime ДО первого
   nextTurn — он и ставит this.timer, поэтому отдельной синхронизации не надо */
const TURN_TIMES = [10, 20, 30, 45]; // допустимые значения (пикер меню, main.js)
const TURN_TIME_DEFAULT = 20;
let TURN_TIME = TURN_TIME_DEFAULT;
const GRAV = 900;
// задержка камеры после затихания снарядов: игрок успевает оценить
// последствия выстрела, прежде чем ход уйдёт противнику
const CAM_HOLD_T = 2.0;
/* Режим следования: пока активный кот идёт, камера фокусируется на нём,
   а после остановки залипает на коте ещё CAM_FOLLOW_T секунд (и столько же
   в начале хода — даже при выбранном оружии со свободным прицелом) */
const CAM_FOLLOW_T = 0.5;
/* «Отход» после выстрела (как в оригинальной игре): окно свободной ходьбы
   открывается СРАЗУ выстрелом (openRetreat) и тикает во время полёта
   снаряда; урон по активному коту закрывает его. Ход завершается, когда
   всё затихло (0.85 с) И отход истёк. Исключение — молния: у неё отсчёт
   зарядки ZAP_DELAY, и окно отходит открывается лишь в момент разряда
   (иначе отход срывал бы камеру с точки удара до него) */
const RETREAT_T = 3.0;
const WALK_SPEED = 150;
const JUMP_VY = -430;
const COYOTE_T = 0.12;         // льгота прыжка после схода с края/склона (сек)
const JUMP_BUF_T = 0.15;       // буфер нажатия: прыжок чуть раньше приземления тоже засчитается
const SLIDE_FRICTION = 6;      // трение о землю (1/сек): инерция откидки гасится, а не уводит через уровень
/* Скользкое мыло: кот, наступивший на рассыпанный скользкий слой (тонкая
   плёнка пикселей по поверхности), теряет сцепление — трение становится
   долей SLIDE_FRICTION, управление — долей лерпа applyCatControl; slipT
   держится ещё немного после схода с плёнки (кот доезжает по инерции) */
const SLIP_T = 0.4;            // сколько сек кот ещё «скользит» после схода со скользкого пикселя
const SLIP_FRICTION_K = 0.16;  // трение на мыле: доля SLIDE_FRICTION (кот едет по инерции)
const SLIP_CONTROL_K = 0.3;    // управление на мыле: доля скорости лерпа applyCatControl
const SLIP_CD = 1.2;           // кулдаун юза/звука «Скользко!» на кота (сек)
const SOAP_FOAM = ['#ffffff', '#dce8ff', '#eef4ff']; // пена мыльного слоя (палитра частиц)
const SNOW_FX = ['#ffffff', '#e8f2ff', '#cfe2f7'];   // снежный ком: снежная пух/брызги (палитра частиц)
const LAND_FX_VY = 260;        // скорость касания земли: тише — пыль и глухой удар не нужны (сполз с камешка беззвучен)
const CHARGE_SPEED = 85;          // % силы в секунду
const MIN_POWER = 12;
const ZAP_DELAY = 0.5;            // зарядка молнии (сек): после выбора цели камера центрируется на ней, разряд бьёт с задержкой
const MIMIC_CHANCE = 0.24;        // шанс, что ящик развозки — ящик-мимик (едва заметный зуб на верхнем крае)
const GOLDEN_CHANCE = 0.12;       // шанс, что ящик развозки — ЗОЛОТОЙ (единственный способ получить секретное оружие; мимиком не бывает)
const SUPPLY_PLANE_V = 560;       // скорость самолёта развозки (px/с)
const SUPPLY_FLY_T = 2;           // время полёта от рождения до точки сброса (сек): камера успевает показать весь полёт
const SUPPLY_CAT_GAP = 60;        // точка сброса не ближе этого к живому коту (px): ящик не падает на кота
const BOMBER_PLANE_V = 430;       // скорость бомбардировщика (px/с)
const BOMBER_FLY_T = 2;           // время полёта бомбардировщика от рождения до ЦЕЛИ (сек): камера успевает показать весь полёт (по образцу развозки)
const WEATHER_RAIN_CHANCE = 0.3;  // шанс дождя на матч (передаётся гостю в start-сообщении)
/* Стартовые мины: перед боем разбрасываются по карте (по одной на сектор
   через [0.06W, 0.94W]). Нейтральные (owner -1 — урон взрыва не числится ни
   за одной командой, как у среды), НЕ стареют (мины не стареют — стареют в
   passTurn только огурцы/пружины), не исчезают, пока не сработают. Раскладка
   не подпускает коты (START_MINE_SAFE — чтобы на старте ни один кот не оказался
   на мине) и не ставит мины вплотную друг к другу (START_MINE_GAP); позиции
   уезжают гостю в start-сообщении (mn) — гость НЕ генерирует заново */
const START_MINES = 5;
const START_MINE_SAFE = 150;      // минимальная дистанция стартовой мины до любого кота (px)
const START_MINE_GAP = 240;       // минимальная дистанция между стартовыми минами (px)
/* Замедлитель мины: кот, вошедший в зону triggerR, заводит её — случайный
   отсчёт от MINE_FUSE_MIN до MINE_FUSE_MAX секунд (пиканье + цифры в
   десятых над миной), затем взрыв. Ход завершается лишь если взрыв задел
   активного кота: успел убежать целым — ход продолжается. Случай берётся
   на заводе и уезжает гостю готовым значением (9-е поле снаряда снапшота) */
const MINE_FUSE_MIN = 0.5;
const MINE_FUSE_MAX = 1.5;
/* Динамит: кот СТАВИТ шашку прямо перед собой (DYN_PLACE px в сторону прицела,
   на грунт под этой точкой), фитиль горит dynFuse секунд из таблицы (w.dynFuse):
   отсчёт в десятых над шашкой (fuseT — 9-е поле снаряда снапшота, едет гостю)
   + шипение (Sfx.hiss; наблюдатель слышит его из флага dy события 'shot').
   Чужой взрыв в радиусе + DYN_CHAIN_R детонирует шашку досрочно (цепная в
   explode); волной её не откидывает — воткнута в землю */
const DYN_PLACE = 28;             // куда перед котом ставится шашка (px)
const DYN_CHAIN_R = 40;           // доп. радиус чужого взрыва для досрочной детонации (px)
const WIND_MAX = 3;               // максимальная сила ветра (nextTurn рандомит в ±WIND_MAX)
const TRAIL_SPEED = 240;          // минимальная скорость снаряда для «хвоста кометы» (px/с)
const TRAIL_RATE = 34;            // точек хвоста в секунду на снаряд (вероятностный спавн)
const RECOIL_T = 0.22;            // длительность отдачи тяжёлого выстрела (сек; чистый визуал)
const HEAVY_DMG = 50;             // «тяжёлое» оружие = урон ≥ 50 (базука/клубок/мина/тяжёлый корм): вспышка крупнее + отдача
const HURT_T = 0.45;              // длительность «боли» кота (сек): мигание кота + красная виньетка по краям экрана
const LAVA_FIRE = ['#ffd25c', '#ff9d3c', '#ff6b35', '#ffe9a0']; // тёплая палитра огня при возгорании кота (в тоне лавового пятна)
const RAIL_SPARK = ['#9fd8ff', '#4aa8ff', '#e8f6ff', '#bfe3ff']; // синие искры рейлгана (дуло и точки попаданий — тон луча)
const RAIL_BEAM_T = 0.6;  // жизнь луча рейлгана (с) — тает, как молния
const RAIL_CAM_T = 0.55;  // сколько камера держит КАЖДОГО пораженного кота при последовательном показе
const RAIL_HOLE_R = 7;    // радиус тоннеля рейлгана в грунте (дырка по форме луча: капсула ±7 px)

/* Причины смерти кота (статистика матча, финальный экран):
   'boom' — взрыв/прямое попадание/молния/пули, 'water' — утопление,
   'lava' — лава, 'mimic' — ящик-мимик, 'fall' — падение (с карты или жёсткое
   приземление), 'poison' — яд ос («Осиное гнездо»: и сам укус, и
   тики яда). Едут наблюдателю в поле `cause` события `die` (старый клиент
   лишнее поле проигнорирует — обратно совместимо); отображение с иконками —
   DEATH_CAUSES в main.js */
/* Слово причины смерти в прощальной надписи на самом поле
   («Имя — в котский раж! (лава)»): почему кот погиб, читается сразу, а не
   только на финальном экране. 'boom' — базовая причина (любое оружие), без
   суффикса; утопление говорит само («— утонул!»). СЛОВО, а не эмодзи: в
   canvas-текст эмодзи не было ни одного прецедента (на части систем
   превращаются в пустой квадрат — поэтому жук векторный); эмодзи-подсказка
   в тултипе HUD — DOM, там они безопасны */
const DEATH_CAUSE_WORD = { lava: 'лава', mimic: 'мимик', fall: 'падение', poison: 'яд' };

/* Таблица оружия живёт в js/weapons.js (WEAPONS_DATA) — баланс правится там.
   normalizeWeapons проставляет дефолты и превращает ammo null -> Infinity
   (в проводе Infinity становится null через JSON round-trip). В мультиплеере
   гость подменяет таблицу хостовой через setWeaponsTable — только на время
   партии, локальный файл не трогает. */
function normalizeWeapons(data) {
  if (!Array.isArray(data) || !data.length) throw new Error('js/weapons.js: таблица оружия пуста или повреждена');
  for (const w of data) {
    if (!w || !w.key) throw new Error('js/weapons.js: у оружия нет key');
    w.minV = w.minV || 0; w.maxV = w.maxV || 0;
    w.grav = w.grav === undefined ? 1 : w.grav;
    w.wind = w.wind || 0; w.radius = w.radius || 0; w.dmg = w.dmg || 0;
    w.fuse = w.fuse || 0; w.bounce = w.bounce || 0;
    w.ammo = (w.ammo === null || w.ammo === undefined) ? Infinity : w.ammo;
  }
  return data;
}
let WEAPONS = normalizeWeapons(typeof WEAPONS_DATA !== 'undefined' ? WEAPONS_DATA : null);
/* индексы по флагам, а не по позициям: позиция оружия в таблице может
   сдвинуться; обновляются при подмене таблицы хоста */
let BEAM_WI = WEAPONS.findIndex(w => w.build);
let MILK_WI = WEAPONS.findIndex(w => w.heal);
/* индекс КОТАКЛИЗМА — секретного оружия с флагом meteor (-1 — если в таблице
   его нет: золотые ящики не падают, выдать секрет некому). Именно его
   проверяет пасхалка «Золотой след»; золотой ящик же выдаёт СЛУЧАЙНЫЙ секрет
   из таблицы (всё оружие с флагом secret — _pickSecretWeapon), поэтому при
   нескольких секретах индекс указывает ровно на котаклизм. Обновляется при
   подмене таблицы хоста вместе с BEAM_WI/MILK_WI */
let SECRET_WI = WEAPONS.findIndex(w => w.secret && w.meteor);

/* гость: подменяет таблицу хостовой на время партии (локальный файл не трогаем) */
function setWeaponsTable(data) {
  WEAPONS = normalizeWeapons(data);
  BEAM_WI = WEAPONS.findIndex(w => w.build);
  MILK_WI = WEAPONS.findIndex(w => w.heal);
  SECRET_WI = WEAPONS.findIndex(w => w.secret && w.meteor);
}

/* Кламп угла для миномётного типа оружия (fixedPow — рыбомёт/артобстрел):
   выстрел идёт ВВЕРХ в конусе ±45° от вертикали (π/4). Отклонение меряется
   от вертикали (−π/2, у канваса y вниз) с заворотом в (−π, π], поэтому
   «влево-вниз» сворачивается в «влево-вверх», а не в «вправо-вверх»
   (наивный clamp(angle) перевернул бы сторону). Зовётся из двух мест:
   updateAimFromPointer (main.js — превью стрелки и траектории) и tryFire
   (авторитет: угол гостя может прийти по сети несогласованным) */
function clampArcAngle(ang) {
  const L = Math.PI / 4; // 45° от вертикали
  let dev = ang + Math.PI / 2;
  while (dev > Math.PI) dev -= Math.PI * 2;
  while (dev <= -Math.PI) dev += Math.PI * 2;
  if (dev > L) dev = L; else if (dev < -L) dev = -L;
  return dev - Math.PI / 2;
}

/* Длина луча рейлгана: максимум — дальше полёта (cfg.dist), если же ray
   упирается в границу мира раньше — короче. Луч мгновенный (хитскан),
   но визуал и хитбоксы считаются по одному и тому же отрезку — функция
   общая: railgunCast (урон) и _railFx/drawBeams/drawAimUI (картинка).
   dx/dy — единичный вектор направления */
function railgunRayLen(sx, sy, dx, dy, dist) {
  let len = dist;
  if (dx > 1e-6) len = Math.min(len, (WORLD_W - sx) / dx);
  else if (dx < -1e-6) len = Math.min(len, -sx / dx);
  if (dy > 1e-6) len = Math.min(len, (WORLD_H - sy) / dy);
  else if (dy < -1e-6) len = Math.min(len, -sy / dy);
  return clamp(len, 0, dist);
}

/* взвешенный случайный выбор (пул оружия ИИ: конечное тяжелее бесконечного) */
function aiWeightedPick(items, wts) {
  let sum = 0;
  for (const wt of wts) sum += wt;
  let r = Math.random() * sum;
  for (let i = 0; i < items.length; i++) { r -= wts[i]; if (r <= 0) return items[i]; }
  return items[items.length - 1];
}

/* Размер снежного кома (радиус, px): линейно растёт от r0 к r1, пока таит
   fuse (sn.life секунд от броска до таяния). Выводится ИЗ FUSE — поля,
   которое едет по сети в снапшоте: симулятор и наблюдатель видят один и тот
   же размер без новых полей протокола (прецедент: fuse осы — время жизни
   роя; fuse мины — счётчик ходов). Вызывается из симуляции (ветка w.snow в
   updateProjectiles) и из отрисовки (render.drawProjectiles) */
function snowRadius(p, sn) {
  const f = 1 - clamp((p.fuse === undefined ? sn.life : p.fuse) / sn.life, 0, 1);
  return sn.r0 + (sn.r1 - sn.r0) * f;
}

/* Полуширина рассыпаемого скользкого слоя мыла (px): из таблицы оружия —
   гость получает таблицу хоста в start-сообщении, поэтому spread совпадает
   на обеих сторонах MP (150 — запас для старой таблицы без поля spread).
   Используется slipAt (геймплей) и drawSlipPatch (отрисовка) */
function soapSpread() {
  const w = WEAPONS.find(x => x.soap);
  return w && w.spread ? w.spread : 150;
}



/* ============================ Имена ============================ */

const TEAM_NAMES = ['Домашние', 'Дворовые'];
const CAT_NAMES = ['Мурча', 'Пельмень', 'Киса', 'Пушок', 'Мурзик', 'Булочка', 'Шерстяной', 'Муха', 'Бандит'];

/* n случайных имён без повторов (исключая exclude) */
function rollNames(n, exclude) {
  const pool = CAT_NAMES.filter(x => !(exclude || []).includes(x));
  const out = [];
  for (let i = 0; i < n && pool.length; i++) {
    out.push(pool.splice((Math.random() * pool.length) | 0, 1)[0]);
  }
  return out;
}

/* Пасхалка «Имена-легенды» (чисто косметика): ТОЧНОЕ совпадение имени команды
   после trim/toLowerCase перекрашивает весь отряд — 1 = чёрный («Бегемот»),
   2 = серый полосатый («Матроскин»). Реплики-цитаты этих имён живут в
   ECHO_NAMES (main.js, «Кото-шёпот») — ключи таблиц должны совпадать.
   Окрас выводится из this.names[t] в spawnCats: гость получает те же имена в
   start-сообщении, поэтому обе стороны красят отряд одинаково — протокол не
   тронут. Как и у «Кото-шёпота», совпадения точные («содержит» срабатывало бы
   на полуслове). */
const CAT_SKIN_BY_NAME = { 'бегемот': 1, 'матроскин': 2 };
function skinForName(name) {
  return CAT_SKIN_BY_NAME[(name || '').trim().toLowerCase()] || 0;
}

/* ============================ Кот ============================ */

class Cat {
  /* ammoArr — общий инвентарь команды: у обоих котов одной команды одна
     и та же ссылка на массив (не копия!), тратят из общего запаса */
  constructor(team, idx, x, y, name, ammoArr) {
    this.team = team; this.idx = idx; this.name = name;
    this.x = x; this.y = y; this.vx = 0; this.vy = 0;
    this.hp = 100; this.alive = true;
    this.face = team === 0 ? 1 : -1;
    this.onGround = false;
    this.coyoteT = 0;       // сколько ещё можно прыгнуть после схода с земли
    this.jumpBufT = 0;      // буфер «запомненного» нажатия прыжка
    this.hurtT = 0;         // мигание после урона
    this.lockT = 0;         // блокировка управления (отбросило взрывом)
    this.sleeping = false;  // валерьянка: спит до первого урона
    this.ammo = ammoArr || WEAPONS.map(w => w.ammo); // заряды: общий пул команды
    this.hat = 0;           // косметика: шляпа команды (0 — без шляпы), рисуется render.drawHatOn
    this.skin = 0;          // косметика: окрас команды (0 — обычный, 1 — чёрный «Бегемот», 2 — полосатый «Матроскин»; skinForName), рисуется render.drawCat
    this.squashT = 0;       // приседание при приземлении (squash & stretch, визуал)
    this.recoilT = 0;       // отдача тяжёлого выстрела (визуал: render.drawCat дёргает кота назад)
    this.recoilA = 0;       // угол выстрела (отдача направлена ПРОТИВ него)
    this.stepT = 0;         // таймер пыли из-под лап (визуал)
    this.lastHitBy = -1;    // команда, нанесшая последний урон (статистика фрагов)
    this.dmg = 0;           // урон, нанесённый ЭТИМ котом за матч («MVP матча»);
                            // та же величина, что идёт в stats.dmg команды, но по коту;
                            // в MP синхронизируется 9-м полем массива кота в снапшоте
    this.deathCause = null; // причина смерти ('boom'|'water'|'lava'|'mimic'|'fall'|'poison'): прощальная надпись + значок и тултип мёртвого чипа HUD; чисто локально, по сети не едет
    /* яд ос («Осиное гнездо»): сколько ещё «горит» ядом (сек), накопилось
       до ближайшего тика, интервал и сила тика, автор (команда и кот-автор —
       для статистики и «MVP матча»). Ставит жалоса при касании; тикает
       updateCats (только симулятор — у наблюдателя hp и так едет снапшотом) */
    this.poisonT = 0;
    this.poisonTick = 0;
    this.poisonIvl = 0;
    this.poisonDmg = 0;
    this.poisonBy = -1;
    this.poisonByIdx = -1;
    /* скользкое мыло: сколько сек кот ещё «скользит» после схода со
       скользкого пикселя (трение почти нулевое, управление слабое —
       физика в updateCats/applyCatControl) и кулдаун юза/звука «Скользко!»
       на кота */
    this.slipT = 0;
    this.slipCdT = 0;
    this.blinkT = rand(2, 6); this.blink = 0;
    this.tailT = rand(TAU);
    this.r = 15;
    this.tx = x; this.ty = y; // цели интерполяции (для гостя)
  }
}

/* ============================ Игра (симуляция) ============================ */

class Game {
  constructor() {
    this.canvas = document.getElementById('game');
    this.ctx = this.canvas.getContext('2d');
    this.mode = 'ai';            // 'ai' | 'hotseat' | 'host' | 'guest'
    this.state = 'menu';         // 'menu' | 'playing' | 'over'
    this.paused = false;         // пауза (одиночные режимы): симуляция заморожена
    this.phase = 'aim';          // 'aim' | 'flight' | 'supply' | 'pointer' | 'over'
    this.arsenal = 'rich';       // стартовый арсенал ('min' | 'std' | 'rich'; ARSENALS в weapons.js)
    this.terrain = null;
    this.cats = [];
    this.projectiles = [];
    this.particles = [];
    this.floaters = [];
    this.sprays = [];   // очереди мяу-пулемёта
    this.planes = [];   // самолёты авиаудара (kind: 'supply' — развозка ящиков)
    this.crates = [];   // сброшенные ящики с патронами
    this.lavaBlobs = []; // падающие кучки пикселей лавы
    this.lavas = [];     // горящие пятна лавы (оседают слоем земли)
    this.slips = [];     // тонкие скользкие слои мыла (рассыпанные пиксели по поверхности)
    this.chestFx = [];   // анимации смерти сундуков (open/bite) — крутятся и в меню
    this.turnCount = 0; // ходов с прошлой развозки
    this.crateWait = 2; // ходов до следующей развозки (1-3)
    this.crateCamT = 0; // камера задерживается на ящике после его приземления
    this.supplyPhaseT = 0; // фаза припасов: сколько длится
    this.supplyEndT = 0;   // фаза припасов: отсчёт до начала хода (ящик упал)
    this.wind = 0;
    this._windLvl = -1;   // текущий уровень звука ветра (-1 — луп не запущен)
    this._windPan = 0;    // текущая стереопанорама ветра (-1..1, куда дует)
    this._windBoost = 0;  // порыв ветра в полёте снарядов (0/1)
    this._bugBuzzOn = false; // жужжание летящего супер-жука (луп Sfx.bugBuzz)
    this._mouseRustleOn = false; // шуршание бегущей заводной мыши (луп Sfx.mouseRustle)
    this.turnTeam = 0; this.turnIdx = 0;
    this.timer = TURN_TIME;
    this.lastIdx = [-1, -1];
    this.pendingOver = -1;       // победитель определён, ждём падения снарядов
    this.overDelay = 0;
    this.waitT = 0;
    this.holdT = 0;      // задержка камеры между ходами
    this.camFree = false; // камера заморожена на месте взрыва (включается в settle)
    this.camFollowT = 0; // режим следования: остаток фокуса на активном коте
    this.retreatT = 0;   // «отход»: окно свободной ходьбы, открытое выстрелом (остаток секунд)
    this._rtX = 0;       // детектор ходьбы в отходе: прошлый x активного кота
    this._cfX = 0; this._cfT = -1; this._cfI = -1; // детектор ходьбы: прошлый x активного кота
    this.aiT = 0;
    // поведение ИИ: движение (цель/направление), прыжок при застревании, прошлое оружие
    this.aiDir = 0; this.aiJump = false; this.aiGoalX = WORLD_W / 2; this.aiStuckT = 0; this.aiLastW = -1;
    this.aiNoCrate = false; this.aiBlockedT = 0; this.aiChaseT = 0; this.aiWanderT = 0;
    this.aiDeadCrates = []; // x ящиков, за которыми ИИ уже не пойдёт (за водой/обрывом)
    this.time = 0;
    this.seed = 1;
    this.names = ['Барсик', 'Мурка'];
    this.cam = { x: 0, y: 0 };
    this.shake = 0; this.shakeX = 0; this.shakeY = 0;
    // ввод
    this.keyDir = 0; this.keyJump = false;
    this.aim = { angle: -Math.PI / 4, charging: false, power: 0, chargeDir: 1, screen: null };
    this.airTarget = null; // авиаудар: цель, выбранная кликом по карте
    this.selectedWeapon = 0;
    // строительная балка: превью у курсора и поворот A/D
    this.beamAng = 0; this.beamSpin = 0; this.beamAt = null;
    this.bugSteer = 0;   // поворот супер-жука в полёте (A/D)
    // лазерная указка: точка-приманка (живёт фазу 'pointer')
    this.pointer = null;
    this.pointerAt = null; // цель сброса точки, ставит main.js/handleNetMsg
    // квантовый котик: выбор котов для обмена местами (swapPick — первый клик;
    // swapPickB — второй кот, когда гость без жетона прислал пару индексов)
    this.swapPick = null;
    this.swapPickB = null;
    // сеть
    this.net = { pendingOps: [], pendingEvents: [], pendingAmmo: [], snapT: 0, guestDir: 0, guestJump: false,
      tokenToGuest: false, tkAt: 0 }; // жетон симуляции: у гостя ли он, и когда хост последний раз слышал гостя
    this.guestHasToken = false;        // гость: жетон симуляции у меня ли
    // коллбэки (вешает main.js)
    this.onOver = null;
    this.onToast = null;
    // декор
    this.clouds = [];
    for (let i = 0; i < 8; i++) {
      this.clouds.push({ x: rand(WORLD_W + 400) - 200, y: rand(50, 320), s: rand(0.6, 1.7), v: rand(4, 14) });
    }
    // косметика и погода (едут в start-сообщении; гость повторяет)
    this.hats = [0, 0];        // шляпы команд: hats[team] — индекс в HATS (render.js)
    this.weather = 'clear';    // 'clear' | 'rain'
    // визуальные эффекты вне снапшотов: разряды молний, птичьи стайки
    this.zaps = [];            // {x, y, t, seed} — молнии (форма из seed, тает за 0.5 с)
    this.zapPending = null;    // зарядка молнии: {x, y, t, team, byIdx, wi} — разряд бьёт через ZAP_DELAY с
                               // (у наблюдателя ставится из события zapWarn — без team/byIdx/wi)
    this.beams = [];           // {x, y, ang, ex, ey, t} — лучи рейлгана (тают за RAIL_BEAM_T с;
                               // визуал: симулятор свой рождает в tryFire, наблюдатель — из события 'rail')
    this.railCam = null;       // {list, i, t} — последовательный показ камеры по пораженным рейлганом котам
    this.birds = [];           // стайки: {x, y, v, n, ph}
    this.birdT = rand(4, 10);
    // статистика матча: урон/фраги/выстрелы/потери по командам + применения
    // секрета (Котаклизм) + причины смертей (финальный экран и сводка паузы);
    // _deathSeen — одна смерть на кота
    this.stats = { dmg: [0, 0], kills: [0, 0], shots: [0, 0], secrets: [0, 0], deaths: [0, 0], causes: {} };
    this._deathSeen = new Set();
    this.startMines = [];         // позиции стартовых мин [[x,y],...] — уезжают гостю в start (mn)
    this._mineTickMap = {};       // писк замедлителя: позиция мины -> последняя десятая (обе стороны)
  }

  /* ---------- матч ---------- */

  startMatch(opts) {
    opts = opts || {};
    this.mode = opts.mode || 'ai';
    this.seed = opts.seed !== undefined ? opts.seed : (Math.random() * 1e9) | 0;
    /* настройки боя: размер карты, коты в команде и длительность хода.
       Локальные режимы берут их из меню; гость — из start-сообщения хоста
       (mapScale/catsPerTeam/turnTime в opts проставляет main.js ДО декода
       PNG: размер мира = размер карты). Без opts остаются текущие значения
       (реванш хоста — настройки те же). */
    if (opts.mapScale !== undefined) setWorldSize(opts.mapScale);
    if (opts.catsPerTeam === 5 || opts.catsPerTeam === 3) CATS_PER_TEAM = opts.catsPerTeam;
    // длительность хода: локальные режимы берут из меню, гость — от хоста
    if (TURN_TIMES.indexOf(opts.turnTime) >= 0) TURN_TIME = opts.turnTime;
    this.mapScale = WORLD_W / WORLD_W0; // уезжает гостю в start-сообщении
    /* стартовый арсенал: локальные режимы берут из меню; гость — из
       start-сообщения хоста (ar в opts проставляет main.js). Без opts
       остаётся текущий (реванш хоста — арсенал тот же) */
    if (opts.arsenal && ARSENALS[opts.arsenal]) this.arsenal = opts.arsenal; // валидация по ключам ARSENALS
    if (opts.names) this.names = opts.names.slice();
    // косметика и погода: гость получает от хоста, иначе — свои/случайные
    if (opts.hats) this.hats = opts.hats.slice();
    this.weather = opts.weather !== undefined ? opts.weather
      : (Math.random() < WEATHER_RAIN_CHANCE ? 'rain' : 'clear');
    Sfx.rain(this.weather === 'rain');
    Sfx.holeHum(false);
    this.zaps = []; this.zapPending = null; // зарядка прошлой партии в новую не переезжает
    this.beams = []; this.railCam = null;   // лучи и показ рейлгана — тоже с чистого листа
    this.stats = { dmg: [0, 0], kills: [0, 0], shots: [0, 0], secrets: [0, 0], deaths: [0, 0], causes: {} };
    this._deathSeen = new Set(); // смерти прошлой партии не считаются в новой
    // гость передаёт уже декодированный PNG-ландшафт хоста; иначе генерим из seed
    this.terrain = opts.terrain || new Terrain(WORLD_W, WORLD_H, this.seed);
    // облака переразложены под текущий размер мира: карта может быть
    // меньше/больше базовой, чем конструктор Game (декор, по сети не едет)
    for (const cl of this.clouds) cl.x = rand(WORLD_W + 400) - 200;
    this.cats = []; this.projectiles = []; this.particles = []; this.floaters = [];
    this.sprays = []; this.planes = [];
    this.crates = []; this.lavaBlobs = []; this.lavas = []; this.slips = []; this.turnCount = 0; this.crateWait = this._rollCrateWait(); this.crateCamT = 0;
    this.chestFx = []; // анимации смерти сундуков (открыл/кусил) — чисто визуальные
    this.supplyPhaseT = 0; this.supplyEndT = 0;
    Sfx.planeHum(false);
    Sfx.bugBuzz(false); this._bugBuzzOn = false; // жук прошлой партии не жужжит в новой
    Sfx.mouseRustle(false); this._mouseRustleOn = false; // мышь прошлой партии не шуршит в новой
    this._waspSeen = 0; // счётчик ос для гудения наблюдателя — с чистого листа
    this.net.pendingOps = []; this.net.pendingEvents = []; this.net.pendingAmmo = [];
    this.net.tokenToGuest = false; this.net.tkAt = performance.now(); this.guestHasToken = false; // жетон симуляции — у хоста
    this.wind = 0; this._windLvl = -1; this._windPan = 0; this._windBoost = 0; this.pendingOver = -1; this.overDelay = 0; this.waitT = 0; this.holdT = 0; this.camFree = false; this.camFollowT = 0;
    this.retreatT = 0; this._rtX = 0; // «отход» прошлой партии в новую не переезжает
    this.paused = false;
    this.lastIdx = [-1, -1];
    this.aiDir = 0; this.aiJump = false; this.aiStuckT = 0; this.aiLastW = -1;
    this.aiGoalX = WORLD_W / 2; this.aiNoCrate = false; this.aiBlockedT = 0; this.aiChaseT = 0; this.aiWanderT = 0;
    this.aiDeadCrates = [];
    this.selectedWeapon = 0;
    this.beamAng = 0; this.beamSpin = 0; this.beamAt = null;
    this.bugSteer = 0;   // поворот супер-жука в полёте (A/D)
    this.pointer = null; this.pointerAt = null;
    this.swapPick = null; this.swapPickB = null; // выбор квантового котика — с чистого листа
    this.aim.charging = false; this.aim.power = 0;
    /* стартовые заряды: поверх таблицы WEAPONS_DATA кладётся карта
       переопределений ARSENALS[this.arsenal] (weapons.js) по weapon.key —
       у 'rich' карта пуста (заряды как в таблице), 'std'/'min' урезаны.
       w.ammo в таблице НЕ мутируется: пул ящиков _rollCrateWeapon катается
       из таблицы, поэтому 0-зарядное оружие добывается ящиками */
    const baseAmmo = WEAPONS.map(w => w.ammo);
    const arOv = ARSENALS[this.arsenal] || {};
    WEAPONS.forEach((w, i) => { if (arOv[w.key] !== undefined) baseAmmo[i] = arOv[w.key]; });
    // инвентарь общий на команду: оба кота команды получают ОДИН массив
    this.teamAmmo = [baseAmmo.slice(), baseAmmo.slice()];
    this.spawnCats();
    /* стартовые мины: раскидка по карте перед боем. Хост/одиночка генерируют
       здесь (ПОСЛЕ spawnCats — проверка дистанции до котов), гость берёт
       список из start-сообщения (mn) и НЕ генерирует заново — позиции должны
       совпасть с хостовыми пиксель-в-пиксель */
    this.startMines = this.mode === 'guest'
      ? (Array.isArray(opts.mines) ? opts.mines : [])
      : this._scatterStartMines();
    this._spawnStartMines(this.startMines);
    this._mineTickMap = {};       // писк замедлителя прошлой партии в новую не переезжает
    this.state = 'playing';
    this.phase = 'aim';
    this.turnTeam = 0;
    this.nextTurn(true);
    this._updateWindSound(); // вой ветра — с силы первого хода
    const c = this.activeCat();
    if (c) {
      this.cam.x = clamp(c.x - VIEW_W / 2, 0, WORLD_W - VIEW_W);
      this.cam.y = clamp(c.y - VIEW_H / 2, 0, WORLD_H - VIEW_H);
    }
  }

  spawnCats() {
    const W = WORLD_W;
    // спавн-полосы команд: 3 кота — как исторически, 5 — шире (центры
    // боковых островов накрывают обе раскладки)
    const spots = CATS_PER_TEAM === 5
      ? [[0.105, 0.148, 0.19, 0.235, 0.28], [0.72, 0.765, 0.81, 0.852, 0.895]]
      : [[0.115, 0.185, 0.255], [0.745, 0.815, 0.885]];
    // случайные имена перед битвой; между командами без повторов
    const extra = CATS_PER_TEAM - 1;
    const rolled0 = rollNames(extra);
    const rolled1 = rollNames(extra, rolled0);
    for (let t = 0; t < 2; t++) {
      const rolled = t === 0 ? rolled0 : rolled1;
      for (let i = 0; i < CATS_PER_TEAM; i++) {
        const x = clamp(W * spots[t][i] + rand(-30, 30), 40, W - 40);
        const gy = this.findSpawnGround(x);
        const y = (gy !== null ? gy : WORLD_H * 0.55) - 17;
        let name;
        if (i === 0) {
          name = (this.mode === 'ai' && t === 1) ? 'Бот-Кот'
            : (this.names[t] || ('Кот ' + (t + 1)));
        } else {
          name = rolled[i - 1];
        }
        const cat = new Cat(t, i, x, y, name, this.teamAmmo[t]);
        cat.hat = this.hats[t] | 0; // шляпа — на всю команду
        cat.skin = skinForName(this.names[t]); // окрас по имени команды (пасхалка «Имена-легенды»)
        this.cats.push(cat);
      }
    }
  }

  /* точка появления кота: ищем сухую землю (не в воде и не под водой) —
     остров может быть уже спавн-колонки, тогда сдвигаемся к центру суши */
  findSpawnGround(x) {
    for (let d = 0; d <= 500; d += 25) {
      const xs = d === 0 ? [x] : [x + d, x - d];
      for (const xx of xs) {
        if (xx < 30 || xx > WORLD_W - 30) continue;
        const gy = this.terrain.groundY(xx, 0, WORLD_H);
        if (gy !== null && gy < OCEAN_Y - 60) return gy;
      }
    }
    return null;
  }

  /* ---------- стартовые мины ---------- */

  /* Раскидка START_MINES мин по карте перед боем: по одной на сектор через
     [0.06W, 0.94W], случайная точка внутри сектора (сектора и дают «в разных
     местах»). Требования к точке:
     — сухая земля выше ватерлинии: surfaceY (поверхность острова вместе с
       настилом моста) + уточнение первым твёрдым в окне вокруг неё (верх
       коробки/домика тоже считается грунтом);
     — открытый воздух сверху: мина ВНУТРИ твёрдого предмета (коробка, домик,
       столбик) невидима, за передником домика — недосягаема;
     — не ближе START_MINE_SAFE до ВСЕХ котов на старте: ни один кот не
       оказывается на мине в начале боя;
     — не ближе START_MINE_GAP до других стартовых мин.
     Сектор, исчерпавший попытки, пропускается (мин меньше пяти — нормально:
     пролив/утёс не дадут места). Список уезжает гостю в start-сообщении (mn) —
     гость не генерирует заново, позиции должны совпасть с хостовыми */
  _scatterStartMines() {
    const t = this.terrain;
    const out = [];
    if (!t || !t.surfaceY) return out;
    const x0 = WORLD_W * 0.06, x1 = WORLD_W * 0.94;
    const secW = (x1 - x0) / START_MINES;
    for (let s = 0; s < START_MINES; s++) {
      for (let attempt = 0; attempt < 48; attempt++) {
        const cx = Math.round(x0 + secW * s + rand(secW * 0.12, secW * 0.88));
        const gy = t.groundY(cx, t.surfaceY[clamp(cx, 0, t.w - 1)] - 12, 80);
        if (gy === null || gy > OCEAN_Y - 24) continue;   // нет суши / под водой
        if (this._inWater(cx, gy - 8)) continue;          // плёнка воды
        // открытый воздух сверху: не засыпана твёрдым и не внутри домика
        if (t.isSolid(cx, gy - 4) || t.isSolid(cx, gy - 26) || t.isSolid(cx, gy - 44)) continue;
        if (t.isBack(cx, gy - 20) || t.isFront(cx, gy - 20)) continue;
        let ok = true;
        for (const c of this.cats) {
          if (c.alive && dist(cx, gy - 4, c.x, c.y) < START_MINE_SAFE) { ok = false; break; }
        }
        if (ok) for (const m of out) {
          if (dist(cx, gy, m[0], m[1]) < START_MINE_GAP) { ok = false; break; }
        }
        if (!ok) continue;
        out.push([cx, gy - 4]);
        break;
      }
    }
    return out;
  }

  /* Стартовые мины рождаются УЖЕ лёжащими (st=2), как мина после armMine, но
     БЕЗ броска: нейтральные (owner -1 — взрыв не числится ни за одной командой,
     как у среды), не стареют (в passTurn стареют только огурцы/пружины) и без
     передозащиты grace (коты далеко от них на старте, а grace в снапшоты не
     едет — у наблюдателя мина активна с первого кадра) */
  _spawnStartMines(list) {
    const wi = WEAPONS.findIndex(w => w.mine);
    if (wi < 0) return;
    for (const m of list) {
      this.projectiles.push({
        kind: 'mine', w: wi, x: m[0], y: m[1], vx: 0, vy: 0,
        fuse: 0, owner: -1, t: 0, st: 2, grace: 0,
      });
    }
  }

  /* открытая вода: маска связности с морем — пещеры под пляжем в маску
     не входят, значит кот в сухой пещере не тонет. */
  _inWater(x, y) {
    if (y < OCEAN_Y + 10) return false;
    const t = this.terrain;
    const m = t.waterMask;
    if (!m) return false;
    const xi = x | 0, yi = y | 0;
    if (xi < 0 || yi < 0 || xi >= t.w || yi >= t.h) return false;
    return m[yi * t.w + xi] === 1;
  }

  catAt(team, idx) { return this.cats[team * CATS_PER_TEAM + idx]; }
  activeCat() { return this.catAt(this.turnTeam, this.turnIdx); }

  /* чей инвентарь показывать доку: в мультиплеере — всегда локальной команды
     (кот мёртв не важен: пул общий на команду и живёт пока матч),
     в хот-сите/ИИ — активный кот (его командный пул) */
  invCat() {
    if (this.mode === 'host') return this.cats[0];
    if (this.mode === 'guest') return this.cats[CATS_PER_TEAM];
    return this.activeCat();
  }
  pushEvent(e) { this.net.pendingEvents.push(e); }
  toast(msg) { if (this.onToast) this.onToast(msg); }

  /* старт матча для гостя: шлём уровень PNG-снапшотом — геометрия совпадёт
     пиксель-в-пиксель при любом движке; seed остаётся запасным путём, если
     PNG не декодировался (старый гость / сбой). */
  sendStart() {
    if (this.mode !== 'host' || !this.terrain) return;
    const seed = this.seed, names = this.names;
    // косметика и погода тоже уезжают с хоста (иначе у сторон разные шляпы/дождь)
    const hats = this.hats, wx = this.weather === 'rain' ? 1 : 0;
    // таблица баланса уезжает с хоста: JSON round-trip превращает Infinity
    // в null, гость восстановит Infinity в normalizeWeapons
    const wp = JSON.parse(JSON.stringify(WEAPONS));
    // настройки боя тоже наследует гость: размер карты (ms), коты (cats),
    // стартовый арсенал (ar) и длительность хода (tt)
    this.terrain.toPNG().then(
      png => Net.send({ s: 'start', seed, names, png, wp, hats, wx, ms: this.mapScale, cats: CATS_PER_TEAM, ar: this.arsenal, tt: TURN_TIME, mn: this.startMines, v: GAME_VERSION }),
      () => Net.send({ s: 'start', seed, names, wp, hats, wx, ms: this.mapScale, cats: CATS_PER_TEAM, ar: this.arsenal, tt: TURN_TIME, mn: this.startMines, v: GAME_VERSION })
    );
  }

  /* ---------- развозка припасов: фаза между ходами ---------- */

  _rollCrateWait() { return 1 + ((Math.random() * 3) | 0); } // раз в 1-3 хода

  /* содержимое ящика: случайное конечное оружие (балка-стройка исключена —
     у неё нет урона; секретное оружие — только из золотого ящика, в обычный
     пул не входит). Определяется при сбросе; игроку скрыто до подбора
     или подрыва: подбор даёт +1 этот заряд, детонация бьёт этим же оружием */
  _rollCrateWeapon() {
    const pool = [];
    for (let i = 0; i < WEAPONS.length; i++) if (WEAPONS[i].ammo !== Infinity && !WEAPONS[i].build && !WEAPONS[i].secret) pool.push(i);
    return pool.length ? pool[(Math.random() * pool.length) | 0] : 0;
  }

  /* Золотой ящик: СЛУЧАЙНЫЙ секрет из таблицы (всё оружие с флагом secret —
     сейчас котаклизм и артобстрел). В обычном пуле (_rollCrateWeapon)
     секреты исключены — золотой ящик их единственный источник */
  _pickSecretWeapon() {
    const pool = [];
    for (let i = 0; i < WEAPONS.length; i++) if (WEAPONS[i].secret) pool.push(i);
    return pool.length ? pool[(Math.random() * pool.length) | 0] : this._rollCrateWeapon();
  }

  /* Содержимое ящика ГАРАНТИРОВАНО: индекс кидается при сбросе, но снапшот
     (поле sc) индекс НЕ везёт (содержимое скрыто от гостя) — после пересборки
     ящика на другой стороне жетона cr.w потерян. Без этого подобранный после
     передачи жетона ящик говорил «пусто», а подбитый молча исчезал бы (в
     crateBoom ветки не срабатывали). Здесь кидается заново (золотому —
     один из секретов); результат уезжает сопернику дельтой боезапаса/событиями
     симулятора, поэтому рассинхрона нет. Протокол не тронут */
  _crateWeapon(cr) {
    const wi = cr.w;
    if (wi !== undefined && WEAPONS[wi] && WEAPONS[wi].ammo !== Infinity) return wi;
    const r = cr.golden ? this._pickSecretWeapon() : this._rollCrateWeapon();
    cr.w = r; // пишем обратно: тот же объект может понадобиться до удаления из массива
    return r;
  }

  /* передача хода: раз в 1-3 хода между ходами включается фаза припасов —
     самолёт летит и сбрасывает ящик (камера следит за самолётом, потом за
     ящиком); ход начинается, когда ящик упал. Коты в это время не ходят
     и таймер не тикает: applyCatControl/tryFire/таймер закрыты фазой aim. */
  passTurn() {
    this.retreatT = 0; // «отход» живёт до передачи хода (и у гостя с жетоном — до returnToken)
    this.railCam = null; // показ рейлгана закончен — камера свободна (развозка/новый ход)
    /* гость с жетоном ход НЕ водит локально: turnCount/crateWait/развозка —
       счёта хоста; гость возвращает жетон, хост считает следующий ход сам */
    if (this.mode === 'guest' && this.guestHasToken) { this.railCam = null; this.returnToken(false); return; }
    this.turnCount++;
    // переход хода: камера больше не держит место взрыва — новый ход
    // начинается с камеры на активном коте (или за самолётом развозки)
    this.camFree = false;
    // огурцы и пружины стареют с ходами: черствеют/оседают и исчезают,
    // пока лежат (скользкое мыло стало слоем пикселей — живёт до конца матча)
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if ((WEAPONS[p.w].cuke || WEAPONS[p.w].spring) && p.st === 2 && --p.fuse <= 0) {
        this.spawnParticles('puff', p.x, p.y, 3);
        this.projectiles.splice(i, 1);
      }
    }
    // горящая лава догорает за отведённые ходы и оседает слоем земли
    for (let i = this.lavas.length - 1; i >= 0; i--) {
      if (--this.lavas[i].turns <= 0) { this.coolLava(this.lavas[i]); this.lavas.splice(i, 1); }
    }
    if (this.turnCount >= this.crateWait) {
      this.turnCount = 0; this.crateWait = this._rollCrateWait();
      this.phase = 'supply';
      this.supplyPhaseT = 0; this.supplyEndT = 0;
      this.spawnSupplyPlane();
    } else {
      this.nextTurn(false);
    }
  }

  spawnSupplyPlane() {
    const dir = Math.random() < 0.5 ? 1 : -1;
    const dropX = this.pickSupplyDropX();
    /* самолёт рождается в SUPPLY_FLY_T секундах полёта от точки сброса
       (скорость SUPPLY_PLANE_V): до ящика камера успевает показать весь полёт.
       У края карты рождение может уйти за край — самолёт просто влетит в кадр */
    this.planes.push({
      kind: 'supply', w: -1, dir,
      x: dropX - dir * SUPPLY_PLANE_V * SUPPLY_FLY_T,
      y: rand(130, 230), vx: dir * SUPPLY_PLANE_V, t: 0, done: 0,
      drops: [dropX],
    });
    Sfx.planeHum(true);
    this.toast('Самолёт припасов в пути — сейчас сбросит ящик');
    this.pushEvent({ k: 'supply' }); // гостю тоже сказать
  }

  /* точка сброса: сухая земля (верх колонки над водой) и НЕ под живым котом —
     в фазе развозки коты не ходят, значит позиции на момент выбора и есть
     место приземления. Не нашли за попытки — ослабляем проверку на котов,
     крайний случай — любой x (ящик в море утонет, как и раньше) */
  pickSupplyDropX() {
    const sy = this.terrain.surfaceY;   // есть только у сгенерированной карты (хост генерит всегда)
    const dry = x => !!(sy && sy.length && sy[x] !== undefined && sy[x] < OCEAN_Y - 30);
    const clear = x => {
      for (const c of this.cats) if (c.alive && Math.abs(c.x - x) < SUPPLY_CAT_GAP) return false;
      return true;
    };
    for (let k = 0; k < 40; k++) {
      const x = rand(200, WORLD_W - 200) | 0;
      if (dry(x) && clear(x)) return x;
    }
    for (let k = 0; k < 40; k++) {
      const x = rand(200, WORLD_W - 200) | 0;
      if (dry(x)) return x;
    }
    return rand(200, WORLD_W - 200) | 0;
  }

  /* ящик с патронами: падает, ложится на землю, подобран котом касанием */
  updateCrates(dt) {
    for (let i = this.crates.length - 1; i >= 0; i--) {
      const cr = this.crates[i];
      cr.t += dt;
      if (!cr.landed) {
        cr.vy += GRAV * dt;
        // подшаги: быстрый ящик иначе продыравится через тонкие мостки моста
        const steps = clamp(Math.ceil(Math.abs(cr.vy) * dt / 7), 1, 26);
        const sdt = dt / steps;
        for (let s = 0; s < steps; s++) {
          cr.y += cr.vy * sdt;
          if (this._inWater(cr.x, cr.y + 12)) { // в открытую воду — утонул
            this.spawnWaterSplashFx(cr.x, OCEAN_Y + 4, 6);
            Sfx.splash();
            this.crates.splice(i, 1);
            cr.gone = true;
            if (this.phase === 'supply') this.supplyEndT = 1.0;
            break;
          }
          if (this.terrain.isSolid(cr.x, cr.y + 12) || this.terrain.isSolid(cr.x, cr.y + 6)) {
            cr.landed = true; cr.vy = 0;
            this.crateCamT = 1.0; // камеру ещё секунду держит на ящике — игроки его находят
            this.spawnParticles('dirt', cr.x, cr.y + 10, 4);
            Sfx.bounce();
            // золотой ящик приземляется с интригой — что внутри, узнают из тоста подбора
            this.toast(cr.golden ? 'Приземлился ЗОЛОТОЙ ящик — что внутри?' : 'Ящик с патронами приземлился!');
            this.pushEvent({ k: 'crateLand', g: cr.golden ? 1 : 0 });
            if (this.phase === 'supply') this.supplyEndT = 1.0; // секунда показа — и ход котам
            break;
          }
        }
        if (cr.gone) continue;
        if (cr.y > WORLD_H + 200) {
          this.crates.splice(i, 1);
          if (this.phase === 'supply') this.supplyEndT = 1.0;
        }
        continue;
      }
      // подбор: любой живой кот, дотронувшийся до ящика
      let taken = null;
      for (const c of this.cats) {
        if (c.alive && dist(c.x, c.y, cr.x, cr.y) < 40) { taken = c; break; }
      }
      if (taken) {
        if (cr.mimic) this.mimicBite(taken, cr); // мимик: укус вместо подбора
        else this.takeCrate(taken, cr);
        this.crates.splice(i, 1);
      }
    }
  }

  /* припасы: +1 заряд оружию из ящика (содержимое определено при сбросе;
     балка-стройка в ящики не попадает). За фазу припасов падает не больше
     одного ящика. Золотой ящик даёт секретное оружие (SECRET_WI) и тост-
     открытие; событие/анимация сундука несут флаг gold — гость повторяет.
     Содержимое ЕСТЬ ВСЕГДА: _crateWeapon кидает заново, если индекс
     потерялся при пересборке снапшота («пустых» ящиков больше нет) */
  takeCrate(cat, cr, byName) {
    const wi = this._crateWeapon(cr);
    const got = [wi];
    cat.ammo[wi] = (cat.ammo[wi] | 0) + 1;
    this.net.pendingAmmo.push([cat.team * CATS_PER_TEAM + cat.idx, wi, cat.ammo[wi]]);
    const who = byName || cat.name; // мышь «подбирает» — тост от её имени
    if (cr.golden) this.toast(who + ': ЗОЛОТОЙ ящик! Секретное оружие — ' + WEAPONS[wi].name + ' +1');
    else this.toast(who + ': ящик! ' + WEAPONS[wi].name + ' +1');
    this.spawnParticles('puff', cr.x, cr.y, 8);
    Sfx.win();
    this.pushEvent({ k: 'crate', x: cr.x | 0, y: cr.y | 0, nm: who, got, gold: cr.golden ? 1 : 0 });
    this.chestFx.push({ kind: 'open', x: cr.x, y: cr.y, t: 0, gold: cr.golden ? 1 : 0 });
    if (this.phase === 'supply') this.supplyEndT = 0.9; // кот подобрал — ход можно начинать
  }

  /* ящик-мимик: кот потянулся за зубастым «призом» — укус на 25 и исчезновение
     (ящик убирает вызвавший). Гостю летит событие для тоста и эффектов; hp
     кота синхронизируется снапшотом как обычно. Укус будит спящего (damageCat) */
  mimicBite(cat, cr) {
    this.damageCat(cat, 25, undefined, 'mimic'); // причина смерти — мимик (статистика)
    this.toast('Ящик-мимик! ' + cat.name + ' пойман за зуб: -25');
    this.spawnParticles('fur', cr.x, cr.y, 6);
    this.pushEvent({ k: 'mimicBite', x: cr.x | 0, y: cr.y | 0, team: cat.team, idx: cat.idx });
    this.chestFx.push({ kind: 'bite', x: cr.x, y: cr.y, t: 0 });
    if (this.phase === 'supply') this.supplyEndT = 0.9; // ящика больше нет — ход можно начинать
  }

  /* мышь дотронулась до ящика по дороге: привозит его хозяину (если
     хозяин не дожил — ближайшему живому своей команды) */
  mouseTakeCrate(p, cr) {
    let cat = p.ownerIdx !== undefined ? this.catAt(p.owner, p.ownerIdx) : null;
    if (!cat || !cat.alive) cat = this.cats.find(c => c.team === p.owner && c.alive);
    const nm = WEAPONS[p.w].bug ? 'Супер-жук' : 'Заводная мышь';
    if (cat) this.takeCrate(cat, cr, nm);
    else this.spawnParticles('puff', cr.x, cr.y, 8);
  }

  /* ---------- ходы ---------- */

  nextTurn(first) {
    // гость с жетоном следующий ход не считает — это делает хост (после 'ret')
    if (this.mode === 'guest' && this.guestHasToken) return;
    let team = first ? 0 : 1 - this.turnTeam;
    if (!first && !this.cats.some(c => c.team === team && c.alive)) team = this.turnTeam;
    let idx = -1;
    for (let k = 1; k <= CATS_PER_TEAM; k++) {
      const cand = ((this.lastIdx[team] + k) % CATS_PER_TEAM + CATS_PER_TEAM) % CATS_PER_TEAM;
      const c = this.catAt(team, cand);
      if (c && c.alive) { idx = cand; break; }
    }
    if (idx < 0) { this.pendingOver = 1 - team; return; }
    this.lastIdx[team] = idx;
    this.turnTeam = team; this.turnIdx = idx;
    this.phase = 'aim';
    /* начало хода: камера центрируется на активном коте (режим следования) —
       даже если выбрано оружие со свободным прицелом (авиаудар, молния):
       CAM_FOLLOW_T секунд камера держит кота, потом прицел отпускается */
    this.camFollowT = CAM_FOLLOW_T;
    this.timer = TURN_TIME;
    this.wind = (Math.random() * 2 - 1) * WIND_MAX;
    this.aim.charging = false; this.aim.power = 0;
    this.airTarget = null;
    this.swapPick = null; this.swapPickB = null; // выбор квантового котика между ходами не живёт
    this.retreatT = 0; // «отход» — на один выстрел, между ходами не живёт
    this.railCam = null; // показ рейлгана между ходами не живёт
    this.net.guestJump = false; // без призрачных прыжков от прошлого хода
    if (this.mode === 'ai' && team === 1) this.aiPlanTurn();
    this.pushEvent({ k: 'turn', team, idx });
    // спящий кот просыпается, и его ход на этом завершается
    const act = this.activeCat();
    if (act && act.sleeping) {
      act.sleeping = false;
      this.toast(act.name + ' просыпается — ход завершён');
      this.endTurnOnSettle(act);
    }
    /* передача жетона симуляции гостю: ход команды 1 и он не закончился сразу
       (спящий кот перевёл бы фазу в flight — тогда жетон остаётся у хоста).
       Снапшот с tk:1 уносит гостю точные позиции и новый ход одной сообщением */
    if (this.mode === 'host' && Net.connected && this.turnTeam === 1 && this.phase === 'aim') {
      this.net.tokenToGuest = true;
      this.net.tkAt = performance.now();
      Net.send(this.buildSnapshot());
    }
  }

  skipTurn() {
    if (this.state === 'playing' && this.phase === 'aim') {
      this.toast(this.activeCat().name + ' пропускает ход');
      // гость с жетоном: хост сам водит ход (sk=1 — его тост со sk-пропуском)
      if (this.mode === 'guest' && this.guestHasToken) { this.returnToken(true); return; }
      this.passTurn();
    }
  }

  /* ---------- кто управляет локально ---------- */

  localTeam() {
    if (this.mode === 'ai') return 0;
    if (this.mode === 'hotseat') return this.turnTeam;
    if (this.mode === 'host') return 0;
    if (this.mode === 'guest') return 1;
    return -1;
  }

  canLocalControl() {
    return this.state === 'playing' && this.phase === 'aim' && this.localTeam() === this.turnTeam;
  }

  /* локальный игрок МОЖЕТ ХОДИТЬ: в фазе прицела и в «отходе» (окно
     свободной ходьбы, открытое выстрелом: flight + retreatT > 0; стрелять
     в отходе нельзя — tryFire закрыт фазой aim) */
  canMoveLocal() {
    return this.state === 'playing' && this.localTeam() === this.turnTeam &&
      (this.phase === 'aim' || (this.phase === 'flight' && this.retreatT > 0));
  }

  /* ---------- жетон симуляции ----------
     Мультиплеер без авторитарности: машину, ЧЕЙ ХОЙ, полностью симулирует
     (коты, снаряды, физика, таймер); вторая сторона наблюдает снапшоты 20 Гц.
     Хост — судья ходов: passTurn/nextTurn/развозка всегда на хосте, гость
     по окончании своего хода возвращает жетон ({k:'ret'}), хост выдаёт его
     обратно снапшотом с tk:1 при следующем ходе команды 1. */

  isSim() {
    if (this.mode === 'guest') return this.guestHasToken;
    if (this.mode === 'host') return !this.net.tokenToGuest;
    return true; // одиночка/хот-сит
  }

  /* гость вернул жетон: ход закончен, хост посчитает следующий */
  returnToken(sk) {
    this.guestHasToken = false;
    this.retreatT = 0; // «отход» чужого хода гостю не нужен (passTurn до guard'а не дошёл)
    if (Net.connected) Net.send({ s: 'i', k: 'ret', sk: sk ? 1 : 0 });
  }

  /* хост забрал жетон обратно (гость молчит > 4 с): продолжает симуляцию
     с последнего снапшота гостя; гость по tk:0 вернётся в режим наблюдения */
  reclaimToken() {
    this.net.tokenToGuest = false;
    this.net.tkAt = performance.now();
    if (Net.connected) Net.send({ s: 'tk', on: 0 });
  }

  /* ---------- стройка: балка ---------- */

  /* кот не должен очнуться внутри балки — ставим только свободное место */
  beamBlocked(x, y, ang) {
    const cos = Math.cos(ang), sin = Math.sin(ang);
    for (const c of this.cats) {
      if (!c.alive) continue;
      const dx = c.x - x, dy = c.y - y;
      const u = dx * cos + dy * sin, v = -dx * sin + dy * cos;
      if (Math.abs(u) < BEAM_LEN / 2 + c.r && Math.abs(v) < BEAM_TH / 2 + c.r) return true;
    }
    return false;
  }

  /* авторитет — хост (и одиночная игра): красим пиксели и рассылаем
     операцию гостю; гость шлёт координаты вводом {k:'build'} */
  placeBeam(wx, wy, ang) {
    if (!this.terrain) return false;
    if (this.state !== 'playing' || this.phase !== 'aim') return false;
    const c = this.activeCat();
    if (!c || !(c.ammo[BEAM_WI] > 0)) { this.toast('Балки кончились'); return false; }
    if (this.beamBlocked(wx, wy, ang)) {
      this.toast('Балка не встанет — кот на месте');
      return false;
    }
    this.terrain.paintBeam(wx, wy, ang, BEAM_LEN, BEAM_TH);
    c.ammo[BEAM_WI]--;
    this.net.pendingAmmo.push([c.team * CATS_PER_TEAM + c.idx, BEAM_WI, c.ammo[BEAM_WI]]);
    this.net.pendingOps.push(['beam', Math.round(wx), Math.round(wy), +ang.toFixed(3)]);
    this.spawnParticles('dirt', wx, wy, 5);
    this.spawnBeamFx(wx, wy, ang);      // искры с торцов балки + толчок кадра
    Sfx.beamSet();   // металлический «шшш-звинг» установки (слышат обе стороны MP)
    this.endTurnOnSettle(this.activeCat());   // построил — ход противнику
    return true;
  }

  /* ---------- выстрел ---------- */

  /* место установки динамита: ВСЕГДА прямо ПЕРЕД котом — в сторону взгляда
     кота (c.face; куда смотрит прицел, на место установки не влияет), на
     грунте под этой точкой (окном вниз от уровня тела — шашка встаёт на
     поверхность, как мина после armMine); если грунта нет (край обрыва) —
     на уровне лап кота. Общий для выстрела (tryFire) и превью прицела
     (render.drawAimUI) */
  dynamiteSpot(c) {
    const x = clamp(c.x + c.face * DYN_PLACE, 8, WORLD_W - 8);
    const gy = this.terrain.groundY(x, c.y - 8, 56);
    return { x, y: gy !== null ? gy - 7 : c.y - 4 };
  }

  /* выстрел. swapB — второй кот «Квантового котика» (локальный путь передаёт
     его явно; хост, принявший ввод гостя без жетона, кладёт пару в swapPickB) */
  tryFire(team, angle, power, weaponIdx, swapB) {
    if (this.state !== 'playing' || this.phase !== 'aim' || this.turnTeam !== team) return false;
    const c = this.activeCat();
    if (!c || !c.alive || c.lockT > 0) return false;
    weaponIdx = clamp(weaponIdx | 0, 0, WEAPONS.length - 1);
    const w = WEAPONS[weaponIdx];
    /* миномётный тип (fixedPow — рыбомёт/артобстрел): угол в конус ВВЕРХ
       ±45° от вертикали; авторитетно именно здесь — угол гостя мог прийти
       по сети несогласованным (своё превью гость клампит у себя) */
    if (w.fixedPow) angle = clampArcAngle(angle);
    const pw = clamp(power, MIN_POWER, 100);

    /* квантовый котик: пара проверяется ДО списания заряда — промах мимо
       котов выстрел не тратит; невалидная пара заодно снимает выбор */
    if (w.swap) {
      const a0 = this.swapPick, b0 = swapB !== undefined ? swapB : this.swapPickB;
      if (!a0 || !a0.alive || !b0 || !b0.alive || a0 === b0) {
        this.swapPick = null; this.swapPickB = null;
        this.toast('Квантовый котик: нужны два разных живых кота');
        return false;
      }
    }

    /* заряды: кончилось — не стреляем; любую ветку выстрела тратит 1 заряд */
    if (!(c.ammo[weaponIdx] > 0)) { this.toast(w.name + ' — заряды кончились'); return false; }
    c.ammo[weaponIdx]--;
    if (c.ammo[weaponIdx] !== Infinity) this.net.pendingAmmo.push([c.team * CATS_PER_TEAM + c.idx, weaponIdx, c.ammo[weaponIdx]]);
    this.stats.shots[team]++;

    /* пулемёт: очередь пуль вместо снаряда (owner/ownerIdx несут авторы —
       урон пуль атрибутируется и команде, и коту для «MVP матча») */
    if (w.burst) {
      this.sprays.push({ left: w.burst.count, t: 0, w: weaponIdx, x: c.x, y: c.y - 6, angle, owner: team, ownerIdx: c.idx });
      c.face = Math.cos(angle) >= 0 ? 1 : -1;
      this.phase = 'flight'; this.waitT = 0;
      this.aim.charging = false; this.aim.power = 0;
      this.openRetreat(c);
      Sfx.meow(1.2, 0.12, 0.12);
      this.pushEvent({ k: 'shot', team });
      return true;
    }
    /* рейлган: МГНОВЕННЫЙ прошивающий луч — снаряда нет: луч прожигает грунт
       и котов ПРЯМО СЕЙЧАС (railgunCast применяет урон с авторством),
       визуально живёт RAIL_BEAM_T с (this.beams). Камера последовательно
       показывает пораженных котов (railCam — ветка в updateCamera). Фаза
       flight → затихание: снарядов нет, ход уйдёт сам после отхода; фаза
       «отход» открывается как обычно (успей отойти, пока луч бликует) */
    if (w.railgun) {
      const sx = c.x, sy = c.y - 4;
      const cast = this.railgunCast(sx, sy, angle, w, team, c.idx, c);
      /* тоннель: луч выжигает в грунте дырку ПО СВОЕЙ ФОРМЕ (капсула ±RAIL_HOLE_R);
         гость режет те же пиксели по op ['rail',x0,y0,x1,y1,th]. Затопление
         (если тоннель пробил дно под морем) детектится из той же операции */
      const hole = this.terrain.beamHole(sx, sy, cast.ex, cast.ey, RAIL_HOLE_R);
      this._floodFx(hole, (sx + cast.ex) >> 1, (sy + cast.ey) >> 1);
      this.net.pendingOps.push(['rail', sx | 0, sy | 0, Math.round(cast.ex), Math.round(cast.ey), RAIL_HOLE_R]);
      this._railFx(sx, sy, angle, w, cast.hits.map(h => h.c));
      if (cast.hits.length) this.railCam = { list: cast.hits.map(h => h.c), i: 0, t: RAIL_CAM_T };
      Sfx.railgun();
      this.openRetreat(c);
      this.phase = 'flight'; this.waitT = 0;
      this.aim.charging = false; this.aim.power = 0;
      /* наблюдателю — событие 'rail': он проигрывает луч, искры и камеру по
         ГОТОВОМУ списку попаданий (хитскан уже посчитан хостом). Урон НЕ
         проигрывается: hp приедет снапшотом, смерть — событием 'die'
         (конвенция всего оружия; свой кот-стрелок в hits не попал — исключён) */
      this.pushEvent({ k: 'rail', x: sx | 0, y: sy | 0, a: +angle.toFixed(3), hits: cast.hits.map(h => [h.c.team, h.c.idx]) });
      return true;
    }
    /* авиаудар: самолёт с бомбами (или лавовыми сгустками) над целью */
    if (w.plane || w.lava) {
      const tgt = this.airTarget || this.fallbackAirTarget(team, c);
      const dir = Math.sign(tgt.x - c.x) || 1;
      // бомба падает ~324 px и сносит ветром: сброс с упреждением, чтобы лечь в цель
      const h = 324;
      const tFall = (Math.sqrt(40 * 40 + 2 * GRAV * h) - 40) / GRAV;
      const lead = Math.abs(BOMBER_PLANE_V * 0.3) * tFall;
      const cfg = w.bombs || w.drops; // авиаудар — бомбы, лавовый удар — сгустки лавы
      const drops = [];
      for (let i = 0; i < cfg.count; i++) {
        drops.push(tgt.x - dir * lead + (i - (cfg.count - 1) / 2) * cfg.gap * dir);
      }
      this.airTarget = null;
      /* бомбардировщик рождается в BOMBER_FLY_T секундах полёта от ЦЕЛИ (по
         образцу самолёта развозки): камера успевает показать весь полёт.
         У края карты рождение может уйти за край — самолёт просто влетит в
         кадр (клампа к границам мира больше нет) */
      this.planes.push({
        w: weaponIdx, dir, done: 0, drops, t: 0, owner: team, ownerIdx: c.idx,
        x: tgt.x - dir * BOMBER_PLANE_V * BOMBER_FLY_T,
        y: clamp(tgt.y - 340, 40, WORLD_H - 200),
        vx: dir * BOMBER_PLANE_V,
      });
      c.face = dir;
      this.phase = 'flight'; this.waitT = 0;
      this.aim.charging = false; this.aim.power = 0;
      this.openRetreat(c);
      Sfx.planeHum(true);
      Sfx.morse(); // морзянка наведения — радиоконтакт поверх гула двигателя
      this.pushEvent({ k: 'shot', team, snd: 'm' });
      return true;
    }
    /* лазерная указка: снаряда нет — включается фаза 'pointer' с точкой-
       приманкой; точка рождается у курсора (pointerAt ставит main.js или
       handleNetMsg для гостя), иначе на вылете из-за кота */
    if (w.pointer) {
      const sp = this.pointerAt || { x: c.x + Math.cos(angle) * 240, y: c.y + Math.sin(angle) * 240 };
      this.pointerAt = null;
      c.face = Math.cos(angle) >= 0 ? 1 : -1;
      this.pointer = {
        w: weaponIdx, team, idx: c.idx,
        x: sp.x, y: sp.y, tx: sp.x, ty: sp.y, t: w.dotT,
      };
      this.phase = 'pointer';
      this.aim.charging = false; this.aim.power = 0;
      Sfx.click();
      return true;
    }

    /* квантовый котик: два кота мгновенно меняются местами — фаза уходит
       в затихание, как у телепорта (снарядов нет, ход заверится сам) */
    if (w.swap) {
      const a = this.swapPick, b = swapB !== undefined ? swapB : this.swapPickB;
      this.swapPick = null; this.swapPickB = null;
      c.face = b.x >= c.x ? 1 : -1;
      this.phase = 'flight'; this.waitT = 0;
      this.aim.charging = false; this.aim.power = 0;
      this.doSwap(a, b);
      this.openRetreat(c); // флоатер — уже на новом месте кота
      return true;
    }
    /* молния: разряд бьёт с неба в САМУЮ ВЫСОКУЮ точку окрестности ±w.radius
       по X от выбранной цели (airTarget ставит main.js по клику либо берём
       ближайшего врага) — под землёй и под навесом накрыть нельзя (zapStrikePoint).
       Ландшафт цел; во что попал разряд — тем он и резолвится: коты вокруг
       точки удара бьются и оглушаются, ящик детонирует, голая земля остаётся
       кучкой лавы. УДАР С ЗАДЕРЖКОЙ ZAP_DELAY (zapPending): за это время
       камера СРАЗУ центрируется на точке удара (updateCamera), наблюдателю
       ушло событие zapWarn — выстрел виден до самого разряда; ход не уходит
       раньше удара (zapPending держит затихание). «Отход» при выстреле НЕ
       открывается: всю зарядку активный кот неподвижен (retreatT = 0 — кот
       и бот стоят, камера не уезжает от точки заряда); окно отходит
       открывается в момент разряда (тикет zapPending в update) */
    if (w.zap) {
      const tgt = this.airTarget || this.fallbackAirTarget(team, c);
      this.airTarget = null;
      c.face = tgt.x >= c.x ? 1 : -1;
      this.phase = 'flight'; this.waitT = 0;
      this.aim.charging = false; this.aim.power = 0;
      Sfx.morse(); // морзянка наведения — разряд бьёт через ZAP_DELAY, вызов слышен заранее
      // точка удара фиксируется СЕЙЧАС (до zapPending): и камера, и zapWarn
      // сразу несут финальные координаты — рельеф за 0.5 с зарядки не меняется
      const sp = this.zapStrikePoint(tgt.x, tgt.y, w.radius);
      this.zapPending = { x: sp.x, y: sp.y, team, byIdx: c.idx, wi: weaponIdx, t: ZAP_DELAY };
      this.pushEvent({ k: 'shot', team, snd: 'm' });
      this.pushEvent({ k: 'zapWarn', x: sp.x | 0, y: sp.y | 0 });
      return true;
    }
    /* телепорт: кот мгновенно переносится к точке на карте (цель — как у
       авиаудара; без клика — на 300 px в сторону прицела) */
    if (w.teleport) {
      const tgt = this.airTarget || { x: c.x + Math.cos(angle) * 300, y: c.y - 4 + Math.sin(angle) * 300 };
      this.airTarget = null;
      this.phase = 'flight'; this.waitT = 0;
      this.aim.charging = false; this.aim.power = 0;
      this.teleportCat(c, tgt.x, tgt.y);
      this.openRetreat(c); // флоатер — уже в точке телепорта
      // snd='t' — своего звука выстрела нет: телепорт озвучен событием 'tp'
      // (у симулятора — teleportCat, у наблюдателя — applySnapshot); старый
      // клиент поле проигнорирует и услышит привычное «мяу» (как раньше)
      this.pushEvent({ k: 'shot', team, snd: 't' });
      return true;
    }
    /* КОТАКЛИЗМ (секретное оружие): с неба падает метеорит в точку прицела
       (airTarget ставит main.js кликом, как у авиаудара; без клика —
       ближайший враг). Скорость решена баллистически (dropMeteor): ветер
       метеорит не сносит (w.wind = 0), поэтому попадание в цель гарантировано —
       если по пути не встретятся грунт/кот/ящик (и это честно: метеорит
       взрывается о всё, что закроет дорогу). Событие 'shot' с флагом mt:
       наблюдателю вместо «мяу» слышен свист падения (старый клиент лишнее
       поле проигнорирует) */
    if (w.meteor) {
      const tgt = this.airTarget || this.fallbackAirTarget(team, c);
      this.airTarget = null;
      c.face = tgt.x >= c.x ? 1 : -1;
      this.phase = 'flight'; this.waitT = 0;
      this.aim.charging = false; this.aim.power = 0;
      this.openRetreat(c);
      Sfx.morse(); // морзянка вызова — поверх свиста падения метеорита (dropMeteor)
      this.dropMeteor(tgt.x, tgt.y, weaponIdx, team, c.idx);
      // счётчик применённого секрета (финальный экран и сводка паузы): растёт
      // у симулятора здесь, у наблюдателя — из флага mt события 'shot'
      this.stats.secrets[team]++;
      this.pushEvent({ k: 'shot', team, mt: 1, snd: 'm' });
      return true;
    }

    /* Динамит: кот СТАВИТ шашку ВСЕГДА прямо перед собой — в сторону
       взгляда (куда смотрит прицел, на место установки не влияет; кот при
       установке НЕ разворачивается): снаряд не летит — шашка рождается сразу
       «лежать» (st=2) с зажжённым фитилём (fuseT = dynFuse). Отсчёт держит
       ХОД (шашка — живой снаряд: в исключениях _liveShots её нет), чужой
       взрыв рядом детонирует её досрочно (цепная в explode); отход
       открывается как обычно — успей отойти, пока фитиль тикает */
    if (w.dynamite) {
      const spot = this.dynamiteSpot(c);
      this.projectiles.push({
        kind: w.key, w: weaponIdx,
        x: spot.x, y: spot.y, vx: 0, vy: 0,
        fuse: 0, owner: team, ownerIdx: c.idx, t: 0, st: 2,
        fuseT: w.dynFuse || 3,
      });
      this.phase = 'flight'; this.waitT = 0;
      this.aim.charging = false; this.aim.power = 0;
      this.openRetreat(c);
      this.spawnParticles('dirt', spot.x, spot.y + 6, 5);
      Sfx.bounce(); // шашка воткнулась
      Sfx.hiss();   // фитиль зашипел (наблюдатель слышит его из флага dy события 'shot')
      this.pushEvent({ k: 'shot', team, idx: c.idx, dy: 1 });
      return true;
    }

    const v = lerp(w.minV, w.maxV, pw / 100);
    const mx = c.x + Math.cos(angle) * 24, my = c.y - 4 + Math.sin(angle) * 24;
    const heavy = (w.dmg || 0) >= HEAVY_DMG; // базука/клубок/мина/тяжёлый корм
    /* залп (артобстрел — salvo): ОДНИМ выстрелом веер из w.salvo снарядов с
       разбросом ±w.salvoSpread° (центральный — по прицелу, остальные
       равномерно по бокам); каждый — отдельный снаряд рыбомётного типа
       (ракета + кластер). Заряд тратится ОДИН на весь залп */
    const nSalvo = w.salvo || 1;
    const spread = (w.salvoSpread || 0) * Math.PI / 180;
    for (let s = 0; s < nSalvo; s++) {
      const sa = nSalvo > 1 ? angle + (s - (nSalvo - 1) / 2) * (2 * spread / (nSalvo - 1)) : angle;
      this.projectiles.push({
        kind: w.key, w: weaponIdx,
        x: mx, y: my,
        vx: Math.cos(sa) * v, vy: Math.sin(sa) * v,
        fuse: w.bug ? w.fly.fuse : (w.snow ? w.snow.life : ((w.runner || w.mine || w.cuke) ? 0 : w.fuse)), owner: team, ownerIdx: c.idx, t: 0, st: 0,
      });
    }
    c.face = Math.cos(angle) >= 0 ? 1 : -1;
    this.phase = 'flight';
    this.waitT = 0;
    this.aim.charging = false; this.aim.power = 0;
    this.openRetreat(c); // «отход» с самого выстрела
    // сочность выстрела: вспышка у дула; у тяжёлого — крупнее, низкий гул
    // ствола и отдача (кота дёргает назад; чистый визуал, физику не трогает)
    this.spawnMuzzleFx(mx, my, angle, heavy);
    if (heavy) { c.recoilT = RECOIL_T; c.recoilA = angle; Sfx.heavyShot(); }
    /* звук выстрела по типу оружия: базука/рыбомёт (общий флаг bazooka) —
       гаубичный хлопок; артобстрел (флаг arty) — раскат пушки с эхом;
       метательное оружие — взмах. У бумеранга свой свист броска
       (Sfx.boomerang, флаг bm события) — общего звука нет, чтобы не было
       двух взмахов подряд */
    const snd = w.bazooka ? (w.arty ? 'c' : 'g') : (w.boomerang ? 'b' : 'w');
    if (snd === 'g') Sfx.bang();
    else if (snd === 'c') Sfx.artyShot();
    else if (snd === 'w') Sfx.whoosh();
    if (w.boomerang) Sfx.boomerang(); // свист броска (наблюдатель слышит его из флага bm события 'shot')
    // событие для наблюдателя расширено координатами дула, флагом тяжести и
    // звуком выстрела (старый клиент лишние поля проигнорирует; старый формат
    // — guard в applySnapshot: без snd он слышит «мяу», как раньше)
    this.pushEvent({ k: 'shot', team, idx: c.idx, x: mx | 0, y: my | 0, a: +angle.toFixed(2), hv: heavy ? 1 : 0, bm: w.boomerang ? 1 : 0, snd });
    return true;
  }

  /* «отход» открыт СРАЗУ выстрелом (как в оригинальной игре): RETREAT_T
     секунд свободной ходьбы, не прерывая полёт снаряда. Окно закрывает
     урон по активному коту (damageCat) или его гибель; passTurn обнуляет.
     Камера: кот бежит — ведёт кота, стоит — следит за снарядом (updateCamera) */
  openRetreat(c) {
    this.retreatT = RETREAT_T;
    this._rtX = c.x;
    this.toast(c.name + ' отходит!');
    this.addFloater(c.x, c.y - 46, 'Отход!', '#ffd98a');
    this.pushEvent({ k: 'retreat', team: c.team, idx: c.idx });
  }

  /* цель авиаудара без клика: ближайший враг */
  fallbackAirTarget(team, c) {
    let best = null, bd = Infinity;
    for (const k of this.cats) {
      if (!k.alive || k.team === team) continue;
      const d = dist(c.x, c.y, k.x, k.y);
      if (d < bd) { bd = d; best = k; }
    }
    return best ? { x: best.x, y: best.y } : { x: WORLD_W / 2, y: WORLD_H / 2 };
  }

  /* точка удара молнии: разряд бьёт в САМУЮ ВЫСОКУЮ точку окрестности ±R px
     по X от выбранной цели (пиксельный скан колонок: верхний твёрдый пиксель
     или водная гладь каждой колонки; при равенстве высоты — колонка ближе
     к цели). Под землёй и под навесом (парящий остров, балка, край обрыва)
     накрыть нельзя — работает укрытие. Водная гладь остановкой скана: иначе
     разряд уткнулся бы в морское дно, а камера ушла бы под воду. Если в
     окрестности нет ничего (ни суши, ни воды) — бьём в выбранную точку,
     как раньше. Вызывается ТОЛЬКО из tryFire (точка фиксируется до
     zapPending — наблюдательский zapWarn сразу несёт финальные координаты);
     в прицеле НЕ показывается — игрок не знает, куда именно уйдёт разряд */
  zapStrikePoint(x, y, R) {
    const t = this.terrain;
    const wm = t.waterMask;
    const x0 = clamp(Math.round(x) - R, 0, WORLD_W - 1);
    const x1 = clamp(Math.round(x) + R, 0, WORLD_W - 1);
    let best = null;
    for (let xi = x0; xi <= x1; xi++) {
      let yi = 0;
      while (yi < t.h && !t.isSolid(xi, yi) && !(wm && wm[yi * t.w + xi])) yi++;
      if (yi >= t.h) continue; // колонка пуста от верха до низа
      if (!best || yi < best.y || (yi === best.y && Math.abs(xi - x) < Math.abs(best.x - x))) {
        best = { x: xi, y: yi };
      }
    }
    return best || { x: clamp(x, 0, WORLD_W), y: clamp(y, 0, WORLD_H) };
  }

  /* ---------- молния ----------
     Разряд бьёт с туч в САМУЮ ВЫСОКУЮ точку рельефа в окрестности по X
     (zapStrikePoint считает её в tryFire — здесь x,y уже финальная точка
     удара). Ландшафт цел, но разряд резолвится по тому, во что попал:
     ЯЩИК припасов — содержимое детонирует как от попадания снаряда
     (crateBoom); КОТ — урон (спад к краю) и оглушение (lockT — управление
     постоит); ГОЛАЯ ЗЕМЛЯ — остаётся кучка лавы (горящее пятно как у
     лавового удара, жжёт несколько ходов); в воду разряд уходит брызгами.
     Визуал (молния из this.zaps) чисто локальный: гостю летит событие
     {k:'zap'}, форма разряда детерминирована от seed — у обеих сторон
     одинаковая. Урон атрибутируется стрелявшей команде (статистика).
     Вызывается НЕ сразу: tryFire ставит zapPending, разряд бьёт через
     ZAP_DELAY (update) */
  lightningStrike(x, y, w, team, byIdx) {
    const seed = (Math.random() * 1e9) | 0;
    this.zaps.push({ x, y, t: 0, seed });
    // во что попал разряд в точке удара? ящик — как прямое попадание снаряда
    let crateIdx = -1;
    for (let i = 0; i < this.crates.length; i++) {
      if (dist(x, y, this.crates[i].x, this.crates[i].y) < 26) { crateIdx = i; break; }
    }
    if (crateIdx >= 0) {
      this.crateBoom(crateIdx);
    } else {
      let hitAny = false;
      for (const c of this.cats) {
        if (!c.alive) continue;
        const d = dist(x, y, c.x, c.y);
        const reach = w.radius + c.r;
        if (d >= reach) continue;
        hitAny = true;
        const f = 1 - clamp(d / reach, 0, 1) * 0.55;
        if (w.dmg > 0) this.damageCat(c, Math.round(w.dmg * f), team, undefined, byIdx);
        // током бьёт: коротко оглушает и подбрасывает
        c.lockT = Math.max(c.lockT, w.stun || 0.6);
        c.vx += rand(-150, 150);
        c.vy -= 190;
        c.onGround = false;
      }
      // разряд прошёл мимо всех: в воду (гладь/подводная точка) он уходит
      // брызгами, голяя земля остаётся кучкой лавы (как у лавового удара —
      // небольшое горящее пятно). Проверка воды — ПРЯМО по маске: _inWater
      // гасит точки выше OCEAN_Y+10, а гладь открытого моря — ровно OCEAN_Y
      if (!hitAny) {
        const t = this.terrain;
        const xi = x | 0, yi = (y | 0) + 6;
        const wet = y > OCEAN_Y || (xi >= 0 && xi < t.w && yi < t.h && t.waterMask && t.waterMask[yi * t.w + xi] === 1);
        if (wet) {
          this.spawnWaterSplashFx(x, OCEAN_Y + 4);
          Sfx.splash();
        } else if (t.isSolid(x, y + 6)) {
          const lw = WEAPONS.find(q => q.lava);
          this.lavas.push({ x, y, seed: (Math.random() * 1e9) | 0, turns: lw ? lw.drops.turns : 3, t: 0 });
          this.spawnParticles('fire', x, y - 4, 6);
        }
      }
    }
    // электрические искры и озарение вокруг цели (и у гостя тоже — из события)
    this.spawnZapFx(x, y);
    this.shake = Math.min(20, this.shake + 8);
    Sfx.zap();
    this.pushEvent({ k: 'zap', x: x | 0, y: y | 0, seed });
  }

  /* искры и вспышка в месте удара молнии: вызывает симулятор при выстреле
     и гость из события {k:'zap'} — картинка у обеих сторон одинаковая */
  spawnZapFx(x, y) {
    for (let i = 0; i < 18; i++) {
      const a = rand(TAU), sp = rand(80, 380);
      this.particles.push({
        kind: 'spark', x: x + rand(-8, 8), y: y + rand(-8, 8),
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60,
        life: 0, max: rand(0.25, 0.6), size: rand(2, 4),
        color: pick(['#dff2ff', '#9fd0ff', '#ffffff', '#cfe6ff']),
      });
    }
    this.particles.push({ kind: 'flash', x, y, vx: 0, vy: 0, life: 0, max: 0.22, size: 70, color: '#dff0ff' });
  }

  /* ---------- телепорт ----------
     Мгновенный перенос кота к точке: пух на местах «до» и «после», кот
     теряет инерцию и на мгновение теряет управление. Гостю летит событие
     {k:'tp'} — applySnapshot снапит позицию кота сразу (без лерпа-«выезда») */
  teleportCat(c, x, y) {
    const tx = clamp(x, c.r + 2, WORLD_W - c.r - 2);
    const ty = clamp(y, 30, WORLD_H - 60);
    this.spawnParticles('puff', c.x, c.y, 10);
    this.particles.push({ kind: 'flash', x: c.x, y: c.y, vx: 0, vy: 0, life: 0, max: 0.25, size: 46, color: '#b7e6ff' });
    c.x = tx; c.y = ty; c.tx = tx; c.ty = ty;
    c.vx = 0; c.vy = 0;
    c.lockT = 0.3;
    c.onGround = false;
    this.spawnParticles('puff', tx, ty, 10);
    this.particles.push({ kind: 'flash', x: tx, y: ty, vx: 0, vy: 0, life: 0, max: 0.25, size: 46, color: '#b7e6ff' });
    this.addFloater(tx, ty - 44, 'МЯУ!?', '#b7e6ff');
    Sfx.teleport();
    this.pushEvent({ k: 'tp', team: c.team, idx: c.idx, x: tx | 0, y: ty | 0 });
  }

  /* ---------- квантовый котик ----------
     Оружие позиционного контроля: два клика по карте — два ЛЮБЫХ живых
     кота (свои и чужие) мгновенно меняются местами. Снаряда нет: позиции
     улетают снапшотом, наблюдателю — событие 'swap' (пуфы, «МЯУ!?», тост —
     applySnapshot снапит позиции сразу, как у телепорта). Урона, взрыва
     и кратера НЕТ: опасность только окружение — обмен может «подарить»
     врагу пружину/мыло/огурец под собой или вытащить своего кота из беды,
     поменяв его с дальним врагом. Ход завершает как у телепорта (фаза
     flight → затихание → passTurn). Гость БЕЗ жетона (сторож хоста забрал
     симуляцию) шлёт пару индексов в вводе 'fire' (s1/s2) — хост проверяет
     живость и меняет местами сам */

  /* кот под курсором для обмена: ближайший живой в радиусе pickR оружия
     (чуть выше лап — центр тела, чтобы кликать было удобно) */
  swapPickCat(wx, wy, wi) {
    const r = (WEAPONS[wi] && WEAPONS[wi].pickR) || 55;
    let best = null, bd = r;
    for (const c of this.cats) {
      if (!c.alive) continue;
      const d = dist(wx, wy, c.x, c.y - 6);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }

  /* клик квантового котика в фазе прицела (вызывает main.js, когда жетон
     у локальной стороны): первый клик выбирает кота, второй — меняет его
     с выбранным; повторный клик по выбранному — отмена; промах по пустоте
     выбор НЕ сбрасывает (можно поискать второго кота). Заряд тратится
     только на успешном обмене (проверка пары — до списания в tryFire) */
  pickSwap(wx, wy, wi) {
    if (this.state !== 'playing' || this.phase !== 'aim') return false;
    const c = this.swapPickCat(wx, wy, wi);
    if (!this.swapPick) {
      if (!c) { this.toast('Кликни по коту — квантовый котик его хватает'); return false; }
      this.swapPick = c;
      this.toast('Квантовый котик: ' + c.name + ' в ловушке — кликни второго кота');
      Sfx.click();
      return true;
    }
    if (!c) { this.toast('А теперь — по ВТОРОМУ коту'); return false; }
    if (c === this.swapPick) { this.swapPick = null; this.toast('Кот вышел из ловушки — выбор снят'); Sfx.click(); return false; }
    return this.tryFire(this.turnTeam, 0, 0, wi, c);
  }

  /* обмен местами: пух и вспышка на ДВУХ точках (старое место A = новое
     место B и наоборот — это и есть обмен), инерция гасится, короткий стан
     как у телепорта (кот «не успевает сообразить»). Событие 'swap' несёт
     ФИНАЛЬНЫЕ позиции обоих котов: наблюдатель снапит их сразу */
  doSwap(a, b) {
    const ax = a.x, ay = a.y, bx = b.x, by = b.y;
    this.spawnParticles('puff', ax, ay, 10);
    this.particles.push({ kind: 'flash', x: ax, y: ay, vx: 0, vy: 0, life: 0, max: 0.25, size: 46, color: '#d9b8ff' });
    this.spawnParticles('puff', bx, by, 10);
    this.particles.push({ kind: 'flash', x: bx, y: by, vx: 0, vy: 0, life: 0, max: 0.25, size: 46, color: '#d9b8ff' });
    a.x = bx; a.y = by; a.tx = bx; a.ty = by;
    b.x = ax; b.y = ay; b.tx = ax; b.ty = ay;
    a.vx = 0; a.vy = 0; b.vx = 0; b.vy = 0;
    a.lockT = 0.3; b.lockT = 0.3;
    a.onGround = false; b.onGround = false;
    this.addFloater(bx, by - 44, 'МЯУ!?', '#d9b8ff');
    this.addFloater(ax, ay - 44, 'МЯУ!?', '#d9b8ff');
    Sfx.teleport();
    this.toast(a.name + ' и ' + b.name + ' поменялись местами!');
    this.pushEvent({ k: 'swap', a: [a.team, a.idx, bx | 0, by | 0], b: [b.team, b.idx, ax | 0, ay | 0] });
  }

  /* ---------- КОТАКЛИЗМ (секретное оружие) ----------
     Метеорит рождается высоко над целью (H px) и сбоку (side — случайная
     сторона, метеорит падает под углом, как настоящий). Скорость решена из
     баллистики без ветра (в таблице у метеорита wind: 0, гравитация общая):
     через T секунд метеорит РОВНО в цели — общий цикл снарядов
     (updateProjectiles) довершает полёт и взрыв при ударе о грунт/кота/ящик.
     Kind 'meteor' наблюдатель пересобирает из таблицы (ww.key) — как у всех
     снарядов: новых полей снапшот не требует */
  dropMeteor(tx, ty, weaponIdx, team, byIdx) {
    const side = Math.random() < 0.5 ? 1 : -1;
    const T = 0.95, H = 560; // секунды падения и высота входа в атмосферу
    const x0 = clamp(tx + side * 150, -120, WORLD_W + 120);
    const y0 = ty - H;
    this.projectiles.push({
      kind: 'meteor', w: weaponIdx,
      x: x0, y: y0,
      vx: (tx - x0) / T, vy: (ty - y0) / T - 0.5 * GRAV * T,
      fuse: 0, owner: team, ownerIdx: byIdx, t: 0, st: 0,
    });
    Sfx.whistle(1.25); // длинный нисходящий свист падения — слышен обеим сторонам
  }

  /* точка падения траектории (для авиаудара и прицела) */
  simImpact(cat, angle, power) {
    const v = lerp(300, 900, clamp(power, 0, 100) / 100);
    let x = cat.x + Math.cos(angle) * 24, y = cat.y - 4 + Math.sin(angle) * 24;
    let vx = Math.cos(angle) * v, vy = Math.sin(angle) * v;
    const dt = 1 / 60;
    for (let i = 0; i < 360; i++) {
      vx += this.wind * 30 * dt;
      vy += GRAV * dt;
      x += vx * dt; y += vy * dt;
      if (this.terrain.isSolid(x, y)) return { x, y };
      if (y > WORLD_H + 100 || x < -200 || x > WORLD_W + 200) break;
    }
    return { x, y };
  }

  /* ---------- главный тик ---------- */

  update(dt) {
    /* пауза (одиночные режимы): замораживаем ВСЁ — таймер хода, ИИ, снаряды,
       частицы и камеру. Рендер продолжается (картина за оверлеем стоит). */
    if (this.paused) return;
    this.time += dt;
    for (const cl of this.clouds) {
      cl.x += cl.v * dt;
      if (cl.x > WORLD_W + 250) cl.x = -250;
    }
    this.updateBirds(dt);
    // разряды молний тают (визуал живёт 0.5 с; едет по сети событием, не снапшотом)
    for (let i = this.zaps.length - 1; i >= 0; i--) {
      this.zaps[i].t += dt;
      if (this.zaps[i].t > 0.5) this.zaps.splice(i, 1);
    }
    // лучи рейлгана тают (визуал живёт RAIL_BEAM_T с; урон уже применён при
    // выстреле — здесь только картинка: симулятор и наблюдатель рисуют свою)
    for (let i = this.beams.length - 1; i >= 0; i--) {
      this.beams[i].t += dt;
      if (this.beams[i].t > RAIL_BEAM_T) this.beams.splice(i, 1);
    }
    if (this.state === 'playing') {
      /* зарядка молнии: отсчёт до разряда (общий для обеих сторон — тикает
         и у симулятора, и у наблюдателя; бьёт ТОЛЬКО симулятор, наблюдателю
         разряд прилетит событием zap). Пока зарядка жива: камера центрирована
         на цели (updateCamera), затихание хода стоит (zapPending в условиях
         settle) — выстрел бота/соперника виден до самого удара */
      if (this.zapPending) {
        this.zapPending.t -= dt;
        if (this.zapPending.t <= 0) {
          const z = this.zapPending;
          this.zapPending = null;
          if (this.isSim() && z.wi !== undefined) {
            /* отход молнии открывается СРАЗУ после разряда (а не выстрела):
               пока молния заряжается, активный кот неподвижен (retreatT = 0 —
               applyCatControl и aiThink его не зовут), камера не срывается
               отходом с точки заряда — видно, куда пришёлся удар. Урон по
               стрелявшему окно не открывает (damageCat и так его закрывает) */
            const zc = this.catAt(z.team, z.byIdx);
            const hp0 = zc ? zc.hp : 0;
            this.lightningStrike(z.x, z.y, WEAPONS[z.wi], z.team, z.byIdx);
            if (zc && zc.alive && zc.hp === hp0 && this.pendingOver < 0) this.openRetreat(zc);
          }
        }
      }
      // поворот балки крутится и у гостя (превью локальное)
      if (WEAPONS[this.selectedWeapon].build && this.beamSpin) {
        this.beamAng += this.beamSpin * BEAM_ROT * dt;
      }
      /* жетон симуляции: полностью симулирует машина того, ЧЕЙ ХОЙ; вторая
         сторона наблюдает — интерполирует/экстраполирует снапшоты */
      if (this.isSim()) {
        this.updateSim(dt);
      } else {
        this.updateGuest(dt);
        // сторож хоста: гость взял жетон, но молчит > 4 с по часам (вкладка зависла/умерла) — забираем обратно
        if (this.mode === 'host' && Net.connected && performance.now() - this.net.tkAt > 4000) this.reclaimToken();
      }
      // «хвост кометы» у быстрых снарядов: у обеих сторон и во всех режимах
      // (у наблюдателя позиции едут экстраполяцией снапшотов)
      this._spawnCometTrails(dt);
      // вой ветра: громкость/тон следуют за ветром текущего хода (у обеих
      // сторон; у гостя wind прилетает снапшотом)
      this._updateWindSound();
      // жужжание супер-жука: пока на поле есть жук в режимном полёте (st=2)
      this._updateBugBuzz();
      // шуршание заводной мыши: пока на поле есть мышь-бегун (st=1)
      this._updateMouseRustle();
      // писк замедлителя мины: тик на каждую десятую отсчёта (обе стороны)
      this._updateMineBeeps();
    }
    this.updateParticles(dt);
    this.updateChestFx(dt);
    /* затопление проломанных пещер: уровень растёт у обеих сторон (те же
       операции — протокол не тронут); полностью заполнившаяся область
      сопровождается всплеском пены у поверхности */
    if (this.terrain && this.terrain.floods && this.terrain.floods.length) {
      const done = this.terrain.updateFloods(dt);
      if (done) for (const f of done) this.spawnWaterSplashFx((f.x0 + f.x1) / 2, f.yTop + 6, 6);
    }
    this.updateCamera(dt);
    this.crateCamT = Math.max(0, this.crateCamT - dt);
    this.shake = Math.max(0, this.shake - dt * 34);
    this.shakeX = rand(-1, 1) * this.shake;
    this.shakeY = rand(-1, 1) * this.shake;
  }

  /* птичьи стайки — фоновый колорит неба: летят поперёк ЭКРАНА (дальний
     план, от прокрутки карты не зависят); чисто визуальные, по сети не едут */
  updateBirds(dt) {
    this.birdT -= dt;
    if (this.birdT <= 0) {
      this.birdT = rand(12, 26);
      const dir = Math.random() < 0.5 ? 1 : -1;
      this.birds.push({
        x: dir > 0 ? -160 : VIEW_W + 160,
        y: rand(60, 300), v: dir * rand(55, 105),
        n: 3 + ((Math.random() * 4) | 0), ph: rand(TAU),
      });
    }
    for (let i = this.birds.length - 1; i >= 0; i--) {
      const b = this.birds[i];
      b.x += b.v * dt;
      if (b.x < -320 || b.x > VIEW_W + 320) this.birds.splice(i, 1);
    }
  }

  /* Звук ветра: луп (Sfx.wind) следует за силой ветра этого хода и воет со
     стороны, куда дует (панорама = знак ветра). Пока в воздухе есть живые
     снаряды (лежащие мины/огурцы — не полёт), к вюду добавляется порыв:
     ветер «свистит» громче и звонче вместе с бомбой — выстрел слышен даже
     в тихом ходу. Условие полёта читается из массива снарядов так же, как
     жужжание жука: у наблюдателя массив пересобирается снапшотом, поэтому
     обе стороны MP слышат одно и то же (протокол не тронут). Ветер меняется
     раз в ход (nextTurn) или снапшотом (у гостя), поэтому проверка дешёвая:
     в Sfx идём только при реальном изменении уровня/панорамы/порыва */
  _updateWindSound() {
    const lv = clamp(Math.abs(this.wind) / WIND_MAX, 0, 1);
    const pan = clamp(this.wind / WIND_MAX, -1, 1);
    const boost = this._liveShots() ? 1 : 0;
    if (Math.abs(lv - this._windLvl) < 0.004 && Math.abs(pan - this._windPan) < 0.004 && boost === this._windBoost) return;
    this._windLvl = lv; this._windPan = pan; this._windBoost = boost;
    Sfx.wind(lv, pan, boost);
  }

  /* Живые снаряды в воздухе: все, кроме лежащих мин/огурцов/пружин
     (то же условие, что ждёт затихания хода; guard на неизвестный индекс
     оружия — у гостя kind пересобирается из таблицы, мусорного индекса там
     быть не должно, но падать из-за звука нельзя) */
  _liveShots() {
    return this.projectiles.some(p => !(WEAPONS[p.w] && (WEAPONS[p.w].mine || WEAPONS[p.w].cuke || WEAPONS[p.w].spring) && p.st === 2));
  }

  /* Коты в полёте (не на земле): подброшенные взрывом/пружиной, телепорт,
     прыжок. Пока хоть один живой кот летит, физика хода НЕ завершилась —
     передавать ход нельзя (см. settle в updateProjectiles). Точен только
     у симулятора: onGround ведёт updateCats, у наблюдателя он по сети не
     синхронизирован (застывшее значение) — там не использовать */
  _airCats() {
    return this.cats.filter(c => c.alive && !c.onGround);
  }

  /* Звук супер-жука: луп жужжания (Sfx.bugBuzz) звучит, пока на поле есть
     жук в режимном полёте (st=2 + w.bug). Состояние читается из массива
     снарядов одинаково у симулятора (launchBug/взрыв) и у наблюдателя
     (поля снапшота: p[6] — st, p.w — оружие), поэтому жук слышен на обеих
     сторонах MP и во всех режимах; лежащие мины/огурцы (тоже st=2) и
     брошенный жук (st=0) исключены. Вызывается из update() рядом с
     _updateWindSound — по сети ничего не едет (протокол не тронут) */
  _updateBugBuzz() {
    const on = this.projectiles.some(p => WEAPONS[p.w] && WEAPONS[p.w].bug && p.st === 2);
    if (on === this._bugBuzzOn) return;
    this._bugBuzzOn = on;
    Sfx.bugBuzz(on);
  }

  /* Шуршание бегущей заводной мыши: как жужжание жука — читает массив
     снарядов (st=1 приходит наблюдателю снапшотом, поэтому луп звучит у
     обеих сторон MP и во всех режимах), вызывается из update() рядом с
     _updateBugBuzz — по сети ничего не едет (протокол не тронут).
     Жук исключён (w.bug — это жук, а не мышь); мышь свалилась с обрыва
     (стала st=0) — шуршание гаснет */
  _updateMouseRustle() {
    const on = this.projectiles.some(p => WEAPONS[p.w] && WEAPONS[p.w].runner && !WEAPONS[p.w].bug && p.st === 1);
    if (on === this._mouseRustleOn) return;
    this._mouseRustleOn = on;
    Sfx.mouseRustle(on);
  }

  /* Писк замедлителя мины: тик на каждую десятую отсчёта, чем ближе к
     детонации — тем выше тон. Идёт у ОБЕИХ сторон: симулятор тикает по
     своему fuseT, наблюдатель — по пришедшему снапшотом (20 Гц, округлён до
     0.1 — переходы десятых ловятся и там). Ключ — позиция мины (в отсчёте
     она стоит на месте); новый ключ (мина только что завелась) даёт первый
     пик — момент «начинает пикать». Сбрасывается в startMatch */
  _updateMineBeeps() {
    const prev = this._mineTickMap || {};
    const map = {};
    for (const p of this.projectiles) {
      if (!(p.fuseT > 0)) continue;
      // у динамита свой звук отсчёта — шипение фитиля (Sfx.hiss), а не писк
      if (WEAPONS[p.w] && WEAPONS[p.w].dynamite) continue;
      const key = (p.x | 0) + ':' + (p.y | 0);
      const tick = Math.ceil(p.fuseT * 10);
      if (prev[key] !== tick) Sfx.mineTick(tick);
      map[key] = tick;
    }
    this._mineTickMap = map;
  }

  updateSim(dt) {
    // ИИ: думает и движется, пока тикает aiT; по его истечении — выстрел
    if (this.mode === 'ai' && this.turnTeam === 1 && this.phase === 'aim') {
      this.aiThink(dt);
      this.aiT -= dt;
      if (this.aiT <= 0) this.aiShoot();
    }
    // таймер хода
    if (this.phase === 'aim') {
      this.timer -= dt;
      if (this.timer <= 0) { this.timer = 0; this.skipTurn(); }
    }
    // фаза припасов: самолёт и ящик живут своей жизнью (updatePlanes/updateCrates
    // крутятся всегда); ход начинается, когда ящик упал и выдержана пауза
    if (this.phase === 'supply') {
      this.supplyPhaseT += dt;
      if (this.supplyEndT > 0) {
        this.supplyEndT -= dt;
        if (this.supplyEndT <= 0) this.nextTurn(false);
      } else if (this.supplyPhaseT > 12) {
        this.nextTurn(false); // страховка: ящик почему-то не приземлился
      }
    }
    /* лазерная указка: точка едет за курсором с ограниченной скоростью и
       тянет котов в своём радиусе; когда точка погасла — ход уходит */
    if (this.phase === 'pointer' && this.pointer) {
      const pt = this.pointer;
      const pw = WEAPONS[pt.w];
      pt.t -= dt;
      const dx = pt.tx - pt.x, dy = pt.ty - pt.y;
      const d = Math.hypot(dx, dy);
      const step = pw.dotSpeed * dt;
      if (d > step) { pt.x += dx / d * step; pt.y += dy / d * step; }
      else { pt.x = pt.tx; pt.y = pt.ty; }
      for (const cat of this.cats) {
        if (!cat.alive) continue;
        const dd = dist(cat.x, cat.y, pt.x, pt.y);
        if (dd >= pw.dotR || dd < 10) continue;
        const k = 1 - (dd / pw.dotR) * 0.5;
        const a = Math.atan2(pt.y - cat.y, pt.x - cat.x);
        cat.vx += Math.cos(a) * pw.pull * k * dt;
        cat.vy += Math.sin(a) * pw.pull * k * dt * 0.4; // по вертикали слабее: коты едут по земле
      }
      if (pt.t <= 0) { this.pointer = null; this.passTurn(); }
    }
    /* «отход» тикает с самого выстрела (фаза flight): окно свободной ходьбы.
       Закрывается раньше срока при уроне по активному коту (damageCat) или
       его гибели; passTurn обнуляет. Ход передаётся в settle-блоке
       updateProjectiles: 0.85 с после затихания И истёкший отход. Бот тоже
       отходит: aiThink ведёт его к цели, обходя воду/обрывы (aiT не тикает —
       выстрела в этом ходу уже не будет) */
    if (this.phase === 'flight' && this.retreatT > 0 && this.pendingOver < 0) {
      if (this.mode === 'ai' && this.turnTeam === 1) this.aiThink(dt);
      const rc = this.activeCat();
      if (!rc || !rc.alive) this.retreatT = 0; // кот погиб в отходе — не держим ход
      else this.retreatT = Math.max(0, this.retreatT - dt);
    }
    // зарядка силы
    this.updateCharge(dt);
    this.applyCatControl(dt);
    this.updateCats(dt);
    this.updateSprays(dt);
    this.updateLavaBlobs(dt);
    this.updateLavas(dt);
    this.updatePlanes(dt);
    this.updateCrates(dt);
    this.updateProjectiles(dt);
    // конец матча после последнего взрыва
    if (this.pendingOver >= 0 && this.projectiles.length === 0) {
      this.overDelay += dt;
      if (this.overDelay > 1.1) this.endMatch(this.pendingOver);
    }
    // симулятор рассылает снапшоты 20 Гц (хост в свой ход, гость — в свой)
    if ((this.mode === 'host' || this.mode === 'guest') && Net.connected) {
      this.net.snapT -= dt;
      if (this.net.snapT <= 0) {
        this.net.snapT = 0.05;
        Net.send(this.buildSnapshot());
      }
    }
  }

  /* Пинг-понг силы 0..100 (используется и хостом, и гостем) */
  updateCharge(dt) {
    if (!this.aim.charging) return;
    this.aim.power += this.aim.chargeDir * CHARGE_SPEED * dt;
    if (this.aim.power >= 100) { this.aim.power = 100; this.aim.chargeDir = -1; }
    if (this.aim.power <= 0) { this.aim.power = 0; this.aim.chargeDir = 1; }
  }

  applyCatControl(dt) {
    if (this.state !== 'playing') return;
    // ходить можно в фазе прицела и в «отходе» (flight, пока окно открыто)
    if (this.phase !== 'aim' && !(this.phase === 'flight' && this.retreatT > 0)) return;
    const c = this.activeCat();
    if (!c || !c.alive) return;
    if (c.panic) { this.keyJump = false; this.net.guestJump = false; return; } // в панике кот не слушается
    let dir = 0, jump = false;
    const t = this.turnTeam;
    if (this.mode === 'ai') {
      if (t === 0) { dir = this.keyDir; jump = this.keyJump; }
      else { dir = this.aiDir; jump = this.aiJump; } // ИИ ходит сам (aiThink)
    }
    else if (this.mode === 'hotseat') { dir = this.keyDir; jump = this.keyJump; }
    else if (this.mode === 'guest') {
      // жетон у гостя — он симулирует свой ход, ввод локальный (без задержки сети)
      dir = this.keyDir; jump = this.keyJump;
    }
    else if (this.mode === 'host') {
      if (t === 0) { dir = this.keyDir; jump = this.keyJump; }
      else { dir = this.net.guestDir; jump = this.net.guestJump; } // guestDir — запасной путь (жетон вернулся хосту)
    }
    if (c.lockT > 0) { dir = 0; jump = false; }
    /* скользкое мыло: кот почти не слушается — слабая доводка к нажатию,
       а без нажатия скользит по инерции (трение на мыле тоже почти нулевое) */
    if (c.slipT > 0 && c.onGround) {
      if (dir !== 0) c.vx += (dir * WALK_SPEED - c.vx) * Math.min(1, 10 * SLIP_CONTROL_K * dt);
    } else {
      c.vx += (dir * WALK_SPEED - c.vx) * Math.min(1, (c.onGround ? 10 : 3) * dt);
    }
    if (dir !== 0) c.face = dir;
    // буфер нажатия + coyote time: на склоне кот часто «микро-в воздухе»,
    // и прежнее «if (jump && c.onGround)» съедало нажатие — прыжок срывался
    if (jump) c.jumpBufT = JUMP_BUF_T;
    if (c.jumpBufT > 0 && (c.onGround || c.coyoteT > 0)) {
      c.vy = JUMP_VY; c.onGround = false; c.coyoteT = 0; c.jumpBufT = 0;
      Sfx.meow(1.6, 0.13, 0.12); // короткий «мяу» при отрыве (был почти неслышен)
      this.pushEvent({ k: 'jump', team: c.team, idx: c.idx }); // наблюдателю тоже слышен прыжок противника
    }
    this.keyJump = false; this.net.guestJump = false; this.aiJump = false;
  }

  /* ---------- физика котов ---------- */

  updateCats(dt) {
    const drowned = []; // утонувшие в этом кадре коты — для объединённого тоста
    for (const c of this.cats) {
      /* «боль» затухает и у мёртвого кота: виньетка добивающего удара
         (и утонувшего) вспыхивает и плавно гаснет, а не висит вечно */
      c.hurtT = Math.max(0, c.hurtT - dt);
      c.slipT = Math.max(0, c.slipT - dt);       // мыло: скользкость тает
      c.slipCdT = Math.max(0, c.slipCdT - dt);   // кулдаун юза «Скользко!»
      if (!c.alive) continue;
      // паника от огурца: бежит прочь от точки, не думая о прыжках и воде
      if (c.panic) {
        c.vx = c.panic.dir * c.panic.spd;
        c.face = c.panic.dir;
        c.panic.t -= dt;
      }
      c.lockT = Math.max(0, c.lockT - dt);
      c.squashT = Math.max(0, c.squashT - dt);
      c.recoilT = Math.max(0, c.recoilT - dt);
      c.blinkT -= dt;
      if (c.blinkT <= 0) { c.blink = 0.13; c.blinkT = rand(2.5, 6); }
      c.blink = Math.max(0, c.blink - dt);
      c.tailT += dt * (2.2 + Math.abs(c.vx) * 0.012);

      /* яд ос («Осиное гнездо»): тикает уроном, пока не выветрится;
         авторство — на того, кто ужал (статистика и «MVP матча» работают
         как обычно). Тики тихие (quiet у damageCat): без звука и шерсти —
         только фиолетовые капли дадут ambient-картинку. Урон тика может
         добить кота — death/turn-логика вся внутри damageCat */
      if (c.poisonT > 0) {
        c.poisonT -= dt;
        c.poisonTick += dt;
        if (c.poisonIvl > 0 && c.poisonTick >= c.poisonIvl) {
          c.poisonTick -= c.poisonIvl;
          this.damageCat(c, c.poisonDmg, c.poisonBy, 'poison', c.poisonByIdx, true);
          if (!c.alive) continue;
        }
        if (Math.random() < dt * 5) {
          this.particles.push({
            kind: 'spark', x: c.x + rand(-9, 9), y: c.y - 4 + rand(-8, 8),
            vx: rand(-14, 14), vy: rand(12, 44),
            life: 0, max: rand(0.3, 0.6), size: rand(1.5, 2.6),
            color: pick(['#b78cff', '#8a5cf0', '#d3bcff']),
          });
        }
      }

      c.vy += GRAV * dt;
      if (c.vy > 1500) c.vy = 1500;

      // горизонталь + стенки + ступеньки
      const ox = c.x;
      let nx = c.x + c.vx * dt;
      const sdir = c.vx > 0 ? 1 : c.vx < 0 ? -1 : 0;
      if (sdir !== 0) {
        const wx = nx + sdir * (c.r + 2);
        if (this.terrain.isSolid(wx, c.y) || this.terrain.isSolid(wx, c.y - c.r * 0.6)) {
          const gy = this.terrain.groundY(wx, c.y - 26, 44);
          if (c.onGround && gy !== null && (c.y + c.r) - (gy - 1) <= 30) {
            c.y = gy - c.r - 1; //забрались на выступ
          } else { c.vx = 0; nx = c.x; }
        }
      }
      c.x = clamp(nx, c.r + 2, WORLD_W - c.r - 2);
      if (c.panic) {
        c.panic.left -= Math.abs(c.x - ox); // паника проходит по пробегу
        if (c.panic.left <= 0 || c.panic.t <= 0) c.panic = null;
      }

      // вертикаль
      let ny = c.y + c.vy * dt;
      const wasGround = c.onGround;
      c.onGround = false;
      if (c.vy >= 0) {
        const gy = this.terrain.groundY(c.x, ny + c.r - 8, 26 + c.vy * dt);
        if (gy !== null && gy <= ny + c.r + 2) {
          if (!wasGround && c.vy > 820) this.damageCat(c, Math.round((c.vy - 820) * 0.055), undefined, 'fall');
          // приземление с разгона — приседание (squash & stretch, визуал)
          if (!wasGround && c.vy > 300) c.squashT = 0.18;
          // вес приземления: облачко пыли из-под лап + глухой удар; чем выше
          // упал, тем гуще пыль и громче звук (событие 'land' — наблюдателю)
          if (!wasGround && c.vy > LAND_FX_VY) {
            this.spawnLandFx(c, c.vy);
            this.pushEvent({ k: 'land', team: c.team, idx: c.idx, v: Math.round(c.vy) });
          }
          ny = gy - c.r - 1;
          c.vy = 0; c.onGround = true;
          if (!wasGround) c.lockT = 0;
        } else if (wasGround && c.vy < 300) {
          // Прилипание к склону: кот был на земле и падает медленно —
          // примагнитиваем к поверхности. Без этого на крутых склонах кот
          // микро-подпрыгивает (посадка сбрасывает vy, удержать наклон не
          // выходит) и нажатия прыжка съедались воздухом
          const gy2 = this.terrain.groundY(c.x, ny + c.r, 18);
          if (gy2 !== null) { ny = gy2 - c.r - 1; c.vy = 0; c.onGround = true; }
        }
      } else if (this.terrain.isSolid(c.x, ny - c.r - 2)) {
        c.vy = 0; ny = c.y;
      }
      c.y = ny;

      // coyote time и буфер прыжка: убываем у всех котов, чтобы старый
      // буфер не переезжал на следующий ход
      c.coyoteT = c.onGround ? COYOTE_T : Math.max(0, c.coyoteT - dt);
      c.jumpBufT = Math.max(0, c.jumpBufT - dt);

      // трение о землю: гасит инерцию (откидка взрыва, перенос пузырём).
      // Вне фазы прицела vx кота никто не затухает — без трения его уводило
      // скольжением через весь уровень до самой стены. На мыле трение почти
      // нулевое: кот едет по инерции (и обнуление «тише 5» не действует)
      if (c.onGround && !(this.phase === 'aim' && this.activeCat() === c)) {
        const fr = c.slipT > 0 ? SLIDE_FRICTION * SLIP_FRICTION_K : SLIDE_FRICTION;
        c.vx *= Math.max(0, 1 - fr * dt);
        if (c.slipT <= 0 && Math.abs(c.vx) < 5) c.vx = 0;
      }

      /* скользкое мыло: кот наступил на скользкий пиксель рассыпанного
         слоя — теряет сцепление (slipCat обновляет slipT, пока стоит на
         плёнке; сойдёт с пикселя — ещё катится SLIP_T секунд по инерции).
         Проверка под лапами: форма слоя из seed — одинакова у обеих сторон */
      if (c.onGround && this.slipAt(c.x, c.y + c.r + 1)) this.slipCat(c);

      // пыль из-под лап: бегущий по земле кот слегка поднимает пыльцу —
      // мелочь для ощущения веса и скорости (чисто визуальная)
      if (c.onGround && Math.abs(c.vx) > 70 && !c.sleeping) {
        c.stepT -= dt;
        if (c.stepT <= 0) {
          c.stepT = c.slipT > 0 ? 0.08 : 0.16; // на мыле юз чаще — пена из-под лап
          this.particles.push({
            kind: 'puff', x: c.x - c.face * 7, y: c.y + c.r - 2,
            vx: -c.face * rand(14, 36), vy: rand(-26, -6),
            life: 0, max: rand(0.3, 0.5), size: rand(2.5, 4.5),
            color: c.slipT > 0 ? pick(SOAP_FOAM) : '#c9b28c', // на мыле — пена, а не пыль
          });
        }
      } else c.stepT = 0;

      // упал за карту
      if (c.y > WORLD_H + 80) {
        c.alive = false;
        this._countDeath(c.team, c.idx, 'fall'); // падение в бездну — тоже «падение»
        c.deathCause = 'fall'; // для значка и тултипа HUD (прощальной надписи на поле нет — кот уже за экраном)
        this.pushEvent({ k: 'die', team: c.team, idx: c.idx, c: 'fall' });
        this.checkWipe(c.team);
        this.endTurnOnSettle(c);
        continue;
      }
      // свалился в океан — хлыб и на дно
      if (c.alive && this._inWater(c.x, c.y + c.r * 0.5)) {
        c.alive = false; c.hp = 0;
        c.hurtT = HURT_T; // утонение тоже «боль»: виньетка вспыхнет у обеих сторон (наблюдателю об уроне скажет падение hp в снапшоте)
        c.deathCause = 'water'; // для значка и тултипа HUD (надпись «— утонул!» говорит причину сама)
        this.spawnDrownFx(c);
        Sfx.splash();
        this._countDeath(c.team, c.idx, 'water');
        this.pushEvent({ k: 'die', team: c.team, idx: c.idx, water: true, x: c.x | 0, c: 'water' });
        drowned.push(c); // тост «уходят под воду» одной строкой за кадр
        this.checkWipe(c.team);
        this.endTurnOnSettle(c);
      }
    }
    if (drowned.length) this.toast(this._drownToastText(drowned));
  }

  checkWipe(team) {
    if (this.pendingOver < 0 && !this.cats.some(c => c.team === team && c.alive)) {
      this.pendingOver = 1 - team;
    }
  }

  /* ---------- снаряды ---------- */

  /* «хвост кометы»: быстро летящие снаряды (бомбы авиаудара, ракеты базуки,
     рыба, кластерные рыбки — и брошенная, и осколки после дробления) тянут
     по траектории затухающие светящиеся точки; режимный полёт супер-жука
     (st=2) — зелёный: жук несётся 520 px/с и маневрирует, шлейф делает
     траекторию читаемой. Падающие сгустки лавы — огненный хвост: его виден
     только бросающему (падающие сгустки по сети не едут, у наблюдателя
     массив пуст — цикл просто ничего не делает).
     Точки — чисто локальный визуал: симулятор спавнит их из физики,
     наблюдатель — из экстраполированных снапшотом позиций; каждая сторона
     рисует свой хвост, по сети ничего не едет (протокол не тронут) */
  _spawnCometTrails(dt) {
    if (this.particles.length > 380) return; // запас под частицы взрывов
    for (const p of this.projectiles) {
      const w = WEAPONS[p.w];
      /* только летящие: брошенные (st=0) и режимный полёт жука (st=2);
         лежащие мины/огурцы, поля, бегуны и пули — мимо */
      if (p.kind === 'bullet' || (p.st && !(p.st === 2 && w.bug))) continue;
      // кластерные — и родитель, и осколки: флаг small в снапшот не едет,
      // поэтому условие по оружию — хвост одинаков у обеих сторон MP;
      // метеорит «Котаклизма» тянет огненный хвост (виден обеим сторонам:
      // kind пересобирается наблюдателем из таблицы)
      const isTrail = p.kind === 'bomb' || w.bazooka || w.key === 'fish' || w.cluster || w.meteor || w.boomerang || (p.st === 2 && w.bug);
      if (!isTrail) continue;
      if (Math.hypot(p.vx, p.vy) < TRAIL_SPEED) continue;
      // вероятностный спавн без состояния: массив снарядов наблюдатель
      // пересобирает снапшотом, свой счётчик в объекте снаряда хранить нельзя
      if (Math.random() >= dt * TRAIL_RATE) continue;
      const color = p.kind === 'bomb' ? '#cdd3de' : (w.bazooka ? '#ffb054' : (w.boomerang ? '#ffcf6e' : (w.bug ? '#7fdd66' : (w.cluster ? '#4fe8c5' : (w.meteor ? '#ff9d3c' : (w.hive ? '#ffd76a' : '#9fd4ff'))))));
      this.particles.push({
        kind: 'trail', x: p.x + rand(-2, 2), y: p.y + rand(-2, 2),
        vx: p.vx * 0.1 + rand(-9, 9), vy: p.vy * 0.1 + rand(-9, 9),
        life: 0, max: rand(0.26, 0.44), size: rand(2.2, 4.2), color,
      });
    }
    for (const b of this.lavaBlobs) { // огненный хвост падающего сгустка лавы
      if (b.vy < TRAIL_SPEED) continue; // только когда сгусток реально летит
      if (Math.random() >= dt * TRAIL_RATE) continue;
      this.particles.push({
        kind: 'trail', x: b.x + rand(-3, 3), y: b.y + rand(-2, 2),
        vx: rand(-9, 9), vy: b.vy * 0.1 + rand(-9, 9),
        life: 0, max: rand(0.26, 0.44), size: rand(2.4, 4.4), color: '#ff7a33',
      });
    }
  }

  updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      const w = WEAPONS[p.w];
      p.t += dt;
      let dead = false, stop = false;

      /* мышь бежит по земле: обходит выступы, разворачивается у стен,
         взрывается от таймера или касания кота */
      if (w.runner && p.st === 1) {
        p.x += p.vx * dt;
        if (p.x < 10) { p.x = 10; p.face = 1; p.vx = 170; }          // дошёл до края — развернулся
        else if (p.x > WORLD_W - 10) { p.x = WORLD_W - 10; p.face = -1; p.vx = -170; }
        const ahead = p.x + p.face * 12;
        if (this.terrain.isSolid(ahead, p.y - 4)) {
          // ищем верх препятствия: ступенька забирается, стена — разворот
          let top = p.y - 4;
          while (top > p.y - 220 && this.terrain.isSolid(ahead, top)) top--;
          const step = top + 1;
          if (p.y - step <= 34) p.y = step - 5;             // забралась на ступеньку
          else { p.face = -p.face; p.vx = p.face * 170; }    // около-вертикальная стена — бежит назад
        }
        const gy2 = this.terrain.groundY(p.x, p.y - 4, 46);
        if (gy2 === null || gy2 - p.y > 44) p.st = 0; // свалилась с обрыва
        else p.y = gy2 - 5;
        // по дороге подбирает ящики припасов — везёт заряд хозяину
        // (жук таскает так же, как мышь); ящик-мимик детонирует бегуна
        let mimicTrap = false;
        for (let ci = this.crates.length - 1; ci >= 0; ci--) {
          const cr = this.crates[ci];
          if (cr.landed && dist(p.x, p.y, cr.x, cr.y) < 30) {
            this.crates.splice(ci, 1);
            if (cr.mimic) mimicTrap = true;
            else this.mouseTakeCrate(p, cr);
          }
        }
        let boom = false;
        for (const c of this.cats) {
          if (c.alive && dist(p.x, p.y, c.x, c.y) < c.r + 10) { boom = true; break; }
        }
        p.fuse -= dt;
        if (p.fuse <= 0) boom = true;
        if (mimicTrap) {
          const nm = WEAPONS[p.w].bug ? 'супер-жук' : 'заводная мышь';
          this.toast('Ящик-мимик детонировал: ' + nm + '!');
          this.pushEvent({ k: 'mimicTrap', x: p.x | 0, y: p.y | 0, nm });
          boom = true;
        }
        if (boom) { this.explode(p.x, p.y, w, undefined, p.owner, p.ownerIdx); dead = true; }
        if (dead) this.projectiles.splice(i, 1);
        continue;
      }

      /* супер-жук в полёте: постоянная скорость по курсу, A/D поворачивают;
         взрывается о землю/воду или когда кончится фьюз (от броска) */
      if (w.bug && p.st === 2) {
        const fw = w.fly;
        let steer = 0;
        if (this.mode === 'host') steer = p.owner === 0 ? this.bugSteer : this.net.guestDir;
        else if (this.mode === 'ai') steer = p.owner === 0 ? this.bugSteer : 0;
        else steer = this.bugSteer; // hotseat: клавиши текущей стороны
        p.ang += steer * fw.turn * dt;
        p.vx = Math.cos(p.ang) * fw.speed;
        p.vy = Math.sin(p.ang) * fw.speed;
        const steps = clamp(Math.ceil(fw.speed * dt / 7), 1, 26);
        const sdt = dt / steps;
        let boom = false, oob = false, mimicTrap = false;
        for (let s = 0; s < steps && !boom && !oob; s++) {
          p.x += p.vx * sdt; p.y += p.vy * sdt;
          // летящий жук, как бегущий, подбирает ящики припасов по пути;
          // ящик-мимик детонирует жука
          for (let ci = this.crates.length - 1; ci >= 0; ci--) {
            const cr = this.crates[ci];
            if (cr.landed && dist(p.x, p.y, cr.x, cr.y) < 30) {
              this.crates.splice(ci, 1);
              if (cr.mimic) { mimicTrap = true; boom = true; } // взрыв прямо на месте касания
              else this.mouseTakeCrate(p, cr);
            }
          }
          if (this.terrain.isSolid(p.x, p.y)) boom = true;
          else if (p.y > OCEAN_Y + 6 && this._inWater(p.x, p.y)) boom = true;
          else if (p.x < -60 || p.x > WORLD_W + 60 || p.y < -260 || p.y > WORLD_H + 60) oob = true;
        }
        p.fuse -= dt;
        if (p.fuse <= 0) boom = true;
        if (mimicTrap) {
          this.toast('Ящик-мимик детонировал: супер-жук!');
          this.pushEvent({ k: 'mimicTrap', x: p.x | 0, y: p.y | 0, nm: 'супер-жук' });
          boom = true;
        }
        if (boom) { this.explode(p.x, p.y, w, undefined, p.owner, p.ownerIdx); dead = true; }
        else if (oob) { // улетел за мир — пропал без взрыва
          this.spawnParticles('puff', clamp(p.x, 0, WORLD_W), clamp(p.y, 0, WORLD_H), 4);
          dead = true;
        }
        if (dead) this.projectiles.splice(i, 1);
        continue;
      }

      /* Динамит горит: отсчёт fuseT (цифры в десятых над шашкой — поле едет
         снапшотом, наблюдатель видит те же цифры), фитиль шипит и сгорает
         (визуал — render.drawDynamite); на нуле — ВЗРЫВ. Шашка держит ход
         (живой снаряд — в исключениях _liveShots её нет), чужой взрыв рядом
         детонирует её досрочно (цепная в explode). Волной НЕ откидывается
         (воткнута в землю) и не стареет в passTurn — взрывается всегда своим
         таймером */
      if (w.dynamite && p.st === 2) {
        p.fuseT -= dt;
        if (p.fuseT <= 0) {
          /* шашку убираем из массива ДО взрыва (защита от цепей — как у ящиков
             в explode): иначе цепная петля внутри explode найдёт ту же шашку
             и детонирует её второй раз */
          this.projectiles.splice(i, 1);
          this.explode(p.x, p.y, w, undefined, p.owner, p.ownerIdx);
        }
        continue;
      }

      /* мина лежит и ждёт ЛЮБОГО кота рядом; вошедший в зону заводит
         замедлитель: случайный отсчёт MINE_FUSE_MIN..MAX секунд (пиканье +
         обратный отсчёт в десятых над миной), затем взрыв. Ход завершается
         ТОЛЬКО если взрыв задел активного кота — успел убежать целым, ход жив */
      if (w.mine && p.st === 2) {
        if (p.grace > 0) p.grace -= dt;
        if (p.fuseT > 0) {
          p.fuseT -= dt;
          if (p.fuseT <= 0) {
            const act = this.activeCat();
            const hp0 = act ? act.hp : -1;
            this.explode(p.x, p.y, w, undefined, p.owner, p.ownerIdx);
            dead = true;
            const act2 = this.activeCat();
            if (act2 && (act2.hp < hp0 || !act2.alive)) this.endTurnAfterMine();
          }
        } else if (!(p.grace > 0)) {
          /* !> вместо <=: grace в снапшоты НЕ едет — у мины, прилетевшей
             снапшотом, поля нет, и undefined <= 0 — false (мина была бы
             бездейственна на машине-получателе весь ход). Нет grace — значит,
             он истёк: передозащита коротка (0.4 с) и спасает бросившего
             только на его же машине — там grace и так на месте */
          for (const c of this.cats) {
            if (c.alive && dist(p.x, p.y, c.x, c.y) < w.triggerR) { p.fuseT = rand(MINE_FUSE_MIN, MINE_FUSE_MAX); break; }
          }
        }
        if (dead) this.projectiles.splice(i, 1);
        continue;
      }

      /* огурец лежит и пугает ЛЮБОГО кота в зоне: кот убегает в панике,
         огурец исчезает (fuse здесь же живёт как счётчик оставшихся ходов) */
      if (w.cuke && p.st === 2) {
        if (p.grace > 0) p.grace -= dt;
        else {
          for (const c of this.cats) {
            if (c.alive && dist(p.x, p.y, c.x, c.y) < w.zone) { this.scareCat(c, p, w); dead = true; break; }
          }
        }
        if (dead) this.projectiles.splice(i, 1);
        continue;
      }

      /* пружина лежит и подбрасывает ЛЮБОГО кота, наступившего в зону:
         все коты зоны летят вверх и в сторону от центра, пружина исчезает
         (fuse здесь же живёт как счётчик оставшихся ходов — стареет
         в passTurn, как у огурца) */
      if (w.spring && p.st === 2) {
        if (p.grace > 0) p.grace -= dt;
        else {
          let hit = false;
          for (const c of this.cats) {
            if (c.alive && dist(p.x, p.y, c.x, c.y) < w.triggerR) { hit = true; break; }
          }
          if (hit) { this.triggerSpringAt(p.x, p.y, w); dead = true; }
        }
        if (dead) this.projectiles.splice(i, 1);
        continue;
      }

      /* поле: мятный шарик тянет, пузырь распихивает, чёрная дыра засасывает */
      if (w.field && p.st === 3) {
        for (const c of this.cats) {
          if (!c.alive) continue;
          const d = dist(p.x, p.y, c.x, c.y);
          if (d > w.fieldR) continue;
          const k = 1 - (d / w.fieldR) * 0.5;
          if (w.field === 'pull' || w.field === 'suck') {
            const a = Math.atan2(p.y - c.y, p.x - c.x);
            const s = w.field === 'suck' ? 2300 : 1500;
            c.vx += Math.cos(a) * s * k * dt;
            c.vy += Math.sin(a) * s * k * dt * (w.field === 'suck' ? 0.8 : 1);
            if (d > 26) c.onGround = false;
            // вихрь: с кота, которого тянет, слетаются фиолетовые искры
            if (w.field === 'suck' && Math.random() < dt * 12) {
              this.particles.push({
                kind: 'spark', x: c.x + rand(-8, 8), y: c.y + rand(-8, 8),
                vx: Math.cos(a) * rand(140, 300), vy: Math.sin(a) * rand(140, 300),
                life: 0, max: rand(0.2, 0.4), size: rand(1.5, 3),
                color: pick(['#b78cff', '#8a5cf0', '#e0ccff']),
              });
            }
          } else {
            /* пузырь: радиально расталкивает котов от центра, без урона.
               При активации — ударный импульс (вчеловечески: трение и
               лерп управления гасят одну лишь силу, кот «прилипает» к
               земле), дальше поле до распирает слабым толчком. В самом
               центре угол берём случайный */
            if (!p.kicked) {
              p.kicked = true;
              for (const c2 of this.cats) {
                if (!c2.alive) continue;
                const d2 = dist(p.x, p.y, c2.x, c2.y);
                if (d2 > w.fieldR) continue;
                const k2 = 1 - (d2 / w.fieldR) * 0.5;
                const a2 = d2 < 1 ? rand(TAU) : Math.atan2(c2.y - p.y, c2.x - p.x);
                c2.vx += Math.cos(a2) * 420 * k2;
                c2.vy += Math.sin(a2) * 300 * k2 - 240 * k2;
                c2.onGround = false;
              }
            }
            const a = d < 1 ? rand(TAU) : Math.atan2(c.y - p.y, c.x - p.x);
            c.vx += Math.cos(a) * 1400 * k * dt;
            c.vy += Math.sin(a) * 900 * k * dt - 130 * k * dt;
            if (d > 20) c.onGround = false;
          }
        }
        /* чёрная дыра тащит к центру и ящики припасов (считает только
           симулятор; гостю позиции едут снапшотом) */
        if (w.field === 'suck') {
          for (const cr of this.crates) {
            if (!cr.landed) continue;
            const d = dist(p.x, p.y, cr.x, cr.y);
            if (d > w.fieldR || d < 24) continue;
            const a = Math.atan2(p.y - cr.y, p.x - cr.x);
            cr.x += Math.cos(a) * 70 * dt;
            cr.y += Math.sin(a) * 70 * dt;
            cr.tx = cr.x; cr.ty = cr.y;
          }
        }
        if (((this.time * 20) | 0) % 3 === 0) this.spawnParticles('puff', p.x + rand(-24, 24), p.y + rand(-24, 24), 1);
        p.fuse -= dt;
        if (p.fuse <= 0) {
          Sfx.holeHum(false);
          if (w.dmg > 0) this.explode(p.x, p.y, w, undefined, p.owner, p.ownerIdx);
          else { this.spawnParticles('puff', p.x, p.y, 12); Sfx.splash(); }
          dead = true;
        }
        if (dead) this.projectiles.splice(i, 1);
        continue;
      }

      /* оса из «Осиного гнезда» (st=4): самонаведение на ближайшего живого
         врага с ограниченной скоростью поворота — укрытия, стены и манёвр
         работают против осы; жалит при касании (урон + яд) и гибнет; о грунт
         врезается без взрыва, в воде тонет, по истечении жизни (fuse)
         рассыпается. Стадии снаряда: 0 — летит гнездо, 4 — оса. Наблюдатель
         различает осу по st в снапшоте (kind у обеих — тот же 'nest') */
      if (w.hive && p.st === 4) {
        const hv = w.hive;
        p.fuse -= dt;
        // цель — ближайший живой враг (owner -1 — ящик: любой живой кот)
        let tgt = null, bd = Infinity;
        for (const c of this.cats) {
          if (!c.alive || c.team === p.owner) continue;
          const d2 = dist(p.x, p.y, c.x, c.y);
          if (d2 < bd) { bd = d2; tgt = c; }
        }
        let ang = Math.atan2(p.vy || 0, p.vx || 1);
        if (tgt) {
          let da = Math.atan2(tgt.y - p.y, tgt.x - p.x) - ang;
          while (da > Math.PI) da -= TAU;
          while (da < -Math.PI) da += TAU;
          const mt = hv.turn * dt; // ограниченный поворот: цель обвести можно
          ang += clamp(da, -mt, mt);
        }
        p.vx = Math.cos(ang) * hv.speed;
        p.vy = Math.sin(ang) * hv.speed;
        const steps = clamp(Math.ceil(hv.speed * dt / 7), 1, 26);
        const sdt = dt / steps;
        let splashed = false;
        for (let s = 0; s < steps && !dead; s++) {
          p.x += p.vx * sdt; p.y += p.vy * sdt;
          for (const c of this.cats) {
            if (c.alive && dist(p.x, p.y, c.x, c.y) < c.r + 5) {
              /* жало: урон с авторством на стрелявшего и его кота + яд
                 (обновляет длительность и авторство, если уже отравлен)
                 + лёгкий толчок по направлению полёта осы */
              this.damageCat(c, hv.dmg, p.owner, 'poison', p.ownerIdx);
              if (c.alive) {
                c.poisonT = Math.max(c.poisonT, hv.poisonT);
                c.poisonTick = 0;
                c.poisonBy = p.owner; c.poisonByIdx = p.ownerIdx;
                c.poisonIvl = hv.poisonTick; c.poisonDmg = hv.poisonDmg;
                const ka = Math.atan2(p.vy, p.vx);
                c.vx += Math.cos(ka) * 110;
                c.vy += Math.sin(ka) * 50 - 30;
              }
              dead = true; break;
            }
          }
          if (dead) break;
          if (this.terrain.isSolid(p.x, p.y)) { dead = true; break; }
          if (p.y > OCEAN_Y + 6 && this._inWater(p.x, p.y)) { splashed = true; dead = true; break; }
        }
        if (dead || p.fuse <= 0 || p.x < -60 || p.x > WORLD_W + 60 || p.y < -260 || p.y > WORLD_H + 60) {
          if (splashed) { // утонула: всплеск виден обеим сторонам (как у снарядов)
            this.spawnWaterSplashFx(p.x, OCEAN_Y + 4);
            Sfx.splash();
            this.pushEvent({ k: 'splash', x: p.x | 0 });
          } else {
            this.spawnParticles('puff', clamp(p.x, 0, WORLD_W), clamp(p.y, 0, WORLD_H), 3);
          }
          this.projectiles.splice(i, 1);
        }
        continue;
      }

      /* РЫБНЫЙ БОМЕРАНГ (st=0 — всё время полёта): плечо «туда» — обычная
         баллистика (ветер/гравитация из таблицы — подсказка прицела точна),
         в апогее (vy >= 0, но не раньше 0.25 с) разворачивается: плечо
         «обратно» — самонаведение на бросающего без гравитации (ускорение
         pull, скорость не выше speed). Попадание в кота — урон + откидка
         (boomerangHit: БЕЗ взрыва и кратера); о грунт — puff; в воду —
         всплеск; до лап бросающего — ЛОВЛЯ («Поймал!», бросивший цел:
         catchR больше хитбокса c.r + 8, и проверка ловли идёт раньше).
         Флаг фазы p.ret — локальный симулятора: после пересборки снапшотом
         (передача жетона/сторож хоста) фаза восстанавливается тем же
         условием, так что бумеранг развернётся и на машине-получателе.
         Ящики припасов игнорирует (как осы): бумеранг — не взрывчка */
      if (w.boomerang && p.st === 0) {
        const bw = w.boomerang;
        const th = this.catAt(p.owner, p.ownerIdx); // бросающий = цель обратного плеча
        if (!p.ret && p.t > 0.25 && p.vy >= 0) p.ret = true;
        const bsteps = clamp(Math.ceil(Math.hypot(p.vx, p.vy) * dt / 7), 1, 26);
        const bdt = dt / bsteps;
        let gone = false, splash = false, caught = false, hitCat = false;
        for (let s = 0; s < bsteps && !gone; s++) {
          if (p.ret && th && th.alive) {
            // обратное плечо: доводим бросившего с ограниченной скоростью
            const d = dist(p.x, p.y, th.x, th.y);
            if (d < bw.catchR) { caught = true; break; }
            const a = Math.atan2(th.y - p.y, th.x - p.x);
            p.vx += Math.cos(a) * bw.pull * bdt;
            p.vy += Math.sin(a) * bw.pull * bdt;
            const sp = Math.hypot(p.vx, p.vy);
            if (sp > bw.speed) { p.vx *= bw.speed / sp; p.vy *= bw.speed / sp; }
          } else if (!p.ret) {
            // плечо «туда»: обычная баллистика (ветер + гравитация)
            p.vx += this.wind * 30 * w.wind * bdt;
            p.vy += GRAV * w.grav * bdt;
          }
          // else: бросающего уже нет — бумеранг летит прямо (сил нет)
          p.x += p.vx * bdt;
          p.y += p.vy * bdt;
          for (const c of this.cats) {
            if (c.alive && dist(p.x, p.y, c.x, c.y) < c.r + 8) {
              this.boomerangHit(c, p, w);
              gone = true; hitCat = true;
              break;
            }
          }
          if (gone) break;
          if (this.terrain.isSolid(p.x, p.y)) { gone = true; break; }
          if (p.y > OCEAN_Y + 6 && this._inWater(p.x, p.y)) { splash = true; gone = true; break; }
        }
        if (caught) {
          // пойман в лапы: puff, «Поймал!» и мягкий хлоп — бросивший цел
          this.spawnParticles('puff', p.x, p.y, 5);
          if (th) this.addFloater(th.x, th.y - 40, 'Поймал!', '#ffd76e');
          Sfx.boomerangCatch();
          this.pushEvent({ k: 'boomerang', x: p.x | 0, y: p.y | 0, team: p.owner, idx: p.ownerIdx });
          this.projectiles.splice(i, 1);
          continue;
        }
        if (splash) {
          this.spawnWaterSplashFx(p.x, OCEAN_Y + 4);
          Sfx.splash();
          this.pushEvent({ k: 'splash', x: p.x | 0 });
          this.projectiles.splice(i, 1);
          continue;
        }
        // врезался в грунт (не в кота) — облачко пыли; за мир/по лимиту — тихо
        if (gone && !hitCat && p.x > -60 && p.x < WORLD_W + 60 && p.y > -260 && p.y < WORLD_H + 60) {
          this.spawnParticles('puff', clamp(p.x, 0, WORLD_W), clamp(p.y, 0, WORLD_H), 3);
        }
        if (gone || p.t > bw.life || p.x < -500 || p.x > WORLD_W + 500 || p.y > WORLD_H + 300 || p.y < -260) {
          this.projectiles.splice(i, 1);
        }
        continue;
      }

      /* СНЕЖНЫЙ КОМ (st=0 — всё время живой снаряд): летит баллистикой
         (ветер/гравитация из таблицы — подсказка прицела точна), коснувшись
         земли — КАТИТСЯ: следует рельефу, с горы разгоняется (ускорение от
         перепада высот), на равнине тормозит трением, с обрыва срывается и
         снова летит. Чем дольше живёт (fuse тикает с броска), тем БОЛЬШЕ ком
         (snowRadius — из fuse: размер одинаков у обеих сторон MP без новых
         полей). Стена распыляет ком, в воду тает (всплеск), остановился —
         осыпается, fuse = 0 — тает («Растаял…»). Кот на пути — «шлепок»
         (snowHit: урон и откидка по размеру, БЕЗ взрыва и кратера); ком не
         разбирает — бьёт и своих. Ящики припасов игнорирует (как осы/
         бумеранг): ком — не взрывчка. Флаг катания p.rollT — локальный
         симулятора: после пересборки снапшотом (жетон/сторож хоста) ком
         лежит на земле, и проверка касания в подшаге сновакатывает его за
         один подшаг (размер от fuse не теряется) */
      if (w.snow && p.st === 0) {
        const sn = w.snow;
        p.fuse -= dt;
        if (p.rollT > 0) p.rollT += dt;
        const melted = p.fuse <= 0; // истёк срок — тает на месте (не катается)
        let r = snowRadius(p, sn);
        const ssteps = clamp(Math.ceil(Math.hypot(p.vx, p.vy) * dt / 7), 1, 26);
        const sdt = dt / ssteps;
        let gone = false, splashed = false, hitC = null, oob = false;
        for (let s = 0; s < ssteps && !gone && !melted; s++) {
          r = snowRadius(p, sn);
          if (p.rollT > 0) {
            /* катание: ускорение с уклона + трение; бугор — заезжает,
               стена — распыляется. Уклон: перепад высот впереди/позади;
               знак с учётом направления (dir), иначе на левом склоне
               ком тормозил бы «в горку» */
            const dir = p.vx >= 0 ? 1 : -1;
            const gb = this.terrain.groundY(p.x - dir * 10, p.y - r - 14, 64);
            const ga = this.terrain.groundY(p.x + dir * 10, p.y - r - 14, 64);
            if (gb !== null && ga !== null) p.vx += ((ga - gb) / 20) * sn.acc * sdt * dir;
            const fr = sn.fric * sdt;
            if (Math.abs(p.vx) <= fr) p.vx = 0; else p.vx -= Math.sign(p.vx) * fr;
            if (p.vx > sn.max) p.vx = sn.max; else if (p.vx < -sn.max) p.vx = -sn.max;
            // стена впереди: невысокий бугор ком перекатывает, высокую стену — нет
            const ahead = p.x + dir * (r + 3);
            if (this.terrain.isSolid(ahead, p.y - 3)) {
              let top = p.y - 3;
              while (top > p.y - 3 - 220 && this.terrain.isSolid(ahead, top)) top--;
              const rise = (p.y - 3) - (top + 1);
              if (rise <= r + 12) p.y = top + 1 - r;  // заехал на бугор
              else { gone = true; break; }             // стена — ХЛОП!
            }
            p.x += p.vx * sdt;
            p.vy = 0;
            // прижать к земле или сорваться с обрыва
            const gy = this.terrain.groundY(p.x, p.y - r - 26, 96);
            if (gy === null || gy - p.y > 48) p.rollT = 0; // обрыв — снова летит
            else p.y = gy - r;
          } else {
            /* полёт: гравитация + ветер (общая баллистика) */
            p.vx += this.wind * 30 * w.wind * sdt;
            p.vy += GRAV * w.grav * sdt;
            p.x += p.vx * sdt;
            p.y += p.vy * sdt;
            if (this.terrain.isSolid(p.x, p.y)) { gone = true; break; } // врезался в стену
            if (this.terrain.isSolid(p.x, p.y + r * 0.7)) {
              // коснулся земли — покатился
              p.rollT = 0.001;
              const gy = this.terrain.groundY(p.x, p.y - r - 26, 96);
              if (gy !== null) p.y = gy - r;
              this.spawnParticles('puff', p.x, p.y + r * 0.5, 3, SNOW_FX);
              Sfx.bounce();
            }
          }
          // кот на пути — «шлепок» (и в полёте, и в катении)
          for (const c of this.cats) {
            if (c.alive && dist(p.x, p.y, c.x, c.y) < c.r + r * 0.8) { hitC = c; break; }
          }
          if (hitC) break;
          if (p.y > OCEAN_Y + 6 && this._inWater(p.x, p.y)) { splashed = true; break; }
          if (p.x < -60 || p.x > WORLD_W + 60 || p.y < -260 || p.y > WORLD_H + 60) { oob = true; break; }
        }
        // раскатался и остановился — осыпается (не сразу: маленький люфт 0.35 с)
        if (!gone && !melted && p.rollT > 0.35 && Math.abs(p.vx) < 20) gone = true;
        const cx = clamp(p.x, 0, WORLD_W), cy = clamp(p.y, 0, WORLD_H);
        // попадание в кота ПЕРВЫМ: тающий ком (fuse ≤ 0 в этом же кадре)
        // всё равно шлёпнуть успевает — clamp в snowHit даст полный урон
        if (hitC) { this.snowHit(hitC, p, w); this.projectiles.splice(i, 1); continue; }
        if (melted) { // растаял: снежный пух, «Растаял…» и мягкий «пх»
          this.spawnParticles('puff', cx, cy, 6, SNOW_FX);
          this.addFloater(cx, cy - 26, 'Растаял…', '#cfe6ff');
          Sfx.snowSplat();
          this.pushEvent({ k: 'splat', x: cx | 0, y: cy | 0, r: Math.round(sn.r1), melt: 1 });
          this.projectiles.splice(i, 1);
          continue;
        }
        if (splashed) { // в океане растаял без следа: всплеск виден обеим сторонам
          this.spawnWaterSplashFx(p.x, OCEAN_Y + 4);
          Sfx.splash();
          this.pushEvent({ k: 'splash', x: p.x | 0 });
          this.projectiles.splice(i, 1);
          continue;
        }
        if (oob) { this.projectiles.splice(i, 1); continue; } // улетел за мир — тихо
        if (gone) { // распылился о стену/остановился: белый пух и тихий «пх»
          this.spawnParticles('puff', cx, cy, 6, SNOW_FX);
          Sfx.snowSplat();
          this.pushEvent({ k: 'splat', x: cx | 0, y: cy | 0, r: Math.round(r) });
          this.projectiles.splice(i, 1);
          continue;
        }
        continue; // ещё катится/летит — ждём следующего кадра
      }

      /* пуля пулемёта */
      if (p.kind === 'bullet') {
        p.vy += GRAV * w.burst.grav * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt;
        let hit = p.life <= 0;
        for (const c of this.cats) {
          if (c.alive && dist(p.x, p.y, c.x, c.y) < c.r + 3) {
            this.damageCat(c, w.burst.dmg, p.owner, undefined, p.ownerIdx);
            c.vx += Math.sign(p.vx) * 130; c.vy -= 50;
            hit = true; break;
          }
        }
        if (!hit && this.terrain.isSolid(p.x, p.y)) {
          const fl = this.terrain.explode(p.x, p.y, 7);   // пули понемногу косят землю
          this._floodFx(fl, p.x, p.y);
          this.net.pendingOps.push([p.x | 0, p.y | 0, 7, 1]);
          this.spawnParticles('dirt', p.x, p.y, 3);
          hit = true;
        }
        if (hit) this.projectiles.splice(i, 1);
        continue;
      }

      /* общий фьюз (клубок) */
      if (w.fuse > 0 && p.fuse > 0) {
        p.fuse -= dt;
        if (p.fuse <= 0) { this.explode(p.x, p.y, w, undefined, p.owner, p.ownerIdx); this.projectiles.splice(i, 1); continue; }
      }

      const speed = Math.hypot(p.vx, p.vy);
      const steps = clamp(Math.ceil(speed * dt / 7), 1, 26);
      const sdt = dt / steps;
      for (let s = 0; s < steps && !dead && !stop; s++) {
        const isBomb = p.kind === 'bomb'; // бомбы падают, даже если у «оружия» grav=0
        p.vx += this.wind * 30 * (isBomb ? 0.3 : w.wind) * sdt;
        p.vy += GRAV * (isBomb ? 1 : w.grav) * sdt;
        const nx = p.x + p.vx * sdt;
        const ny = p.y + p.vy * sdt;
        // попадание в кота
        for (const c of this.cats) {
          if (c.alive && dist(nx, ny, c.x, c.y) < c.r + 8) {
            if (w.field && !p.st) { this.armField(p, w); stop = true; }
            else if (w.cuke) { this.scareCat(c, p, w); dead = true; } // кот снёс огурец в полёте — тот же испуг
            else {
              /* прямое попадание: центр взрыва САНАП в центр кота. Иначе он
                 остаётся на хитбоксе и притом на прежней позиции подшага
                 (до обновления p.x/p.y) — на ~c.r+8..+7 px от центра, и с
                 резким falloff «прямое» попадание считалось бы как t≈0.4
                 (базука: 19 вместо 50) */
              p.x = c.x; p.y = c.y;
              this.impactProjectile(p, c);
              dead = true;
            }
            break;
          }
        }
        if (dead || stop) break;
        // ящик припасов: прямое попадание детонирует содержимое
        let crateHit = -1;
        for (let ci = 0; ci < this.crates.length; ci++) {
          if (dist(nx, ny, this.crates[ci].x, this.crates[ci].y) < 26) { crateHit = ci; break; }
        }
        if (crateHit >= 0) { this.crateBoom(crateHit); dead = true; break; }
        if (w.bounce > 0) {
          let bounced = false;
          if (this.terrain.isSolid(nx, p.y)) { p.x = nx; p.vx = -p.vx * w.bounce; p.vy *= 0.92; bounced = true; }
          else p.x = nx;
          if (this.terrain.isSolid(p.x, ny)) {
            p.y = ny; p.vy = -p.vy * w.bounce; p.vx *= 0.92;
            if (Math.abs(p.vy) < 80) p.vy = 0;
            bounced = true;
          } else p.y = ny;
          if (bounced && speed > 120) { Sfx.bounce(); this.spawnParticles('puff', p.x, p.y, 2); }
          if (p.vy === 0 && this.terrain.isSolid(p.x, p.y + 8)) p.vx *= Math.max(0, 1 - 2.2 * sdt);
          // отскакал(а) пару раз и затихло — мина (огурец или пружина) ложится на землю
          if ((w.mine || w.cuke || w.spring) && !p.st && p.vy === 0 && this.terrain.isSolid(p.x, p.y + 8) && Math.abs(p.vx) < 150) {
            this.armMine(p, w); stop = true;
          }
        } else {
          const hitGround = this.terrain.isSolid(nx, ny) || this.terrain.isSolid(nx, p.y) || this.terrain.isSolid(p.x, ny);
          if (hitGround) {
            if (w.runner && !p.st) { this.armRunner(p, w); stop = true; }
            else if (w.field && !p.st) { this.armField(p, w); stop = true; }
            else { this.impactProjectile(p, null); dead = true; }
          } else { p.x = nx; p.y = ny; }
        }
      }
      if (dead) { this.projectiles.splice(i, 1); continue; }
      // хлюп в океан: снаряд гибнет в воде (без взрыва) — море голодное
      if (p.y > OCEAN_Y + 6 && !stop && this._inWater(p.x, p.y)) {
        this.spawnWaterSplashFx(p.x, OCEAN_Y + 4);
        Sfx.splash();
        this.pushEvent({ k: 'splash', x: p.x | 0 });
        this.projectiles.splice(i, 1);
        continue;
      }
      if (p.y > WORLD_H + 300 || p.x < -500 || p.x > WORLD_W + 500 || p.t > 14) {
        this.projectiles.splice(i, 1);
      }
    }
    // лежащая мина не держит ход: передача после затихания её отскоков;
    // самолёт-развозка тоже не держит — он летит поперёк карты независимо от хода
    const liveShots = this._liveShots();
    /* ход держат только самолёты, которым ещё ЕСТЬ что сбрасывать: опустошённый
       бомбардировщик ход не держит — он улетит сам и исчезнет вне вида камеры
       (общая ветка удаления в updatePlanes); падающие сгустки лавы — НЕ снаряды
       (в _liveShots не попадают), их считают отдельно — раньше их держал сам
       самолёт, пока не улетит за карту */
    const busyPlanes = this.planes.some(pl => pl.kind !== 'supply' && pl.done < pl.drops.length);
    /* коты в полёте держат ход ТАК ЖЕ, как снаряды: взрыв подбрасывает кота
       высоко — если отдать ход по затиханию снарядов, пока кот ещё летит,
       ход уйдёт противнику «в воздух»: его активный кот падает и разбивается
       ещё до первого действия, а ход считается завершённым, хотя противник
       ничего не сделал. Ход завершён лишь когда завершилась физика — все
       коты приземлились (settle крутится только у симулятора, где onGround
       точен; наблюдателю фаза и ход приедут снапшотом) */
    if (this.phase === 'flight' && !liveShots && this.lavaBlobs.length === 0 &&
        this.sprays.length === 0 && !busyPlanes && this.pendingOver < 0 && !this.zapPending &&
        this._airCats().length === 0) {
      // всё затихло: камера замирает СРАЗУ на месте последнего удара
      // (иначе в окне settle она уезжала бы к коту); ход завершается, когда
      // всё затихло (0.85 с) И истёк «отход», открытый выстрелом (для
      // безвыстрельных путей — балка/мина/спящий — retreatT и так 0)
      this.camFree = true;
      this.waitT += dt;
      if (this.waitT > 0.85 && this.retreatT <= 0) this.passTurn();
    } else if (this.holdT > 0) {
      this.holdT = 0; // обстановка поменялась — камеру не морозим
    }
  }

  /* мышь приземлилась — заводится и бежит */
  armRunner(p, w) {
    p.st = 1;
    p.face = p.vx >= 0 ? 1 : -1;
    p.vx = p.face * 170; p.vy = 0;
    const gy = this.terrain.groundY(p.x, p.y, 30);
    if (gy !== null) p.y = gy - 5;
    // фьюз заводится один раз — при первом приземлении; если мышь сорвалась
    // с обрыва (st=0) и приземлилась снова, отсчёт НЕ сбрасывается (баг:
    // при сильных прыжках по рельефу таймер скакал обратно на w.fuse)
    if (!w.bug && !p.armed) { p.fuse = w.fuse; p.armed = true; }
    this.spawnParticles('puff', p.x, p.y, 3);
    Sfx.bounce();
  }

  /* супер-жук в полёте (для поворота A/D) */
  bugFlying() {
    return this.projectiles.some(p => WEAPONS[p.w].bug && p.st === 2);
  }

  /* управляющий бегущий жук для «второго клика» (фаза полёта снаряда) */
  bugRunner() {
    if (this.state !== 'playing' || this.phase !== 'flight') return null;
    const team = this.mode === 'guest' ? 1 : this.mode === 'host' ? 0 : this.turnTeam;
    return this.projectiles.find(p => WEAPONS[p.w].bug && p.st === 1 && p.owner === team) || null;
  }

  /* второй клик: жук взлетает — постоянная скорость под лёгким вверх
     углом; фьюз от броска продолжает тикать (20 с на всё дело) */
  launchBug(p) {
    const w = WEAPONS[p.w];
    p.st = 2;
    p.ang = p.face >= 0 ? -0.42 : Math.PI + 0.42;
    p.vx = Math.cos(p.ang) * w.fly.speed;
    p.vy = Math.sin(p.ang) * w.fly.speed;
    /* пока жук летит, управление ПОЛНОСТЬЮ жука: окно «отхода» закрыто —
       кот не ходит (canMoveLocal/applyCatControl), а камера-ветка отхода
       updateCamera не перехватывает его у жука (колбасило между котом и
       жуком: кот бежит — камера на коте, отпустил — на жуке) */
    this.retreatT = 0;
    this.spawnParticles('puff', p.x, p.y, 4);
    Sfx.fanfare(); // «ту-ту-ДУ!» — взлёт жука торжественный (наблюдатель слышит из события bugFly)
    this.toast('Супер-жук в полёте — поворот A/D или ◀▶');
    this.pushEvent({ k: 'bugFly' });
  }

  /* мина вонзилась в землю */
  armMine(p, w) {
    p.st = 2;
    p.vx = 0; p.vy = 0;
    const gy = this.terrain.groundY(p.x, p.y, 30);
    if (gy !== null) p.y = gy - 4;
    p.fuse = 0;
    p.t = 0; // счётчик жизни начинается заново: старая мина не исчезнет после откидывания
    p.fuseT = 0; // откинутая/заново легшая мина теряет заведённый замедлитель: нужен новый триггер
    p.grace = 0.4; // передозащита: не взрывается в ту же миллисекунду, как лёг
    if (w.cuke) p.fuse = 5; // огурец: fuse — счётчик оставшихся ходов (5)
    if (w.spring) p.fuse = 4; // пружина: fuse — счётчик оставшихся ходов (4)
    this.spawnParticles('dirt', p.x, p.y + 4, 5);
    Sfx.bounce();
  }

  /* падающие кучки лавы: до касания — свободное падение с подшагами;
     пиксель на земле — «горит» (пятно, оседает слоем после ходов),
     пиксель в воде — сразу слой земли */
  updateLavaBlobs(dt) {
    for (let i = this.lavaBlobs.length - 1; i >= 0; i--) {
      const b = this.lavaBlobs[i];
      const steps = clamp(Math.ceil(Math.abs(b.vy) * dt / 7), 1, 26);
      const sdt = dt / steps;
      let landed = false;
      for (let s = 0; s < steps && !landed; s++) {
        b.vy += GRAV * sdt;
        b.y += b.vy * sdt;
        const by = b.y + 6;
        if (this.terrain.isSolid(b.x, by) || this._inWater(b.x, by)) {
          landed = true;
          this.lavaTouch(b);
        }
      }
      if (!landed && (b.y > WORLD_H + 300 || b.x < -500 || b.x > WORLD_W + 500)) this.lavaBlobs.splice(i, 1);
    }
  }

  /* сгусток коснулся земли/воды: вода — слой сразу, суша — горящее пятно */
  lavaTouch(b) {
    const inWater = this._inWater(b.x, b.y + 6) || b.y > OCEAN_Y;
    if (inWater) {
      this.terrain.deposit(Math.round(b.x), Math.round(b.y), b.seed, true);
      this.net.pendingOps.push(['deposit', Math.round(b.x), Math.round(b.y), b.seed, 1]);
      this.spawnParticles('puff', b.x, OCEAN_Y, 6);
      Sfx.splash();
    } else {
      const lw = WEAPONS.find(x => x.lava);
      this.lavas.push({ x: b.x, y: b.y, seed: b.seed, turns: lw ? lw.drops.turns : 3, t: 0 });
      this.spawnParticles('fire', b.x, b.y - 4, 6);
      this.shake = Math.min(20, this.shake + 4);
      Sfx.boom(0.6);
    }
    const k = this.lavaBlobs.indexOf(b);
    if (k >= 0) this.lavaBlobs.splice(k, 1);
  }

  /* горящее пятно лавы: жжёт котов при касании (урон + прерывание их
     хода); отведённое число ходов оседает слоем земли */
  updateLavas(dt) {
    const burned = []; // коты, укусившие лаву в этом кадре (для тоста «кто в огне»)
    for (const lv of this.lavas) {
      lv.t += dt;
      if (((lv.t * 20) | 0) % 6 === 0) this.spawnParticles('fire', lv.x + rand(-10, 10), lv.y - 4, 1);
      const prof = this.terrain.lavaProfile(lv.seed);
      for (const c of this.cats) {
        if (!c.alive) continue;
        c.lavaCd = Math.max(0, (c.lavaCd || 0) - dt);
        if (c.lavaCd > 0) continue;
        if (Math.abs(c.x - lv.x) < prof.hw + c.r && c.y > lv.y - 20 - c.r && c.y < lv.y + 10 + c.r) {
          c.lavaCd = 0.9;
          const lw = WEAPONS.find(x => x.lava);
          this.damageCat(c, lw ? lw.drops.dmg : 26, undefined, 'lava'); // причина — лава (статистика)
          this.pushEvent({ k: 'burn', team: c.team, idx: c.idx }); // наблюдателю тоже «кто в огне»
          this.spawnParticles('fire', c.x, c.y - 8, 4, LAVA_FIRE); // искры в месте касания лавы
          if (c.alive) burned.push(c); // сгоревший кот не «горит» — у смерти свой сигнал (событие die)
          // лава выбрасывает кота из лужи: радиальный удар от центра +
          // подброс (иначе кот стоит в огне и сгорает зря)
          const knock = lw && lw.drops.knock ? lw.drops.knock : 420;
          const ang = Math.atan2(c.y - (lv.y - 6), c.x - lv.x);
          c.vx += Math.cos(ang) * knock;
          c.vy += Math.sin(ang) * knock * 0.6 - knock * 0.55;
          c.lockT = Math.max(c.lockT, 0.55);
          c.onGround = false;
          if (this.activeCat() === c) this.endTurnAfterMine(); // лава прерывает ход
        }
      }
    }
    if (burned.length) this.toast(this._burnToastText(burned));
  }

  /* тост «Лава: <кот> горит(ят)!» — общий для симулятора и наблюдателя */
  _burnToastText(cats) {
    return 'Лава: ' + cats.map(c => c.name).join(', ') + (cats.length > 1 ? ' горят!' : ' горит!');
  }

  /* остывшая лава оседает слоем земли (операция гостю) */
  coolLava(lv) {
    this.terrain.deposit(Math.round(lv.x), Math.round(lv.y), lv.seed, false);
    this.net.pendingOps.push(['deposit', Math.round(lv.x), Math.round(lv.y), lv.seed, 0]);
    this.spawnParticles('dirt', lv.x, lv.y - 4, 5);
    Sfx.boom(0.5);
  }

  /* кот наткнулся на огурец: паника — бежит прочь, не пытаясь прыгать;
     упал в воду — так упал; сам огурец при срабатывании исчезает */
  scareCat(c, p, w) {
    c.panic = { dir: c.x >= p.x ? 1 : -1, left: w.panicDist, t: 2.5, spd: w.panicSpd };
    c.jumpBufT = 0;
    c.lockT = 0;
    c.sleeping = false; // испуганное просыпается
    this.addFloater(c.x, c.y - 34, 'Мя-а!?!', '#ff7a5e');
    this.spawnParticles('puff', p.x, p.y - 2, 5);
    Sfx.meow(2.3, 0.12, 0.12);
  }

  /* пружина сработала (кот наступил / детонация взрывом / содержимое ящика /
     прямое попадание): ВСЕХ котов зоны подбрасывает вверх и в сторону от
     центра — кто дальше от центра, того разворачивает сильнее; стоящий ровно
     на пружине взмывает чисто вертикально. Урона нет — опасность только
     окружение (океан, пропасть, жёсткое приземление), и свой кот может
     улететь вместе с чужим. Сама пружина исчезает: искры, пыль и
     комичное «пру-ужина!». Вызывается ТОЛЬКО симулятором (ветка st=2 в
     updateProjectiles, взрыв в explode, impactProjectile от ящика/прямого
     попадания); наблюдателю «пру-ужина» доигрывает событие 'spring' снапшота.
     Если сработала в фазе прицела — ход завершается (как у мины) */
  triggerSpringAt(x, y, w) {
    for (const c of this.cats) {
      if (!c.alive) continue;
      if (dist(x, y, c.x, c.y) >= w.triggerR) continue;
      /* боковая составляющая растёт с удалением от центра зоны: пружину
         можно ставить «под бок», чтобы скатить врага к пропасти */
      const side = clamp((c.x - x) / w.triggerR, -1, 1);
      c.vx = c.vx * 0.4 + side * w.launch * 0.42;
      c.vy = -w.launch;
      c.onGround = false;
      c.sleeping = false; // подброшенный кот просыпается
      c.panic = null;     // паника перезаписала бы vx — гасим
      c.jumpBufT = 0;
      c.lockT = Math.max(c.lockT, 0.3);
      this.addFloater(c.x, c.y - 34, 'Пру-ужина!', '#ffd76e');
    }
    this.spawnParticles('spark', x, y - 6, 8);
    this.spawnParticles('puff', x, y, 5);
    Sfx.springBoing();
    this.pushEvent({ k: 'spring', x: x | 0, y: y | 0 });
    this.endTurnAfterMine(); // если сработала в фазе прицела — ход уходит
  }

  /* сработавшая мина завершает текущий ход */
  endTurnAfterMine() {
    if (this.phase === 'aim') {
      this.phase = 'flight'; this.waitT = 0;
      this.aim.charging = false; this.aim.power = 0;
    }
  }

  /* кот наступил на скользкий пиксель мыльного слоя: сцепление потеряно.
     Свежее касание (slipT было 0): пена из-под лап, а если кулдаун вышел —
     комичный юз (инерция чуть усиливается лёгким случайным доводом),
     флоатер «Скользко!», скрипучий звук и событие 'slip' наблюдателю.
     Сон НЕ снимается (валерьянка будится только уроном). Пока кот стоит
     на плёнке, slipT обновляется каждый кадр (проверка под лапами в
     updateCats через slipAt); после схода ещё держится SLIP_T секунд —
     кот доезжает по инерции. Вызывается ТОЛЬКО симулятором (updateCats) */
  slipCat(c) {
    const fresh = c.slipT <= 0;
    c.slipT = Math.max(c.slipT, SLIP_T);
    if (!fresh) return;
    this.spawnParticles('puff', c.x, c.y + c.r - 3, 5, SOAP_FOAM);
    if (c.slipCdT > 0) return; // юз/звук — не чаще раза в SLIP_CD секунд
    c.slipCdT = SLIP_CD;
    c.vx = c.vx * 1.15 + rand(-45, 45); // сцепления нет: инерция несёт кота
    this.addFloater(c.x, c.y - 34, 'Скользко!', '#bfe9ff');
    Sfx.slip();
    this.pushEvent({ k: 'slip', team: c.team, idx: c.idx });
  }

  /* Прямое попадание рыбного бумеранга: урон атрибутирован стрелявшему
     и его коту (статистика и «MVP матча»), откидка по направлению полёта
     и короткий стан. БЕЗ взрыва и кратера (в таблице radius: 0): рыба
     просто отскакивает puff'ом. Своего бросившего бумеранг на обратном
     плече не бьёт: проверка ловли (catchR = 40) шире хитбокса (c.r + 8)
     и стоит в подшаге раньше — бумеранг ловится в лапы раньше, чем
     достаёт кота. Вызывается ТОЛЬКО симулятором (ветка st=0 в
     updateProjectiles); наблюдателю урон/откидка прилетают снапшотом */
  boomerangHit(c, p, w) {
    this.damageCat(c, w.dmg, p.owner, undefined, p.ownerIdx);
    if (c.alive) {
      const ka = Math.atan2(p.vy || 0.001, p.vx || 0.001);
      c.vx += Math.cos(ka) * 300;
      c.vy += Math.sin(ka) * 180 - 140;
      c.lockT = Math.max(c.lockT, 0.3);
      c.onGround = false;
    }
    this.spawnParticles('puff', p.x, p.y, 4);
    Sfx.bounce();
  }

  /* Снежный ком прихлопнул кота: урон и откидка зависят от РАЗМЕРА кома —
     чем дольше катился, тем он больше и тяжелеет (dmg0→dmg1, knock0→knock1
     линейно по «наросшенности» f = 1 − fuse/life). Атрибуция стрелявшему и
     его коту (статистика и «MVP матча»). Взрыва и кратера НЕТ (в таблице
     radius: 0): ком просто хлопает мягким «пх» и белым пухом. Не разбирает —
     свой кот на пути получит свою же снежинку (риск задеть своих). Паника
     гасится (перекрыла бы vx — как у пружины), сон снимается (урон и так
     будит). Вызывается ТОЛЬКО симулятором (ветка st=0 в updateProjectiles);
     урон/откидка доходят до наблюдателя снапшотом, звук и пух — событием
     'splat' */
  snowHit(c, p, w) {
    const sn = w.snow;
    const f = 1 - clamp(p.fuse / sn.life, 0, 1); // «наросшенность» кома 0..1
    const dmg = Math.round(lerp(sn.dmg0, sn.dmg1, f));
    this.damageCat(c, dmg, p.owner, undefined, p.ownerIdx);
    if (c.alive) {
      const dir = p.vx >= 0 ? 1 : -1;
      const k = lerp(sn.knock0, sn.knock1, f);
      c.vx += dir * k;
      c.vy -= k * 0.5;
      c.lockT = Math.max(c.lockT, 0.3);
      c.onGround = false;
      c.sleeping = false;
      c.panic = null;
      c.jumpBufT = 0;
    }
    this.spawnParticles('puff', p.x, p.y, 7, SNOW_FX);
    Sfx.snowSplat();
    this.pushEvent({ k: 'splat', x: p.x | 0, y: p.y | 0, r: Math.round(snowRadius(p, sn)), team: c.team, idx: c.idx });
  }

  /* мыло лопнуло о грунт/кота/ящик (impactProjectile): РАССЫПАЕТ тонкий
     скользкий слой пикселей по поверхности — широкую бледно-голубую плёнку
     по рельефу (форма из seed, как у лавы, но тоньше и шире). Скольжение
     наступает НЕ от радиуса: кот теряет сцепление, лишь наступив на
     скользкий пиксель (проверка под лапами в updateCats через slipAt).
     Слой живёт до конца матча и следует за местной поверхностью колонки;
     взрыв, выбравший грунт глубже полосы ±40 px, смывает его.
     Вызывается ТОЛЬКО симулятором; наблюдателю слой приходит полем sl
     снапшота, пена и «шлёп» — событием soapPop */
  soapScatter(x, y) {
    const seed = (Math.random() * 1e9) | 0;
    this.slips.push({ x: x | 0, y: y | 0, seed: seed, prof: this.terrain.slipProfile(seed, soapSpread()) });
    this.spawnParticles('puff', x, y - 2, 10, SOAP_FOAM);
    Sfx.splash();
    this.pushEvent({ k: 'soapPop', x: x | 0, y: y | 0 });
  }

  /* наступил ли кот на скользкий пиксель: есть ли под лапами грунт внутри
     рассыпанного слоя мыла. Плёнка ложится на МЕСТНУЮ поверхность колонки
     (та же проверка, что у отрисовки drawSlipPatch): взрыв выбрал грунт
     глубже полосы — слоя под котом уже нет. Вызывается ТОЛЬКО симулятором
     (updateCats) */
  slipAt(x, feetY) {
    for (const s of this.slips) {
      const prof = s.prof || this.terrain.slipProfile(s.seed, soapSpread());
      const dx = Math.round(x - s.x);
      if (dx < -prof.hw || dx > prof.hw) continue;
      const gy = this.terrain.groundY(x, s.y - 40, 80);
      if (gy !== null && Math.abs(gy - feetY) <= 4) return true; // пиксель под лапами — из слоя
    }
    return false;
  }

  /* мятный шарик / пузырь / чёрная дыра якорятся и включают поле */
  armField(p, w) {
    p.st = 3;
    p.vx = 0; p.vy = 0;
    p.fuse = w.fieldT;
    this.spawnParticles('puff', p.x, p.y, 5);
    /* чёрная дыра: ударный подсасывающий импульс (как у пузыря, но внутрь) —
       иначе одна лишь сила гасится трением и кота не сдвинуть с места */
    if (w.field === 'suck') {
      for (const c of this.cats) {
        if (!c.alive) continue;
        const d = dist(p.x, p.y, c.x, c.y);
        if (d > w.fieldR || d < 6) continue;
        const k = 1 - (d / w.fieldR) * 0.5;
        const a = Math.atan2(p.y - c.y, p.x - c.x);
        c.vx += Math.cos(a) * 300 * k;
        c.vy += Math.sin(a) * 220 * k - 120 * k;
        c.onGround = false;
      }
      Sfx.holeHum(true);
    }
  }

  updateSprays(dt) {
    for (let i = this.sprays.length - 1; i >= 0; i--) {
      const s = this.sprays[i];
      const w = WEAPONS[s.w];
      s.t -= dt;
      while (s.t <= 0 && s.left > 0) {
        s.left--;
        s.t += w.burst.rate;
        const a = s.angle + rand(-w.burst.spread, w.burst.spread);
        const sp = w.burst.speed + rand(-60, 60);
        this.projectiles.push({
          kind: 'bullet', w: s.w,
          x: s.x + Math.cos(a) * 26, y: s.y + Math.sin(a) * 26,
          vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
          fuse: 0, owner: s.owner, ownerIdx: s.ownerIdx, t: 0, life: 0.8, st: 0,
        });
        this.spawnParticles('puff', s.x + Math.cos(a) * 30, s.y + Math.sin(a) * 30, 1);
        Sfx.mgShot();
        this.pushEvent({ k: 'mg' }); // гость слышит очередь по событиям
      }
      if (s.left <= 0) this.sprays.splice(i, 1);
    }
  }

  updatePlanes(dt) {
    for (let i = this.planes.length - 1; i >= 0; i--) {
      const pl = this.planes[i];
      pl.x += pl.vx * dt;
      pl.t += dt;
      if (((pl.t * 20) | 0) % 4 === 0) {
        this.particles.push({ kind: 'smoke', x: pl.x - pl.dir * 30, y: pl.y + 4, vx: rand(-10, 10), vy: rand(-6, 6), life: 0, max: 0.7, size: 6, color: '#cfd4ff' });
      }
      while (pl.done < pl.drops.length && (pl.dir > 0 ? pl.x >= pl.drops[pl.done] : pl.x <= pl.drops[pl.done])) {
        if (pl.kind === 'supply') { // развозка: сбрасываем ящик, не бомбу
          if (this.crates.length >= 2) this.crates.shift(); // на карте не больше двух
          /* золотой ящик — редкий дроп (GOLDEN_CHANCE): единственный способ
             получить секреты из развозки (содержимое — случайный секрет из
             таблицы: котаклизм или артобстрел). Мимиком не бывает: золотое
             сверкание уже подсказывает «это стоит брать» */
          const golden = WEAPONS.some(w => w.secret) && Math.random() < GOLDEN_CHANCE;
          this.crates.push({ x: pl.x, y: pl.y + 20, vy: 30, t: 0, landed: false, tx: pl.x, ty: pl.y + 20, w: golden ? this._pickSecretWeapon() : this._rollCrateWeapon(), mimic: !golden && Math.random() < MIMIC_CHANCE, golden });
          Sfx.whistle(0.5);
        } else if (WEAPONS[pl.w] && WEAPONS[pl.w].lava) { // кучка пикселей лавы
          this.lavaBlobs.push({ x: pl.x, y: pl.y + 16, vy: 40, seed: (Math.random() * 1e9) | 0 });
          Sfx.whistle(0.6);
        } else {
          this.projectiles.push({ kind: 'bomb', w: pl.w, x: pl.x, y: pl.y + 16, vx: pl.vx * 0.3, vy: 40, fuse: 0, owner: pl.owner | 0, ownerIdx: pl.ownerIdx, t: 0, st: 0, dropIdx: pl.done });
          Sfx.whistle(0.85);
        }
        pl.done++;
      }
      /* после сброса самолёт удаляем, как только он вышел из вида камеры
         (ждать улёта за край карты незачем): гул гаснет вместе с ним */
      if (pl.done >= pl.drops.length &&
          (pl.x < this.cam.x - 120 || pl.x > this.cam.x + VIEW_W + 120)) {
        this.planes.splice(i, 1);
        if (!this.planes.length) Sfx.planeHum(false);
      }
    }
  }

  /* ящик подбит — содержимое детонирует с его типом урона и силой:
     обычное оружие бьёт как выстрел, поле (мята/пузырь) заводит поле, молоко
     лечит, валерьяна усыпляет, кластер дробится; пулемёт вместо взрыва
     стреляет очередью в случайном направлении. Вызывается из столкновений
     со снарядми и из взрывов (цепная реакция). Содержимое ЕСТЬ ВСЕГДА:
     _crateWeapon кидает заново потерянный индекс (пересборка снапшота) */
  crateBoom(i) {
    const cr = this.crates[i];
    this.crates.splice(i, 1); // сначала убираем — от цепных срабатываний
    const wi = this._crateWeapon(cr);
    const w = WEAPONS[wi];
    this.spawnParticles('dirt', cr.x, cr.y, 6);
    if (w && w.burst) {
      this.sprays.push({ left: w.burst.count, t: 0, w: wi, x: cr.x, y: cr.y - 6, angle: rand(0, TAU) });
      Sfx.mgShot();
    } else if (w && w.field) {
      const fp = { kind: w.key, w: wi, x: cr.x, y: cr.y, vx: 0, vy: 0, fuse: 0, owner: 0, t: 0, st: 0 };
      this.projectiles.push(fp);
      this.armField(fp, w);
    } else if (w && w.lava) { // лава из ящика: горящее пятно на месте
      const lw = w;
      this.lavas.push({ x: cr.x, y: cr.y, seed: (Math.random() * 1e9) | 0, turns: lw.drops.turns, t: 0 });
      this.spawnParticles('fire', cr.x, cr.y - 4, 6);
      Sfx.boom(0.6);
    } else if (w && w.cuke) { // огурец из ящика: ложится страшилкой на землю
      const fp = { kind: w.key, w: wi, x: cr.x, y: cr.y, vx: 0, vy: 0, owner: 0, t: 0, st: 2, fuse: 5, grace: 0.4 };
      const gy = this.terrain.groundY(cr.x, cr.y, 30);
      if (gy !== null) fp.y = gy - 4;
      this.projectiles.push(fp);
      this.spawnParticles('dirt', cr.x, cr.y + 4, 5);
      Sfx.bounce();
    } else if (w) {
      this.impactProjectile({ kind: w.key, w: wi, x: cr.x, y: cr.y, vx: 0, vy: 0, fuse: 0, owner: -1, t: 0, st: 0 }, null);
    }
    if (this.phase === 'supply') this.supplyEndT = this.supplyEndT > 0 ? Math.min(this.supplyEndT, 0.9) : 0.9;
  }

  impactProjectile(p, hitCat) {
    const w = WEAPONS[p.w];
    // направление полёта — для откидки при попадании в центр кота (atan2(0,0))
    const knockAng = (p.vx || p.vy) ? Math.atan2(p.vy, p.vx) : undefined;
    if (w.key === 'milk') { this.milkSplash(p.x, p.y, w); return; }
    if (w.key === 'valerian') { this.gasSplash(p.x, p.y, w); return; }
    if (w.hive) { // «Осиное гнездо» лопается роем ос — без взрыва и кратера
      this.releaseHornets(p.x, p.y, p.w, p.owner, p.ownerIdx);
      return;
    }
    if (w.spring) { // пружина: ХЛОП — без взрыва и кратера, подбрасывает
      // котов вокруг (содержимое ящика припасов или прямое попадание в
      // летящую пружину; кот, сбивший пружину, улетает вместе с остальными)
      this.triggerSpringAt(p.x, p.y, w);
      return;
    }
    if (w.soap) { // мыло: ХЛОП — без взрыва и кратера; рассыпает тонкий
      // скользкий слой пикселей по поверхности (содержимое ящика припасов
      // или прямое попадание в кота)
      this.soapScatter(p.x, p.y);
      return;
    }
    if (w.snow) { // снежный ком (содержимое ящика припасов): мягкий «пх» —
      // без взрыва и кратера; волна снега скалывает котов вокруг ящика
      // (осколки с ослабеванием к краю, вдвое слабее полного шлепка) и
      // расталкивает их — без автора (ящик — среда, как у прочих детонаций)
      const sn = w.snow;
      this.spawnParticles('puff', p.x, p.y, 8, SNOW_FX);
      for (const c of this.cats) {
        if (!c.alive) continue;
        const d = dist(p.x, p.y, c.x, c.y);
        if (d >= sn.splatR) continue;
        const k = 1 - d / sn.splatR;
        this.damageCat(c, Math.round(lerp(10, sn.dmg1 * 0.55, k)), -1, undefined, undefined);
        if (c.alive) {
          const a = d > 1 ? Math.atan2(c.y - p.y, c.x - p.x) : rand(TAU);
          c.vx += Math.cos(a) * 280 * k;
          c.vy += Math.sin(a) * 170 * k - 120 * k;
          c.onGround = false;
        }
      }
      Sfx.snowSplat();
      this.pushEvent({ k: 'splat', x: p.x | 0, y: p.y | 0, r: sn.splatR | 0 });
      return;
    }
    if (w.swap) { // квантовый котик (содержимое ящика припасов): менять
      // некого — котик испаряется безвредным puff (взрыва и кратера нет)
      this.spawnParticles('puff', p.x, p.y, 6);
      this.addFloater(p.x, p.y - 30, 'Котик растворился…', '#d9b8ff');
      Sfx.teleport();
      return;
    }
    if (w.boomerang) { // рыбный бумеранг (содержимое ящика припасов): БЕЗ
      // взрыва и кратера — рыба беспорядно хлопает хвостом и отпугивает
      // котов вокруг ящика (лёгкая откидка без урона — как у пузыря, но толчок)
      this.spawnParticles('puff', p.x, p.y, 6);
      for (const c of this.cats) {
        if (!c.alive) continue;
        const d = dist(p.x, p.y, c.x, c.y);
        if (d >= 100) continue;
        const a = d > 1 ? Math.atan2(c.y - p.y, c.x - p.x) : rand(TAU);
        const k = 1 - (d / 100) * 0.5;
        c.vx += Math.cos(a) * 300 * k;
        c.vy += Math.sin(a) * 200 * k - 120 * k;
        c.onGround = false;
      }
      Sfx.bounce();
      return;
    }
    if (w.plane) { // бомба самолёта
      this.explode(p.x, p.y, Object.assign({}, w, { radius: w.bombs.radius, dmg: w.bombs.dmg }), knockAng, p.owner, p.ownerIdx);
      return;
    }
    if (w.cluster && !p.small) { // дробится на 3 мелких кластера
      const cn = w.cluster;
      for (let k = 0; k < cn.n; k++) {
        this.projectiles.push({
          kind: 'cluster', w: p.w, small: 1, x: p.x, y: p.y - 6,
          vx: rand(-cn.spread, cn.spread), vy: -rand(cn.up * 0.6, cn.up),
          fuse: 0, owner: p.owner, t: 0, st: 0,
        });
      }
      this.spawnParticles('puff', p.x, p.y, 6);
      Sfx.bounce();
      return;
    }
    if (w.meteor) { // КОТАКЛИЗМ: огненный залп поверх обычного взрыва (радиус 170)
      this.spawnParticles('fire', p.x, p.y - 6, 16, LAVA_FIRE);
      this.explode(p.x, p.y, w, knockAng, p.owner, p.ownerIdx);
      return;
    }
    this.explode(p.x, p.y, w, knockAng, p.owner, p.ownerIdx);
  }

  /* «Осиное гнездо» лопнуло: из него вылетают осы (st=4) — каждая
     самонаводится на ближайшего врага (ветка st=4 в updateProjectiles).
     Разлёт в случайные стороны с подбросом, чтобы рой «окунал» цель, а не
     летел одной толпой; живут hv.life секунд (fuse). Вызывается
     симулятором из impactProjectile — гнездо лопается о грунт/кота/ящик
     (у ящика owner -1: осы без автора и целятся в любого живого кота, как
     и взрыв содержимого ящика). Наблюдателю осы приходят снапшотом;
     звуковой акцент он доигрывает сам из счётчика новых ос (_waspSeen) */
  releaseHornets(x, y, wi, owner, ownerIdx) {
    const w = WEAPONS[wi];
    const hv = w.hive;
    for (let k = 0; k < hv.n; k++) {
      const a = rand(TAU);
      this.projectiles.push({
        kind: w.key, w: wi,
        x: x, y: y,
        vx: Math.cos(a) * rand(60, 150), vy: -rand(90, 210) + Math.sin(a) * 40,
        fuse: hv.life, owner: owner, ownerIdx: ownerIdx, t: 0, st: 4,
      });
    }
    this.spawnParticles('puff', x, y, 8);
    Sfx.hiveBurst();
  }

  /* взрыв: грызёт ландшафт, бьёт котов (урон атрибутируется команде owner —
     статистика; -1/undefined — без атрибуции: ящики, лава, обвалы;
     ownerIdx — idx кота-автора для «MVP матча», undefined — безличная) */
  explode(x, y, w, knockAng, owner, ownerIdx) {
    const fl = this.terrain.explode(x, y, w.radius);
    this._floodFx(fl, x, y);   // пролом в море — пещеру затапливает
    this.net.pendingOps.push([x | 0, y | 0, w.radius | 0]);
    for (const c of this.cats) {
      if (!c.alive) continue;
      const d = dist(x, y, c.x, c.y);
      const reach = w.radius + c.r;
      if (d < reach) {
        /* спад урона: по умолчанию линейный (1 в центре → 0.45 к краю);
           у оружия с falloff: N — резкий спад (1−t)^N с нижним порогом 0.12:
           прямое попадание в центр больно, к краю области поражения урон
           обрывается (базука: 50 в центре, ~6 на краю) */
        const t = clamp(d / reach, 0, 1);
        const f = w.falloff ? Math.max(0.12, Math.pow(1 - t, w.falloff)) : 1 - t * 0.55;
        if (w.dmg > 0) this.damageCat(c, Math.round(w.dmg * f), owner, undefined, ownerIdx);
        /* откидка от центра взрыва; если центр САНАП в кот (прямое попадание),
           atan2(0,0) не определён — берём направление полёта снаряда */
        const ang = d > 1 ? Math.atan2(c.y - y, c.x - x) : (knockAng === undefined ? 0 : knockAng);
        const kb = 560 * f;
        c.vx += Math.cos(ang) * kb;
        c.vy += Math.sin(ang) * kb - 200 * f;
        c.lockT = Math.max(c.lockT, 0.55);
        c.onGround = false;
      }
    }
    /* лежащую мину (огурец) откидывает взрывной волной: брусок
       скользит прочь и снова ложится */
    for (const p of this.projectiles) {
      const pw = WEAPONS[p.w];
      if ((!pw.mine && !pw.cuke) || p.st !== 2) continue;
      const d = dist(x, y, p.x, p.y);
      const reach = w.radius + 60;
      if (d > reach) continue;
      const ang = Math.atan2(p.y - y, p.x - x);
      const f = 1 - clamp(d / reach, 0, 1) * 0.6;
      p.st = 0; p.grace = 0.5; p.t = 0;
      p.fuseT = 0; // откинутая мина теряет заведённый замедлитель (и писк в полёте)
      p.vx = Math.cos(ang) * 280 * f + rand(-40, 40);
      p.vy = Math.sin(ang) * 200 * f - 260 * f;
    }
    /* лежащая пружина от взрыва НЕ откидывается, а детонирует: подбрасывает
       котов вокруг себя — комбо «бросил пружину под врага и подорвал» */
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (!WEAPONS[p.w].spring || p.st !== 2) continue;
      if (dist(x, y, p.x, p.y) > w.radius + 50) continue;
      this.triggerSpringAt(p.x, p.y, WEAPONS[p.w]);
      this.projectiles.splice(i, 1);
    }
    /* горящий динамит от чужого взрыва детонирует ДОСРОЧНО (цепная, как
       пружина, — но со своим огромным взрывом): шашку убираем из массива ДО
       взрыва (защита от цепей, как у ящиков) — иначе её собственный отсчёт
       добил бы её второй раз */
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (!WEAPONS[p.w].dynamite || p.st !== 2) continue;
      if (dist(x, y, p.x, p.y) > w.radius + DYN_CHAIN_R) continue;
      this.projectiles.splice(i, 1);
      this.explode(p.x, p.y, WEAPONS[p.w], undefined, p.owner, p.ownerIdx);
    }
    /* ящики в радиусе детонируют содержимым (цепная реакция) */
    for (let i = this.crates.length - 1; i >= 0; i--) {
      const cr = this.crates[i];
      if (dist(x, y, cr.x, cr.y) < w.radius + 16) this.crateBoom(i);
    }
    this.spawnExplosionFx(x, y, w.radius);
    this.shake = Math.min(20, 9 + w.radius * 0.09);
    Sfx.boom(w.radius > 60 ? 1.25 : 1);
    this.pushEvent({ k: 'boom', x: x | 0, y: y | 0, r: w.radius | 0 });
  }

  milkSplash(x, y, w) {
    const healed = []; // [team, idx, величина] — для тоста «кого вылечили»
    for (const c of this.cats) {
      if (!c.alive) continue;
      if (dist(x, y, c.x, c.y) < w.radius * 1.35 && c.hp < 100) {
        const heal = Math.min(w.heal, 100 - c.hp);
        c.hp += heal;
        this.addFloater(c.x, c.y - 34, '+' + heal, '#bfffe0');
        healed.push([c.team, c.idx, heal]);
      }
    }
    this.spawnMilkFx(x, y);
    Sfx.splash();
    if (healed.length) this.toast(this._milkToastText(w.name, healed));
    this.pushEvent({ k: 'heal', x: x | 0, y: y | 0, cs: healed, nm: w.name });
  }

  /* тост «Молоко: <кот> +N, …» — общий для симулятора и наблюдателя */
  _milkToastText(nm, cs) {
    const parts = [];
    for (const h of cs) {
      const c = this.catAt(h[0], h[1]);
      parts.push((c ? c.name : 'Кот') + ' +' + h[2]);
    }
    return (nm || 'Молоко') + ': ' + parts.join(', ');
  }

  /* валерьяновый дым: усыпляет до первого урона, не калечит */
  gasSplash(x, y, w) {
    for (let i = 0; i < 26; i++) {
      this.particles.push({
        kind: 'smoke', x: x + rand(-30, 30), y: y + rand(-24, 10),
        vx: rand(-26, 26), vy: rand(-46, -8),
        life: 0, max: rand(1.0, 1.8), size: rand(10, 20),
        color: pick(['#b48ce0', '#9a6fd0', '#c9a6ee']),
      });
    }
    const sleepers = []; // усыплённые дымом — для тоста «клюют носом»
    for (const c of this.cats) {
      if (!c.alive) continue;
      if (dist(x, y, c.x, c.y) < w.radius * 1.4) {
        c.sleeping = true;
        this.addFloater(c.x, c.y - 36, 'Zzz…', '#d9c2ff');
        sleepers.push(c);
      }
    }
    Sfx.splash();
    // тост жив внутри gasSplash: функцию зовут ровно один раз на сторону
    // (симулятор — из impactProjectile, наблюдатель — из события 'gas'
    // снапшота), поэтому он не дублируется, а протокол не тронут
    if (sleepers.length) this.toast(this._gasToastText(sleepers));
    this.pushEvent({ k: 'gas', x: x | 0, y: y | 0, r: w.radius });
  }

  /* тост «Валерьяновый дым: <кот> клюёт носом!» — общий для симулятора и
     наблюдателя; имя оружия — из таблицы (в MP гость получает таблицу
     хоста), формулировка без глаголов прошедшего времени: имена коты
     могут быть любыми, а рода у имён нет */
  _gasToastText(cats) {
    const w = WEAPONS.find(x => x.key === 'valerian');
    const nm = (w && w.name) ? w.name : 'Валерьяновый дым';
    return nm + ': ' + cats.map(c => c.name).join(', ') + (cats.length > 1 ? ' клюют носом!' : ' клюёт носом!');
  }

  /* урон коту: byTeam — команда-автор (статистика урона/фрагов; -1 — без
     авторства: среда, ящики, лава); cause — код причины смерти для разбивки
     финального экрана ('boom'|'water'|'lava'|'mimic'|'fall'; по умолчанию
     'boom' — любое оружие: взрыв, молния, пули); byIdx — idx кота-автора
     (урон ПО КАЖДОМУ коту для «MVP матча»; undefined/-1 — безличная
     атрибуция, как у лавы и ящиков). Урон считается только по реально
     списанному hp, чтобы перегруз не раздувал счёт */
  /* quiet (6-й аргумент) — тихое применение урона: тики яда ос бьют
     каждые доли секунды, и полный набор feedback'а (звук, шерсти, красный
     флоатер) на каждом тике шумел бы и захламлял экран. Тихий режим:
     фиолетовый флоатер, без звука и шерсти; смерть/статистика/очередность
     хода — как всегда */
  damageCat(c, dmg, byTeam, cause, byIdx, quiet) {
    if (!c.alive || dmg <= 0) return;
    if (c.sleeping) c.sleeping = false;   // урон будит
    // урон по активному коту закрывает «отход»: отступающий под огнём замирает
    if (this.retreatT > 0 && c === this.activeCat()) this.retreatT = 0;
    if (byTeam !== undefined && byTeam >= 0 && byTeam < 2) {
      const dealt = Math.min(dmg, c.hp);
      this.stats.dmg[byTeam] += dealt;
      c.lastHitBy = byTeam;
      if (byIdx !== undefined && byIdx >= 0) {
        const atk = this.catAt(byTeam, byIdx);
        if (atk) atk.dmg += dealt; // кот-автор жив или нет — урон его (мина умершего кота)
      }
    }
    c.hp -= dmg;
    c.hurtT = HURT_T;
    this.addFloater(c.x, c.y - 36, '-' + dmg, quiet ? '#c9a6ff' : '#ff8f8f');
    if (!quiet) { this.spawnParticles('fur', c.x, c.y, 6); Sfx.hurt(); }
    if (c.hp <= 0) {
      c.hp = 0; c.alive = false;
      if (c.lastHitBy >= 0) this.stats.kills[c.lastHitBy]++;
      const causeKey = cause || 'boom'; // без явной причины — оружие/взрыв
      this._countDeath(c.team, c.idx, causeKey);
      c.deathCause = causeKey; // для прощальной надписи, значка и тултипа HUD (локально)
      this.spawnDeathFx(c, causeKey);
      Sfx.meow(0.65, 0.8, 0.4);
      // причина едет в событии: наблюдатель считает её же (см. applySnapshot)
      this.pushEvent({ k: 'die', team: c.team, idx: c.idx, c: causeKey });
      this.checkWipe(c.team);
      this.endTurnOnSettle(c);
    }
  }

  /* подсчёт смерти для финального экрана: deaths[team] — потери команды,
     causes — разбивка по причинам за весь матч. _deathSeen — одна смерть на
     кота (страховка от двойного счёта, если событие die придёт из сети
     повторно): симулятор считает смерть напрямую (damageCat / падение за
     карту / утопление в updateCats), наблюдатель — по событиям снапшота и
     своих событий не применяет, так что дублей в норме нет вовсе */
  _countDeath(team, idx, cause) {
    const key = team * CATS_PER_TEAM + idx;
    if (this._deathSeen.has(key)) return;
    this._deathSeen.add(key);
    this.stats.deaths[team]++;
    this.stats.causes[cause] = (this.stats.causes[cause] || 0) + 1;
  }

  /* событие, завершающее ход (смерть активного кота: утоп, падение,
     урон; или установка балки), не должно вешать ход: переводим фазу
     в flight — waitT передаст ход после затихания, как сработавшая мина */
  endTurnOnSettle(c) {
    if (c && c !== this.activeCat()) return;
    if (this.phase !== 'aim' || this.pendingOver >= 0) return;
    this.phase = 'flight'; this.waitT = 0;
    this.aim.charging = false; this.aim.power = 0;
  }

  endMatch(winner) {
    if (this.state === 'over') return;
    this.state = 'over';
    this.phase = 'over';
    this.aim.charging = false;
    this.swapPick = null; this.swapPickB = null; // выбор квантового котика с матча не переезжает
    this.zapPending = null; // зарядка молнии с матча не переезжает
    this.beams = []; this.railCam = null; // лучи и показ рейлгана — с матча не переезжают
    Sfx.planeHum(false);
    Sfx.bugBuzz(false); this._bugBuzzOn = false; // жужжание жука замолкает вместе с матчем
    Sfx.mouseRustle(false); this._mouseRustleOn = false; // шуршание мыши замолкает вместе с матчем
    Sfx.holeHum(false);
    Sfx.wind(-1); this._windLvl = -1; this._windPan = 0; this._windBoost = 0; // ветер замолкает вместе с матчем
    Sfx.win();
    // конфетти, если победила команда локального игрока (чисто у него на экране)
    if (this.localTeam() === winner) {
      this.spawnConfetti(this.cam.x - 100, this.cam.x + VIEW_W + 100, this.cam.y);
    }
    if (this.mode === 'host') Net.send({ s: 'over', winner });
    // матч могла закрыть и симуляция гостя (его выстрел добил последнего кота)
    else if (this.mode === 'guest' && this.guestHasToken) Net.send({ s: 'over', winner });
    if (this.onOver) this.onOver(winner);
  }

  /* ---------- ИИ ---------- */

  /* ящик, за которым ИИ пойдёт: ближайший приземлившийся, который не
     «мёртвый» — бот уже упирался в воду/обрыв по его пути (aiDeadCrates),
     чтобы не тратить ходы на недостижимые бонусы */
  _aiCrate(me) {
    let best = null, bd = 1e9;
    for (const c of this.crates) {
      if (!c.landed || this.aiDeadCrates.some(dx => Math.abs(dx - c.x) < 40)) continue;
      const d = Math.abs(c.x - me.x);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }

  /* начало хода ИИ: время на раздумья и цель перемещения —
     ящик припасов > сблизиться с врагом > случайное перемещение */
  aiPlanTurn() {
    this.aiT = rand(1.6, 3.0);
    this.aiDir = 0; this.aiJump = false; this.aiStuckT = 0; this.aiBlockedT = 0;
    this.aiNoCrate = false; this.aiChaseT = 0; this.aiWanderT = 0;
    const me = this.activeCat();
    if (!me) return;
    const cr = this._aiCrate(me);
    const enemy = this.cats.find(c => c.team === 0 && c.alive);
    if (cr && Math.abs(cr.x - me.x) < 1200) this.aiGoalX = cr.x;                    // ящик — забрать
    else if (enemy && Math.random() < 0.6) this.aiGoalX = clamp(enemy.x + rand(-280, 280), 60, WORLD_W - 60);
    else this.aiGoalX = clamp(me.x + rand(-450, 450), 60, WORLD_W - 60);            // перемещение
  }

  /* движение ИИ в свой ход: к цели, обходя воду, обрывы и лаву; упёрся —
     прыжок и смена цели; тупик у воды/обрыва — новая цель, а ящик за
     препятствием считается мёртвым (больше не тратим на него ходы).
     Дошёл и ждём таймера выстрела — блуждаем, чтобы не стоять столбом.
     aiDir читает applyCatControl */
  aiThink(dt) {
    const me = this.activeCat();
    if (!me || !me.alive) { this.aiDir = 0; return; }
    let gx = this.aiGoalX;
    const cr = this._aiCrate(me);
    let chasing = false;
    if (cr && !this.aiNoCrate && Math.abs(cr.x - me.x) < 1200) { // ящик важнее плана
      gx = cr.x; chasing = true;
      this.aiChaseT += dt;
      // дотянуться до ящика важнее таймера выстрела
      if (Math.abs(gx - me.x) > 60) this.aiT = Math.max(this.aiT, Math.min(4.0, Math.abs(gx - me.x) / WALK_SPEED));
      if (this.aiChaseT > 4.5) this.aiNoCrate = true; // долго не можем подбежать — бросаем ящик
    } else this.aiChaseT = 0;
    const dx = gx - me.x;
    let dir = Math.abs(dx) > 14 ? Math.sign(dx) : 0;
    let blocked = false;
    if (dir !== 0 && me.onGround) { // в воздухе не «блокируемся»: дуга прыжка уже задана
      const px = me.x + dir * 26;
      blocked = this._inWater(px, me.y + 6) ||          // вода — не идём
        !this.terrain.isSolid(px, me.y + 30) ||         // обрыв/крутой склон — не срываемся
        this.lavas.some(l => Math.abs(l.x - px) < 34 && Math.abs(l.y - me.y) < 46); // своя лава — обходим
      if (blocked) {
        dir = 0;
        if (chasing) { // ящик за водой/обрывом — в мёртовые, не трать на него ходы
          this.aiNoCrate = true;
          this.aiDeadCrates.push(cr.x);
        }
      }
    }
    this.aiDir = dir;
    // тупик: уперлись в воду/обрыв/лаву — ищем обход новой целью
    if (blocked) {
      this.aiBlockedT += dt;
      if (this.aiBlockedT > 0.5) {
        this.aiBlockedT = 0;
        this.aiGoalX = clamp(me.x + rand(-400, 400), 60, WORLD_W - 60);
      }
    } else this.aiBlockedT = 0;
    // дошли до цели, а выстрел ещё не время — блуждаем рядом, а не стоим
    if (dir === 0 && !blocked && !chasing) {
      this.aiWanderT += dt;
      if (this.aiWanderT > 0.4) {
        this.aiWanderT = 0;
        this.aiGoalX = clamp(me.x + rand(-380, 380), 60, WORLD_W - 60);
      }
    } else this.aiWanderT = 0;
    // упёрся в стену (хотим идти, но стоит): прыжок и новая цель
    if (dir !== 0 && Math.abs(me.vx) < 25) {
      this.aiStuckT += dt;
      if (this.aiStuckT > 0.5) {
        this.aiJump = true; this.aiStuckT = 0;
        this.aiGoalX = clamp(me.x + rand(-320, 320), 60, WORLD_W - 60);
      }
    } else this.aiStuckT = 0;
  }

  aiShoot() {
    const me = this.activeCat();
    const target = this.cats.find(c => c.team === 0 && c.alive);
    if (!me || !me.alive || !target) return;
    this.aiDir = 0; this.aiJump = false; // стреляем на месте
    const dTar = dist(me.x, me.y, target.x, target.y);
    /* ситуативно: молоко — когда ранен; валерьянка усыпляет близкого врага
       (его следующий ход сгорает); пузырь распихивает близкого врага.
       Остальное — взвешенный пул: конечное оружие предпочтительнее
       бесконечного, повтор прошлого выстрела штрафуется, авиаудар/лава —
       только вдаль (вблизи подорвали бы себя) */
    let wi = -1;
    if (me.hp < 45 && me.ammo[MILK_WI] > 0 && Math.random() < 0.5) wi = MILK_WI;
    if (wi < 0 && dTar < 260) {
      const val = WEAPONS.findIndex(w => w.key === 'valerian');
      const bal = WEAPONS.findIndex(w => w.field === 'push');
      if (val >= 0 && me.ammo[val] > 0 && !target.sleeping && Math.random() < 0.45) wi = val;
      else if (bal >= 0 && me.ammo[bal] > 0 && Math.random() < 0.3) wi = bal;
    }
    /* молния: баллистика не нужна — tryFire сам возьмёт ближайшего врага
       целью (fallbackAirTarget); берём с вероятностью, если заряд есть */
    if (wi < 0 && Math.random() < 0.5) {
      const zwi = WEAPONS.findIndex(w2 => w2.zap);
      if (zwi >= 0 && me.ammo[zwi] > 0) wi = zwi;
    }
    if (wi < 0) {
      const pool = [], wts = [];
      WEAPONS.forEach((w, i) => {
        if (!w.ai || i === MILK_WI || w.zap || !(me.ammo[i] > 0)) return;
        if ((w.plane || w.lava) && dTar < 320) return;
        let wt = w.ammo === Infinity ? 1 : 3;
        if (i === this.aiLastW) wt *= 0.3; // не одно и то же подряд
        pool.push(i); wts.push(wt);
      });
      if (pool.length) wi = aiWeightedPick(pool, wts);
    }
    if (wi < 0) { this.skipTurn(); return; }
    this.aiLastW = wi;
    if (wi === MILK_WI) { // вылить молоко себе под лапы
      this.tryFire(1, -Math.PI / 2 + rand(-0.25, 0.25), rand(18, 32), MILK_WI);
      return;
    }
    const w = WEAPONS[wi];
    if (w.zap) { // молния: угол не важен — целью станет ближайший враг
      this.tryFire(1, rand(-Math.PI, -0.2), 50, wi);
      return;
    }
    let best = null, bestD = 1e9;
    for (let angDeg = -176; angDeg <= -6; angDeg += 4) {
      for (let pw = 22; pw <= 100; pw += 8) {
        const d = this.simShotDistance(me, target, angDeg * Math.PI / 180, pw, w);
        if (d < bestD) { bestD = d; best = { a: angDeg, p: pw }; }
      }
    }
    if (!best) best = { a: -45, p: 60 };
    const noise = bestD < 70 ? 2.5 : 6;
    const a = (best.a + rand(-noise, noise)) * Math.PI / 180;
    const pw = clamp(best.p + rand(-6, 6), 15, 100);
    this.tryFire(1, a, pw, wi);
  }

  simShotDistance(cat, target, angle, power, w) {
    const v = lerp(w.minV, w.maxV, power / 100);
    let x = cat.x + Math.cos(angle) * 24, y = cat.y - 4 + Math.sin(angle) * 24;
    let vx = Math.cos(angle) * v, vy = Math.sin(angle) * v;
    const dt = 1 / 30;
    let best = dist(x, y, target.x, target.y);
    for (let i = 0; i < 240; i++) {
      vx += this.wind * 30 * w.wind * dt;
      vy += GRAV * w.grav * dt;
      x += vx * dt; y += vy * dt;
      const d = dist(x, y, target.x, target.y);
      if (d < best) best = d;
      if (best < 8) return best;
      if (this.terrain.isSolid(x, y)) return best;
      if (y > WORLD_H + 100 || x < -200 || x > WORLD_W + 200) return best;
    }
    return best;
  }

  /* ---------- гость: интерполяция снапшотов ---------- */

  updateGuest(dt) {
    this.updateCharge(dt); // заряд силы растёт и у гостя (иначе выстрел всегда минимальный)
    if (this.holdT > 0) this.holdT = Math.max(0, this.holdT - dt);
    const k = Math.min(1, dt * 14);
    for (const c of this.cats) {
      c.x += (c.tx - c.x) * k;
      c.y += (c.ty - c.y) * k;
      c.tailT += dt * 2.2;
      c.blinkT -= dt;
      if (c.blinkT <= 0) { c.blink = 0.13; c.blinkT = rand(2.5, 6); }
      c.blink = Math.max(0, c.blink - dt);
      c.hurtT = Math.max(0, c.hurtT - dt);
      c.squashT = Math.max(0, c.squashT - dt);
      c.recoilT = Math.max(0, c.recoilT - dt);
    }
    for (const p of this.projectiles) { // экстраполяция между снапшотами
      /* приземлившиеся/якоренные стоят; летящий супер-жук (st=2) и оса
         (st=4) несутся постоянной скоростью — экстраполируем, иначе у
         наблюдателя они дёргались бы рывками по 12-26 px на каждый
         снапшот (520 px/с × 50 мс у жука, 230 px/с × 50 мс у осы) */
      if (p.st && !(p.st === 2 && WEAPONS[p.w].bug) && !(p.st === 4 && WEAPONS[p.w].hive)) continue;
      p.x += (p.vx || 0) * dt;
      p.y += (p.vy || 0) * dt;
    }
    for (const pl of this.planes) pl.x += (pl.vx || 0) * dt;
    for (const cr of this.crates) { // ящики: к целям из снапшота
      cr.x += (cr.tx - cr.x) * k;
      cr.y += (cr.ty - cr.y) * k;
    }
    if (this.pointer) { // точка указки: к позиции из снапшота
      this.pointer.x += (this.pointer.tx - this.pointer.x) * k;
      this.pointer.y += (this.pointer.ty - this.pointer.y) * k;
    }
  }

  /* ---------- камера ---------- */

  updateCamera(dt) {
    if (this.state === 'menu' || !this.terrain) return;
    /* Режим следования: активный кот идёт — камера фокусируется на нём,
       после остановки ещё CAM_FOLLOW_T залипает на коте. Ходьба меряется
       скоростью по позиции, а не vx: так же работает у наблюдателя
       (позиции кота у гостя лерпятся снапшотами, vx по сети не едет).
       Таймер тикает ДО guard'а holdT/camFree — в окно заморозки он не должен
       уезжать замороженным на старом значении */
    this.camFollowT = Math.max(0, this.camFollowT - dt);
    const fc = this.activeCat();
    if (fc && fc.alive && this.phase === 'aim') {
      if (fc.team !== this._cfT || fc.idx !== this._cfI) { // сменился кот — без фантомного шага
        this._cfT = fc.team; this._cfI = fc.idx; this._cfX = fc.x;
      } else if (Math.abs(fc.x - this._cfX) > 40 * dt) this.camFollowT = CAM_FOLLOW_T;
      this._cfX = fc.x;
    }
    /* Рейлган: после выстрела камера ПОСЛЕДОВАТЕЛЬНО показывает пораженных
       котов (по RAIL_CAM_T секунд на каждого, лерп к следующему). Ветка
       СТАРШЕ отхода и guard'а camFree: кот может убегать, а settle у
       рейлгана начинается с первого кадра (снарядов нет — camFree=true
       сразу), и камера обязана показать жертвы луча, а не беглеца.
       Закончится, когда список кончится или сменится ход (railCam сбрасывается
       в passTurn/nextTurn/endMatch) */
    if (this.railCam && this.railCam.list.length && this.phase === 'flight') {
      const rc = this.railCam;
      if (fc) this._rtX = fc.x; // трекер отхода не копит старую дистанцию
      rc.t -= dt;
      if (rc.t <= 0) { rc.i++; rc.t = RAIL_CAM_T; }
      if (rc.i >= rc.list.length) this.railCam = null;
      else {
        const h = rc.list[rc.i];
        const k = Math.min(1, dt * 6);
        this.cam.x += (clamp(h.x - VIEW_W / 2, 0, WORLD_W - VIEW_W) - this.cam.x) * k;
        this.cam.y += (clamp(h.y - VIEW_H / 2 - 40, 0, WORLD_H - VIEW_H) - this.cam.y) * k;
        return;
      }
    }
    /* «отход» (окно открыто выстрелом): пока активный кот БЕЖИТ — камера
       ведёт его; стоит — не мешаем: ниже снаряд/воронка (фолбэк-цепочка и
       camFree). Ветка СТАРШЕ guard'а camFree: в хвосте отхода камера уже
       заморожена на воронке, а кот мог побежать — она обязана отмерзнуть.
       Ходьба меряется скоростью позиции (работает и у наблюдателя: позиции
       лерпятся снапшотами, vx по сети не едет) */
    if (this.retreatT > 0 && fc && fc.alive) {
      const running = Math.abs(fc.x - this._rtX) > 40 * dt;
      this._rtX = fc.x;
      if (running) {
        const k = Math.min(1, dt * 4.5);
        this.cam.x += (clamp(fc.x - VIEW_W / 2, 0, WORLD_W - VIEW_W) - this.cam.x) * k;
        this.cam.y += (clamp(fc.y - VIEW_H / 2 - 40, 0, WORLD_H - VIEW_H) - this.cam.y) * k;
        return;
      }
    } else if (fc && fc.alive) this._rtX = fc.x; // окно закрыто — трекер не «заряжается» старым
    if (this.holdT > 0 || this.camFree) return; // камера стоит на месте взрыва
    /* зарядка молнии: камера СРАЗУ центрируется на точке будущего удара —
       выстрел виден до разряда (стрелявшему и наблюдателю одинаково:
       zapPending ставится в tryFire и из события zapWarn). Снап, не лерп:
       «сразу» — и за 0.5 с зарядки камера уже на месте */
    if (this.zapPending) {
      this.cam.x = clamp(this.zapPending.x - VIEW_W / 2, 0, WORLD_W - VIEW_W);
      this.cam.y = clamp(this.zapPending.y - VIEW_H / 2 - 40, 0, WORLD_H - VIEW_H);
      return;
    }
    /* режим следования СТАРШЕ любых прицельных веток — в том числе свободных
       (авиаудар/молния): начало хода или идущий кот — камера плавно летит
       к активному коту и держит его CAM_FOLLOW_T после остановки */
    if (this.camFollowT > 0 && this.phase === 'aim' && fc && fc.alive) {
      const k = Math.min(1, dt * 4.5);
      this.cam.x += (clamp(fc.x - VIEW_W / 2, 0, WORLD_W - VIEW_W) - this.cam.x) * k;
      this.cam.y += (clamp(fc.y - VIEW_H / 2 - 40, 0, WORLD_H - VIEW_H) - this.cam.y) * k;
      return;
    }
    /* авиаудар/лава/молния/телепорт/котаклизм/квантовый котик: камера следует за прицелом,
       а не за котом — пропорциональная прокрутка карты за мышью: скорость ∝
       отклонению курсора от центра. Котику — обязательно: обмен часто
       с дальним котом, окно «кот + стрелка» его бы не показало. Рейлгану —
       НЕТ: прицел у него общий (окно «кот + стрелка», как у базуки) */
    const wAim = WEAPONS[this.selectedWeapon];
    if ((wAim.plane || wAim.lava || wAim.zap || wAim.teleport || wAim.meteor || wAim.swap) && this.phase === 'aim' && this.canLocalControl()) {
      const s = this.cursorNorm();
      if (s) {
        const dz = 0.06;
        // ax/ay зажимает: курсор мог уйти за край canvas (слушатель на window)
        const ax = Math.min(1, Math.abs(s.nx) > dz ? (Math.abs(s.nx) - dz) / (0.5 - dz) : 0);
        const ay = Math.min(1, Math.abs(s.ny) > dz ? (Math.abs(s.ny) - dz) / (0.5 - dz) : 0);
        this.cam.x = clamp(this.cam.x + Math.sign(s.nx) * ax * 950 * dt, 0, WORLD_W - VIEW_W);
        this.cam.y = clamp(this.cam.y + Math.sign(s.ny) * ay * 700 * dt, 0, WORLD_H - VIEW_H);
        return;
      }
    }
    /* прицеливание обычным оружием: фокус стремится ВСТАТЬ ПО СЕРЕДИНЕ МЕЖДУ
       КОТОМ И КУРСОРОМ (камера плавно летит к этой точке), но ЗАЖАТ окном
       «кот + стрелка орудия (с наконечником; у пулемёта — веер пуль 160) +
       запас M» — стрелки не уезжают за край кадра. Балка исключена: её превью
       и так живёт у курсора. Квантовый котик исключён: его «прицел» — коты на
       карте, прокрутка свободная (как у авиаудара). Динамит исключён: шашка
       всегда встаёт вплотную к коту (кольца будущего взрыва в превью больше
       нет) — камера просто держит кота. Рейлган НЕ исключён: прицел у него
       общий, окно «кот + стрелка» как у базуки. Курсор рядом с котом —
       середина ≈ кот, камера центрируется на коте */
    const wSel = WEAPONS[this.selectedWeapon];
    if (this.phase === 'aim' && this.canLocalControl() && !wSel.build && !wSel.plane && !wSel.lava && !wSel.zap && !wSel.teleport && !wSel.meteor && !wSel.swap && !wSel.dynamite) {
      const c = this.activeCat();
      const cur = this.worldFromScreen(this.aim.screen);
      if (cur && c && c.alive) {
        const M = 30; // запас от стрелки до края кадра
        // Рыбомёт (fixedPow): стрелка всегда на максимуме — окно считаем
        // от полной длины, иначе камера резала бы её край
        const reach = wSel.burst ? 160 : 34 + (wSel.fixedPow ? 100 : (this.aim.charging ? this.aim.power : 50)) * 0.9 + 14;
        const a = this.aim.angle;
        const ex = c.x + Math.cos(a) * reach, ey = c.y - 4 + Math.sin(a) * reach;
        const loX = clamp(Math.max(c.x, ex) + M - VIEW_W, 0, WORLD_W - VIEW_W);
        const hiX = clamp(Math.min(c.x, ex) - M, 0, WORLD_W - VIEW_W);
        const loY = clamp(Math.max(c.y, ey) + M - VIEW_H, 0, WORLD_H - VIEW_H);
        const hiY = clamp(Math.min(c.y, ey) - M, 0, WORLD_H - VIEW_H);
        const k = Math.min(1, dt * 4.5);
        const tx = clamp((c.x + cur.x) / 2 - VIEW_W / 2, loX, hiX);
        const ty = clamp((c.y + cur.y) / 2 - VIEW_H / 2 - 40, loY, hiY);
        this.cam.x += (tx - this.cam.x) * k;
        this.cam.y += (ty - this.cam.y) * k;
        return;
      }
    }
    /* авиаудар в полёте: сначала за самолётом, затем за бомбами по очереди сброса.
       Развозка важнее: падающий ящик камера держит сразу, после приземления —
       ещё crateCamT секунд, чтобы игроки нашли ящик на карте */
    let f = null;
    const bombs = this.projectiles.filter(p => p.kind === 'bomb');
    const fallCrate = this.crates.find(cr => !cr.landed);
    if (this.phase === 'pointer' && this.pointer) {
      f = this.pointer; // указка: камера за точкой-приманкой
    } else if (fallCrate) {
      f = fallCrate;
    } else if (this.crateCamT > 0 && this.crates.length && this.crates[this.crates.length - 1].landed) {
      f = this.crates[this.crates.length - 1];
    } else if (bombs.length) {
      bombs.sort((a, b) => (a.dropIdx || 0) - (b.dropIdx || 0));
      f = bombs[0];
    } else if (this.lavaBlobs.length) {
      f = this.lavaBlobs[0]; // падающие сгустки лавы
    } else {
      // самолёт-развозку камера ведёт только во время её фазы (до сброса);
      // в других фазах она бы уводила камеру от кота. Самолёт, сбросивший
      // ВСЁ, камера тоже не ведёт: та остаётся на месте удара (бомбы/сгустки/
      // ящик), а опустошённый бомбардировщик вылетает из кадра сам и исчезает
      // вне вида (updatePlanes) — по образцу развозки, без «погони за пустым
      // небом». У самолёта наблюдателя drops по сети не едет (пустой массив) —
      // такой ведём как раньше, иначе наблюдатель не увидел бы подлёт удара
      const airPlanes = this.planes.filter(pl => !pl.drops.length ||
        ((pl.kind !== 'supply' || this.phase === 'supply') && pl.done < pl.drops.length));
      if (airPlanes.length) { f = airPlanes[0]; }
      else {
        // иначе за последним ЛЕТЯЩИМ снарядом; лежащая мина камеру не удерживает
        for (let i = this.projectiles.length - 1; i >= 0; i--) {
          const q = this.projectiles[i];
          if ((WEAPONS[q.w].mine || WEAPONS[q.w].cuke || WEAPONS[q.w].spring) && q.st === 2) continue;
          f = q; break;
        }
        /* снарядов нет, но физика ещё жива: подброшенный взрывом кот летит —
           камера ведёт его полёт и приземление (ход в это время держится —
           settle ждёт приземления, так что на следующего кота камера не
           переключится).
           Только у симулятора: у наблюдателя onGround не синхронизирован
           (застывшее значение) — там прежний фолбэк на активного кота */
        if (!f && this.isSim() && this.phase === 'flight') f = this._airCats()[0] || null;
        f = f || this.activeCat();
      }
    }
    if (!f) return;
    const tx = clamp(f.x - VIEW_W / 2, 0, WORLD_W - VIEW_W);
    const ty = clamp(f.y - VIEW_H / 2 - 40, 0, WORLD_H - VIEW_H);
    const k = Math.min(1, dt * 4.5);
    this.cam.x += (tx - this.cam.x) * k;
    this.cam.y += (ty - this.cam.y) * k;
  }

  /* ---------- частицы и всплывашки ---------- */

  /* colors — необязательная палитра (pick из массива); без неё — дефолт по типу */
  spawnParticles(kind, x, y, n, colors) {
    for (let i = 0; i < n; i++) {
      if (this.particles.length > 420) break;
      const a = rand(TAU), sp = rand(30, 160);
      this.particles.push({
        kind, x, y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - rand(20, 90),
        life: 0, max: rand(0.5, 1.1), size: rand(2, 5),
        color: colors ? pick(colors) : (kind === 'fur' ? pick(['#e8a24c', '#d98f3e', '#f2b968', '#c9c9c9', '#eeeeee']) : '#9a7b5a'),
      });
    }
  }

  spawnExplosionFx(x, y, r) {
    this.particles.push({ kind: 'flash', x, y, vx: 0, vy: 0, life: 0, max: 0.18, size: r * 1.15, color: '#fff3c0' });
    // ударная волна: расходящееся кольцо (визуал, по земле не бьёт)
    this.particles.push({ kind: 'ring', x, y, vx: 0, vy: 0, life: 0, max: 0.35, size: r, color: '#ffffff' });
    for (let i = 0; i < 20; i++) {
      const a = rand(TAU), sp = rand(60, 340) * (r / 60);
      this.particles.push({
        kind: 'fire', x: x + Math.cos(a) * rand(r * 0.3), y: y + Math.sin(a) * rand(r * 0.3),
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60,
        life: 0, max: rand(0.3, 0.7), size: rand(4, 11),
        color: pick(['#ffd25c', '#ff9d3c', '#ff6b35', '#ffe9a0']),
      });
    }
    for (let i = 0; i < 10; i++) {
      this.particles.push({
        kind: 'smoke', x: x + rand(-r * 0.5, r * 0.5), y: y + rand(-r * 0.5, r * 0.5),
        vx: rand(-30, 30), vy: rand(-70, -20),
        life: 0, max: rand(0.8, 1.6), size: rand(10, 22), color: '#5a5a66',
      });
    }
    for (let i = 0; i < 12; i++) {
      const a = rand(-Math.PI, 0), sp = rand(120, 380);
      this.particles.push({
        kind: 'dirt', x, y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0, max: rand(0.6, 1.3), size: rand(3, 7), color: pick(['#8a5a33', '#6e4527', '#a2703f']),
      });
    }
  }

  spawnMilkFx(x, y) {
    for (let i = 0; i < 16; i++) {
      const a = rand(-Math.PI, 0), sp = rand(60, 260);
      this.particles.push({
        kind: 'drop', x, y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0, max: rand(0.5, 1.0), size: rand(3, 7), color: pick(['#ffffff', '#eef4ff', '#dce8ff']),
      });
    }
  }

  spawnDeathFx(cat, cause) {
    this.spawnParticles('fur', cat.x, cat.y, 14);
    this.particles.push({ kind: 'soul', x: cat.x, y: cat.y - 10, vx: 0, vy: -55, life: 0, max: 1.6, size: 22, color: '#ffffff' });
    // причина смерти в скобках — чем закончился кот, видно на месте, а не только на финальном экране
    const word = cause && DEATH_CAUSE_WORD[cause];
    this.addFloater(cat.x, cat.y - 52, cat.name + ' — в котский раж!' + (word ? ' (' + word + ')' : ''), '#ffb0b0');
  }

  /* конфетти победы: сыплется сверху по всему кадру (локально, у победившей
     стороны — endMatch решает, кому показывать). gold=true — золотой залп
     «MVP матча» для финального экрана (та же физика порхания, только палитра
     золотая и кусков побольше); зовётся из main.js, когда оверлей финального
     экрана появляется строкой «🏆 MVP матча». Вызовы со старыми тремя
     аргументами (endMatch) не изменились — палитра по умолчанию */
  spawnConfetti(x0, x1, yTop, gold) {
    const pal = gold
      ? ['#ffd479', '#ffb35c', '#fff3c4', '#ffe9b0', '#ffffff', '#f6c453']
      : ['#ff6b6b', '#ffd479', '#6fdc6f', '#7db4ff', '#e88ec7', '#ffffff', '#ffb35c'];
    const n = gold ? 130 : 90;
    for (let i = 0; i < n; i++) {
      this.particles.push({
        // спавним чуть выше кадра и роняем быстро — иначе успевают
        // истлеть, не попадя в экран
        kind: 'confetti', x: rand(x0, x1), y: yTop - rand(10, 220),
        vx: rand(-40, 40), vy: rand(150, 300),
        life: 0, max: rand(2.4, 3.8), size: rand(4, 7),
        color: pick(pal),
      });
    }
  }

  /* кот утонул: брызги у поверхности и светлая душа */
  spawnDrownFx(cat) {
    this.spawnWaterSplashFx(cat.x, OCEAN_Y + 4, 20);
    this.particles.push({ kind: 'soul', x: cat.x, y: OCEAN_Y - 14, vx: 0, vy: -55, life: 0, max: 1.6, size: 22, color: '#ffffff' });
    this.addFloater(cat.x, OCEAN_Y - 56, cat.name + ' — утонул!', '#9fd8ff');
  }

  /* тост «<кот> уходит(ят) под воду…» — общий для симулятора и наблюдателя
     (наблюдателю его «озвучивает» событие die с water:true). Настоящее
     время вместо прошедшего: имена коты могут быть любыми, а рода у
     имён нет — «утоп/утонула» честно не выбрать */
  _drownToastText(cats) {
    return cats.map(c => c.name).join(', ') + (cats.length > 1 ? ' уходят под воду…' : ' уходит под воду…');
  }

  /* Приземление кота: облачко пыли из-под лап + глухой удар о землю.
     vy — скорость касания: чем тяжелее падение, тем гуще пыль и громче звук;
     падение с уроном (порог 820, как в updateCats) ещё и коротко трясёт кадр.
     Вызывается симулятором сразу (updateCats) и наблюдателем по событию
     'land' (applySnapshot) — эффект видят обе стороны мультиплеера. */
  spawnLandFx(c, vy) {
    const hard = clamp((vy - LAND_FX_VY) / 600, 0, 1); // 0 — мягкий спуск, 1 — падение с неба
    const n = 3 + Math.round(hard * 5);
    for (let i = 0; i < n; i++) {
      if (this.particles.length > 420) break; // тот же потолок, что у spawnParticles
      const side = i % 2 === 0 ? -1 : 1; // пыль разлетается в обе стороны от лап
      this.particles.push({
        kind: 'puff', x: c.x + side * rand(3, 11), y: c.y + c.r - 2,
        vx: side * rand(24, 80) * (0.6 + hard), vy: rand(-38, -10) * (0.7 + hard * 0.6),
        life: 0, max: rand(0.35, 0.6), size: rand(3, 5) + hard * 2, color: '#c9b28c',
      });
    }
    if (vy > 700) this.spawnParticles('dirt', c.x, c.y + c.r - 4, 5); // тяжёлое падение — горстка земли
    Sfx.thud(0.25 + hard * 0.75);
    if (vy > 820) this.shake = Math.min(20, this.shake + 5);
  }

  /* Вспышка выстрела у дула: конус искр из ствола + тёплая вспышка + дымок.
     heavy — тяжёлое оружие (базука/тяжёлый корм/клубок/мина): ярче и крупнее,
     дыма гуще, и кадр коротко толкает (отдача читается периферийным зрением).
     Вызывается симулятором сразу (tryFire) и наблюдателем по событию 'shot'
     (applySnapshot) — картинка одинакова у обеих сторон мультиплеера. */
  spawnMuzzleFx(x, y, ang, heavy) {
    const n = heavy ? 7 : 4;
    for (let i = 0; i < n; i++) {
      if (this.particles.length > 420) break; // тот же потолок, что у spawnParticles
      const a = ang + rand(-0.5, 0.5);
      const sp = rand(heavy ? 130 : 80, heavy ? 330 : 210);
      this.particles.push({
        kind: 'spark', x, y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0, max: rand(0.12, 0.28), size: rand(2, heavy ? 4.5 : 3.5),
        color: pick(['#ffd25c', '#ff9d3c', '#ffe9a0']),
      });
    }
    this.particles.push({ kind: 'flash', x, y, vx: 0, vy: 0, life: 0, max: heavy ? 0.2 : 0.14, size: heavy ? 26 : 15, color: '#fff3c0' });
    /* Дымок из ствола: тонкие клубы тянутся по направлению выстрела и взмывают
       (тип 'smoke' — подъём и рост в updateParticles); у тяжёлого гуще и живёт
       дольше. Светло-серый — читается и на небе, и в тьме пещеры. */
    const ns = heavy ? 3 : 2;
    for (let i = 0; i < ns; i++) {
      if (this.particles.length > 420) break; // тот же потолок
      const a = ang + rand(-0.3, 0.3);
      const sp = rand(heavy ? 40 : 26, heavy ? 88 : 58);
      this.particles.push({
        kind: 'smoke',
        x: x + Math.cos(a) * rand(2, 9), y: y + Math.sin(a) * rand(2, 9),
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - rand(8, 20),
        life: 0, max: rand(heavy ? 0.7 : 0.55, heavy ? 1.15 : 0.85),
        size: rand(heavy ? 4 : 3, heavy ? 6.5 : 4.5),
        color: pick(['#9aa0ab', '#b3b8c1']),
      });
    }
    // короткий толчок кадра под тяжёлый выстрел (затухает за ~0.1 с)
    if (heavy) this.shake = Math.min(20, this.shake + 3);
  }

  /* Искры с торцов балки при установке: визуальное продолжение стального
     «шшш-звинга» (Sfx.beamSet) — из обоих торцов балки вылетают искры,
     а кадр коротко толкает (±2 px): установка чувствуется даже
     периферийным зрением. Вызывается симулятором сразу (placeBeam) и наблюдателем по
     операции 'beam' (applySnapshot) — картинка одинакова у обеих сторон
     мультиплеера, протокол не тронут. */
  spawnBeamFx(x, y, ang) {
    const cos = Math.cos(ang), sin = Math.sin(ang);
    for (const s of [-1, 1]) { // оба торца балки
      const ex = x + cos * s * BEAM_LEN / 2;
      const ey = y + sin * s * BEAM_LEN / 2;
      for (let i = 0; i < 4; i++) {
        if (this.particles.length > 420) break; // тот же потолок, что у spawnParticles
        // искры сыплются наружу от торца: вдоль продолжения балки + разлёт,
        // с лёгким подбросом вверх — осыпаются с гравитацией (ветка spark)
        const a = ang + (s > 0 ? 0 : Math.PI) + rand(-0.9, 0.9);
        const sp = rand(90, 260);
        this.particles.push({
          kind: 'spark', x: ex, y: ey,
          vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - rand(20, 90),
          life: 0, max: rand(0.18, 0.4), size: rand(1.5, 3.5),
          color: pick(['#ffe9a0', '#ffd25c', '#fff7d6', '#ff9d3c']),
        });
      }
    }
    // лёгкий толчок кадра: тяжёлую балку забивали в грунт (затухает за ~0.06 с)
    this.shake = Math.min(20, this.shake + 2);
  }

  /* ---------- рейлган ---------- */

  /* Мгновенный прошивающий луч: грунт и коты прожигаются НАСКВОЗЬ (кратеров
     нет — луч не взрыв). Урон растёт линейно с дистанцией: cfg.dmg0 вплотную
     до cfg.dmg1 на cfg.dist px (три стандартных экрана). Попадание точное:
     проекция кота на луч + перпендикулярная дистанция до тела (c.r + 3 —
     толщина луча); стрелок (self) исключён — выстрел себе под лапы не
     разорвать. Попадания сортируются по дистанции (камера показывает в этом
     порядке). Урон применяется ЗДЕСЬ (damageCat с авторством owner/ownerIdx —
     команда и личный dmg для MVP); метод зовёт ТОЛЬКО симулятор (tryFire):
     наблюдатель урон не проигрывает (hp приедет снапшотом — конвенция всего
     оружия), он воспроизводит лишь визуал из события 'rail'. Возвращает
     {ang, ex, ey, hits:[{c, t, dmg, x, y}]} — ex/ey конец луча (даль границ
     мира, не более dist) */
  railgunCast(sx, sy, ang, w, owner, ownerIdx, self) {
    const cfg = w.railgun;
    const dx = Math.cos(ang), dy = Math.sin(ang);
    const len = railgunRayLen(sx, sy, dx, dy, cfg.dist);
    const hits = [];
    for (const c of this.cats) {
      if (!c.alive || c === self) continue;
      const vx = c.x - sx, vy = c.y - sy;
      const t = vx * dx + vy * dy;          // проекция на направление луча
      if (t < 0 || t > len) continue;
      const rr = c.r + 3;                    // тело кота + толщина луча
      if (vx * vx + vy * vy - t * t > rr * rr) continue; // перпендикуляр мимо
      const dmg = Math.round(cfg.dmg0 + (cfg.dmg1 - cfg.dmg0) * (Math.min(t, cfg.dist) / cfg.dist));
      hits.push({ c, t, dmg, x: sx + dx * t, y: sy + dy * t });
    }
    hits.sort((a, b) => a.t - b.t);
    for (const h of hits) this.damageCat(h.c, h.dmg, owner, 'boom', ownerIdx);
    return { ang, ex: sx + dx * len, ey: sy + dy * len, hits };
  }

  /* Визуал выстрела рейлгана: сам луч (this.beams — тает за RAIL_BEAM_T),
     синие искры у дула и в каждой точке попадания, короткий толчок кадра.
     Звук отдельный (Sfx.railgun — играет вызывающая сторона: симулятор в
     tryFire, наблюдатель из события 'rail'). Вызывается симулятором и
     наблюдателем — картинка одинакова на обеих сторонах, протокол не тронут */
  _railFx(sx, sy, ang, w, hitCats) {
    const dx = Math.cos(ang), dy = Math.sin(ang);
    const len = railgunRayLen(sx, sy, dx, dy, w.railgun.dist);
    this.beams.push({ x: sx, y: sy, ang, ex: sx + dx * len, ey: sy + dy * len, t: 0 });
    this.spawnParticles('spark', sx + dx * 22, sy + dy * 22, 6, RAIL_SPARK); // вспышка у дула
    for (const c of hitCats) this.spawnParticles('spark', c.x, c.y, 4, RAIL_SPARK);
    this.shake = Math.min(20, this.shake + 4); // короткий толчок кадра (как у балки, громче)
  }

  /* Пролом в море: взрыв соединил полость с океаном — брызги у места
     пролома и вдоль верха затапливаемой пещеры + всплеск. Сам уровень
     растёт в terrain.updateFloods (тикает из update — обе стороны MP
     детектят затопление локально из тех же операций, протокол не тронут);
     кот в затапливаемой пещере тонет по мере прихода воды (маска) */
  _floodFx(fl, x, y) {
    /* вызывающие передают то результат terrain.explode/beamHole ({removed, floods}),
       то массив областей затопления напрямую — нормализуем (иначе объект
       проваливался бы по !fl.length и всплеск не играл) */
    const regs = fl && fl.floods ? fl.floods : fl;
    if (!regs || !regs.length) return;
    Sfx.splash();
    this.spawnWaterSplashFx(x, Math.max(y, OCEAN_Y + 4), 12);
    for (const f of regs) {
      const n = clamp(((f.x1 - f.x0) / 70) | 0, 2, 7);
      for (let i = 0; i < n; i++) {
        this.spawnWaterSplashFx(rand(f.x0 + 6, f.x1 - 6), f.yTop + 8, 3);
      }
    }
  }

  /* всплеск в воде (снаряд тонул или кот падал) */
  spawnWaterSplashFx(x, y, n) {
    n = n || 10;
    for (let i = 0; i < n; i++) {
      const a = rand(-Math.PI, 0), sp = rand(80, 320);
      this.particles.push({
        kind: 'drop', x: x + rand(-6, 6), y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0, max: rand(0.5, 1.0), size: rand(3, 7),
        color: pick(['#bfe3ff', '#8ec9f5', '#ffffff']),
      });
    }
  }

  addFloater(x, y, text, color) {
    this.floaters.push({ x, y, text, color, life: 0, max: 1.3 });
  }

  /* анимации смерти сундуков — чисто визуальные, крутятся у обеих сторон:
     open — крышка открывается и сундук тает; bite — зубастая крышка хлопает
     как челюсть (звук «хрум» и щепки в момент захлопывания) */
  updateChestFx(dt) {
    for (let i = this.chestFx.length - 1; i >= 0; i--) {
      const fx = this.chestFx[i];
      const prev = fx.t;
      fx.t += dt;
      if (fx.kind === 'bite' && prev < 0.55 && fx.t >= 0.55) {
        this.spawnParticles('dirt', fx.x, fx.y - 6, 4);
        Sfx.meow(1.5, 0.1, 0.12); // «хрум»
      }
      if (fx.t >= (fx.kind === 'bite' ? 1.0 : 0.8)) this.chestFx.splice(i, 1);
    }
  }

  updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.max) { this.particles.splice(i, 1); continue; }
      if (p.kind === 'fire') { p.vy += 300 * dt; p.vx *= 1 - 1.5 * dt; }
      else if (p.kind === 'smoke') { p.vy -= 20 * dt; p.size += 14 * dt; }
      else if (p.kind === 'trail') { p.vx *= 1 - 3 * dt; p.vy *= 1 - 3 * dt; } // точка хвоста тормозит, не улетает с траектории
      else if (p.kind === 'spark') { p.vy += 500 * dt; p.vx *= 1 - 2 * dt; }
      else if (p.kind === 'confetti') {
        p.vy = Math.min(240, p.vy + 160 * dt);
        p.x += Math.sin(p.life * 5 + p.size * 3) * 36 * dt; // конфетти порхает
      }
      else if (p.kind === 'dirt' || p.kind === 'drop' || p.kind === 'fur') {
        p.vy += 800 * dt;
        if (this.terrain && this.terrain.isSolid(p.x, p.y + p.size)) {
          p.vy = -p.vy * 0.35; p.vx *= 0.7; p.y -= 2;
          if (Math.abs(p.vy) < 30) p.vy = 0;
        }
      } else if (p.kind === 'soul') {
        p.x += Math.sin(p.life * 6) * 22 * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      f.life += dt;
      f.y -= 42 * dt;
      if (f.life >= f.max) this.floaters.splice(i, 1);
    }
  }

  /* ---------- сеть ---------- */

  buildSnapshot() {
    const snap = {
      s: 'f',
      w: +this.wind.toFixed(2),
      ph: this.phase,
      tt: this.turnTeam, ti: this.turnIdx,
      tl: Math.max(0, Math.ceil(this.timer)),
      po: this.pendingOver,
      hd: this.holdT > 0 ? 1 : 0, // камера держит между ходами — гость морозит тоже
      cf: this.camFree ? 1 : 0,   // камера свободна (стоит на месте взрыва)
      rt: +this.retreatT.toFixed(1), // «отход»: остаток секунд (countdown в HUD наблюдателя)
      /* 9-е поле — dmg: урон, нанесённый котом («MVP матча»). Старый клиент
         лишнее поле проигнорирует; новый со старым хостом a[8] не получит —
         guard в applySnapshot оставит локальное значение */
      c: this.cats.map(c => [c.team, c.idx, Math.round(c.x), Math.round(c.y), c.hp, c.alive ? 1 : 0, c.face, c.sleeping ? 1 : 0, Math.round(c.dmg)]),
      /* 8-е поле — owner (команда): гостю нужен для bugRunner()'а
         (второй клик — взлёт жука) и прочих фильтров по стороне;
         9-е — fuseT: десятые остатка замедлителя мины (−1 = не заведена;
         старый клиент лишнее поле проигнорирует, новый со старым хостом
         поля не получит — у наблюдателя просто не будет отсчёта) */
      p: this.projectiles.map(p => [p.w, Math.round(p.x), Math.round(p.y), Math.round(p.vx), Math.round(p.vy), p.fuse !== undefined ? +p.fuse.toFixed(1) : -1, p.st || 0, p.owner | 0, p.fuseT > 0 ? +p.fuseT.toFixed(1) : -1]),
      pl: this.planes.map(pl => [pl.w, Math.round(pl.x), Math.round(pl.y), Math.round(pl.vx), pl.dir, pl.done, pl.kind === 'supply' ? 1 : 0]),
      /* 5-е поле — golden: золотой ящик (секретное оружие). Старый клиент
         лишнее поле проигнорирует; новый со старым хостом не получит его —
         a[4] undefined → обычный ящик */
      sc: this.crates.map(cr => [Math.round(cr.x), Math.round(cr.y), cr.landed ? 1 : 0, cr.mimic ? 1 : 0, cr.golden ? 1 : 0]),
      lb: this.lavas.map(l => [Math.round(l.x), Math.round(l.y), l.turns, l.seed]),
      /* скользкие слои мыла: [x, y, seed] — наблюдатель перерисовывает
         плёнки из списка (слой живой: форма из seed, поверхность колонки —
         из местного ландшафта). Старый клиент поле проигнорирует */
      sl: this.slips.map(s => [s.x, s.y, s.seed]),
      pt: this.pointer ? [Math.round(this.pointer.x), Math.round(this.pointer.y), +this.pointer.t.toFixed(1), this.pointer.team, this.pointer.idx, this.pointer.w] : null,
      o: this.net.pendingOps,
      e: this.net.pendingEvents,
      am: this.net.pendingAmmo,
    };
    /* жетон симуляции шлёт только хост: tk:1 — «теперь симулирует гость»,
       tk:0 — «симулирую я». В снапшотах гостя поля нет — жетон гостя хост
       знает по {k:'ret'} и сторожу */
    if (this.mode === 'host') snap.tk = this.net.tokenToGuest ? 1 : 0;
    this.net.pendingOps = [];
    this.net.pendingEvents = [];
    this.net.pendingAmmo = [];
    return snap;
  }

  applySnapshot(m) {
    const prevTurn = this.turnTeam, prevIdx = this.turnIdx;
    this.wind = m.w;
    this.phase = m.ph;
    this.turnTeam = m.tt; this.turnIdx = m.ti;
    /* ход сменился — выбор квантового котика не переезжает: nextTurn у гостя
       локально НЕ вызывается (ходы судит хост), снапшот — единственный
       источник правды о смене хода для наблюдателя */
    if (prevTurn !== this.turnTeam || prevIdx !== this.turnIdx) {
      /* новый ход: камера наблюдателя тоже летит к активному коту
         (режим следования, как nextTurn у симулятора) */
      this.camFollowT = CAM_FOLLOW_T;
      if (this.swapPick || this.swapPickB) { this.swapPick = null; this.swapPickB = null; }
    }
    this.timer = m.tl;
    this.pendingOver = m.po;
    // задержка камеры между ходами синхронизируется с хоста: пока hd=1,
    // камера гостя стоит на месте, иначе она перескочила бы на следующего кота
    if (m.hd) { if (this.holdT <= 0) this.holdT = CAM_HOLD_T; } else this.holdT = 0;
    this.camFree = !!m.cf;
    if (m.rt !== undefined) this.retreatT = m.rt; // «отход»: секунды на HUD (старый хост поля не шлёт)
    for (const a of m.c) {
      const c = this.catAt(a[0], a[1]);
      if (!c) continue;
      /* падение hp = урон: у наблюдателя кот тоже моргает и даёт красную
         виньетку (у симулятора hurtT ставит damageCat; по сети hurtT не
         едет — выводим его из самих снапшотов, протокол не тронут).
         Лечение hp только растёт — под это условие не попадает */
      if (a[4] < c.hp) c.hurtT = HURT_T;
      c.tx = a[2]; c.ty = a[3];
      c.hp = a[4]; c.alive = !!a[5]; c.face = a[6]; c.sleeping = !!a[7];
      if (a[8] !== undefined) c.dmg = a[8]; // урон по коту («MVP матча»); старый хост поля не шлёт
    }
    /* жетон симуляции (только в снапшотах хоста): tk:1 — гость принимает
       симуляцию и снапает котов в точные позиции (без лерпа), tk:0 — хост
       забрал жетон обратно, гость уступает и возвращается к наблюдению */
    if (this.mode === 'guest' && m.tk !== undefined) {
      if (m.tk && !this.guestHasToken) {
        for (const c of this.cats) { c.x = c.tx; c.y = c.ty; }
        this.keyJump = false; // буфер нажатия прыжка — не переносим с чужого хода
      }
      this.guestHasToken = !!m.tk;
    }
    // производные снаряды (бомбы самолёта, пули) на госте получают свой kind по оружию
    this.projectiles = m.p.map(a => {
      const ww = WEAPONS[a[0]];
      const kind = ww.plane ? 'bomb' : (ww.burst ? 'bullet' : ww.key);
      return { kind: kind, w: a[0], x: a[1], y: a[2], vx: a[3], vy: a[4], t: 0, fuse: a[5] >= 0 ? a[5] : undefined, st: a[6] || 0, owner: a[7] | 0, fuseT: a[8] !== undefined && a[8] > 0 ? a[8] : undefined };
    });
    this.planes = (m.pl || []).map(a => ({ kind: a[6] === 1 ? 'supply' : 'bomb', w: a[0], dir: a[4], done: a[5], drops: [], x: a[1], y: a[2], vx: a[3], t: 0 }));
    // ящики развозки: позиции с интерполяцией; задержали приземление — держим камеру.
    // Индекса содержимого в sc НЕТ (скрыто от гостя) — cr.w восстанавливает
    // _crateWeapon при подборе/подрыве (кидает заново; золотому — секретное)
    const prevCrates = this.crates;
    this.crates = (m.sc || []).map(a => ({ x: a[0], y: a[1], tx: a[0], ty: a[1], vy: 0, t: 0, landed: !!a[2], mimic: !!a[3], golden: !!a[4] }));
    this.lavas = (m.lb || []).map(a => ({ x: a[0], y: a[1], turns: a[2], seed: a[3], t: 0 }));
    // скользкие слои мыла: наблюдатель перерисовывает плёнки из списка
    // (форма из seed — та же, что у симулятора; старый симулятор поле не
    // шлёт — у наблюдателя просто нет слоёв)
    this.slips = (m.sl || []).map(a => ({ x: a[0], y: a[1], seed: a[2], prof: this.terrain.slipProfile(a[2], soapSpread()) }));
    for (let i = 0; i < this.crates.length; i++) {
      if (this.crates[i].landed && !(prevCrates[i] && prevCrates[i].landed)) { this.crateCamT = 1.0; break; }
    }
    // точка указки: гость не симулирует, а лерпит к позиции из снапшота
    if (m.pt) {
      const prev = this.pointer;
      this.pointer = {
        w: m.pt[5], team: m.pt[3], idx: m.pt[4],
        x: prev ? prev.x : m.pt[0], y: prev ? prev.y : m.pt[1],
        tx: m.pt[0], ty: m.pt[1], t: m.pt[2],
      };
    } else this.pointer = null;
    // гул двигателя у гостя: с появлением самолёта в снапшоте, стоп — когда ушёл
    if (this.planes.length && !this._humOn) { this._humOn = true; Sfx.planeHum(true); }
    else if (!this.planes.length && this._humOn) { this._humOn = false; Sfx.planeHum(false); }
    // свист: на каждую новую бомбу в снапшоте
    const nBombs = this.projectiles.filter(p => p.kind === 'bomb').length;
    const nNew = nBombs - (this._bombSeen || 0);
    for (let i = 0; i < nNew; i++) Sfx.whistle(0.85);
    this._bombSeen = nBombs;
    /* гудение лопнувшего гнезда: наблюдатель слышит его по появлению новых
       ос в снапшоте (счётчик-дельта, как у свиста бомб) — сам взрыв гнезда
       симулятор озвучил в releaseHornets, здесь только вторая сторона.
       Гудит один раз на пачку ос (иначе наложения развернулись бы в крик) */
    const nWasps = this.projectiles.filter(p => p.st === 4 && WEAPONS[p.w] && WEAPONS[p.w].hive).length;
    if (nWasps > (this._waspSeen || 0)) Sfx.hiveBurst();
    this._waspSeen = nWasps;
    for (const a of (m.am || [])) { // дельта зарядов оружия: [индекс кота, оружие, осталось]
      const c = this.cats[a[0]];
      if (c) c.ammo[a[1]] = a[2];
    }
    for (const op of m.o) { // взрывы ландшафта + эффекты (op[3] — мелкая косяка пули, без грохота)
      if (op[0] === 'beam') {          // балка: гость крадит те же пиксели
        this.terrain.paintBeam(op[1], op[2], op[3], BEAM_LEN, BEAM_TH);
        this.spawnParticles('dirt', op[1], op[2], 5);
        this.spawnBeamFx(op[1], op[2], op[3]); // искры с торцов + толчок кадра
        Sfx.beamSet();                 // тот же звон установки, что у симулятора
        continue;
      }
      if (op[0] === 'rail') {           // тоннель рейлгана: гость режет те же пиксели
        const fl = this.terrain.beamHole(op[1], op[2], op[3], op[4], op[5]);
        this._floodFx(fl, (op[1] + op[3]) >> 1, (op[2] + op[4]) >> 1);
        continue;
      }
      if (op[0] === 'deposit') {       // остывшая лава: слой земли (оп[4] — вода)
        this.terrain.deposit(op[1], op[2], op[3], op[4] === 1);
        this.spawnParticles('dirt', op[1], op[2], 4);
        continue;
      }
      const fl = this.terrain.explode(op[0], op[1], op[2]);
      this._floodFx(fl, op[0], op[1]);   // гость детектит затопление из той же операции
      if (op[3]) { this.spawnParticles('dirt', op[0], op[1], 3); continue; }
      this.spawnExplosionFx(op[0], op[1], op[2]);
      this.shake = Math.min(20, 9 + op[2] * 0.09);
      Sfx.boom(op[2] > 60 ? 1.25 : 1);
    }
    const burns = []; // коты, укусившие лаву в этом снапшоте (для объединённого тоста)
    const drowned = []; // утонувшие в этом снапшоте (для тоста «уходят под воду»)
    for (const e of m.e) {
      if (e.k === 'die') {
        const c = this.catAt(e.team, e.idx);
        /* наблюдатель считает смерть для финального экрана из события:
           e.c — причина; старый симулятор её не шлёт — утопление узнаётся
           по флагу water, остальное считается оружием. Симулятор свои
           события не применяет (смерть уже посчитана напрямую), так что
           двойного счёта нет */
        const cause = e.c || (e.water ? 'water' : 'boom');
        this._countDeath(e.team, e.idx, cause);
        if (c) c.deathCause = cause; // для прощальной надписи, значка и тултипа HUD
        if (e.water) {
          if (c) { this.spawnDrownFx(c); drowned.push(c); }
          Sfx.splash();
        } else {
          if (c) this.spawnDeathFx(c, cause);
          Sfx.meow(0.65, 0.8, 0.4);
        }
      } else if (e.k === 'heal') {
        this.spawnMilkFx(e.x, e.y);
        Sfx.splash();
        if (e.cs && e.cs.length) this.toast(this._milkToastText(e.nm, e.cs)); // старый симулятор шлёт без cs — только всплеск
      } else if (e.k === 'burn') { // лава: кот горит — искры в его месте и тост (если кот жив)
        const c = this.catAt(e.team, e.idx);
        if (c) {
          this.spawnParticles('fire', c.x, c.y - 8, 4, LAVA_FIRE);
          if (c.alive) burns.push(c);
        }
      } else if (e.k === 'splash') {
        this.spawnWaterSplashFx(e.x, OCEAN_Y + 4, 8);
        Sfx.splash();
      } else if (e.k === 'gas') {
        this.gasSplash(e.x, e.y, { radius: e.r });
      } else if (e.k === 'jump') { // прыжок: короткий «мяу» слышен и наблюдателю (как у симулятора)
        Sfx.meow(1.6, 0.13, 0.12);
      } else if (e.k === 'retreat') { // «отход» после выстрела: тост и надпись над котом — как у симулятора
        const c = this.catAt(e.team, e.idx);
        this.toast((c ? c.name : 'Кот') + ' отходит!');
        if (c) this.addFloater(c.x, c.y - 46, 'Отход!', '#ffd98a');
      } else if (e.k === 'land') { // приземление: облачко пыли и глухой удар у кота (e.v — скорость касания)
        const c = this.catAt(e.team, e.idx);
        if (c) this.spawnLandFx(c, e.v);
      } else if (e.k === 'shot') {
        // выстрел снарядом (новый формат события): вспышка у дула, у тяжёлого —
        // низкий гул и отдача у стрелявшего; старый симулятор шлёт без координат.
        // Звук выстрела — по флагу snd: 'w' — взмах метаемого, 'g' — гаубичный
        // хлопок, 'c' — раскат артобстрела с эхом, 'm' — морзянка вызова
        // авиаудара, 't' — телепорт (тихо, звук из события 'tp'), 'b' — у
        // бумеранга свой свист (флаг bm). Старый симулятор snd не шлёт:
        // Котаклизм (mt) — свист падения, остальное — «мяу» (как раньше).
        // Флаг mt также считает применение секрета (симулятор — в tryFire,
        // свои события наблюдатель не применяет — двойного счёта нет)
        if (e.mt) Sfx.whistle(1.25); // свист метеорита — у обеих сторон (у симулятора его играет dropMeteor)
        if (e.snd === 'g') Sfx.bang();
        else if (e.snd === 'c') Sfx.artyShot();
        else if (e.snd === 'm') Sfx.morse();
        else if (e.snd === 'w') Sfx.whoosh();
        /* «мяу» — самый старый звук выстрела; больше не играет там, где у
           оружия уже есть свой: бумеранг (флаг bm), динамит (флаг dy — у
           симулятора только шипение фитиля), телепорт (snd='t' — событие 'tp'
           озвучено отдельно). Старый симулятор этих флагов snd не шлёт —
           там «мяу» остаётся, как раньше */
        else if (!e.mt && !e.dy && e.snd !== 'b' && e.snd !== 't') Sfx.meow(1.35, 0.16, 0.14);
        if (e.mt) this.stats.secrets[e.team]++;
        if (e.bm) Sfx.boomerang(); // рыбный бумеранг: свист броска (старый симулятор флаг не шлёт)
        if (e.dy) Sfx.hiss(); // динамит: фитиль зашипел (старый симулятор флаг не шлёт)
        if (e.x !== undefined) {
          this.spawnMuzzleFx(e.x, e.y, e.a || 0, !!e.hv);
          if (e.hv) {
            Sfx.heavyShot();
            const c = this.catAt(e.team, e.idx);
            if (c) { c.recoilT = RECOIL_T; c.recoilA = e.a || 0; }
          }
        }
      } else if (e.k === 'rail') {
        /* Рейлган: наблюдатель проигрывает ВИЗУАЛ — луч, синие искры у дула и
           в точках попаданий, камеру по ГОТОВОМУ списку жертв (хитскан
           посчитан симулятором, hits — пары [team, idx]). Урон НЕ
           проигрывается: hp приедет снапшотом, смерть — событием 'die'
           (конвенция всего оружия; double-счёта stats нет). Старый симулятор
           событие не шлёт — у наблюдателя просто не будет луча */
        const wR = WEAPONS.find(q => q.railgun);
        if (wR) {
          const hitCats = (e.hits || []).map(q => this.catAt(q[0], q[1])).filter(Boolean);
          this._railFx(e.x, e.y, e.a, wR, hitCats);
          if (hitCats.length) this.railCam = { list: hitCats, i: 0, t: RAIL_CAM_T };
          Sfx.railgun();
        }
      } else if (e.k === 'mg') {
        Sfx.mgShot();
      } else if (e.k === 'supply') {
        this.toast('Самолёт припасов в пути — сейчас сбросит ящик');
      } else if (e.k === 'crateLand') {
        // золотой ящик приземляется с интригой (e.g — новый флаг; старый
        // симулятор его не шлёт — обычный тост, совместимость в обе стороны)
        this.toast(e.g ? 'Приземлился ЗОЛОТОЙ ящик — что внутри?' : 'Ящик с патронами приземлился!');
      } else if (e.k === 'bugFly') {
        Sfx.fanfare(); // «ту-ту-ДУ!» — взлёт жука слышен и наблюдателю
        this.toast('Супер-жук в полёте — A/D поворот');
      } else if (e.k === 'crate') { // ящик подобран: эффекты, тост и анимация сундука гостю
        this.spawnParticles('puff', e.x, e.y, 8);
        Sfx.win();
        this.chestFx.push({ kind: 'open', x: e.x, y: e.y, t: 0, gold: e.gold ? 1 : 0 });
        const names = e.got.map(i => (WEAPONS[i] ? WEAPONS[i].name : 'оружие ' + i) + ' +1').join(', ');
        this.toast(e.nm + (e.gold ? ': ЗОЛОТОЙ ящик! Секретное оружие — ' : ': ящик! ') + names);
      } else if (e.k === 'mimicBite') { // ящик-мимик укусил кота: тост и эффекты (hp едет снапшотом)
        const c = this.catAt(e.team, e.idx);
        this.toast('Ящик-мимик! ' + (c ? c.name : 'Кот') + ' пойман за зуб: -25');
        this.spawnParticles('fur', e.x, e.y, 6);
        this.chestFx.push({ kind: 'bite', x: e.x, y: e.y, t: 0 });
        Sfx.hurt();
      } else if (e.k === 'mimicTrap') { // мимик подорвал мышь/жука (сам взрыв придёт событием boom)
        this.toast('Ящик-мимик детонировал: ' + e.nm + '!');
      } else if (e.k === 'tp') { // телепорт: позицию снапим СРАЗУ (lerp «выезжал» бы через карту)
        const c = this.catAt(e.team, e.idx);
        if (c) { c.x = e.x; c.y = e.y; c.tx = e.x; c.ty = e.y; c.vx = 0; c.vy = 0; }
        this.spawnParticles('puff', e.x, e.y, 10);
        this.particles.push({ kind: 'flash', x: e.x, y: e.y, vx: 0, vy: 0, life: 0, max: 0.25, size: 46, color: '#b7e6ff' });
        Sfx.teleport();
      } else if (e.k === 'swap') { // квантовый котик: два кота поменялись местами —
        // позиции снапим СРАЗУ (лерп «выезжал» бы через карту), как у телепорта;
        // e.a/e.b — ФИНАЛЬНЫЕ позиции [team, idx, x, y]; старый симулятор событие
        // не шлёт — наблюдателю просто приедут позиции снапшотом
        const ca = this.catAt(e.a[0], e.a[1]), cb = this.catAt(e.b[0], e.b[1]);
        if (ca) { ca.x = e.a[2]; ca.y = e.a[3]; ca.tx = e.a[2]; ca.ty = e.a[3]; ca.vx = 0; ca.vy = 0; }
        if (cb) { cb.x = e.b[2]; cb.y = e.b[3]; cb.tx = e.b[2]; cb.ty = e.b[3]; cb.vx = 0; cb.vy = 0; }
        this.spawnParticles('puff', e.a[2], e.a[3], 10);
        this.particles.push({ kind: 'flash', x: e.a[2], y: e.a[3], vx: 0, vy: 0, life: 0, max: 0.25, size: 46, color: '#d9b8ff' });
        this.spawnParticles('puff', e.b[2], e.b[3], 10);
        this.particles.push({ kind: 'flash', x: e.b[2], y: e.b[3], vx: 0, vy: 0, life: 0, max: 0.25, size: 46, color: '#d9b8ff' });
        this.addFloater(e.a[2], e.a[3] - 44, 'МЯУ!?', '#d9b8ff');
        this.addFloater(e.b[2], e.b[3] - 44, 'МЯУ!?', '#d9b8ff');
        Sfx.teleport();
        if (ca && cb) this.toast(ca.name + ' и ' + cb.name + ' поменялись местами!');
      } else if (e.k === 'zapWarn') { // молния: выстрел виден до разряда —
        // камера наблюдателя СРАЗУ центрируется на цели (та же задержка
        // ZAP_DELAY, что у симулятора; сам разряд прилетит событием zap).
        // старый клиент событие проигнорирует — разряд покажет как раньше
        this.zapPending = { x: e.x, y: e.y, t: ZAP_DELAY };
      } else if (e.k === 'zap') { // молния: разряд у обеих сторон одинаковой формы (seed)
        this.zaps.push({ x: e.x, y: e.y, t: 0, seed: e.seed });
        this.spawnZapFx(e.x, e.y);
        this.shake = Math.min(20, this.shake + 8);
        Sfx.zap();
      } else if (e.k === 'spring') { // пружина: «пру-ужина!» и искры слышит наблюдатель
        // (подброс котов прилетит снапшотом — лерп поедет вверх сам)
        Sfx.springBoing();
        this.spawnParticles('spark', e.x, e.y - 6, 8);
      } else if (e.k === 'soapPop') { // мыло лопнуло: пена и «шлёп» слышит и
        // видит наблюдатель (сам слой приехал полем sl снапшота)
        this.spawnParticles('puff', e.x, e.y - 2, 10, SOAP_FOAM);
        Sfx.splash();
      } else if (e.k === 'slip') { // скользкое мыло: скрип и «Скользко!» слышит
        // и видит наблюдатель (сам кот скользит по снапшоту — лерп поедет сам)
        Sfx.slip();
        const c = this.catAt(e.team, e.idx);
        if (c) this.addFloater(c.x, c.y - 34, 'Скользко!', '#bfe9ff');
      } else if (e.k === 'boomerang') { // рыбный бумеранг пойман в лапы:
        // puff, «Поймал!» и мягкий хлоп слышит наблюдатель (сам бумеранг
        // уже исчез из снапшота — лететь к бросившему ему не надо)
        this.spawnParticles('puff', e.x, e.y, 5);
        const c = this.catAt(e.team, e.idx);
        if (c) this.addFloater(c.x, c.y - 40, 'Поймал!', '#ffd76e');
        Sfx.boomerangCatch();
      } else if (e.k === 'splat') { // снежный ком: белый пух и мягкий «пх»
        // слышит и видит наблюдатель (шлепок по коту: урон/откидка прилетят
        // снапшотом — кот поедет лерпом; e.melt — ком растаял: «Растаял…»)
        this.spawnParticles('puff', e.x, e.y, 7, SNOW_FX);
        if (e.melt) this.addFloater(e.x, e.y - 26, 'Растаял…', '#cfe6ff');
        Sfx.snowSplat();
      }
    }
    if (burns.length) this.toast(this._burnToastText(burns));
    if (drowned.length) this.toast(this._drownToastText(drowned));
  }

  handleNetMsg(m) {
    if (!m || typeof m !== 'object') return;
    if (this.mode === 'host') {
      this.net.tkAt = performance.now(); // любое сообщение гостя — сторож жетона обнуляется
      if (m.s === 'i') {
        if (m.k === 'fire') {
          if (m.tg && WEAPONS[m.w | 0] && WEAPONS[m.w | 0].pointer) this.pointerAt = { x: m.tg[0], y: m.tg[1] };
          else if (m.tg) this.airTarget = { x: m.tg[0], y: m.tg[1] };
          /* квантовый котик от гостя без жетона: пара котов прилетает
             ИНДЕКСАМИ (s1/s2 — позиции могли устареть, а коты узнаются);
             хост проверяет живость в tryFire и меняет местами сам */
          const isSwapIn = !!(WEAPONS[m.w | 0] && WEAPONS[m.w | 0].swap && m.s1 && m.s2);
          if (isSwapIn) {
            this.swapPick = this.catAt(m.s1[0] | 0, m.s1[1] | 0);
            this.swapPickB = this.catAt(m.s2[0] | 0, m.s2[1] | 0);
          }
          const fired = this.tryFire(1, (m.a || 0) * Math.PI / 180, m.pw || 0, m.w || 0);
          // отказ на верхних проверках (кот locked, чужой ход…) — пара не висит
          if (!fired && isSwapIn) { this.swapPick = null; this.swapPickB = null; }
        }
        else if (m.k === 'pt') { // указка гостя: точка едет за его курсором
          if (this.pointer) { this.pointer.tx = m.x | 0; this.pointer.ty = m.y | 0; }
        }
        else if (m.k === 'build') this.placeBeam(m.bx | 0, m.by | 0, m.ba || 0);
        else if (m.k === 'mv') this.net.guestDir = clamp(m.d | 0, -1, 1);
        else if (m.k === 'fly') { // второй клик гостя: его бегущий жук взлетает
          if (this.phase === 'flight') {
            const p = this.projectiles.find(q => WEAPONS[q.w].bug && q.st === 1 && q.owner === 1);
            if (p) this.launchBug(p);
          }
        }
        else if (m.k === 'jump') this.net.guestJump = true;
        else if (m.k === 'skip') { if (this.phase === 'aim' && this.turnTeam === 1) this.skipTurn(); }
        else if (m.k === 'ret') { // гость закончил свой ход — жетон вернулся
          if (this.net.tokenToGuest) {
            this.net.tokenToGuest = false;
            this.net.tkAt = performance.now();
            if (m.sk) this.skipTurn(); else this.passTurn();
          }
        }
      } else if (m.s === 'f') {
        // снапшоты гостя принимаем только пока смотрим его ход (жетон у гостя)
        if (this.net.tokenToGuest) this.applySnapshot(m);
      } else if (m.s === 'over') {
        // матч закончился на симуляции гостя — принимаем счёт
        if (this.state === 'playing') this.endMatch(m.winner);
      } else if (m.s === 'rematch-ask') {
        this.restartRematch();
      }
    } else if (this.mode === 'guest') {
      if (m.s === 'f') this.applySnapshot(m);
      else if (m.s === 'tk') { if (!m.on) this.guestHasToken = false; } // хост забрал жетон (сторож)
      else if (m.s === 'over') this.endMatch(m.winner);
    }
  }

  restartRematch() {
    const names = this.names;
    this.startMatch({ mode: 'host', seed: (Math.random() * 1e9) | 0, names });
    this.sendStart();
    if (this.onRematch) this.onRematch();
  }
}
