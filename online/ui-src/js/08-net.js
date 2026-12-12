/* ========== 6.5. Онлайн-мост: сервер вместо буфера обмена ========== */
/* Режим online: пакет раунда уходит на сервер моста сам, события ИИ приходят опросом,
   состояние после каждого сохранения становится файлом правды на сервере. */
const NET = {
  on: false,
  token: null,
  serverState: null,
  lastEvent: 0,
  seenEvent: 0,
  adoptTried: false,
  syncTimer: null,
  pollTimer: null,
  beatTimer: null
};

function netToken() {
  if (NET.token !== null) { return NET.token; }
  const p = location.pathname.match(/^\/m\/([A-Za-z0-9_-]{6,64})$/);
  const m = p || location.hash.match(/#t=([A-Za-z0-9_-]{6,64})/);
  NET.token = m ? m[1] : '';
  return NET.token;
}

function netApi(path, body) {
  const payload = Object.assign({ token: netToken() }, body || {});
  return fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
    .then(function (r) { if (!r.ok) { throw new Error('HTTP ' + r.status); } return r.json(); });
}

function netChip(kind, text) {
  const chip = $('netChip');
  if (!chip) { return; }
  if (!text) { chip.hidden = true; chip.textContent = ''; return; }
  chip.hidden = false;
  chip.className = 'chip ' + (kind === 'ok' ? 'chip-ok' : kind === 'bad' ? 'chip-bad' : kind === 'warn' ? 'chip-warn' : 'chip-info');
  chip.textContent = text;
}

/* Файл правды: состояние уходит на сервер после каждого сохранения (задержка 900 мс, чтобы не спамить). */
function netScheduleSync() {
  if (!NET.on || !state || state.stage === 'closed') { return; }
  if (NET.syncTimer) { clearTimeout(NET.syncTimer); }
  NET.syncTimer = setTimeout(function () {
    if (!state) { return; }
    netApi('/api/sync', { state: state, lastEvent: NET.lastEvent }).then(function () {
      netChip('ok', 'Правда синхронизирована');
      setTimeout(function () { if (state && state.stage !== 'closed' && !state.pending) { netChip('', ''); } }, 1600);
    }).catch(function () { netChip('bad', 'Оффлайн: правда не ушла'); });
  }, 900);
}

function netSendRound(packet) {
  netChip('info', 'Раунд ' + (packet ? packet.round : '') + ' ушёл ролям…');
  netApi('/api/round', { packet: packet }).then(function () {
    netChip('info', 'Роли совещания думают…');
  }).catch(function () {
    netChip('bad', 'Раунд не ушёл');
    toast('Сервер моста недоступен: раунд не ушёл. Когда связь вернётся, нажмите «Повторить отправку» на полосе моста.', 'err');
  });
}

/* Ответные пакеты ИИ: окно опрашивает сервер каждые 3 секунды. */
function netPoll() {
  if (!NET.on || !state || state.stage === 'closed' || playing) { return; }
  fetch('/api/events?token=' + encodeURIComponent(netToken()) + '&after=' + NET.seenEvent)
    .then(function (r) { if (!r.ok) { throw new Error('HTTP ' + r.status); } return r.json(); })
    .then(function (res) {
      /* Сервер пересобран на новую версию страницы (v1.8.0): перезагружаемся на свежую сборку. */
      if (res && res.ver && res.ver !== PAGE_VER) { location.reload(); return; }
      /* Сервер перезапустился и потерял очередь событий: перезагружаемся с его файлом правды. */
      if (typeof res.lastSeq === 'number' && res.lastSeq < NET.seenEvent) { location.reload(); return; }
      (res && res.events || []).forEach(function (item) {
        const packet = item && item.packet;
        if (!packet || packet.kind !== 'response') { NET.seenEvent = Math.max(NET.seenEvent, item.seq || 0); return; }
        if (playing) { return; }   /* не применяем во время проигрывания — заберём следующим опросом */
        NET.seenEvent = Math.max(NET.seenEvent, item.seq || 0);
        NET.lastEvent = Math.max(NET.lastEvent, item.seq || 0);
        applyResponse(packet, true);
      });
      if (state && !state.pending && state.stage !== 'closed' && !playing) { netChip('', ''); }
    })
    .catch(function () { netChip('bad', 'Оффлайн — повтор через 3 с'); });
}

function netBeat() {
  if (!NET.on || !state) { return; }
  try { navigator.sendBeacon('/api/heartbeat?token=' + encodeURIComponent(netToken()), ''); return; } catch (err) { /* обычный POST ниже */ }
  netApi('/api/heartbeat', {}).catch(function () { /* следующий цикл живости покажет статус */ });
}

function netStopTimers() {
  if (NET.pollTimer) { clearInterval(NET.pollTimer); NET.pollTimer = null; }
  if (NET.beatTimer) { clearInterval(NET.beatTimer); NET.beatTimer = null; }
  if (NET.syncTimer) { clearTimeout(NET.syncTimer); NET.syncTimer = null; }
}

function netStart() {
  if (!state || state.mode !== 'online') { return; }
  NET.on = true;
  netStopTimers();
  netBeat();
  netPoll();
  NET.pollTimer = setInterval(netPoll, 3000);
  NET.beatTimer = setInterval(netBeat, 10000);
}

function netClose() {
  if (!NET.on) { return; }
  netStopTimers();
  netApi('/api/close', {}).catch(function () { /* сервер закроет совещание по таймауту ожидания */ });
  netChip('bad', 'Совещание закрыто');
  NET.on = false;
}

/* Открытие окна по ссылке с токеном: конфиг запуска и файл правды приходят с сервера моста. */
function netLaunch() {
  if (!netToken()) { return Promise.resolve(null); }
  return netApi('/api/launch-fetch', {}).then(function (res) {
    if (!res || !res.launch || res.launch.kind !== 'launch') { return null; }
    NET.serverState = res.state || null;
    NET.lastEvent = res.stateLastEvent || 0;
    NET.seenEvent = res.stateLastEvent || 0;
    return res.launch;
  }).catch(function () { netChip('bad', 'Сервер моста недоступен'); return null; });
}

/* Совещание, созданное в окне без ссылки-токена, регистрируется на мосту само: окно
   отправляет пакет запуска и файл правды, получает токен и дальше работает как онлайн-сессия.
   Сообщения сразу видны ИИ-оператору моста; локальных сохранений в браузере нет (v1.7.0). */
function netCreateMeeting() {
  const launch = {
    contract: CONTRACT,
    version: VERSION,
    kind: 'launch',
    meeting: { id: state.meeting.id, type: state.meeting.type },
    project: state.project,
    mode: 'online',
    participants: state.participants.map(function (p) { return { slug: p.slug, layer: p.layer }; })
  };
  return fetch('/api/window/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    /* Токен прошлой сессии передаём с собой: мост переиспользует его, и ссылка /m/{токен} остаётся живой после перезагрузки. */
    body: JSON.stringify({ launch: launch, state: state, lastEvent: NET.lastEvent, token: (state && state.token) || '' })
  }).then(function (r) {
    if (!r.ok) {
      return r.json().catch(function () { return null; }).then(function (info) {
        throw new Error(info && info.error ? info.error : 'HTTP ' + r.status);
      });
    }
    return r.json();
  }).then(function (res) {
    if (!res || !res.ok || !res.token) { throw new Error('мост не выдал токен'); }
    NET.token = res.token;
    state.token = res.token;
    const linkBase = (location.protocol === 'http:' || location.protocol === 'https:') ? '/m/' : (location.pathname + location.search + '#t=');
    try { history.replaceState(null, '', linkBase + res.token); } catch (err) { /* адрес без токена — окно всё равно онлайн */ }
    state.mode = 'online';
    netStart();
    save();
    netChip('ok', 'Совещание подключено к мосту');
    toast('Совещание «' + state.project.name + '» подключено к серверу моста: ИИ видит зал и ваши сообщения.', 'ok');
    /* Раунд, собранный в локальном режиме (или очередь сообщений), уходит ИИ сразу. */
    if (state.pending) { netSendRound(state.pending); }
    else if (pendingQueue().length) { flushQueue(); }
    return res;
  });
}

/* Подключить совещание к мосту, если это имеет смысл: локальное (mode bridge) или онлайн-сохранение,
   потерявшее ссылку-токен. Демо-режим остаётся локальным. Сервер может отказать (страница открыта
   не с сервера моста, или на мосту уже идёт живое совещание) — тогда окно остаётся в прежнем режиме. */
function netMaybeAdopt() {
  if (!state || state.mode === 'demo' || state.stage === 'closed') { return; }
  if (state.mode === 'online' && netToken()) { return; }
  if (state.token) { NET.token = state.token; }   /* сохранённый токен — чтобы не плодить новые сессии */
  if (NET.adoptTried) { return; }
  NET.adoptTried = true;
  netCreateMeeting().catch(function (err) {
    const why = err && err.message ? err.message : 'сервер моста недоступен';
    netChip('info', 'Локальный режим: ' + why);
    toast('Совещание работает локально: ' + why + '. Пакет раунда можно передать ИИ вручную.', 'err');
  });
}

window.addEventListener('pagehide', function () {
  if (NET.on && state && state.stage !== 'closed' && navigator.sendBeacon) {
    navigator.sendBeacon('/api/leave?token=' + encodeURIComponent(netToken()), '');
  }
});

/* В открытое окно вставили ссылку другого совещания — перезагружаемся, чтобы поднять его. */
window.addEventListener('hashchange', function () {
  const m = location.hash.match(/#t=([A-Za-z0-9_-]{6,64})/);
  if (m && m[1] !== NET.token) { location.reload(); }
});

/* Стартовый экран без ссылки-токена: на мосту идут несколько совещаний (v1.8.0) — рисуем
   карточку на каждое открытое. Так «открыть в новой вкладке» не теряет ни одно совещание:
   хранения в браузере нет, а мост знает все живые сессии сам. */
function renderActiveMeeting() {
  if (netToken()) { return; }
  fetch('/api/active').then(function (r) { return r.ok ? r.json() : null; }).then(function (res) {
    if (!res) { return; }
    const list = (res.meetings && res.meetings.length)
      ? res.meetings
      : (res.open && res.token ? [{ token: res.token, project: res.project, meeting_id: res.meeting_id }] : []);
    if (!list.length) { return; }
    const box = $('activeBox');
    if (!box) { return; }
    box.hidden = false;
    const head = box.querySelector('h3');
    if (head) { head.textContent = list.length > 1 ? ('Активные совещания на мосту · ' + list.length) : 'Активное совещание на мосту'; }
    const wrap = $('activeItems');
    if (!wrap) { return; }
    wrap.innerHTML = list.map(function (mt) {
      const name = mt.project || mt.meeting_id || 'Совещание';
      return '<div class="resume-item"><div class="resume-text"><b>' + esc(name) + '</b>' +
             '<small>' + esc(mt.meeting_id || '') + (mt.stage ? ' · ' + esc(mt.stage) : '') + ' — продолжить в этой вкладке</small></div>' +
             '<button class="btn btn-primary" type="button" data-meeting-token="' + esc(mt.token) + '">Продолжить</button></div>';
    }).join('');
    Array.prototype.forEach.call(wrap.querySelectorAll('button[data-meeting-token]'), function (btn) {
      btn.addEventListener('click', function () { location.href = '/m/' + encodeURIComponent(btn.getAttribute('data-meeting-token')); });
    });
  }).catch(function () { /* мост недоступен — карточку не показываем */ });
}

