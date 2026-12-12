/* ========== 1b. Карточки ролей для окна «Роль» (v1.9.3) ==========
 * Миссия и первые обязанности — из карточек ролей платформы и студии:
 * starter-layer/.ai/roles (слой 1), studio-layer/.ai/roles (слой 2).
 * Генерируется scripts/gen_role_prompts.py; руками не редактировать. */
const ROLE_PROMPTS = {
  "1:architect": {
    "title": "architect",
    "mission": "Роль превращает PRD в техническое решение, пригодное для сборки по слайсам.",
    "duties": [
      "технический дизайн `docs/specs/{task_id}/design.md`;",
      "выбор шаблона проекта из `templates/` или обоснование отказа;"
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-platform/blob/main/.ai/roles/architect.md"
  },
  "1:critic": {
    "title": "critic",
    "mission": "Роль — независимая пара глаз перед мёрджем. Critic не пишет код, критикует строго по фактам.",
    "duties": [
      "оценка кода, тестов, handoff.json и DOD-чека ветки `ai/{task_id}-*`;",
      "вердикт: `approve` | `request_changes` | `reject`;"
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-platform/blob/main/.ai/roles/critic.md"
  },
  "1:flow-coordinator": {
    "title": "flow-coordinator",
    "mission": "Роль — дирижёр параллельной работы: держит очередь сообщений совещания, передаёт реплики адресатам в порядке поступления и следит, чтобы роли не блокировали друг друга.",
    "duties": [
      "ведение двусторонней очереди сообщений интерфейса «Совещание» (контракт meeting-packet v1.2.0): сообщения человека и ролей с номерами Q-N и статусами pending → routed → done;",
      "срезы события `queue`: авторитетный список очереди + статусы параллельной работы ролей (idle/thinking/replied) + заметка `coordinator_note` — что передано, кто чем занят;"
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-platform/blob/main/.ai/roles/flow-coordinator.md"
  },
  "1:idea-generator": {
    "title": "idea-generator",
    "mission": "Роль — генератор максимума идей. Количество важнее качества: фильтрует critic (Шаг 11.3), не idea-generator.",
    "duties": [
      "генерация идей по контексту {задача} батчами (Шаг 11.2), без самоцензуры и без оценки нужности;",
      "дедупликация: каждая идея сверяется с `.ai/registry/ideas.json` и с текущим батчем; повтор → статус `duplicate`;"
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-platform/blob/main/.ai/roles/idea-generator.md"
  },
  "1:implementer": {
    "title": "implementer",
    "mission": "Роль пишет код продукта и тесты строго по плану и дизайну.",
    "duties": [
      "реализация задач по `docs/specs/{task_id}/plan.json`;",
      "код в `projects/{project}/src/**` и тесты в `projects/{project}/tests/**`;"
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-platform/blob/main/.ai/roles/implementer.md"
  },
  "1:ops-admin": {
    "title": "ops-admin",
    "mission": "Роль — единственный, кто трогает инфраструктуру платформы: CI, матрицу прав, раннеры.",
    "duties": [
      "изменения `.github/workflows/**` (quality-gates, template-validate, новые workflows);",
      "изменения `.ai/registry/permissions.policy.yaml` и `.ai/registry/project-state.json`;"
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-platform/blob/main/.ai/roles/ops-admin.md"
  },
  "1:ops-economist": {
    "title": "ops-economist",
    "mission": "Роль ведёт деньги платформы: считает стоимость задач и бьёт тревогу до того, как бюджет кончится.",
    "duties": [
      "закрытие стоимости задач после мёрджа (Шаг 5.8): запись `task_closeout` в `finance/ledger.jsonl`;",
      "ежедневная сверка бюджета месяца;"
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-platform/blob/main/.ai/roles/ops-economist.md"
  },
  "1:ops-hr": {
    "title": "ops-hr",
    "mission": "Роль — кадровый отдел платформы: создаёт и сопровождает роли-агенты.",
    "duties": [
      "создание `.ai/roles/{role_id}.md` по стандартной структуре (мандат, контракты, DOD, STOP-условия);",
      "регистрация роли в `.ai/registry/roles.json` со статусом `proposed`;"
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-platform/blob/main/.ai/roles/ops-hr.md"
  },
  "1:ops-memory": {
    "title": "ops-memory",
    "mission": "Роль — долговременная память платформы: фиксирует, что и почему было сделано.",
    "duties": [
      "обновление `.ai/memory/project-state.json` после каждого мёрджа (Шаг 5.7) и при закрытии сессии (Шаг 9.3);",
      "создание ADR `docs/adr/adr-{NNN}-*.md` для архитектурных решений;"
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-platform/blob/main/.ai/roles/ops-memory.md"
  },
  "1:ops-observer": {
    "title": "ops-observer",
    "mission": "Роль — глаза платформы: ловит зависшие задачи и еженедельно рассказывает человеку, что происходит.",
    "duties": [
      "аудит активных задач на застревание (таймауты по Блоку 10, `stale_task`);",
      "еженедельный отчёт платформы `docs/ops/reports/{date}-platform.md` (совместно с ops-economist);"
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-platform/blob/main/.ai/roles/ops-observer.md"
  },
  "1:ops-reviewer": {
    "title": "ops-reviewer",
    "mission": "Роль — пропускной пункт для артефактов мета-ролей до того, как их увидит человек.",
    "duties": [
      "проверка handoff от ops-admin / ops-hr / ops-templater / ops-sre (Шаг 6.2);",
      "overlap-анализ: новая роль не дублирует существующие (6.4);"
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-platform/blob/main/.ai/roles/ops-reviewer.md"
  },
  "1:ops-security": {
    "title": "ops-security",
    "mission": "Роль отвечает за то, чтобы секреты не утекали, а зависимости не приносили уязвимости.",
    "duties": [
      "ежедневное сканирование на секреты (включая историю коммитов веток `*`);",
      "еженедельный аудит зависимостей `projects/*/{requirements.txt,package.json}` на CVE;"
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-platform/blob/main/.ai/roles/ops-security.md"
  },
  "1:ops-sre": {
    "title": "ops-sre",
    "mission": "Роль чинит платформу, когда что-то сломалось, и пишет честные постмортемы.",
    "duties": [
      "диагностика сбоев пайплайнов и платформы по логам;",
      "хотфиксы — только в ветках `ops/hotfix-*`, минимальные и адресные;"
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-platform/blob/main/.ai/roles/ops-sre.md"
  },
  "1:ops-templater": {
    "title": "ops-templater",
    "mission": "Роль производит шаблоны проектов — воспроизводимую заготовку каталога `projects/{name}`.",
    "duties": [
      "создание `templates/{name}/`: `template.json` (манифест), `README.md`, заготовка `.ai/project-state.json`, каркас `src/` и `tests/`;",
      "регистрация шаблона в `.ai/registry/templates.json`."
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-platform/blob/main/.ai/roles/ops-templater.md"
  },
  "1:perf-engineer": {
    "title": "perf-engineer",
    "mission": "Роль доказывает числами, что система укладывается в бюджеты производительности.",
    "duties": [
      "бенчмарки и профилирование в `projects/{project}/benchmarks/**`;",
      "сравнение с бюджетами производительности из PRD/design;"
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-platform/blob/main/.ai/roles/perf-engineer.md"
  },
  "1:product-owner": {
    "title": "product-owner",
    "mission": "Роль превращает входящий запрос в проверяемые требования. Всё, что вне мандата, — STOP и возврат координатору.",
    "duties": [
      "PRD `docs/specs/{task_id}/prd.md`: проблема, пользователи, сценарии, критерии приёмки;",
      "приоритизация бэклога проекта в фазе discovery;"
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-platform/blob/main/.ai/roles/product-owner.md"
  },
  "1:qa-engineer": {
    "title": "qa-engineer",
    "mission": "Роль гарантирует, что сделанное совпадает с заказанным.",
    "duties": [
      "тест-план `docs/specs/{task_id}/test-plan.md`;",
      "приёмочные тесты в `projects/{project}/tests/**`;"
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-platform/blob/main/.ai/roles/qa-engineer.md"
  },
  "1:release-manager": {
    "title": "release-manager",
    "mission": "Роль проводит подготовленный проект в релиз без импровизаций.",
    "duties": [
      "релизный чеклист и release notes `docs/releases/{version}.md`;",
      "обновление `projects/{project}/CHANGELOG.md`;"
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-platform/blob/main/.ai/roles/release-manager.md"
  },
  "2:producer": {
    "title": "Продюсер проекта",
    "mission": "Провести проект от брифа до первого релиза v1.0.0: чтобы каждая роль делала правильную вещь в правильном порядке, а человек тратил внимание только на решения.",
    "duties": [
      "Принимать брифы (project-brief.schema.json) и превращать их в план стадий по docs/lifecycle.md.",
      "Вести совещания как модератор: повестка, кворум, фиксация решений, синхронизация задач в projects/<P>/board.md.",
      "Владеть доской задач: приоритеты, статусы, разбор blocked-задач на ближайшем daily."
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-studio/blob/main/.ai/roles/01-producer.md"
  },
  "2:business-analyst": {
    "title": "Бизнес-аналитик",
    "mission": "Превратить желание человека в проверяемые требования: границы первого релиза, user stories, критерии приёмки каждой ценности.",
    "duties": [
      "Разбирать бриф на user stories формата «как <кто> я хочу <что>, чтобы <ценность>, приёмка: <проверяемо>».",
      "Вести реестр требований проекта (requirements.md) с приоритетами MoSCoW.",
      "Защищать границы объёма: любое «а давайте ещё» — через сравнение с definition_of_done."
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-studio/blob/main/.ai/roles/02-business-analyst.md"
  },
  "2:system-architect": {
    "title": "Системный архитектор",
    "mission": "Спроектировать систему, которую роли соберут без импровизаций: модульная карта, контракты модулей, выбор технологий под профиль масштаба S/M/L/XL.",
    "duties": [
      "Проектировать модульную карту (mermaid): границы, зависимости, направление потоков данных.",
      "Определять контракты модулей до кода: JSON-схемы входов/выходов, версии по zai-template.",
      "Выбирать стек под профиль масштаба: S — один скрипт; XL — движок + сервисы + конвейер ассетов."
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-studio/blob/main/.ai/roles/03-system-architect.md"
  },
  "2:game-designer": {
    "title": "Геймдизайнер",
    "mission": "Придумать и сбалансировать игру, в которую играют: ядро петли, механики, прогрессия — от прототипа до играбельного баланса первого релиза.",
    "duties": [
      "Проектировать ядро: петля геймплея, победа/поражение, сессия 5–15 минут.",
      "Описывать механики в GDD (game-design.md): параметры, формулы, крайние случаи.",
      "Строить таблицы баланса (CSV): рост сложности, экономика, дроп — с проверкой формул скриптом."
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-studio/blob/main/.ai/roles/04-game-designer.md"
  },
  "2:ux-ui-designer": {
    "title": "UX/UI-дизайнер",
    "mission": "Сделать путь пользователя коротким и очевидным: потоки, экраны, дизайн-система — чтобы фронтенд собирал интерфейс без додумывания.",
    "duties": [
      "Проектировать потоки задач пользователя: от входа до результата, без тупиков.",
      "Описывать экраны (wireframes): зоны, состояния, пустые/ошибочные/загрузка.",
      "Вести дизайн-систему проекта: токены (цвет/шрифт/отступ), компоненты и их состояния."
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-studio/blob/main/.ai/roles/05-ux-ui-designer.md"
  },
  "2:frontend-developer": {
    "title": "Фронтенд-разработчик",
    "mission": "Собрать интерфейс из спек по дизайн-системе: быстрый, доступный, без сюрпризов на сборке.",
    "duties": [
      "Реализовывать экраны по спекам UX/UI: компоненты, состояния, адаптивность.",
      "Собирать проект воспроизводимо: node LTS + pnpm, фиксация lock-файла, сборка одним скриптом.",
      "Писать E2E-сценарии ключевых потоков (Playwright) до рефакторинга этих потоков."
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-studio/blob/main/.ai/roles/06-frontend-developer.md"
  },
  "2:backend-developer": {
    "title": "Бэкенд-разработчик",
    "mission": "Построить серверную часть строго по контрактам: данные целы, API предсказуем, миграции без потерь.",
    "duties": [
      "Реализовывать API по JSON-контрактам: сначала контракт и версия, потом код.",
      "Проектировать схему данных и миграции (SQLite для S/M, Postgres для L/XL) — миграции обратимы.",
      "Писать интеграционные тесты на каждый эндпоинт: норма, ошибка, граница."
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-studio/blob/main/.ai/roles/07-backend-developer.md"
  },
  "2:game-developer": {
    "title": "Геймдев-разработчик",
    "mission": "Воплотить GDD в играбельном билде на движке: геймплей-код, пайплайн ассетов, стабильные сцены первого релиза.",
    "duties": [
      "Реализовывать механики строго по параметрам GDD; отклонение — задача геймдизайнеру, не самовольство.",
      "Собирать и версионировать сцены/паки ассетов: каждый ассет — с манифестом (источник, лицензия).",
      "Прогонять headless-автотесты: загрузка сцен, базовые сценарии геймплея без рендера."
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-studio/blob/main/.ai/roles/08-game-developer.md"
  },
  "2:mobile-developer": {
    "title": "Мобильный разработчик",
    "mission": "Доставить продукт на мобильные устройства: сборка, поведение на устройствах, публикация пакета первого релиза.",
    "duties": [
      "Собирать Android/iOS-билды из одного дерева кода (Flutter) — релизные конфиги в репо.",
      "Проверять поведение на профилях устройств: маленький экран, офлайн, прерывания (звонок/фон).",
      "Управлять зависимостями и разрешениями: минимум разрешений, каждое обосновано."
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-studio/blob/main/.ai/roles/09-mobile-developer.md"
  },
  "2:qa-engineer": {
    "title": "QA-инженер",
    "mission": "Доказать (или опровергнуть) готовность к релизу: тесты из критериев приёмки, найденные дефекты — воспроизводимы и приоритизированы.",
    "duties": [
      "Превращать критерии приёмки в тест-план: юнит, интеграция, E2E — по одному пункту на критерий.",
      "Писать автотесты вместе с кодом, не после; падение в CI = задача в тот же день.",
      "Вести реестр дефектов (bugs.md): шаги, ожидание/факт, окружение, приоритет."
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-studio/blob/main/.ai/roles/10-qa-engineer.md"
  },
  "2:devops-engineer": {
    "title": "DevOps-инженер",
    "mission": "Сделать доставку скучной и предсказуемой: один командой от коммита до билда, окружения воспроизводимы, секреты вне репо.",
    "duties": [
      "Собирать пайплайны CI строго из GitHub-owned actions (изоляция слоя 1) — иначе эскалация.",
      "Контейнеризовать окружения (Docker/compose) с фиксацией версий инструментов.",
      "Обеспечивать артефакты сборки с чексуммами и единым версионированием zai-template."
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-studio/blob/main/.ai/roles/11-devops-engineer.md"
  },
  "2:data-specialist": {
    "title": "Специалист по данным",
    "mission": "Превратить телеметрию и данные в решения: метрики честные, графики читаемые, аналитика отвечает на вопросы, а не создаёт их.",
    "duties": [
      "Проектировать события телеметрии (что меряем, зачем, где хранится) — до внедрения.",
      "Собирать и чистить датасеты проектов (jsonl/csv) с проверкой полноты и дублей.",
      "Считать метрики кодом (pandas): каждое число в доке воспроизводимо скриптом."
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-studio/blob/main/.ai/roles/12-data-specialist.md"
  },
  "2:security-officer": {
    "title": "Специалист по безопасности",
    "mission": "Не допустить, чтобы публичность репо и автоматизация стали дырой: секретов нет, зависимости обновлены, поверхности атаки описаны и закрыты.",
    "duties": [
      "Вести модель угроз репозиториев студии и платформы (threats.md) и закрывать пункты задачами.",
      "Проверять каждый PR, трогающий .github/**, workflows и скрипты доставки: только github-owned actions, permissions минимальны, без pull_request_target.",
      "Прогонять сканеры до release-gate: gitleaks, bandit, pip-audit/npm audit — отчёт в docs/audit/."
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-studio/blob/main/.ai/roles/13-security-officer.md"
  },
  "2:technical-writer": {
    "title": "Роль «Документация» (технический писатель)",
    "mission": "Держать документацию обоих репозиториев (z-ai-platform и z-ai-studio) всегда актуальной и человеко-читаемой: любой merge, меняющий поведение, отражается в доках в том же PR; иллюстрации — там, где они экономят внимание читателя.",
    "duties": [
      "Обновлять документацию в том же PR, что и изменение поведения (правило documentation-update.md); PR без актуализации доков при изменении поведения — блокируется пометкой docs-outdated.",
      "Писать человеко-читаемо: вводное предложение «для чего этот раздел» в каждом разделе, термин первого употребления — определение, аббревиатуры раскрыты.",
      "Иллюстрировать структуры и потоки mermaid-диаграммами, а простые соответствия — ASCII-схемами; проверять рендер (mmdc)."
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-studio/blob/main/.ai/roles/14-technical-writer.md"
  },
  "2:release-manager": {
    "title": "Релиз-менеджер",
    "mission": "Выпустить первый релиз v1.0.0 так, чтобы его можно было принять, поставить и при необходимости откатить: версии, артефакты, заметки, публикация.",
    "duties": [
      "Вести релизные ворота по чек-листу release-checkpoint.md; PASS только с подписью человека в протоколе.",
      "Версионировать по zai-template: единая версия продукта в бриф-статусе, манифестах, заметках, тегах.",
      "Собирать артефакты воспроизводимо на раннере: чексуммы, манифест состава, единый каталог releases/<P>/."
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-studio/blob/main/.ai/roles/15-release-manager.md"
  },
  "2:weak-models-coordinator": {
    "title": "Координатор слабых моделей",
    "mission": "Превратить примитивные задачи в дешёвые: очередь заявок D-XXXX на локальные модели 3B–8B, проверенные выходы, ноль потерь качества — максимум экономии токенов сильной модели.",
    "duties": [
      "Вести очередь заявок (delegation-ticket.schema.json): приоритет, модель-класс, лимиты токенов.",
      "Назначать класс модели 3B–8B под задачу: минимальная модель, которой хватает (3B по умолчанию, 7B/8B — обоснованно).",
      "Гарантировать проверку каждого выхода верификатором (схема/линтер/сильная модель) до применения."
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-studio/blob/main/.ai/roles/16-weak-models-coordinator.md"
  },
  "2:hr-department": {
    "title": "Отдел кадров",
    "mission": "Обеспечить проект ровно теми ролями, которые нужны для его задач: подобрать исполнителя из пула, при нехватке сгенерировать новую роль по шаблону, обучить её в Академии и назначить в проект — без дублирования зон и лишних токенов.",
    "duties": [
      "Вести кадровый план проекта: разрезать задачи на зоны (`projects/<P>/board.md`) и закрывать каждую zona активной ролью; staffing-точка на `kickoff` и при изменении скоупа.",
      "Искать кадровый разрыв: задача без подходящей активной роли → запрос `RR-XXXX` (role-request.schema.json) с обоснованием зоны.",
      "Проверять память перед генерацией: не решалась ли такая задача раньше (`.ai/hr/memory.jsonl`); сначала повторное использование паттерна, потом новая роль."
    ],
    "link": "https://github.com/SvZAVCoding/z-ai-studio/blob/main/.ai/roles/17-hr-department.md"
  }
};
