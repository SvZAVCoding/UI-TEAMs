/* ========== 4. События ответного пакета ========== */
/* Обязательные поля событий — те же, что в .ai/contracts/meeting-packet.schema.json. */
const REQUIRED = {
  system: ['text'],
  project: ['project'],
  role_reply: ['role', 'text'],
  handoff: ['from', 'to', 'text'],
  dispute: ['question', 'positions', 'resolution'],
  agenda_proposal: ['items'],
  agenda_update: ['n', 'item_status'],
  decision: ['id', 'text', 'owner', 'decision_status'],
  task: ['id', 'title', 'owner', 'zone', 'acceptance'],
  task_update: ['id', 'task_status'],
  report: ['role', 'done', 'next', 'blockers'],
  hr_proposal: ['id', 'role', 'reason', 'source'],
  hr_result: ['id', 'hr_decision', 'role'],
  stage: ['stage'],
  queue: ['queue', 'role_status']
};
const STATUS_NAMES = { todo: 'к выполнению', in_progress: 'в работе', review: 'на проверке', done: 'готово', blocked: 'заблокирована' };
const ITEM_STATUS_NAMES = { open: 'открыт', closed: 'закрыт', deferred: 'перенесён' };
let skipPlayback = false;
let newKey = null;

function normalizeRole(value) {
  /* Допускает слаг строкой или объект {slug, layer}; неоднозначный слаг (qa-engineer, release-manager) — слой 2. */
  let slug = null;
  let layer = null;
  if (typeof value === 'string') { slug = value; }
  else if (value && typeof value === 'object') { slug = value.slug; layer = Number(value.layer); }
  if (!slug || typeof slug !== 'string') { return null; }
  if (layer !== 1 && layer !== 2) { layer = L1[slug] && !L2[slug] ? 1 : 2; }
  return { slug: slug, layer: layer };
}

function pushLog(item) {
  item.ts = item.ts || Date.now();
  if (item.round == null) { item.round = state.round; }
  state.log.push(item);
  const box = $('transcript');
  const emptyBox = box.querySelector('.empty');
  if (emptyBox) { emptyBox.remove(); }
  box.appendChild(logNode(item));
  /* v1.9.8: активный поиск распространяется на свежие узлы — фильтр без перерисовки. */
  if (searchQuery) { applySearchFilter(); }
  /* v1.9.8: свёрнутая вкладка копит непрочитанные — счётчик уходит в заголовок вкладки. */
  if (document.hidden) { unread += 1; renderTop(); }
  scrollTranscript();
}

function scrollTranscript(force) {
  const box = $('transcript');
  const near = box.scrollHeight - box.scrollTop - box.clientHeight < 180;
  if (near || force) {
    box.scrollTop = box.scrollHeight;
    missed = 0;
  } else {
    /* v1.9.8: стенограмма прокручена вверх — реплика пришла «мимо глаз», считаем для кнопки. */
    missed += 1;
  }
  updateNewMsgs();
}

function setAwaiting(value) {
  state.awaiting = value;
}

function applyProject(project) {
  if (!project || typeof project !== 'object') { return; }
  if (project.id) { state.project.id = project.id; }
  if (project.name) { state.project.name = String(project.name); }
  if (typeof project.new === 'boolean') { state.project.new = project.new; }
  if (project.profile) { state.project.profile = project.profile; }
  if (project.lifecycle_stage) { state.project.lifecycle_stage = project.lifecycle_stage; }
  pushLog({ kind: 'system', text: 'Проект: ' + state.project.name + (state.project.id ? ' (' + state.project.id + ')' : '') + ', профиль ' + state.project.profile + ', стадия ' + state.project.lifecycle_stage });
}

function applyEvent(ev) {
  const type = ev && ev.type;
  const need = REQUIRED[type];
  if (!need) {
    pushLog({ kind: 'note', text: 'Событие пропущено: неизвестный тип «' + String(type) + '»' });
    return;
  }
  const missing = need.filter(function (f) { return ev[f] == null || ev[f] === ''; });
  if (missing.length) {
    pushLog({ kind: 'note', text: 'Событие «' + type + '» пропущено: нет полей ' + missing.join(', ') });
    return;
  }
  const evFiles = Array.isArray(ev.files) ? ev.files.map(rememberFile).filter(Boolean) : [];
  if (type === 'system') {
    pushLog({ kind: 'system', text: String(ev.text), files: evFiles });
  } else if (type === 'project') {
    applyProject(ev.project);
  } else if (type === 'role_reply') {
    const role = normalizeRole(ev.role);
    const b = ev.blocks || {};
    const text = String(ev.text || '');
    pushLog({ kind: 'role_reply', role: role, text: text, blocks: b.status || b.fact || b.task || b.request ? b : null, status_light: ev.status_light || null, files: evFiles });
    state.transcript.push({ actor: keyOf(role), text: text || [b.status, b.fact, b.task, b.request].filter(Boolean).join(' · '), files: evFiles.map(function (f) { return f.name; }) });
  } else if (type === 'report') {
    const role = normalizeRole(ev.role);
    pushLog({ kind: 'report', role: role, done: String(ev.done), next: String(ev.next), blockers: String(ev.blockers), files: evFiles });
    state.transcript.push({ actor: keyOf(role), text: 'отчёт: сделано: ' + ev.done + '; далее: ' + ev.next + '; блокеры: ' + ev.blockers, files: evFiles.map(function (f) { return f.name; }) });
  } else if (type === 'agenda_proposal') {
    state.agenda = {
      status: 'proposed',
      items: (ev.items || []).map(function (it, i) {
        return {
          n: it.n || i + 1,
          text: String(it.text || ''),
          roles: (it.roles || []).map(normalizeRole).filter(Boolean),
          status: it.status || 'open'
        };
      })
    };
    setAwaiting('approve_agenda');
    pushLog({ kind: 'agenda', text: 'Продюсер предложил повестку: ' + state.agenda.items.length + ' ' + plural(state.agenda.items.length, 'пункт', 'пункта', 'пунктов') + '. Проверьте на панели «Повестка» и утвердите.' });
  } else if (type === 'agenda_update') {
    const item = state.agenda.items.find(function (it) { return it.n === Number(ev.n); });
    if (item) {
      item.status = ev.item_status;
      pushLog({ kind: 'system', text: 'Пункт ' + item.n + ' — ' + (ITEM_STATUS_NAMES[item.status] || item.status) });
    }
  } else if (type === 'decision') {
    const decision = {
      id: String(ev.id), text: String(ev.text), owner: normalizeRole(ev.owner),
      due: ev.due || null, status: ev.decision_status
    };
    const existing = state.decisions.find(function (d) { return d.id === decision.id; });
    if (existing) { Object.assign(existing, decision); } else { state.decisions.push(decision); }
    if (decision.status === 'proposed') { setAwaiting('approve_decision'); }
    pushLog({ kind: 'decision', id: decision.id, text: decision.text, owner: decision.owner, due: decision.due, status: decision.status });
  } else if (type === 'task') {
    const task = {
      id: String(ev.id), title: String(ev.title), owner: normalizeRole(ev.owner), zone: String(ev.zone),
      acceptance: String(ev.acceptance), status: ev.task_status || 'todo',
      progress: typeof ev.progress === 'number' && ev.progress >= 0 ? Math.min(ev.progress, 100) : 0
    };
    const found = state.tasks.find(function (t) { return t.id === task.id; });
    if (found) { Object.assign(found, task); } else { state.tasks.push(task); }
    pushLog({ kind: 'task', task: task });
  } else if (type === 'task_update') {
    const task = state.tasks.find(function (t) { return t.id === String(ev.id); });
    if (task) {
      if (ev.task_status) { task.status = ev.task_status; }
      if (typeof ev.progress === 'number') { task.progress = ev.progress; }
      if (task.status === 'done') { task.progress = 100; }
      pushLog({ kind: 'task_update', task: task, note: ev.note ? String(ev.note) : '' });
    } else {
      pushLog({ kind: 'note', text: 'Обновление неизвестной задачи ' + String(ev.id) });
    }
  } else if (type === 'hr_proposal') {
    const role = normalizeRole(ev.role);
    const title = ev.title ? String(ev.title) : infoOf(role).title;
    const hr = { id: String(ev.id), role: role, title: title, zone: String(ev.zone || (L2[role.slug] ? L2[role.slug][1] : '')), reason: String(ev.reason), source: ev.source, status: 'proposed' };
    const found = state.hr.find(function (h) { return h.id === hr.id; });
    if (found) { Object.assign(found, hr); } else { state.hr.push(hr); }
    setAwaiting('approve_hr');
    pushLog({ kind: 'hr_proposal', hr: hr });
  } else if (type === 'hr_result') {
    const role = normalizeRole(ev.role);
    const hr = state.hr.find(function (h) { return h.id === String(ev.id); });
    if (hr) { hr.status = ev.hr_decision; }
    if (ev.hr_decision === 'approved') {
      if (!isSeated(keyOf(role))) {
        const seated = state.participants.find(function (p) { return keyOf(p) === keyOf(role); });
        if (seated) { seated.status = 'seated'; } else { state.participants.push({ slug: role.slug, layer: role.layer, status: 'seated', round: state.round }); }
        newKey = keyOf(role);
        setTimeout(function () { newKey = null; }, 1200);
      }
      pushLog({ kind: 'hr_result', id: String(ev.id), hr_decision: 'approved', role: role, academy_score: ev.academy_score == null ? '—' : ev.academy_score });
    } else {
      pushLog({ kind: 'hr_result', id: String(ev.id), hr_decision: 'declined', role: role });
    }
  } else if (type === 'dispute') {
    pushLog({
      kind: 'dispute', question: String(ev.question), resolution: ev.resolution,
      files: evFiles,
      positions: (ev.positions || []).map(function (pos) {
        return { role: normalizeRole(pos.role), fact: String(pos.fact || ''), proposal: String(pos.proposal || '') };
      })
    });
  } else if (type === 'stage') {
    if (stageIndex(ev.stage) >= 0) {
      state.stage = ev.stage;
      state.closed = ev.stage === 'closed' ? (state.closed || today()) : state.closed;
      pushLog({ kind: 'stage', stage: ev.stage });
    }
  } else if (type === 'queue') {
    /* Срез координатора потока: применяем очередь и статусы параллельной работы целиком. */
    const seen = {};
    (ev.queue || []).forEach(function (m) {
      const item = {
        id: String(m.id),
        from: m.from || { slug: 'human' },
        to: m.to || null,
        text: String(m.text || ''),
        added_round: m.added_round || state.round,
        status: m.status || 'pending'
      };
      seen[item.id] = true;
      const found = state.queue.find(function (q) { return q.id === item.id; });
      if (found) { Object.assign(found, item); } else { state.queue.push(item); }
    });
    (ev.role_status || []).forEach(function (rs) {
      const role = normalizeRole(rs.role);
      if (role) { state.roleStatus[keyOf(role)] = rs.status; }
    });
    pushLog({ kind: 'queue_note', text: 'Координатор потока: ' + (ev.coordinator_note || 'очередь обновлена') });
  } else if (type === 'handoff') {
    /* Раунд ролей (v1.9.0): роль передаёт задание другой роли через чат. Сообщение встаёт
       в очередь и образует следующий раунд — исполнитель отвечает в новом раунде, не в этом. */
    const from = normalizeRole(ev.from);
    const to = normalizeRole(ev.to);
    if (!from || !to) { pushLog({ kind: 'note', text: 'Передача задания пропущена: не распознаны роли.' }); return; }
    state.qid = (state.qid || 0) + 1;
    const item = {
      id: 'Q-' + state.qid,
      from: { slug: from.slug, layer: from.layer },
      to: { slug: to.slug, layer: to.layer },
      text: String(ev.text || ''),
      added_round: (state.round || 0) + 1,
      status: 'pending'
    };
    state.queue.push(item);
    if (state.roleStatus) { state.roleStatus[keyOf(from)] = 'replied'; }
    pushLog({ kind: 'handoff', from: from, to: to, text: item.text, id: item.id });
    state.transcript.push({ actor: keyOf(from), text: item.text, to: keyOf(to) });
  }
}

function validateResponse(packet) {
  const errors = [];
  if (!packet || typeof packet !== 'object' || Array.isArray(packet)) { return ['Пакет должен быть JSON-объектом.']; }
  if (packet.kind !== 'response') { errors.push('Это не ответный пакет: kind = "' + String(packet.kind) + '", ожидалось "response".'); }
  if (packet.contract && packet.contract !== CONTRACT) { errors.push('Неизвестный контракт "' + String(packet.contract) + '", ожидался ' + CONTRACT + '.'); }
  if (!Array.isArray(packet.events) || !packet.events.length) { errors.push('В пакете нет массива events — нечего применять.'); return errors; }
  if (packet.awaiting && ['message', 'approve_agenda', 'approve_hr', 'approve_decision', 'sign_close', 'none'].indexOf(packet.awaiting) < 0) {
    errors.push('Неизвестное значение awaiting: "' + String(packet.awaiting) + '".');
  }
  packet.events.forEach(function (ev, i) {
    const need = REQUIRED[ev && ev.type];
    if (!need) { errors.push('Событие ' + (i + 1) + ': неизвестный тип "' + String(ev && ev.type) + '".'); return; }
    const missing = need.filter(function (f) { return ev[f] == null || ev[f] === ''; });
    if (missing.length) { errors.push('Событие ' + (i + 1) + ' («' + ev.type + '»): нет полей ' + missing.join(', ') + '.'); }
  });
  return errors.slice(0, 4);
}

function parsePacket(text) {
  const raw = String(text || '').trim();
  if (!raw) { return { error: 'Поле пустое: вставьте пакет ответа ИИ.' }; }
  const candidates = [raw];
  const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) { candidates.push(fence[1]); }
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start >= 0 && end > start) { candidates.push(raw.slice(start, end + 1)); }
  for (let i = 0; i < candidates.length; i += 1) {
    try { return { packet: JSON.parse(candidates[i]) }; } catch (err) { /* пробуем следующий вариант */ }
  }
  return { error: 'Не удалось разобрать пакет: это не JSON. Вставьте ответ ИИ целиком, без изменений.' };
}

function playEvents(events, done) {
  playing = true;
  skipPlayback = false;
  renderComposer();
  renderBridgeBar();
  const fast = reduceMotion();
  const typing = el('<div class="ev"><div class="typing"><i></i><i></i><i></i><span></span></div></div>');
  let i = 0;
  function finish() {
    typing.remove();
    setSpeaking(null);
    playing = false;
    save();
    renderAll();
    scrollTranscript(true);
    if (done) { done(); }
  }
  function next() {
    if (i >= events.length) { finish(); return; }
    const ev = events[i];
    i += 1;
    const speech = ev && (ev.type === 'role_reply' || ev.type === 'report');
    if (speech && !fast && !skipPlayback) {
      const role = normalizeRole(ev.role);
      typing.querySelector('span').textContent = infoOf(role).title + (ev.type === 'report' ? ' готовит отчёт…' : ' печатает…');
      $('transcript').appendChild(typing);
      scrollTranscript(true);
      setSpeaking(keyOf(role));
      /* Статус параллельной работы: роль формирует ответ — точка в зале пульсирует. */
      state.roleStatus[keyOf(role)] = 'thinking';
      renderHall();
      setTimeout(function () {
        typing.remove();
        applyEvent(ev);
        state.roleStatus[keyOf(role)] = 'replied';
        renderHall();
        renderPanel();
        setTimeout(next, skipPlayback ? 0 : 240);
      }, 560);
    } else {
      applyEvent(ev);
      renderHall();
      renderPanel();
      setTimeout(next, fast || skipPlayback ? 0 : 160);
    }
  }
  next();
}

