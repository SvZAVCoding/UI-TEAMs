#!/usr/bin/env python3
"""Сборщик снимка песочницы для хаба «Команда» (T-0002-002).

Что делает: обходит песочницу, собирает манифест снимка — дерево файлов
с метаданными и содержимым текстовых файлов, карточки ролей двух слоёв,
протоколы совещаний, проекты студии и список репозиториев. Манифест
вшивается в хаб tools/build_hub.py.
Для чего нужен: браузер не читает файловую систему — хаб показывает снимок.
Фильтр секретов и лимиты гарантируют, что токены и бинарники не попадут
в страницу; секретные файлы остаются в дереве с пометкой, но без содержимого.

Version: 1.0.0
Updated: 2026-12-09
"""

import argparse
import datetime
import hashlib
import json
import pathlib
import re
import sys

EXCLUDED_DIRS = {
    ".git", ".zcode", ".claude", ".pytest_cache", ".venv", "venv",
    "node_modules", "__pycache__", "dist", "build",
    "upload", "workspace-zip",
}
EXCLUDED_FILES = {"команда.html", ".env"}

BINARY_EXT = {
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".svgz", ".bmp",
    ".pdf", ".docx", ".xlsx", ".pptx", ".odt", ".ods",
    ".zip", ".tar", ".gz", ".tgz", ".7z", ".rar", ".bz2",
    ".exe", ".bin", ".so", ".dylib", ".dll", ".egg", ".whl", ".pyc",
    ".woff", ".woff2", ".ttf", ".otf", ".eot",
    ".mp3", ".mp4", ".wav", ".webm", ".ogg", ".avi", ".mov",
}

SECRET_PATTERNS = [
    re.compile(r"ghp_[A-Za-z0-9]{16,}"),
    re.compile(r"github_pat_[A-Za-z0-9_]{16,}"),
    re.compile(r"sk-[A-Za-z0-9]{16,}"),
    re.compile(r"xox[baprs]-[A-Za-z0-9-]{10,}"),
    re.compile(r"AKIA[0-9A-Z]{16}"),
    re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
    re.compile(r"Bearer [A-Za-z0-9._\-]{20,}"),
]

PER_FILE_LIMIT = 64 * 1024
TOTAL_LIMIT = 6 * 1024 * 1024

REPOS = [
    {"name": "z-ai-platform", "layer": 1,
     "url": "https://github.com/SvZAVCoding/z-ai-platform",
     "description": "Устав платформы, реестр ролей, контракты и гейты слоя 1"},
    {"name": "z-ai-studio", "layer": 2,
     "url": "https://github.com/SvZAVCoding/z-ai-studio",
     "description": "Студия: 17 ролей, совещания M-XXXX, проекты, кадровый отдел"},
    {"name": "z-ai-pilot-s-0001", "layer": 3,
     "url": "https://github.com/SvZAVCoding/z-ai-pilot-s-0001",
     "description": "Пилот P-0001: утилита coverage-gate — гейт покрытия 100%"},
    {"name": "UI-TEAMs", "layer": 3,
     "url": "https://github.com/SvZAVCoding/UI-TEAMs",
     "description": "Слой 3: хаб «Команда», снимок песочницы, контракт ui-team-packet"},
]


def iter_files(root: pathlib.Path):
    """Обходит песочницу и выдаёт файлы в стабильном порядке, кроме исключённых.

    Args:
        root: Корень песочницы.

    Yields:
        pathlib.Path: Пути файлов (не каталогов и не симлинков), отсортированные по пути.
    """
    paths = []
    for path in root.rglob("*"):
        if path.is_symlink() or not path.is_file():
            continue
        rel = path.relative_to(root)
        if rel.parts[0] in EXCLUDED_DIRS or path.name in EXCLUDED_FILES:
            continue
        if any(part in EXCLUDED_DIRS for part in rel.parts[:-1]):
            continue
        paths.append(rel)
    for rel in sorted(paths):
        yield root / rel


def has_secret(text: str) -> bool:
    """Проверяет текст на паттерны секретов (токены, ключи).

    Args:
        text: Содержимое файла.

    Returns:
        bool: True, если найден паттерн секрета.
    """
    return any(p.search(text) for p in SECRET_PATTERNS)


def check_template(path: pathlib.Path, text: str) -> str:
    """Определяет статус файлового стандарта по содержимому.

    Args:
        path: Путь файла (для выбора правила по расширению).
        text: Содержимое файла (может быть пустым).

    Returns:
        str: ok — стандарт соблюдён, fail — должен быть, но нарушен,
        none — стандарт к файлу не применяется.
    """
    if path.suffix == ".md":
        ok = text.startswith("<!--") and all(
            m in text for m in ("zai-template:", "version:", "updated:", "description:")
        )
        return "ok" if ok else "fail"
    if path.suffix == ".py":
        ok = text.startswith('"""') and "Version:" in text[:2000] and "Updated:" in text[:2000]
        return "ok" if ok else "fail"
    return "none"


def file_entry(path: pathlib.Path, root: pathlib.Path, budget_left: int) -> tuple[dict, int]:
    """Собирает запись одного файла и возвращает её вместе с расходом бюджета.

    Args:
        path: Абсолютный путь файла.
        root: Корень песочницы (для относительного пути).
        budget_left: Сколько байтов содержимого ещё можно вшить.

    Returns:
        tuple: (запись файла, потрачено байтов содержимого; 0, если не вшито).
    """
    rel = path.relative_to(root).as_posix()
    stat = path.stat()
    entry = {
        "path": rel,
        "size": stat.st_size,
        "mtime": datetime.datetime.fromtimestamp(stat.st_mtime).strftime("%Y-%m-%d"),
    }
    text = None
    if path.suffix.lower() not in BINARY_EXT:
        try:
            text = path.read_text(encoding="utf-8")
        except (UnicodeDecodeError, ValueError):
            entry["is_text"] = False
    if text is None:
        entry["is_text"] = False
        entry["skip_reason"] = "binary"
        entry["tpl"] = "none"
        return entry, 0
    entry["is_text"] = True
    entry["tpl"] = check_template(path, text)
    if has_secret(text):
        entry["skip_reason"] = "secret"
        return entry, 0
    if stat.st_size > PER_FILE_LIMIT:
        entry["skip_reason"] = "limit"
        return entry, 0
    if stat.st_size > budget_left:
        entry["skip_reason"] = "budget"
        return entry, 0
    entry["content"] = text
    return entry, stat.st_size


def build_files_section(root: pathlib.Path, total_limit: int = TOTAL_LIMIT) -> dict:
    """Собирает секцию files манифеста: дерево файлов с содержимым и статусами.

    Args:
        root: Корень песочницы.
        total_limit: Общий бюджет содержимого в байтах.

    Returns:
        dict: files — список записей, skipped — счётчики причин пропуска.
    """
    files = []
    skipped = {"binary": 0, "secret": 0, "limit": 0, "budget": 0}
    budget = total_limit
    included = 0
    for path in iter_files(root):
        entry, spent = file_entry(path, root, budget)
        if "skip_reason" in entry:
            skipped[entry["skip_reason"]] += 1
        else:
            included += 1
        budget -= spent
        files.append(entry)
    return {"files": files, "skipped": skipped, "included": included}


def load_team(platform_registry: pathlib.Path, role_pool: pathlib.Path) -> dict:
    """Собирает секцию team: роли двух слоёв и текущие назначения.

    Args:
        platform_registry: Путь к .ai/registry/roles.json платформы (слой 1).
        role_pool: Путь к .ai/hr/role-pool.json студии (слой 2).

    Returns:
        dict: layers с ролями по слоям и assignments с назначениями на проекты.
    """
    registry = json.loads(platform_registry.read_text(encoding="utf-8"))
    layer1 = [
        {
            "id": r["id"], "name": r.get("name", ""), "zone": r.get("type", ""),
            "mandate": r.get("mandate", ""), "status": r.get("status", "active"),
        }
        for r in registry["roles"]
    ]
    pool = json.loads(role_pool.read_text(encoding="utf-8"))
    layer2 = [
        {
            "id": r["id"], "name": r["title"], "zone": r.get("zone", ""),
            "status": r.get("status", "active"), "projects": r.get("projects", []),
            "academy": r.get("academy", ""),
        }
        for r in pool["roles"]
    ]
    assignments = [
        {"role": r["id"], "layer": 2, "project": p}
        for r in pool["roles"] for p in r.get("projects", [])
    ]
    return {"layers": {1: layer1, 2: layer2}, "assignments": assignments}


def _yaml_field(brief: str, key: str) -> str:
    """Достаёт значение ключа из yaml-заголовка брифа (однострочное).

    Args:
        brief: Текст brief.md.
        key: Имя ключа.

    Returns:
        str: Значение без кавычек или пустая строка.
    """
    m = re.search(rf"^{key}:\s*\"?(.*?)\"?\s*$", brief, re.MULTILINE)
    return m.group(1) if m else ""


def load_projects(studio: pathlib.Path) -> list:
    """Собирает секцию projects: брифы и доски задач воркспейсов P-XXXX.

    Args:
        studio: Корень рабочей копии z-ai-studio.

    Returns:
        list: Карточки проектов с задачами доски.
    """
    projects = []
    for brief_path in sorted(studio.glob("projects/P-*/brief.md")):
        brief = brief_path.read_text(encoding="utf-8")
        project = {
            "id": _yaml_field(brief, "id") or brief_path.parent.name,
            "title": _yaml_field(brief, "title"),
            "scale": _yaml_field(brief, "scale_profile"),
            "kind": _yaml_field(brief, "kind"),
            "goal": _yaml_field(brief, "goal"),
            "status": _yaml_field(brief, "status"),
            "tasks": [],
        }
        board_path = brief_path.parent / "board.md"
        if board_path.exists():
            for line in board_path.read_text(encoding="utf-8").splitlines():
                m = re.match(r"^\|\s*(T-\d{4}-\d{3})\s*\|([^|]+)\|([^|]+)\|[^|]+\|([^|]+)\|$", line)
                if m:
                    project["tasks"].append(
                        {"id": m.group(1), "role": m.group(2).strip(), "title": m.group(3).strip(),
                         "status": m.group(4).strip()}
                    )
        projects.append(project)
    return projects


def load_meetings(studio: pathlib.Path) -> list:
    """Собирает секцию meetings: протоколы M-XXXX из meetings/archive.

    Args:
        studio: Корень рабочей копии z-ai-studio.

    Returns:
        list: Протоколы по возрастанию номера: id, тип, проект, дата, статус, содержимое.
    """
    meetings = []
    for path in sorted(studio.glob("meetings/archive/M-*.md")):
        text = path.read_text(encoding="utf-8")
        m = re.search(r"^id: (M-\d{4})$", text, re.MULTILINE)
        t = re.search(r"^type: (\S+)$", text, re.MULTILINE)
        p = re.search(r"^project_id: (P-\d{4})$", text, re.MULTILINE)
        s = re.search(r"^status: (\S+)$", text, re.MULTILINE)
        title = re.search(r"^# (M-\d{4} — .+)$", text, re.MULTILINE)
        meetings.append({
            "id": m.group(1) if m else path.stem,
            "type": t.group(1) if t else "",
            "project": p.group(1) if p else "",
            "status": s.group(1) if s else "",
            "date": datetime.datetime.fromtimestamp(path.stat().st_mtime).strftime("%Y-%m-%d"),
            "title": title.group(1) if title else path.name,
            "content": text,
        })
    return meetings


def checksum(manifest: dict) -> str:
    """Считает короткую чексумму манифеста без самого поля чексуммы.

    Args:
        manifest: Манифест снимка.

    Returns:
        str: Строка вида sha256:0123456789ab.
    """
    copy = dict(manifest)
    copy["meta"] = {k: v for k, v in manifest["meta"].items() if k != "checksum"}
    payload = json.dumps(copy, ensure_ascii=False, sort_keys=True).encode("utf-8")
    return "sha256:" + hashlib.sha256(payload).hexdigest()[:12]


def build_manifest(root: pathlib.Path, studio: pathlib.Path, platform: pathlib.Path,
                    total_limit: int = TOTAL_LIMIT) -> dict:
    """Собирает полный манифест снимка песочницы.

    Args:
        root: Корень песочницы.
        studio: Рабочая копия z-ai-studio (роли, протоколы, проекты).
        platform: Рабочая копия z-ai-platform (реестр ролей слоя 1).
        total_limit: Общий бюджет содержимого в байтах.

    Returns:
        dict: Манифест: meta, files, team, meetings, projects, repos.
    """
    files_section = build_files_section(root, total_limit)
    manifest = {
        "meta": {
            "generated_at": datetime.datetime.now().strftime("%Y-%m-%dT%H:%M:%S"),
            "root": str(root),
            "files_total": len(files_section["files"]),
            "files_included": files_section["included"],
            "skipped": files_section["skipped"],
            "content_bytes": sum(f.get("size", 0) for f in files_section["files"] if "content" in f),
            "limits": {"per_file": PER_FILE_LIMIT, "total": total_limit},
        },
        "files": files_section["files"],
        "team": load_team(platform / ".ai" / "registry" / "roles.json",
                          studio / ".ai" / "hr" / "role-pool.json"),
        "meetings": load_meetings(studio),
        "projects": load_projects(studio),
        "repos": REPOS,
    }
    manifest["meta"]["checksum"] = checksum(manifest)
    return manifest


def main(argv=None) -> int:
    """Точка входа: собирает манифест и записывает его в json-файл.

    Args:
        argv: Аргументы командной строки (по умолчанию sys.argv[1:]).

    Returns:
        int: Код выхода: 0 — манифест записан, 2 — ошибка входных данных.
    """
    parser = argparse.ArgumentParser(description="Сборщик снимка песочницы для хаба «Команда»")
    parser.add_argument("--root", default="/home/z/my-project", help="корень песочницы")
    parser.add_argument("--studio", default=None, help="рабочая копия z-ai-studio (по умолчанию <root>/studio-new)")
    parser.add_argument("--platform", default=None, help="рабочая копия z-ai-platform (по умолчанию <root>/platform)")
    parser.add_argument("--out", default="snapshot.json", help="куда записать манифест")
    args = parser.parse_args(argv)

    root = pathlib.Path(args.root)
    studio = pathlib.Path(args.studio) if args.studio else root / "studio-new"
    platform = pathlib.Path(args.platform) if args.platform else root / "platform"
    if not root.is_dir():
        print(f"ОШИБКА: корень песочницы не найден: {root}", file=sys.stderr)
        return 2
    if not (studio / ".ai" / "hr" / "role-pool.json").is_file():
        print(f"ОШИБКА: пул ролей студии не найден в {studio}", file=sys.stderr)
        return 2
    if not (platform / ".ai" / "registry" / "roles.json").is_file():
        print(f"ОШИБКА: реестр ролей платформы не найден в {platform}", file=sys.stderr)
        return 2

    manifest = build_manifest(root, studio, platform)
    out = pathlib.Path(args.out)
    out.write_text(json.dumps(manifest, ensure_ascii=False), encoding="utf-8")
    meta = manifest["meta"]
    print(
        f"снимок готов: {meta['files_total']} файлов, содержимое {meta['files_included']} "
        f"({meta['content_bytes'] / 1024:.0f} КБ), пропуски {meta['skipped']}, "
        f"чексумма {meta['checksum']}, записано в {out}"
    )
    return 0


if __name__ == "__main__":  # pragma: no cover
    sys.exit(main())
