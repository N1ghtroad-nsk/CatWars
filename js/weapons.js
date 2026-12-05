'use strict';

/* ============================ Таблица баланса: оружие ============================
 * Все параметры оружия — здесь; баланс правится без касания кода.
 * Файл .js, а не .json, потому что игра обязана работать с file://, а оттуда
 * fetch/XHR для json браузеры блокируют; содержание — чистый data-литерал.
 *
 * ammo — заряды на кота: конечный запас 1–5 у SPECIAL-оружия, восполняется
 * ящиками припасов; Infinity = не кончается у базового оружия (рыба и
 * базука). Тратятся при выстреле (балка — при установке). null в проводе
 * превращается в Infinity в normalizeWeapons. Оружие с 0 зарядов прячется
 * из дока (refreshWeaponBtns), бесконечное — всегда видно.
 *
 * Мультиплеер: хост шлёт СВОЮ таблицу гостю в start-сообщении (поле wp,
 * JSON round-trip: Infinity превращается в null). Гость применяет её
 * setWeaponsTable() и использует только в рамках этой партии — локальный
 * файл при этом не переписывается.
 *
 * Необязательные поля (burst/plane/cluster/field/heal/runner/mine/cuke/ai/
 * zap/teleport/stun) ставятся только нужному оружию; числовые поля при
 * отсутствии получат нули/единицы в normalizeWeapons (game.js). Горячие
 * клавиши 1–9, 0 — это позиции в таблице. Поле field принимает 'pull'
 * (тянет к меня), 'push' (распихивает) и 'suck' (чёрная дыра: тянет К ЦЕНТРУ
 * и притягивает ящики припасов). */

const WEAPONS_DATA = [
  // базука — ПЕРВАЯ позиция (дефолтное оружие), заряды бесконечны:
  // дальнобойная ракета, баллистическая дуга, урон 34, летит значительно
  // дальше (maxV 1500 против 950 у рыбы). Флаг bazooka — под векторную
  // отрисовку render.drawRocket (нос по движению)
  { key: 'bazooka',  name: 'Базука',          icon: '🚀', hint: 'дальнобойный выстрел: урон 50 в центре, к краю — резкий спад', minV: 500, maxV: 1500, grav: 1.0, wind: 0.6, radius: 50, dmg: 50, falloff: 2, fuse: 0, bounce: 0, bazooka: 1, ammo: Infinity },
  { key: 'fish',     name: 'Рыба',          icon: '🐟', hint: 'быстро и прямо',        minV: 380, maxV: 950, grav: 1.0,  wind: 1.0,  radius: 50,  dmg: 34, fuse: 0,   bounce: 0,    ai: 1, ammo: Infinity },
  { key: 'yarn',     name: 'Клубок',        icon: '🧶', hint: 'отскакивает, фьюз',     minV: 300, maxV: 800, grav: 1.0,  wind: 0.55, radius: 85,  dmg: 55, fuse: 2.6, bounce: 0.55, ai: 1, ammo: 3 },
  { key: 'milk',     name: 'Молоко',        icon: '🥛', hint: 'лечит, не калечит',     minV: 340, maxV: 860, grav: 0.85, wind: 0.35, radius: 85,  dmg: 0,   fuse: 0,   bounce: 0,    heal: 30, ai: 1, ammo: 4 },
  { key: 'rock',     name: 'Тяжёлый корм',  icon: '🪨', hint: 'тяжёлый прямой удар',   minV: 300, maxV: 760, grav: 1.25, wind: 0.6,  radius: 62,  dmg: 62, fuse: 0,   bounce: 0,    ai: 1, ammo: 2 },
  { key: 'pot',      name: 'Горшок земли',  icon: '🏺', hint: 'огромная воронка',      minV: 320, maxV: 820, grav: 1.0,  wind: 0.8,  radius: 105, dmg: 18, fuse: 0,   bounce: 0,    ai: 1, ammo: 2 },
  { key: 'mouse',    name: 'Заводная мышь', icon: '🐭', hint: 'бежит по земле и взрывается', minV: 260, maxV: 700, grav: 1.0, wind: 0.4, radius: 60, dmg: 40, fuse: 10.0, bounce: 0, runner: 1, ai: 1, ammo: 3 },
  { key: 'mint',     name: 'Мятный шарик',  icon: '🍬', hint: 'тянет котов, потом взрыв', minV: 300, maxV: 780, grav: 1.0, wind: 0.6, radius: 90, dmg: 48, fuse: 0, bounce: 0, field: 'pull', fieldR: 240, fieldT: 2.2, ai: 1, ammo: 3 },
  { key: 'mine',     name: 'Мина-«Овсянка»',icon: '💣', hint: 'отскакивает и ждёт кота', minV: 280, maxV: 760, grav: 1.0, wind: 0.5,  radius: 80,  dmg: 58, fuse: 0,   bounce: 0.45, mine: 1, triggerR: 84, ai: 1, ammo: 3 },
  { key: 'mg',       name: 'Мяу-пулемёт',   icon: '🔫', hint: 'очередь из 20 пуль',     minV: 200, maxV: 400, grav: 0,    wind: 0,    radius: 0,   dmg: 0,  fuse: 0,   bounce: 0,
    burst: { count: 20, rate: 0.045, spread: 0.09, speed: 1250, dmg: 5, grav: 0.25 }, ammo: 2 },
  { key: 'air',      name: 'Авианалёт',     icon: '🛩️', hint: 'самолёт сбросит бомбы на цель', minV: 100, maxV: 100, grav: 0, wind: 0, radius: 0, dmg: 0, fuse: 0, bounce: 0, ai: 1,
    plane: 1, bombs: { count: 4, gap: 150, radius: 55, dmg: 36 }, ammo: 2 },
  { key: 'cluster',  name: 'Кластер-рыбка', icon: '🐠', hint: 'дробицца на 3 рыбки',   minV: 320, maxV: 820, grav: 1.0,  wind: 0.7,  radius: 40,  dmg: 26, fuse: 0,   bounce: 0,    cluster: { n: 3, spread: 260, up: 260 }, ai: 1, ammo: 3 },
  { key: 'valerian', name: 'Валерьяновый дым', icon: '💨', hint: 'усыпляет котов до урона', minV: 300, maxV: 780, grav: 0.9, wind: 0.7, radius: 120, dmg: 0, fuse: 0, bounce: 0, ammo: 4 },
  { key: 'balloon',  name: 'Мыльный пузырь',icon: '🫧', hint: 'распихивает в стороны',  minV: 300, maxV: 800, grav: 0.8,  wind: 0.8,  radius: 0,   dmg: 0,  fuse: 0,   bounce: 0,    field: 'push', fieldR: 150, fieldT: 1.3, ammo: 5 },
  { key: 'beam',     name: 'Балка',          icon: '🏗️', hint: 'A/D — поворот, клик — поставить', minV: 0, maxV: 0, grav: 0, wind: 0, radius: 0, dmg: 0, fuse: 0, bounce: 0, build: 1, ammo: 5 },
  // лазерная указка: выстрел без набора силы — проекцируется точка-приманка;
  // она едет за курсором с ограниченной скоростью и тянет котов в своём
  // радиусе (можно сманить врагов в воду). ИИ не использует (нет флага ai)
  { key: 'pointer',  name: 'Лазерная указка', icon: '🔦', hint: 'точка-приманка тянет котов', minV: 0, maxV: 0, grav: 0, wind: 0, radius: 0, dmg: 0, fuse: 0, bounce: 0,
    pointer: 1, dotR: 110, dotT: 4, dotSpeed: 240, pull: 1000, ammo: 4 },
  // огурец-страшилка: бросается как мина (отскакивает и ложится), лежит 5 ходов;
  // кот, вошедший в зону, пугается и убегает прочь, не думая о прыжках и воде
  { key: 'cuke',     name: 'Огурец',          icon: '🥒', hint: 'лежит 5 ходов; кот в зоне убегает', minV: 280, maxV: 760, grav: 1.0, wind: 0.5, radius: 0, dmg: 0, fuse: 0, bounce: 0.45,
    cuke: 1, zone: 95, panicSpd: 240, panicDist: 170, ammo: 3 },
  // лавовый удар: самолёт выплёскивает кучки пикселей лавы над целью;
  // пиксель на земле «горит» и оседает слоем земли, пиксель в воде сразу
  // становится слоем земли. ИИ использует только вдаль (вблизи обожжётся само)
  { key: 'lava',     name: 'Лавовый удар',    icon: '🌋', hint: 'лава: сгорает слоем земли; в воде — сразу', minV: 100, maxV: 100, grav: 0, wind: 0, radius: 0, dmg: 0, fuse: 0, bounce: 0, ai: 1,
    lava: 1, drops: { count: 3, gap: 110, turns: 3, dmg: 13, knock: 420 }, ammo: 2 },
  // супер-жук: бросок как мышь (бежит по земле), второй клик — взлёт и
  // быстрый полёт; A/D поворачивают; взрывается об землю/воду или через
  // 20 с (фьюз от броска). ИИ не использует (нет флага ai)
  { key: 'bug',      name: 'Супер-жук',       icon: '🪲', hint: 'бежит; клик — взлёт; A/D поворот', minV: 260, maxV: 700, grav: 1.0, wind: 0.4, radius: 72, dmg: 48, fuse: 0, bounce: 0,
    runner: 1, bug: 1, fly: { speed: 520, turn: 2.6, fuse: 20 }, ammo: 2 },
  // молния: разряд бьёт с неба ТОЧНО в цель (прицел как у авиаудара — клик по
  // карте); ландшафт не грызёт, но котов вокруг цели бьёт и оглушает.
  // ИИ использует: цель — ближайший враг (fallbackAirTarget)
  { key: 'zap',      name: 'Молния',          icon: '⚡', hint: 'удар с неба: бьёт и оглушает вокруг цели', minV: 0, maxV: 0, grav: 0, wind: 0, radius: 78, dmg: 44, fuse: 0, bounce: 0, ai: 1, zap: 1, stun: 0.7, ammo: 3 },
  // чёрная дыра: брошенный шаряк якорится и разворачивает воронку — тянет
  // котов (и притягивает ящики припасов) к центру, затем схлопывается взрывом
  { key: 'blackhole', name: 'Чёрная дыра',    icon: '🕳️', hint: 'тянет всех к центру, потом схлопывается', minV: 300, maxV: 760, grav: 1.0, wind: 0.5, radius: 95, dmg: 36, fuse: 0, bounce: 0, ai: 1,
    field: 'suck', fieldR: 200, fieldT: 3.0, ammo: 2 },
  // телепорт: кот МГНОВЕННО переносится к точке на карте (клик — как авиаудар);
  // можно телепортировать себя врагу в лицо… или в лужу. ИИ не использует
  { key: 'teleport', name: 'Телепорт',        icon: '🌀', hint: 'мгновенный перенос кота к точке', minV: 0, maxV: 0, grav: 0, wind: 0, radius: 0, dmg: 0, fuse: 0, bounce: 0, teleport: 1, ammo: 3 },
];