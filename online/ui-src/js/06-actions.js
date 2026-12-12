/* ========== 5. Действия человека и мост к ИИ ========== */
function defaultHint() {
  if (state.stage === 'closed') { return 'Совещание закрыто. Экспорт протокола — в меню.'; }
  if (state.awaiting === 'approve_agenda') { return 'Утвердите повестку на панели «Повестка» или исправьте пункты.'; }
  if (state.awaiting === 'approve_hr') { return 'Отдел кадров ждёт решения по кандидатам: подключить или отклонить.'; }
  if (state.awaiting === 'approve_decision') { return 'Есть решения, ждущие вашего утверждения.'; }
  if (state.awaiting === 'sign_close') { return 'Все пункты закрыты — подпишите закрытие совещания.'; }
  return 'Зал ждёт вашего сообщения.';
}

function actionLabel(action) {
  const hr = state.hr.find(function (h) { return h.id === action.ref; });
  const decision = state.decisions.find(function (d) { return d.id === action.ref; });
  if (action.type === 'approve_agenda') { return 'Вы утвердили повестку: ' + state.agenda.items.length + ' ' + plural(state.agenda.items.length, 'пункт', 'пункта', 'пунктов') + '.'; }
  if (action.type === 'approve_hr') { return 'Вы подключили роль «' + (hr ? hr.title : action.ref) + '» (' + action.ref + ').'; }
  if (action.type === 'decline_hr') { return 'Вы отклонили кандидата «' + (hr ? hr.title : action.ref) + '» (' + action.ref + ').'; }
  if (action.type === 'approve_decision') { return 'Вы утвердили решение ' + action.ref + '.'; }
  if (action.type === 'veto_decision') { return 'Вы наложили вето на решение ' + (decision ? '«' + decision.text + '»' : action.ref) + '.'; }
  if (action.type === 'close') { return 'Вы подписали закрытие совещания.'; }
  return '';
}

function prepareAction(action) {
  /* Что человек решил сам, без ИИ: утверждённая повестка, veto и утверждение решений. */
  if (action.type === 'approve_agenda') {
    state.agenda.items.forEach(function (it) {
      const missing = it.roles.some(function (r) { return !isSeated(keyOf(r)); });
      it.status = it.status === 'closed' ? 'closed' : (missing ? 'deferred' : 'open');
    });
    state.agenda.status = 'approved';
    action.agenda = agendaPacket();
  }
  if (action.type === 'approve_decision' || action.type === 'veto_decision') {
    const decision = state.decisions.find(function (d) { return d.id === action.ref; });
    if (decision) { decision.status = action.type === 'approve_decision' ? 'accepted' : 'vetoed'; }
  }
  if (action.type === 'close') { state.summary = String(action.text || '').trim(); }
  /* Кнопки на карточках решений и кандидатов зависят от текущего статуса — перерисовываем ход. */
  rebuildTranscript();
}

function agendaPacket() {
  return state.agenda.items.map(function (it) {
    return { n: it.n, text: it.text, status: it.status, roles: it.roles.map(function (r) { return { slug: r.slug, layer: r.layer }; }) };
  });
}

function buildRequest(action, queue) {
  const clean = function (r) { return { slug: r.slug, layer: r.layer }; };
  const fileShort = function (f) { return f ? { id: f.id, name: f.name, mime: f.mime, size: f.size } : null; };
  const shape = function (a) {
    const item = { type: a.type };
    if (a.type === 'message') {
      item.text = a.text;
      if (a.to && a.to !== 'all') { item.to = roleRef(a.to); }
      /* Раунд ролей (v1.9.0): переданное задание уходит с отправителем-ролью — ИИ отвечает как исполнитель. */
      if (a.from && a.from !== '0:human') { item.from = roleRef(a.from); }
      if (a.files && a.files.length) { item.files = a.files.map(fileShort).filter(Boolean); }
    }
    if (a.type === 'approve_agenda') { item.agenda = a.agenda; }
    if (a.type === 'approve_hr' || a.type === 'decline_hr' || a.type === 'approve_decision' || a.type === 'veto_decision') { item.ref = a.ref; }
    if (a.type === 'close') { item.text = a.text || ''; }
    return item;
  };
  const request = {
    contract: CONTRACT,
    version: VERSION,
    kind: 'request',
    meeting: { id: state.meeting.id, type: state.meeting.type },
    project: {
      id: state.project.id,
      name: state.project.name,
      new: state.project.new,
      profile: state.project.profile,
      lifecycle_stage: state.project.lifecycle_stage
    },
    stage: state.stage,
    round: state.round,
    awaiting: state.awaiting,
    participants: state.participants.map(function (p) { return { slug: p.slug, layer: p.layer, status: p.status === 'speaking' ? 'seated' : p.status }; }),
    agenda: agendaPacket(),
    decisions: state.decisions.map(function (d) {
      return { id: d.id, text: d.text, owner: clean(d.owner), due: d.due, status: d.status };
    }),
    tasks: state.tasks.map(function (t) {
      return { id: t.id, title: t.title, owner: clean(t.owner), zone: t.zone, acceptance: t.acceptance, status: t.status, progress: t.progress };
    }),
    transcript: state.transcript.slice(),
    queue: (state.queue || []).map(function (m) {
      const item = { id: m.id, from: m.from, text: m.text, status: m.status || 'pending' };
      if (m.to) { item.to = m.to; }
      if (m.added_round) { item.added_round = m.added_round; }
      if (m.files && m.files.length) { item.files = m.files.map(fileShort).filter(Boolean); }
      return item;
    }),
    files: (state.files || []).map(fileShort).filter(Boolean),
    action: shape(action)
  };
  /* Сообщения, отправленные в очереди во время прошлого раунда: ИИ отвечает на них вместе с action. */
  if (queue && queue.length) { request.queued_actions = queue.map(shape); }
  return request;
}

/* Очередь сообщений двусторонняя: писать можно всегда — и вам, и ролям. Пока роли отвечают или пакет раунда в полёте, сообщение встаёт в очередь. */
function queueAction(action) {
  const text = String(action.text || '').trim();
  if (!text && !(action.files && action.files.length)) { return; }
  state.qid = (state.qid || 0) + 1;
  const item = {
    id: 'Q-' + state.qid,
    from: { slug: 'human' },
    to: action.to && action.to !== 'all' ? roleRef(action.to) : null,
    text: text,
    added_round: (state.round || 0) + 1,
    status: 'pending'
  };
  if (action.files && action.files.length) { item.files = action.files.slice(); }
  state.queue.push(item);
  pushLog({ kind: 'human', text: text, to: action.to || 'all', queued: true, files: item.files || [] });
  save();
  renderAll();
  toast('Сообщение ' + item.id + ' в очереди: координатор потока передаст его ролям следующим раундом.');
}

/* После ответа ИИ очередь сама становится следующим раундом — человек ничего не пересылает вручную.
   С 1.9.0 очередь двусторонняя: передача задания между ролями (handoff) тоже образует раунд —
   исполнитель отвечает в новом раунде, а не в том, где задание дали. Цепочка раундов ролей
   без человека ограничена, чтобы зал не говорил сам с собой бесконечно. */
const ROLE_ROUND_LIMIT = 5;

function flushQueue() {
  const pending = pendingAll();
  if (!pending.length || state.stage === 'closed') { return false; }
  const last = pending[pending.length - 1];
  const fromRole = !!(last.from && last.from.slug !== 'human');
  if (fromRole && (state.roleChain || 0) >= ROLE_ROUND_LIMIT) {
    state.hint = 'Роли передавали задания по кругу — теперь слово за вами: напишите сообщение, и раунд продолжится.';
    renderHint();
    return false;
  }
  const action = { type: 'message', text: last.text, to: last.to ? keyOf(last.to) : 'all', files: last.files || [] };
  if (fromRole) { action.from = keyOf(last.from); }
  const earlier = pending.slice(0, -1).map(function (m) {
    const one = { type: 'message', text: m.text, to: m.to ? keyOf(m.to) : 'all', files: m.files || [] };
    if (m.from && m.from.slug !== 'human') { one.from = keyOf(m.from); }
    return one;
  });
  /* Ожидающие сообщения помечаются переданными: полный срез уйдёт в пакете раунда. */
  pending.forEach(function (m) { m.status = 'routed'; });
  state.round += 1;
  state.roleChain = fromRole ? (state.roleChain || 0) + 1 : 0;
  state.respDraft = '';
  if (state.mode === 'bridge') {
    state.pending = buildRequest(action, earlier);
    state.hint = 'Раунд ' + state.round + ' собран из очереди (' + pending.length + ' ' + plural(pending.length, 'сообщение', 'сообщения', 'сообщений') + '). Передайте пакет ИИ.';
    save();
    switchTab('bridge');
    renderAll();
    copyText(JSON.stringify(state.pending)).then(function (ok) {
      toast(ok ? 'Пакет раунда ' + state.round + ' из очереди скопирован — вставьте его в чат ИИ.' : 'Скопируйте пакет кнопкой «Скопировать пакет».', ok ? 'ok' : 'err');
    });
  } else if (state.mode === 'online') {
    state.pending = buildRequest(action, earlier);
    state.hint = 'Раунд ' + state.round + ' собран из очереди (' + pending.length + ' ' + plural(pending.length, 'сообщение', 'сообщения', 'сообщений') + ') и отправлен ролям.';
    save();
    renderAll();
    netSendRound(state.pending);
  } else {
    save();
    renderAll();
    demoRespond(action, earlier);
  }
  return true;
}

function humanAction(action) {
  if (!state || state.stage === 'closed') { return; }
  if (action.type === 'message' && !String(action.text || '').trim() && !(action.files && action.files.length)) { return; }
  if ((playing || state.pending) && action.type === 'message') { queueAction(action); return; }
  if (playing || state.pending) {
    /* Решения человека не теряем (v1.9.6, M-0010 Q-33): кнопка «Утвердить» во время
     * ответа зала молча пропадала. Решения применяются локально сразу (готовое
     * состояние уйдёт в следующем пакете — buildRequest несёт статусы решений),
     * уведомление встаёт в очередь и образует следующий раунд. */
    const DECISION_ACTIONS = ['approve_decision', 'veto_decision', 'approve_agenda', 'approve_hr', 'decline_hr'];
    if (DECISION_ACTIONS.indexOf(action.type) >= 0) {
      const label = actionLabel(action);
      prepareAction(action);
      save();
      renderAll();
      if (label) { queueAction({ type: 'message', text: label }); }
      toast('Принято: ' + label + ' Уйдёт ролям следующим раундом.');
      return;
    }
    return;
  }
  prepareAction(action);
  state.round += 1;
  state.roleChain = 0;   /* раунд человека разрывает цепочку раундов ролей (v1.9.0) */
  state.pending = null;
  state.respDraft = '';
  if (action.type === 'message') {
    const text = String(action.text).trim();
    pushLog({ kind: 'human', text: text, to: action.to || 'all', files: action.files || [] });
    state.transcript.push({ actor: 'human', text: text, files: (action.files || []).map(function (f) { return f.name; }).filter(Boolean) });
  } else {
    const label = actionLabel(action);
    pushLog({ kind: 'human_action', text: label });
    state.transcript.push({ actor: 'human', text: label });
  }
  /* Очередь, накопленная в тишине кнопкой «＋», уходит этим же раундом. */
  const earlier = [];
  pendingQueue().forEach(function (m) {
    m.status = 'routed';
    earlier.push({ type: 'message', text: m.text, to: m.to ? keyOf(m.to) : 'all', files: m.files || [] });
  });
  if (state.mode === 'bridge') {
    state.pending = buildRequest(action, earlier);
    state.hint = 'Пакет раунда ' + state.round + ' готов: передайте его в чат ИИ и вставьте ответный пакет.';
    save();
    switchTab('bridge');
    renderAll();
    copyText(JSON.stringify(state.pending)).then(function (ok) {
      toast(ok ? 'Пакет раунда ' + state.round + ' скопирован — вставьте его в чат ИИ.' : 'Скопируйте пакет кнопкой «Скопировать пакет».', ok ? 'ok' : 'err');
    });
  } else if (state.mode === 'online') {
    const packet = buildRequest(action, earlier);
    state.pending = packet;
    state.hint = 'Раунд ' + state.round + ' отправлен ролям: ответ появится в этом окне.';
    save();
    renderAll();
    netSendRound(packet);
  } else {
    save();
    renderAll();
    demoRespond(action, []);
  }
}

async function applyResponse(packet, silentRound) {
  const errors = validateResponse(packet);
  if (errors.length) { toast(errors[0], 'err'); return false; }
  if (packet.meeting_id && packet.meeting_id !== state.meeting.id) {
    /* Настоящий номер совещанию присваивает ИИ (v1.7.0 — и в онлайн-режиме): M-0000 — плейсхолдер окна. */
    const adopt = state.meeting.id === 'M-0000' && (state.mode === 'bridge' || state.mode === 'online');
    const text = adopt
      ? 'ИИ присвоил совещанию номер ' + packet.meeting_id + '. Принять этот номер?'
      : 'Пакет относится к совещанию ' + packet.meeting_id + ', открыто ' + state.meeting.id + '. Применить всё равно?';
    if (!(await confirmDialog(text))) { return false; }
    if (adopt) { adoptMeetingId(packet.meeting_id); }
  }
  if (!silentRound && typeof packet.round === 'number' && packet.round !== state.round) {
    const ok = await confirmDialog('Пакет относится к раунду ' + packet.round + ', текущий раунд — ' + state.round + '. Применить всё равно?');
    if (!ok) { return false; }
  }
  state.pending = null;
  state.respDraft = '';
  /* Исходная точка: после ответа зал ждёт сообщения; события пакета могут поднять более строгое ожидание. */
  state.awaiting = 'message';
  state.hint = '';
  playEvents(packet.events, function () {
    if (packet.stage && stageIndex(packet.stage) >= 0) { state.stage = packet.stage; }
    if (packet.awaiting) { state.awaiting = packet.awaiting; }
    if (state.stage === 'closed') { state.awaiting = 'none'; state.closed = state.closed || today(); netClose(); }
    state.hint = packet.hint || defaultHint();
    if (state.stage === 'closed') { rebuildTranscript(); }
    save();
    renderAll();
    if (state.stage === 'closed') { openExport(); return; }
    flushQueue();   /* сообщения, написанные во время ответа, сразу образуют следующий раунд */
  });
  return true;
}

function adoptMeetingId(id) {
  state.meeting.id = id;
  save();
}

