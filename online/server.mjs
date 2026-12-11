#!/usr/bin/env node
/*
 * Мост «Совещание» онлайн — сервер (слой 3, UI-TEAMs).
 * zai-template: v1
 * version: 1.7.0
 * updated: 2026-12-11
 * description: Один запущенный Node-процесс держит одно активное совещание: окна «Совещания»
 * пишут сюда пакеты раундов (POST /api/round) и файл правды (POST /api/sync), читают события ИИ
 * опросом (GET /api/events). Агент чата (ИИ) читает очередь раундов и отвечает событиями
 * контракта meeting-packet 1.3.0 через /api/agent/*. Совещание, созданное в самом окне без
 * ссылки-токена, регистрируется на мосту через POST /api/window/create — локальные совещания
 * не теряются. С 1.4.1 страница окна отдаётся и по обычному адресу /m/{токен} (без хэша #t=).
 * С 1.5.1 отдельный GitHub Pages выключен: интерфейс отдаёт сервер моста, основной вход — панель Preview
 * песочницы (тот же origin, без CORS); раннер с Node LTS остаётся запасным входом.
 * С 1.6.0 — публичный минимум (репозиторий public, Actions бесплатные), передача файлов: человек
 * прикрепляет файлы к сообщению (POST /api/files), агент читает их (/api/agent/files/{id})
 * и присылает файлы от ролей в событиях (event.files); файлы хранятся в памяти моста
 * и попадают в правду совещания (sync-truth → files/).
 * Аудит 1.6.1: сравнение секретов по времени-константной функции, X-Content-Type-Options: nosniff
 * на скачивании файлов, лимит тела 36 МБ (вмещает restore с полными 25 МБ вложений в base64),
 * номера seq в restore приводятся к конечным числам.
 * С 1.7.0: GET /api/active — публичный статус активного совещания (проект + токен) для
 * стартового экрана («открыть в новой вкладке» не теряет совещание); POST /api/window/create
 * принимает токен прошлой сессии и переиспользует его — ссылка /m/{токен} живёт и после перезагрузки.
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

let PAGE = '';
try {
  PAGE = readFileSync(join(HERE, 'meeting.html'), 'utf8');
} catch (err) {
  PAGE = '<!doctype html><meta charset="utf-8"><title>Мост «Совещание»</title>' +
    '<p style="font:15px/1.5 system-ui;padding:24px">Файл meeting.html не найден рядом с server.mjs.</p>';
}

/* ---------- Передача файлов ---------- */
const FILE_MAX_BYTES = 5 * 1024 * 1024;      // 5 МБ на файл
const FILE_MAX_TOTAL = 25 * 1024 * 1024;    // 25 МБ на совещание
const files = new Map();                     // id -> {id, name, mime, size, data, from, createdAt}
let fileSeq = 0;

function sanitizeFileName(name) {
  let value = String(name || '').replace(/\\/g, '/').split('/').pop() || '';
  value = value.replace(/[\u0000-\u001f\u007f"']/g, '').trim().slice(0, 120);
  return value || 'file';
}

function fileRef(f) {
  return { id: f.id, name: f.name, mime: f.mime, size: f.size, from: f.from, created_at: f.createdAt };
}

function listFiles() {
  return Array.from(files.values()).map(fileRef);
}

function addFile(input) {
  const name = sanitizeFileName(input && input.name);
  const mime = String((input && input.mime) || 'application/octet-stream').replace(/[^A-Za-z0-9.+-/]/g, '').slice(0, 100) || 'application/octet-stream';
  let data = String((input && input.data) || '').replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
  if (!data || !/^[A-Za-z0-9+/]*={0,2}$/.test(data)) { throw new Error('файл: данные должны быть base64'); }
  const buf = Buffer.from(data, 'base64');
  if (!buf.length) { throw new Error('файл: пустой'); }
  if (buf.length > FILE_MAX_BYTES) { throw new Error('файл больше 5 МБ'); }
  let total = 0;
  files.forEach((f) => { total += f.size; });
  if (total + buf.length > FILE_MAX_TOTAL) { throw new Error('файлы совещания больше 25 МБ'); }
  fileSeq += 1;
  const id = input && typeof input.id === 'string' && /^F-[A-Za-z0-9-]{2,40}$/.test(input.id)
    ? input.id
    : 'F-' + String(fileSeq).padStart(4, '0') + '-' + randomBytes(3).toString('hex');
  if (files.has(id)) { throw new Error('файл ' + id + ' уже есть на мосту'); }
  const f = {
    id,
    name, mime, size: buf.length, data,
    from: input && input.from === 'role' ? 'role' : 'human',
    createdAt: now()
  };
  files.set(f.id, f);
  return f;
}

/* Извлекает inline-файлы из события/пакета и заменяет их ссылками (без данных).
 * Пакет хранится в памяти без base64 — данные живут в file store. */
function adoptFiles(value) {
  if (!value || !Array.isArray(value.files)) { return value; }
  value.files = value.files.map((f) => {
    if (f && f.id && !f.data) {
      const existing = files.get(String(f.id));
      if (!existing) { throw new Error('файл ' + String(f.id) + ' не найден на мосту'); }
      return fileRef(existing);
    }
    return fileRef(addFile({ name: f && f.name, mime: f && f.mime, data: f && f.data, from: (f && f.from) || 'role' }));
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

/* ---------- Единственное активное совещание ---------- */
const M = {
  token: '',            // токен сессии окна (в ссылке /m/{токен})
  launch: null,         // пакет запуска (kind: launch)
  state: null,          // файл правды: zai-meeting-state/1, последний присланный окном
  stateLastEvent: 0,   // номер события, уже вошедшего в файл правды
  stateVersion: 0,      // сколько раз окно присылало правду
  rounds: [],           // пакеты раундов от окна: {seq, packet, status: pending|routed, receivedAt}
  events: [],           // ответные пакеты от агента: {seq, packet, createdAt}
  roundSeq: 0,
  eventSeq: 0,
  lastHeartbeat: 0,     // окно живо (heartbeat каждые 10 с)
  lastSeen: 0,          // любой запрос окна
  leftAt: 0,           // окно закрыли (pagehide beacon)
  closedAt: 0,         // официальное закрытие совещания
  closeKind: '',       // window | agent
  createdBy: '',       // agent | window — кто запустил совещание на мосту
  createdAt: 0,
  updatedAt: 0
};

const now = () => Date.now();
const touch = () => { M.updatedAt = now(); };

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

function windowAuth(body, query) {
  const token = String((body && body.token) || query.get('token') || '');
  return !!M.token && sameSecret(token, M.token);
}

function publicStatus() {
  const age = M.lastHeartbeat ? now() - M.lastHeartbeat : null;
  return {
    open: !!M.launch,
    token: M.token,
    meeting_id: M.launch && M.launch.meeting ? M.launch.meeting.id : null,
    project: M.launch && M.launch.project ? M.launch.project.name : null,
    stage: M.state && M.state.stage ? M.state.stage : null,
    round: M.state && M.state.round ? M.state.round : 0,
    pending_rounds: M.rounds.filter((r) => r.status === 'pending').length,
    rounds_total: M.rounds.length,
    events_total: M.events.length,
    files_total: files.size,
    state_version: M.stateVersion,
    state_updated_at: M.state ? M.state.updated || 0 : 0,
    heartbeat_age_ms: age,
    left_ago_ms: M.leftAt ? now() - M.leftAt : null,
    last_seen_ago_ms: M.lastSeen ? now() - M.lastSeen : null,
    closed_at: M.closedAt,
    close_kind: M.closeKind,
    created_by: M.createdBy,
    created_at: M.createdAt,
    updated_at: M.updatedAt
  };
}

async function handleWindow(req, res, pathname, query) {
  const body = (req.method === 'POST') ? await readBody(req) : {};
  M.lastSeen = now();

  if (req.method === 'GET' && pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(PAGE);
    return true;
  }

  /* Публичный статус активного совещания для стартового экрана: «открыть в новой вкладке»
   * без ссылки-токена показывает карту «Продолжить активное совещание» и ведёт на /m/{токен}. */
  if (req.method === 'GET' && pathname === '/api/active') {
    jsonOut(res, 200, {
      open: !!M.launch && !M.closedAt,
      token: M.launch && !M.closedAt ? M.token : '',
      meeting_id: M.launch && M.launch.meeting ? M.launch.meeting.id : null,
      project: M.launch && M.launch.project ? M.launch.project.name : null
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
    if (!windowAuth(body, query)) { jsonOut(res, 404, { error: 'нет активного совещания по этому токену' }); return true; }
    jsonOut(res, 200, { launch: M.launch, state: M.state, stateLastEvent: M.stateLastEvent });
    return true;
  }

  /* Файл человека: прикреплён к сообщению. Данные — base64, лимит 5 МБ. */
  if (req.method === 'POST' && pathname === '/api/files') {
    if (!windowAuth(body, query)) { jsonOut(res, 403, { error: 'token' }); return true; }
    const f = addFile({ name: body.name, mime: body.mime, data: body.data, from: 'human' });
    jsonOut(res, 200, { ok: true, file: fileRef(f) });
    return true;
  }

  /* Скачивание файла: только по токену совещания. */
  const fileMatch = pathname.match(/^\/api\/files\/([A-Za-z0-9_-]+)$/);
  if (req.method === 'GET' && fileMatch) {
    if (!windowAuth({}, query)) { jsonOut(res, 403, { error: 'token' }); return true; }
    const f = files.get(fileMatch[1]);
    if (!f) { jsonOut(res, 404, { error: 'файл не найден' }); return true; }
    sendFile(res, f);
    return true;
  }

  /* Совещание, созданное в самом окне (без ссылки-токена), регистрируется на мосту:
   * окно получает токен и дальше работает как онлайн-сессия — раунды и правда идут на сервер,
   * ИИ-оператор видит совещание. Живое совещание (свежий heartbeat другого окна) не подменяем. */
  if (req.method === 'POST' && pathname === '/api/window/create') {
    const l = body && body.launch;
    if (!l || l.kind !== 'launch' || !l.meeting || !l.meeting.id || !l.project || !l.project.name ||
        !Array.isArray(l.participants) || !l.participants.length) {
      jsonOut(res, 400, { error: 'launch неполный: нужны meeting.id, project.name и участники' });
      return true;
    }
    if (M.launch && !M.closedAt && M.lastHeartbeat && (now() - M.lastHeartbeat) < 90000) {
      jsonOut(res, 409, {
        error: 'на мосту уже идёт совещание ' + (M.launch.meeting ? M.launch.meeting.id : '') +
               ' (' + (M.launch.project ? M.launch.project.name : '') + ') — откройте его по ссылке-токену'
      });
      return true;
    }
    M.launch = l;
    /* Окно может передать токен прошлой сессии: тогда переиспользуем его — ссылка /m/{токен}
     * остаётся живой после перезагрузки, ответы ИИ не теряются между сессиями. */
    const resumeToken = String(body.token || '');
    M.token = /^[A-Za-z0-9_-]{6,64}$/.test(resumeToken) ? resumeToken : randomBytes(12).toString('base64url');
    M.state = body.state && body.state.schema === 'zai-meeting-state/1' ? body.state : null;
    M.stateLastEvent = Number(body.lastEvent) || 0;
    M.rounds = []; M.events = []; M.roundSeq = 0; M.eventSeq = 0;
    files.clear(); fileSeq = 0;
    M.stateVersion = M.state ? 1 : 0;
    M.lastHeartbeat = 0; M.lastSeen = now(); M.leftAt = 0; M.closedAt = 0; M.closeKind = '';
    M.createdBy = 'window';
    M.createdAt = now(); M.updatedAt = now();
    jsonOut(res, 200, { ok: true, token: M.token, url: '/#t=' + M.token, status: publicStatus() });
    return true;
  }

  /* Файл правды: окно отправляет состояние после каждого сохранения. */
  if (req.method === 'POST' && pathname === '/api/sync') {
    if (!windowAuth(body, query)) { jsonOut(res, 403, { error: 'token' }); return true; }
    if (body && body.state && typeof body.state === 'object') {
      if (!Array.isArray(body.state.files)) { body.state.files = []; }
      M.state = body.state;
      M.stateLastEvent = Number(body.lastEvent) || 0;
      M.stateVersion += 1;
      touch();
    }
    jsonOut(res, 200, { ok: true, state_version: M.stateVersion });
    return true;
  }

  /* Пакет раунда от человека — в очередь к агенту. */
  if (req.method === 'POST' && pathname === '/api/round') {
    if (!windowAuth(body, query)) { jsonOut(res, 403, { error: 'token' }); return true; }
    if (!body || !body.packet || body.packet.kind !== 'request') { jsonOut(res, 400, { error: 'не пакет раунда' }); return true; }
    M.roundSeq += 1;
    M.rounds.push({ seq: M.roundSeq, packet: body.packet, status: 'pending', receivedAt: now() });
    touch();
    jsonOut(res, 200, { ok: true, round: body.packet.round || null, event_seq: M.eventSeq });
    return true;
  }

  /* События ИИ для окна (опрос каждые 3 с). */
  if (req.method === 'GET' && pathname === '/api/events') {
    if (!windowAuth({}, query)) { jsonOut(res, 403, { error: 'token' }); return true; }
    const after = Number(query.get('after') || 0);
    const events = M.events.filter((e) => e.seq > after).map((e) => ({ seq: e.seq, packet: e.packet }));
    jsonOut(res, 200, { events, lastSeq: M.eventSeq });
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/heartbeat') {
    if (!windowAuth(body, query)) { jsonOut(res, 403, { error: 'token' }); return true; }
    M.lastHeartbeat = now();
    M.leftAt = 0;
    jsonOut(res, 200, { ok: true });
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/leave') {
    if (windowAuth(body, query) && !M.closedAt) { M.leftAt = now(); touch(); }
    jsonOut(res, 200, { ok: true });
    return true;
  }

  /* Официальное закрытие совещания из интерфейса. */
  if (req.method === 'POST' && pathname === '/api/close') {
    if (!windowAuth(body, query)) { jsonOut(res, 403, { error: 'token' }); return true; }
    M.closedAt = M.closedAt || now();
    M.closeKind = M.closeKind || 'window';
    touch();
    jsonOut(res, 200, { ok: true });
    return true;
  }

  return false;
}

async function handleAgent(req, res, pathname, query, body) {
  if (!pathname.startsWith('/api/agent/')) { return false; }
  if (!isAgent(req)) { jsonOut(res, 403, { error: 'agent key' }); return true; }

  if (req.method === 'GET' && pathname === '/api/agent/status') {
    jsonOut(res, 200, publicStatus());
    return true;
  }

  /* Список файлов совещания и скачивание файла агентом. */
  if (req.method === 'GET' && pathname === '/api/agent/files') {
    jsonOut(res, 200, { files: listFiles() });
    return true;
  }
  const agentFile = pathname.match(/^\/api\/agent\/files\/([A-Za-z0-9_-]+)$/);
  if (req.method === 'GET' && agentFile) {
    const f = files.get(agentFile[1]);
    if (!f) { jsonOut(res, 404, { error: 'файл не найден' }); return true; }
    sendFile(res, f);
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/agent/rounds') {
    const pending = M.rounds.filter((r) => r.status === 'pending');
    if (query.get('mark') === 'routed') { pending.forEach((r) => { r.status = 'routed'; }); touch(); }
    jsonOut(res, 200, { rounds: M.rounds.map((r) => ({ seq: r.seq, status: r.status, received_at: r.receivedAt, packet: r.packet })) });
    return true;
  }

  /* Ответ агента: пакет событий контракта meeting-packet. */
  if (req.method === 'POST' && pathname === '/api/agent/events') {
    if (!body || !body.packet || !Array.isArray(body.packet.events)) { jsonOut(res, 400, { error: 'нет packet.events' }); return true; }
    body.packet.events.forEach(adoptFiles);
    M.eventSeq += 1;
    M.events.push({ seq: M.eventSeq, packet: body.packet, createdAt: now() });
    touch();
    jsonOut(res, 200, { ok: true, seq: M.eventSeq });
    return true;
  }

  /* Запуск совещания: создаёт сессию и токен для ссылки. */
  if (req.method === 'POST' && pathname === '/api/agent/launch') {
    if (!body || !body.launch || body.launch.kind !== 'launch') { jsonOut(res, 400, { error: 'нет launch' }); return true; }
    M.launch = body.launch;
    M.token = String(body.token || randomBytes(12).toString('base64url'));
    M.state = body.state && body.state.schema ? body.state : null;
    M.stateLastEvent = Number(body.stateLastEvent) || 0;
    M.rounds = []; M.events = []; M.roundSeq = 0; M.eventSeq = 0; M.stateVersion = 0;
    files.clear(); fileSeq = 0;
    M.lastHeartbeat = 0; M.lastSeen = 0; M.leftAt = 0; M.closedAt = 0; M.closeKind = '';
    M.createdBy = 'agent';
    M.createdAt = now(); M.updatedAt = now();
    jsonOut(res, 200, { ok: true, token: M.token, url: '/#t=' + M.token, status: publicStatus() });
    return true;
  }

  /* Восстановление после разрыва: вернуть правду и очередь на свежий сервер. */
  if (req.method === 'POST' && pathname === '/api/agent/restore') {
    if (!body || !body.launch) { jsonOut(res, 400, { error: 'нет launch' }); return true; }
    M.launch = body.launch;
    M.token = String(body.token || randomBytes(12).toString('base64url'));
    M.state = body.state && body.state.schema ? body.state : null;
    M.stateLastEvent = Number(body.stateLastEvent) || 0;
    /* seq из восстановленного пакета приводится к конечному числу: NaN в фильтре событий молча гасил бы все ответы. */
    const seqOf = (v) => { const n = Number(v && v.seq); return Number.isFinite(n) ? n : 0; };
    M.rounds = Array.isArray(body.rounds) ? body.rounds.map((r) => (r && typeof r === 'object' ? { ...r, seq: seqOf(r) } : r)) : [];
    M.events = Array.isArray(body.events) ? body.events.map((e) => (e && typeof e === 'object' ? { ...e, seq: seqOf(e) } : e)) : [];
    M.roundSeq = M.rounds.reduce((m, r) => Math.max(m, seqOf(r)), 0);
    M.eventSeq = M.events.reduce((m, e) => Math.max(m, seqOf(e)), 0);
    M.stateVersion = body.state ? 1 : 0;
    files.clear(); fileSeq = 0;
    if (Array.isArray(body.files)) {
      body.files.forEach((f) => addFile({ id: f && f.id, name: f && f.name, mime: f && f.mime, data: f && f.data, from: f && f.from }));
    }
    if (M.state) { if (!Array.isArray(M.state.files)) { M.state.files = []; } }
    M.closedAt = 0; M.closeKind = ''; M.lastHeartbeat = 0; M.lastSeen = 0; M.leftAt = 0;
    M.createdBy = 'agent';
    M.createdAt = now(); M.updatedAt = now();
    jsonOut(res, 200, { ok: true, token: M.token, url: '/#t=' + M.token, status: publicStatus() });
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/agent/state') {
    jsonOut(res, 200, {
      status: publicStatus(),
      launch: M.launch,
      state: M.state,
      stateLastEvent: M.stateLastEvent,
      rounds: M.rounds,
      events: M.events,
      files: listFiles()
    });
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/agent/close') {
    M.closedAt = M.closedAt || now();
    M.closeKind = M.closeKind || 'agent';
    touch();
    jsonOut(res, 200, publicStatus());
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/agent/reset') {
    Object.assign(M, {
      token: '', launch: null, state: null, stateLastEvent: 0, stateVersion: 0,
      rounds: [], events: [], roundSeq: 0, eventSeq: 0,
      lastHeartbeat: 0, lastSeen: 0, leftAt: 0, closedAt: 0, closeKind: '', createdBy: '', createdAt: 0, updatedAt: 0
    });
    files.clear(); fileSeq = 0;
    jsonOut(res, 200, { ok: true });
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
    if (pathname === '/healthz') { jsonOut(res, 200, { ok: true, meeting: !!M.launch, pid: process.pid, version: '1.7.0' }); return; }
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'not found' }));
  } catch (err) {
    jsonOut(res, 400, { error: String((err && err.message) || err) });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[meeting-bridge] слушаю http://${HOST}:${PORT} · совещание: ${M.launch ? 'запущено' : 'не запущено'} · агент-ключ: ${AGENT_KEY ? 'задан' : 'НЕТ (только окна)'}`);
});
