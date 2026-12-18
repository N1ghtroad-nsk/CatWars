/* Headless-проверка сверки версий для мультиплеера:
   грузит js/util.js + js/net.js в vm и проверяет Net.verOk и сценарии
   рукопожатия (hello от гостя / ver и start от хоста).
   Плюс структура «версии в подвале меню» (идея №68): строчка есть в
   index.html и текст пишется из GAME_VERSION в main.js.
   Достоверность: на HEAD без идеи №68 падают ровно 3 проверки секции 6. */
'use strict';
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const ctx = vm.createContext({
  console,
  location: { search: '' },
  localStorage: { getItem: () => null, setItem: () => {} },
});
const root = path.join(__dirname, '..');
vm.runInContext(fs.readFileSync(path.join(root, 'js', 'util.js'), 'utf8'), ctx, { filename: 'util.js' });
vm.runInContext(fs.readFileSync(path.join(root, 'js', 'net.js'), 'utf8'), ctx, { filename: 'net.js' });

let pass = 0, fail = 0;
function t(name, cond) {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { fail++; console.log('FAIL  ' + name); }
}

const V = vm.runInContext('GAME_VERSION', ctx);
const verOk = v => vm.runInContext('Net.verOk', ctx)(v);

// 1. Версия существует и имеет формат 'мажор.минор.патч'
t('GAME_VERSION определена', typeof V === 'string' && V.length > 0);
t('формат GAME_VERSION (x.y.z)', /^\d+\.\d+\.\d+$/.test(V));

// 2. Сверка самой версии
t('verOk(своя версия) = true', verOk(V) === true);
t('verOk(чужая версия) = false', verOk('0.0.1') === false);
t('verOk(патч-разряд отличается) = false', verOk(V.replace(/\d+$/, n => (+n + 1))) === false);
t('verOk(undefined) = false (совсем старый клиент)', verOk(undefined) === false);
t('verOk(null) = false', verOk(null) === false);
t('verOk("") = false', verOk('') === false);
t('verOk(число) = false', verOk(1) === false);

// 3. Сценарий «хост видит hello гостя» (логика main.js, хост)
const hostAccepts = m => m && m.s === 'hello' && verOk(m.v);
t('хост принимает hello с верной версией', hostAccepts({ s: 'hello', name: 'Кот', hat: 0, v: V }) === true);
t('хост отвергает hello без версии (старый гость)', hostAccepts({ s: 'hello', name: 'Кот', hat: 0 }) === false);
t('хост отвергает hello с чужой версией', hostAccepts({ s: 'hello', name: 'Кот', hat: 0, v: '9.9.9' }) === false);

// 4. Сценарий «гость видит ver/start хоста» (логика main.js, гость)
const guestAcceptsVer = m => m && m.s === 'ver' && verOk(m.v);
const guestAcceptsStart = m => m && m.s === 'start' && verOk(m.v);
t('гость принимает ver хоста той же версии', guestAcceptsVer({ s: 'ver', v: V }) === true);
t('гость отвергает ver хоста другой версии', guestAcceptsVer({ s: 'ver', v: '9.9.9' }) === false);
t('гость принимает start с v (новый хост)', guestAcceptsStart({ s: 'start', seed: 1, v: V }) === true);
t('гость отвергает start без v (старый хост)', guestAcceptsStart({ s: 'start', seed: 1 }) === false);
t('гость отвергает start с чужим v', guestAcceptsStart({ s: 'start', seed: 1, v: '0.1.0' }) === false);

// 5. hello гостя несёт версию (проверка по исходнику main.js — отправитель)
const mainSrc = fs.readFileSync(path.join(root, 'js', 'main.js'), 'utf8');
t('hello гостя содержит v: GAME_VERSION', /s:\s*'hello'[^}]*v:\s*GAME_VERSION/.test(mainSrc));
t('хост отвечает ver с GAME_VERSION', /Net\.send\(\{\s*s:\s*'ver',\s*v:\s*GAME_VERSION\s*\}\)/.test(mainSrc));
t('start от хоста содержит v (game.js)', /s:\s*'start'[^}]*v:\s*GAME_VERSION/.test(fs.readFileSync(path.join(root, 'js', 'game.js'), 'utf8')));

// 6. Версия в подвале меню (идея №68): диагностика «обновите версию» —
//    строчка в index.html и текст из GAME_VERSION в main.js (чисто DOM)
const htmlSrc = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const menuHtml = htmlSrc.slice(htmlSrc.indexOf('<div id="menu"'), htmlSrc.indexOf('<!-- ================= LOBBY'));
t('в index.html есть строчка #menu-version', /<div id="menu-version"/.test(htmlSrc));
t('строчка версии — внутри панели меню', /<div id="menu-version"/.test(menuHtml));
t('main.js пишет версию из GAME_VERSION', /\$\('menu-version'\)\.textContent\s*=\s*'v'\s*\+\s*GAME_VERSION/.test(mainSrc));

console.log('\n' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
