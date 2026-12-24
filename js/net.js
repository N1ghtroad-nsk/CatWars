'use strict';

/* ============================ Сеть: WebRTC через PeerJS ============================
 * Хост создаёт Peer с id "catwars-КОД" (публичный сервер PeerJS — только сигналинг,
 * игровой трафик идёт P2P). Гость подключается по коду.
 *
 * Архитектура — жетон симуляции: полностью симулирует машина, ЧЕЙ ХОЙ; вторая
 * сторона наблюдает снапшоты 20 Гц (интерполяция/экстраполяция). Хост — судья
 * ходов: passTurn/nextTurn/развозка всегда на хосте; гость по окончании своего
 * хода возвращает жетон ({k:'ret'}), хост выдаёт его обратно снапшотом с tk:1.
 *
 * Протокол (JSON):
 *   g->h  {s:'i', k:'fire', a, pw, w, tg?} | {s:'i', k:'mv', d} | {s:'i', k:'jump'} | {s:'i', k:'skip'}
 *         {s:'i', k:'pt', x, y} | {s:'i', k:'fly'} | {s:'i', k:'build', bx, by, ba}
 *         {s:'i', k:'ret', sk}  — гость закончил ход, возвращает жетон (sk=1 — пропуск)
 *         {s:'hello', name, hat, v} — приветствие гостя (имя и шляпа косметики;
 *                                      v: версия игры — проверка для боя)
 *   h->g  {s:'start', seed, names:[h,g], png:ArrayBuffer, wp, hats, wx, ms, cats, v}
 *              — png: снимок ландшафта; wp: таблица оружия; hats: шляпы команд; wx: 1 — дождь;
 *                ms: масштаб карты хоста (0.5/1/1.5), cats: котов в команде — настройки
 *                гость наследует от хоста (свои локальные галочки меню игнорирует);
 *                v: версия игры хоста (гость сверяет до старта боя)
 *         {s:'ver', v}         — ответ хоста на hello: его версия игры; при
 *                                несовпадении обе стороны видят «обновите
 *                                версию» и бой не начинается (Net.verOk)
 *         {s:'f', w, ph, tt, ti, tl, c:[...], p:[...], o:[...], e:[...], tk}  — снапшот 20 Гц
 *              tk (только от хоста): 1 — симулирует гость, 0 — симулирует хост
 *         {s:'tk', on:0}       — хост забрал жетон обратно (гость молчит > 4 с)
 *         {s:'over', winner}   — шлёт тот, кто симулировал конец матча
 *         {s:'rematch-ask'} / {s:'rematch-ok'}
 *
 * Комнаты (идея «сетевой режим без ввода кода»):
 *   хост выбирает тип — ОТКРЫТАЯ (имя) или ПРИВАТНАЯ (случайный код):
 *   открытая регистрируется пиром «catwars-r-<hex(UTF-8 имени)» и видна всем
 *   в списке подключений; приватная — как раньше, «catwars-КОД».
 *   Список открытых берётся из REST API самого PeerServer: GET <path>/<key>/peers
 *   (требует запуска сервера с --allow_discovery; на публичном облаке discovery
 *   выключен — список недоступен, вход по коду работает всегда). PeerJS id
 *   считаются разделёнными по '-'/'_', поэтому имя кодируется HEX (только
 *   [0-9a-f], любой Unicode) — см. roomIdFromName/nameFromRoomId.
 * ==================================================================================== */

const ROOM_PREFIX = 'catwars-r-'; // префикс id открытых (именованных) комнат

const Net = {
  peer: null,
  conn: null,
  isHost: false,
  connected: false,
  onMessage: null,     // (msg) => {}
  onOpen: null,        // () => {}   (у гостя — соединение установлено)
  onClose: null,       // () => {}
  onError: null,       // (text) => {}
  onIncoming: null,    // () => {}   (у хоста — кто-то подключился)

  reset() {
    try { if (this.conn) this.conn.close(); } catch (e) {}
    try {
      if (this.peer) {
        /* Гонка peerjs 1.5.4: destroy() → disconnect() → emit('disconnected') —
           а обработчик в host() зовёт peer.reconnect() ЕЩЁ ДО установки
           _destroyed, поэтому уничтожаемый пир переподключается к серверу под
           тем же id и висит «призраком» в списке комнат до alive_timeout (~90 с)
           (имя занятой открытой комнаты при этом блокирует пересоздание).
           Снимаем обработчик до destroy — сокет закрывается начисто. */
        try { this.peer.removeAllListeners('disconnected'); } catch (e) {}
        this.peer.destroy();
      }
    } catch (e) {}
    this.peer = null; this.conn = null;
    this.connected = false;
  },

  makeCode() {
    const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // без 0/O/1/I
    let s = '';
    for (let i = 0; i < 4; i++) s += abc[(Math.random() * abc.length) | 0];
    return s;
  },

  available() {
    return typeof Peer !== 'undefined';
  },

  /* Сверка версии игры перед боем: версия гостя прилетает в hello (m.v),
     хостовая — в ver/start (m.v). У совсем старых клиентов поля нет вовсе —
     String(v || '') превращает его в '', что с GAME_VERSION не совпадёт,
     и устаревшая сторона получает «обновите версию» вместо боя */
  verOk(v) {
    return String(v || '') === GAME_VERSION;
  },

  /* Свой сигналинг-сервер: ?peer=wss://host:port/путь (или localStorage 'catz-peer').
     PeerJS-клиент собирает WS URL как path+key; сервер PeerServer слушает path+'/peerjs'.
     Поэтому путь из URL кладём в opts.path (со слэшем на конце), key='peerjs'
     (или ?key=... если сервер запущен с --key). */
  _opts(id) {
    const opts = { debug: 0 };
    let cfg = null;
    try {
      cfg = new URLSearchParams(location.search).get('peer') || localStorage.getItem('catz-peer');
    } catch (e) {}
    if (cfg) {
      try {
        const u = new URL(cfg);
        opts.secure = u.protocol === 'wss:' || u.protocol === 'https:';
        opts.host = u.hostname;
        if (u.port) opts.port = +u.port;
        const p = u.pathname.replace(/\/+$/, '');
        opts.path = (p || '') + '/';
        opts.key = u.searchParams.get('key') || 'peerjs';
      } catch (e) {}
    }
    return opts;
  },

  /*----- хост: создаём комнату, при успехе зовём onReady(код или имя) -----
      roomName — ОТКРЫТАЯ комната: id = catwars-r-<hex(имя)>, видна в
      listRooms(); имя занято — ошибка, без ретрая (имя выбрал игрок).
      roomName = null — ПРИВАТНАЯ: случайный код, при занятости до 5
      повторов с новым кодом (старая схема). */
  host(onReady, attempt = 0, roomName = null) {
    this.reset();
    this.isHost = true;
    const id = roomName ? this.roomIdFromName(roomName) : 'catwars-' + this.makeCode();
    const peer = new Peer(id, this._opts());
    this.peer = peer;

    peer.on('open', () => onReady(roomName || id.slice('catwars-'.length)));

    peer.on('connection', c => {
      if (this.conn && this.conn.open) { // одна комната = один соперник
        try { c.close(); } catch (e) {}
        return;
      }
      this.conn = c;
      this._wire(c);
    });

    peer.on('error', err => {
      const t = err && err.type;
      if (t === 'unavailable-id') {
        if (roomName) {
          if (this.onError) this.onError('Комната с названием «' + roomName + '» уже есть — вернись и выбери другое.');
        } else if (attempt < 5) {
          this.host(onReady, attempt + 1, null); // код занят — пробуем новый
        }
      } else if (t === 'peer-unavailable') {
        // это может прилетать гостю; хоста не волнует
      } else if (t === 'network' || t === 'server-error' || t === 'socket-error' || t === 'ssl-unavailable') {
        if (this.onError) this.onError('Сервер PeerJS не отвечает. Укажи свой в поле «Сервер мультиплеера» в меню (например 192.168.1.50:9000/catwars).');
      } else if (t === 'browser-incompatible') {
        if (this.onError) this.onError('Браузер не поддерживает WebRTC.');
      }
    });

    peer.on('disconnected', () => {
      // потеряли сигналинг-сервер — переподключаемся (существующие P2P-сессии живут)
      try { peer.reconnect(); } catch (e) {}
    });
  },

  /*----- гость: подключаемся к приватной комнате по коду -----*/
  join(code) {
    this._connect('catwars-' + code.toUpperCase().trim(), 'Комната с таким кодом не найдена. Проверь код.');
  },

  /*----- гость: подключаемся к открытой комнате по id из listRooms() -----*/
  joinRoom(roomId) {
    this._connect(roomId, 'Комната не найдена или уже закрыта.');
  },

  _connect(peerId, notFoundText) {
    this.reset();
    this.isHost = false;
    const peer = new Peer(this._opts());
    this.peer = peer;

    peer.on('open', () => {
      const c = peer.connect(peerId, { reliable: true });
      this.conn = c;
      this._wire(c);
    });

    peer.on('error', err => {
      const t = err && err.type;
      if (t === 'peer-unavailable') {
        if (this.onError) this.onError(notFoundText);
      } else if (t === 'network' || t === 'server-error' || t === 'socket-error' || t === 'ssl-unavailable') {
        if (this.onError) this.onError('Сервер PeerJS не отвечает. Укажи свой в поле «Сервер мультиплеера» в меню (например 192.168.1.50:9000/catwars).');
      } else if (t === 'browser-incompatible') {
        if (this.onError) this.onError('Браузер не поддерживает WebRTC.');
      } else if (this.onError) {
        this.onError('Ошибка соединения: ' + (t || 'неизвестная'));
      }
    });
  },

  /*----- открытые комнаты: id = catwars-r-<hex(UTF-8 имя)> -----
      hex, а не base64: в PeerJS id '-' и '_' — разделители, base64url
      содержал бы их посреди строки (склейка сегментов сломалась бы);
      hex — только [0-9a-f], имя любого Unicode (кириллица, эмодзи) -----*/
  roomIdFromName(name) {
    const bytes = new TextEncoder().encode(String(name));
    let hex = '';
    for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
    return ROOM_PREFIX + hex;
  },

  /* имя из id открытой комнаты; null — не наш префикс/битый hex/мусор
     (сервер может вернуть любой id чужого пира — не показываем его) */
  nameFromRoomId(id) {
    if (typeof id !== 'string' || id.indexOf(ROOM_PREFIX) !== 0) return null;
    const hex = id.slice(ROOM_PREFIX.length);
    if (!hex || hex.length % 2 || !/^[0-9a-f]+$/i.test(hex)) return null;
    try {
      const bytes = new Uint8Array(hex.length / 2);
      for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
      const name = new TextDecoder('utf-8', { fatal: true }).decode(bytes); // fatal: битый UTF-8 — не имя
      if (!name || name.length > 64 || /[\u0000-\u001f]/.test(name)) return null;
      return name;
    } catch (e) { return null; }
  },

  /* REST-база сигналинг-сервера: тот же хост/путь/ключ, что и у WS, но
     http(s). PeerServer вешает REST на <path>/:key/peers (ключ любой, по
     умолчанию 'peerjs'); клиент peerjs строит URL так же (path + key).
     Нет конфига — публичное облако (discovery там выключен — 401). */
  restBase() {
    let cfg = null;
    try {
      cfg = new URLSearchParams(location.search).get('peer') || localStorage.getItem('catz-peer');
    } catch (e) {}
    if (!cfg) return 'https://0.peerjs.com/peerjs';
    try {
      const u = new URL(cfg);
      const proto = u.protocol === 'wss:' ? 'https:' : 'http:';
      const port = u.port ? ':' + u.port : '';
      const p = u.pathname.replace(/\/+$/, '') + '/';
      const key = u.searchParams.get('key') || 'peerjs';
      return proto + '//' + u.hostname + port + p + key;
    } catch (e) { return null; }
  },

  /*----- список открытых комнат: GET <rest>/peers (PeerServer --allow_discovery) -----
      cb(rooms, errText): rooms = [{id, name}], отсортированы по имени; при
      ошибке rooms = null. Приватные комнаты (catwars-КОД) и чужие пиры в
      список не попадают — фильтр по ROOM_PREFIX. */
  listRooms(cb) {
    const base = this.restBase();
    if (!base) { cb(null, 'Не удалось определить адрес сервера.'); return; }
    let ctrl = null;
    let timer = 0;
    try {
      if (typeof AbortController !== 'undefined') {
        ctrl = new AbortController();
        timer = setTimeout(() => ctrl.abort(), 5000); // сервер притих — не висим
      }
    } catch (e) {}
    const done = fn => { if (timer) clearTimeout(timer); fn(); };
    fetch(base + '/peers', ctrl ? { signal: ctrl.signal } : undefined)
      .then(r => {
        if (r.status === 401) throw { code: 401 };
        if (!r.ok) throw new Error('status ' + r.status);
        return r.json();
      })
      .then(ids => {
        const rooms = [];
        if (Array.isArray(ids)) {
          for (let i = 0; i < ids.length; i++) {
            const name = this.nameFromRoomId(ids[i]);
            if (name) rooms.push({ id: ids[i], name });
          }
        }
        rooms.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
        done(() => cb(rooms, null));
      })
      .catch(e => done(() => cb(null,
        (e && e.code === 401)
          ? 'Список открытых комнат выключен на сервере (PeerServer должен работать с --allow_discovery). По коду — работает.'
          : 'Не удалось получить список открытых комнат — сервер не отвечает.')));
  },

  _wire(c) {
    c.on('open', () => {
      this.connected = true;
      if (this.isHost) { if (this.onIncoming) this.onIncoming(); }
      else { if (this.onOpen) this.onOpen(); }
    });
    c.on('data', msg => { if (this.onMessage) this.onMessage(msg); });
    c.on('close', () => {
      this.connected = false;
      if (this.onClose) this.onClose();
    });
    c.on('error', () => {
      this.connected = false;
      if (this.onClose) this.onClose();
    });
  },

  send(msg) {
    if (this.conn && this.conn.open) {
      try { this.conn.send(msg); } catch (e) {}
    }
  },
};
