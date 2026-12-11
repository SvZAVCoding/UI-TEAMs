/* ========== 6. Демо-сценарий ========== */
/* Отвечает теми же пакетами событий, что и ИИ в режиме моста. Тексты — встроенный пример на проекте «Трекер привычек», а не результат модели. */
function R1(slug) { return { slug: slug, layer: 1 }; }
function R2(slug) { return { slug: slug, layer: 2 }; }
function seated2(slug) { return isSeated('2:' + slug); }

function reply(role, lead, blocks, light) {
  return { type: 'role_reply', role: role, text: lead, blocks: blocks || null, status_light: light || null };
}

function nudge(text) {
  return reply(R2('producer'), text, { status: 'green', fact: 'Повестка и решения — на панели справа', task: 'нет', request: 'человек — следующее действие по подсказке' }, 'green');
}

const DEMO_AGENDA = [
  { n: 1, text: 'Ценность продукта и критерии успеха', roles: [R1('product-owner'), R1('idea-generator')] },
  { n: 2, text: 'Архитектура и стек: модули и контракты', roles: [R1('architect')] },
  { n: 3, text: 'Риски и стратегия проверки качества', roles: [R1('critic'), R1('qa-engineer')] },
  { n: 4, text: 'Кадровый план: зоны, задачи и роли исполнителей', roles: [R1('ops-hr'), R2('hr-department')] },
  { n: 5, text: 'План первого релиза и ворота', roles: [R2('producer')] }
];

const DEMO_HR = [
  { id: 'RR-9001', slug: 'frontend-developer', zone: 'frontend', reason: 'Зоны «отметки и серия дней» и «статистика за неделю» — две задачи, исполнителя во фронтенде нет', score: 91 },
  { id: 'RR-9002', slug: 'backend-developer', zone: 'backend', reason: 'Модуль хранения привычек и отметок — исполнителя в бэкенде нет', score: 88 },
  { id: 'RR-9003', slug: 'qa-engineer', zone: 'quality', reason: 'Приёмка задач и CI-гейт проекта — нужна роль слоя 2 по качеству', score: 94 }
];

const DEMO_TASKS = [
  { id: 'T-0000-001', title: 'Реализовать хранение привычек и отметок: модель, миграцию, REST-эндпоинты', slug: 'backend-developer', zone: 'backend', acceptance: 'Эндпоинты привычек и отметок покрыты тестами на 100 %, CI зелёный' },
  { id: 'T-0000-002', title: 'Собрать интерфейс списка привычек: отметка выполнения и серия дней', slug: 'frontend-developer', zone: 'frontend', acceptance: 'Страница отмечает привычку без перезагрузки, серия дней считается верно, 3 сценария E2E зелёные' },
  { id: 'T-0000-003', title: 'Подготовить приёмку: тест-план и матрица трассировки критериев брифа', slug: 'qa-engineer', zone: 'quality', acceptance: 'Каждый критерий брифа сведён с тестом, тест-план лежит в репозитории проекта' },
  { id: 'T-0000-004', title: 'Добавить экспорт и импорт данных в JSON', slug: 'backend-developer', zone: 'backend', acceptance: 'Экспортированный файл восстанавливается импортом без потерь (тест кругового обмена)' }
];

const DEMO_START = {
  'backend-developer': ['Создан репозиторий проекта и каркас: модель привычки, миграция SQLite', 35],
  'frontend-developer': ['Каркас страницы привычек: разметка и стили без логики', 20],
  'qa-engineer': ['Черновик тест-плана: 5 критериев брифа выписаны в матрицу трассировки', 25]
};

function taskEvent(t) {
  return { type: 'task', id: t.id, title: t.title, owner: R2(t.slug), zone: t.zone, acceptance: t.acceptance, task_status: 'todo' };
}

function demoOpening() {
  return [
    { type: 'system', text: 'Продюсер получил первое сообщение и открывает кикофф.' },
    { type: 'project', project: { id: 'P-0000', name: 'Трекер привычек', new: true, profile: 'M', lifecycle_stage: 'intake' } },
    reply(R2('producer'), 'Открываю кикофф по первому сообщению человека.',
      { status: 'green', fact: 'Проект «Трекер привычек»: профиль M, стадия intake, репозитория проекта ещё нет', task: 'нет', request: 'человек — утвердить повестку кикоффа' }, 'green'),
    reply(R1('flow-coordinator'), 'Очередь совещания открыта — она двусторонняя.',
      { status: 'green', fact: 'Вы и роли пишете в любой момент: сообщения получают номера Q-N и статусы в панели «Очередь»; я передаю их адресатам в порядке поступления и не даю ролям перебивать друг друга', task: 'слежу, чтобы у каждой роли было не больше 2 активных задач', request: 'нет' }, 'green'),
    { type: 'agenda_proposal', items: DEMO_AGENDA },
    { type: 'stage', stage: 'agenda' }
  ];
}

function demoDiscussion() {
  return [
    { type: 'system', text: 'Повестка утверждена. Роли говорят по пунктам — каждый по своей зоне.' },
    reply(R1('flow-coordinator'), 'Передаю слово по пунктам повестки.',
      { status: 'green', fact: 'Порядок: владелец продукта → архитектор → критик и качество → кадры; очередь сообщений пуста', task: 'нет', request: 'нет' }, 'green'),
    reply(R1('product-owner'), 'Пункт 1: для кого продукт и как измерим успех.',
      { status: 'green', fact: 'Пользовательская история: «отметить привычку за 3 секунды и увидеть серию дней». Критерий успеха — пользователь отмечает привычку 7 дней подряд', task: 'прошу выдать задачу на бриф проекта', request: 'архитектор — подтвердить, что офлайн-режим в v1.0 не нужен' }, 'green'),
    reply(R1('idea-generator'), 'Пункт 1: варианты первой версии.',
      { status: 'green', fact: 'Рассмотрены три варианта: трекер привычек, планирователь дня, дневник настроения; выбран трекер — самая короткая петля пользователя', task: 'нет', request: 'нет' }, 'green'),
    reply(R1('architect'), 'Пункт 2: устройство и стек.',
      { status: 'yellow', fact: 'Три модуля: хранение привычек, отметки и серия дней, статистика за неделю. Стек: Python и SQLite на сервере, статическая страница без сборки', task: 'нет', request: 'критик — проверить риск отказа от сборки фронтенда' }, 'yellow'),
    reply(R1('critic'), 'Пункт 3: возражение по фронтенду.',
      { status: 'yellow', fact: 'Против страницы без сборки при росте интерфейса: после 5–6 экранов код трудно поддерживать. Предлагаю: в v1.0 оставить страницу без сборки, переход на сборку записать в бэклог v1.1', task: 'нет', request: 'человек — подтвердить это решение по фронтенду' }, 'yellow'),
    reply(R1('qa-engineer'), 'Пункт 3: ворота качества платформы.',
      { status: 'green', fact: 'Ворота платформы: покрытие тестами 100 %, у каждой задачи критерий приёмки, CI зелёный', task: 'нет', request: 'отдел кадров — назначить инженера по качеству слоя 2' }, 'green'),
    reply(R1('ops-hr'), 'Пункт 4: кадровый разрыв.',
      { status: 'yellow', fact: 'Для плана нужны зоны backend, frontend и quality — в зале нет ни одной роли слоя 2 по этим зонам', task: 'нет', request: 'отдел кадров — закрыть кадровый разрыв' }, 'yellow'),
    reply(R2('hr-department'), 'Пункт 4: пул ролей проверен, кандидаты найдены.',
      { status: 'yellow', fact: 'В пуле есть три подходящие роли, все выпускники Академии; дублирования зон нет', task: 'готова провести назначение по трём запросам', request: 'человек — решить по каждому кандидату' }, 'yellow'),
    DEMO_HR.map(function (h) { return { type: 'hr_proposal', id: h.id, role: R2(h.slug), reason: h.reason, source: 'gap' }; }),
    { type: 'stage', stage: 'discussion' }
  ].reduce(function (all, item) { return all.concat(item); }, []);
}

function demoHrResult(action) {
  const h = DEMO_HR.find(function (x) { return x.id === action.ref; });
  const role = h ? R2(h.slug) : normalizeRole({ slug: action.ref });
  return [{ type: 'hr_result', id: action.ref, hr_decision: action.type === 'approve_hr' ? 'approved' : 'declined', role: role, academy_score: h ? h.score : 85 }];
}

function demoWork() {
  const approved = state.hr.filter(function (h) { return h.status === 'approved'; }).length;
  const events = [{ type: 'system', text: approved ? 'Кадровый разрыв закрыт: выпускники Академии в зале и готовы к задачам.' : 'Кандидаты отклонены: задачи останутся без исполнителей.' }];
  events.push({ type: 'decision', id: 'D-01', text: 'Утвердить бриф «Трекер привычек» v1.0: отметка привычки, серия дней и статистика за неделю', owner: R2('producer'), due: null, decision_status: 'accepted' });
  events.push({ type: 'decision', id: 'D-02', text: 'Принять архитектуру из трёх модулей на Python и SQLite со статической страницей без сборки', owner: R1('architect'), due: null, decision_status: 'accepted' });
  events.push({ type: 'decision', id: 'D-03', text: 'Оставить в v1.0 страницу без сборки; переход на сборку фронтенда внести в бэклог v1.1', owner: R1('critic'), due: null, decision_status: 'proposed' });
  DEMO_TASKS.forEach(function (t) { events.push(taskEvent(t)); });
  DEMO_TASKS.forEach(function (t) {
    if (seated2(t.slug) && DEMO_START[t.slug]) {
      events.push({ type: 'task_update', id: t.id, task_status: 'in_progress', progress: DEMO_START[t.slug][1], note: DEMO_START[t.slug][0] });
    }
  });
  events.push(reply(R2('producer'), 'Решения записаны, задачи на доске — исполнители начали работу.',
    { status: 'green', fact: 'Записаны решения D-01–D-03, на доске ' + DEMO_TASKS.length + ' задачи', task: 'нет', request: 'человек — утвердить решение D-03 по фронтенду и задать следующий вопрос залу' }, 'green'));
  return events;
}

function demoProgress() {
  const events = [];
  if (seated2('backend-developer')) {
    events.push(reply(R2('backend-developer'), 'Задача T-0000-001 готова к проверке.',
      { status: 'green', fact: 'Эндпоинты привычек и отметок готовы: 14 тестов, покрытие 96 %, остался импорт JSON', task: 'беру T-0000-004', request: 'нет' }, 'green'));
    events.push({ type: 'task_update', id: 'T-0000-001', task_status: 'review', progress: 90, note: 'Открыт PR: 14 тестов зелёные, ждёт проверки качества' });
  }
  if (seated2('frontend-developer')) {
    events.push(reply(R2('frontend-developer'), 'Отметка работает, серия дней ждёт API.',
      { status: 'yellow', fact: 'Отметка привычки работает; серия дней считается на сервере — жду эндпоинт задачи T-0000-001', task: 'прошу проверить T-0000-001', request: 'QA-инженер — принять T-0000-001' }, 'yellow'));
    events.push({ type: 'task_update', id: 'T-0000-002', task_status: 'in_progress', progress: 60, note: 'Логика отметки готова, серия дней подключается к API' });
  }
  if (seated2('backend-developer') && seated2('frontend-developer')) {
    events.push({ type: 'dispute', question: 'Считать серию дней на сервере или в браузере?', resolution: 'producer', positions: [
      { role: R2('backend-developer'), fact: 'правило серии одно для всех устройств, если считать на сервере', proposal: 'считать на сервере и отдавать готовое число в API' },
      { role: R2('frontend-developer'), fact: 'счёт в браузере работает без сети и не требует запроса', proposal: 'считать в браузере по локальным отметкам' }
    ] });
    events.push(reply(R1('flow-coordinator'), 'Спор зафиксирован, решение за продюсером.',
      { status: 'yellow', fact: 'Две позиции по серии дней: сервер против браузера, у каждой свои данные', task: 'нет', request: 'продюсер — принять решение по данным' }, 'yellow'));
    events.push({ type: 'decision', id: 'D-04', text: 'Считать серию дней на сервере и отдавать готовое число в API; в браузере только показывать', owner: R2('producer'), due: null, decision_status: 'accepted' });
  }
  if (seated2('qa-engineer')) {
    events.push({ type: 'task_update', id: 'T-0000-003', task_status: 'in_progress', progress: 50, note: 'Матрица трассировки: 3 из 5 критериев брифа сведены с тестами' });
    if (seated2('backend-developer')) {
      events.push(reply(R2('qa-engineer'), 'PR задачи T-0000-001 принят.',
        { status: 'green', fact: 'PR задачи T-0000-001 принят: покрытие выше порога, докстринги по стандарту', task: 'беру проверку T-0000-002 после доработки', request: 'нет' }, 'green'));
      events.push({ type: 'task_update', id: 'T-0000-001', task_status: 'done', progress: 100, note: 'PR слит в main, CI зелёный' });
    }
  }
  if (seated2('qa-engineer') && seated2('backend-developer')) {
    /* Очередь ролей: сообщение от роли в очередь + статусы параллельной работы (событие queue v1.2.0). */
    const qid = 500 + (state.round || 0);
    const humanPending = (state.queue || []).filter(function (m) { return m.status === 'pending' && m.from && m.from.slug === 'human'; });
    events.push({
      type: 'queue',
      queue: humanPending.map(function (m) { return { id: m.id, from: m.from, text: m.text, status: 'routed', added_round: m.added_round || state.round }; }).concat([
        { id: 'Q-' + qid, from: { slug: 'qa-engineer', layer: 2 }, to: { slug: 'backend-developer', layer: 2 }, text: 'Проверь миграцию до вечера — встрою эту проверку в тест-план', added_round: state.round, status: 'routed' }
      ]),
      role_status: [
        { role: R2('backend-developer'), status: 'replied' },
        { role: R2('frontend-developer'), status: 'thinking' }
      ],
      coordinator_note: 'Передано ' + (humanPending.length + 1) + ': ваши вопросы — по адресатам; поручение QA — бэкенду, ответ в следующем раунде; фронтенд формирует ответ'
    });
  }
  const stuck = DEMO_TASKS.filter(function (t) { return !seated2(t.slug); });
  stuck.forEach(function (t) { events.push({ type: 'task_update', id: t.id, task_status: 'blocked', progress: 0, note: 'Исполнитель не подключён — задача стоит' }); });
  if (stuck.length) {
    events.push(reply(R2('producer'), 'Часть задач стоит без исполнителей.',
      { status: 'yellow', fact: 'Задач без исполнителя: ' + stuck.length + ' (зоны ' + stuck.map(function (t) { return t.zone; }).filter(function (z, i, a) { return a.indexOf(z) === i; }).join(', ') + ')', task: 'нет', request: 'человек — запросить роли кнопкой «Запросить роль» в блоке отдела кадров' }, 'yellow'));
  }
  return events;
}

function demoFinish() {
  const events = [];
  if (seated2('backend-developer')) {
    events.push({ type: 'task_update', id: 'T-0000-004', task_status: 'done', progress: 100, note: 'Тест «экспорт → импорт» без потерь зелёный' });
  }
  if (seated2('frontend-developer')) {
    events.push({ type: 'task_update', id: 'T-0000-002', task_status: 'review', progress: 95, note: 'Серия дней подключена к API, 3 сценария E2E зелёные' });
  }
  if (seated2('qa-engineer')) {
    events.push({ type: 'task_update', id: 'T-0000-003', task_status: 'done', progress: 100, note: 'Все 5 критериев брифа сведены с тестами, тест-план в репозитории проекта' });
  }
  events.push({ type: 'decision', id: 'D-05', text: 'Готовить релиз v1.0.0 после приёмки задач T-0000-001 – T-0000-004: ворота release-gate по подписи человека', owner: R2('producer'), due: null, decision_status: 'accepted' });
  state.agenda.items.forEach(function (it) { events.push({ type: 'agenda_update', n: it.n, item_status: 'closed' }); });
  events.push({ type: 'system', text: 'Все пункты повестки закрыты решениями или задачами.' });
  events.push({ type: 'stage', stage: 'reports' });
  return events;
}

function demoClose() {
  const events = [];
  state.agenda.items.forEach(function (it) { if (it.status !== 'closed') { events.push({ type: 'agenda_update', n: it.n, item_status: 'deferred' }); } });
  if (state.agenda.items.some(function (it) { return it.status !== 'closed'; })) {
    events.push({ type: 'decision', id: 'D-90', text: 'Перенести незакрытые пункты повестки на следующее совещание', owner: R2('producer'), due: null, decision_status: 'accepted' });
  }
  const reports = [
    ['backend-developer', 'Хранение привычек и отметок, экспорт и импорт JSON: 21 тест, покрытие 100 %, PR слиты в main', 'сопровождение и исправления по отзывам', 'нет'],
    ['frontend-developer', 'Страница привычек: отметка без перезагрузки, серия дней из API, 3 сценария E2E зелёные', 'доработка статистики за неделю после приёмки', 'нет'],
    ['qa-engineer', 'Тест-план и матрица трассировки: 5 критериев брифа сведены с тестами; PR T-0000-001 принят', 'приёмка T-0000-002', 'нет']
  ];
  reports.forEach(function (r) {
    if (seated2(r[0])) { events.push({ type: 'report', role: R2(r[0]), done: r[1], next: r[2], blockers: r[3] }); }
  });
  events.push({ type: 'report', role: R1('flow-coordinator'), done: 'Очередь сообщений работала весь кикофф: реплики шли по одной, роли не перебивали друг друга; у каждой роли не больше 2 активных задач', next: 'проверить очередь на ежедневной синхронизации', blockers: 'нет' });
  events.push({ type: 'report', role: R2('hr-department'), done: 'Кадровый разрыв закрыт: ' + state.hr.filter(function (h) { return h.status === 'approved'; }).length + ' роли подключены, нагрузка не больше 2 активных задач на роль', next: 'сбор обратной связи по ролям на ретроспективе', blockers: 'нет' });
  events.push({ type: 'system', text: 'Протокол ' + state.meeting.id + ' готов к экспорту: Markdown и JSON — в меню «Экспорт протокола».' });
  events.push({ type: 'stage', stage: 'closed' });
  return events;
}

function demoRoleRequest(action) {
  const match = String(action.text || '').match(/«([^»]+)»/);
  const slug = Object.keys(L2).find(function (k) { return L2[k][0] === (match && match[1]); });
  const hr = state.hr.find(function (h) { return h.role.slug === slug; });
  if (!slug) {
    return [reply(R2('hr-department'), 'Не поняла, какая роль нужна.',
      { status: 'yellow', fact: 'В запросе нет названия роли из каталога студии', task: 'нет', request: 'человек — выбрать роль кнопкой «Запросить роль»' }, 'yellow')];
  }
  if (seated2(slug)) {
    return [reply(R2('hr-department'), 'Роль уже в зале.',
      { status: 'green', fact: L2[slug][0] + ' уже назначена на проект', task: 'нет', request: 'нет' }, 'green')];
  }
  if (hr && hr.status === 'proposed') {
    return [reply(R2('hr-department'), 'По этой роли уже есть предложение — решите его.',
      { status: 'yellow', fact: 'Запрос ' + hr.id + ' ждёт решения человека', task: 'нет', request: 'человек — подключить или отклонить кандидата' }, 'yellow')];
  }
  return [
    { type: 'hr_proposal', id: 'RR-90' + String(state.hr.length + 1), role: R2(slug), reason: 'Запрос человека: ' + String(action.text || '').split(':').slice(1).join(':').trim(), source: 'new_task' },
    reply(R2('hr-department'), 'Кандидат найден в пуле и готовится к экзамену Академии.',
      { status: 'yellow', fact: L2[slug][0] + ' — зона ' + L2[slug][1] + ', дублирования зон нет', task: 'готова провести выпуск после решения человека', request: 'человек — подключить или отклонить кандидата' }, 'yellow')
  ];
}

function isRoleRequest(action) {
  return action.type === 'message' && action.to === '2:hr-department' && /^Запросить роль/.test(String(action.text || ''));
}

function pack(events, stage, awaiting, hint) {
  return { contract: CONTRACT, version: VERSION, kind: 'response', meeting_id: state.meeting.id, round: state.round, stage: stage, awaiting: awaiting, hint: hint, events: events };
}

function demoRespond(action, earlier) {
  const d = state.demo;
  const type = action.type;
  let packet = null;
  if (type === 'close') {
    d.step = 'closed';
    packet = pack(demoClose(), 'closed', 'none', 'Совещание закрыто. Экспорт протокола — в меню.');
  } else if (isRoleRequest(action)) {
    const events = demoRoleRequest(action);
    const proposed = events.some(function (ev) { return ev.type === 'hr_proposal'; });
    packet = pack(events, null, proposed ? 'approve_hr' : null, proposed ? 'Решите по новому кандидату от отдела кадров.' : null);
  } else if (d.step === 'first') {
    d.step = 'agenda';
    packet = pack(demoOpening(), 'agenda', 'approve_agenda', 'Продюсер предложил повестку. Проверьте пункты и утвердите — или исправьте их.');
  } else if (d.step === 'agenda') {
    if (type === 'approve_agenda') {
      d.step = 'staffing';
      packet = pack(demoDiscussion(), 'discussion', 'approve_hr', 'Отдел кадров предлагает три роли. Решите по каждому кандидату: подключить или отклонить.');
    } else {
      packet = pack([nudge('Повестка ещё не утверждена. Утвердите её на панели «Повестка» — после этого роли начнут обсуждение.')], null, 'approve_agenda', 'Утвердите повестку на панели «Повестка» или исправьте пункты.');
    }
  } else if (d.step === 'staffing') {
    if (type === 'approve_hr' || type === 'decline_hr') {
      const events = demoHrResult(action);
      const remaining = pendingHr().filter(function (h) { return h.id !== action.ref; }).length;
      if (!remaining) {
        d.step = 'work';
        packet = pack(events.concat(demoWork()), 'discussion', 'message', 'Задачи на доске, исполнители начали работу. Спросите о прогрессе или утвердите решение D-03.');
      } else {
        packet = pack(events, null, 'approve_hr', 'Остались кандидаты без решения — у каждого оно своё.');
      }
    } else {
      packet = pack([nudge('Жду решения по кандидатам отдела кадров: у каждого предложения кнопки «Подключить» и «Отклонить».')], null, 'approve_hr', 'Отдел кадров ждёт решения по кандидатам.');
    }
  } else if (d.step === 'work') {
    d.step = 'progress';
    packet = pack(demoProgress(), 'discussion', 'message', 'Исполнители отчитались. Можно продолжить обсуждение или запросить итоги по задачам.');
  } else if (d.step === 'progress') {
    d.step = 'finish';
    packet = pack(demoFinish(), 'reports', 'sign_close', 'Все пункты закрыты. Подпишите закрытие — интерфейс подготовит протокол.');
  } else if (d.step === 'finish') {
    packet = pack([nudge('Все пункты повестки закрыты. Подпишите закрытие кнопкой «Закрыть совещание» — интерфейс подготовит протокол.')], 'reports', 'sign_close', 'Подпишите закрытие совещания.');
  }
  if (!packet) { return; }
  /* Координатор потока подтверждает сообщения, пришедшие из очереди во время прошлого ответа. */
  if (earlier && earlier.length) {
    packet.events = [reply(R1('flow-coordinator'), 'Из очереди принято сообщений: ' + earlier.length + '.',
      { status: 'green', fact: 'Сообщения переданы залу в порядке поступления, ответ — на последнее', task: 'нет', request: 'нет' }, 'green')].concat(packet.events);
  }
  const fast = reduceMotion();
  if (fast) { applyResponse(packet, true); return; }
  const typing = el('<div class="ev"><div class="typing"><i></i><i></i><i></i><span>Продюсер готовит ответ…</span></div></div>');
  $('transcript').appendChild(typing);
  scrollTranscript(true);
  setTimeout(function () { typing.remove(); applyResponse(packet, true); }, 650);
}

