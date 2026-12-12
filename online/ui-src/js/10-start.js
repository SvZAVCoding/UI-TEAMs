/* ========== 9. Запуск и обработчики ========== */
let launchConfig = null;

function applyTheme() {
  /* Тема не хранится в браузере (v1.7.0): стартуем от системной, переключатель действует до перезагрузки. */
  const theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.dataset.theme = theme;
  $('btnTheme').innerHTML = icon(theme === 'dark' ? 'sun' : 'moon');
}

function switchTab(id) {
  activeTab = id;
  renderPanel();
}

function setView(view) {
  if (view === 'panel') {
    document.body.classList.add('panel-open');
    return;
  }
  document.body.classList.remove('panel-open');
  document.body.dataset.view = view;
  renderMobnav();
  if (view === 'stage') { scrollTranscript(true); }
}

function sendMessage() {
  const field = $('msg');
  if (!state || state.stage === 'closed') { toast('Совещание закрыто — сообщение не отправлено.'); return; }
  const files = pendingFiles.splice(0, pendingFiles.length);
  humanAction({ type: 'message', text: field.value, to: $('to').value, files: files });
  field.value = '';
  field.style.height = '40px';
}

/* «＋» — поставить сообщение в очередь, не отправляя раунд: набрать несколько мыслей и передать одним пакетом. */
function enqueueMessage() {
  const field = $('msg');
  const text = String(field.value || '').trim();
  const files = pendingFiles.slice();
  if (!text && !files.length) { toast('Сначала напишите сообщение или прикрепите файл.'); return; }
  if (!state || state.stage === 'closed') { toast('Совещание закрыто — очередь не нужна.'); return; }
  pendingFiles.splice(0, pendingFiles.length);
  queueAction({ type: 'message', text: text, to: $('to').value, files: files });
  field.value = '';
  field.style.height = '40px';
  field.focus();
}

function closeMeeting() {
  if (state.stage === 'closed') { toast('Совещание уже закрыто.'); return; }
  closeDialog();
}

function runAction(button) {
  const act = button.dataset.act;
  const data = button.dataset;
  if (act === 'approve-agenda') { humanAction({ type: 'approve_agenda' }); }
  if (act === 'approve-hr') { humanAction({ type: 'approve_hr', ref: data.ref }); }
  if (act === 'decline-hr') { humanAction({ type: 'decline_hr', ref: data.ref }); }
  if (act === 'approve-decision') { humanAction({ type: 'approve_decision', ref: data.id }); }
  if (act === 'veto-decision') { humanAction({ type: 'veto_decision', ref: data.id }); }
  if (act === 'restore-item') {
    const item = state.agenda.items.find(function (it) { return it.n === Number(data.n); });
    if (item) { item.status = 'open'; save(); renderAll(); }
  }
  if (act === 'add-item') {
    const n = state.agenda.items.reduce(function (max, it) { return Math.max(max, it.n); }, 0) + 1;
    state.agenda.items.push({ n: n, text: 'Новый пункт повестки', roles: [], status: 'open' });
    renderPanel();
    const input = $('panelBody').querySelector('input[data-n="' + n + '"]');
    if (input) { input.focus(); input.select(); }
  }
  if (act === 'del-item') {
    state.agenda.items = state.agenda.items.filter(function (it) { return it.n !== Number(data.n); });
    save();
    renderPanel();
  }
  if (act === 'toggle-role') {
    const item = state.agenda.items.find(function (it) { return it.n === Number(data.n); });
    if (item) {
      const idx = item.roles.findIndex(function (r) { return keyOf(r) === data.key; });
      if (idx >= 0) { item.roles.splice(idx, 1); } else { item.roles.push(roleRef(data.key)); }
      save();
      renderPanel();
    }
  }
  if (act === 'request-role') { requestRoleDialog(); }
  if (act === 'resume') {
    if (!launchConfig) { toast('Нет вшитого пакета запуска — откройте совещание по ссылке или создайте новое.'); return; }
    startMeeting(launchConfig);
  }
  if (act === 'drop-queued') {
    state.queue = state.queue.filter(function (m) { return m.id !== data.id; });
    save();
    renderAll();
  }
  if (act === 'copy-request' && state.pending) {
    copyText(JSON.stringify(state.pending)).then(function (ok) { toast(ok ? 'Пакет раунда ' + state.pending.round + ' скопирован — вставьте его в чат ИИ.' : 'Не удалось скопировать — выделите текст пакета вручную', ok ? 'ok' : 'err'); });
  }
  if (act === 'goto-bridge') { switchTab('bridge'); setView('panel'); }
  if (act === 'apply-response') {
    const field = $('respText');
    const parsed = parsePacket(field ? field.value : state.respDraft);
    if (parsed.error) { toast(parsed.error, 'err'); return; }
    applyResponse(parsed.packet, false);
  }
  if (act === 'paste-response') {
    if (!navigator.clipboard || !navigator.clipboard.readText) { toast('Чтение буфера недоступно — вставьте пакет в поле вручную.'); return; }
    navigator.clipboard.readText().then(function (text) {
      state.respDraft = text;
      switchTab('bridge');
      $('respText').value = text;
    }).catch(function () { toast('Нет доступа к буферу — вставьте пакет в поле вручную.'); });
  }
  if (act === 'set-mode') {
    state.mode = data.mode;
    state.pending = null;
    save();
    renderAll();
    toast(data.mode === 'demo' ? 'Демо-режим: отвечает встроенный сценарий, а не модель.' : 'Режим моста: пакет раунда нужно передать в чат ИИ.', data.mode === 'demo' ? 'err' : 'ok');
  }
  if (act === 'skip') { skipPlayback = true; }
  if (act === 'net-retry' && state && state.pending) { netSendRound(state.pending); }
  /* v1.9.8: адресация роли одной кнопкой с её реплики — «кому» ставится сам, ввод в фокусе. */
  if (act === 'quote-role') {
    const key = data.id;
    const sel = $('to');
    if (Array.prototype.some.call(sel.options, function (o) { return o.value === key; })) { sel.value = key; }
    $('msg').focus();
    toast('Адресат в поле «Кому»: ' + infoOf(roleRef(key)).title, 'ok');
  }
  /* v1.9.8: кнопка «новые реплики» — к последним сообщениям и снять счётчик. */
  if (act === 'jump-new') { scrollTranscript(true); }
  if (act === 'close') { closeMeeting(); }
  if (act.indexOf('say:') === 0) {
    $('msg').value = act.slice(4);
    sendMessage();
  }
}

function manualConfig() {
  const isNew = $('lfNew').checked;
  const team = isNew ? KICKOFF_L1.map(function (slug) { return { slug: slug, layer: 1 }; }) : ['business-analyst', 'system-architect', 'frontend-developer', 'backend-developer', 'qa-engineer'].map(function (slug) { return { slug: slug, layer: 2 }; });
  return {
    kind: 'launch',
    meeting: { id: 'M-0000', type: $('lfType').value },
    project: { id: null, name: $('lfName').value.trim() || 'Проект без названия', new: isNew, profile: $('lfProfile').value, lifecycle_stage: isNew ? 'intake' : 'development' },
    mode: netToken() ? 'online' : 'bridge',
    participants: team.concat(CORE_L2.map(function (slug) { return { slug: slug, layer: 2 }; }))
  };
}

function demoConfig() {
  return {
    kind: 'launch',
    meeting: { id: 'M-0000', type: 'kickoff' },
    project: { id: null, name: 'Трекер привычек', new: true, profile: 'M', lifecycle_stage: 'intake' },
    mode: 'demo',
    participants: KICKOFF_L1.map(function (slug) { return { slug: slug, layer: 1 }; }).concat(CORE_L2.map(function (slug) { return { slug: slug, layer: 2 }; }))
  };
}

function readLaunchConfig() {
  const node = $('meeting-launch');
  if (!node) { return null; }
  let cfg = null;
  try { cfg = JSON.parse(node.textContent || 'null'); } catch (err) { return null; }
  if (!cfg || cfg.kind !== 'launch' || !cfg.meeting || !cfg.meeting.id || !cfg.project || !cfg.project.name) { return null; }
  if (!Array.isArray(cfg.participants) || !cfg.participants.length) { return null; }
  return cfg;
}

function startMeeting(cfg) {
  const fresh = newState(cfg);
  /* Правда — на сервере моста (v1.7.0): окно могли открыть в другой вкладке или после перезапуска —
   * берём файл правды оттуда, локальных сохранений в браузере больше нет. */
  let stored = NET.serverState;
  restored = !!(stored && stored.schema === 'zai-meeting-state/1' && Array.isArray(stored.log));
  state = restored ? stored : fresh;
  if (!Array.isArray(state.queue)) { state.queue = []; }   /* сохранения версии до 1.1.0 — очереди ещё не было */
  if (!state.qid) { state.qid = 0; }
  if (typeof state.roleChain !== 'number') { state.roleChain = 0; }   /* раунды ролей (v1.9.0) */
  if (!Array.isArray(state.files)) { state.files = []; }
  if (!state.roleStatus) { state.roleStatus = {}; }
  /* Файл правды мог прийти неполным (старое сохранение, чужое окно): добираем недостающие поля. */
  if (!Array.isArray(state.hr)) { state.hr = []; }
  if (!Array.isArray(state.log)) { state.log = []; }
  if (!Array.isArray(state.transcript)) { state.transcript = []; }
  if (!Array.isArray(state.decisions)) { state.decisions = []; }
  if (!Array.isArray(state.tasks)) { state.tasks = []; }
  if (!Array.isArray(state.participants)) { state.participants = fresh.participants; }
  if (!state.meeting) { state.meeting = fresh.meeting; }
  if (!state.project) { state.project = fresh.project; }
  if (!state.agenda || !Array.isArray(state.agenda.items)) { state.agenda = { status: 'none', items: [] }; }
  /* Сохранения v1.1.0: элементы очереди без номеров и отправителя — приводим к формату 1.2.0. */
  state.queue = state.queue.map(function (m, i) {
    if (m && m.id && m.from) { return m; }
    return { id: 'Q-' + (i + 1), from: { slug: 'human' }, to: null, text: String(m.text || ''), added_round: state.round || 1, status: 'pending' };
  });
  state.qid = Math.max(state.qid, state.queue.length);
  playing = false;
  activeTab = 'agenda';
  document.body.dataset.view = 'stage';
  document.body.classList.remove('panel-open');
  $('launchView').hidden = true;
  $('app').hidden = false;
  if (restored) {
    rebuildTranscript();
    toast('Совещание восстановлено после перезагрузки.');
  } else {
    $('transcript').innerHTML = '';
    $('transcript').appendChild(emptyNode());
  }
  /* Токен сессии храним в состоянии: перезагрузка и «открыть в новой вкладке» продолжают ту же сессию моста. */
  if (netToken()) { state.token = netToken(); }
  save();
  renderAll();
  scrollTranscript(true);
  netStart();
  netMaybeAdopt();
  if (window.innerWidth > 740) { $('msg').focus(); }
}

function init() {
  const dead = $('jsDead');
  if (dead && dead.parentNode) { dead.parentNode.removeChild(dead); }
  applyTheme();
  $('btnHelp').innerHTML = icon('help');
  $('btnPanel').innerHTML = icon('panel');
  $('btnMenu').innerHTML = icon('menu');
  $('btnSearch').innerHTML = icon('search');
  $('searchClose').innerHTML = icon('x');
  $('attachIcon').innerHTML = icon('attach');
  $('lfType').innerHTML = Object.keys(MEETING_TYPES).map(function (t) { return '<option value="' + t + '">' + esc(MEETING_TYPES[t]) + '</option>'; }).join('');
  $('launchScheme').innerHTML = schemeSvg();

  launchConfig = readLaunchConfig();

  /* Онлайн-мост: ссылка с токеном заменяет вшитый пакет запуска — конфиг и файл правды приходят с сервера. */
  if (!launchConfig && netToken()) {
    netLaunch().then(function (cfg) {
      if (cfg) {
        launchConfig = cfg;
        try { startMeeting(cfg); } catch (err) { showFatal('Совещание не открылось', err); }
      } else {
        toast('Не удалось получить совещание по ссылке: она устарела или сервер моста недоступен.', 'err');
      }
    });
  }

  /* Окно без ссылки-токена и без вшитого пакета остаётся на стартовом экране (v1.7.0):
   * хранения в браузере нет, «потерянные» локальные совещания исключены — правда живёт на мосту. */

  $('launchForm').addEventListener('submit', function (e) {
    e.preventDefault();
    if (!$('lfName').value.trim()) { $('lfName').focus(); toast('Укажите название проекта.', 'err'); return; }
    const cfg = manualConfig();
    launchConfig = null;
    startMeeting(cfg);
  });
  $('lfDemo').addEventListener('click', function () { startMeeting(demoConfig()); });
  $('btnTheme').addEventListener('click', function () {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    $('btnTheme').innerHTML = icon(next === 'dark' ? 'sun' : 'moon');
  });
  $('btnHelp').addEventListener('click', helpDialog);
  $('btnMenu').addEventListener('click', menuDialog);
  $('btnSearch').addEventListener('click', openSearch);
  $('searchClose').addEventListener('click', closeSearch);
  $('searchBox').addEventListener('input', function () { searchQuery = this.value; applySearchFilter(); });
  /* v1.9.8: возврат во вкладку снимает счётчик непрочитанных; прокрутка к низу прячет «новые реплики». */
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && state) { unread = 0; renderTop(); updateNewMsgs(); }
  });
  $('transcript').addEventListener('scroll', updateNewMsgs);
  $('btnPanel').addEventListener('click', function () { setView('panel'); switchTab('bridge'); });
  $('backdrop').addEventListener('click', function () { setView('stage'); });
  $('send').addEventListener('click', sendMessage);
  $('enqueue').addEventListener('click', enqueueMessage);
  $('attach').addEventListener('click', function () { $('fileInput').click(); });
  $('fileInput').addEventListener('change', function (e) {
    uploadFiles(e.target.files);
    e.target.value = '';
  });
  /* Вставка скриншота из буфера обмена (Ctrl+V в поле ввода): картинка уходит на мост файлом и прикрепляется к сообщению. */
  $('msg').addEventListener('paste', function (e) {
    if (!e.clipboardData) { return; }
    const images = Array.prototype.filter.call(e.clipboardData.items || [], function (it) {
      return it && it.kind === 'file' && it.type && it.type.indexOf('image/') === 0;
    });
    if (!images.length) { return; }
    e.preventDefault();
    const stamp = new Date();
    const pad = function (n) { return (n < 10 ? '0' : '') + n; };
    const base = 'скриншот-' + stamp.getFullYear() + pad(stamp.getMonth() + 1) + pad(stamp.getDate()) +
      '-' + pad(stamp.getHours()) + pad(stamp.getMinutes()) + pad(stamp.getSeconds());
    const files = images.map(function (it, i) {
      const raw = it.getAsFile();
      if (!raw) { return null; }
      const ext = (raw.type.split('/')[1] || 'png').replace(/[^a-z0-9]/g, '') || 'png';
      const named = base + (images.length > 1 ? '-' + (i + 1) : '') + '.' + ext;
      try { return new File([raw], named, { type: raw.type }); } catch (err) { return raw; }
    }).filter(Boolean);
    if (files.length) { uploadFiles(files); }
  });
  $('msg').addEventListener('input', function () { this.style.height = '40px'; this.style.height = Math.min(this.scrollHeight, 132) + 'px'; });
  $('msg').addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  });

  document.addEventListener('click', function (e) {
    const tabBtn = e.target.closest('[data-tab]');
    if (tabBtn) { switchTab(tabBtn.dataset.tab); return; }
    const viewBtn = e.target.closest('#mobnav [data-view]');
    if (viewBtn) { setView(viewBtn.dataset.view); return; }
    const say = e.target.closest('[data-say]');
    if (say) { $('msg').value = say.dataset.say; sendMessage(); return; }
    const removeFile = e.target.closest('[data-file-remove]');
    if (removeFile) {
      pendingFiles = pendingFiles.filter(function (f) { return f.id !== removeFile.dataset.fileRemove; });
      renderAttachBar();
      return;
    }
    const member = e.target.closest('.member');
    if (member && member.dataset.key) { openRoleCard(member.dataset.key); return; }
    const actBtn = e.target.closest('[data-act]');
    if (actBtn) { runAction(actBtn); }
  });
  document.addEventListener('input', function (e) {
    const field = e.target;
    if (field.dataset && field.dataset.edit === 'text') {
      const item = state && state.agenda.items.find(function (it) { return it.n === Number(field.dataset.n); });
      if (item) { item.text = field.value; save(); }
    }
    if (field.id === 'respText' && state) { state.respDraft = field.value; }
  });
  document.addEventListener('change', function (e) {
    if (e.target.id === 'tplSel' && e.target.value) {
      state.agenda.items = AGENDA_TEMPLATES[e.target.value].map(function (tpl, i) {
        return { n: i + 1, text: tpl.text, roles: tpl.roles.map(function (r) { return { slug: r[0], layer: r[1] }; }), status: 'open' };
      });
      save();
      renderPanel();
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      const top = $('modals').lastElementChild;
      if (top) { top.remove(); }
      else if ($('searchLine') && !$('searchLine').hidden) { closeSearch(); }
      else if (document.body.classList.contains('panel-open')) { setView('stage'); }
    }
    /* v1.9.8: «/» открывает поиск по стенограмме, когда курсор не в поле ввода. */
    if (e.key === '/' && state && document.activeElement &&
        !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) {
      e.preventDefault();
      openSearch();
    }
  });
  document.addEventListener('paste', function (e) {
    if (!state || e.target.id === 'respText' || e.target.closest('#impText')) { return; }
    const text = e.clipboardData ? e.clipboardData.getData('text') : '';
    const parsed = parsePacket(text);
    if (parsed.packet && parsed.packet.kind === 'response') {
      state.respDraft = text;
      switchTab('bridge');
      setView('panel');
      $('respText').value = text;
      toast('Найден пакет ответа ИИ — нажмите «Применить ответ».');
    }
  });

  /* Стартуем последним: все слушатели уже висят, кнопки живы даже при ошибке старта. */
  if (launchConfig) {
    try { startMeeting(launchConfig); } catch (err) { showFatal('Совещание не открылось', err); }
  }
  try { renderResume(); } catch (err) { /* список сохранений не критичен */ }
  try { renderActiveMeeting(); } catch (err) { /* карточка активного совещания не критична */ }
}

try { init(); } catch (err) { showFatal('Запуск интерфейса', err); }
