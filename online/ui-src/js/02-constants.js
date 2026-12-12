/* ========== 1. Константы и каталог ролей ========== */
const CONTRACT = 'meeting-packet';
const VERSION = '1.3.0';
const PAGE_VER = '1.9.8';     // версия сборки: сервер помечает ею /api/events — окно само перезагрузится на свежую (v1.9.8: живой заголовок вкладки с раундом и этапом, счётчик непрочитанных, поиск по стенограмме, кнопка «новые реплики», адресация роли с реплики — цикл идей M-0010 раунд 27; v1.9.7: очередь показывает сообщения «у ролей» после перезагрузки — не пропадают, Q-39; v1.9.6: кнопки решений во время ответа)
const REPLY_BUDGET_CHARS = 900;   // около 150 токенов реплики роли по протоколу

const STAGES = [
  { id: 'awaiting_first_message', label: 'Ожидание сообщения' },
  { id: 'agenda', label: 'Повестка' },
  { id: 'discussion', label: 'Обсуждение' },
  { id: 'decisions', label: 'Решения' },
  { id: 'reports', label: 'Отчёты' },
  { id: 'closed', label: 'Закрытие' }
];

const MEETING_TYPES = {
  kickoff: 'Кикофф — приём проекта',
  staffing: 'Кадровое совещание',
  daily: 'Ежедневная синхронизация',
  'task-review': 'Приёмка задачи',
  'architecture-review': 'Архитектурный обзор',
  retro: 'Ретроспектива',
  'release-gate': 'Релизные ворота'
};

const PROFILES = { S: 'Скрипт или утилита', M: 'Приложение или сайт', L: 'Профессиональный софт', XL: 'ААА-игра' };
const LIFECYCLE = ['intake', 'discovery', 'architecture', 'development', 'qa', 'release-candidate', 'released'];

/* Роли слоя 1 — платформа: название и предмет мандата (по .ai/registry/roles.json слоя 1). */
const L1 = {
  'product-owner': ['Владелец продукта', 'требования и критерии приёмки'],
  architect: ['Архитектор платформы', 'технический дизайн и стек'],
  implementer: ['Разработчик платформы', 'реализация кода и тестов'],
  'qa-engineer': ['Инженер по качеству', 'тест-планы и верификация DoD'],
  'perf-engineer': ['Инженер производительности', 'бенчмарки и бюджеты'],
  'release-manager': ['Релиз-менеджер платформы', 'релиз-чеклисты и заметки'],
  'idea-generator': ['Генератор идей', 'варианты и гипотезы'],
  critic: ['Критик', 'независимая оценка и вердикт'],
  'ops-admin': ['Администратор платформы', 'workflows и раннеры'],
  'ops-hr': ['HR платформы', 'создание и сопровождение ролей'],
  'ops-templater': ['Шаблонизатор', 'шаблоны проектов'],
  'ops-sre': ['SRE платформы', 'диагностика сбоев и хотфиксы'],
  'ops-observer': ['Наблюдатель', 'фоновый аудит застреваний'],
  'ops-economist': ['Экономист', 'бюджет и стоимость задач'],
  'ops-security': ['Безопасник', 'секреты и уязвимости'],
  'ops-memory': ['Память платформы', 'состояние проектов и ADR'],
  'ops-reviewer': ['Ревьюер платформы', 'ревью артефактов мета-ролей'],
  /* Служебная роль совещания (в реестре платформы отсутствует): держит очередь сообщений и параллельную работу ролей. */
  'flow-coordinator': ['Координатор потока', 'очередь сообщений и параллельная работа ролей'],
  /* Служебная роль конвейера задач (v1.2.0, в реестре платформы отсутствует): анализ корневых задач и мастер-планы. */
  'master-of-plans': ['Мастер-планов', 'анализ корневых задач и мастер-планы']
};

/* Роли слоя 2 — студия: название и зона (по .ai/hr/role-pool.json). */
const L2 = {
  producer: ['Продюсер проекта', 'management'],
  'business-analyst': ['Бизнес-аналитик', 'requirements'],
  'system-architect': ['Системный архитектор', 'architecture'],
  'game-designer': ['Геймдизайнер', 'game-design'],
  'ux-ui-designer': ['UX/UI-дизайнер', 'ux-ui'],
  'frontend-developer': ['Фронтенд-разработчик', 'frontend'],
  'backend-developer': ['Бэкенд-разработчик', 'backend'],
  'game-developer': ['Геймдев-разработчик', 'game-engine'],
  'mobile-developer': ['Мобильный разработчик', 'mobile'],
  'qa-engineer': ['QA-инженер', 'quality'],
  'devops-engineer': ['DevOps-инженер', 'infrastructure'],
  'data-specialist': ['Специалист по данным', 'data'],
  'security-officer': ['Специалист по безопасности', 'security'],
  'technical-writer': ['Технический писатель', 'documentation'],
  'release-manager': ['Релиз-менеджер', 'release'],
  'weak-models-coordinator': ['Координатор слабых моделей', 'delegation'],
  'hr-department': ['Отдел кадров', 'staffing']
};

/* Новый проект: в зале роли слоя 1 (устав, продукт, риски, кадры, поток) и ядро студии. */
const KICKOFF_L1 = ['product-owner', 'architect', 'critic', 'idea-generator', 'qa-engineer', 'ops-hr', 'flow-coordinator'];
const CORE_L2 = ['producer', 'hr-department'];

/* Шаблоны повестки по типам совещания (обязательные участники — по meetings/protocol.md). */
const AGENDA_TEMPLATES = {
  kickoff: [
    { text: 'Ценность продукта и критерии успеха', roles: [['product-owner', 1]] },
    { text: 'Архитектура и стек: модули и контракты', roles: [['architect', 1]] },
    { text: 'Риски и стратегия проверки качества', roles: [['critic', 1], ['qa-engineer', 1]] },
    { text: 'Кадровый план: зоны, задачи и роли исполнителей', roles: [['ops-hr', 1], ['hr-department', 2]] },
    { text: 'План первого релиза и ворота', roles: [['producer', 2]] }
  ],
  staffing: [
    { text: 'Кадровый разрыв: зоны без активных ролей', roles: [['hr-department', 2]] },
    { text: 'Запросы ролей RR-XXXX и обоснования', roles: [['hr-department', 2]] },
    { text: 'Нагрузка ролей: не более 2 активных задач', roles: [['hr-department', 2], ['producer', 2]] }
  ],
  daily: [
    { text: 'Отчёты по активным задачам', roles: [['producer', 2]] },
    { text: 'Задачи в статусе blocked', roles: [['producer', 2]] },
    { text: 'Новые задачи и перераспределение', roles: [['producer', 2], ['hr-department', 2]] }
  ],
  'task-review': [
    { text: 'Демонстрация результата и критерия приёмки', roles: [['producer', 2]] },
    { text: 'Вердикт приёмки', roles: [['qa-engineer', 2]] }
  ],
  'architecture-review': [
    { text: 'Изменение модулей и контрактов', roles: [['system-architect', 2]] },
    { text: 'Влияние на затронутые роли и миграция', roles: [['system-architect', 2], ['producer', 2]] }
  ],
  retro: [
    { text: 'Что удалось и что мешало', roles: [['producer', 2]] },
    { text: 'Уроки в задачи и обратная связь по ролям', roles: [['hr-department', 2], ['producer', 2]] }
  ],
  'release-gate': [
    { text: 'Чек-лист релизных ворот', roles: [['release-manager', 2], ['qa-engineer', 2]] },
    { text: 'Подпись человека на публикацию', roles: [['producer', 2]] }
  ]
};

const ICONS = {
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  panel: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>',
  menu: '<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  gavel: '<path d="m14 13-7.5 7.5a2.1 2.1 0 0 1-3-3L11 10"/><path d="m16 16 6-6"/><path d="m8 8 6-6"/><path d="m9 7 8 8"/><path d="m21 11-8-8"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5M12 15V3"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  queue: '<path d="M4 6h16M4 12h10M4 18h7"/><path d="m17 15 4 3-4 3"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/>',
  attach: '<path d="m21.4 11.6-8.9 8.9a6 6 0 0 1-8.5-8.5l9.6-9.6a4 4 0 0 1 5.7 5.7l-9.6 9.6a2 2 0 0 1-2.8-2.8l8.9-8.9"/>',
  play: '<path d="m6 4 14 8-14 8z"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>',
  reply: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 6 6v6"/>'
};

function icon(name) {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || ICONS.info) + '</svg>';
}

