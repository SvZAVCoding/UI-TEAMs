<!--
zai-template: v1
version: 1.0.0
updated: 2026-12-11
description: Файл правды онлайн-совещания GENOME WAR (GWAR): зал, этап, очередь, решения, задачи. Генерируется meeting_online.py sync-truth из состояния на сервере моста.
-->

# Файл правды — GENOME WAR (GWAR)

- Совещание: **M-0009** (kickoff)
- Этап: **discussion** · Раунд: 7 · Ждём: message
- Обновлено: 2026-12-11 14:57:18 · Версий правды: 5

## Зал
| Слой | Роль | Статус |
|---|---|---|
| 1 | product-owner | seated |
| 1 | architect | seated |
| 1 | critic | seated |
| 1 | idea-generator | seated |
| 1 | qa-engineer | seated |
| 1 | ops-hr | seated |
| 1 | flow-coordinator | seated |
| 2 | producer | seated |
| 2 | hr-department | seated |
| 2 | game-developer | seated |
| 2 | qa-engineer | seated |
| 2 | ux-ui-designer | seated |
| 2 | game-designer | seated |

## Очередь сообщений
| ID | От | Кому | Статус | Сообщение |
|---|---|---|---|---|
| Q-1 | human | всем | pending | оптимизатор графики. |

## Решения
- **D-0003-01** (accepted, владелец producer): Зарегистрировать P-0003 GENOME WAR: репозиторий GWAR по правилу платформы «один проект — один репозиторий», мастер-план в docs/master-plan.md
- **D-0003-02** (accepted, владелец architect): Сборка и проверка демо — GitHub Actions runner: на каждом пуше fmt, clippy, тесты, сид-регресс 10 000 (сид 20261103) и coverage-gate 100 %; артефакт сборки — на тегах
- **D-0003-03** (accepted, владелец producer): Порядок демо: genome-sim, макеты спектр-слоя и Ink-узел «Штык» — в песочнице платформы; 3D-срез «Вышка 443-я» (Э2–Э5) — на ПК человека; runner собирает и проверяет всё

## Задачи
- **T-0003-001** [in_progress] Каркас репозитория GWAR: Cargo-воркспейс gw-core + genome-sim + gw-bevy и workflow CI на GitHub Actions — исполнитель architect, приёмка: Воркспейс собирается, workflow на runner зелёный: fmt → clippy → cargo test → coverage-gate 100 %
- **T-0003-002** [in_progress] Перенос симулятора v1.1 в genome-sim с сид-регрессом 10 000 на сиде 20261103 — исполнитель game-developer, приёмка: 10 000 сидов детерминированы, 112 финалов ≥ 1 %, стоп-гены — ноль нарушений, G0-условие выполнено в CI
- **T-0003-003** [in_progress] Три интерактивных макета спектр-слоя РЭБ (HTML) и проверка читаемости за 5 секунд — исполнитель ux-ui-designer, приёмка: Три макета готовы, зал выбрал один: состояние клетки спектра читается за 5 секунд без пояснений
- **T-0003-004** [in_progress] Ink-прототип узла RU-2.3 «Штык»: ген-условия и 3+ тональности реплик — исполнитель game-designer, приёмка: Узел играется: ген-условия меняют тональность реплик, проза раскладывается в данные

## Файлы
- **GDD_GENOME_WAR_v0.2.pdf** (F-0001-39877b, 748360 Б)
