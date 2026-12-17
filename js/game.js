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
/* Тик таймера хода: последние N секунд хода сопровождаются тихим щелчком на
   смену целой секунды (сторож _updateTimerTick, Sfx.tick — идеи №49/№11
   бэклога). Краснение числа в HUD уже есть (/turn-timer.urgent при ≤10 с) —
   звук добавляет обратную связь без DOM и протокола */
const TIMER_TICK_FROM = 5;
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
const GLASS_SHARD = ['#eaf7ff', '#c9ecff', '#ffffff']; // осколки бутылки «Коктейля Мурзикова» (палитра частиц)

/* Баллистика капельки «Коктейля Мурзикова»: из (x0,y0) в (tx,ty) за время T
   под гравитацией GRAV с верхним подбросом (брызга «фонтаном», а не по
   настильной). Обе стороны считают ОДНУ И ТУ ЖЕ траекторию из тех же точек
   (наблюдатель берёт цели из поля t события molotovPop), поэтому разлёт
   выглядит одинаково у хоста и гостя. T растёт с дистанцией — дальние
   капельки летят дольше, разлёт «размашисто» вспыхивает по прилёту */
function molotovDropArc(x0, y0, tx, ty) {
  const d = Math.hypot(tx - x0, ty - y0);
  const T = 0.28 + d / 350;    // время полёта (0.38–0.53 с при разлёте 36–88 px)
  const kick = 90 + d * 1.2;   // верхний подброс — капелька идёт дугой вверх
  return { vx: (tx - x0) / T, vy0: (ty - y0) / T - 0.5 * GRAV * T - kick, T: T };
}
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
/* Динамит: кот СТАВИТ шашку прямо перед собой (DYN_PLACE px в сторону взгляда;
   если под точкой есть грунт — шашка встаёт на него, если нет — падает
   вертикально вниз до земли), фитиль горит dynFuse секунд из таблицы (w.dynFuse):
   отсчёт в десятых над шашкой (fuseT — 9-е поле снаряда снапшота, едет гостю)
   + шипение (Sfx.hiss; наблюдатель слышит его из флага dy события 'shot').
   Чужой взрыв в радиусе + DYN_CHAIN_R детонирует шашку досрочно (цепная в
   explode — и падает она, и уже воткнута); волной воткнутую не откидывает */
const DYN_PLACE = 28;             // куда перед котом ставится шашка (px)
const DYN_CHAIN_R = 40;           // доп. радиус чужого взрыва для досрочной детонации (px)
/* Передержка осколков кластерной рыбки: первые CLUSTER_GRACE секунд осколок
   НЕ детонирует о кота (проходит сквозь хитбокс). Родитель дробится вплотную
   к коту — часто прямо на нём (попадание снаряда в кота), и без передержки
   все осколки взрывались об него в первый же кадр, задирая кота взрывными
   волнами в космос. Осколки летят вверх и врозь — за полсекунды расходятся
   с котом. По сети grace НЕ едет (конвенция как у мин): у наблюдателя
   хитбоксы и так не симулируются */
const CLUSTER_GRACE = 0.5;
const WIND_MAX = 3;               // максимальная сила ветра (nextTurn рандомит в ±WIND_MAX)
const TRAIL_SPEED = 240;          // минимальная скорость снаряда для «хвоста кометы» (px/с)
const TRAIL_RATE = 34;            // точек хвоста в секунду на снаряд (вероятностный спавн)
const RECOIL_T = 0.22;            // длительность отдачи тяжёлого выстрела (сек; чистый визуал)
/* Оружие в лапах (чистый визуал, _updateHold): неподвижный активный кот своей
   команды садится на задницу (sitT 0→1) и держит выбранное оружие; пошёл
   шагом — встаёт. HOLD_SIT_T — длительность анимации усаживания/подъёма;
   HOLD_SPD — скорость перемещения (px/с), ниже которой кот садится (меряется
   ПО ИЗМЕНЕНИЮ ПОЗИЦИИ — работает и у наблюдателя: onGround/vx по сети не
   едут, прецедент — детектор ходьбы камеры); THROW_T — длительность
   броскового жеста после отпуска метательного оружия */
const HOLD_SIT_T = 0.22;
const HOLD_SPD = 40;
const THROW_T = 0.24;
const HEAVY_DMG = 50;             // «тяжёлое» оружие = урон ≥ 50 (базука/клубок/мина/тяжёлый корм): вспышка крупнее + отдача
const HURT_T = 0.45;              // длительность «боли» кота (сек): мигание кота + красная виньетка по краям экрана
const LAVA_FIRE = ['#ffd25c', '#ff9d3c', '#ff6b35', '#ffe9a0']; // тёплая палитра огня при возгорании кота (в тоне лавового пятна)
const RAIL_SPARK = ['#9fd8ff', '#4aa8ff', '#e8f6ff', '#bfe3ff']; // синие искры рейлгана (дуло и точки попаданий — тон луча)
const RAIL_BEAM_T = 0.6;  // жизнь луча рейлгана (с) — тает, как молния
const RAIL_CAM_T = 0.55;  // сколько камера держит КАЖДОГО пораженного кота при последовательном показе
const RAIL_HOLE_R = 7;    // радиус тоннеля рейлгана в грунте (дырка по форме луча: капсула ±7 px)
/* Настроение котов (чистый визуал; updateCatMoods/catStartle в game.js, рисуется
   render.drawCat): враг на одной высоте ближе CAT_HISS_R px — кот выгибает спину
   и шипит (hiss 0..1, «ц-с-с» с кулдауном на кота); взрыв ближе (радиус +
   CAT_STARTLE_R) — резкий поворот к грохоту, распушенный хвост (CAT_FLUFF_T)
   и «!» над головой (CAT_STARTLE_T); в покою — чесать за ухом или зевать.
   По сети НЕ едет (как hurtT/sitT): каждая сторона играет локально из тех же
   позиций (у наблюдателя они лерпятся) и тех же взрывов (explode/ops) */
const CAT_HISS_R = 130;      // «рядом»: дистанция шипения от врага (px)
const CAT_HISS_DY = 70;      // допустимая разница высот «на одной земле» (px)
const CAT_FLUFF_T = 2.4;     // длительность распушенного хвоста (сек)
const CAT_STARTLE_T = 0.55;  // длительность «!» после взрыва (сек)
const CAT_STARTLE_R = 150;   // доп. радиус вокруг взрыва для испуга (px)

/* Причины смерти кота (статистика матча, финальный экран):
   'boom' — взрыв/прямое попадание/молния/пули, 'water' — утопление,
   'lava' — лава, 'mimic' — ящик-мимик, 'fall' — падение (с карты или жёсткое
   приземление), 'poison' — яд ос («Осиное гнездо»: и сам укус, и
   тики яда), 'fire' — ОГОНЬ огнемёта (и прямая струя, и залитая струёй
   земля: горит она ПОДОБНО лаве, но это огонь, а не лава — игрок должен
   видеть, чем именно кончил кота).
   Едут наблюдателю в поле `cause` события `die` (старый клиент
   лишнее поле проигнорирует — обратно совместимо); отображение с иконками —
   DEATH_CAUSES в main.js */
/* Слово причины смерти в прощальной надписи на самом поле
   («Имя — в котский раж! (лава)»): почему кот погиб, читается сразу, а не
   только на финальном экране. 'boom' — базовая причина (любое оружие), без
   суффикса; утопление говорит само («— утонул!»). СЛОВО, а не эмодзи: в
   canvas-текст эмодзи не было ни одного прецедента (на части систем
   превращаются в пустой квадрат — поэтому жук векторный); эмодзи-подсказка
   в тултипе HUD — DOM, там они безопасны */
const DEATH_CAUSE_WORD = { lava: 'лава', mimic: 'мимик', fall: 'падение', poison: 'яд', fire: 'огонь' };

/* Цвет флоатера урона «-N» (damageCat) ПО ПРИЧИНЕ: игрок считывает с одного
   взгляда «чем именно попало по коту», не вчитываясь в цифры — горение
   (лава, огонь огнемёта/коктейля) оранжевое, яд ос фиолетовый (как и тихие
   тики), укус мимика бурые, жёсткое приземление серое, взрыв/прямое
   попадание/пули красные (как было). 'water' — в таблице для полноты карты
   причин (утопление идёт мимо damageCat — у него свой флоатер «— утонул!»
   в spawnDrownFx). Флоатеры рождает ТОЛЬКО симулятор (у наблюдателя урон
   виден по hp-бару/чипам — конвенция), поэтому протокол и applySnapshot
   не тронуты вовсе */
const DMG_FLOAT_COL = {
  boom: '#ff8f8f',   // взрыв/прямое попадание/молния/пули — красный, как было
  lava: '#ffab5e',   // лава — оранжевый
  fire: '#ffab5e',   // огонь огнемёта/коктейля — тот же оранжевый (горят оба)
  water: '#9fd8ff',  // зарезервирован: утопление не через damageCat
  mimic: '#c9915e',  // укус мимика — бурые
  fall: '#c9c9c9',   // жёсткое приземление — серые
  poison: '#c9a6ff', // яд ос — фиолетовый, как было (тихий режим)
};

/* Складывание пачки урона («столбиком», как числа в RPG): осы, дробь
   двустволки, снежный ком и кластер бьют одного кота за кадр-два — все
   «-N» рождались бы в одной точке (c.x, c.y−36) и накладывались в
   нечитаемую кучу (флоатеры медленные: подъём 42 px/s, жизнь 1.3 с).
   Новый флоатер урона поднимается на DMG_STACK_DY px выше за каждый ещё
   живой флоатер урона ТОГО ЖЕ кота (метка tag в addFloater); пачка не
   растёт в бесконечность — не более DMG_STACK_MAX шагов (иначе столбик
   улетал бы вверх к имени над головой) */
const DMG_STACK_DY = 14;
const DMG_STACK_MAX = 5;

/* Хит-маркер — обратная связь «ТВОЁ попадание зашло»: когда ЛОКАЛЬНАЯ команда
   попадает по врагу, в позиции врага вспыхивает белое «✕» (расходится и тает
   за HITMARK_T с). Флоатер «-N» над головой врага может быть вне кадра или
   потеряться в дыму — маркер короткоживущий и читается в самой гуще боя.
   Спавнит ТОЛЬКО симулятор (damageCat): в MP жетон симуляции у стороны, ЧЕЙ
   ход, поэтому маркер остаётся на машине стрелявшего — FRIENDLY FIRE
   (byTeam === c.team) и СРЕДА (byTeam < 0: мины, ящики, жёсткое приземление)
   маркера не получают; протокол не тронут. Потолок HITMARK_MAX — пачка
   (дробь, кластер, пулемёт) не заваливает экран одинаковыми «✕» */
const HITMARK_T = 0.3;
const HITMARK_MAX = 12;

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

/* Стартовые заряды арсенала (weapons.js ARSENALS): поверх таблицы WEAPONS
   кладётся карта переопределений по weapon.key — оружия нет в карте, берут
   ammo из таблицы. ОСОБЫЙ случай: флаг all в карте ('unlim' —
   «Безлимитный») заполняет ВЕСЬ пул Infinity (секреты включительно) —
   новое оружие в WEAPONS_DATA попадает в него автоматически, ключи
   перечислять не нужно. w.ammo в таблице НЕ мутируется: пул ящиков
   _rollCrateWeapon катается из таблицы, поэтому 0-зарядное оружие в
   урезанных арсеналах добывается ящиками. Вызывается из startMatch */
function arsenalAmmo(key) {
  const base = WEAPONS.map(w => w.ammo);
  const ov = ARSENALS[key] || {};
  if (ov.all) base.fill(Infinity);
  else WEAPONS.forEach((w, i) => { if (ov[w.key] !== undefined) base[i] = ov[w.key]; });
  return base;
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

/* Классификация оружия для отображения «в лапах» (render.drawCat и тик
   _updateHold): 'tube' — плечные трубы (базука/рыбомёт/артобстрел — труба с
   закраинами, свой цвет каждому); 'gun' — стрелковое (пулемёт/огнемёт/
   рейлган — ствол); 'radio' — рация с антенной для вызова авиаударов
   (авианалёт/лавовый удар/котаклизм); 'throw' — метательное (баллистика,
   minV > 0 — держится «как есть», с замахом при наборе силы); null — клик-
   оружие без видимого вооружения (балка/указка/молния/телепорт/квантовый
   котик/динамит). Флаги едут из таблицы (гость получает таблицу хоста в
   start), поэтому классификация работает на обеих сторонах MP */
function weaponHoldKind(w) {
  if (!w) return null;
  if (w.bazooka) return 'tube';
  if (w.burst || w.flame || w.railgun || w.shotgun) return 'gun';
  if (w.plane || w.lava || w.meteor) return 'radio';
  if ((w.minV || 0) > 0) return 'throw';
  return null;
}



/* ============================ Имена ============================ */

const TEAM_NAMES = ['Домашние', 'Дворовые'];
const CAT_NAMES = ['Мурча', 'Пельмень', 'Киса', 'Пушок', 'Мурзик', 'Булочка', 'Шерстяной', 'Муха', 'Бандит'];

/* n случайных имён без повторов (исключая exclude). Случайность — от seed
   матча (mulberry32 — тот же источник, что у ландшафта): клички должны
   совпадать у обеих сторон MP. Обе стороны зовут spawnCats локально (в
   снапшоте имён нет, а start-сообщение несёт только имена ОТРЯДОВ), и
   Math.random разошёлся бы: тосты и имя над головой (1.0.24) показали бы
   одному и тому же коту разные клички. Без seed — откат на Math.random
   (в локальных матчах seed всегда есть). */
function rollNames(n, exclude, seed) {
  const rnd = mulberry32(seed === undefined ? (Math.random() * 1e9) | 0 : seed);
  const pool = CAT_NAMES.filter(x => !(exclude || []).includes(x));
  const out = [];
  for (let i = 0; i < n && pool.length; i++) {
    out.push(pool.splice((rnd() * pool.length) | 0, 1)[0]);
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
    /* оружие в лапах (чистый визуал; тикает _updateHold у всех ролей, рисуется
       render.drawCat): sitT — посадка на задницу (0 — стоит на лапах, 1 —
       сидит и держит оружие), windT — сглаженный замах метательного (едет за
       aim.power при зарядке), throwT/throwW — бросковый жест после отпуска
       (ставит tryFire), _holdX/_holdY — прошлая позиция для скорости */
    this.sitT = 0;
    this.windT = 0;
    this.throwT = 0;
    this.throwW = 0;
    this._holdX = x; this._holdY = y;
    this.lastHitBy = -1;    // команда, нанесшая последний урон (статистика фрагов)
    this.dmg = 0;           // урон, нанесённый ЭТИМ котом за матч («MVP матча»);
                            // та же величина, что идёт в stats.dmg команды, но по коту;
                            // в MP синхронизируется 9-м полем массива кота в снапшоте
    this.dmgTaken = 0;      // урон, ПОЛУЧЕННЫЙ этим котом за матч (🛡 ростер/тултип HUD):
                            // копится в damageCat (кламп по реальному списанию hp —
                            // перебор не раздувает) и в утоплении (остаток hp); наблюдатель
                            // выводит из ПАДЕНИЯ hp в applySnapshot (конвенция hurtT —
                            // протокол не тронут: hp и так едет 5-м полем массива кота)
    this.deathCause = null; // причина смерти ('boom'|'water'|'lava'|'mimic'|'fall'|'poison'|'fire'): прощальная надпись + значок и тултип мёртвого чипа HUD; чисто локально, по сети не едет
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
    /* огнемёт: кулдаун ожога ОТ ПРЯМОЙ СТРУИ на кота (пиксели сыплются каждые
       доли секунды — без кулдауна кот сгорал бы за пол-кадра). Куладаун
       площадного огня — общий с лавой (c.lavaCd в updateLavas). По сети НЕ
       едет, как lavaCd/hurtT: урон считает только симулятор */
    this.flameCd = 0;
    /* настроение (чистый визуал, тикает updateCatMoods у всех ролей; по сети
       НЕ едет — как hurtT): hiss — сглаженная интенсивность выгибания спины/
       шипения (0..1; враг рядом), fluffT — таймер распушенного хвоста (взрыв
       рядом), startleT — таймер «!» над головой, hissCdT — кулдаун звука
       «ц-с-с», idleT — отсчёт до простой анимации (чешет за ухом/зевает),
       idleAnim — текущая простая {kind:'scratch'|'yawn', t, dur};
       _mvX/_mvY — прошлая позиция (неподвижность меряется ИЗМЕНЕНИЕМ ПОЗИЦИИ —
       работает и у наблюдателя, прецедент _updateHold) */
    this.hiss = 0;
    this.fluffT = 0;
    this.startleT = 0;
    this.hissCdT = 0;
    this.idleT = rand(2.5, 7);
    this.idleAnim = null;
    this._mvX = x; this._mvY = y;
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
    this.arsenal = 'rich';       // стартовый арсенал ('min' | 'std' | 'rich' | 'unlim'; ARSENALS в weapons.js)
    this.terrain = null;
    this.cats = [];
    this.projectiles = [];
    this.particles = [];
    this.floaters = [];
    this.sprays = [];   // очереди мяу-пулемёта и СТРУИ огнемёта (общий механизм: кот прижат, ствол за мышью)
    this.planes = [];   // самолёты авиаудара (kind: 'supply' — развозка ящиков)
    this.crates = [];   // сброшенные ящики с патронами
    this.lavaBlobs = []; // падающие кучки пикселей лавы
    this.lavas = [];     // горящие пятна на земле (лава и ОГОНЬ огнемёта — lv.fire; оседают слоем земли)
    this.slips = [];     // тонкие скользкие слои мыла (рассыпанные пиксели по поверхности)
    this.molotovDrops = []; // капельки «Коктейля Мурзикова», летящие к местам воспламенения
                            // (визуал у обеих сторон; симулятор по прилёту зажигает кучку лавы)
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
    this._flameRoarOn = false; // рёв огненной струи огнемёта (луп Sfx.flameRoar)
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
    this.dblLock = false; // двустволка: после первого выстрела выбор зафиксирован (второй ствол) — ход НЕ завершён, кот ходит и стреляет, таймер тикает; сброс в nextTurn/passTurn-цепочке и в снапшоте (поле db)
    this._cfX = 0; this._cfT = -1; this._cfI = -1; // детектор ходьбы: прошлый x активного кота
    this.aiT = 0;
    // поведение ИИ: движение (цель/направление), прыжок при застревании, прошлое оружие, выбранная цель атаки
    this.aiDir = 0; this.aiJump = false; this.aiGoalX = WORLD_W / 2; this.aiStuckT = 0; this.aiLastW = -1;
    this.aiNoCrate = false; this.aiBlockedT = 0; this.aiChaseT = 0; this.aiWanderT = 0;
    this.aiDeadCrates = []; // x ящиков, за которыми ИИ уже не пойдёт (за водой/обрывом)
    this.aiTarget = null;   // цель атаки на ход ИИ (самый выгодный враг; выбирается в aiPlanTurn)
    this.time = 0;
    this.seed = 1;
    this.names = ['Барсик', 'Мурка'];
    this.cam = { x: 0, y: 0 };
    this.shake = 0; this.shakeX = 0; this.shakeY = 0;
    this.shakeOn = true; // тряска камеры: настройка машины (чекбокс в меню, catz-shake); чтение при старте main.js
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
    this.hitmarkers = [];      // {x, y, t} — хит-маркеры «твоё попадание зашло» (белое ✕ в позиции
                               // врага; спавнит ТОЛЬКО симулятор в damageCat — см. HITMARK_T)
    this.railCam = null;       // {list, i, t} — последовательный показ камеры по пораженным рейлганом котам
    this.birds = [];           // стайки: {x, y, v, n, ph}
    this.birdT = rand(4, 10);
    // статистика матча: урон/фраги/выстрелы/потери по командам + применения
    // секрета (Котаклизм) + причины смертей (финальный экран и сводка паузы);
    // _deathSeen — одна смерть на кота
    this.stats = { dmg: [0, 0], kills: [0, 0], shots: [0, 0], secrets: [0, 0], deaths: [0, 0], causes: {} };
    this._deathSeen = new Set();
    this._lastCatDone = [false, false]; // «последний кот отряда»: тост ОДИН раз на команду за матч (сброс в startMatch)
    this.startMines = [];         // позиции стартовых мин [[x,y],...] — уезжают гостю в start (mn)
    this._mineTickMap = {};       // писк замедлителя: позиция мины -> последняя десятая (обе стороны)
    this._tickLast = -1;          // тик таймера: последняя прозвучавшая целая секунда отсчёта (обе стороны)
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
    this.hitmarkers = [];     // хит-маркеры прошлой партии в новую не переезжают
    this.stats = { dmg: [0, 0], kills: [0, 0], shots: [0, 0], secrets: [0, 0], deaths: [0, 0], causes: {} };
    this._deathSeen = new Set(); // смерти прошлой партии не считаются в новой
    this._lastCatDone = [false, false]; // «последний кот» прошлой партии в новой не тостится заново
    // гость передаёт уже декодированный PNG-ландшафт хоста; иначе генерим из seed
    this.terrain = opts.terrain || new Terrain(WORLD_W, WORLD_H, this.seed);
    // облака переразложены под текущий размер мира: карта может быть
    // меньше/больше базовой, чем конструктор Game (декор, по сети не едет)
    for (const cl of this.clouds) cl.x = rand(WORLD_W + 400) - 200;
    this.cats = []; this.projectiles = []; this.particles = []; this.floaters = [];
    this.sprays = []; this.planes = [];
    this.crates = []; this.lavaBlobs = []; this.lavas = []; this.slips = []; this.molotovDrops = []; this.turnCount = 0; this.crateWait = this._rollCrateWait(); this.crateCamT = 0;
    this.chestFx = []; // анимации смерти сундуков (открыл/кусил) — чисто визуальные
    this.supplyPhaseT = 0; this.supplyEndT = 0;
    Sfx.planeHum(false);
    Sfx.bugBuzz(false); this._bugBuzzOn = false; // жук прошлой партии не жужжит в новой
    Sfx.mouseRustle(false); this._mouseRustleOn = false; // мышь прошлой партии не шуршит в новой
    Sfx.flameRoar(false); this._flameRoarOn = false;     // струя огнемёта прошлой партии не ревёт в новой
    this._waspSeen = 0; // счётчик ос для гудения наблюдателя — с чистого листа
    this._lavaSeen = 0; // счётчик падающих сгустков для свиста наблюдателя — с чистого листа
    this.net.pendingOps = []; this.net.pendingEvents = []; this.net.pendingAmmo = [];
    this.net.tokenToGuest = false; this.net.tkAt = performance.now(); this.guestHasToken = false; // жетон симуляции — у хоста
    this.wind = 0; this._windLvl = -1; this._windPan = 0; this._windBoost = 0; this.pendingOver = -1; this.overDelay = 0; this.waitT = 0; this.holdT = 0; this.camFree = false; this.camFollowT = 0;
    this.retreatT = 0; this._rtX = 0; // «отход» прошлой партии в новую не переезжает
    this.dblLock = false; // фиксация двустволки прошлой партии в новую не переезжает
    this.paused = false;
    this.lastIdx = [-1, -1];
    this.aiDir = 0; this.aiJump = false; this.aiStuckT = 0; this.aiLastW = -1;
    this.aiGoalX = WORLD_W / 2; this.aiNoCrate = false; this.aiBlockedT = 0; this.aiChaseT = 0; this.aiWanderT = 0;
    this.aiDeadCrates = [];
    this.aiTarget = null; // цель атаки прошлой партии в новую не переезжает
    this.selectedWeapon = 0;
    this.beamAng = 0; this.beamSpin = 0; this.beamAt = null;
    this.bugSteer = 0;   // поворот супер-жука в полёте (A/D)
    this.pointer = null; this.pointerAt = null;
    this.swapPick = null; this.swapPickB = null; // выбор квантового котика — с чистого листа
    this.aim.charging = false; this.aim.power = 0;
    /* стартовые заряды: arsenalAmmo(this.arsenal) — копия таблицы WEAPONS
       + карта переопределений ARSENALS (weapons.js) по weapon.key; флаг
       all ('unlim' — «Безлимитный») заполняет ВЕСЬ пул Infinity */
    const baseAmmo = arsenalAmmo(this.arsenal);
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
    this._tickLast = -1;          // тик таймера прошлой партии в новую не переезжает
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
    // случайные имена перед битвой; между командами без повторов; от seed
    // матча — клички одинаковы у обеих сторон MP (см. rollNames)
    const extra = CATS_PER_TEAM - 1;
    const rolled0 = rollNames(extra, [], this.seed);
    const rolled1 = rollNames(extra, rolled0, (this.seed + 1) | 0);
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
    this.dblLock = false; // фиксация двустволки — на один ход: новый ход выбирает оружие заново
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

  /* Пропуск хода. byTimer — причина «сгорел таймер хода»: отдельный тост
     (идея бэклога №43): игрок, не знавший про таймер (его длительность
     настраивается в меню), терял ход и не понимал причину — тост был тот
     же, что у ручного пропуска. Ручной пропуск (Enter/кнопка, ИИ, ввод
     гостя) оставляет прежний текст. Тост simulator-local: таймер
     наблюдателя MP локально НЕ сгорает (остаток едет полем tl снапшота,
     updateGuest его не тикает) — смену хода наблюдатель видит снапшотом,
     деградация мягкая; у гостя с жетоном свой сгоревший таймер тостит сам
     гость (хосту приходит обычный «пропускает ход» по sk — протокол не
     тронут). */
  skipTurn(byTimer) {
    if (this.state === 'playing' && this.phase === 'aim') {
      this.toast((byTimer ? '⏳ Время вышло! ' : '') + this.activeCat().name + ' пропускает ход');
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
     в отходе нельзя — tryFire закрыт фазой aim). Пока идёт очередь
     мяу-пулемёта ИЛИ СТРУЯ огнемёта — кот ПРИЖАТ к месту (см. _mgFiring:
     оба живут в sprays с owner), ходить нельзя, но ствол доворачивается за
     мышью (updateSprays) */
  canMoveLocal() {
    return this.state === 'playing' && this.localTeam() === this.turnTeam &&
      !this._mgFiringAny() &&
      (this.phase === 'aim' || (this.phase === 'flight' && this.retreatT > 0));
  }

  /* идёт ли очередь мяу-пулемёта ИЛИ струя огнемёта ЭТОГО кота? (sprays с
     owner — открытые котом; очередь из ящика припасов owner не имеет — она
     среда и кота не прижимает). Ход судит applyCatControl на симуляторе;
     здесь — тот же гейт для ввода. Имя _mgFiring историческое (пулемёт был
     первым жильцом sprays): огнемёт прижимает кота тем же механизмом */
  _mgFiring(c) {
    return this.sprays.some(s => s.owner !== undefined && s.owner === c.team && s.ownerIdx === c.idx);
  }

  /* …а идёт ли очередь ЛЮБОГО кота (для canMoveLocal — без привязки к коту) */
  _mgFiringAny() {
    return this.sprays.some(s => s.owner !== undefined);
  }

  /* Оружие в лапах (чистый визуал; тикает у ВСЕХ ролей и состояний — вызов
     в update вне guard'а state==='playing', поэтому после конца матча коты
     встают сами): активный кот СВОЕЙ команды садится на задницу (sitT 0→1)
     и держит выбранное оружие, пока неподвижен; пошёл шагом — встаёт.
     Неподвижность меряется скоростью ПОЗИЦИИ (прецедент — детектор ходьбы
     камеры в updateCamera): onGround/vx по сети не едут, у наблюдателя
     позиции лерпятся снапшотами — тот же критерий работает на всех сторонах.
     windT — сглаженный замах метательного (за aim.power при зарядке);
     throwT тает, throwW (запомненный замах отпуска) читает отрисовка */
  _updateHold(dt) {
    const w = WEAPONS[this.selectedWeapon];
    const kind = this.state === 'playing' ? weaponHoldKind(w) : null;
    const hold = kind && this.turnTeam === this.localTeam() ? this.activeCat() : null;
    for (const c of this.cats) {
      const spd = dt > 0 ? Math.hypot(c.x - c._holdX, c.y - c._holdY) / dt : 0;
      c._holdX = c.x; c._holdY = c.y;
      const want = (c === hold && c.alive && spd <= HOLD_SPD &&
        !c.panic && !c.sleeping && c.slipT <= 0 && c.lockT <= 0) ? 1 : 0;
      c.sitT = clamp(c.sitT + (want ? dt : -dt) / HOLD_SIT_T, 0, 1);
      const wt = (c === hold && kind === 'throw' && this.aim.charging && this.phase === 'aim')
        ? clamp(this.aim.power / 100, 0, 1) : 0;
      c.windT += (wt - c.windT) * Math.min(1, dt * 12);
      if (c.windT < 0.002) c.windT = 0; // без хвостового остатка (экспонента не доходит до нуля)
      c.throwT = Math.max(0, c.throwT - dt);
    }
  }

  /* ---------- настроение котов (чистый визуал) ---------- */

  /* Настроение: тикает у ВСЕХ ролей и состояний из update (как _updateHold) —
     по сети не едет (как hurtT/sitT): каждая сторона играет локально из тех же
     позиций (у наблюдателя позиции лерпятся снапшотами) и тех же взрывов.
     - враг на одной высоте ближе CAT_HISS_R → спина выгибается и кот шипит
       (hiss 0..1; «ц-с-с» с кулдауном на кота — звук локальный у каждой
       стороны, у наблюдателя onset опаздывает на кадр-два, это не слышно);
     - стоит в покою → иногда чешет задней лапой за ухом или зевает
       (idleAnim); пошёл/враг рядом/получил урон — простая прерывается.
     Неподвижность меряется скоростью ИЗМЕНЕНИЯ ПОЗИЦИИ (прецедент —
     _updateHold и детекторы камеры): onGround/vx по сети не едут */
  /* «Слышим только то, что видим»: звуки простого (шурх чеса / мяв зевка)
     звучат ТОЛЬКО для котов в кадре — cam локален у каждой стороны, поэтому
     каждая сторона слышит видимых ЕЙ котов (протокол не тронут; шипение не
     гейтится — оно и так привязано к врагу РЯДОМ). Запас 40 px: кот у самой кромки
     не выключается от микро-колебаний lerпа камеры */
  catOnScreen(c) {
    const m = 40;
    return c.x > this.cam.x - m && c.x < this.cam.x + VIEW_W + m &&
           c.y > this.cam.y - m && c.y < this.cam.y + VIEW_H + m;
  }

  updateCatMoods(dt) {
    for (const c of this.cats) {
      if (!c.alive) continue;
      const spd = dt > 0 ? Math.hypot(c.x - c._mvX, c.y - c._mvY) / dt : 0;
      c._mvX = c.x; c._mvY = c.y;
      c.fluffT = Math.max(0, c.fluffT - dt);
      c.startleT = Math.max(0, c.startleT - dt);
      c.hissCdT = Math.max(0, c.hissCdT - dt);
      /* враг рядом: спящий кот не реагирует (дремлет), паникующий бежит,
       недавно подбитый — шипение утонуло бы в «мяу» боли */
      let near = false;
      if (!c.sleeping && !c.panic && c.hurtT <= 0.05) {
        for (const e of this.cats) {
          if (e === c || !e.alive || e.team === c.team) continue;
          const dy = e.y - c.y;
          if (Math.abs(dy) > CAT_HISS_DY) continue;
          const dx = e.x - c.x;
          if (dx * dx + dy * dy < CAT_HISS_R * CAT_HISS_R) { near = true; break; }
        }
      }
      if (near) {
        const was = c.hiss;
        c.hiss = Math.min(1, c.hiss + dt * 5);
        /* «ц-с-с» на пересечении порога, с кулдауном (иначе шипели бы
           непрерывно, пока враг рядом). Простая при этом прерывается
           сама — в idle-блоке ниже (там же и кулдаун повтора) */
        if (was < 0.55 && c.hiss >= 0.55 && c.hissCdT <= 0) {
          Sfx.hiss(0.55, 0.08);
          c.hissCdT = rand(3.5, 6);
        }
      } else {
        c.hiss = Math.max(0, c.hiss - dt * 1.8); // враг ушёл — шипение спадает
      }
      /* простая анимация: чесать за ухом или зевать — только стоя смирно
         и в покою (без врага, без боли, без посадки с оружием) */
      if (c.idleAnim) {
        c.idleAnim.t -= dt;
        /* звук простого: «шурх» на КАЖДЫЙ штрих почёсывания (счётчик
           переходов штрихов k — 4 за 1.5 с; как «ц-с-с» звук локальный
           у каждой стороны). Контр. штриха живёт в самом idleAnim —
           render его не читает, по сети не едет. СЧЁТЧИК k идёт всегда
           (детерминизм), звуком гейт «в кадре»: за кадром штрихи
           молча проходят, вернётся в кадр — доедят оставшиеся */
        if (c.idleAnim.kind === 'scratch') {
          const k = Math.min(3, Math.floor((1 - c.idleAnim.t / c.idleAnim.dur) * 4));
          if (k !== c.idleAnim.k) { c.idleAnim.k = k; if (this.catOnScreen(c)) Sfx.scratch(); }
        }
        const natural = c.idleAnim.t <= 0;
        if (natural || near || c.panic || c.sleeping || c.hurtT > 0.05 || spd > 30 || c.sitT > 0.05) {
          c.idleAnim = null;
          c.idleT = natural ? rand(4, 9) : rand(2.5, 6); // после прерывания — пораньше
        }
      } else {
        c.idleT -= dt;
        if (c.idleT <= 0) {
          if (!near && !c.panic && !c.sleeping && c.hurtT <= 0.05 && spd <= 30 && c.sitT <= 0.05) {
            const kind = Math.random() < 0.55 ? 'scratch' : 'yawn';
            const dur = kind === 'scratch' ? 1.5 : 1.8;
            c.idleAnim = { kind: kind, t: dur, dur: dur };
            // протяжный мяв — при НАЧАЛЕ зевка (однократно на анимацию),
            // только если кот в кадре (как шурх — catOnScreen)
            if (kind === 'yawn' && this.catOnScreen(c)) Sfx.yawnMeow();
          } else {
            c.idleT = 0.6; // сейчас нельзя — проверим ещё скоро
          }
        }
      }
    }
  }

  /* Взрыв рядом (симулятор зовёт из explode, наблюдатель — из ops в
     applySnapshot): коты РЕЗКО разворачиваются к грохоту, хвост распушается
     (fluffT), над головой «!» (startleT), простая прерывается. Спящий не
     реагирует (дремлет). Чистый визуал: физику и протокол не трогаем.
     face едет снапшотом (7-е поле) — обе стороны повернуты одинаково */
  catStartle(x, y, r) {
    const R = (r || 0) + CAT_STARTLE_R;
    for (const c of this.cats) {
      if (!c.alive || c.sleeping) continue;
      const dx = c.x - x, dy = c.y - y;
      if (dx * dx + dy * dy > R * R) continue;
      c.fluffT = Math.max(c.fluffT, CAT_FLUFF_T);
      c.startleT = CAT_STARTLE_T;
      c.idleAnim = null;
      if (Math.abs(dx) > 6) c.face = dx < 0 ? 1 : -1; // повернуться к грохоту
    }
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
    /* guard как в tryFire: бесконечные заряды НЕ шлём. В арсенале «Безлимитный»
       балка ∞, и дельта Infinity после round-tripa провода (JSON: Infinity →
       null) записалась бы в пул наблюдателя как null — и балка исчезала бы из
       его дока на всю партию (ammo > 0 → false) */
    if (c.ammo[BEAM_WI] !== Infinity) this.net.pendingAmmo.push([c.team * CATS_PER_TEAM + c.idx, BEAM_WI, c.ammo[BEAM_WI]]);
    this.net.pendingOps.push(['beam', Math.round(wx), Math.round(wy), +ang.toFixed(3)]);
    this.spawnParticles('dirt', wx, wy, 5);
    this.spawnBeamFx(wx, wy, ang);      // искры с торцов балки + толчок кадра
    Sfx.beamSet();   // металлический «шшш-звинг» установки (слышат обе стороны MP)
    this.endTurnOnSettle(this.activeCat());   // построил — ход противнику
    return true;
  }

  /* ---------- выстрел ---------- */

  /* место установки динамита: ВСЕГДА прямо ПЕРЕД котом — в сторону взгляда
     кота (c.face; куда смотрит прицел, на место установки не влияет). Если под
     точкой есть грунт (окном вниз от уровня тела) — шашка встаёт на
     поверхность сразу (fall=false), как мина после armMine; если грунта нет
     (край обрыва/платформы) — шашка рождается на уровне лап (fall=true) и
     ПАДАЕТ вертикально вниз до земли (ветка st=0 в updateProjectiles; превью
     прицела рисует линию падения). Общий для выстрела (tryFire) и превью
     прицела (render.drawAimUI) */
  dynamiteSpot(c) {
    const x = clamp(c.x + c.face * DYN_PLACE, 8, WORLD_W - 8);
    const gy = this.terrain.groundY(x, c.y - 8, 56);
    return gy !== null ? { x, y: gy - 7, fall: false } : { x, y: c.y - 4, fall: true };
  }

  /* выстрел. swapB — второй кот «Квантового котика» (локальный путь передаёт
     его явно; хост, принявший ввод гостя без жетона, кладёт пару в swapPickB) */
  tryFire(team, angle, power, weaponIdx, swapB) {
    if (this.state !== 'playing' || this.phase !== 'aim' || this.turnTeam !== team) return false;
    const c = this.activeCat();
    if (!c || !c.alive || c.lockT > 0) return false;
    weaponIdx = clamp(weaponIdx | 0, 0, WEAPONS.length - 1);
    const w = WEAPONS[weaponIdx];
    /* двустволка: после первого выстрела ход НЕ завершён, но выбор оружия
       ЗАФИКСИРОВАН — в этом ходу доступен только второй ствол (кот при этом
       полноценно ходит; см. ветку w.shotgun ниже и selectWeapon в main.js) */
    if (this.dblLock && !w.shotgun) {
      this.toast('Двустволка: сначала второй ствол!');
      return false;
    }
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
    /* ОГНЕМЁТ: СТРУЯ огненных пикселей вместо снаряда — живёт в тех же
       «очередях» (sprays), что мяу-пулемёт, поэтому и поведение общее: кот
       ПРИЖАТ к месту (canMoveLocal/applyCatControl через _mgFiring — ходить
       нельзя), но ствол МЕДЛЕННО доворачивается за мышью (flame.turn), а
       очередь держит ход до последнего пикселя (settle ждёт sprays.length 0).
       Пиксели — обычные снаряды (w.flame, fuse — остаток жизни пикселя), их
       видят обе стороны MP обычным снарядным полем снапшота; рёв струи — луп
       по стражу массива снарядов (_updateFlameRoar), по сети не едет. Земля
       под струёй вспыхивает (flameIgnite в combat.js). «Отход» открывается
       выстрелом, но всё время струи кот прижат — бежать можно, когда огонь
       кончился (окно ещё живо: RETREAT_T 3 с > струи ~1.7 с + жизни пикселя) */
    if (w.flame) {
      const fc = w.flame;
      this.sprays.push({ left: Math.max(1, Math.round(fc.count)), t: 0, w: weaponIdx, x: c.x, y: c.y - 6, angle, owner: team, ownerIdx: c.idx });
      c.face = Math.cos(angle) >= 0 ? 1 : -1;
      this.phase = 'flight'; this.waitT = 0;
      this.aim.charging = false; this.aim.power = 0;
      this.openRetreat(c);
      this.spawnParticles('fire', c.x + Math.cos(angle) * 22, c.y - 4 + Math.sin(angle) * 22, 5, LAVA_FIRE);
      Sfx.whoosh(); // «вжух» запуска струи; дальше рёв ведёт луп Sfx.flameRoar
      this.pushEvent({ k: 'shot', team, snd: 'f' });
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
       установке НЕ разворачивается): если под точкой есть грунт — шашка
       рождается сразу «лежать» (st=2) с зажжённым фитилём (fuseT = dynFuse);
       если грунта нет (край обрыва) — рождается на уровне лап (st=0) и
       ПАДАЕТ вертикально вниз до земли (ветка st=0 в updateProjectiles),
       фитиль при этом уже горит. Отсчёт держит ХОД (шашка — живой снаряд:
       в исключениях _liveShots её нет), чужой взрыв рядом детонирует её
       досрочно (цепная в explode); отход открывается как обычно — успей
       отойти, пока фитиль тикает */
    if (w.dynamite) {
      const spot = this.dynamiteSpot(c);
      this.projectiles.push({
        kind: w.key, w: weaponIdx,
        x: spot.x, y: spot.y, vx: 0, vy: 0,
        fuse: 0, owner: team, ownerIdx: c.idx, t: 0,
        st: spot.fall ? 0 : 2, // грунта нет — шашка падает вертикально вниз
        fuseT: w.dynFuse || 3,
      });
      this.phase = 'flight'; this.waitT = 0;
      this.aim.charging = false; this.aim.power = 0;
      this.openRetreat(c);
      if (!spot.fall) {
        this.spawnParticles('dirt', spot.x, spot.y + 6, 5);
        Sfx.bounce(); // шашка воткнулась
      }
      Sfx.hiss();   // фитиль зашипел (наблюдатель слышит его из флага dy события 'shot')
      this.pushEvent({ k: 'shot', team, idx: c.idx, dy: 1 });
      return true;
    }

    /* ДВУСТВОЛКА (обрез): два ствола — два выстрела дробью. Каждый выстрел —
       ВЕЕР ДРОБИ: pellets пуль kind 'bullet' (общий механизм с мяу-пулемётом —
       урон касанием, дробь понемногу косят землю; grav/dmg — из вложенного
       конфига shotgun, как burst у пулемёта). ОСОБОЕ правило хода: после
       ПЕРВОГО выстрела ход НЕ завершается — фаза возвращается в aim, кот
       полноценно ходит и стреляет, таймер тикает; выбор оружия зафиксирован
       (dblLock: ветка выше в tryFire и selectWeapon в main.js не пускают
       другое оружие). После ВТОРОГО выстрела — или если заряды кончились после
       первого — обычный отход: flight → затихание → passTurn. Состояние
       dblLock живёт до nextTurn; по сети едет полем db снапшота (сторож хоста,
       забирая жетон обратно, продолжает ход с той же фиксацией) */
    if (w.shotgun) {
      const sc = w.shotgun;
      const v = lerp(w.minV, w.maxV, pw / 100);
      const mx = c.x + Math.cos(angle) * 24, my = c.y - 4 + Math.sin(angle) * 24;
      const n = sc.pellets || 8;
      for (let i = 0; i < n; i++) {
        // веер: равномерно по дуге ±spread + лёгкий случайный шум (как salvo, но дробь)
        const sa = angle + (n > 1 ? (i / (n - 1) - 0.5) * 2 * (sc.spread || 0.1) : 0) + rand(-0.02, 0.02);
        const sp = v * rand(0.94, 1.06);
        this.projectiles.push({
          kind: 'bullet', w: weaponIdx,
          x: mx, y: my,
          vx: Math.cos(sa) * sp, vy: Math.sin(sa) * sp,
          fuse: 0, owner: team, ownerIdx: c.idx, t: 0, st: 0,
          life: sc.life || 0.55,
        });
      }
      c.face = Math.cos(angle) >= 0 ? 1 : -1;
      c.recoilT = RECOIL_T; c.recoilA = angle; // отдача — чистый визуал (физику не трогает)
      this.spawnMuzzleFx(mx, my, angle, true); // вспышка у дула: выстрел громкий
      Sfx.bang(); // гаубичный хлопок (наблюдатель слышит его из флага snd 'g' события)
      const second = this.dblLock; // первый выстрел этого хода уже был?
      this.dblLock = true;
      this.aim.charging = false; this.aim.power = 0;
      if (!second && c.ammo[weaponIdx] > 0) {
        /* первый ствол: ход ПРОДОЛЖАЕТСЯ — фаза обратно в aim (кот полноценно
           ходит и стреляет, таймер тикает), «отход» НЕ открывается */
        this.phase = 'aim'; this.waitT = 0;
        this.toast('Второй ствол! Ход продолжается');
        this.addFloater(c.x, c.y - 46, 'Ещё ствол!', '#ffd98a');
      } else {
        /* второй ствол (или первый — но заряды кончились): обычный отход */
        this.phase = 'flight'; this.waitT = 0;
        this.openRetreat(c);
      }
      this.pushEvent({ k: 'shot', team, idx: c.idx, x: mx | 0, y: my | 0, a: +angle.toFixed(2), hv: 1, snd: 'g' });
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
    /* бросковый жест «оружия в лапах» (чистый визуал): у метательного рука
       домахивает вперёд после отпуска; начало взмаха — запомненный замах
       (отрисовка render.drawCat читает throwT/throwW) */
    if (weaponHoldKind(w) === 'throw') { c.throwT = THROW_T; c.throwW = clamp(pw / 100, 0, 1); }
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
    // хит-маркеры тают (визуал живёт HITMARK_T с; спавнит ТОЛЬКО симулятор в
    // damageCat — в MP на машине наблюдателя своих маркеров нет, но тик общий:
    // дешёвый и по конвенции визуала)
    for (let i = this.hitmarkers.length - 1; i >= 0; i--) {
      this.hitmarkers[i].t += dt;
      if (this.hitmarkers[i].t > HITMARK_T) this.hitmarkers.splice(i, 1);
    }
    /* капельки «Коктейля Мурзикова» летят по баллистическим дугам к местам
       воспламенения (общий блок — у ОБЕИХ сторон: наблюдатель спавнит свои
       капельки из события molotovPop, траектория та же — molotovDropArc из
       тех же точек; позиции аналитические, без дрейфа). По прилёту симулятор
       зажигает кучку лавы (флаг lava) — она уедет наблюдателю полем lb
       следующего снапшота (протокол не тронут; эффект появления кучки
       доигрывает applySnapshot); капельки наблюдателя — чисто визуальные.
       Окно полёта (≤0.55 с) короче ожидания сеттла хода (0.85 с), поэтому
       кучки всегда вспыхивают раньше передачи хода */
    for (let i = this.molotovDrops.length - 1; i >= 0; i--) {
      const d = this.molotovDrops[i];
      d.t += dt;
      if (d.t >= d.T) {
        this.molotovDrops.splice(i, 1);
        if (d.lava && this.state === 'playing') {
          this.lavas.push({ x: d.tx, y: d.ty, seed: (Math.random() * 1e9) | 0, turns: d.turns, t: 0 });
          this.spawnParticles('fire', d.tx, d.ty - 4, 5);
          this.shake = Math.min(20, this.shake + 4);
          Sfx.boom(0.6); // как у lavaTouch: вспыхнувшая кучка слышна обеим сторонам
        }
        continue;
      }
      d.x = d.x0 + d.vx * d.t;
      d.y = d.y0 + d.vy0 * d.t + 0.5 * GRAV * d.t * d.t;
      d.vy = d.vy0 + GRAV * d.t;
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
      // рёв огнемёта: пока на поле есть пиксель огненной струи
      this._updateFlameRoar();
      // писк замедлителя мины: тик на каждую десятую отсчёта (обе стороны)
      this._updateMineBeeps();
      // тик последних секунд хода: щелчок на смену целой секунды ≤5 (обе стороны)
      this._updateTimerTick();
    }
    /* настроение котов: шипение врагу рядом, распушенный хвост/поворот у
       взрыва, простой чес/зев — у всех ролей и состояний (как _updateHold):
       на финальной сцене коты не застывают на середине шипения */
    this.updateCatMoods(dt);
    /* оружие в лапах: посадка/подъём, замах и бросковый жест — у всех ролей
       и состояний (вне 'playing' hold'а нет — коты встают сами) */
    this._updateHold(dt);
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
    /* тряска — настройка машины (чекбокс «Тряска камеры» в меню, catz-shake):
       множитель стоит в ЕДИНСТВЕННОЙ точке присвоения трясущих смещений —
       render.js читает те же shakeX/shakeY и не тронут; в MP камера локальна
       у обеих сторон, протокол не тронут. Та же величина shake тает как раньше
       (взрыв «слышен» частицами и звуком) — обнулены только смещения кадра */
    const shk = this.shakeOn ? this.shake : 0;
    this.shakeX = rand(-1, 1) * shk;
    this.shakeY = rand(-1, 1) * shk;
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

  /* Рёв огнемёта: луп (Sfx.flameRoar) звучит, пока на поле есть пиксель
     огненной струи (w.flame). Как жужжание жука и шуршание мыши — читает
     ТОТ ЖЕ массив снарядов, что и физика: у наблюдателя он пересобирается
     снапшотом, поэтому струя слышна на обеих сторонах MP и во всех режимах;
     вызывается из update() рядом с _updateMouseRustle — по сети ничего не
     едет (протокол не тронут). Глохнет сам, когда догорел последний пиксель */
  _updateFlameRoar() {
    const on = this.projectiles.some(p => WEAPONS[p.w] && WEAPONS[p.w].flame);
    if (on === this._flameRoarOn) return;
    this._flameRoarOn = on;
    Sfx.flameRoar(on);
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

  /* Тик последних секунд хода: тихий щелчок (Sfx.tick) на СМЕНУ целой
     секунды, пока остаток ≤ TIMER_TICK_FROM (5). Идёт у ОБЕИХ сторон:
     симулятор тикает по своему timer, наблюдатель — по пришедшему снапшотом
     (tl — целые секунды; onset опаздывает на кадр-два, не слышно — конвенция
     как у шипения/писка мины). Таймер тикает ТОЛЬКО в фазе aim (updateSim) —
     вне её (полёт/развозка/указка) тиков нет; на паузе update с ранним
     возвратом — таймер замирает, тиков нет (конвенция «Атмосфера 5»).
     _tickLast — последняя прозвучавшая секунда: при t >= prev тишина
     (новый ход: таймер вырос до TURN_TIME; та же секунда: пауза/возврат в
     aim после двустволки/дубль снапшота у наблюдателя). На истечении
     (timer <= 0) skipTurn уводит фазу из aim — тика на нуле нет.
     Протокол не тронут: остаток едет полем tl снапшота, звук локален */
  _updateTimerTick() {
    if (this.phase !== 'aim' || !(this.timer > 0)) return;
    const t = Math.ceil(this.timer);
    const prev = this._tickLast;
    if (t >= prev) { this._tickLast = t; return; }
    this._tickLast = t;
    if (t <= TIMER_TICK_FROM) Sfx.tick(t);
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
      if (this.timer <= 0) { this.timer = 0; this.skipTurn(true); }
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
    /* пулемёт: пока идёт очередь этого кота, он ПРИЖАТ к месту — не ходит
       и не прыгает (отложенный прыжок не копится, инерция гасится трением
       о землю); ствол при этом медленно доворачивается за мышью
       (updateSprays). Очередь из ящика (owner undefined) — среда, не жмёт */
    if (this._mgFiring(c)) { dir = 0; jump = false; c.jumpBufT = 0; }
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
      c.flameCd = Math.max(0, c.flameCd - dt);   // кулдаун ожога от прямой струи огнемёта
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
        c.dmgTaken += c.hp; // утопление тоже «полученный урон» (🛡): остаток hp списан —
                            // симметрично наблюдателю, который считает падение hp в снапшоте
                            // как урон (та же конвенция, что у hurtT ниже)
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

  /* сработавшая мина завершает текущий ход */
  endTurnAfterMine() {
    if (this.phase === 'aim') {
      this.phase = 'flight'; this.waitT = 0;
      this.aim.charging = false; this.aim.power = 0;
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

  /* урон коту: byTeam — команда-автор (статистика урона/фрагов; -1 — без
     авторства: среда, ящики, лава); cause — код причины смерти для разбивки
     финального экрана ('boom'|'water'|'lava'|'mimic'|'fall'; по умолчанию
     'boom' — любое оружие: взрыв, молния, пули); byIdx — idx кота-автора
     (урон ПО КАЖДОМУ коту для «MVP матча»; undefined/-1 — безличная
     атрибуция, как у лавы и ящиков). Урон считается только по реально
     списанному hp, чтобы перегруз не раздувал счёт */
  /* quiet (6-й аргумент) — тихое применение урона: тики яда ос бьют
     каждые доли секунды, и полный набор feedback'а (звук, шерсти) на каждом
     тике шумел бы и захламлял экран. Тихий режим: без звука и шерсти; цвет
     флоатера — по причине из DMG_FLOAT_COL (яд — фиолетовый); смерть/
     статистика/очередность хода — как всегда */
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
    c.dmgTaken += Math.min(dmg, c.hp); // полученный урон (🛡): НЕ зависит от авторства
                                       // (среда через damageCat — жёсткое приземление — тоже
                                       // считается); перебор не раздувает счёт — кламп по
                                       // реальному списанию hp (та же величина, что dealt)
    c.hp -= dmg;
    c.hurtT = HURT_T;
    /* пачка урона за кадр-два (осы, дробь, кластер, тики яда) — флоатеры
       одного кота складываются столбиком: каждый ещё живой «-N» этого же
       кота поднимает новый на DMG_STACK_DY px (не более DMG_STACK_MAX) */
    let stack = 0;
    for (const f of this.floaters) if (f.tag === c) stack++;
    if (stack > DMG_STACK_MAX) stack = DMG_STACK_MAX;
    this.addFloater(c.x, c.y - 36 - stack * DMG_STACK_DY, '-' + dmg, DMG_FLOAT_COL[cause] || DMG_FLOAT_COL.boom, c);
    /* хит-маркер «твоё попадание зашло»: ЛОКАЛЬНАЯ команда попала по ВРАГУ —
       белое ✕ в позиции врага (смертельный удар тоже помечается). ФРЕНДЛИФАЕР
       (byTeam === c.team) и СРЕДА (byTeam < 0: мины, ящики, жёсткое приземление)
       маркера не получают. damageCat зовёт ТОЛЬКО симулятор — в MP маркер
       остаётся на машине стрелявшего (жетон симуляции у стороны, ЧЕЙ ход);
       протокол не тронут */
    if (byTeam >= 0 && byTeam !== c.team && byTeam === this.localTeam()) {
      if (this.hitmarkers.length >= HITMARK_MAX) this.hitmarkers.shift(); // пачка (дробь/кластер/пулемёт) не заваливает экран
      this.hitmarkers.push({ x: c.x, y: c.y - 6, t: 0 });
    }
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
    this._lastCatAlert(team); // «последний кот отряда» — проверка ЖИВЫХ после каждой смерти
  }

  /* «Последний кот отряда»: у команды остался ЕДИНСТВЕННЫЙ кот — момент
     драматургии («отряд на последнем дыхании») не должен проходить молча.
     Вызов из _countDeath покрывает ВСЕ четыре точки смерти: симулятор
     (смерть в damageCat, падение за карту и утопление в updateCats) и
     наблюдатель MP (событие die снапшота — к этому моменту cats уже
     обновлены строками выше applySnapshot). Тост ОДИН раз на команду за
     матч (флаг _lastCatDone — страховка поверх _deathSeen; добивание
     павшего повторный тост не даст). При НУЛЕ живых тоста нет — матч
     заканчивается (checkWipe), победителя скажет финальный экран. Сторона
     тоста локальна (как у утопления/валерьянки): обе стороны MP зовут
     _countDeath из своих же данных — тост получают обе, ПРОТОКОЛ НЕ ТРОНУТ
     (событие die уже несёт team/idx). Живых считаем тем же фильтром
     alive, что и полоса отряда (1.0.37); имена котов уникальны в матче
     (rollNames исключает клички другой команды), поэтому имя в тосте
     не двусмысленно */
  _lastCatAlert(team) {
    if (this._lastCatDone[team]) return;
    const alive = this.cats.filter(c => c.team === team && c.alive);
    if (alive.length !== 1) return;
    this._lastCatDone[team] = true;
    this.toast('🐾 Последний кот отряда: ' + alive[0].name + '!');
    Sfx.lead(); // тихий акцент (тот же голос, что у MVP-лида — но это тревога, не победа)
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
    this.dblLock = false; // фиксация двустволки с матча не переезжает
    this.zapPending = null; // зарядка молнии с матча не переезжает
    this.beams = []; this.railCam = null; this.molotovDrops = []; // лучи, показ рейлгана и капельки коктейля — с матча не переезжают
    this.hitmarkers = []; // хит-маркеры «твоё попадание зашло» — с матча не переезжают
    Sfx.planeHum(false);
    Sfx.bugBuzz(false); this._bugBuzzOn = false; // жужжание жука замолкает вместе с матчем
    Sfx.mouseRustle(false); this._mouseRustleOn = false; // шуршание мыши замолкает вместе с матчем
    Sfx.flameRoar(false); this._flameRoarOn = false;     // рёв струи огнемёта замолкает вместе с матчем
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
    for (const b of this.lavaBlobs) { // падающая лава: свободное падение между снапшотами (та же гравитация, что у симулятора)
      b.vy += GRAV * dt;
      b.y += b.vy * dt;
    }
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
        // от полной длины, иначе камера резала бы её край. Огнемёт: вместо
        // стрелки превью — конус струи, окно считаем от её дальности (иначе
        // край конуса и дальние вспышки огня резались бы краем кадра).
        // Двустволка: превью — веер дроби 180 px, окно от его длины
        const reach = wSel.flame ? ((wSel.flame.reach || 170) + 12)
          : wSel.burst ? 160 : wSel.shotgun ? 180 : 34 + (wSel.fixedPow ? 100 : (this.aim.charging ? this.aim.power : 50)) * 0.9 + 14;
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
      /* db — фиксация двустволки: первый выстрел был, выбор зафиксирован на
         втором стволе (наблюдателю — для дока; хосту — из снапшотов гостя:
         сторож, забирая жетон обратно, продолжает ход с той же фиксацией).
         Старый клиент лишнее поле проигнорирует; новый со старым хостом
         поля не получит — m.db undefined → false */
      db: this.dblLock ? 1 : 0,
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
      /* 8-е поле — x СЛЕДУЮЩЕЙ точки сброса самолёта развозки (золотое кольцо
         на миникарте наблюдателя: место приземления ящика известно с рождения
         самолёта, SUPPLY_FLY_T 2 с; чёрточка самолёта показывает лишь, ГДЕ
         машина); −1 = сбросов не осталось (после сброса ящик уже виден точкой).
         Бомбардировщику поле не нужно (бомбы падают почти вертикально под
         самолёт) — тоже −1. Старый клиент лишнее поле проигнорирует; новый со
         старым хостом поля не получит — a[7] undefined → метки нет */
      pl: this.planes.map(pl => [pl.w, Math.round(pl.x), Math.round(pl.y), Math.round(pl.vx), pl.dir, pl.done, pl.kind === 'supply' ? 1 : 0, pl.kind === 'supply' && pl.done < pl.drops.length ? Math.round(pl.drops[pl.done]) : -1]),
      /* 5-е поле — golden: золотой ящик (секретное оружие). Старый клиент
         лишнее поле проигнорирует; новый со старым хостом не получит его —
         a[4] undefined → обычный ящик */
      sc: this.crates.map(cr => [Math.round(cr.x), Math.round(cr.y), cr.landed ? 1 : 0, cr.mimic ? 1 : 0, cr.golden ? 1 : 0]),
      /* 5-е поле — fire: пятно ЗАЖЖЕНО ОГНЕМ огнемёта, а не лавой (старый
         клиент лишнее поле проигнорирует — пятно горит как лава, как раньше;
         новый со старым хостом поля не получит — fire 0). Нужно, чтобы
         наблюдатель дал мягкую вспышку вместо «баха» и лавового трясу кадра,
         а updateLavas посчитал причину смерти «огонь» */
      lb: this.lavas.map(l => [Math.round(l.x), Math.round(l.y), l.turns, l.seed, l.fire ? 1 : 0]),
      /* падающие сгустки лавы: [x, y, vy, seed] — без них наблюдатель видел
         только самолёт, а кучки лавы появлялись сразу упавшими (лаг-удар).
         Старый клиент поле проигнорирует; новый со старым хостом его не
         получит — m.vb undefined → пустой список, как раньше */
      vb: this.lavaBlobs.map(b => [Math.round(b.x), Math.round(b.y), Math.round(b.vy), b.seed]),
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
    /* фиксация двустволки: наблюдатель синхронизируется снапшотом (свой ход
       гость с жетоном фиксирует локально в tryFire; хост получает db из
       снапшотов гостя — на случай возврата жетона сторожем). Старый хост
       поля не шлёт — false, как и было */
    this.dblLock = !!m.db;
    for (const a of m.c) {
      const c = this.catAt(a[0], a[1]);
      if (!c) continue;
      /* падение hp = урон: у наблюдателя кот тоже моргает и даёт красную
         виньетку (у симулятора hurtT ставит damageCat; по сети hurtT не
         едет — выводим его из самих снапшотов, протокол не тронут), а разница
         копится в dmgTaken (🛡 полученный урон — то же выведение из падения
         hp, симметрично накоплению damageCat у симулятора; утопление нулит
         hp на симуляторе, поэтому наблюдатель насчитает его там же).
         Лечение hp только растёт — под это условие не попадает */
      if (a[4] < c.hp) { c.hurtT = HURT_T; c.dmgTaken += c.hp - a[4]; }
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
    // производные снаряды (бомбы самолёта, пули, пиксели струи) на госте получают свой kind по оружию
    this.projectiles = m.p.map(a => {
      const ww = WEAPONS[a[0]];
      // дробь двустволки — те же пули, что и у мяу-пулемёта (kind 'bullet')
      const kind = ww.plane ? 'bomb' : (ww.burst || ww.shotgun ? 'bullet' : (ww.flame ? 'flame' : ww.key));
      return { kind: kind, w: a[0], x: a[1], y: a[2], vx: a[3], vy: a[4], t: 0, fuse: a[5] >= 0 ? a[5] : undefined, st: a[6] || 0, owner: a[7] | 0, fuseT: a[8] !== undefined && a[8] > 0 ? a[8] : undefined };
    });
    /* dropX — x следующей точки сброса развозки (8-е поле pl снапшота;
       золотое кольцо на миникарте наблюдателя — см. drawMinimap). −1/отсутствие
       (старый хост поля не шлёт) → undefined → метки нет. drops у наблюдателя
       пуст: самолёт он не симулирует, метка берётся с провода */
    this.planes = (m.pl || []).map(a => ({ kind: a[6] === 1 ? 'supply' : 'bomb', w: a[0], dir: a[4], done: a[5], drops: [], dropX: a[7] !== undefined && a[7] >= 0 ? a[7] : undefined, x: a[1], y: a[2], vx: a[3], t: 0 }));
    // ящики развозки: позиции с интерполяцией; задержали приземление — держим камеру.
    // Индекса содержимого в sc НЕТ (скрыто от гостя) — cr.w восстанавливает
    // _crateWeapon при подборе/подрыве (кидает заново; золотому — секретное)
    const prevCrates = this.crates;
    this.crates = (m.sc || []).map(a => ({ x: a[0], y: a[1], tx: a[0], ty: a[1], vy: 0, t: 0, landed: !!a[2], mimic: !!a[3], golden: !!a[4] }));
    /* горящие пятна: список полный. Новый seed = сгусток только что коснулся
       земли — удар наблюдателю доигрывается (симулятор сыграл его в
       lavaTouch; у воды удара нет — вместо пятна op 'deposit' с водой,
       а плеск играет ветка ops ниже). Старый хост шлёт тот же lb —
       сравнение seed'ов работает и с ним */
    const prevLavaSeeds = new Set(this.lavas.map(l => l.seed));
    this.lavas = (m.lb || []).map(a => ({ x: a[0], y: a[1], turns: a[2], seed: a[3], t: 0, fire: a[4] ? 1 : 0 }));
    for (const lv of this.lavas) {
      if (prevLavaSeeds.has(lv.seed)) continue;
      /* новый seed = пятно только что зажглось: симулятор уже сыграл его удар
         (lavaTouch / flameIgnite), здесь доигрывает вторую сторону. ОГОНЬ
         огнемёта вспыхивает МЯГКО (флаг fire 5-го поля lb): только язычки
         пламени, без «баха» и тряски — иначе струя, поджигающая землю,
         грохотала бы как лавовый удар */
      if (lv.fire) {
        this.spawnParticles('fire', lv.x, lv.y - 4, 4, LAVA_FIRE);
        continue;
      }
      this.spawnParticles('fire', lv.x, lv.y - 4, 6);
      this.shake = Math.min(20, this.shake + 4);
      Sfx.boom(0.6);
    }
    /* падающие сгустки лавы: наблюдатель пересобирает список из снапшота
       (старый хост поля vb не шлёт — список пуст, падение не видно, как
       раньше); между снапшотами updateGuest докручивает падение гравитацией */
    this.lavaBlobs = (m.vb || []).map(a => ({ x: a[0], y: a[1], vy: a[2], seed: a[3] }));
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
    /* свист падающей лавы: на каждую новую кучку в снапшоте (симулятор играет
       его в updatePlanes; счётчик-дельта, как у свиста бомб) */
    const nBlobs = this.lavaBlobs.length;
    const nNewBlobs = nBlobs - (this._lavaSeen || 0);
    for (let i = 0; i < nNewBlobs; i++) Sfx.whistle(0.6);
    this._lavaSeen = nBlobs;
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
        if (op[4] === 1) { // сгусток упал в воду: плеск у ватерлинии (как у симулятора в lavaTouch)
          this.spawnParticles('puff', op[1], OCEAN_Y, 6);
          Sfx.splash();
        }
        continue;
      }
      const fl = this.terrain.explode(op[0], op[1], op[2]);
      this._floodFx(fl, op[0], op[1]);   // гость детектит затопление из той же операции
      if (op[3]) { this.spawnParticles('dirt', op[0], op[1], 3); continue; }
      this.spawnExplosionFx(op[0], op[1], op[2]);
      this.shake = Math.min(20, 9 + op[2] * 0.09);
      Sfx.boom(op[2] > 60 ? 1.25 : 1);
      this.catStartle(op[0], op[1], op[2]); // коты у грохота: резкий поворот + распушенный хвост
    }
    const burns = [];  // коты, укушенные ЛАВОЙ в этом снапшоте (для объединённого тоста)
    const burnsFire = []; // то же, но от ОГНЯ огнемёта (тост называется иначе)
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
      } else if (e.k === 'burn') { // огонь/лава: кот горит — искры в его месте и тост (если кот жив)
        const c = this.catAt(e.team, e.idx);
        if (c) {
          this.spawnParticles('fire', c.x, c.y - 8, 4, LAVA_FIRE);
          if (c.alive) (e.f ? burnsFire : burns).push(c); // e.f — это ОГОНЬ огнемёта (старый симулятор флаг не шлёт → «Лава», как раньше)
        }
      } else if (e.k === 'flameHit') { // прямая струя огнемёта обожгла кота: язычки
        // пламени на коте (урон и hp придут снапшотом). Тоста НЕТ на обеих
        // сторонах: струя жжёт часто, текст только заглушал бы бой —
        // «горит» скажет тост площадного огня, когда кот встанет в огонь
        const c = this.catAt(e.team, e.idx);
        if (c) this.spawnParticles('fire', c.x, c.y - 8, 3, LAVA_FIRE);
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
        else if (e.snd === 'f') Sfx.whoosh(); // огнемёт: «вжух» запуска струи (дальше рёв ведёт луп по стражу снарядов)
        /* «мяу» — самый старый звук выстрела; больше не играет там, где у
           оружия уже есть свой: бумеранг (флаг bm), динамит (флаг dy — у
           симулятора только шипение фитиля), телепорт (snd='t' — событие 'tp'
           озвучено отдельно), огнемёт (snd='f' — свой «вжух» выше). Старый
           симулятор этих флагов snd не шлёт — там «мяу» остаётся, как раньше */
        else if (!e.mt && !e.dy && e.snd !== 'b' && e.snd !== 't' && e.snd !== 'f') Sfx.meow(1.35, 0.16, 0.14);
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
      } else if (e.k === 'molotovPop') { // коктейль Мурзикова разбился:
        // «дзинь» стекла и осколки слышит и видит наблюдатель (сама главная
        // кучка приехала полем lb снапшота — эффект появления, огонь, тряска
        // и «бах», проигрывается в цикле lavas выше). Поле t — ЦЕЛИ разлёта:
        // наблюдатель спавнит чисто визуальные капельки по ТЕМ ЖЕ дугам, что
        // и симулятор (molotovDropArc из тех же точек) — разлёт видит ОБЕ
        // стороны MP; сами кучки приедут lb, когда симулятор зажигает их по
        // прилёту своих капелек (полей капелек в протоколе НЕТ)
        this.spawnParticles('spark', e.x, e.y - 4, 8, GLASS_SHARD);
        Sfx.glassBreak();
        if (Array.isArray(e.t)) {
          for (const tp of e.t) {
            const a = molotovDropArc(e.x, e.y - 6, tp[0], tp[1]);
            this.molotovDrops.push({
              x0: e.x, y0: e.y - 6, x: e.x, y: e.y - 6,
              vx: a.vx, vy0: a.vy0, vy: a.vy0, T: a.T, t: 0,
              tx: tp[0], ty: tp[1],
            });
          }
        }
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
    if (burns.length) this.toast(this._burnToastText(burns, 'Лава'));
    if (burnsFire.length) this.toast(this._burnToastText(burnsFire, 'Огонь'));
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
        // same: 1 — гость просит реванш на той же карте (старый гость без
        // поля даёт !!undefined = false — новая карта, совместимость в обе стороны)
        this.restartRematch(!!m.same);
      }
    } else if (this.mode === 'guest') {
      if (m.s === 'f') this.applySnapshot(m);
      else if (m.s === 'tk') { if (!m.on) this.guestHasToken = false; } // хост забрал жетон (сторож)
      else if (m.s === 'over') this.endMatch(m.winner);
    }
  }

  /* Реванш. По умолчанию — новая карта (новый seed). sameMap («та же карта»):
     this.seed переживает конец матча (перекатывается только в startMatch),
     поэтому передаём его заново — генерация ландшафта детерминирована от
     seed, клички котят тоже (rollNames от seed, см. improvements 1.0.24);
     гость получит карту тем же PNG-путём (sendStart везёт seed). Настройки
     боя (mapScale/cats/arsenal/turnTime) и так переживают реванш — opts не
     несут их. Флаг приходит от гостя в rematch-ask (same: 1). */
  restartRematch(sameMap) {
    const names = this.names;
    const seed = sameMap ? this.seed : (Math.random() * 1e9) | 0;
    this.startMatch({ mode: 'host', seed, names });
    this.sendStart();
    if (this.onRematch) this.onRematch(!!sameMap);
  }
}
