/* ========== 3. Отрисовка ========== */
function renderAll() {
  renderTop();
  renderHall();
  renderStepper();
  renderHint();
  renderComposer();
  renderQueue();
  renderPanel();
  renderMobnav();
  renderBridgeBar();
}

/* Полоса очереди над полем ввода: ожидающие сообщения человека, которые уйдут следующим раундом. */
function pendingQueue() {
  return (state.queue || []).filter(function (m) { return m.status === 'pending' && m.from && m.from.slug === 'human'; });
}

/* Все ожидающие сообщения очереди — человека и передач заданий между ролями (v1.9.0):
   каждая передача образует следующий раунд, исполнитель отвечает в новом раунде. */
function pendingAll() {
  return (state.queue || []).filter(function (m) { return m.status === 'pending'; });
}

/* Сообщения «у ролей» (v1.9.7): переданные в текущий раунд, ответ ещё в полёте —
   state.pending держит пакет раунда. Видны во вкладке «Очередь» после перезагрузки
   страницы, чтобы переданные сообщения не «пропадали» (баг Q-39, M-0010). */
function inFlightQueue() {
  if (!state.pending) { return []; }
  return (state.queue || []).filter(function (m) {
    return m.status === 'routed' && m.added_round === state.round;
  });
}

/* Имя участника очереди: человек или роль зала. */
function actorLabel(a) {
  if (!a || !a.slug || a.slug === 'human') { return 'Вы'; }
  return infoOf({ slug: a.slug, layer: a.layer }).title;
}

function renderQueue() {
  const box = $('queueBox');
  const chip = $('queueChip');
  const pending = pendingQueue();
  const flying = inFlightQueue();
  if (!state || (!pending.length && !flying.length)) {
    if (box) { box.hidden = true; box.innerHTML = ''; }
    if (chip) { chip.hidden = true; }
    return;
  }
  if (chip) { chip.hidden = false; chip.textContent = 'Очередь: ' + (pending.length + flying.length); }
  const items = pending.map(function (m) {
    const to = m.to ? actorLabel(m.to) : 'Всем залу';
    return '<div class="queue-item"><span class="queue-to">' + esc(m.id) + ' → ' + esc(to) + '</span><span class="queue-text">' + esc(m.text) + '</span>' +
      '<button class="icon-btn" type="button" data-act="drop-queued" data-id="' + esc(m.id) + '" aria-label="Убрать из очереди">' + icon('x') + '</button></div>';
  }).join('');
  if (pending.length) {
    box.hidden = false;
    box.innerHTML = '<div class="queue-head">' + icon('queue') + '<b>Очередь</b>' +
      '<span>' + pending.length + ' ' + plural(pending.length, 'сообщение уйдёт', 'сообщения уйдут', 'сообщений уйдут') + ' следующим раундом — писать можно в любой момент</span></div>' + items;
  } else {
    /* v1.9.7: ничего нового не ждёт, но раунд у ролей — полоса остаётся видимой,
       чтобы перезагрузка страницы не «пропадала» очередь (Q-39). */
    box.hidden = false;
    box.innerHTML = '<div class="queue-head">' + icon('queue') + '<b>У ролей</b>' +
      '<span>' + flying.length + ' ' + plural(flying.length, 'сообщение', 'сообщения', 'сообщений') +
      ' передано ролям — раунд ' + esc(state.round) + ' формирует ответ</span></div>';
  }
}

function renderTop() {
  $('projName').textContent = state.project.name;
  /* v1.9.8: живой заголовок вкладки — раунд и этап видны из полосы вкладок браузера,
   * счётчик непрочитанных стоит первым, чтобы не срезалось при узкой вкладке. */
  const stageInfo = STAGES[stageIndex(state.stage)];
  document.title = (unread ? '(' + unread + ' новых) ' : '') + 'Совещание · ' + state.project.name +
    ' · Раунд ' + state.round + ' · ' + (stageInfo ? stageInfo.label : state.stage);
  const chips = [
    '<span class="chip">' + esc(state.meeting.id) + '</span>',
    state.project.id ? '<span class="chip">' + esc(state.project.id) + '</span>' : '',
    state.project.new ? '<span class="chip chip-warn">новый проект</span>' : '',
    '<span class="chip">' + esc(state.meeting.type) + '</span>',
    '<span class="chip">' + esc(PROFILES[state.project.profile] || state.project.profile) + '</span>'
  ];
  $('projMeta').innerHTML = chips.join('');
  const mode = $('modeChip');
  mode.textContent = state.mode === 'demo' ? 'Демо-сценарий' : (state.mode === 'online' ? 'Онлайн-мост' : 'Мост к ИИ');
  mode.className = 'chip ' + (state.mode === 'demo' ? 'chip-warn' : 'chip-accent');
}

function memberHtml(p, pending) {
  const info = infoOf(p);
  const rs = state.roleStatus ? state.roleStatus[info.key] : null;
  const dot = pending ? 'pending' : (p.status === 'absent' ? 'absent' : rs === 'thinking' ? 'thinking' : rs === 'replied' ? 'replied' : 'seated');
  const ring = pending ? 'pending' : (info.layer === 1 ? 'l1' : 'l2');
  const title = rs === 'thinking' ? ' title="формирует ответ"' : rs === 'replied' ? ' title="ответила в этом раунде"' : '';
  return '<div class="member' + (info.key === newKey ? ' is-new' : '') + '" data-key="' + esc(info.key) + '">' +
    '<span class="avatar avatar-sm ' + ring + '">' + esc(initials(info.title)) + '</span>' +
    '<div class="m-body"><div class="m-name">' + esc(info.title) + '</div><div class="m-sub">' + esc(info.sub) + '</div></div>' +
    '<span class="m-status"' + title + '><span class="status-dot ' + dot + '"></span></span></div>';
}

function renderHall() {
  const seated = state.participants.filter(function (p) { return p.status !== 'pending' && p.status !== 'absent'; });
  const l1 = seated.filter(function (p) { return p.layer === 1; });
  const l2 = seated.filter(function (p) { return p.layer === 2; });
  const pend = pendingHr();
  let html = '';
  if (l1.length) {
    html += '<div class="hall-group"><div class="group-label"><span class="dot dot-l1"></span>Слой 1 · платформа</div>' + l1.map(function (p) { return memberHtml(p, false); }).join('') + '</div>';
  }
  if (l2.length) {
    html += '<div class="hall-group"><div class="group-label"><span class="dot dot-l2"></span>Слой 2 · студия</div>' + l2.map(function (p) { return memberHtml(p, false); }).join('') + '</div>';
  }
  if (pend.length) {
    html += '<div class="hall-group"><div class="group-label"><span class="dot dot-pending"></span>Кандидаты отдела кадров</div>' +
      pend.map(function (h) { return memberHtml({ slug: h.role.slug, layer: h.role.layer, title: h.title }, true); }).join('') + '</div>';
  }
  $('hallGroups').innerHTML = html;
  $('hallCount').textContent = hallCount() + ' в зале' + (pend.length ? ' · ' + pend.length + ' ждут решения' : '');
  renderHrBox();
}

function gapZones() {
  const zones = [];
  state.tasks.forEach(function (t) {
    if (t.status !== 'done' && !isSeated(keyOf(t.owner)) && zones.indexOf(t.zone) < 0) { zones.push(t.zone); }
  });
  return zones;
}

function renderHrBox() {
  const connected = state.hr.filter(function (h) { return h.status === 'approved'; }).length;
  const gaps = gapZones();
  $('hrBox').innerHTML =
    '<div class="hr-title">' + icon('users') + 'Отдел кадров</div>' +
    '<div class="hr-stat"><span>Предложений ролей</span><b>' + state.hr.length + '</b></div>' +
    '<div class="hr-stat"><span>Подключено в зале</span><b>' + connected + '</b></div>' +
    '<div class="hr-stat"><span>Зоны без исполнителя</span><b>' + (gaps.length ? esc(gaps.join(', ')) : 'нет') + '</b></div>' +
    '<div class="hr-actions">' +
    '<button class="btn btn-sm" type="button" data-act="request-role">Запросить роль</button>' +
    (pendingHr().length ? '<span class="chip chip-warn">' + pendingHr().length + ' ждут решения</span>' : '') +
    '</div>';
}

function renderStepper() {
  const cur = stageIndex(state.stage);
  $('stepper').innerHTML = STAGES.map(function (s, i) {
    const cls = i < cur ? 'done' : (i === cur ? 'current' : '');
    const num = i < cur ? '✓' : String(i + 1);
    return (i ? '<span class="step-link"></span>' : '') +
      '<div class="step ' + cls + '"><span class="step-num">' + num + '</span><span class="step-label">' + esc(s.label) + '</span></div>';
  }).join('');
}

function renderHint() {
  $('hintLine').innerHTML = icon('info') + '<span>' + esc(state.hint || '') + '</span>';
}

function renderComposer() {
  const sel = $('to');
  const prev = sel.value;
  const seated = state.participants.filter(function (p) { return p.status === 'seated' || p.status === 'speaking'; });
  const opt = function (p) {
    const info = infoOf(p);
    return '<option value="' + info.key + '">' + esc(info.title) + '</option>';
  };
  const l1 = seated.filter(function (p) { return p.layer === 1; });
  const l2 = seated.filter(function (p) { return p.layer === 2; });
  sel.innerHTML = '<option value="all">Всем залу</option>' +
    (l1.length ? '<optgroup label="Слой 1 · платформа">' + l1.map(opt).join('') + '</optgroup>' : '') +
    (l2.length ? '<optgroup label="Слой 2 · студия">' + l2.map(opt).join('') + '</optgroup>' : '');
  sel.value = Array.prototype.some.call(sel.options, function (o) { return o.value === prev; }) ? prev : 'all';

  const closed = state.stage === 'closed';
  $('msg').placeholder = state.stage === 'awaiting_first_message' ? 'Напишите первое сообщение залу…' : 'Напишите залу…';
  /* Поле ввода активно всегда, кроме закрытого совещания: во время ответа ролей сообщение встаёт в очередь. */
  $('msg').disabled = closed;
  $('send').disabled = closed;
  $('enqueue').disabled = closed;
  $('attach').disabled = closed;
  renderAttachBar();
  document.querySelector('.composer .btn-primary span').textContent = closed ? 'Закрыто' : 'Отправить';

  const quick = [];
  if (playing) { quick.push(['skip', 'Показать сразу']); }
  if (state.awaiting === 'approve_agenda' && !playing) { quick.push(['approve-agenda', 'Утвердить повестку']); }
  if (state.agenda.status === 'approved' && !closed && !playing) {
    quick.push(['say:Как прогресс по задачам на доске?', 'Как прогресс по задачам?']);
    quick.push(['say:Подготовьте отчёты по своим зонам.', 'Запросить отчёты']);
    quick.push(['close', 'Закрыть совещание']);
  }
  $('quick').innerHTML = quick.map(function (q) {
    return '<button class="quick-chip" type="button" data-act="' + esc(q[0]) + '">' + esc(q[1]) + '</button>';
  }).join('');
  $('composerNote').textContent = closed
    ? 'Совещание закрыто. Экспорт протокола — в меню.'
    : (playing || state.pending
      ? 'Роли отвечают — писать можно не дожидаясь: сообщение встанет в очередь и уйдёт следующим раундом. Кнопка «＋» кладёт в очередь и в тишине.'
      : (state.mode === 'demo'
        ? 'Демо: отвечает встроенный сценарий, а не модель. Enter — отправить, Shift+Enter — новая строка, «＋» — в очередь.'
        : (state.mode === 'online'
          ? 'Онлайн-мост: сообщение уходит ролям ИИ сразу — ответ появится в этом окне сам. Enter — отправить, Shift+Enter — новая строка, «＋» — в очередь без раунда.'
          : 'Enter — отправить, Shift+Enter — новая строка, «＋» — в очередь без раунда. Пакет передаётся в чат ИИ через буфер обмена.')));
}

function fmtSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) { return n + ' Б'; }
  if (n < 1024 * 1024) { return (n / 1024).toFixed(1).replace('.', ',') + ' КБ'; }
  return (n / 1024 / 1024).toFixed(1).replace('.', ',') + ' МБ';
}

function fileHref(ref) {
  if (!ref || !ref.id) {
    return ref && ref.data ? 'data:' + (ref.mime || 'application/octet-stream') + ';base64,' + ref.data : '';
  }
  return '/api/files/' + encodeURIComponent(ref.id) + '?token=' + encodeURIComponent(netToken());
}

/* Медиа-вложения в транскрипте (v1.8.0): картинки показываются сразу, видео — плеером.
 *   Роли прикладывают файлы тем же каналом — человек просматривает их в сообщении. */
function isImageMime(mime) { return /^image\//.test(String(mime || '')); }
function isVideoMime(mime) { return /^video\//.test(String(mime || '')); }

function fileChips(files) {
  if (!files || !files.length) { return ''; }
  const media = [];
  const docs = [];
  files.forEach(function (f) {
    if (isImageMime(f && f.mime)) { media.push(['img', f]); }
    else if (isVideoMime(f && f.mime)) { media.push(['video', f]); }
    else { docs.push(f); }
  });
  let html = '';
  if (media.length) {
    html += '<div class="file-media">' + media.map(function (pair) {
      const f = pair[1];
      const href = fileHref(f);
      if (!href) { return ''; }
      if (pair[0] === 'img') {
        return '<a class="media-shot" href="' + esc(href) + '" target="_blank" rel="noopener" title="Открыть целиком">' +
               '<img src="' + esc(href) + '" alt="' + esc(f.name || 'иллюстрация') + '" loading="lazy"></a>';
      }
      return '<video class="media-shot" src="' + esc(href) + '" controls preload="metadata" playsinline></video>';
    }).join('') + '</div>';
  }
  if (docs.length) {
    html += '<div class="file-list">' + docs.map(function (f) {
      const href = fileHref(f);
      return '<a class="file-chip" href="' + esc(href) + '" download="' + esc(f.name || 'file') + '" target="_blank" rel="noopener">' +
        icon('download') + '<span class="name">' + esc(f.name || 'file') + '</span><span class="size">' + fmtSize(f.size) + '</span></a>';
    }).join('') + '</div>';
  }
  return html;
}

function rememberFile(f) {
  if (!f || !f.id || !state) { return f; }
  if (!state.files.some(function (x) { return x.id === f.id; })) { state.files.push(f); }
  return f;
}

function renderAttachBar() {
  const bar = $('attachBar');
  if (!bar) { return; }
  if (!pendingFiles.length) { bar.hidden = true; bar.innerHTML = ''; return; }
  bar.hidden = false;
  bar.innerHTML = pendingFiles.map(function (f) {
    return '<span class="attach-chip">' + icon('attach') + '<span class="name">' + esc(f.name || 'file') + '</span><span class="size">' + fmtSize(f.size) + '</span>' +
      '<button type="button" data-file-remove="' + esc(f.id) + '" aria-label="Убрать файл">×</button></span>';
  }).join('');
}

function uploadFiles(list) {
  if (!state || state.stage === 'closed') { toast('Совещание закрыто — файлы не принимаются.', 'err'); return; }
  if (!NET.on || !netToken()) { toast('Файлы передаются только в онлайн-совещании: откройте окно по ссылке-токену.', 'err'); return; }
  Array.prototype.forEach.call(list || [], function (file) {
    if (file.size > 5 * 1024 * 1024) { toast('Файл «' + file.name + '» больше 5 МБ — не прикреплён.', 'err'); return; }
    const reader = new FileReader();
    reader.onload = function () {
      const data = String(reader.result || '').split(',')[1] || '';
      fetch('/api/files', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: netToken(), name: file.name, mime: file.type || 'application/octet-stream', data: data })
      }).then(function (r) { return r.json().then(function (info) { if (!r.ok) { throw new Error(info && info.error ? info.error : 'HTTP ' + r.status); } return info; }); })
        .then(function (res) {
          const ref = rememberFile(res.file);
          pendingFiles.push(ref);
          save();
          renderAttachBar();
          toast('Файл «' + (ref.name || 'file') + '» прикреплён к сообщению.', 'ok');
        })
        .catch(function (err) { toast('Файл не прикреплён: ' + (err && err.message ? err.message : 'ошибка'), 'err'); });
    };
    reader.readAsDataURL(file);
  });
}

function tabButton(id, label, count, dot) {
  return '<button class="tab' + (activeTab === id ? ' active' : '') + '" type="button" role="tab" data-tab="' + id + '">' + label +
    (count != null ? '<span class="count">' + count + '</span>' : '') +
    (dot ? '<span class="count" title="Требуется действие" style="background:var(--warn-soft);color:var(--warn)">!</span>' : '') +
    '</button>';
}

function renderPanel() {
  const needsAction = pendingHr().length > 0 || state.decisions.some(function (d) { return d.status === 'proposed'; });
  const pendingCount = pendingQueue().length + inFlightQueue().length;
  $('tabs').innerHTML =
    tabButton('agenda', 'Повестка', state.agenda.items.length, state.awaiting === 'approve_agenda') +
    tabButton('decisions', 'Решения', state.decisions.length, state.decisions.some(function (d) { return d.status === 'proposed'; })) +
    tabButton('board', 'Доска', state.tasks.length, false) +
    tabButton('queue', 'Очередь', pendingCount, pendingCount > 0) +
    tabButton('bridge', 'Мост', null, state.mode === 'bridge' && !!state.pending);
  const body = $('panelBody');
  body.classList.toggle('full', activeTab === 'board');
  if (activeTab === 'agenda') { body.innerHTML = agendaHtml(); }
  if (activeTab === 'decisions') { body.innerHTML = decisionsHtml(); }
  if (activeTab === 'board') { body.innerHTML = boardHtml(); }
  if (activeTab === 'queue') { body.innerHTML = queueHtml(); }
  if (activeTab === 'bridge') { body.innerHTML = bridgeHtml(); }
  if (activeTab === 'bridge') { $('respText').value = state.respDraft || ''; }
}

/* Панель «Очередь»: полная история сообщений человека и ролей со статусами параллельной работы. */
function queueHtml() {
  /* Очередь показывает ожидающие (v1.9.4) и переданные ролям текущего раунда (v1.9.7):
     старые переданные и закрытые скрыты — «у ролей» видно, пока раунд в полёте. */
  const all = state.queue || [];
  const waiting = all.filter(function (m) { return m.status === 'pending'; });
  const flying = inFlightQueue();
  const hidden = all.length - waiting.length - flying.length;
  const q = waiting.concat(flying);
  if (!q.length) {
    return '<p class="muted">Очередь пуста' + (hidden ? ' — переданные и закрытые сообщения скрыты (' + hidden + ')' : '') + '.</p>' + busyLine();
  }
  const items = q.slice().reverse().map(function (m) {
    const from = actorLabel(m.from);
    const to = m.to ? actorLabel(m.to) : 'всем залу';
    const chip = m.status === 'pending'
      ? '<span class="chip chip-warn">ожидает</span>'
      : '<span class="chip chip-ok">у ролей</span>';
    return '<div class="q-row"><span class="chip chip-plain">' + esc(m.id) + '</span>' + chip +
      '<div><div class="q-line">' + esc(from) + ' → ' + esc(to) + '</div><div class="q-text">' + esc(m.text) + '</div></div></div>';
  }).join('');
  return items + (hidden ? '<p class="muted" style="margin-top:10px">Переданные и закрытые сообщения скрыты (' + hidden + ').</p>' : '') + busyLine();
}

function busyLine() {
  const busy = Object.keys(state.roleStatus || {}).filter(function (k) { return state.roleStatus[k] !== 'idle'; });
  return busy.length
    ? '<p class="muted" style="margin-top:10px">Сейчас формируют ответ: ' + busy.map(function (k) { return esc(infoOf(roleRef(k)).title); }).join(', ') + '</p>'
    : '';
}

function agendaHtml() {
  const items = state.agenda.items;
  const closedItems = items.filter(function (it) { return it.status === 'closed'; });
  if (!items.length) {
    return '<p class="muted">Повестку предложит продюсер после вашего первого сообщения: пункты и ответственные роли придут пакетом событий.</p>';
  }
  const editing = state.agenda.status === 'proposed';
  let html = editing ? '<p class="muted" style="margin-bottom:10px">Проверьте пункты и ответственных. Роли не из зала помечены — такие пункты будут перенесены.</p>' : '';
  html += items.filter(function (it) { return it.status !== 'closed'; }).map(function (it) {
    const missing = it.roles.filter(function (r) { return !isSeated(keyOf(r)); });
    const warn = missing.length
      ? '<div class="quorum-warn">' + icon('alert') + ' Нет в зале: ' + esc(missing.map(function (r) { return infoOf(r).title; }).join(', ')) + ' — пункт будет перенесён.</div>'
      : '';
    const st = it.status === 'closed' ? '<span class="chip chip-ok">закрыт</span>' : (it.status === 'deferred' ? '<span class="chip chip-warn">перенесён</span>' : '');
    const restore = it.status === 'deferred' && !missing.length && state.stage !== 'closed'
      ? '<div class="quorum-warn"><button class="btn btn-sm" type="button" data-act="restore-item" data-n="' + esc(it.n) + '">Вернуть в повестку</button></div>'
      : '';
    if (editing) {
      const picks = state.participants.filter(function (p) { return p.status !== 'pending' && p.status !== 'absent'; }).map(function (p) {
        const on = it.roles.some(function (r) { return keyOf(r) === keyOf(p); });
        return '<button type="button" class="' + (on ? 'on' : '') + '" data-act="toggle-role" data-n="' + esc(it.n) + '" data-key="' + esc(keyOf(p)) + '">' + esc(infoOf(p).title) + '</button>';
      }).join('');
      return '<div class="agenda-item">' +
        '<div class="agenda-top"><span class="agenda-n">' + it.n + '</span><input type="text" data-edit="text" data-n="' + esc(it.n) + '" value="' + esc(it.text) + '" aria-label="Текст пункта ' + it.n + '"></div>' +
        warn + '<div class="agenda-edit"><div class="role-pick">' + picks + '</div>' +
        '<div><button class="btn btn-sm" type="button" data-act="del-item" data-n="' + esc(it.n) + '">Удалить пункт</button></div></div></div>';
    }
    return '<div class="agenda-item ' + it.status + '"><div class="agenda-top"><span class="agenda-n">' + it.n + '</span><div class="agenda-text">' + esc(it.text) + '</div>' + st + '</div>' +
      '<div class="agenda-roles">' + it.roles.map(function (r) {
        const info = infoOf(r);
        return '<span class="chip ' + (info.layer === 1 ? 'chip-l1' : 'chip-l2') + '">' + esc(info.title) + '</span>';
      }).join('') + '</div>' + warn + restore + '</div>';
  }).join('');
  if (closedItems.length && !editing) {
    html += '<div class="agenda-closed"><div class="agenda-closed-head">Закрытые пункты · ' + closedItems.length + '</div>' +
      closedItems.map(function (it) {
        return '<div class="agenda-closed-item"><span class="agenda-n">' + it.n + '</span><div class="agenda-text">' + esc(it.text) + '</div><span class="chip chip-ok">закрыт</span></div>';
      }).join('') + '</div>';
  }
  if (editing && state.stage !== 'closed') {
    html += '<div class="panel-actions">' +
      '<select id="tplSel" aria-label="Шаблон повестки"><option value="">Подставить шаблон…</option>' +
      Object.keys(AGENDA_TEMPLATES).map(function (t) { return '<option value="' + t + '">' + esc(MEETING_TYPES[t]) + '</option>'; }).join('') +
      '</select>' +
      '<button class="btn" type="button" data-act="add-item">Добавить пункт</button>' +
      '<button class="btn btn-primary" type="button" data-act="approve-agenda">Утвердить повестку</button></div>';
  }
  return html;
}

function decisionsHtml() {
  if (!state.decisions.length) { return '<p class="muted">Решений пока нет. Продюсер фиксирует решения по ходу обсуждения: у каждого — владелец и срок.</p>'; }
  return state.decisions.map(function (d) {
    const chip = d.status === 'vetoed' ? '<span class="chip chip-bad">вето человека</span>' : (d.status === 'proposed' ? '<span class="chip chip-warn">ждёт утверждения</span>' : '<span class="chip chip-ok">принято</span>');
    const owner = infoOf(d.owner);
    let actions = '';
    if (state.stage !== 'closed') {
      if (d.status === 'proposed') { actions += '<button class="btn btn-sm btn-primary" type="button" data-act="approve-decision" data-id="' + esc(d.id) + '">Утвердить</button>'; }
      if (d.status !== 'vetoed') { actions += '<button class="btn btn-sm btn-danger" type="button" data-act="veto-decision" data-id="' + esc(d.id) + '">Вето</button>'; }
    }
    return '<div class="dec-row"><span class="id">' + esc(d.id) + '</span><div style="min-width:0;flex:1"><div>' + esc(d.text) + '</div>' +
      '<div class="card-foot">' + avatarHtml(owner.key) + '<span>Владелец: ' + esc(owner.title) + '</span>' + (d.due ? '<span>· до ' + esc(d.due) + '</span>' : '') + chip + '</div>' +
      (actions ? '<div class="card-actions">' + actions + '</div>' : '') + '</div></div>';
  }).join('');
}

function taskCardHtml(t) {
  const owner = infoOf(t.owner);
  const missing = !isSeated(owner.key);
  const cls = t.status === 'blocked' ? 'blocked' : (t.status === 'done' ? 'done' : '');
  const bar = t.status === 'done' ? '' :
    '<div class="task-meta" style="margin-top:4px"><div class="bar"><i class="' + (t.status === 'blocked' ? 'blocked' : (t.status === 'review' ? 'review' : '')) + '" style="width:' + (t.progress || 0) + '%"></i></div><span>' + (t.progress || 0) + '%</span></div>';
  return '<div class="task-card ' + cls + '"><div class="task-id">' + esc(t.id) + '</div><div class="task-title">' + esc(t.title) + '</div>' +
    '<div class="task-meta">' + avatarHtml(owner.key) + '<span>' + esc(owner.title) + '</span><span class="chip">' + esc(t.zone) + '</span></div>' + bar +
    (missing ? '<div class="task-warn">' + icon('alert') + ' исполнителя нет в зале — нужен ответ отдела кадров</div>' : '') + '</div>';
}

function boardHtml() {
  if (!state.tasks.length) { return '<p class="muted" style="padding:14px">Задач пока нет. Решения совещания превращаются в задачи T-XXXX-NNN — они появляются здесь и двигаются по доске по отчётам исполнителей.</p>'; }
  const by = function (st) { return state.tasks.filter(function (t) { return st.indexOf(t.status) >= 0; }); };
  const done = by(['done']).length;
  const total = state.tasks.length;
  const wip = {};
  state.tasks.forEach(function (t) { if (t.status === 'in_progress' || t.status === 'review') { wip[keyOf(t.owner)] = (wip[keyOf(t.owner)] || 0) + 1; } });
  const overload = Object.keys(wip).filter(function (k) { return wip[k] > 2; });
  return '<div style="padding:14px 14px 0"><div class="board-summary">' +
    '<span class="chip">Всего ' + total + '</span><span class="chip chip-info">В работе ' + by(['in_progress', 'review']).length + '</span>' +
    '<span class="chip chip-ok">Готово ' + done + '</span><span class="chip chip-accent">Прогресс ' + Math.round(done * 100 / total) + '%</span></div>' +
    (overload.length ? '<div class="wip-warn">' + icon('alert') + ' Больше 2 активных задач: ' + esc(overload.map(function (k) { return infoOf(roleRef(k)).title; }).join(', ')) + '</div>' : '') +
    '</div>' +
    '<div style="padding:0 14px 14px;overflow-x:auto"><div class="board" style="min-width:520px">' +
    '<div class="col"><div class="col-title"><span>К выполнению</span><span>' + by(['todo']).length + '</span></div>' + by(['todo']).map(taskCardHtml).join('') + '</div>' +
    '<div class="col"><div class="col-title"><span>В работе</span><span>' + by(['in_progress', 'blocked']).length + '</span></div>' + by(['in_progress', 'blocked']).map(taskCardHtml).join('') + '</div>' +
    '<div class="col"><div class="col-title"><span>На проверке</span><span>' + by(['review']).length + '</span></div>' + by(['review']).map(taskCardHtml).join('') + '</div>' +
    '<div class="col"><div class="col-title"><span>Готово</span><span>' + done + '</span></div>' + by(['done']).map(taskCardHtml).join('') + '</div>' +
    '</div></div>';
}

function bridgeHtml() {
  const pending = state.pending;
  const out = pending
    ? '<div class="bridge-box"><h4>Пакет раунда ' + pending.round + '<button class="btn btn-sm btn-primary" type="button" data-act="copy-request">' + icon('copy') + 'Копировать пакет</button></h4>' +
      '<pre id="reqPre"></pre></div>'
    : '<div class="bridge-box"><h4>Исходящий пакет</h4><p class="muted">Пакет появится после вашего действия: сообщение, утверждение повестки или решение по кадрам.</p></div>';
  return '<ol style="list-style:none;padding:0;margin:0 0 6px">' +
    '<div class="bridge-step"><b>1</b><div>Действие в интерфейсе собирает пакет раунда — скопируйте его. Сообщения во время ожидания копятся в очереди и уйдут следующим раундом.</div></div>' +
    '<div class="bridge-step"><b>2</b><div>Вставьте пакет в чат ИИ: роли ответят репликами, решениями и задачами.</div></div>' +
    '<div class="bridge-step"><b>3</b><div>Скопируйте ответный пакет ИИ и вставьте его сюда.</div></div></ol>' +
    '<div class="seg" role="group" aria-label="Режим ответов">' +
    '<button type="button" class="' + (state.mode === 'bridge' ? 'on' : '') + '" data-act="set-mode" data-mode="bridge">Мост к ИИ</button>' +
    '<button type="button" class="' + (state.mode === 'demo' ? 'on' : '') + '" data-act="set-mode" data-mode="demo">Демо-сценарий</button></div>' +
    out +
    '<div class="bridge-box"><h4>Ответный пакет</h4>' +
    '<textarea id="respText" placeholder="Вставьте сюда пакет ответа ИИ (JSON)…" aria-label="Пакет ответа ИИ"></textarea>' +
    '<div class="card-actions"><button class="btn btn-primary" type="button" data-act="apply-response">' + icon('play') + 'Применить ответ</button>' +
    '<button class="btn" type="button" data-act="paste-response">Вставить из буфера</button></div></div>';
}

function renderMobnav() {
  const view = document.body.dataset.view;
  $('mobnav').innerHTML =
    '<button type="button" class="' + (view === 'stage' ? 'on' : '') + '" data-view="stage">' + icon('chat') + 'Обсуждение</button>' +
    '<button type="button" class="' + (view === 'hall' ? 'on' : '') + '" data-view="hall">' + icon('users') + 'Зал</button>' +
    '<button type="button" data-view="panel">' + icon('panel') + 'Панель</button>';
}

function renderBridgeBar() {
  const bar = $('bridgeBar');
  if (state.mode === 'online' && state.pending) {
    bar.hidden = false;
    bar.innerHTML = icon('link') +
      '<div class="grow">Раунд <b>' + state.pending.round + '</b> ушёл ролям ИИ — ответ появится в этом окне сам.</div>' +
      '<button class="btn btn-sm" type="button" data-act="net-retry">Повторить отправку</button>';
    return;
  }
  if (state.mode !== 'bridge' || !state.pending) { bar.hidden = true; return; }
  bar.hidden = false;
  bar.innerHTML = icon('link') +
    '<div class="grow">Пакет раунда <b>' + state.pending.round + '</b> готов. Передайте его в чат ИИ, а ответный пакет вставьте в интерфейс.</div>' +
    '<button class="btn btn-sm btn-primary" type="button" data-act="copy-request">' + icon('copy') + 'Скопировать пакет</button>' +
    '<button class="btn btn-sm" type="button" data-act="goto-bridge">К мосту</button>';
}

function setSpeaking(key) {
  document.querySelectorAll('.member.is-speaking').forEach(function (m) { m.classList.remove('is-speaking'); });
  if (key) {
    /* Слаг роли из пакета может содержать кавычки — ищем сравнением dataset, а не селектором. */
    const node = Array.prototype.find.call(document.querySelectorAll('.member'), function (m) { return m.dataset.key === key; });
    if (node) { node.classList.add('is-speaking'); node.scrollIntoView({ block: 'nearest' }); }
  }
}

/* --- Узлы хода совещания --- */
function lightHtml(text, forced) {
  const value = String(text || '');
  const low = value.toLowerCase();
  const cls = forced || (low.indexOf('green') === 0 || low.indexOf('зел') === 0 ? 'green' : (low.indexOf('red') === 0 || low.indexOf('крас') === 0 ? 'red' : 'yellow'));
  return '<span class="light ' + cls + '">' + esc(value || '—') + '</span>';
}

function wrapMsg(item, role, body) {
  return '<div class="ev msg">' + avatarHtml(keyOf(role)) + '<div class="msg-body"><div class="msg-head">' +
    '<span class="msg-who">' + esc(infoOf(role).title) + '</span>' + headTags(item, role) +
    '<button class="icon-btn quote-btn" type="button" data-act="quote-role" data-id="' + esc(keyOf(role)) + '" aria-label="Ответить роли" title="Ответить этой роли">' + icon('reply') + '</button></div>' + body + '</div></div>';
}

function headTags(item, role) {
  const info = infoOf(role);
  return '<span class="chip ' + (info.layer === 1 ? 'chip-l1' : 'chip-l2') + '">Слой ' + info.layer + '</span>' +
    '<span class="msg-sub">' + esc(info.sub) + '</span><span class="msg-time">' + fmtTime(item.ts) + ' · раунд ' + item.round + '</span>';
}

function replyBody(item) {
  const b = item.blocks || {};
  let html = item.text ? '<div class="msg-text">' + esc(item.text) + '</div>' : '';
  if (b.status || b.fact || b.task || b.request) {
    html += '<div class="blocks" style="' + (item.text ? 'margin-top:6px;border-radius:14px' : '') + '">' +
      '<div class="b-label">Статус</div><div>' + lightHtml(b.status, item.status_light) + '</div>' +
      '<div class="b-label">Факт</div><div>' + esc(b.fact || '—') + '</div>' +
      '<div class="b-label">Задача</div><div>' + esc(b.task || '—') + '</div>' +
      '<div class="b-label">Запрос</div><div>' + esc(b.request || 'нет') + '</div></div>';
  }
  const length = (b.fact || '') + (b.task || '') + (b.request || '') + (item.text || '');
  if (length.length > REPLY_BUDGET_CHARS) {
    html += '<div class="msg-time" style="margin-top:4px;color:var(--warn)">Превышен бюджет реплики (≤150 токенов)</div>';
  }
  return html + fileChips(item.files);
}

function logNodeBase(item) {
  const ts = fmtTime(item.ts);
  if (item.kind === 'system') { return el('<div class="ev ev-system"><span>' + esc(item.text) + '</span></div>'); }
  if (item.kind === 'note') { return el('<div class="ev ev-system"><span style="color:var(--warn)">' + esc(item.text) + '</span></div>'); }
  if (item.kind === 'stage') {
    const s = STAGES[stageIndex(item.stage)];
    return el('<div class="ev ev-stage">' + icon('play') + 'Этап: ' + esc(s ? s.label : item.stage) + '</div>');
  }
  if (item.kind === 'human') {
    const to = item.to && item.to !== 'all' ? ' → ' + esc(infoOf(roleRef(item.to)).title) : '';
    const q = item.queued ? ' <span class="chip chip-warn">из очереди</span>' : '';
    return el('<div class="ev ev-human"><div style="min-width:0"><div class="human-meta">Вы' + to + ' · ' + ts + q + '</div><div class="human-bubble">' + esc(item.text) + '</div>' + fileChips(item.files) + '</div></div>');
  }
  if (item.kind === 'human_action') {
    return el('<div class="ev ev-system"><span>' + esc(item.text) + '</span></div>');
  }
  if (item.kind === 'handoff') {
    /* Передача задания между ролями: роль пишет роли в чате — следующий раунд за исполнителем. */
    const from = infoOf(item.from);
    const to = infoOf(item.to);
    return el('<div class="ev ev-system handoff"><span class="handoff-line">' + icon('link') +
      '<b>' + esc(from.title) + '</b><span class="handoff-arrow">→</span><b>' + esc(to.title) + '</b>' +
      '<span class="handoff-text">' + esc(item.text) + '</span>' +
      '<span class="chip">задание в очередь · ' + esc(item.id) + '</span></span></div>');
  }
  if (item.kind === 'role_reply') { return el(wrapMsg(item, item.role, replyBody(item))); }
  if (item.kind === 'report') {
    const row = function (label, value) { return '<div class="b-label">' + label + '</div><div>' + esc(value || '—') + '</div>'; };
    return el(wrapMsg(item, item.role, '<div class="blocks">' + row('Сделано', item.done) + row('Далее', item.next) + row('Блокеры', item.blockers) + '</div>' + fileChips(item.files)));
  }
  if (item.kind === 'agenda') {
    return el('<div class="ev ev-system"><span>' + esc(item.text) + '</span></div>');
  }
  if (item.kind === 'decision') {
    const owner = infoOf(item.owner);
    const live = state.decisions.find(function (d) { return d.id === item.id; }) || item;
    const status = live.status || item.status;
    const chip = status === 'vetoed' ? '<span class="chip chip-bad">вето человека</span>' : (status === 'proposed' ? '<span class="chip chip-warn">ждёт утверждения</span>' : '<span class="chip chip-ok">принято</span>');
    let actions = '';
    if (state.stage !== 'closed') {
      if (status === 'proposed') { actions += '<button class="btn btn-sm btn-primary" type="button" data-act="approve-decision" data-id="' + esc(item.id) + '">Утвердить</button>'; }
      if (status !== 'vetoed') { actions += '<button class="btn btn-sm btn-danger" type="button" data-act="veto-decision" data-id="' + esc(item.id) + '">Вето</button>'; }
    }
    return el('<div class="ev card decision ' + (status === 'vetoed' ? 'vetoed' : '') + '">' +
      '<div class="card-title">' + icon('gavel') + 'Решение ' + esc(item.id) + ' ' + chip + '</div>' +
      '<div class="card-text">' + esc(item.text) + '</div>' +
      '<div class="card-foot">' + avatarHtml(owner.key, 'avatar-sm') + '<span>Владелец: ' + esc(owner.title) + '</span>' + (item.due ? '<span>· срок ' + esc(item.due) + '</span>' : '') + '</div>' +
      (actions ? '<div class="card-actions">' + actions + '</div>' : '') + '</div>');
  }
  if (item.kind === 'task') {
    const t = item.task;
    return el('<div class="ev card task"><div class="card-title">' + icon('list') + 'Новая задача ' + esc(t.id) + '</div>' +
      '<div class="card-text">' + esc(t.title) + '</div>' +
      '<div class="card-foot">' + avatarHtml(keyOf(t.owner), 'avatar-sm') + '<span>Исполнитель: ' + esc(infoOf(t.owner).title) + '</span><span class="chip">' + esc(t.zone) + '</span></div>' +
      '<div class="card-foot" style="margin-top:4px">Приёмка: ' + esc(t.acceptance) + '</div>' +
      (!isSeated(keyOf(t.owner)) ? '<div class="task-warn">' + icon('alert') + ' исполнителя нет в зале — нужен ответ отдела кадров</div>' : '') + '</div>');
  }
  if (item.kind === 'task_update') {
    const t = item.task;
    const names = { todo: 'к выполнению', in_progress: 'в работе', review: 'на проверке', done: 'готово', blocked: 'заблокирована' };
    return el('<div class="ev msg">' + icon('refresh') +
      '<div class="msg-body"><div class="task-line"><span class="id">' + esc(t.id) + '</span><span>→ ' + esc(names[t.status] || t.status) + '</span>' +
      '<div class="bar"><i class="' + (t.status === 'blocked' ? 'blocked' : (t.status === 'review' ? 'review' : '')) + '" style="width:' + (t.progress || 0) + '%"></i></div><span>' + (t.progress || 0) + '%</span></div>' +
      (item.note ? '<div class="msg-sub" style="margin-top:4px;white-space:normal">' + esc(item.note) + '</div>' : '') + '</div></div>');
  }
  if (item.kind === 'hr_proposal') {
    const h = item.hr;
    const live = state.hr.find(function (x) { return x.id === h.id; });
    const open = (!live || live.status === 'proposed') && state.stage !== 'closed';
    return el('<div class="ev card hr' + (open ? '' : ' declined') + '"><div class="card-title">' + icon('users') + 'Отдел кадров · ' + esc(h.id) + '</div>' +
      '<div class="card-text">Предложение подключить роль <b>' + esc(h.title) + '</b> — зона <b>' + esc(h.zone) + '</b></div>' +
      '<div class="card-foot">Причина: ' + esc(h.reason) + ' <span class="chip">' + esc(h.source === 'gap' ? 'кадровый разрыв' : (h.source === 'new_task' ? 'новая задача' : 'спор')) + '</span>' +
      (!open ? '<span class="chip chip-ok">решение принято</span>' : '') + '</div>' +
      (open ? '<div class="card-actions"><button class="btn btn-sm btn-primary" type="button" data-act="approve-hr" data-ref="' + esc(h.id) + '">Подключить</button>' +
      '<button class="btn btn-sm" type="button" data-act="decline-hr" data-ref="' + esc(h.id) + '">Отклонить</button></div>' : '') + '</div>');
  }
  if (item.kind === 'hr_result') {
    const ok = item.hr_decision === 'approved';
    return el('<div class="ev card hr ' + (ok ? '' : 'declined') + '"><div class="card-title">' + icon('users') + (ok ? 'Роль подключена' : 'Запрос отклонён') + ' · ' + esc(item.id) + '</div>' +
      '<div class="card-foot">' + avatarHtml(keyOf(item.role), 'avatar-sm') + '<span><b>' + esc(infoOf(item.role).title) + '</b> — ' + esc(infoOf(item.role).sub) + '</span></div>' +
      (ok ? '<div class="card-foot">Академия ролей: экзамен на ' + esc(item.academy_score) + ' баллов, статус graduated, роль назначена в проект</div>' : '') + '</div>');
  }
  if (item.kind === 'dispute') {
    const res = { consensus: 'Консенсус сторон', producer: 'Решил продюсер — на основании фактов сторон', escalated: 'Эскалация человеку: бюджет, сроки или безопасность' };
    return el('<div class="ev card dispute"><div class="card-title">' + icon('alert') + 'Спор ролей</div>' +
      '<div class="card-text"><b>' + esc(item.question) + '</b></div>' +
      item.positions.map(function (pos) {
        return '<div class="position"><b>' + esc(infoOf(pos.role).title) + ':</b> <span>факт — ' + esc(pos.fact) + '; предложение — ' + esc(pos.proposal) + '</span></div>';
      }).join('') +
      '<div class="card-foot"><span class="chip chip-warn">' + esc(res[item.resolution] || item.resolution) + '</span></div>' + fileChips(item.files) + '</div>');
  }
  return el('<div class="ev ev-system"><span>Неизвестное событие</span></div>');
}

/* v1.9.8: каждый узел несёт data-search — текст события для фильтра поиска по стенограмме. */
function logNode(item) {
  const node = logNodeBase(item);
  if (node) { node.setAttribute('data-search', searchText(item)); }
  return node;
}

function searchText(item) {
  const parts = [
    item.text, item.note, item.question,
    item.role ? infoOf(item.role).title : '',
    item.from ? infoOf(item.from).title : '',
    (item.kind === 'decision' || item.kind === 'handoff' || item.kind === 'hr_result') ? item.id : '',
    item.task ? item.task.id + ' ' + item.task.title : '',
    item.hr ? item.hr.title + ' ' + item.hr.reason : '',
    item.positions ? item.positions.map(function (p) { return p.fact + ' ' + p.proposal; }).join(' ') : ''
  ];
  return parts.filter(Boolean).join(' · ').toLowerCase();
}

function rebuildTranscript() {
  const box = $('transcript');
  box.innerHTML = '';
  if (!state.log.length && state.stage === 'awaiting_first_message') {
    box.appendChild(emptyNode());
    return;
  }
  state.log.forEach(function (item) { box.appendChild(logNode(item)); });
  applySearchFilter();
  updateNewMsgs();
}

/* --- Поиск по стенограмме (v1.9.8): фильтр без перерисовки, счётчик находок --- */
function applySearchFilter() {
  const box = $('transcript');
  if (!box) { return; }
  const q = searchQuery.trim().toLowerCase();
  let shown = 0;
  Array.prototype.forEach.call(box.children, function (node) {
    const hay = (node.getAttribute && node.getAttribute('data-search')) || '';
    const hit = !q || hay.indexOf(q) >= 0;
    node.hidden = !hit;
    if (hit) { shown += 1; }
  });
  const count = $('searchCount');
  if (count) { count.textContent = q ? ('Найдено: ' + shown) : ''; }
}

function openSearch() {
  const line = $('searchLine');
  if (!line || !state) { return; }
  line.hidden = false;
  const box = $('searchBox');
  if (box) { box.focus(); }
}

function closeSearch() {
  searchQuery = '';
  const line = $('searchLine');
  if (line) {
    line.hidden = true;
    const box = $('searchBox');
    if (box) { box.value = ''; }
  }
  applySearchFilter();
}

/* v1.9.8: кнопка «новые реплики» — сколько пришло, пока стенограмма прокручена вверх. */
function updateNewMsgs() {
  const btn = $('newMsgs');
  if (!btn || !state) { return; }
  const box = $('transcript');
  if (!box) { return; }
  const near = box.scrollHeight - box.scrollTop - box.clientHeight < 180;
  if (near) { missed = 0; }
  btn.hidden = missed < 1;
  btn.textContent = '↓ ' + plural(missed, 'новая реплика', 'новые реплики', 'новых реплик');
}

function emptyNode() {
  const seated = hallCount();
  return el('<div class="empty"><div class="ring pulse">' + icon('chat') + '</div>' +
    '<h2>Совещание открыто — ждём вашего первого сообщения</h2>' +
    '<p>В зале ' + seated + ' ' + plural(seated, 'роль', 'роли', 'ролей') + '. До вашего сообщения никто не говорит: на первое сообщение продюсер соберёт повестку, роли ответят репликами.</p>' +
    '<div class="suggests">' +
    '<button class="suggest" type="button" data-say="Представьте видение проекта: что делаем, для кого и как измерим успех.">Видение и критерии успеха</button>' +
    '<button class="suggest" type="button" data-say="Предложите архитектуру и стек, объясните выбор.">Архитектура и стек</button>' +
    '<button class="suggest" type="button" data-say="Какие риски вы видите и какие роли понадобятся для реализации?">Риски и роли</button>' +
    '</div></div>');
}

function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) { return one; }
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) { return few; }
  return many;
}

