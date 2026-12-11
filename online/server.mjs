#!/usr/bin/env node
/*
 * Мост «Совещание» онлайн — сервер (слой 3, UI-TEAMs).
 * zai-template: v1
 * version: 1.5.0
 * updated: 2026-12-11
 * description: Один запущенный Node-процесс держит одно активное совещание: окна «Совещания»
 * пишут сюда пакеты раундов (POST /api/round) и файл правды (POST /api/sync), читают события ИИ
 * опросом (GET /api/events). Агент чата (ИИ) читает очередь раундов и отвечает событиями
 * контракта meeting-packet 1.2.0 через /api/agent/*. Совещание, созданное в самом окне без
 * ссылки-токена, регистрируется на мосту через POST /api/window/create — локальные совещания
 * не теряются. С 1.4.1 страница окна отдаётся и по обычному адресу /m/{токен} (без хэша #t=).
 * С 1.5.0 интерфейс публикуется на GitHub Pages, а мост остаётся на раннере: CORS разрешён,
 * чтобы окно с github.io ходило к серверу моста напрямую.
 * Никаких зависимостей: только node:http.
 */
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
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

/* ---------- Единственное активное совещание ---------- */
const M = {
  token: '',            // токен сессии окна (в ссылке #t=...)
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
      if (size > 3 * 1024 * 1024) { reject(new Error('body too large')); req.destroy(); return; }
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

function isAgent(req) { return !!AGENT_KEY && req.headers['x-agent-key'] === AGENT_KEY; }

function windowAuth(body, query) {
  const token = String((body && body.token) || query.get('token') || '');
  return !!M.token && token === M.token;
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
    M.token = randomBytes(12).toString('base64url');
    M.state = body.state && body.state.schema === 'zai-meeting-state/1' ? body.state : null;
    M.stateLastEvent = Number(body.lastEvent) || 0;
    M.rounds = []; M.events = []; M.roundSeq = 0; M.eventSeq = 0;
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

  if (req.method === 'GET' && pathname === '/api/agent/rounds') {
    const pending = M.rounds.filter((r) => r.status === 'pending');
    if (query.get('mark') === 'routed') { pending.forEach((r) => { r.status = 'routed'; }); touch(); }
    jsonOut(res, 200, { rounds: M.rounds.map((r) => ({ seq: r.seq, status: r.status, received_at: r.receivedAt, packet: r.packet })) });
    return true;
  }

  /* Ответ агента: пакет событий контракта meeting-packet. */
  if (req.method === 'POST' && pathname === '/api/agent/events') {
    if (!body || !body.packet || !Array.isArray(body.packet.events)) { jsonOut(res, 400, { error: 'нет packet.events' }); return true; }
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
    M.rounds = Array.isArray(body.rounds) ? body.rounds : [];
    M.events = Array.isArray(body.events) ? body.events : [];
    M.roundSeq = M.rounds.reduce((m, r) => Math.max(m, r.seq || 0), 0);
    M.eventSeq = M.events.reduce((m, e) => Math.max(m, e.seq || 0), 0);
    M.stateVersion = body.state ? 1 : 0;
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
      events: M.events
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
    jsonOut(res, 200, { ok: true });
    return true;
  }

  jsonOut(res, 404, { error: 'неизвестный агентский метод' });
  return true;
}

const server = http.createServer(async (req, res) => {
  /* GitHub Pages: окно лежит на github.io и ходит к мосту кросс-доменом — CORS обязателен. */
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-agent-key');
  res.setHeader('Access-Control-Max-Age', '600');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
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
    if (pathname === '/healthz') { jsonOut(res, 200, { ok: true, meeting: !!M.launch }); return; }
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'not found' }));
  } catch (err) {
    jsonOut(res, 400, { error: String((err && err.message) || err) });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[meeting-bridge] слушаю http://${HOST}:${PORT} · совещание: ${M.launch ? 'запущено' : 'не запущено'} · агент-ключ: ${AGENT_KEY ? 'задан' : 'НЕТ (только окна)'}`);
});
