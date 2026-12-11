#!/usr/bin/env node
/*
 * Мост «Совещание» онлайн — сервер (слой 3, UI-TEAMs).
 * zai-template: v1
 * version: 1.9.0
 * updated: 2026-12-11
 * description: Node-процесс держит НЕСКОЛЬКО совещаний одновременно: каждое — свой слот
 * в карте meetings (токен → совещание), своё окно /m/{токен}, своя очередь раундов,
 * события, файл правды и файлы. Совещания по разным проектам идут параллельно и
 * не вытесняют друг друга: восстановление одного слота не закрывает другие.
 * Окна пишут сюда пакеты раундов (POST /api/round) и файл правды (POST /api/sync),
 * читают события ИИ опросом (GET /api/events). Агент чата (ИИ) адресует конкретное
 * совещание параметром token (query или body); без токена агентские вызовы работают
 * с самым свежим совещанием — обратная совместимость с CLI 1.7.x.
 * Совещание, созданное в самом окне без ссылки-токена, регистрируется через
 * POST /api/window/create — локальные совещания не теряются; валидный токен прошлой
 * сессии переиспользуется. Файлы: человек прикрепляет (POST /api/files), агент читает
 * (/api/agent/files/{id}) и присылает файлы ролей в событиях (event.files); файлы
 * изолированы по совещанию и попадают только в его правду (sync-truth → files/).
 * Аудит 1.6.1 сохранён: константное сравнение секретов, X-Content-Type-Options: nosniff,
 * лимит тела 36 МБ, seq в restore приводятся к конечным числам.
 * С 1.8.0: GET /api/active отдаёт список всех открытых совещаний (meetings) — стартовый
 * экран рисует карточку на каждое; POST /api/agent/meetings — сводка для оператора;
 * повторный launch с номером совещания, уже идущим в другом слоте, отклоняется (409) —
 * у двух совещаний не может быть один id; GET /api/events помечает версией страницы
 * (ver) — окно само перезагружается на свежую сборку.
 * С 1.9.0: версия страницы (PAGE_VER) читается из самого meeting.html, а не дублируется
 * константой — окно перезагружается ровно на ту сборку, которую отдаёт сервер.
 * Никаких зависимостей: только node:http.
 */
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';
const AGENT_KEY = process.env.AGENT_KEY || '';
const HERE = dirname(fileURLToPath(import.meta.url));

let PAGE_VER = '1.9.0';   /* запасное значение; ниже берётся из собранного meeting.html */
let PAGE = '';
try {
  PAGE = readFileSync(join(HERE, 'meeting.html'), 'utf8');
  /* Версия страницы — из самой сборки: сервер не должен расходиться с тем файлом, который отдаёт. */
  const pageVer = PAGE.match(/const PAGE_VER = '([^']+)'/);
  if (pageVer) { PAGE_VER = pageVer[1]; }
} catch (err) {
  PAGE = '<!doctype html><meta charset="utf-8"><title>Мост «Совещание»</title>' +
    '<p style="font:15px/1.5 system-ui;padding:24px">Файл meeting.html не найден рядом с server.mjs.</p>';
}

/* ---------- Передача файлов (изолированы по совещанию) ---------- */
const FILE_MAX_BYTES = 5 * 1024 * 1024;      // 5 МБ на файл
const FILE_MAX_TOTAL = 25 * 1024 * 1024;    // 25 МБ на совещание

function sanitizeFileName(name) {
  let value = String(name || '').replace(/\\/g, '/').split('/').pop() || '';
  value = value.replace(/[\u0000-\u001f\u007f"']/g, '').trim().slice(0, 120);
  return value || 'file';
}

function fileRef(f) {
  return { id: f.id, name: f.name, mime: f.mime, size: f.size, from: f.from, created_at: f.createdAt };
}

function listFiles(m) {
  return Array.from(m.files.values()).map(fileRef);
}

function addFile(m, input) {
  const name = sanitizeFileName(input && input.name);
  const mime = String((input && input.mime) || 'application/octet-stream').replace(/[^A-Za-z0-9.+-/]/g, '').slice(0, 100) || 'application/octet-stream';
  let data = String((input && input.data) || '').replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
  if (!data || !/^[A-Za-z0-9+/]*={0,2}$/.test(data)) { throw new Error('файл: данные должны быть base64'); }
  const buf = Buffer.from(data, 'base64');
  if (!buf.length) { throw new Error('файл: пустой'); }
  if (buf.length > FILE_MAX_BYTES) { throw new Error('файл больше 5 МБ'); }
  let total = 0;
  m.files.forEach((f) => { total += f.size; });
  if (total + buf.length > FILE_MAX_TOTAL) { throw new Error('файлы совещания больше 25 МБ'); }
  m.fileSeq += 1;
  const id = input && typeof input.id === 'string' && /^F-[A-Za-z0-9-]{2,40}$/.test(input.id)
    ? input.id
    : 'F-' + String(m.fileSeq).padStart(4, '0') + '-' + randomBytes(3).toString('hex');
  if (m.files.has(id)) { throw new Error('файл ' + id + ' уже есть на мосту'); }
  const f = {
    id,
    name, mime, size: buf.length, data,
    from: input && input.from === 'role' ? 'role' : 'human',
    createdAt: now()
  };
  m.files.set(f.id, f);
  return f;
}

/* Извлекает inline-файлы из события/пакета и заменяет их ссылками (без данных).
 * Пакет хранится в памяти без base64 — данные живут в file store совещания. */
function adoptFiles(m, value) {
  if (!value || !Array.isArray(value.files)) { return value; }
  value.files = value.files.map((f) => {
    if (f && f.id && !f.data) {
      const existing = m.files.get(String(f.id));
      if (!existing) { throw new Error('файл ' + String(f.id) + ' не найден на мосту'); }
      return fileRef(existing);
    }
    return fileRef(addFile(m, { name: f && f.name, mime: f && f.mime, data: f && f.data, from: (f && f.from) || 'role' }));
  });
  return value;
}

/* Лимит тела запроса: restore возвращает правду и все вложения одним пакетом — до 25 МБ
 * бинарных данных в base64 (~34 МБ) плюс состояние; 36 МБ с запасом покрывает легитимный максимум. */
const BODY_MAX_BYTES = 36 * 1024 * 1024;

/* Сравнение секретов без утечки по времени: длина и содержимое — константно. */
function sameSecret(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

function sendFile(res, f) {
  const ascii = f.name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_') || 'file';
  const buf = Buffer.from(f.data, 'base64');
  res.writeHead(200, {
    'Content-Type': f.mime,
    'Content-Length': String(buf.length),
    'Content-Disposition': 'attachment; filename="' + ascii + '"; filename*=UTF-8\'\'' + encodeURIComponent(f.name),
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store'
  });
  res.end(buf);
}

/* ---------- Карта совещаний: несколько слотов одновременно ---------- */
const MAX_MEETINGS = 24;
const meetings = new Map();   // токен → совещание

const now = () => Date.now();

function newMeeting(token) {
  return {
    token,           // токен сессии окна (в ссылке /m/{токен})
    launch: null,     // пакет запуска (kind: launch)
    state: null,      // файл правды: zai-meeting-state/1, последний присланный окном
    stateLastEvent: 0,
    stateVersion: 0,
    rounds: [],       // пакеты раундов от окна: {seq, packet, status: pending|routed, receivedAt}
    events: [],       // ответные пакеты от агента: {seq, packet, createdAt}
    roundSeq: 0,
    eventSeq: 0,
    lastHeartbeat: 0,
    lastSeen: 0,
    leftAt: 0,
    closedAt: 0,
    closeKind: '',
    createdBy: '',
    createdAt: 0,
    updatedAt: 0,
    files: new Map(),  // id -> {id, name, mime, size, data, from, createdAt}
    fileSeq: 0
  };
}

function touch(m) { m.updatedAt = now(); }

/* Самое свежее совещание — адрес агентских вызовов без токена (совместимость с CLI 1.7.x). */
function freshestMeeting() {
  let best = null;
  meetings.forEach((m) => {
    if (!m.launch) { return; }
    if (!best || m.updatedAt > best.updatedAt) { best = m; }
  });
  return best;
}

function emptyStatus() {
  return {
    open: false, token: '', meeting_id: null, project: null, stage: null, round: 0,
    pending_rounds: 0, rounds_total: 0, events_total: 0, files_total: 0,
    state_version: 0, state_updated_at: 0, heartbeat_age_ms: null,
    left_ago_ms: null, last_seen_ago_ms: null, closed_at: 0, close_kind: '',
    created_by: '', created_at: 0, updated_at: 0, meetings: meetingSummaries()
  };
}

function publicStatus(m) {
  const age = m.lastHeartbeat ? now() - m.lastHeartbeat : null;
  return {
    open: !!m.launch,
    token: m.token,
    meeting_id: m.launch && m.launch.meeting ? m.launch.meeting.id : null,
    project: m.launch && m.launch.project ? m.launch.project.name : null,
    stage: m.state && m.state.stage ? m.state.stage : null,
    round: m.state && m.state.round ? m.state.round : 0,
    pending_rounds: m.rounds.filter((r) => r.status === 'pending').length,
    rounds_total: m.rounds.length,
    events_total: m.events.length,
    files_total: m.files.size,
    state_version: m.stateVersion,
    state_updated_at: m.state ? m.state.updated || 0 : 0,
    heartbeat_age_ms: age,
    left_ago_ms: m.leftAt ? now() - m.leftAt : null,
    last_seen_ago_ms: m.lastSeen ? now() - m.lastSeen : null,
    closed_at: m.closedAt,
    close_kind: m.closeKind,
    created_by: m.createdBy,
    created_at: m.createdAt,
    updated_at: m.updatedAt,
    meetings: meetingSummaries()
  };
}

function meetingSummaries() {
  const list = [];
  meetings.forEach((m) => {
    if (!m.launch) { return; }
    list.push({
      token: m.token,
      meeting_id: m.launch.meeting ? m.launch.meeting.id : null,
      project: m.launch.project ? m.launch.project.name : null,
      stage: m.state && m.state.stage ? m.state.stage : null,
      round: m.state && m.state.round ? m.state.round : 0,
      pending_rounds: m.rounds.filter((r) => r.status === 'pending').length,
      heartbeat_age_ms: m.lastHeartbeat ? now() - m.lastHeartbeat : null,
      open: !m.closedAt
    });
  });
  return list;
}

/* Слот по токену: существующий или новый. Переполнение чистит самые старые закрытые. */
function slotFor(token) {
  const t = String(token || '');
  if (meetings.has(t)) { return meetings.get(t); }
  while (meetings.size >= MAX_MEETINGS) {
    let oldest = null;
    meetings.forEach((m) => {
      if (m.closedAt && (!oldest || m.closedAt < oldest.closedAt)) { oldest = m; }
    });
    if (!oldest) { throw new Error('слишком открытых совещаний на мосту — закройте лишние'); }
    meetings.delete(oldest.token);
  }
  const m = newMeeting(t);
  meetings.set(t, m);
  return m;
}

function freshToken() {
  let token = randomBytes(12).toString('base64url');
  while (meetings.has(token)) { token = randomBytes(12).toString('base64url'); }
  return token;
}

/* Один id — одно совещание: номер протокола не может идти в двух слотах сразу. */
function findDuplicateId(meetingId, exceptToken) {
  let found = null;
  meetings.forEach((m) => {
    if (m.token === exceptToken || !m.launch || m.closedAt) { return; }
    const id = m.launch.meeting && m.launch.meeting.id;
    if (id && id === meetingId) { found = m; }
  });
  return found;
}

function jsonOut(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > BODY_MAX_BYTES) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) { resolve({}); return; }
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new Error('invalid json')); }
    });
    req.on('error', reject);
  });
}

function isAgent(req) { return !!AGENT_KEY && sameSecret(req.headers['x-agent-key'], AGENT_KEY); }

/* Секрет окна — точный токен слота: Map даёт совещание только по полному совпадению. */
function windowMeeting(body, query) {
  const token = String((body && body.token) || query.get('token') || '');
  return token ? meetings.get(token) || null : null;
}

/* Адрес агентского вызова: явный токен → точный слот; без токена → самое свежее совещание.
 * Возвращает {m} либо {error} для ответа. */
function pickMeeting(query, body) {
  const t = String((body && body.token) || query.get('token') || '');
  if (t) {
    const m = meetings.get(t);
    if (!m) { return { error: 'совещание не найдено по токену' }; }
    return { m };
  }
  const freshest = freshestMeeting();
  if (!freshest) { return { error: 'на мосту нет совещаний' }; }
  return { m: freshest };
}

async function handleWindow(req, res, pathname, query) {
  const body = (req.method === 'POST') ? await readBody(req) : {};
  const m = windowMeeting(body, query);
  if (m) { m.lastSeen = now(); }

  if (req.method === 'GET' && pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(PAGE);
    return true;
  }

  /* Публичная карта открытых совещаний для стартового экрана: карточка на каждое. */
  if (req.method === 'GET' && pathname === '/api/active') {
    const open = [];
    meetings.forEach((mt) => {
      if (mt.launch && !mt.closedAt) { open.push(mt); }
    });
    const freshest = open.reduce((best, mt) => (!best || mt.updatedAt > best.updatedAt ? mt : best), null);
    jsonOut(res, 200, {
      open: !!freshest,
      token: freshest ? freshest.token : '',
      meeting_id: freshest && freshest.launch.meeting ? freshest.launch.meeting.id : null,
      project: freshest && freshest.launch.project ? freshest.launch.project.name : null,
      meetings: open.map((mt) => ({
        token: mt.token,
        meeting_id: mt.launch.meeting ? mt.launch.meeting.id : null,
        project: mt.launch.project ? mt.launch.project.name : null,
        stage: mt.state && mt.state.stage ? mt.state.stage : null,
        round: mt.state && mt.state.round ? mt.state.round : 0,
        heartbeat_age_ms: mt.lastHeartbeat ? now() - mt.lastHeartbeat : null
      }))
    });
    return true;
  }

  /* Страница по ссылке-адресу /m/{токен} (с 1.4.1): обычный URL без дописывания хэша. */
  if (req.method === 'GET' && /^\/m\/[A-Za-z0-9_-]{6,64}$/.test(pathname)) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(PAGE);
    return true;
  }

  /* Конфиг запуска и файл правды по токену — открытие окна по ссылке. */
  if (req.method === 'POST' && pathname === '/api/launch-fetch') {
    if (!m) { jsonOut(res, 404, { error: 'нет совещания на мосту по этому токену' }); return true; }
    jsonOut(res, 200, { launch: m.launch, state: m.state, stateLastEvent: m.stateLastEvent, ver: PAGE_VER });
    return true;
  }

  /* Файл человека: прикреплён к сообщению. Данные — base64, лимит 5 МБ, хранилище слота. */
  if (req.method === 'POST' && pathname === '/api/files') {
    if (!m) { jsonOut(res, 403, { error: 'token' }); return true; }
    const f = addFile(m, { name: body.name, mime: body.mime, data: body.data, from: 'human' });
    touch(m);
    jsonOut(res, 200, { ok: true, file: fileRef(f) });
    return true;
  }

  /* Скачивание файла: только по токену своего совещания — файлы слотов изолированы. */
  const fileMatch = pathname.match(/^\/api\/files\/([A-Za-z0-9_-]+)$/);
  if (req.method === 'GET' && fileMatch) {
    if (!m) { jsonOut(res, 403, { error: 'token' }); return true; }
    const f = m.files.get(fileMatch[1]);
    if (!f) { jsonOut(res, 404, { error: 'файл не найден' }); return true; }
    sendFile(res, f);
    return true;
  }

  /* Совещание, созданное в самом окне (без ссылки-токена), регистрируется на мосту:
   * окно получает токен и дальше работает как онлайн-сессия. Валидный токен прошлой
   * сессии переиспользуется — ссылка /m/{токен} живёт и после перезагрузки. */
  if (req.method === 'POST' && pathname === '/api/window/create') {
    const l = body && body.launch;
    if (!l || l.kind !== 'launch' || !l.meeting || !l.meeting.id || !l.project || !l.project.name ||
        !Array.isArray(l.participants) || !l.participants.length) {
      jsonOut(res, 400, { error: 'launch неполный: нужны meeting.id, project.name и участники' });
      return true;
    }
    const resumeToken = String((body && body.token) || '');
    let target = null;
    if (/^[A-Za-z0-9_-]{6,64}$/.test(resumeToken) && meetings.has(resumeToken)) {
      target = meetings.get(resumeToken);   /* сессия возобновлена: слот и токен прежние */
    } else {
      const dup = findDuplicateId(l.meeting.id, null);
      if (dup) {
        /* совещание с этим номером уже идёт (другая вкладка/сессия): окно продолжает его тем же токеном —
         * дублей с одинаковым id на мосту не бывает (v1.8.0). */
        jsonOut(res, 200, { ok: true, token: dup.token, url: '/#t=' + dup.token, status: publicStatus(dup) });
        return true;
      }
      const token = /^[A-Za-z0-9_-]{6,64}$/.test(resumeToken) && !meetings.has(resumeToken)
        ? resumeToken
        : freshToken();
      target = slotFor(token);
      target.launch = l;
      target.token = token;
      target.state = body && body.state && body.state.schema === 'zai-meeting-state/1' ? body.state : null;
      target.stateLastEvent = Number(body && body.lastEvent) || 0;
      target.stateVersion = target.state ? 1 : 0;
      target.createdBy = 'window';
      target.createdAt = now();
      target.lastSeen = now();
      touch(target);
    }
    jsonOut(res, 200, { ok: true, token: target.token, url: '/#t=' + target.token, status: publicStatus(target) });
    return true;
  }

  /* Файл правды: окно отправляет состояние после каждого сохранения. */
  if (req.method === 'POST' && pathname === '/api/sync') {
    if (!m) { jsonOut(res, 403, { error: 'token' }); return true; }
    if (body && body.state && typeof body.state === 'object') {
      if (!Array.isArray(body.state.files)) { body.state.files = []; }
      m.state = body.state;
      m.stateLastEvent = Number(body.lastEvent) || 0;
      m.stateVersion += 1;
      touch(m);
    }
    jsonOut(res, 200, { ok: true, state_version: m.stateVersion });
    return true;
  }

  /* Пакет раунда от человека — в очередь к агенту. */
  if (req.method === 'POST' && pathname === '/api/round') {
    if (!m) { jsonOut(res, 403, { error: 'token' }); return true; }
    if (!body || !body.packet || body.packet.kind !== 'request') { jsonOut(res, 400, { error: 'не пакет раунда' }); return true; }
    m.roundSeq += 1;
    m.rounds.push({ seq: m.roundSeq, packet: body.packet, status: 'pending', receivedAt: now() });
    touch(m);
    jsonOut(res, 200, { ok: true, round: body.packet.round || null, event_seq: m.eventSeq });
    return true;
  }

  /* События ИИ для окна (опрос каждые 3 с) с версией страницы: окно само перезагрузится на свежую сборку. */
  if (req.method === 'GET' && pathname === '/api/events') {
    if (!m) { jsonOut(res, 403, { error: 'token' }); return true; }
    const after = Number(query.get('after') || 0);
    const events = m.events.filter((e) => e.seq > after).map((e) => ({ seq: e.seq, packet: e.packet }));
    jsonOut(res, 200, { events, lastSeq: m.eventSeq, ver: PAGE_VER });
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/heartbeat') {
    if (!m) { jsonOut(res, 403, { error: 'token' }); return true; }
    m.lastHeartbeat = now();
    m.leftAt = 0;
    jsonOut(res, 200, { ok: true });
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/leave') {
    if (m && !m.closedAt) { m.leftAt = now(); touch(m); }
    jsonOut(res, 200, { ok: true });
    return true;
  }

  /* Официальное закрытие совещания из интерфейса. */
  if (req.method === 'POST' && pathname === '/api/close') {
    if (!m) { jsonOut(res, 403, { error: 'token' }); return true; }
    m.closedAt = m.closedAt || now();
    m.closeKind = m.closeKind || 'window';
    touch(m);
    jsonOut(res, 200, { ok: true });
    return true;
  }

  return false;
}

async function handleAgent(req, res, pathname, query, body) {
  if (!pathname.startsWith('/api/agent/')) { return false; }
  if (!isAgent(req)) { jsonOut(res, 403, { error: 'agent key' }); return true; }

  /* Сводка всех совещаний моста — для циклов дежурства оператора. */
  if (req.method === 'GET' && pathname === '/api/agent/meetings') {
    jsonOut(res, 200, { meetings: meetingSummaries() });
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/agent/status') {
    const picked = pickMeeting(query, body);
    if (picked.error && query.get('token')) { jsonOut(res, 404, { error: picked.error }); return true; }
    jsonOut(res, 200, picked.m ? publicStatus(picked.m) : emptyStatus());
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/agent/rounds') {
    const picked = pickMeeting(query, body);
    if (picked.error) { jsonOut(res, 404, { error: picked.error }); return true; }
    const m = picked.m;
    const pending = m.rounds.filter((r) => r.status === 'pending');
    if (query.get('mark') === 'routed') { pending.forEach((r) => { r.status = 'routed'; }); touch(m); }
    jsonOut(res, 200, { rounds: m.rounds.map((r) => ({ seq: r.seq, status: r.status, received_at: r.receivedAt, packet: r.packet })) });
    return true;
  }

  /* Ответ агента: пакет событий контракта meeting-packet. */
  if (req.method === 'POST' && pathname === '/api/agent/events') {
    const picked = pickMeeting(query, body);
    if (picked.error) { jsonOut(res, 404, { error: picked.error }); return true; }
    const m = picked.m;
    if (!body || !body.packet || !Array.isArray(body.packet.events)) { jsonOut(res, 400, { error: 'нет packet.events' }); return true; }
    body.packet.events.forEach((ev) => { adoptFiles(m, ev); });
    m.eventSeq += 1;
    m.events.push({ seq: m.eventSeq, packet: body.packet, createdAt: now() });
    touch(m);
    jsonOut(res, 200, { ok: true, seq: m.eventSeq, token: m.token });
    return true;
  }

  /* Запуск совещания: новый слот; токен указывает слот и сохраняет закладку. */
  if (req.method === 'POST' && pathname === '/api/agent/launch') {
    if (!body || !body.launch || body.launch.kind !== 'launch') { jsonOut(res, 400, { error: 'нет launch' }); return true; }
    const token = /^[A-Za-z0-9_-]{6,64}$/.test(String(body.token || '')) ? String(body.token) : freshToken();
    const dup = findDuplicateId(body.launch.meeting && body.launch.meeting.id, meetings.has(token) ? token : null);
    if (dup) {
      jsonOut(res, 409, {
        error: 'совещание ' + (body.launch.meeting ? body.launch.meeting.id : '') +
               ' уже идёт на мосту (' + (dup.launch.project ? dup.launch.project.name : '') + ') — токен ' + dup.token,
        token: dup.token
      });
      return true;
    }
    const m = slotFor(token);
    m.token = token;
    m.launch = body.launch;
    m.state = body.state && body.state.schema ? body.state : null;
    /* Токен закрепляется в правде (state.token): ссылка /m/{токен} и закладки переживают перезапуски. */
    if (m.state && typeof m.state === 'object') { m.state.token = m.token; }
    m.stateLastEvent = Number(body.stateLastEvent) || 0;
    m.rounds = []; m.events = []; m.roundSeq = 0; m.eventSeq = 0; m.stateVersion = 0;
    m.lastHeartbeat = 0; m.lastSeen = 0; m.leftAt = 0; m.closedAt = 0; m.closeKind = '';
    m.createdBy = 'agent';
    m.createdAt = now();
    touch(m);
    jsonOut(res, 200, { ok: true, token: m.token, url: '/#t=' + m.token, status: publicStatus(m) });
    return true;
  }

  /* Восстановление после разрыва: вернуть правду и очередь на свежий сервер.
   * Восстанавливает ТОЛЬКО свой слот — другие совещания не трогаются. */
  if (req.method === 'POST' && pathname === '/api/agent/restore') {
    if (!body || !body.launch) { jsonOut(res, 400, { error: 'нет launch' }); return true; }
    const token = /^[A-Za-z0-9_-]{6,64}$/.test(String(body.token || '')) ? String(body.token) : freshToken();
    const dup = findDuplicateId(body.launch.meeting && body.launch.meeting.id, meetings.has(token) ? token : null);
    if (dup) {
      jsonOut(res, 409, {
        error: 'совещание ' + (body.launch.meeting ? body.launch.meeting.id : '') +
               ' уже идёт на мосту (' + (dup.launch.project ? dup.launch.project.name : '') + ') — токен ' + dup.token,
        token: dup.token
      });
      return true;
    }
    const m = slotFor(token);
    m.token = token;
    m.launch = body.launch;
    m.state = body.state && body.state.schema ? body.state : null;
    m.stateLastEvent = Number(body.stateLastEvent) || 0;
    /* seq из восстановленного пакета приводится к конечному числу: NaN в фильтре событий молча гасил бы все ответы. */
    const seqOf = (v) => { const n = Number(v && v.seq); return Number.isFinite(n) ? n : 0; };
    m.rounds = Array.isArray(body.rounds) ? body.rounds.map((r) => (r && typeof r === 'object' ? { ...r, seq: seqOf(r) } : r)) : [];
    m.events = Array.isArray(body.events) ? body.events.map((e) => (e && typeof e === 'object' ? { ...e, seq: seqOf(e) } : e)) : [];
    m.roundSeq = m.rounds.reduce((mx, r) => Math.max(mx, seqOf(r)), 0);
    m.eventSeq = m.events.reduce((mx, e) => Math.max(mx, seqOf(e)), 0);
    m.stateVersion = body.state ? 1 : 0;
    m.files.clear(); m.fileSeq = 0;
    if (Array.isArray(body.files)) {
      body.files.forEach((f) => addFile(m, { id: f && f.id, name: f && f.name, mime: f && f.mime, data: f && f.data, from: f && f.from }));
    }
    if (m.state) { if (!Array.isArray(m.state.files)) { m.state.files = []; } }
    /* Токен закрепляется в правде (state.token): восстановленное окно синхронизирует его обратно. */
    if (m.state && typeof m.state === 'object') { m.state.token = m.token; }
    m.closedAt = 0; m.closeKind = ''; m.lastHeartbeat = 0; m.lastSeen = 0; m.leftAt = 0;
    m.createdBy = 'agent';
    m.createdAt = now();
    touch(m);
    jsonOut(res, 200, { ok: true, token: m.token, url: '/#t=' + m.token, status: publicStatus(m) });
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/agent/state') {
    const picked = pickMeeting(query, body);
    if (picked.error) { jsonOut(res, 404, { error: picked.error }); return true; }
    const m = picked.m;
    jsonOut(res, 200, {
      status: publicStatus(m),
      launch: m.launch,
      state: m.state,
      stateLastEvent: m.stateLastEvent,
      rounds: m.rounds,
      events: m.events,
      files: listFiles(m)
    });
    return true;
  }

  /* Список файлов совещания и скачивание файла агентом. */
  if (req.method === 'GET' && pathname === '/api/agent/files') {
    const picked = pickMeeting(query, body);
    if (picked.error) { jsonOut(res, 404, { error: picked.error }); return true; }
    jsonOut(res, 200, { files: listFiles(picked.m) });
    return true;
  }
  const agentFile = pathname.match(/^\/api\/agent\/files\/([A-Za-z0-9_-]+)$/);
  if (req.method === 'GET' && agentFile) {
    const picked = pickMeeting(query, body);
    if (picked.error) { jsonOut(res, 404, { error: picked.error }); return true; }
    const f = picked.m.files.get(agentFile[1]);
    if (!f) { jsonOut(res, 404, { error: 'файл не найден' }); return true; }
    sendFile(res, f);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/agent/close') {
    const picked = pickMeeting(query, body);
    if (picked.error) { jsonOut(res, 404, { error: picked.error }); return true; }
    const m = picked.m;
    m.closedAt = m.closedAt || now();
    m.closeKind = m.closeKind || 'agent';
    touch(m);
    jsonOut(res, 200, publicStatus(m));
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/agent/reset') {
    const t = String((body && body.token) || query.get('token') || '');
    if (t) {
      if (!meetings.delete(t)) { jsonOut(res, 404, { error: 'совещание не найдено по токену' }); return true; }
    } else {
      meetings.clear();
    }
    jsonOut(res, 200, { ok: true, meetings: meetings.size });
    return true;
  }

  jsonOut(res, 404, { error: 'неизвестный агентский метод' });
  return true;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname;
  const query = url.searchParams;
  try {
    /* Агентские пути — первыми: тело запроса читается ровно один раз. */
    if (pathname.startsWith('/api/agent/')) {
      const body = req.method === 'POST' ? await readBody(req) : {};
      if (await handleAgent(req, res, pathname, query, body)) { return; }
      return;
    }
    if (await handleWindow(req, res, pathname, query)) { return; }
    if (pathname === '/healthz') { jsonOut(res, 200, { ok: true, meeting: meetings.size > 0, meetings: meetings.size, pid: process.pid, version: PAGE_VER }); return; }
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'not found' }));
  } catch (err) {
    jsonOut(res, 400, { error: String((err && err.message) || err) });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[meeting-bridge] слушаю http://${HOST}:${PORT} · совещаний на мосту: ${meetings.size} · агент-ключ: ${AGENT_KEY ? 'задан' : 'НЕТ (только окна)'}`);
});
