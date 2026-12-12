/* ========== 2. Состояние и утилиты ========== */
let state = null;        // состояние совещания
let playing = false;     // идёт проигрывание событий ответного пакета
let pendingFiles = [];   // файлы, прикреплённые к ещё не отправленному сообщению
let activeTab = 'agenda';
let restored = false;
let unread = 0;         // непрочитанные реплики, пока окно свёрнуто — счётчик живёт в заголовке вкладки (v1.9.8)
let missed = 0;         // реплики, пришедшие, когда стенограмма прокручена вверх — кнопка «новые реплики» (v1.9.8)
let searchQuery = '';   // активный поиск по стенограмме (v1.9.8)

function keyOf(role) {
  if (!role || role.slug === 'human') { return '0:human'; }
  return (role.layer === 1 ? '1:' : '2:') + role.slug;
}

function infoOf(role) {
  const key = keyOf(role);
  if (key === '0:human') { return { key: key, slug: 'human', layer: 0, title: 'Вы', sub: 'человек' }; }
  const table = role.layer === 1 ? L1 : L2;
  const row = table[role.slug];
  if (row) { return { key: key, slug: role.slug, layer: role.layer, title: row[0], sub: role.layer === 1 ? 'слой 1 · ' + row[1] : 'слой 2 · зона ' + row[1] }; }
  return { key: key, slug: role.slug, layer: role.layer, title: role.title || role.slug, sub: 'слой ' + role.layer };
}

function roleRef(key) {
  if (key === '0:human') { return { slug: 'human', layer: 0 }; }
  const parts = key.split(':');
  return { slug: parts[1], layer: Number(parts[0]) };
}

function initials(title) {
  const words = String(title).replace(/[«»"]/g, '').split(/\s+/).filter(Boolean);
  if (words.length === 1) { return words[0].slice(0, 2).toUpperCase(); }
  return (words[0][0] + words[1][0]).toUpperCase();
}

function avatarHtml(key, cls) {
  const info = infoOf(roleRef(key));
  const layerCls = info.layer === 0 ? 'human' : (info.layer === 1 ? 'l1' : 'l2');
  return '<span class="avatar ' + layerCls + ' ' + (cls || '') + '" title="' + esc(info.title) + '" aria-hidden="true">' + esc(initials(info.title)) + '</span>';
}

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function el(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html.trim();
  return tpl.content.firstElementChild;
}

function $(id) { return document.getElementById(id); }

function fmtTime(ts) {
  const d = new Date(ts || Date.now());
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

function today() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function reduceMotion() {
  return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function newState(cfg) {
  return {
    schema: 'zai-meeting-state/1',
    meeting: { id: cfg.meeting.id, type: cfg.meeting.type },
    project: {
      id: cfg.project.id || null,
      name: cfg.project.name,
      new: !!cfg.project.new,
      profile: cfg.project.profile || 'M',
      lifecycle_stage: cfg.project.lifecycle_stage || 'intake'
    },
    mode: cfg.mode || 'bridge',
    stage: 'awaiting_first_message',
    round: 0,
    awaiting: 'message',
    hint: 'Совещание открыто. Роли в зале и ждут вашего первого сообщения.',
    participants: cfg.participants.map(function (p) {
      return { slug: p.slug, layer: p.layer, status: 'seated', round: 0 };
    }),
    agenda: { status: 'none', items: [] },
    decisions: [],
    tasks: [],
    hr: [],
    queue: [],
    qid: 0,
    roleChain: 0,
    files: [],
    roleStatus: {},
    log: [],
    transcript: [],
    pending: null,
    demo: { step: 'first', flags: {} },
    started: Date.now(),
    closed: null,
    summary: ''
  };
}

function save() {
  /* Ничего не храним в браузере (v1.7.0): правда совещания живёт на сервере моста — файлом,
   * оттуда она попадает в песочницу и GitHub. Сохранение = синхронизация с мостом. */
  state.updated = Date.now();
  netScheduleSync();
}

/* Хранение в браузере выключено: список «сохранённых совещаний» пуст по определению.
 * Вернуться к совещанию можно по ссылке /m/{токен} или картой активного совещания на старте. */
function savedMeetings() {
  return [];
}

function resumeItem(cfg) {
  return '<div class="resume-item"><div class="resume-text"><b>Из чата: ' + esc(cfg.project.name) + '</b><small>Открыть в ожидании первого сообщения</small></div>' +
    '<button class="btn btn-primary" type="button" data-act="resume">Продолжить</button>' +
    '</div>';
}

function renderResume() {
  const box = $('resumeBox');
  const html = launchConfig ? resumeItem(launchConfig) : '';
  box.hidden = !html;
  $('resumeItems').innerHTML = html || '';
}

function showLaunch() {
  playing = false;
  skipPlayback = true;
  $('modals').innerHTML = '';
  $('app').hidden = true;
  $('launchView').hidden = false;
  document.body.classList.remove('panel-open');
  document.title = 'Совещание — запуск';
  renderResume();
  try { renderActiveMeeting(); } catch (err) { /* карточка активного совещания не критична */ }
}

function isSeated(key) {
  return state.participants.some(function (p) { return keyOf(p) === key && p.status !== 'absent' && p.status !== 'pending'; });
}

function seatedKeys() {
  return state.participants.filter(function (p) { return p.status !== 'absent' && p.status !== 'pending'; }).map(keyOf);
}

function hallCount() {
  return state.participants.filter(function (p) { return p.status === 'seated' || p.status === 'speaking'; }).length;
}

function pendingHr() {
  return state.hr.filter(function (h) { return h.status === 'proposed'; });
}

function stageIndex(id) {
  return STAGES.findIndex(function (s) { return s.id === id; });
}

