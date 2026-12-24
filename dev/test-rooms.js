/* Headless-проверка комнат мультиплеера («сетевой режим без ввода кода»):
   грузит js/util.js + js/net.js в vm и проверяет кодирование имён открытых
   комнат в id пира (hex), построение REST-адреса сервера и фильтрацию
   списка listRooms (fetch застаблен). Плюс структура: диалог создания
   комнаты и список открытых в index.html, проводка в main.js, флаг
   --allow_discovery в server.bat.
   Достоверность: на HEAD без фичи падают все проверки. */
'use strict';
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const root = path.join(__dirname, '..');

let pass = 0, fail = 0;
function t(name, cond) {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { fail++; console.log('FAIL  ' + name); }
}

/* fetch застаблен: тест подставляет ответ через fetchImpl */
let fetchImpl = null;
const ctx = vm.createContext({
  console,
  location: { search: '' },
  localStorage: { getItem: () => null, setItem: () => {} },
  TextEncoder, TextDecoder, URL, URLSearchParams,
  AbortController,
  setTimeout, clearTimeout,
  fetch: (...args) => fetchImpl(...args),
});
vm.runInContext(fs.readFileSync(path.join(root, 'js', 'util.js'), 'utf8'), ctx, { filename: 'util.js' });
vm.runInContext(fs.readFileSync(path.join(root, 'js', 'net.js'), 'utf8'), ctx, { filename: 'net.js' });

const Net = vm.runInContext('Net', ctx);
const roomIdFromName = n => Net.roomIdFromName(n);
const nameFromRoomId = id => Net.nameFromRoomId(id);

// 1. Кодирование: round-trip имён любого Unicode + формат id
const names = ['Мурзилка', 'Test 123', 'Кото-бойня №1', '🐱🧶', 'a', 'ABCD1234', 'с пробелами'];
for (const n of names) {
  const id = roomIdFromName(n);
  t('id «' + n + '»: префикс catwars-r- и только hex', /^catwars-r-[0-9a-f]+$/.test(id));
  t('round-trip имени «' + n + '»', nameFromRoomId(id) === n);
}

// 2. Одинаковое имя → одинаковый id (занятое имя ловится unavailable-id),
//    разные имена → разные id
t('одно имя → один id', roomIdFromName('Мурка') === roomIdFromName('Мурка'));
t('разные имена → разные id', roomIdFromName('Мурка') !== roomIdFromName('Мурка2'));

// 3. Декодирование отвергает мусор (чужие пиры и битые id в список не пустим)
t('nameFromRoomId: чужой префикс → null', nameFromRoomId('catwars-ABCD') === null);
t('nameFromRoomId: нечётный hex → null', nameFromRoomId('catwars-r-abc') === null);
t('nameFromRoomId: не-hex → null', nameFromRoomId('catwars-r-zzzz') === null);
t('nameFromRoomId: пустое имя → null', nameFromRoomId('catwars-r-') === null);
t('nameFromRoomId: битый UTF-8 → null', nameFromRoomId('catwars-r-ff') === null);
t('nameFromRoomId: управляющие символы → null', nameFromRoomId('catwars-r-00') === null);
t('nameFromRoomId: не строка → null', nameFromRoomId(42) === null);

// 4. REST-адрес: из ?peer= (тот же хост/путь/ключ, что у WS) и по умолчанию
ctx.location.search = '';
t('restBase по умолчанию: публичное облако', Net.restBase() === 'https://0.peerjs.com/peerjs');
ctx.location.search = '?peer=ws://localhost:9000/catwars';
t('restBase ws://localhost:9000/catwars', Net.restBase() === 'http://localhost:9000/catwars/peerjs');
ctx.location.search = '?peer=wss://example.com';
t('restBase wss://example.com (без порта и пути)', Net.restBase() === 'https://example.com/peerjs');
ctx.location.search = '?peer=ws://1.2.3.4:9000/catwars?key=mykey';
t('restBase со своим ключом', Net.restBase() === 'http://1.2.3.4:9000/catwars/mykey');
ctx.location.search = '';

// 5. listRooms: фильтрация, сортировка, ошибки (fetch застаблен)
function listRoomsMock(responseFactory) {
  return new Promise(resolve => {
    fetchImpl = responseFactory;
    Net.listRooms((rooms, err) => resolve({ rooms, err }));
  });
}

(async () => {
  const hex = s => Buffer.from(s, 'utf8').toString('hex');

  // 5a. обычный список: только открытые, по имени, чужое/приватное/битое отфильтровано
  let res = await listRoomsMock(() => Promise.resolve({
    ok: true, status: 200,
    json: () => Promise.resolve([
      'catwars-r-' + hex('Зета'),
      'catwars-ABCD',      // приватная комната — в списке не показываем
      'catwars-r-' + hex('Альфа'),
      'some-other-app',    // чужой пир этого сервера
      'catwars-r-broken',  // битый id
    ]),
  }));
  t('listRooms: только открытые комнаты', !!res.rooms && res.rooms.length === 2 && !res.err);
  t('listRooms: сортировка по имени', !!res.rooms && res.rooms[0].name === 'Альфа' && res.rooms[1].name === 'Зета');
  t('listRooms: id сохраняется для подключения', !!res.rooms && res.rooms[1].id === 'catwars-r-' + hex('Зета'));

  // 5b. 401 — на сервере не включён --allow_discovery
  res = await listRoomsMock(() => Promise.resolve({ ok: false, status: 401 }));
  t('listRooms: 401 → ошибка про allow_discovery', !res.rooms && /allow_discovery/.test(res.err || ''));

  // 5c. сеть не отвечает
  res = await listRoomsMock(() => Promise.reject(new Error('network')));
  t('listRooms: ошибка сети → понятный текст', !res.rooms && !!res.err);

  // 5d. открытых комнат нет
  res = await listRoomsMock(() => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve([]) }));
  t('listRooms: пустой список → пустой массив без ошибки', Array.isArray(res.rooms) && res.rooms.length === 0 && !res.err);

  // 6. Структура: UI создания комнаты и списка открытых
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  t('index.html: оверлей #create-room', /<div id="create-room"/.test(html));
  t('index.html: поле названия комнаты', /<input id="inp-room-name"/.test(html));
  t('index.html: радио открытая/приватная', /id="rad-open"/.test(html) && /id="rad-private"/.test(html));
  t('index.html: список открытых #rooms-list', /<div id="rooms-list"/.test(html));
  t('index.html: кнопка обновления списка', /id="btn-rooms-refresh"/.test(html));
  t('index.html: поле кода осталось (приватные)', /<input id="inp-code"/.test(html));

  const mainSrc = fs.readFileSync(path.join(root, 'js', 'main.js'), 'utf8');
  t('main.js: хост с типом комнаты (startHost)', /function startHost\(roomName\)/.test(mainSrc));
  t('main.js: Net.host получает имя комнаты', /Net\.host\([\s\S]*?roomName\s*\)/.test(mainSrc));
  t('main.js: список открытых через Net.listRooms', /Net\.listRooms\(/.test(mainSrc));
  t('main.js: подключение к открытой через Net.joinRoom', /Net\.joinRoom\(/.test(mainSrc));
  t('main.js: страховочный таймаут подключения', /JOIN_TIMEOUT_MS/.test(mainSrc));

  const bat = fs.readFileSync(path.join(root, 'server.bat'), 'utf8');
  t('server.bat: флаг --allow_discovery', /--allow_discovery/.test(bat));

  // 7. Регрессия «призрачных» комнат: destroy() в peerjs 1.5.4 эмитит
  //    'disconnected' ЕЩЁ ДО установки _destroyed — обработчик reconnect()
  //    из host() переподключал уничтожаемый пир, и он висел на сервере до
  //    alive_timeout. reset() обязан снимать обработчик до destroy().
  const netSrc = fs.readFileSync(path.join(root, 'js', 'net.js'), 'utf8');
  const resetBody = netSrc.slice(netSrc.indexOf('reset()'), netSrc.indexOf('makeCode()'));
  t('reset(): снимает обработчик disconnected до destroy()',
    /removeAllListeners\('disconnected'\)[\s\S]*destroy\(\)/.test(resetBody));

  console.log('\n' + pass + ' PASS, ' + fail + ' FAIL');
  process.exit(fail ? 1 : 0);
})();
