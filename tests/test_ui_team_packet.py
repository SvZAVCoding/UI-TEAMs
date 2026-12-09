"""Тесты контракта ui-team-packet v1.0.0 (T-0002-001).

Позитивные: по одному валидному пакету на каждое действие и событие.
Негативные: отказ по каждому правилу схемы — имя контракта, версия, вид,
контекст, лишние поля, состав payload по каждому действию и событию.

Version: 1.0.0
Updated: 2026-12-09
"""

import copy

CTX = {"source": "team-hub", "snapshot_at": "2026-12-09T19:30:00"}


def action_pkt(action: str, payload: dict) -> dict:
    """Собирает валидный базовый пакет действия с заданными action и payload.

    Args:
        action: Имя действия контракта.
        payload: Параметры действия.

    Returns:
        dict: Пакет вида action, готовый к проверке схемой.
    """
    return {
        "contract": "ui-team-packet",
        "version": "1.0.0",
        "kind": "action",
        "context": dict(CTX),
        "action": action,
        "payload": payload,
    }


def event_pkt(event: str, payload: dict) -> dict:
    """Собирает валидный базовый пакет события с заданными event и payload.

    Args:
        event: Имя события контракта.
        payload: Данные события.

    Returns:
        dict: Пакет вида event, готовый к проверке схемой.
    """
    return {
        "contract": "ui-team-packet",
        "version": "1.0.0",
        "kind": "event",
        "context": dict(CTX),
        "event": event,
        "payload": payload,
    }


VALID_ACTIONS = [
    ("refresh_snapshot", {}),
    ("refresh_snapshot", {"note": "включи папку skills"}),
    ("run_gates", {"repo": "all"}),
    ("run_gates", {"repo": "UI-TEAMs"}),
    ("assign_role", {"role": {"slug": "frontend-developer", "layer": 2}, "project": "P-0002"}),
    ("release_role", {"role": {"slug": "qa-engineer", "layer": 1}, "project": "P-0001"}),
    ("launch_meeting", {"project": "P-0002", "meeting_type": "task-review", "topic": "Приёмка T-0002-001..005"}),
    ("open_project", {"project": "P-0001"}),
]

VALID_EVENTS = [
    ("snapshot_refreshed", {
        "generated_at": "2026-12-09T20:00:00",
        "files_total": 412,
        "files_included": 305,
        "checksum": "sha256:0123456789ab",
        "output": "download/ui/команда.html",
    }),
    ("gates_result", {
        "gates": [
            {"name": "studio-quality-gates", "repo": "z-ai-studio", "status": "pass", "findings": 0},
            {"name": "ui-teams-gates", "repo": "UI-TEAMs", "status": "pass",
             "details": "pytest 41 passed, покрытие 100%"},
        ],
    }),
    ("hr_result", {
        "hr_action": "assigned",
        "role": {"slug": "ux-ui-designer", "layer": 2},
        "project": "P-0002",
        "note": "роль graduated, зона ux-ui",
    }),
    ("hr_result", {
        "hr_action": "released",
        "role": {"slug": "release-manager", "layer": 2},
        "project": "P-0001",
    }),
    ("meeting_launched", {
        "meeting_id": "M-0006",
        "project": "P-0002",
        "output": "download/ui/Совещание.html",
        "note": "запуск вшит, откройте файл рядом с хабом",
    }),
    ("project_info", {
        "project": "P-0002",
        "title": "UI-TEAMs — слой 3: управляющий интерфейс песочницы",
        "status": "development",
        "goal": "Человек видит и проверяет файлы песочницы и управляет командой",
        "tasks": [
            {"id": "T-0002-001", "role": "system-architect", "status": "done"},
            {"id": "T-0002-004", "role": "frontend-developer", "status": "in_progress"},
        ],
    }),
    ("project_info", {"project": "P-0001", "title": "Пилот coverage-gate", "status": "released"}),
]


def test_valid_action_packets(validator):
    """Каждое действие контракта собирается в валидный пакет (T-0002-001, позитив).

    Args:
        validator: Draft7-валидатор контракта ui-team-packet.
    """
    for action, payload in VALID_ACTIONS:
        errors = list(validator.iter_errors(action_pkt(action, payload)))
        assert not errors, f"{action}: {[e.message for e in errors]}"


def test_valid_event_packets(validator):
    """Каждое событие контракта собирается в валидный пакет (T-0002-001, позитив).

    Args:
        validator: Draft7-валидатор контракта ui-team-packet.
    """
    for event, payload in VALID_EVENTS:
        errors = list(validator.iter_errors(event_pkt(event, payload)))
        assert not errors, f"{event}: {[e.message for e in errors]}"


INVALID_ACTIONS = [
    ("имя контракта не то", {"contract": "meeting-packet"}),
    ("версия неизвестна", {"version": "1.1.0"}),
    ("вид пакета неизвестен", {"kind": "request"}),
    ("нет контекста", {"context": None}),
    ("источник не хаб", {"context": {"source": "meeting-ui", "snapshot_at": "2026-12-09T19:30:00"}}),
    ("метка снимка не ISO", {"context": {"source": "team-hub", "snapshot_at": "2026-12-09"}}),
    ("лишнее корневое поле actor", {"actor": "human"}),
    ("refresh_snapshot: лишнее поле payload", {"action": "refresh_snapshot", "payload": {"sections": ["files"]}}),
    ("run_gates: нет repo", {"action": "run_gates", "payload": {}}),
    ("run_gates: репозиторий не из списка", {"action": "run_gates", "payload": {"repo": "z-ai-staging"}}),
    ("assign_role: нет роли", {"action": "assign_role", "payload": {"project": "P-0002"}}),
    ("assign_role: слой 3", {"action": "assign_role", "payload": {"role": {"slug": "producer", "layer": 3}, "project": "P-0002"}}),
    ("assign_role: лишнее поле роли", {"action": "assign_role", "payload": {"role": {"slug": "producer", "layer": 2, "title": "Продюсер"}, "project": "P-0002"}}),
    ("assign_role: проект не по маске", {"action": "assign_role", "payload": {"role": {"slug": "producer", "layer": 2}, "project": "P2"}}),
    ("launch_meeting: тема из двух символов", {"action": "launch_meeting", "payload": {"project": "P-0002", "meeting_type": "retro", "topic": "ab"}}),
    ("launch_meeting: тип не из протокола", {"action": "launch_meeting", "payload": {"project": "P-0002", "meeting_type": "sprint", "topic": "Уроки спринта"}}),
    ("payload не объект", {"action": "open_project", "payload": "P-0001"}),
    ("нет payload", {"payload": None}),
    ("нет action", {"action": None}),
]

INVALID_EVENTS = [
    ("событие неизвестно", {"event": "deploy"}),
    ("gates_result: пустой список", {"event": "gates_result", "payload": {"gates": []}}),
    ("gates_result: лишнее поле в гейте", {"event": "gates_result", "payload": {"gates": [{"name": "ui-teams-gates", "repo": "UI-TEAMs", "status": "pass", "actor": "qa"}]}}),
    ("gates_result: статус не pass/fail", {"event": "gates_result", "payload": {"gates": [{"name": "ui-teams-gates", "repo": "UI-TEAMs", "status": "warn"}]}}),
    ("hr_result: действие не из списка", {"event": "hr_result", "payload": {"hr_action": "hired", "role": {"slug": "producer", "layer": 2}, "project": "P-0002"}}),
    ("hr_result: нет роли", {"event": "hr_result", "payload": {"hr_action": "assigned", "project": "P-0002"}}),
    ("snapshot_refreshed: чексумма не sha256", {"event": "snapshot_refreshed", "payload": {"generated_at": "2026-12-09T20:00:00", "files_total": 1, "files_included": 1, "checksum": "md5:0123456789ab"}}),
    ("snapshot_refreshed: нет files_total", {"event": "snapshot_refreshed", "payload": {"generated_at": "2026-12-09T20:00:00", "files_included": 1, "checksum": "sha256:0123456789ab"}}),
    ("meeting_launched: идентификатор не M-XXXX", {"event": "meeting_launched", "payload": {"meeting_id": "M6", "project": "P-0002", "output": "download/ui/Совещание.html"}}),
    ("project_info: статус задачи не из списка", {"event": "project_info", "payload": {"project": "P-0002", "title": "UI-TEAMs", "status": "development", "tasks": [{"id": "T-0002-004", "role": "frontend-developer", "status": "wip"}]}}),
    ("project_info: нет title", {"event": "project_info", "payload": {"project": "P-0002", "status": "development"}}),
]


def _apply(packet: dict, overrides: dict) -> dict:
    """Применяет к пакету мутации-переопределения, пропуская значения None (удаление).

    Args:
        packet: Базовый пакет.
        overrides: Словарь «поле → значение»; None удаляет поле.

    Returns:
        dict: Мутированная копия пакета.
    """
    result = copy.deepcopy(packet)
    for key, value in overrides.items():
        if value is None:
            result.pop(key, None)
        else:
            result[key] = value
    return result


def test_invalid_action_packets(validator):
    """Каждое нарушение правила схемы действий отклоняется (T-0002-001, негатив).

    Args:
        validator: Draft7-валидатор контракта ui-team-packet.
    """
    for name, overrides in INVALID_ACTIONS:
        packet = _apply(action_pkt("refresh_snapshot", {}), overrides)
        errors = list(validator.iter_errors(packet))
        assert errors, f"ожидались ошибки для случая: {name}"


def test_invalid_event_packets(validator):
    """Каждое нарушение правила схемы событий отклоняется (T-0002-001, негатив).

    Args:
        validator: Draft7-валидатор контракта ui-team-packet.
    """
    for name, overrides in INVALID_EVENTS:
        packet = _apply(event_pkt("hr_result", {
            "hr_action": "assigned", "role": {"slug": "producer", "layer": 2}, "project": "P-0002",
        }), overrides)
        errors = list(validator.iter_errors(packet))
        assert errors, f"ожидались ошибки для случая: {name}"


def test_action_packet_with_event_field_rejected(validator):
    """Смешение полей action и event отклоняется дополнительными свойствами.

    Args:
        validator: Draft7-валидатор контракта ui-team-packet.
    """
    packet = action_pkt("open_project", {"project": "P-0001"})
    packet["event"] = "project_info"
    assert list(validator.iter_errors(packet))
