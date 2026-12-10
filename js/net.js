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
 * ==================================================================================== */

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
    try { if (this.peer) this.peer.destroy(); } catch (e) {}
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

  /*----- хост: создаём комнату, при успехе зовём onReady(code) -----*/
  host(onReady, attempt = 0) {
    this.reset();
    this.isHost = true;
    const code = this.makeCode();
    const peer = new Peer('catwars-' + code, this._opts());
    this.peer = peer;

    peer.on('open', () => onReady(code));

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
      if (t === 'unavailable-id' && attempt < 5) {
        this.host(onReady, attempt + 1); // код занят — пробуем новый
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

  /*----- гость: подключаемся по коду -----*/
  join(code) {
    this.reset();
    this.isHost = false;
    const peer = new Peer(this._opts());
    this.peer = peer;

    peer.on('open', () => {
      const c = peer.connect('catwars-' + code.toUpperCase().trim(), { reliable: true });
      this.conn = c;
      this._wire(c);
    });

    peer.on('error', err => {
      const t = err && err.type;
      if (t === 'peer-unavailable') {
        if (this.onError) this.onError('Комната с таким кодом не найдена. Проверь код.');
      } else if (t === 'network' || t === 'server-error' || t === 'socket-error' || t === 'ssl-unavailable') {
        if (this.onError) this.onError('Сервер PeerJS не отвечает. Укажи свой в поле «Сервер мультиплеера» в меню (например 192.168.1.50:9000/catwars).');
      } else if (t === 'browser-incompatible') {
        if (this.onError) this.onError('Браузер не поддерживает WebRTC.');
      } else if (this.onError) {
        this.onError('Ошибка соединения: ' + (t || 'неизвестная'));
      }
    });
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
