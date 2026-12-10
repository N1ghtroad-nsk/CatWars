'use strict';

/* ============================ Разрушаемый ландшафт ============================
 * Пиксельная карта: Uint8ClampedArray RGBA + offscreen canvas.
 * Коллизии — по alpha-каналу (см. «СЛОВАРЬ ALPHA-КАНАЛА» ниже: тем же каналом
 * кодируется слой пикселя — земля / твёрдый объект / задник за котами /
 * передник перед котами). Взрывы выедают круги и помечают dirty-участки.
 *
 * Генерация: архипелаг островов в океане (ниже OCEAN_Y — вода, падение
 * смертельно) -> пещерные тоннели-трубы с залом, пандусом-склоном к
 * поверхности и декором (мох, сталактиты) -> пещеры-арки в холмах ->
 * парящие острова -> грунтовые «грибы» -> безделушки (лотки, столбики,
 * плюш) — штампуются в пиксели карты, поэтому разрушаются взрывом как земля.
 *
 * Сеть: хост отдаёт гостю снимок карты как PNG (toPNG/fromPNG) — геометрия
 * совпадает пиксель-в-пиксель при любом движке; seed остаётся запасным путём.
 * ================================================================================= */

/* Размеры мира — НАСТРАИВАЕМЫЕ (настройка меню «Размер карты»): базовая карта
   5200×1500, малая/большая масштабируют её ×0.5/×1.5 вместе с ватерлинией.
   setWorldSize вызывается ДО генерации (локальные режимы — из меню, гость —
   из start-сообщения хоста: настройки гостя наследуются от хоста). Всё, что
   читает WORLD_W/WORLD_H/OCEAN_Y в бою, подхватывает новый размер само. */
const WORLD_W0 = 5200, WORLD_H0 = 1500, OCEAN_Y0 = 1080;
let WORLD_W = WORLD_W0;
let WORLD_H = WORLD_H0;
let OCEAN_Y = OCEAN_Y0;   // уровень океана: всё ниже — вода, падение в неё смертельно

/* Применить размер карты: k — множитель от базовой (0.5 / 1 / 1.5).
   Неизвестный k — средняя карта (старый протокол без поля ms у гостя). */
function setWorldSize(k) {
  k = (k === 0.5 || k === 1.5) ? k : 1;
  WORLD_W = Math.round(WORLD_W0 * k);
  WORLD_H = Math.round(WORLD_H0 * k);
  OCEAN_Y = Math.round(OCEAN_Y0 * k);
}

/* Стройбалка: геометрия живёт здесь — paintBeam вызывается и из game.js
   (установка), и из applySnapshot (операция гостя), и в снапшотах едет
   только (x, y, ang); размеры по умолчанию гарантируют одинаковый
   прямоугольник на хосте и у гостя. BEAM_ROT — скорость поворота (game). */
const BEAM_LEN = 120, BEAM_TH = 14, BEAM_ROT = 2.2;

/* Скорость подъёма воды в затапливаемой пещере (px/с): пролом в море →
   полость сообщается с океаном, уровень растёт от дна пещеры до потолка
   (или до уровня океана). Чисто темп анимации — физика воды не нужна. */
const FLOOD_RISE_SPEED = 220;

/* ---------- СЛОВАРЬ ALPHA-КАНАЛА: «твёрдость» (тип) пикселя ----------
   Альфа в карте — это НЕ прозрачность, а ТИП пикселя. Значения подобраны
   плотными, поэтому в отрисовке альфа по-прежнему работает как булево
   «видно/не видно», зато один буфер переносит слои и сквозь PNG гостю
   (PNG хранит альфу побитово — как и метку 254 для computeSurfaceRef):

     255 A_GROUND — земля (grunt). Ориентир теней подземья, кромка воды.
     254 A_SOLID  — твёрдый пиксель ОБЪЕКТА: шляпка гриба, стена коробки.
                    Он же метка «это объект» в _runIsProp — НЕ МЕНЯТЬ.
     252 A_BACK   — ЗАДНИК: рисуется вместе с ландшафтом, то есть ЗА котами,
                    но НЕ твёрдый. Внутренняя стенка домика/коробки: кот
                    стоит внутри, и фон за ним — тёплая «норка», а не небо.
     251 A_FRONT  — ПЕРЕДНИК: НЕ твёрдый, рисуется ПЕРЕД котами (чанками
                    drawTerrainFront): решётка лаза, трава, занавеска — кот
                    за ней прячется.
       0          — воздух.

   Твёрдое: a >= A_SOLID (Terrain.isSolid; groundY и вся физика идут от него).
   Значения 1..250 в карте — мусор: их быть не должно, поэтому кромка кратера
   в explode() реётся нацело (раньше там был плавный альфа-спад 0..255). */
const A_GROUND = 255, A_SOLID = 254, A_BACK = 252, A_FRONT = 251;
const A_SOLID_MIN = A_SOLID;   // твёрдое: a >= 254
const FRONT_CHUNK = 128;       // размер чанка переднего слоя, мировые px

/* Наклон декораций по ландшафту: коробка, домик, гриб и безделушка
   поворачиваются ВОКРУГ ТОЧКИ ОСНОВАНИЯ на угол не больше PROP_TILT_MAX —
   котам виден предмет, стоящий перпендикулярно склону, а не «против гравитации»
   на холме. Основание предмета — прямая линия, поэтому одного поворота мало:
   грунт вокруг неё не должен гулять больше PROP_BUMP (иначе под краем щель), а
   остаток прячется за утоплением низа штампа (PROP_SINK — он же запас на то,
   что грунт измеряется колонками с шагом 3 px). */
const PROP_TILT_MAX = 10 * Math.PI / 180;   // максимум наклона, рад
const PROP_SINK = 8;                        // минимум, на который низ штампа в грунте
const PROP_BUMP = 14;                       // разброс грунта вокруг линии основания (крупный объект)
const PROP_BUMP_SMALL = 10;                 // то же для безделушек и ножки гриба (база уже)

class Terrain {
  constructor(w = WORLD_W, h = WORLD_H, seed = 1) {
    this.w = w; this.h = h;
    this.data = new Uint8ClampedArray(w * h * 4);
    this.canvas = document.createElement('canvas');
    this.canvas.width = w; this.canvas.height = h;
    this.ctx = this.canvas.getContext('2d');
    // общий буфер: правки this.data сразу видны canvas при putImageData
    this.imageData = new ImageData(this.data, w, h);
    this.generate(seed);
  }

  /*----- генерация: холмы, пещеры, нависания, безделушки -----*/
  generate(seed) {
    const rng = mulberry32(seed);
    const { w, h } = this;
    const p1 = rng() * TAU, p2 = rng() * TAU, p3 = rng() * TAU, p4 = rng() * TAU;
    const base = h * 0.62;
    const data = this.data;
    const surf = this.surfaceY = new Int16Array(w);
    this.props = [];   // что стоит на карте: {k, x, y} — для отладки/тестов
    // передний слой (A_FRONT): чанки-канвасы для отрисовки поверх котов.
    // Безделушки штампуются в generate ПОСЛЕДНИМИ, поэтому чанки, собранные
    // при штампе, к концу генерации остаются честными.
    this.front = new Map();
    // затопление пещер: активные поднимающиеся области + служебные маски
    // (pend — «уже поднимается», vis — посещённые при поиске связности)
    this.floods = [];
    this._floodPend = null;
    this._floodVis = null;

    // зерно 4×4-блоками: PNG такого ландшафта жмётся в разы лучше пиксельного
    // шума, а на вид почти не отличается
    const nbw = (w >> 2) + 1, nbh = (h >> 2) + 1;
    const gnoise = new Uint8Array(nbw * nbh);  // трава 0..25
    const dnoise = new Uint8Array(nbw * nbh);  // земля 0..29
    const pnoise = new Uint8Array(nbw * nbh);  // камушки 0/1
    for (let i = 0; i < gnoise.length; i++) {
      gnoise[i] = (rng() * 26) | 0;
      dnoise[i] = (rng() * 30) | 0;
      pnoise[i] = rng() < 0.03 ? 1 : 0;
    }
    this.botY = new Int16Array(w);   // глубина основания острова (0 — пролив)
    this.bridgeSpans = [];           // пролёты мостов [x0, x1] — под запретом для грибов/безделушек

    // океан: карта — архипелаг. Остров = выпуклость presence p(x) в [0,1];
    // земля появляется только там, где поверхность выходит из-под воды,
    // под водой корень острова тонет в глубину. Боковые острова накрывают
    // спавн-полосы котов (0.105–0.28 и 0.72–0.895 от W; 3 кота —
    // 0.115–0.255 и 0.745–0.885, 5 котов — шире) с запасом.
    const isl = [
      { cx: w * (0.185 + (rng() - 0.5) * 0.024), rw: w * 0.17 * (0.92 + rng() * 0.16) },
      { cx: w * (0.50 + (rng() - 0.5) * 0.024), rw: w * 0.13 * (0.92 + rng() * 0.16) },
      { cx: w * (0.815 + (rng() - 0.5) * 0.024), rw: w * 0.17 * (0.92 + rng() * 0.16) },
    ];
    this._isl = isl;
    const pres = x => {
      let p = 0;
      for (const q of isl) {
        const d = Math.abs(x - q.cx) / q.rw;
        if (d < 1) p = Math.max(p, Math.pow(Math.cos(d * Math.PI) * 0.5 + 0.5, 0.62));
      }
      return p;
    };

    for (let x = 0; x < w; x++) {
      let top = base
        + 130 * Math.sin(x * 0.0016 + p1)
        + 75 * Math.sin(x * 0.0041 + p2)
        + 38 * Math.sin(x * 0.0107 + p3)
        + 16 * Math.sin(x * 0.031 + p4);
      top = clamp(Math.round(top), h * 0.30 | 0, OCEAN_Y - 120);
      const p = pres(x);
      const tY = Math.round(OCEAN_Y + 30 - Math.pow(p, 0.7) * (OCEAN_Y + 30 - top));
      surf[x] = tY;
      if (tY >= OCEAN_Y - 4) continue;   // пролив: вода до самого дна
      // корень острова сужается с глубиной (степень — конус, не колонна)
      const bot = Math.round(Math.max(tY + 10,
        OCEAN_Y + (h - OCEAN_Y) * Math.pow(Math.min(1, p * 1.15), 2)));
      this.botY[x] = bot;

      for (let y = tY; y <= bot; y++) {
        const bi = (y >> 2) * nbw + (x >> 2);
        const i = (y * w + x) << 2;
        const depth = y - tY;
        let r, g, b;
        if (depth < 5) {
          // трава
          const v = gnoise[bi];
          r = 74 + v; g = 150 + v; b = 66 + (v >> 1);
        } else {
          // земля с зерном и редкими камнями
          const v = dnoise[bi];
          const dk = clamp(depth / (bot - tY), 0, 1) * 34;
          r = 148 + v - dk; g = 99 + v * 0.7 - dk; b = 60 + v * 0.5 - dk * 0.6;
          if (pnoise[bi]) { r *= 0.72; g *= 0.72; b *= 0.75; } // камушек
        }
        data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
      }
    }

    // всё интересное — в средней зоне [0.30w..0.70w], чтобы проёмы не
    // ломали spawnCats (коты спавнятся на 0.10–0.27 и 0.73–0.90 от W)
    const zx0 = w * 0.30, zx1 = w * 0.70;

    // пещеры-арки в холмах: земляной «козырёк»-нависание над входом
    const arches = 1 + (rng() < 0.6 ? 1 : 0);
    for (let i = 0; i < arches; i++) this._genArch(rng, zx0, zx1);

    // пещерные тоннели (первый с залом); точки тоннелей — для плюша в пещерах
    const cavePts = [];
    const tunnels = 2 + (rng() < 0.5 ? 1 : 0);
    for (let i = 0; i < tunnels; i++) this._genTunnel(rng, i === 0, cavePts, zx0, zx1);

    // декор пещер (мох на полах, сталактиты с потолков) — после всех проколов
    this._genCaveDecor(rng);

    // связность архипелага: непроходимые проливы перекрываем мостами
    this._genBridges(rng);

    // парящие острова и грунтовые «грибы» со свесом шляпки
    const islands = 1 + (rng() < 0.6 ? 1 : 0);
    for (let i = 0; i < islands; i++) this._genIsland(rng);
    const shrooms = 1 + (rng() < 0.5 ? 1 : 0);
    for (let i = 0; i < shrooms; i++) this._genMushroom(rng);

    // коробки и кошачьи домики — крупные объекты в три слоя (арт в props.js).
    // ДО безделушек: крупный объект первый занимает место, мелкие потом
    // обходят его по this.props (там лежит ширина штампа).
    this._genBigProps(rng, zx0, zx1);

    // безделушки: лотки, дралиные столбики, плюшевые мыши и мячики
    this._genProps(rng, cavePts, zx0, zx1);

    // маска воды + слои океана (рисуются до/после ландшафта)
    this.computeWater();
    this._buildOceanLayers();
    this.computeBridges();

    this.ctx.putImageData(this.imageData, 0, 0);
  }

  /* маска воды: затопленные ячейки, СВЯЗАННЫЕ с открытым морем. Обвод идёт
     от НИЖНЕГО КРАЯ карты: вода проливов всегда достаёт до дна, а рот пещеры
     над ватерлинией — затопление до него не поднимется, пещеры остаются
     сухими, даже если их пол ниже уровня океана. */
  computeWater() {
    const { w, h, data } = this;
    const mask = this.waterMask = new Uint8Array(w * h);
    if (OCEAN_Y + 1 >= h) return;
    const solid = (x, y) => data[(y * w + x) << 2 | 3] >= A_SOLID_MIN;
    const queue = new Int32Array(w * (h - OCEAN_Y));
    let qn = 0, head = 0;
    const yb = h - 1;
    for (let x = 0; x < w; x++) {
      if (!solid(x, yb)) { mask[yb * w + x] = 1; queue[qn++] = yb * w + x; }
    }
    while (head < qn) {
      const idx = queue[head++];
      const x = idx % w, y = (idx / w) | 0;
      if (x > 0) {
        const j = idx - 1;
        if (!mask[j] && y >= OCEAN_Y && !solid(x - 1, y)) { mask[j] = 1; queue[qn++] = j; }
      }
      if (x < w - 1) {
        const j = idx + 1;
        if (!mask[j] && y >= OCEAN_Y && !solid(x + 1, y)) { mask[j] = 1; queue[qn++] = j; }
      }
      if (y > OCEAN_Y) {
        const j = idx - w;
        if (!mask[j] && !solid(x, y - 1)) { mask[j] = 1; queue[qn++] = j; }
      }
      if (y < h - 1) {
        const j = idx + w;
        if (!mask[j] && !solid(x, y + 1)) { mask[j] = 1; queue[qn++] = j; }
      }
    }
  }

  /* Самая высокая возможная поверхность суши (минимальный y): база синусов
     h*0.62 с амплитудой до 259 px (абсолютная — см. generate) и нижний кламп
     h*0.30. Пропорциональный аналог старого константного 671 (базовая карта):
     граница «небо/подземье» для теста плит в computeSurfaceRef и потолок
     высоты парящих островов в _genIsland. */
  minSurfaceY() {
    const h = this.h;
    return Math.max((h * 0.30) | 0, ((h * 0.62) | 0) - 259);
  }

  /* Весь ли сегмент [t1, b1) колонки x состоит из пикселей объекта (альфа 254 —
     метка в _stampShape: шляпки грибов и безделушки)? Вызывается только для
     тонких прогонов (≤88 px — см. computeSurfaceRef): тогда плита есть свес
     объекта (шляпка, пара нахлёстывающихся шляпок) и пустота под ней тьмой
     подземья быть не должна. Грунт (альфа 255) метку не носит: плита с хотя
     бы одним грунтовым пикселем (корка пещеры, безделушка на тонком уступе)
     остаётся ориентиром — тень пещеры сохраняется. */
  _runIsProp(x, t1, b1) {
    const d = this.data, w = this.w;
    for (let y = t1; y < b1; y++) if (d[(y * w + x) << 2 | 3] !== 254) return false;
    return true;
  }

  /* «поверхность»-ориентир для затемнения подземья — верх основной массы
     колонки. У колонк с парящим островом (тонкий твёрдый сегмент в небе,
     под ним воздух) ориентир — верх земли под островом, чтобы пустота под
     островом оставалась небом, а не тёмной колонной. */
  computeSurfaceRef() {
    const { w, h, data } = this;
    const ref = this.surfaceRef = new Int16Array(w);
    const solidAt = (x, y) => data[(y * w + x) << 2 | 3] >= A_SOLID_MIN;
    /* Граница неба: чуть выше самой высокой возможной поверхности. Плита,
       которая кончается выше неё, — парящий остров (её низ ≤ поверхность-60,
       см. потолок высоты в _genIsland); свод пещеры (≥ поверхность+56) под
       тест НЕ попадает ни при каком размере карты. На базовой карте граница —
       ровно старое 640 (671-31); на масштабированных следует за h. */
    const skyLimit = this.minSurfaceY() - 31;
    for (let x = 0; x < w; x++) {
      let y = 0, r = h;
      while (y < h) {
        while (y < h && !solidAt(x, y)) y++;
        const t1 = y;
        if (t1 >= h) { r = h; break; }
        while (y < h && solidAt(x, y)) y++;
        const b1 = y;
        // воздушная плита (парящий остров, включая стек и киль): тонкая и
        // целиком в небе — пропускаем её; пустота под плитами остаётся
        // небом, а пещеры под землёй получают затемнение от surfaceRef.
        const thin = b1 - t1;
        // свес объекта: ВЕСЬ прогон — пиксели объекта (альфа 254, метка в
        // _stampShape: шляпка гриба, пара нахлёстывающихся шляпок ≤80 px,
        // безделушка ≤42, хорда ножки) — не затемняет пустоту под собой:
        // плиту пропускаем, ориентир идёт к грунту/корке под свесом. Предел
        // 88: столбик (≥96 px) НЕ свес — он стоит на грунте, и пустота под
        // ним может быть пещерой (рот у склона) — такую плиту держим, иначе
        // пещера под столбиком теряла бы тень. Прогон с хотя бы одним
        // грунтовым пикселем (корка пещеры) тоже остаётся ориентиром.
        if (thin <= 88 && this._runIsProp(x, t1, b1)) continue;
        if (thin <= 240 && b1 <= skyLimit) continue;   // плита в небе (парящий остров)
        // деревянный настил моста: тонкий и под ним вода — пустота под
        // настилом остаётся небом, а не подземьем
        const wm = this.waterMask;
        if (wm && thin <= 20 && wm[Math.max(b1 + 14, OCEAN_Y + 20) * w + x]) continue;
        r = t1;
        break;
      }
      ref[x] = r;
    }
  }

  /* два фонаря-канваса для отрисовки океана:
     oceanBack  — плотный, рисуется ДО ландшафта (проливы; тёмный грунт в
                  затопленных пещерах, чтобы они не светились небом);
     oceanFront — полупрозрачная тонировка, рисуется ПОСЛЕ ландшафта:
                  накрывает воду И затопленный грунт (корни островов),
                  но не трогает сухие пещеры под пляжем. */
  _buildOceanLayers() {
    const { w, h, waterMask: mask, data } = this;
    if (!mask) return;
    this.computeSurfaceRef();
    const topSolid = this.surfaceRef;
    const mk = () => {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      return c;
    };
    this.oceanBack = mk();
    this.oceanFront = mk();
    const bImg = new ImageData(w, h), fImg = new ImageData(w, h);
    const bd = bImg.data, fd = fImg.data;
    const depth = h - OCEAN_Y;
    for (let y = 0; y < h; y++) {
      const t = clamp((y - OCEAN_Y) / depth, 0, 1);
      // вода: бирюзовая сверху, тёмно-синяя в глубине
      const bw = Math.round(lerp(63, 14, t)), bg = Math.round(lerp(143, 63, t)), bb = Math.round(lerp(181, 99, t));
      // подземье: тёмно-коричневый, с глубиной темнеет
      const td = clamp(y / h, 0, 1);
      const dr = Math.round(lerp(52, 22, td)), dg = Math.round(lerp(40, 16, td)), db = Math.round(lerp(30, 11, td));
      // тонировка переднего плана
      const fa = Math.round(lerp(66, 150, t));
      const fr = Math.round(lerp(56, 8, t)), fg = Math.round(lerp(140, 44, t)), fb = Math.round(lerp(185, 76, t));
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const i = (row + x) << 2;
        const solid = data[i + 3] >= A_SOLID_MIN;
        if (mask[row + x]) {
          bd[i] = bw; bd[i + 1] = bg; bd[i + 2] = bb; bd[i + 3] = 255;
          fd[i] = fr; fd[i + 1] = fg; fd[i + 2] = fb; fd[i + 3] = fa;
        } else if (!solid && y > topSolid[x]) {
          bd[i] = dr; bd[i + 1] = dg; bd[i + 2] = db; bd[i + 3] = 255;   // пещера/тень
        } else if (solid && y >= OCEAN_Y) {
          bd[i] = dr; bd[i + 1] = dg; bd[i + 2] = db; bd[i + 3] = 255;
          fd[i] = fr; fd[i + 1] = fg; fd[i + 2] = fb; fd[i + 3] = fa;    // затопленный грунт
        }
      }
    }
    this.oceanBack.getContext('2d').putImageData(bImg, 0, 0);
    this.oceanFront.getContext('2d').putImageData(fImg, 0, 0);
  }

  /*----- доступ к пикселям -----*/
  isSolid(x, y) {
    const xi = x | 0, yi = y | 0;
    if (xi < 0 || yi < 0 || xi >= this.w || yi >= this.h) return false;
    return this.data[(yi * this.w + xi) << 2 | 3] >= A_SOLID_MIN;
  }

  alphaAt(x, y) {
    const xi = x | 0, yi = y | 0;
    if (xi < 0 || yi < 0 || xi >= this.w || yi >= this.h) return 0;
    return this.data[(yi * this.w + xi) << 2 | 3];
  }

  /* Слой пикселя по альфе (см. словарь A_*): задник/передник — проходимые,
     рисуются за котами и перед котами соответственно. */
  isBack(x, y) { return this.alphaAt(x, y) === A_BACK; }
  isFront(x, y) { return this.alphaAt(x, y) === A_FRONT; }

  /*----- ПЕРЕДНИЙ слой (A_FRONT) -----
     Передние пиксели лежат в том же буфере data (взрыв/балка/осадок их едят
     как обычные), но canvas ландшафта рисуется ДО котов, поэтому для них
     держатся чанки 128×128 — маленькие canvas, которые drawTerrainFront
     выводит поверх котов. Чанк создаётся только там, где передник был;
     содержимое всегда пересобирается из data, так что расхождения невозможны. */
  _frontChunk(gx, gy) {
    const key = gx + ',' + gy;
    let c = this.front.get(key);
    if (!c) {
      const cv = document.createElement('canvas');
      cv.width = FRONT_CHUNK; cv.height = FRONT_CHUNK;
      c = { x: gx * FRONT_CHUNK, y: gy * FRONT_CHUNK, canvas: cv, ctx: cv.getContext('2d') };
      this.front.set(key, c);
    }
    return c;
  }

  /* Пересобрать чанки передника в изменённом прямоугольнике. Пустые чанки не
     заводим (штамп твёрдым объектом не должен плодить прозрачные canvas), но
     уже существующий чанк пересобираем всегда — иначе в нём остались бы
     съеденные взрывом пиксели. Опустевший чанк удаляем из Map. */
  _frontSync(x0, y0, x1, y1) {
    if (!this.front) return;
    const { w, h, data } = this;
    x0 = clamp(x0 | 0, 0, w - 1); x1 = clamp(x1 | 0, 0, w - 1);
    y0 = clamp(y0 | 0, 0, h - 1); y1 = clamp(y1 | 0, 0, h - 1);
    if (x1 < x0 || y1 < y0) return;
    for (let gy = (y0 / FRONT_CHUNK) | 0; gy <= (y1 / FRONT_CHUNK) | 0; gy++) {
      for (let gx = (x0 / FRONT_CHUNK) | 0; gx <= (x1 / FRONT_CHUNK) | 0; gx++) {
        const key = gx + ',' + gy;
        const old = this.front.get(key);
        const bx0 = Math.max(x0, gx * FRONT_CHUNK), bx1 = Math.min(x1, gx * FRONT_CHUNK + FRONT_CHUNK - 1);
        const by0 = Math.max(y0, gy * FRONT_CHUNK), by1 = Math.min(y1, gy * FRONT_CHUNK + FRONT_CHUNK - 1);
        const bw = bx1 - bx0 + 1, bh = by1 - by0 + 1;
        const img = new ImageData(bw, bh), o = img.data;
        let n = 0;
        for (let y = by0; y <= by1; y++) {
          for (let x = bx0; x <= bx1; x++) {
            const si = (y * w + x) << 2;
            if (data[si | 3] !== A_FRONT) continue;
            const di = ((y - by0) * bw + (x - bx0)) << 2;
            o[di] = data[si]; o[di + 1] = data[si + 1]; o[di + 2] = data[si + 2]; o[di + 3] = 255;
            n++;
          }
        }
        if (!n && !old) continue;
        const c = old || this._frontChunk(gx, gy);
        c.ctx.putImageData(img, bx0 - c.x, by0 - c.y);
        /* Чанк, у которого не осталось ни одного пикселя (взрыв доед передник),
           убираем из Map: пустой canvas только гонялся бы в drawTerrainFront, а
           у гостя его вообще нет — с равными Map проще отлаживать синхрон.
           Размеры — у canvas (у обёртки чанка только ctx/x/y). */
        const cv = c.ctx.canvas;
        const left = c.ctx.getImageData(0, 0, cv.width, cv.height).data;
        let any = false;
        for (let i = 3; i < left.length; i += 4) { if (left[i] > 0) { any = true; break; } }
        if (!any) this.front.delete(key);
      }
    }
  }

  /* Полная пересборка чанков (гость после PNG-снимка): ищем передник по карте,
     заводим чанки только в тех ячейках, где он реально есть. */
  _frontScanAll() {
    this.front = new Map();
    const { w, h, data } = this;
    const cells = new Set();
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        if (data[((row + x) << 2) | 3] === A_FRONT) {
          cells.add(((x / FRONT_CHUNK) | 0) + ',' + ((y / FRONT_CHUNK) | 0));
        }
      }
    }
    for (const k of cells) {
      const p = k.split(','), gx = +p[0], gy = +p[1];
      this._frontSync(gx * FRONT_CHUNK, gy * FRONT_CHUNK, (gx + 1) * FRONT_CHUNK - 1, (gy + 1) * FRONT_CHUNK - 1);
    }
  }

  // Первый твёрдый пиксель ниже fromY (для приземления)
  groundY(x, fromY, maxDrop = 500) {
    const x0 = clamp(x | 0, 0, this.w - 1);
    const y0 = clamp(fromY | 0, 0, this.h);
    const y1 = clamp(fromY + maxDrop | 0, 0, this.h);
    for (let y = y0; y < y1; y++) {
      if (this.isSolid(x0, y)) return y;
    }
    return null;
  }

  /* Наклон грунта под предмет: по первому твёрдому пикселю колонок основания
     (окно ±win вокруг уровня центра gy — парящий остров сверху не цепляется)
     прямая методом наименьших квадратов даёт ЖЕЛАТЕЛЬНЫЙ наклон, он клампится к
     PROP_TILT_MAX, и уже финальная линия проверяется на допуск. Возвращает null,
     если грунта нет/он не везде/склон КРУЧЕ максимума/рельеф БУГРИСТЫЙ (иначе
     прямое дно предмета ляжет с щелью или одним боком в грунт), иначе
     {ang, hi, lo, flatHi}:
       ang     — поворот штампа, рад (положительный — наклон ВПРАВО: для склона,
                 идущего вниз вправо, вертикаль после поворота идёт по нормали);
       hi / lo — где грунт оказался НИЖЕ линии основания через (cx, gy) / ВЫШЕ её:
                 основание надо опустить не меньше чем на hi, и тогда самое
                 глубокое утопление будет hi - lo;
       flatHi  — то же «грунт ниже линии» для НЕнаклонённого предмета (круглый
                 мячик не наклоняем — утопление считаем по горизонтальной линии). */
  _propSlope(cx, gy, half, maxSpread, win = 40) {
    const xs = [], ys = [];
    for (let sx = Math.ceil(cx - half); sx <= Math.floor(cx + half); sx += 3) {
      /* КАЖДАЯ колонка основания обязана дать грунт. «Над окном уже грунт» —
         уступ/крыша прямо над точкой (измерить нечего), «грунта нет в окне» —
         под предметом пустота (рот пещеры, край плиты): и то, и другое отказ.
         Пропускать такие колонки нельзя: предмет встанет краем над пустотой. */
      if (this.isSolid(sx, gy - win)) return null;
      const g = this.groundY(sx, gy - win, win * 2.5);
      if (g === null) return null;
      xs.push(sx - cx); ys.push(g - gy);
    }
    const n = xs.length;
    if (n < 3) return null;
    let sx_ = 0, sy_ = 0, sxx = 0, sxy = 0;
    for (let i = 0; i < n; i++) { sx_ += xs[i]; sy_ += ys[i]; sxx += xs[i] * xs[i]; sxy += xs[i] * ys[i]; }
    const den = n * sxx - sx_ * sx_;
    const b = Math.abs(den) < 1e-9 ? 0 : (n * sxy - sx_ * sy_) / den;
    /* Угол — из МНК, но ДОПУСК проверяется уже по финальной (клампированной!)
       линии. Мерить до клама нельзя: крутой, но РОВНЫЙ склон (50°) имеет нулевой
       разброс вокруг своей прямой и проходил бы, а предмет, повёрнутый максимум
       на PROP_TILT_MAX, одним боком утонул бы в грунт на десятки px. */
    const t = Math.tan(clamp(Math.atan(b), -PROP_TILT_MAX, PROP_TILT_MAX));
    let hi = -1e9, lo = 1e9, flatHi = -1e9;
    for (let i = 0; i < n; i++) {
      const r = ys[i] - t * xs[i];
      if (r > hi) hi = r;
      if (r < lo) lo = r;
      if (ys[i] > flatHi) flatHi = ys[i];
    }
    if (hi - lo > maxSpread) return null;
    return { ang: Math.atan(t), hi, lo, flatHi };
  }

  /*----- взрыв: выесть круг -----*/
  explode(cx, cy, radius) {
    const { w, h, data } = this;
    const r2 = radius * radius;
    const edge = radius + 5;
    const x0 = Math.max(0, (cx - edge) | 0);
    const x1 = Math.min(w - 1, (cx + edge) | 0);
    const y0 = Math.max(0, (cy - edge) | 0);
    const y1 = Math.min(h - 1, (cy + edge) | 0);
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
    const changed = new Uint8Array(cw * ch);   // ячейки, съеденные полностью
    let removed = 0;

    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        const d2 = dx * dx + dy * dy;
        if (d2 > r2 + 5 * radius + 25) continue;
        const d = Math.sqrt(d2);
        const i = (y * w + x) << 2 | 3;
        if (d <= radius) {
          if (data[i] > 0) { removed++; changed[(y - y0) * cw + (x - x0)] = 1; }
          data[i] = 0;
        } else if (d <= edge) {
          /* Кромка кратера: пиксель либо остаётся (и темнеет — копоть), либо
             его нет. Раньше здесь был плавный альфа-спад 0..255, но альфа
             теперь кодирует СЛОЙ пикселя (A_BACK/A_FRONT), так что полутени
             в карте оставлять нельзя — остались бы «висящие» задники.
             Рваность края — детерминированный хэш координат (одинаков на
             хосте и у гостя, PNG-синхрон не ломает). */
          const ii = (y * w + x) << 2;
          const near = (edge - d) / 5;                       // 1 у кратера, 0 на кромке
          const n = (((x * 73856093) ^ (y * 19349663)) >>> 8 & 255) / 255;
          if (n < near) {
            const k = 0.70 + 0.26 * near;                    // чем ближе к кратеру, тем темнее
            data[ii] *= k; data[ii + 1] *= k * 0.93; data[ii + 2] *= k * 0.88;
          } else {
            data[ii + 3] = 0;
          }
        }
      }
    }
    // обновить канвас только на изменённом участке
    let floods = null;
    if (removed > 0) {
      const rx = Math.max(0, x0 - 1), ry = Math.max(0, y0 - 1);
      const rw = Math.min(w, x1 + 2) - rx, rh = Math.min(h, y1 + 2) - ry;
      this.ctx.putImageData(this.imageData, 0, 0, rx, ry, rw, rh);
      this._frontSync(x0, y0, x1, y1);   // передник кратер тоже обязан съесть
      this._patchOceanHole(x0, y0, cw, ch, changed);
      // пролом ниже ватерлинии мог сообщиться с морем — ищем затопления
      floods = this._floodCheck(x0, y0, cw, ch, changed);
    }
    return { removed, floods };
  }

  /*----- тоннель рейлгана -----
     Луч прожигает в грунте тонкую дырку ПО ФОРМЕ ЛУЧА: объединение кружков
     радиуса th вдоль отрезка (шаг 1 px) = капсула со скруглёнными концами
     (lineCap round у визуала луча — форма совпадает). Не кратер: без копоти
     по кромке (луч выжигает чисто) и без спадального пояса. Пост-процессинг
     тот же, что у explode: канвас на изменённом участке, передник, дырка в
     океанских слоях и проверка затопления (тоннель ниже ватерлинии мог
     сообщиться с морем). Геометрия детерминирована (только координаты) —
     хост и гость режут одинаково; гость получает op ['rail',x0,y0,x1,y1,th] */
  beamHole(ax, ay, bx, by, th) {
    const { w, h, data } = this;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - th - 1));
    const x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx) + th + 1));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by) - th - 1));
    const y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by) + th + 1));
    if (x1 < x0 || y1 < y0) return { removed: 0, floods: null };
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
    const changed = new Uint8Array(cw * ch);   // ячейки, съеденные полностью
    let removed = 0;
    const th2 = th * th;
    const dx = bx - ax, dy = by - ay;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy)));
    for (let s = 0; s <= steps; s++) {
      const px = ax + dx * (s / steps), py = ay + dy * (s / steps);
      const sx0 = Math.max(x0, Math.floor(px - th)), sx1 = Math.min(x1, Math.ceil(px + th));
      const sy0 = Math.max(y0, Math.floor(py - th)), sy1 = Math.min(y1, Math.ceil(py + th));
      for (let y = sy0; y <= sy1; y++) {
        const dyy = y - py;
        const row = (y - y0) * cw;
        for (let x = sx0; x <= sx1; x++) {
          const dxx = x - px;
          if (dxx * dxx + dyy * dyy > th2) continue;
          const i = (y * w + x) << 2 | 3;
          if (data[i] > 0) { removed++; changed[row + (x - x0)] = 1; }
          data[i] = 0;
        }
      }
    }
    let floods = null;
    if (removed > 0) {
      const rx = Math.max(0, x0 - 1), ry = Math.max(0, y0 - 1);
      const rw = Math.min(w, x1 + 2) - rx, rh = Math.min(h, y1 + 2) - ry;
      this.ctx.putImageData(this.imageData, 0, 0, rx, ry, rw, rh);
      this._frontSync(x0, y0, x1, y1);       // передник в тоннеле тоже съедаем
      this._patchOceanHole(x0, y0, cw, ch, changed);
      floods = this._floodCheck(x0, y0, cw, ch, changed);
    }
    return { removed, floods };
  }

  /*----- затопление пещер после пролома -----
     Взрыв съел грунт ниже ватерлинии: если пролом соединил полость с
     открытым морем (маской воды) или с уже поднимающейся водой, собранные
     пустые ячейки становятся ОБЛАСТЬЮ ПОДЪЁМА — уровень в ней растёт в
     updateFloods, по пути записывая маску воды (кот тонет по мере
     прихода воды). Ячейки областей помечаются «поднимается» (pend), чтобы
     второй взрыв в ту же пещеру не собрал их повторно. Ищем только от
     пролома: связность с морем проверяется касанием маски/pend — полный
     recompute карты не нужен. Гейт: взятие ячейки ниже OCEAN_Y (иначе
     взрывы на холмах вообще не трогают эту проверку). */
  _floodCheck(x0, y0, rw, rh, changed) {
    const { w, h, data, waterMask: mask } = this;
    if (!mask) return null;
    let deep = false;
    for (let k = 0; k < changed.length; k++) {
      if (changed[k] && y0 + ((k / rw) | 0) >= OCEAN_Y) { deep = true; break; }
    }
    if (!deep) return null;
    const solidAt = (x, y) => data[(y * w + x) << 2 | 3] >= A_SOLID_MIN;
    let pend = this._floodPend;
    if (!pend) pend = this._floodPend = new Uint8Array(w * h);
    let vis = this._floodVis;
    if (!vis) vis = this._floodVis = new Uint8Array(w * h);
    const queue = [];
    let reached = false;
    // засев: сами съеденные ячейки (стали пустыми — в кратере у моря вода
    // есть сразу) и их пустые соседи
    const trySeed = (x, y) => {
      if (x < 0 || y < 0 || x >= w || y >= h) return;
      const i = y * w + x;
      if (mask[i] || pend[i] || vis[i] || data[(i << 2) | 3] >= A_SOLID_MIN) return;
      vis[i] = 1; queue.push(i);
    };
    for (let k = 0; k < changed.length; k++) {
      if (!changed[k]) continue;
      const x = x0 + (k % rw), y = y0 + ((k / rw) | 0);
      trySeed(x, y);
      trySeed(x - 1, y); trySeed(x + 1, y);
      trySeed(x, y - 1); trySeed(x, y + 1);
    }
    /* обход — те же правила, что у computeWater: горизонтально только не
       выше ватерлинии, вверх — только из-под неё; касание маски/pend =
       сообщение с водой (reached), в сами маска/pend не входим */
    let head = 0;
    while (head < queue.length) {
      const i = queue[head++];
      const x = i % w, y = (i / w) | 0;
      if (x > 0) {
        const j = i - 1;
        if (mask[j] || pend[j]) reached = true;
        else if (!vis[j] && y >= OCEAN_Y && !solidAt(x - 1, y)) { vis[j] = 1; queue.push(j); }
      }
      if (x < w - 1) {
        const j = i + 1;
        if (mask[j] || pend[j]) reached = true;
        else if (!vis[j] && y >= OCEAN_Y && !solidAt(x + 1, y)) { vis[j] = 1; queue.push(j); }
      }
      if (y > OCEAN_Y) {
        const j = i - w;
        if (mask[j] || pend[j]) reached = true;
        else if (!vis[j] && !solidAt(x, y - 1)) { vis[j] = 1; queue.push(j); }
      }
      if (y < h - 1) {
        const j = i + w;
        if (mask[j] || pend[j]) reached = true;
        else if (!vis[j] && !solidAt(x, y + 1)) { vis[j] = 1; queue.push(j); }
      }
    }
    for (let k = 0; k < queue.length; k++) vis[queue[k]] = 0;
    if (!reached || !queue.length) return null;   // полость герметична — сухо
    // собранные ячейки не выше ватерлинии — в области подъёма
    let mnx = w, mxx = -1, mny = h, mxy = -1;
    for (let k = 0; k < queue.length; k++) {
      const i = queue[k];
      const y = (i / w) | 0;
      if (y < OCEAN_Y) continue;
      const x = i % w;
      if (x < mnx) mnx = x;
      if (x > mxx) mxx = x;
      if (y < mny) mny = y;
      if (y > mxy) mxy = y;
    }
    if (mxx < 0) return null;
    const per = [];
    for (let k = 0; k < queue.length; k++) {
      const i = queue[k];
      const y = (i / w) | 0;
      if (y < OCEAN_Y) continue;
      const xi = (i % w) - mnx;
      (per[xi] || (per[xi] = [])).push(y);
    }
    // ячейки колонок → непрерывные отрезки (пол/потолок пещеры рвут прогон)
    const cols = [];
    for (let xi = 0; xi < per.length; xi++) {
      const ys = per[xi];
      if (!ys) continue;
      ys.sort((a, b) => a - b);
      let s = ys[0], p = ys[0];
      for (let k = 1; k <= ys.length; k++) {
        if (k < ys.length && ys[k] === p + 1) { p = ys[k]; continue; }
        cols.push([mnx + xi, s, p, p + 1]);   // уровень стартует под низом отрезка
        if (k < ys.length) { s = ys[k]; p = ys[k]; }
      }
    }
    for (let ci = 0; ci < cols.length; ci++) {
      const c = cols[ci];
      for (let y = c[1]; y <= c[2]; y++) pend[y * w + c[0]] = 1;
    }
    const f = { x0: mnx, x1: mxx, yTop: mny, yBot: mxy, cols, t: 0 };
    this.floods.push(f);
    return [f];
  }

  /* Подъём затопления: уровень каждого отрезка колонки растёт от дна к
     потолку с постоянной скоростью; пройденные ячейки сразу пишутся в
     маску воды (геймплей честный: кот в пещере тонет по мере прихода
     воды, снаряды всплывают, ИИ не идёт в затапливаемое). Полностью
     заполненная область закрашивается в слои океана и убирается.
     Возвращает завершённые области (для всплеска пены у game). */
  updateFloods(dt) {
    const fs = this.floods;
    if (!fs || !fs.length) return null;
    const mask = this.waterMask, w = this.w;
    const done = [];
    for (let fi = fs.length - 1; fi >= 0; fi--) {
      const f = fs[fi];
      f.t += dt;
      let all = true;
      for (let ci = 0; ci < f.cols.length; ci++) {
        const c = f.cols[ci];
        const lev0 = c[3];
        if (lev0 <= c[1]) continue;            // отрезок уже заполнен
        all = false;
        let lev = lev0 - FLOOD_RISE_SPEED * dt;
        if (lev < c[1]) lev = c[1];
        // ячейки, которые уровень прошёл с прошлого кадра: [lev, lev0)
        const ya = Math.max(0, Math.ceil(lev));
        const yb = Math.min(c[2], Math.ceil(lev0) - 1);
        for (let y = ya; y <= yb; y++) mask[y * w + c[0]] = 1;
        c[3] = lev;
      }
      if (all) {
        this._finishFlood(f);
        done.push(f);
        fs.splice(fi, 1);
      }
    }
    return done.length ? done : null;
  }

  /* затопление завершилось: добить маску и закрасить слои океана по
     области (вода в заднем, тонировка в переднем — те же формулы, что при
     построении слоёв), снять отметку «поднимается» */
  _finishFlood(f) {
    const { w, h, waterMask: mask } = this;
    const depth = h - OCEAN_Y;
    if (this.oceanBack) {
      const x0 = Math.max(0, f.x0), y0 = Math.max(0, f.yTop);
      const rw = Math.min(w, f.x1 + 1) - x0, rh = Math.min(h, f.yBot + 1) - y0;
      if (rw > 0 && rh > 0) {
        const bCtx = this.oceanBack.getContext('2d');
        const fCtx = this.oceanFront.getContext('2d');
        const bImg = bCtx.getImageData(x0, y0, rw, rh);
        const fImg = fCtx.getImageData(x0, y0, rw, rh);
        const bd = bImg.data, fd = fImg.data;
        for (let y = y0; y < y0 + rh; y++) {
          const t = clamp((y - OCEAN_Y) / depth, 0, 1);
          const bw = Math.round(lerp(63, 14, t)), bg = Math.round(lerp(143, 63, t)), bb = Math.round(lerp(181, 99, t));
          const fa = Math.round(lerp(66, 150, t));
          const fr = Math.round(lerp(56, 8, t)), fg = Math.round(lerp(140, 44, t)), fb = Math.round(lerp(185, 76, t));
          const row = y * w;
          for (let x = x0; x < x0 + rw; x++) {
            if (!mask[row + x]) continue;      // только вода (своя и уже морская)
            const i = ((y - y0) * rw + (x - x0)) << 2;
            bd[i] = bw; bd[i + 1] = bg; bd[i + 2] = bb; bd[i + 3] = 255;
            fd[i] = fr; fd[i + 1] = fg; fd[i + 2] = fb; fd[i + 3] = fa;
          }
        }
        bCtx.putImageData(bImg, x0, y0);
        fCtx.putImageData(fImg, x0, y0);
      }
    }
    const pend = this._floodPend;
    for (let ci = 0; ci < f.cols.length; ci++) {
      const c = f.cols[ci];
      for (let y = c[1]; y <= c[2]; y++) {
        mask[y * w + c[0]] = 1;
        if (pend) pend[y * w + c[0]] = 0;
      }
    }
  }

  /* Слои океана строятся один раз при создании карты, и в кратере
     оставалась старая «тень» смытого грунта (тьма + тонировка) — пятно
     не по размеру дырки. Затикаем локально, без рекаста: перерисовываем
     только съеденные ячейки по размеру взрыва. Ниже ориентира surfaceRef
     — подземная тьма как в пещерах, выше — прозрачно (небо); вода в
     проломе — водой. surfaceRef и слои целиком не пересчитываем. */
  _patchOceanHole(x0, y0, rw, rh, changed) {
    if (!this.oceanBack) return;
    const { w, h, waterMask: mask, surfaceRef: ref } = this;
    const depth = h - OCEAN_Y;
    const bCtx = this.oceanBack.getContext('2d');
    const fCtx = this.oceanFront.getContext('2d');
    const bImg = bCtx.getImageData(x0, y0, rw, rh);
    const fImg = fCtx.getImageData(x0, y0, rw, rh);
    const bd = bImg.data, fd = fImg.data;
    for (let y = y0; y < y0 + rh; y++) {
      const t = clamp((y - OCEAN_Y) / depth, 0, 1);
      const bw = Math.round(lerp(63, 14, t)), bg = Math.round(lerp(143, 63, t)), bb = Math.round(lerp(181, 99, t));
      const fa = Math.round(lerp(66, 150, t));
      const fr = Math.round(lerp(56, 8, t)), fg = Math.round(lerp(140, 44, t)), fb = Math.round(lerp(185, 76, t));
      const td = clamp(y / h, 0, 1);
      const dr = Math.round(lerp(52, 22, td)), dg = Math.round(lerp(40, 16, td)), db = Math.round(lerp(30, 11, td));
      const row = y * w;
      for (let x = x0; x < x0 + rw; x++) {
        const k = (y - y0) * rw + (x - x0);
        if (!changed[k]) continue;
        const i = k << 2;
        if (mask[row + x]) {                    // пролом в воде — вода и тонировка
          bd[i] = bw; bd[i + 1] = bg; bd[i + 2] = bb; bd[i + 3] = 255;
          fd[i] = fr; fd[i + 1] = fg; fd[i + 2] = fb; fd[i + 3] = fa;
        } else if (y > ref[x]) {                // подземье — тьма как в пещерах
          bd[i] = dr; bd[i + 1] = dg; bd[i + 2] = db; bd[i + 3] = 255;
          fd[i] = fd[i + 1] = fd[i + 2] = fd[i + 3] = 0;
        } else {                                // небо над ориентиром
          bd[i] = bd[i + 1] = bd[i + 2] = bd[i + 3] = 0;
          fd[i] = fd[i + 1] = fd[i + 2] = fd[i + 3] = 0;
        }
      }
    }
    bCtx.putImageData(bImg, x0, y0);
    fCtx.putImageData(fImg, x0, y0);
  }

  /*----- стройка: балка -----*/

  /* крадит вращённый прямоугольник-балку в пиксели ландшафта: ходимо и
     взрывоходимо как обычная земля (коллизия и разрушения бесплатны).
     Маску воды не трогаем: ноги кота на балке — над верхом деки (вне
     маски), а после взрыва балки кратер над водой снова заливает водой
     (слой океана чинит _patchOceanHole по маске).
     Детерминирована: гость крадит те же пиксели по операции из хоста. */
  paintBeam(cx, cy, ang, len = BEAM_LEN, th = BEAM_TH) {
    const { w, h, data } = this;
    const cos = Math.cos(ang), sin = Math.sin(ang);
    const hl = len / 2, ht = th / 2;
    const rad = Math.hypot(hl, ht) + 2;
    const x0 = Math.max(0, (cx - rad) | 0), x1 = Math.min(w - 1, (cx + rad) | 0);
    const y0 = Math.max(0, (cy - rad) | 0), y1 = Math.min(h - 1, (cy + rad) | 0);
    let painted = 0;
    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        const u = dx * cos + dy * sin;
        const v = -dx * sin + dy * cos;
        if (u * u > hl * hl || v * v > ht * ht) continue;
        const i = (y * w + x) << 2;
        const n = ((x * 13 + y * 7) % 11) - 5;            // зерно металла
        let r, g, b;
        if (v < -ht + 2) { r = 168; g = 174; b = 186; }   // блик верхней грани
        else if (v > ht - 2) { r = 74; g = 78; b = 90; }  // тень нижней грани
        else if (Math.abs(u) > hl - 2) { r = 96; g = 100; b = 112; }  // торцы
        else { r = 122; g = 128; b = 140; }
        if (Math.abs(v) < 2 && ((u + hl) % 18) < 3) { r = 88; g = 92; b = 104; }  // заклёпки
        data[i] = clamp(r + n, 0, 255);
        data[i + 1] = clamp(g + n, 0, 255);
        data[i + 2] = clamp(b + n, 0, 255);
        data[i + 3] = 255;
        painted++;
      }
    }
    if (painted > 0) {
      this.ctx.putImageData(this.imageData, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
      this._frontSync(x0, y0, x1, y1);   // балка закрашивает и передник
    }
    return painted;
  }

  /*----- лавовый удар: пиксельная лава -----*/

  /* уровень воды в колонке x: первая вода маски сверху вниз (локальная
     поверхность плавает относительно OCEAN_Y); -1 — колонка сухая */
  waterTop(x) {
    const { w, waterMask: mask, h } = this;
    if (!mask) return -1;
    for (let y = Math.max(0, OCEAN_Y - 80); y < Math.min(h, OCEAN_Y + 320); y++) {
      if (mask[y * w + x]) return y;
    }
    return -1;
  }

  /* профиль лавового сгустка: детерминированная форма из seed — полуширина
     и высоты колонок (небольшой слой 2-12 px). Используется отрисовкой
     падающего сгустка, горящего пятна и осевшего слоя — из одного seed */
  lavaProfile(seed) {
    let s = (seed >>> 0) || 1;
    const rnd = () => { s = (s * 1103515245 + 12345) >>> 0; return s / 4294967296; };
    const hw = 9 + ((rnd() * 6) | 0);
    const heights = [];
    for (let dx = -hw; dx <= hw; dx++) {
      const t = Math.abs(dx) / hw;
      heights.push(Math.max(2, Math.round((1 - t * t) * (5 + rnd() * 7))));
    }
    return { hw, heights };
  }

  /* профиль скользкого слоя мыла: детерминированная форма из seed — ШИРОКАЯ
     ТОНКАЯ полоса (1-3 px) поверх рельефа (прецедент lavaProfile, но тоньше
     и шире: это «покрытие» поверхности, а не сгусток). Ширину задаёт spread
     из таблицы оружия (гость получает таблицу хоста в start — одинакова у
     обеих сторон MP). Используется отрисовкой плёнки (render.drawSlipPatch)
     и проверкой «наступил на скользкий пиксель» (game.slipAt) — из одного
     seed; форма НЕ зависит от ландшафта, можно кэшировать на слайсе */
  slipProfile(seed, spread) {
    let s = (seed >>> 0) || 1;
    const rnd = () => { s = (s * 1103515245 + 12345) >>> 0; return s / 4294967296; };
    const hw = Math.max(8, Math.round((spread || 150) * (0.85 + rnd() * 0.3)));
    const heights = [];
    for (let dx = -hw; dx <= hw; dx++) {
      const t = Math.abs(dx) / hw;
      heights.push(Math.max(1, Math.round((1 - t * t) * (1 + rnd() * 2))));
    }
    return { hw, heights };
  }

  /* остывшая лава: небольшой слой земли по рельефу. На суше слой ложится
     на местную поверхность, в воде — на местный уровень воды (waterTop):
     тонкая полоса суши над водой. Крадит пиксели грунта с зерном; маску
     воды не трогаем (ноги кота над слоем — вне маски). Детерминирована:
     гость крадит те же пиксели по операции от хоста */
  deposit(cx, cy, seed, water) {
    const { w, h, data } = this;
    const prof = this.lavaProfile(seed);
    const x0 = Math.max(0, cx - prof.hw), x1 = Math.min(w - 1, cx + prof.hw);
    let y0 = h, y1 = 0;
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      const hgt = prof.heights[dx + prof.hw];
      let surf;
      if (water) {
        const wt = this.waterTop(x);
        surf = wt > 0 ? wt : cy;
      } else {
        const gy = this.groundY(x, cy - 90, 180);
        surf = gy !== null ? gy : cy;
      }
      const top = surf - hgt + 1;
      for (let y = top; y <= surf; y++) {
        const i = (y * w + x) << 2;
        const v = (x * 7 + y * 13) % 23;
        let r, g, b;
        if (y - top < 3) { r = 74 + v; g = 150 + v; b = 66 + (v >> 1); }   // травяная корка
        else { r = 148 + v; g = 99 + v * 0.7; b = 60 + v * 0.5; }
        data[i] = clamp(r, 0, 255); data[i + 1] = clamp(g, 0, 255); data[i + 2] = clamp(b, 0, 255); data[i + 3] = 255;
      }
      y0 = Math.min(y0, top); y1 = Math.max(y1, surf);
    }
    if (y1 >= y0 && x1 >= x0) {
      this.ctx.putImageData(this.imageData, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
      this._frontSync(x0, y0, x1, y1);   // остывшая лава заметает и передник
    }
  }

  /*----- PNG-снимок: передача гостю пиксель-в-пиксель -----*/

  toPNG() {
    return new Promise((res, rej) => {
      this.canvas.toBlob(b => {
        if (!b) { rej(new Error('toBlob не удался')); return; }
        b.arrayBuffer().then(res, rej);
      }, 'image/png');
    });
  }

  /* ============================ генерация: вспомогательное ============================ */

  /* гладкий круглый «укус» — стенка трубы без зубцов */
  _carveCircle(cx, cy, r) {
    const { w, h, data } = this;
    const x0 = Math.max(0, (cx - r) | 0), x1 = Math.min(w - 1, (cx + r) | 0);
    const y0 = Math.max(0, (cy - r) | 0), y1 = Math.min(h - 1, (cy + r) | 0);
    const r2 = r * r;
    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        if (dx * dx + dy * dy <= r2) data[(y * w + x) << 2 | 3] = 0;
      }
    }
  }

  /*----- связность архипелага -----
     Кот прыгает на ~143 px (vx=150, vy=-430, g=900), и всё меньше, чем
     выше посадка. Проливы шире прыжка разлучают острова — над ними
     строим каменный мост-плиту с арочным низом: вода течёт под мостом,
     коты идут по деке, мост разрушается взрывом как земля. */
  _genBridges(rng) {
    const { w, surfaceY: surf } = this;
    const DRY = OCEAN_Y - 4;
    // массивы суши: непрерывные прогоны колонок с землёй над водой
    const masses = [];
    let a = -1;
    for (let x = 0; x <= w; x++) {
      const dry = x < w && surf[x] < DRY;
      if (dry && a < 0) a = x;
      else if (!dry && a >= 0) { masses.push([a, x - 1]); a = -1; }
    }
    if (masses.length < 2) return;
    // дальность прыжка с перепадом высот: dy > 0 — посадка выше старта
    const jumpRange = dy => {
      const disc = 184900 - 1800 * dy;
      if (disc <= 0) return 0;
      return 150 * (430 + Math.sqrt(disc)) / 900;
    };
    for (let i = 0; i + 1 < masses.length; i++) {
      const l1 = masses[i][1], r0 = masses[i + 1][0];
      const width = r0 - l1 - 1;
      if (width <= 0) continue;
      const hL = surf[l1], hR = surf[r0];
      if (width + 16 <= jumpRange(hL - hR)) continue;   // перепрыгнут — не мешаем
      this._buildBridge(rng, l1, r0);
    }
  }

  onBridge(x) {
    const sp = this.bridgeSpans;
    if (!sp) return false;
    for (let i = 0; i < sp.length; i++) if (x >= sp[i][0] && x <= sp[i][1]) return true;
    return false;
  }

  /* мост между берегами l1 и r0: деревянный настил-дека с лёгкой аркой
     вверх, береговые подсыпки-рампы (ступень ≤30 px); перила и опоры
     дорисовывает render.drawBridge по bridgeTop */
  _buildBridge(rng, l1, r0) {
    const { w, surfaceY: surf } = this;
    const data = this.data;
    const dL = Math.min(surf[l1], OCEAN_Y - 46);
    const dR = Math.min(surf[r0], OCEAN_Y - 46);
    const crown = 26 + rng() * 18;
    const topAt = t => {
      const ss = t * t * (3 - 2 * t);
      return Math.round(dL + (dR - dL) * ss - Math.sin(t * Math.PI) * crown);
    };
    // покраска колонки сверху вниз: трава 5 px, ниже земля с зерном
    const paint = (x, y0, y1) => {
      for (let y = y0; y <= y1; y++) {
        const i = (y * w + x) << 2;
        const v = (x * 7 + y * 13) % 23;
        const dk = clamp((y - y0) / Math.max(1, y1 - y0), 0, 1) * 34;
        let r, g, b;
        if (y - y0 < 5) { r = 74 + v; g = 150 + v; b = 66 + (v >> 1); }
        else { r = 148 + v - dk; g = 99 + v * 0.7 - dk; b = 60 + v * 0.5 - dk * 0.6; }
        data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
      }
    };
    // подсыпки-рампы: 26 колонок от старого берега к высоте деки
    const ramp = (xa, xb, deck) => {
      const lo = Math.min(xa, xb), hi = Math.max(xa, xb);
      const from = surf[xa], n = xb - xa;
      for (let x = lo; x <= hi; x++) {
        const u = n === 0 ? 1 : (x - xa) / n;
        const ss = u * u * (3 - 2 * u);
        const top = Math.round(from + (deck - from) * ss);
        if (top < surf[x]) { paint(x, top, surf[x] - 1); surf[x] = top; }
      }
    };
    const DRY = OCEAN_Y - 4;
    const dryBack = x1 => {   // крайняя сухая колонка в 26 слева от берега
      let x = Math.max(0, x1 - 26);
      while (x < x1 && surf[x] >= DRY) x++;
      return x;
    };
    const dryFwd = x0 => {
      let x = Math.min(w - 1, x0 + 26);
      while (x > x0 && surf[x] >= DRY) x--;
      return x;
    };
    const xl = dryBack(l1);
    if (surf[xl] < DRY) ramp(xl, l1, dL);
    const xr = dryFwd(r0);
    if (surf[xr] < DRY) ramp(xr, r0, dR);   // высота деки — у берега r0
    // настил пролёта: тонкая деревянная дека (12 px) с лёгкой аркой вверх —
    // под ней открытая вода, перила и опоры дорисовывает render.drawBridge
    const gapW = r0 - l1 - 1;
    for (let x = l1 + 1; x <= r0 - 1; x++) {
      const t = (x - l1 - 1) / Math.max(1, gapW - 1);
      const top = topAt(t);
      for (let y = top; y <= top + 11; y++) {
        const i = (y * w + x) << 2;
        const v = (x * 11 + y * 5) % 14;
        if (x % 14 === 0) {   // шов между досками
          data[i] = 94; data[i + 1] = 62; data[i + 2] = 36;
        } else {
          data[i] = 128 + v; data[i + 1] = 86 + ((v * 0.7) | 0); data[i + 2] = 52 + ((v * 0.4) | 0);
        }
        data[i + 3] = 255;
      }
      surf[x] = top;
    }
    this.bridgeSpans.push([l1, r0]);
  }

  /* bridgeTop[x] — вершина деревянного настила моста (иначе -1).
     Вычисляется из пикселей: дека тонкая (≤16 px) и под ней вода маски.
     Одинаково на хосте и у гостя после PNG-декода — render опирается на
     неё, чтобы рисовать перила и опоры ровно там, где есть настил. */
  computeBridges() {
    const { w, h, data, waterMask } = this;
    const top = this.bridgeTop = new Int16Array(w).fill(-1);
    if (!waterMask) return;
    const solidAt = (x, y) => data[(y * w + x) << 2 | 3] >= A_SOLID_MIN;
    for (let x = 0; x < w; x++) {
      let y = 0;
      while (y < h && !solidAt(x, y)) y++;
      const t1 = y;
      let y2 = y;
      while (y2 < h && solidAt(x, y2)) y2++;
      const thick = y2 - t1;
      if (thick === 0 || thick > 16) continue;          // берега/корка — не дека
      // под настилом — воздух до воды: проверяем воду на фиксированной глубине
      if (y2 >= h || !waterMask[Math.max(y2 + 14, OCEAN_Y + 20) * w + x]) continue;
      top[x] = t1;
    }
    // одиночные колонки у кромки острова — ложные срабатывания: оставляем
    // только непрерывные пролёты от 30 колонок
    let x = 0;
    while (x < w) {
      if (top[x] < 0) { x++; continue; }
      let x1 = x;
      while (x1 + 1 < w && top[x1 + 1] >= 0) x1++;
      if (x1 - x + 1 < 30) for (let k = x; k <= x1; k++) top[k] = -1;
      x = x1 + 1;
    }
  }

  /* нижняя граница корня острова на отрезке [xi-rad, xi+rad]: круги
     высекают шире одной колонки, а botY у края острова быстро тает —
     кламп по центру колонки прорезал бы дно соседями */
  _botMin(xi, rad) {
    const { w, botY } = this;
    if (!botY) return Infinity;
    let b = Infinity;
    const x0 = Math.max(0, (xi - rad) | 0), x1 = Math.min(w - 1, (xi + rad) | 0);
    for (let x = x0; x <= x1; x++) if (botY[x] > 0 && botY[x] < b) b = botY[x];
    return b;
  }

  /* путь отхода из пещерной системы к поверхности:
     1) скользим вглубь к среднему острову (рот не должен оказаться в воде
        или над спавном котов),
     2) поднимаемся гладким уклоном ~55° — кот может забраться (ступень ≤30 px),
     3) «выкусываем» рот у самой поверхности. */
  _carveRamp(rng, x, y, zx0, zx1) {
    const { w, h, surfaceY: surf, botY } = this;
    const mid = (zx0 + zx1) / 2;
    const dir = x < mid ? 1 : -1;
    const onLand = xi => surf[xi] < OCEAN_Y - 20;
    // рот пандуса: если тоннель вышел в воду/зону — скользим ГЛУБОКО
    // (у поверхности скользить нельзя — корка над ротом должна быть толстой).
    // Глубина скользящего хода ограничена снизу основанием острова (botY):
    // иначе пандус проест корень и пустит морскую воду в пещеру.
    let guard = 0;
    while (guard++ < 260 && (x < zx0 + 50 || x > zx1 - 50 || !onLand(x | 0))) {
      const xi = clamp(x | 0, 0, w - 1);
      let lo = surf[xi] + 120;
      let hi = Math.min(h - 60, surf[xi] + 340);
      const bm = this._botMin(xi, 24);
      if (bm === Infinity) return;   // корень тает в пролив — пандус бросаем
      hi = Math.min(hi, bm - 26);
      // если корень слишком мелок — ползём выше (но всё равно выше дна)
      y = clamp(y + (rng() - 0.5) * 6, Math.min(lo, hi), hi);
      this._carveCircle(x, y, 16 + rng() * 5);
      x = clamp(x + dir * (14 + rng() * 6), zx0, zx1);
    }
    // нет сухой земли под ротом — пещера остаётся закрытой (рот не копаем)
    const xw = clamp(x | 0, 0, w - 1);
    if (!onLand(xw)) return;
    // подъём: держим x на «сухой» колонке (иначе шахта уйдёт в пляж
    // и станет chimney'ем для морской воды)
    let gx = xw;
    guard = 0;
    while (guard++ < 340) {
      const xi = clamp(x | 0, 0, w - 1);
      if (onLand(xi)) gx = xi; else x = gx;
      const xj = clamp(x | 0, 0, w - 1);
      if (y <= surf[xj] + 14 && onLand(xj)) break;
      this._carveCircle(x, y, 15 + rng() * 5);
      y -= 11 + rng() * 4;
      x = clamp(x + dir * (9 + rng() * 4), zx0, zx1);
    }
    const xi = clamp(x | 0, 0, w - 1);
    if (onLand(xi)) this._carveCircle(x, surf[xi] + 2, 17 + rng() * 5);
  }

  /* пещера-арка в склоне холма: гладкая труба с арочным сечением,
     земляной «козырёк»-нависание над входом + пандус */
  _genArch(rng, zx0, zx1) {
    const { w, surfaceY: surf } = this;
    const cx = (w * (0.42 + rng() * 0.16)) | 0;
    let bx = cx, by = surf[cx];
    for (let x = Math.max(1, cx - 110); x <= Math.min(w - 2, cx + 110); x++) {
      if (surf[x] < by) { by = surf[x]; bx = x; }
    }
    if (by > OCEAN_Y - 60) return;   // холма нет — пещера утонула бы
    const rx = 60 + rng() * 45;
    const ry = 26 + rng() * 14;
    const cy = by + ry + 56 + rng() * 16;   // свод: корка ≥42 px над аркой
    // под аркой корень должен быть толстым: иначе сечение проест дно
    // острова и пустит морскую воду в пещеру
    if (this._botMin(bx, rx + 20) < by + 2 * ry + 112) return;
    const dir = rng() < 0.5 ? 1 : -1;
    const n = 14;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const r = ry * (0.55 + 0.45 * Math.sin(t * Math.PI));
      this._carveCircle(bx + (t - 0.5) * 2 * rx, cy - Math.sin(t * Math.PI) * ry * 0.35, r);
    }
    this._carveRamp(rng, bx + dir * rx * 0.75, cy, zx0, zx1);
  }

  /* пещерный тоннель: гладкая широкая труба (r ~26–38 px) по маршруту
     с ограниченным уклоном; первый тоннель начинается с «зала»;
     точки маршрута — для плюша в пещерах */
  _genTunnel(rng, withRoom, pts, zx0, zx1) {
    const { w, h, surfaceY: surf, botY } = this;
    // тоннель живёт под средним островом: за его пределы уходим редко
    const midIsl = (this._isl && this._isl[1]) || { cx: w * 0.5, rw: w * 0.13 };
    const tx0 = Math.max(zx0, midIsl.cx - midIsl.rw * 0.62);
    const tx1 = Math.min(zx1, midIsl.cx + midIsl.rw * 0.62);
    const R0 = 26 + rng() * 12;
    // пролёт колонок, где трубе хватает места: толстая корка сверху И
    // зазор до основания острова снизу (иначе тоннель проест морское дно
    // и затопит пещеру). 56 — радиус «зала», он самый толстый.
    const fits = xi => this._botMin(xi, 70) >= surf[xi] + 80 + 112;
    let vx0 = tx0, vx1 = tx1;
    while (vx1 - vx0 > 160 && !fits(vx0 | 0)) vx0 += 20;
    while (vx1 - vx0 > 160 && !fits((vx1 - 1) | 0)) vx1 -= 20;
    // даже после подрезки пролёт не годится — тоннель пропускаем целиком
    if (!fits(vx0 | 0) || !fits(((vx0 + vx1) >> 1) | 0) || !fits((vx1 - 1) | 0)) return;
    // глубина трубы: корка ≥56 px сверху и не ниже основания острова
    const clampY = (px, py, r) => {
      const xi = clamp(px | 0, 0, w - 1);
      const lo = surf[xi] + 56 + r;
      let hi = surf[xi] + 330;
      const bm = this._botMin(xi, (r + 12) | 0);
      if (bm < Infinity) hi = Math.min(hi, bm - 24);
      if (hi < lo) hi = lo;
      return clamp(py, lo, Math.min(h - 70, hi));
    };
    // стартуем глубоко: 120–240 px под поверхностью — холм остаётся монолитным
    let x = vx0 + rng() * (vx1 - vx0);
    const xi0 = clamp(x | 0, 0, w - 1);
    let y = clampY(x, surf[xi0] + 120 + rng() * 120, R0);
    const dirX = rng() < 0.5 ? 1 : -1;
    const path = [[x, y]];
    let slope = (rng() - 0.5) * 0.6;
    const segs = 6 + ((rng() * 4) | 0);
    for (let s = 0; s < segs; s++) {
      const dx = (70 + rng() * 80) * dirX;
      slope = clamp(slope + (rng() - 0.5) * 0.8, -0.5, 0.5);
      x = clamp(x + dx, vx0, vx1);
      y = clampY(x, y + slope * Math.abs(dx), R0);
      path.push([x, y]);
    }
    if (withRoom) {
      const rx0 = path[1][0], ry0 = path[1][1];
      for (let i = 0; i < 3; i++) {
        this._carveCircle(rx0 + (rng() - 0.5) * 60,
          clampY(rx0, ry0 + (rng() - 0.5) * 24, 56), 42 + rng() * 14);
      }
    }
    // частые отпечатки каждые ~7 px: стенка трубы гладкая, не «из автопушки»
    const ph1 = rng() * TAU, ph2 = rng() * TAU;
    let ti = 0;
    for (let i = 0; i < path.length - 1; i++) {
      const ax = path[i][0], ay = path[i][1], bx = path[i + 1][0], by = path[i + 1][1];
      const n = Math.max(2, (Math.hypot(bx - ax, by - ay) / 7) | 0);
      for (let k = 0; k <= n; k++, ti++) {
        const t = k / n;
        const px = ax + (bx - ax) * t, py = ay + (by - ay) * t;
        const r = R0 * (1 + 0.16 * Math.sin(ti * 0.35 + ph1) + 0.09 * Math.sin(ti * 0.9 + ph2));
        this._carveCircle(px, py, r);
        if ((ti & 7) === 0) pts.push([px | 0, py | 0]);
      }
    }
    this._carveRamp(rng, x, y, zx0, zx1);
  }

  /* декор пещер: мшистая «трава» на полах и сталактиты с потолков.
     Сканируем только глубже открытой поверхности (y > surf+18), поэтому
     декор живёт лишь внутри пещер. Пиксели — обычная земля: взрывается. */
  _genCaveDecor(rng) {
    const { w, h, data, surfaceY: surf } = this;
    // мох: твёрдый пиксель с воздухом сверху — пол пещеры
    for (let x = 0; x < w; x++) {
      for (let y = surf[x] + 18; y < h; y++) {
        const i = (y * w + x) << 2;
        if (data[i + 3] >= A_SOLID_MIN && data[(((y - 1) * w + x) << 2) | 3] < A_SOLID_MIN) {
          const v = (x * 7 + y * 13) % 7;
          data[i] = 52 + v; data[i + 1] = 118 + v; data[i + 2] = 74 + (v >> 1);
          break;
        }
      }
    }
    // сталактиты: конусы камня, свисающие с потолков пещер
    let last = -99;
    for (let x = 2; x < w - 2; x++) {
      for (let y = surf[x] + 18; y < h - 30; y++) {
        const i = (y * w + x) << 2;
        if (data[i + 3] >= A_SOLID_MIN && data[(((y + 1) * w + x) << 2) | 3] < A_SOLID_MIN &&
            x - last > 16 && rng() < 0.06) {
          last = x;
          const len = 6 + ((rng() * 13) | 0);
          const bw = 2 + ((rng() * 3) | 0);
          for (let dy = 0; dy < len; dy++) {
            const half = bw * (1 - dy / len);
            for (let dx = -half; dx <= half; dx++) {
              const xi = (x + dx) | 0, yi = y + 1 + dy;
              if (xi < 0 || xi >= w || yi >= h) continue;
              const ii = (yi * w + xi) << 2;
              if (data[ii + 3] >= A_SOLID_MIN) continue;   // сливается со стеной
              const v = (xi * 5 + yi * 11) % 9;
              data[ii] = 116 + v; data[ii + 1] = 106 + v; data[ii + 2] = 96 + v; data[ii + 3] = 255;
            }
          }
          break;
        }
      }
    }
  }

  /* парящий остров земли: трава сверху, снизу — грунт со свесами */
  _genIsland(rng) {
    const { w, h, surfaceY: surf } = this;
    for (let att = 0; att < 6; att++) {
      const rx = 55 + rng() * 55;
      const ry = 17 + rng() * 13;
      const cx = w * (0.34 + rng() * 0.32);
      let cy = h * (0.20 + rng() * 0.14);
      /* Потолок высоты: на малых картах небо тесное — остров, опустившийся
         к пикам (поверхность ≈ minSurfaceY), утонул бы низ ниже границы
         неба computeSurfaceRef, и тот принял бы плиту за грунт (тень под
         островом). Низ держим выше границы с запасом 14; на базовой и
         большой карте потолок не срабатывает (там cy и так выше). */
      cy = Math.min(cy, this.minSurfaceY() - 45 - ry);
      let ok = true;
      for (let x = Math.max(0, (cx - rx) | 0); x <= Math.min(w - 1, (cx + rx) | 0); x++) {
        const t = (x - cx) / rx;
        const half = ry * Math.sqrt(Math.max(0, 1 - t * t));
        if (cy + half > surf[x] - 60) { ok = false; break; }  // не зарывать в холмы
      }
      if (ok) { this._stampEllipse(cx, cy, rx, ry, rng); return; }
    }
  }

  _stampEllipse(cx, cy, rx, ry, rng) {
    const { w, h, data } = this;
    const x0 = Math.max(0, (cx - rx) | 0), x1 = Math.min(w - 1, (cx + rx) | 0);
    for (let x = x0; x <= x1; x++) {
      const t = (x - cx) / rx;
      const half = ry * Math.sqrt(Math.max(0, 1 - t * t));
      const top = Math.max(0, Math.round(cy - half));
      const bot = Math.min(h - 1, Math.round(cy + half));
      for (let y = top; y <= bot; y++) {
        const i = (y * w + x) << 2;
        const v = (rng() * 26) | 0;
        if (y - top < 5) {
          data[i] = 74 + v; data[i + 1] = 150 + v; data[i + 2] = 66 + (v >> 1);
        } else {
          const dk = clamp((y - top) / (half * 2 + 1), 0, 1) * 30;
          data[i] = 148 + v - dk; data[i + 1] = 99 + v * 0.7 - dk; data[i + 2] = 60 + v * 0.5 - dk * 0.6;
        }
        data[i + 3] = 255;
      }
    }
  }

  /* грунтовый «гриб»: тонкая ножка + широкая шляпка-свес (укрытие и нависание).
     Пять видов шляпки (MUSHROOM_KINDS) — вид выбирает rng.
     Высота шляпки ≤ ~84 px над землёй — кот запрыгивает на неё (прыжок ~103 px).
     Растёт только на целой поверхности (не на роте пандуса/пещеры). */
  _genMushroom(rng) {
    const { w, h, surfaceY: surf } = this;
    for (let att = 0; att < 8; att++) {
      const cx = (w * (0.34 + rng() * 0.30)) | 0;
      const xi = clamp(cx, 0, w - 1);
      if (this.onBridge(cx - 90) || this.onBridge(cx) || this.onBridge(cx + 90)) continue;   // шляпка не нависает на мост
      /* Грунт ищем в окне вокруг surfaceY: groundY(cx, 0, h) идёт от верха
         карты и может взять за грунт парящий остров или шляпку другого гриба
         (они твёрдые) — гриб «вырастет» в небе. Окно [surf-12, +68) небо
         перепрыгивает; на рот пещеры (поверхность выедена) найдёт пол пещеры —
         проверка gy > surf+20 отказывает, как и раньше. */
      const gy = this.groundY(cx, surf[xi] - 12, 80);
      if (gy === null || gy > surf[xi] + 20) continue;
      this._stampMushroom(rng, cx, gy);
      return;
    }
  }

  _stampMushroom(rng, cx, gy, forceKind) {
    /* Пять видов шляпки (MUSHROOM_KINDS): вид выбирает rng; forceKind фиксирует
       вид (для отладочных скриншотов). Геометрия общая: ножка «вкореняется»
       в уклон (gyBot), верх шляпки (top) не выше ~84 px над землёй — кот
       запрыгивает на неё (прыжок ~103 px). */
    const ki = forceKind !== undefined ? forceKind : (rng() * MUSHROOM_KINDS.length) | 0;
    const K = MUSHROOM_KINDS[ki];
    const { tw, th, crx, cry, top, mx } = K;
    const capCy = gy - th - cry + 10;
    /* Ножка «вкореняется» в уклон: gy берётся лишь в центре cx — если грунт
       проседает в ширину ножки, её край висит в воздухе, и computeSurfaceRef
       видит тонкий помеченный сегмент (шляпка+ножка — тень под ножкой). Низ —
       по самом низкому грунту под ножкой (скан от gy-20: парящий остров сверху
       не цепляется), ножка сливается со склоном. */
    let gyBot = gy + 10;
    for (let sx = (cx - tw / 2) | 0; sx <= (cx + tw / 2) | 0; sx += 5) {
      const g = this.groundY(sx, gy - 20, 160);
      if (g !== null && g + 10 > gyBot) gyBot = g + 10;
    }
    /* Гриб растёт ПО НОРМАЛИ к склону (как трава на холме), а не «против
       гравитации»: весь рисунок поворачивается вокруг точки роста (cx, gy) на
       угол грунта под ножкой, не больше PROP_TILT_MAX. Ножка и так вкоренена до
       gyBot (самый низкий грунт под ней), поэтому после поворота низ остаётся
       в земле. Бугристый грунт под ножкой — ang = 0, как было. */
    const sl = this._propSlope(cx, gy, Math.max(tw, 40) / 2, PROP_BUMP_SMALL);
    const ang = sl ? sl.ang : 0;
    const x0 = (cx - crx - mx) | 0, y0 = (capCy - top) | 0;
    const w2 = (crx * 2 + mx * 2) | 0, h2 = (gyBot - y0) | 0;
    this._stampShapeTilt(w2, h2, x0, y0, cx - x0, gy - y0, ang, tc => {
      tc.save();
      tc.translate(-x0, -y0);
      MUSHROOM_DRAW[ki](tc, { cx, gy, gyBot, tw, th, crx, cry, capCy, rng });
      tc.restore();
    });
  }

  /* безделушки: лотки, дралиные столбики, плюшевые мыши и мячики.
     Ставятся в средней зоне (не над спавном), на ровном месте, с шагом ≥130 px;
     часть плюша прячется в пещерах (по точкам тоннелей). */
  _genProps(rng, cavePts, zx0, zx1) {
    const { w, h } = this;
    const SIZES = { lotok: [92, 40], stolb: [60, 96], mysh: [56, 42], myach: [38, 38] };
    const placed = [];
    const n = 5 + ((rng() * 4) | 0);
    for (let i = 0; i < n; i++) {
      for (let att = 0; att < 26; att++) {
        const x = zx0 + rng() * (zx1 - zx0);
        if (placed.some(p => Math.abs(p - x) < 130)) continue;
        // крупные объекты (коробки/домики) уже стоят в this.props с шириной w
        if (this.props.some(p => Math.abs(p.x - x) < (p.w ? p.w / 2 + 62 : 130))) continue;
        if (this.onBridge(x - 48) || this.onBridge(x) || this.onBridge(x + 48)) continue;
        const roll = rng();
        const kind = roll < 0.28 ? 'lotok' : roll < 0.52 ? 'stolb' : roll < 0.78 ? 'mysh' : 'myach';
        /* Окна вокруг surfaceY (как у грибов): groundY от верха карты может
         взять за грунт остров/шляпку — предмет «повиснет» в небе и будет
         отбрасывать тень на пустоту под собой. */
        const xi = clamp(x | 0, 0, w - 1);
        const gy = this.groundY(x, this.surfaceY[xi] - 12, 80);
        if (gy === null || gy > this.surfaceY[xi] + 20) continue;  // не рот пандуса
        /* Раньше требовали плоско (перепад gl/gr за 68 px ≤ 22). Теперь линия
           основания наклоняется вместе со склоном (≤ PROP_TILT_MAX), поэтому
           годится и уклон — отказ только на буграх (см. _propSlope). Мячик
           круглый: его не наклоняем, но утопление считаем по ГОРИЗОНТАЛИ. */
        const sl = this._propSlope(x, gy, 34, PROP_BUMP_SMALL);
        if (!sl) continue;
        const tilt = kind === 'myach' ? 0 : sl.ang;
        const sink = Math.max(PROP_SINK, Math.ceil((tilt ? sl.hi : sl.flatHi) + 1));
        const S = SIZES[kind];
        this._stampProp(kind, rng, (x - S[0] / 2) | 0, (gy + sink - S[1]) | 0, tilt);
        this.props.push({ k: kind, x: x | 0, y: gy | 0 });
        placed.push(x);
        break;
      }
    }
    let put = 0;
    for (let att = 0; att < 24 && put < 2 && cavePts.length; att++) {
      const p = cavePts[(rng() * cavePts.length) | 0];
      const fy = this.groundY(p[0], p[1] - 6, 260);
      if (fy === null) continue;
      const kind = rng() < 0.5 ? 'myach' : 'mysh';
      /* Пол пещеры короткий и кривой — окно поиска грунта узкое (в свод не
         тыкаемся) и отказ не блокирует расстановку: не удалось снять наклон —
         ставим горизонтально, как было. */
      const sl = this._propSlope(p[0], fy, 30, PROP_BUMP_SMALL, 20);
      const S = SIZES[kind];
      const tilt = kind === 'myach' || !sl ? 0 : sl.ang;
      const sink = sl ? Math.max(PROP_SINK, Math.ceil((tilt ? sl.hi : sl.flatHi) + 1)) : 4;
      this._stampProp(kind, rng, (p[0] - S[0] / 2) | 0, (fy + sink - S[1]) | 0, tilt);
      this.props.push({ k: kind, x: p[0] | 0, y: fy | 0 });
      put++;
    }
  }

  /* Коробки и кошачьи домики (арт и таблица PROP_ART — в props.js).
     Крупный объект (80..104 px) требует, чтобы его ПРЯМОЕ дно легло на грунт:
     низ штампа утоплен всего на PROP_SINK px. Дно теперь НАКЛОННОЕ — объект
     поворачивается по склону (≤ PROP_TILT_MAX), поэтому годится не только
     плоское место, а бугристая земля всё равно отпадает (см. _propSlope). Плюс
     над объектом должно быть небо — иначе крыша упрётся в шляпку гриба или
     парящий остров, и под ней ляжет лишняя тень. И только над сушей: ниже
     ватерлинии стоять нечему (вода — маска, считается позже, поэтому порог
     по OCEAN_Y). */
  _genBigProps(rng, zx0, zx1) {
    const { w, surfaceY: surf } = this;
    const placed = [];
    const n = 2 + (rng() < 0.55 ? 1 : 0);                 // 2..3 крупных объекта
    for (let i = 0; i < n; i++) {
      let done = false;
      for (let att = 0; att < 60 && !done; att++) {
        const x = zx0 + 60 + rng() * Math.max(1, zx1 - zx0 - 120);
        // не впритык к уже поставленному (для крупных у соседа есть ширина w)
        if (this.props.some(p => Math.abs(p.x - x) < (p.w ? p.w / 2 + 70 : 100))) continue;
        if (placed.some(p => Math.abs(p - x) < 180)) continue;
        const xi = clamp(x | 0, 0, w - 1);
        const gy = this.groundY(x, surf[xi] - 12, 80);
        if (gy === null || gy > surf[xi] + 20) continue;               // не рот пандуса/пещеры
        if (gy > OCEAN_Y - 24) continue;                               // не морское дно
        /* Грунт под основанием: _propSlope даёт наклон (дно ложится на склон)
           и, что важнее, отказывает там, где прямое дно легло бы с щелью.
           Утопление низа — остаток неровности вокруг линии. Мерка — по САМОМУ
           ШИРОКОМУ основанию (boxOpen, 104 px): узкий объект на таком грунте
           поместится тем более (раньше мерка была своя у каждого варианта, и
           широкая коробка проигрывала её всегда). */
        const sl = this._propSlope(x, gy, 52, PROP_BUMP);
        if (!sl) continue;
        const sink = Math.max(PROP_SINK, Math.ceil(sl.hi + 1));
        /* Собираем ВСЕ варианты, которым хватает места в этой точке, и берём
           один случайно. «Первый подходящий» в случайном порядке не годился:
           на любом месте всегда проходит вариант поуже, и широкая коробка
           (boxOpen, 104 px) не выигрывала ни одной гонки за 14 карт. */
        const fits = [];
        for (const kind of PR_BOXES.concat(PR_HOUSES)) {
          const A = PROP_ART[kind], half = A.w / 2;
          if (x < half + 8 || x > w - half - 8) continue;
          if (this.onBridge(x - half - 6) || this.onBridge(x) || this.onBridge(x + half + 6)) continue;
          const y0 = (gy + sink - A.h) | 0;
          let clear = true;                                            // над крышей — небо
          for (let sx = (x - half) | 0; sx <= (x + half) | 0 && clear; sx += 6) {
            for (let sy = Math.max(0, y0 - 60); sy < y0; sy += 4) {
              if (this.isSolid(sx, sy)) { clear = false; break; }
            }
          }
          if (!clear) continue;
          fits.push({ kind, A, half, y0, ang: sl.ang });
        }
        if (fits.length) {
          const f = fits[(rng() * fits.length) | 0];
          stampPropArt(this, f.kind, rng, (x - f.half) | 0, f.y0, f.ang);
          this.props.push({ k: f.kind, x: x | 0, y: gy | 0, w: f.A.w });
          placed.push(x);
          done = true;
        }
      }
    }
  }

  _stampProp(kind, rng, x0, y0, ang) {
    const S = { lotok: [92, 40], stolb: [60, 96], mysh: [56, 42], myach: [38, 38] }[kind];
    let hBox = S[1];
    if (kind === 'stolb') {
      /* Основание вкореняется в уклон: низ по самом низкому грунту под шириной
         столбика (иначе на склоне край 96-пиксельного помеченного сегмента
         висит в воздухе — тень под столбиком; лоток/мышь/мяч ≤42 px и под
         порог меток в computeSurfaceRef попадают и так). */
      let gyBot = 0;
      for (let sx = x0 + 2; sx <= x0 + 58; sx += 6) {
        const g = this.groundY(sx, y0 + 70, 70);
        if (g !== null && g + 8 > gyBot) gyBot = g + 8;
      }
      if (gyBot > y0 + hBox) hBox = gyBot - y0;
    }
    // наклон — вокруг НИЖНЕГО ЦЕНТРА штампа: на этой точке предмет стоит
    this._stampShapeTilt(S[0], hBox, x0, y0, S[0] / 2, hBox, ang, tc => {
      if (kind === 'lotok') {
        const PAL = [['#6a3fb5', '#8458c9', '#cbb3e8'], ['#3f6bb5', '#5a8bd0', '#bcd2f0']];
        const P = PAL[(rng() * 2) | 0];
        // насыпь наполнителя, выглядывающая из-за бортика
        tc.fillStyle = '#d7b98c';
        tc.beginPath(); tc.ellipse(46, 13, 33, 11, 0, 0, TAU); tc.fill();
        tc.fillStyle = '#c4a270';
        for (let i = 0; i < 9; i++) tc.fillRect(16 + rng() * 60, 3 + rng() * 7, 2, 2);
        // корыто (трапеция)
        tc.fillStyle = P[0];
        tc.beginPath();
        tc.moveTo(3, 13); tc.lineTo(89, 13); tc.lineTo(81, 38); tc.lineTo(11, 38);
        tc.closePath(); tc.fill();
        // бортик
        tc.fillStyle = P[1];
        rrPath(tc, 0, 9, 92, 9, 4); tc.fill();
        // лапка
        tc.fillStyle = P[2];
        tc.beginPath(); tc.arc(46, 28, 4.5, 0, TAU); tc.fill();
        tc.beginPath(); tc.arc(40, 22, 2, 0, TAU); tc.fill();
        tc.beginPath(); tc.arc(46, 20.5, 2, 0, TAU); tc.fill();
        tc.beginPath(); tc.arc(52, 22, 2, 0, TAU); tc.fill();
      } else if (kind === 'stolb') {
        // основание (вытягивается до грунта на склоне)
        tc.fillStyle = '#795548';
        rrPath(tc, 0, 82, 60, hBox - 82, 4); tc.fill();
        // столбик с насечками
        tc.fillStyle = '#bcaaa4';
        tc.fillRect(19, 18, 22, 66);
        tc.fillStyle = '#947f77';
        for (let sy = 22; sy < 80; sy += 7) tc.fillRect(19, sy, 22, 2);
        // площадка
        tc.fillStyle = '#795548';
        rrPath(tc, 11, 12, 38, 8, 3); tc.fill();
        // мячик на макушке
        tc.fillStyle = '#e53935';
        tc.beginPath(); tc.arc(30, 8, 7.5, 0, TAU); tc.fill();
        tc.fillStyle = '#ff8a80';
        tc.beginPath(); tc.arc(27.5, 5.5, 2.4, 0, TAU); tc.fill();
      } else if (kind === 'mysh') {
        const PAL = [
          ['#f48fb1', '#fce4ec', '#ad4d70'],  // розовая
          ['#b0bec5', '#eceff1', '#6e828c'],  // серая
          ['#a1887f', '#d7ccc8', '#6f5a52'],  // кофейная
          ['#ffcc80', '#ffe7c2', '#c2924e'],  // бежевая
        ];
        const P = PAL[(rng() * 4) | 0];
        // хвост
        tc.strokeStyle = P[2]; tc.lineWidth = 3; tc.lineCap = 'round';
        tc.beginPath(); tc.moveTo(12, 36); tc.quadraticCurveTo(1, 30, 5, 19); tc.stroke();
        // тело, ушки, голова
        tc.fillStyle = P[0];
        tc.beginPath(); tc.ellipse(28, 28, 21, 13, 0, 0, TAU); tc.fill();
        tc.beginPath(); tc.arc(37, 11, 6.5, 0, TAU); tc.fill();
        tc.beginPath(); tc.arc(48, 10, 6.5, 0, TAU); tc.fill();
        tc.beginPath(); tc.arc(43, 20, 10.5, 0, TAU); tc.fill();
        // ушки изнутри и животик
        tc.fillStyle = P[1];
        tc.beginPath(); tc.arc(37, 11, 3.2, 0, TAU); tc.fill();
        tc.beginPath(); tc.arc(48, 10, 3.2, 0, TAU); tc.fill();
        tc.beginPath(); tc.ellipse(26, 33, 12, 6, 0, 0, TAU); tc.fill();
        // шов
        tc.strokeStyle = P[2]; tc.lineWidth = 1.4; tc.setLineDash([3, 3]);
        tc.beginPath(); tc.moveTo(14, 24); tc.lineTo(20, 34); tc.stroke();
        tc.setLineDash([]);
        // глаз, нос, усы
        tc.fillStyle = '#263238';
        tc.beginPath(); tc.arc(45, 18, 1.7, 0, TAU); tc.fill();
        tc.fillStyle = '#ec407a';
        tc.beginPath(); tc.arc(53, 22, 2.2, 0, TAU); tc.fill();
        tc.strokeStyle = P[2]; tc.lineWidth = 1;
        tc.beginPath();
        tc.moveTo(50, 24); tc.lineTo(55.5, 23);
        tc.moveTo(50, 25); tc.lineTo(55.5, 27);
        tc.stroke();
      } else { // myach — плюшевый мячик
        const PAL = [['#ef5350', '#ffd54f'], ['#42a5f5', '#ef5350'], ['#66bb6a', '#ffee58']];
        const P = PAL[(rng() * 3) | 0];
        tc.fillStyle = P[0];
        tc.beginPath(); tc.arc(19, 19, 17, 0, TAU); tc.fill();
        tc.save();
        tc.beginPath(); tc.arc(19, 19, 17, 0, TAU); tc.clip();
        tc.strokeStyle = P[1]; tc.lineWidth = 4;
        tc.beginPath(); tc.ellipse(19, 19, 7, 17, 0, 0, TAU); tc.stroke();
        tc.beginPath(); tc.ellipse(19, 19, 17, 6.5, 0, 0, TAU); tc.stroke();
        tc.restore();
        tc.fillStyle = 'rgba(255,255,255,0.55)';
        tc.beginPath(); tc.arc(13, 12, 3.4, 0, TAU); tc.fill();
      }
    });
  }

  /* штамп фигуры из временного canvas в карту: непрозрачные пиксели fn()
     пишутся в this.data (цвет + альфа СЛОЯ layer) — значит фигура полностью
     разрушаема взрывами как обычная земля. Слой:
       A_SOLID (умолчание) — твёрдый объект; пишет метку 254, по которой
                             computeSurfaceRef пропускает тонкие свесы без тени;
       A_BACK  — задник (проходим, рисуется за котами);
       A_FRONT — передник (проходим, рисуется перед котами, чанками).
     Проходимые слои метку 254 НЕ несут и не твёрдые (isSolid >= 254), поэтому
     не участвуют ни в ориентирах теней, ни в физике — только в картинке.
     PNG альфу хранит побитово, поэтому гость после fromPNG видит те же слои. */
  _stampShape(w2, h2, x0, y0, fn, layer) {
    x0 = x0 | 0; y0 = y0 | 0; w2 = w2 | 0; h2 = h2 | 0;
    /* Обрезка ПО НАСТОЯЩЕМУ: раньше x0/y0 просто клампилось к нулю, и штамп,
       вылезший за край карты, сдвигался целиком внутрь. Наклонный штамп
       (_stampShapeTilt) шире рисунка на величину поворота — у края мира он и
       правда бывает за краем. */
    const cx0 = Math.max(0, x0), cy0 = Math.max(0, y0);
    const cx1 = Math.min(this.w, x0 + w2), cy1 = Math.min(this.h, y0 + h2);
    const cw = cx1 - cx0, ch = cy1 - cy0;
    if (cw < 2 || ch < 2) return;
    const tag = layer === undefined ? A_SOLID : layer;
    const t = document.createElement('canvas');
    t.width = w2; t.height = h2;
    const tc = t.getContext('2d');
    fn(tc);
    const src = tc.getImageData(cx0 - x0, cy0 - y0, cw, ch).data;
    const d = this.data, w = this.w;
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        const si = (y * cw + x) << 2;
        if (src[si + 3] > 100) {
          const di = ((cy0 + y) * w + (cx0 + x)) << 2;
          d[di] = src[si]; d[di + 1] = src[si + 1]; d[di + 2] = src[si + 2];
          d[di + 3] = tag;
        }
      }
    }
    // канвас карты и чанки передника: штамп законен и в бою, не только в генерации
    // (чанки пересобираются из data, поэтому перезатёртый передник сам исчезает)
    this.ctx.putImageData(this.imageData, 0, 0, cx0, cy0, cw, ch);
    this._frontSync(cx0, cy0, cx1 - 1, cy1 - 1);
  }

  /* Штамп С НАКЛОНОМ: то же, что _stampShape, но рисунок повёрнут на ang радиан
     вокруг точки (ax, ay) местных координат штампа — она стоит на месте и в
     мире (x0+ax, y0+ay). Для декораций это НИЖНИЙ ЦЕНТР: на этой точке предмет
     стоит, поэтому поворот не «уводит» основание из-под грунта.
     Поворот растит ограничивающий прямоугольник, поэтому канвас раздвигается, а
     точка привязки в нём пересчитывается — в мир штамп едет так, чтобы привязка
     не сдвинулась. Угол меньше ~0.3° — обычный штамп (без ресемплинга). */
  _stampShapeTilt(w2, h2, x0, y0, ax, ay, ang, fn, layer) {
    ang = ang || 0;
    if (Math.abs(ang) < 0.005) return this._stampShape(w2, h2, x0, y0, fn, layer);
    const c = Math.cos(ang), s = Math.sin(ang);
    let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
    const corners = [[-ax, -ay], [w2 - ax, -ay], [w2 - ax, h2 - ay], [-ax, h2 - ay]];
    for (const [px, py] of corners) {
      const rx = px * c - py * s, ry = px * s + py * c;
      if (rx < minX) minX = rx;
      if (rx > maxX) maxX = rx;
      if (ry < minY) minY = ry;
      if (ry > maxY) maxY = ry;
    }
    const W = Math.ceil(maxX - minX), H = Math.ceil(maxY - minY);
    const ox = Math.round(-minX), oy = Math.round(-minY);   // привязка в новом канвасе
    this._stampShape(W, H, x0 + ax - ox, y0 + ay - oy, tc => {
      tc.save();
      tc.translate(ox, oy); tc.rotate(ang); tc.translate(-ax, -ay);
      fn(tc);
      tc.restore();
    }, layer);
  }
}

/* скруглённый прямоугольник (путь, без ctx.roundRect — для совместимости) */
function rrPath(tc, x, y, w, h, r) {
  tc.beginPath();
  tc.moveTo(x + r, y);
  tc.arcTo(x + w, y, x + w, y + h, r);
  tc.arcTo(x + w, y + h, x, y + h, r);
  tc.arcTo(x, y + h, x, y, r);
  tc.arcTo(x, y, x + w, y, r);
  tc.closePath();
}

/* Шляпка с горбатым верхом: низ — половина эллипса (cryBot), верх — безье-горб
   высотой cryTop над capCy. */
function capDome(tc, cx, capCy, crx, cryBot, cryTop) {
  tc.beginPath();
  tc.moveTo(cx - crx, capCy);
  tc.bezierCurveTo(cx - crx * 0.7, capCy - cryTop * 1.22, cx - crx * 0.36, capCy - cryTop, cx, capCy - cryTop);
  tc.bezierCurveTo(cx + crx * 0.36, capCy - cryTop, cx + crx * 0.7, capCy - cryTop * 1.22, cx + crx, capCy);
  tc.ellipse(cx, capCy, crx, cryBot, 0, 0, Math.PI);
  tc.closePath();
}

/* Пять видов грибов для _stampMushroom. tw/th — ширина/высота ножки, crx/cry —
   радиусы шляпки, top — высота верха шляпки над capCy (≤ ~84 px над землёй —
   кот запрыгивает), mx — запас по бокам под искры люмино за краем шляпки. */
const MUSHROOM_KINDS = [
  { tw: 34, th: 42, crx: 66, cry: 18, top: 26, mx: 0 },   // мухомор
  { tw: 46, th: 38, crx: 68, cry: 20, top: 28, mx: 0 },   // белый гриб
  { tw: 30, th: 40, crx: 52, cry: 20, top: 32, mx: 18 },  // люмино
  { tw: 30, th: 52, crx: 72, cry: 15, top: 15, mx: 0 },   // зонтик
  { tw: 36, th: 44, crx: 62, cry: 17, top: 25, mx: 0 },   // волнушка
];
const MUSHROOM_DRAW = [mushFlyAgo, mushPorcini, mushLumino, mushParasol, mushWavy];

/* Рисунки рисуют в МИРОВЫХ координатах — _stampMushroom сдвигает канвас на
   (x0, y0) штампа; пиксели с альзой >100 _stampShape пишет в карту как есть. */
function mushFlyAgo(tc, p) {
  const { cx, gy, gyBot, tw, th, crx, cry, capCy, rng } = p;
  tc.fillStyle = '#e7dcc2';
  tc.fillRect(cx - tw / 2, gy - th, tw, gyBot - gy + th);
  tc.fillStyle = '#d3c5a5';
  tc.fillRect(cx - tw / 2, gy - th, 4, gyBot - gy + th);
  tc.fillRect(cx + tw / 2 - 4, gy - th, 4, gyBot - gy + th);
  tc.fillStyle = '#e7dcc2';
  tc.beginPath(); tc.ellipse(cx, gyBot - 5, tw / 2 + 3, 6, 0, 0, TAU); tc.fill();
  tc.fillStyle = '#d8cbae';
  tc.beginPath(); tc.ellipse(cx, capCy + cry, 16, 5.5, 0, 0, TAU); tc.fill();
  tc.fillStyle = '#f2ead6';
  tc.beginPath(); tc.ellipse(cx, capCy + cry - 1, 14, 4.5, 0, 0, TAU); tc.fill();
  tc.fillStyle = '#e9dec2';
  tc.beginPath(); tc.ellipse(cx, capCy + 3, crx - 5, cry - 3, 0, 0, TAU); tc.fill();
  const ryT = cry + 8;
  tc.fillStyle = '#a53224';
  capDome(tc, cx, capCy, crx, cry, ryT); tc.fill();
  tc.fillStyle = '#cf4630';
  capDome(tc, cx, capCy - 1, crx - 2, cry - 2, ryT - 2); tc.fill();
  tc.fillStyle = '#e0603f';
  tc.beginPath(); tc.ellipse(cx, capCy - 3, crx - 9, cry + 1, 0, Math.PI, TAU); tc.fill();
  tc.save();
  capDome(tc, cx, capCy - 1, crx - 4, cry - 3, ryT - 3); tc.clip();
  tc.fillStyle = '#f6efdc';
  for (let i = 0; i < 9; i++) {
    const a = rng() * TAU, rr = Math.sqrt(rng());
    const px = cx + Math.cos(a) * rr * (crx - 10);
    const py = capCy - 1 + Math.sin(a) * rr * (cry - 6);
    const rad = 2.5 + rng() * 3;
    tc.beginPath(); tc.ellipse(px, py, rad, rad * 0.8, rng() * TAU, 0, TAU); tc.fill();
  }
  tc.restore();
}

function mushPorcini(tc, p) {
  const { cx, gy, gyBot, tw, th, crx, cry, capCy } = p;
  tc.fillStyle = '#d9c8a2';
  tc.fillRect(cx - tw / 2, gy - th, tw, gyBot - gy + th);
  tc.fillStyle = '#c3b087';
  tc.fillRect(cx - tw / 2, gy - th, 5, gyBot - gy + th);
  tc.fillRect(cx + tw / 2 - 5, gy - th, 5, gyBot - gy + th);
  tc.fillStyle = '#d9c8a2';
  tc.beginPath(); tc.ellipse(cx, gyBot - 6, tw / 2 + 4, 7, 0, 0, TAU); tc.fill();
  tc.fillStyle = 'rgba(239,228,196,0.55)';
  for (let sx = cx - tw / 2 + 7; sx < cx + tw / 2 - 5; sx += 8) {
    tc.fillRect(sx, gy - th + 8, 1, th - 16);
  }
  for (let sy = gy - th + 11, row = 0; sy < gyBot - 9; sy += 11, row++) {
    for (let sx = cx - tw / 2 + 7 + (row % 2) * 4; sx < cx + tw / 2 - 5; sx += 8) {
      tc.fillRect(sx, sy, 3, 1);
    }
  }
  tc.fillStyle = '#d8c49a';
  tc.beginPath(); tc.ellipse(cx, capCy + cry - 5, crx - 16, 4, 0, 0, TAU); tc.fill();
  const ryT = cry + 8;
  tc.fillStyle = '#5f3a1e';
  capDome(tc, cx, capCy + 2, crx, cry, ryT); tc.fill();
  tc.fillStyle = '#8a5a33';
  capDome(tc, cx, capCy, crx - 2, cry - 2, ryT - 2); tc.fill();
  tc.fillStyle = '#a26d40';
  tc.beginPath(); tc.ellipse(cx, capCy - 2, crx - 7, cry + 1, 0, Math.PI, TAU); tc.fill();
  tc.fillStyle = '#b57e4c';
  tc.beginPath(); tc.ellipse(cx - crx * 0.22, capCy - cry * 0.5, crx * 0.3, cry * 0.34, -0.25, Math.PI, TAU); tc.fill();
}

function mushLumino(tc, p) {
  const { cx, gy, gyBot, tw, th, crx, cry, capCy, rng } = p;
  tc.fillStyle = '#cfe9e2';
  tc.fillRect(cx - tw / 2, gy - th, tw, gyBot - gy + th);
  tc.fillStyle = '#a5cfc5';
  tc.fillRect(cx - 6, gy - th + 6, 2, th - 12);
  tc.fillRect(cx + 4, gy - th + 6, 2, th - 12);
  tc.fillStyle = '#cfe9e2';
  tc.beginPath(); tc.ellipse(cx, gyBot - 5, tw / 2 + 3, 6, 0, 0, TAU); tc.fill();
  const g = tc.createLinearGradient(0, capCy - cry * 1.3, 0, capCy + cry * 0.6);
  g.addColorStop(0, '#79f2e0');
  g.addColorStop(1, '#2a9a8e');
  tc.fillStyle = g;
  tc.beginPath();
  tc.moveTo(cx - crx, capCy + 4);
  tc.quadraticCurveTo(cx - crx * 0.48, capCy - cry * 0.8, cx - crx * 0.11, capCy - cry * 1.18);
  tc.quadraticCurveTo(cx, capCy - cry * 1.6, cx + crx * 0.11, capCy - cry * 1.18);
  tc.quadraticCurveTo(cx + crx * 0.48, capCy - cry * 0.8, cx + crx, capCy + 4);
  tc.quadraticCurveTo(cx + crx * 0.5, capCy + cry * 0.55, cx, capCy + cry * 0.42);
  tc.quadraticCurveTo(cx - crx * 0.5, capCy + cry * 0.55, cx - crx, capCy + 4);
  tc.closePath();
  tc.fill();
  tc.fillStyle = 'rgba(186,251,236,0.85)';
  tc.beginPath(); tc.ellipse(cx, capCy + cry * 0.34, crx * 0.78, 2.6, 0, 0, TAU); tc.fill();
  tc.fillStyle = 'rgba(217,255,248,0.75)';
  tc.beginPath(); tc.ellipse(cx - crx * 0.3, capCy - cry * 0.55, 7, 3.4, -0.5, 0, TAU); tc.fill();
  tc.beginPath(); tc.ellipse(cx + crx * 0.22, capCy - cry * 0.2, 4.5, 2.4, -0.4, 0, TAU); tc.fill();
  const SPARK = ['#8ff2e2', '#5adcd0', '#d8fff5', '#46c8bc'];
  for (let i = 0; i < 26; i++) {
    const a = rng() * TAU;
    const d = 3 + rng() * 11;
    const px = cx + Math.cos(a) * (crx + d);
    const py = capCy + Math.sin(a) * (cry + d * 0.45);
    if (py > capCy + cry + 6) continue;             // не сыпем под шляпку
    const s = rng() < 0.3 ? 2 : 1;
    tc.fillStyle = SPARK[(rng() * SPARK.length) | 0];
    tc.fillRect((px | 0), (py | 0), s, s);
  }
}

function mushParasol(tc, p) {
  const { cx, gy, gyBot, tw, th, crx, cry, capCy } = p;
  tc.fillStyle = '#b3946a';
  tc.fillRect(cx - tw / 2, gy - th, tw, gyBot - gy + th);
  tc.fillStyle = '#97794f';
  for (let sx = cx - tw / 2 + 4; sx < cx + tw / 2 - 2; sx += 8) {
    tc.fillRect(sx, gy - th + 5, 2, th - 10);
  }
  tc.fillStyle = '#b3946a';
  tc.beginPath(); tc.ellipse(cx, gyBot - 5, tw / 2 + 3, 6, 0, 0, TAU); tc.fill();
  tc.fillStyle = '#cdb489';
  tc.beginPath(); tc.ellipse(cx, gy - th + 13, 13, 4, 0, 0, TAU); tc.fill();
  tc.fillStyle = '#a8895a';
  tc.beginPath(); tc.ellipse(cx, gy - th + 14.5, 11, 2.6, 0, 0, TAU); tc.fill();
  tc.fillStyle = '#6f5a34';
  tc.beginPath(); tc.ellipse(cx, capCy + 1, crx, cry, 0, 0, TAU); tc.fill();
  tc.fillStyle = '#c2a878';
  tc.beginPath(); tc.ellipse(cx, capCy - 1, crx - 2, cry - 2, 0, 0, TAU); tc.fill();
  tc.save();
  tc.beginPath(); tc.ellipse(cx, capCy - 1, crx - 3, cry - 3, 0, 0, TAU); tc.clip();
  tc.lineWidth = 1.4;
  for (let k = 0; k < 18; k++) {
    const a = (k / 18) * TAU;
    const ex = cx + Math.cos(a) * (crx - 3), ey = capCy - 1 + Math.sin(a) * (cry - 3);
    tc.strokeStyle = (k % 2) ? 'rgba(154,127,78,0.55)' : 'rgba(216,194,148,0.7)';
    tc.beginPath();
    tc.moveTo(cx, capCy - 2);
    tc.quadraticCurveTo(cx + Math.cos(a + 0.35) * (crx - 3) * 0.55, capCy - 1 + Math.sin(a + 0.35) * (cry - 3) * 0.55, ex, ey);
    tc.stroke();
  }
  tc.restore();
  tc.fillStyle = 'rgba(216,194,148,0.5)';
  tc.beginPath(); tc.ellipse(cx, capCy - 2, crx - 10, cry - 6, 0, Math.PI, TAU); tc.fill();
  tc.fillStyle = '#a8895a';
  tc.beginPath(); tc.ellipse(cx, capCy - cry + 3, 9, 4, 0, 0, TAU); tc.fill();
}

function mushWavy(tc, p) {
  const { cx, gy, gyBot, tw, th, crx, cry, capCy, rng } = p;
  tc.fillStyle = '#d9d2e4';
  tc.fillRect(cx - tw / 2, gy - th, tw, gyBot - gy + th);
  tc.fillStyle = '#bfb4d0';
  for (let i = 0; i < 10; i++) {
    const sx = cx - tw / 2 + 3 + rng() * (tw - 8);
    const sy = gy - th + 6 + rng() * (th - 12);
    tc.fillRect(sx | 0, sy | 0, 3, 2);
  }
  tc.fillStyle = '#d9d2e4';
  tc.beginPath(); tc.ellipse(cx, gyBot - 5, tw / 2 + 3, 6, 0, 0, TAU); tc.fill();
  tc.save();
  tc.beginPath(); tc.ellipse(cx, capCy + 2, crx - 8, cry, 0, 0, TAU); tc.clip();
  tc.fillStyle = '#4a2b60';
  tc.fillRect(cx - crx, capCy - 2, crx * 2, cry + 8);
  tc.fillStyle = '#6b4386';
  for (let sx = cx - crx + 8; sx < cx + crx - 6; sx += 5) {
    tc.fillRect(sx, capCy - 2, 2, cry + 8);
  }
  tc.restore();
  tc.fillStyle = '#5c3778';
  capDome(tc, cx, capCy, crx, cry, cry + 8); tc.fill();
  tc.fillStyle = '#7d4fa0';
  capDome(tc, cx, capCy - 1, crx - 2, cry - 2, cry + 6); tc.fill();
  tc.fillStyle = '#9a6bc4';
  tc.beginPath(); tc.ellipse(cx, capCy - 2, crx - 9, cry + 1, 0, Math.PI, TAU); tc.fill();
  const n = 19;
  for (let i = 0; i <= n; i++) {
    const bx = cx - (crx - 3) + (i * (2 * (crx - 3))) / n;
    const u = (bx - cx) / (crx - 2);
    const by = capCy + (cry - 2) * Math.sqrt(Math.max(0, 1 - u * u)) + 2 + ((i % 3) - 1) * 1.0;
    const rad = 2.5 + ((i * 5) % 3) * 0.8;
    tc.fillStyle = (i % 2) ? '#a678c8' : '#b48ad0';
    tc.beginPath(); tc.arc(bx, by, rad, 0, TAU); tc.fill();
  }
}

/* Ландшафт из PNG-буфера (гость): без генерации — пиксели приходят от хоста
 * как есть, поэтому коллизии и картинка совпадают с хостом пиксель-в-пиксель
 * при любом движке. Масштабируется в w×h, если картинка другого размера. */
Terrain.fromPNG = function (buf, w = WORLD_W, h = WORLD_H) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(new Blob([buf], { type: 'image/png' }));
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const t = Object.create(Terrain.prototype);
      t.w = w; t.h = h;
      t.data = new Uint8ClampedArray(w * h * 4);
      t.canvas = document.createElement('canvas');
      t.canvas.width = w; t.canvas.height = h;
      t.ctx = t.canvas.getContext('2d');
      t.imageData = new ImageData(t.data, w, h);
      t.ctx.imageSmoothingEnabled = false;
      t.ctx.drawImage(img, 0, 0, w, h);
      t.data.set(t.ctx.getImageData(0, 0, w, h).data);
      t.ctx.putImageData(t.imageData, 0, 0);
      t.props = [];
      t.floods = [];           // затопление: карта только что декодирована — подъёмов нет
      t._floodPend = null;
      t._floodVis = null;
      t.computeWater();
      t._buildOceanLayers();
      t.computeBridges();
      // передник (альфа A_FRONT) приехал в PNG побитово — собираем чанки поверх котов
      t._frontScanAll();
      res(t);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('не удалось декодировать PNG')); };
    img.src = url;
  });
};
