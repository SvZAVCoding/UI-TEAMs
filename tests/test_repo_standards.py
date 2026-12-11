"""Тесты стандартов репозитория UI-TEAMs (T-0002-005).

Гейт внутри pytest: файловый стандарт zai-template для .md и .py,
заголовок и тег снимка в шаблоне хаба, пины экшенов в workflow,
отсутствие секретов во всех текстовых файлах репозитория.
Вложения совещаний (meetings/*/files/) — данные, не документация:
файловый шаблон на них не распространяется, а вот проверка секретов — да.

Version: 1.1.0
Updated: 2026-12-11
"""

import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))

import sb_snapshot  # noqa: E402

SECRET_PATTERNS = [re.compile(p) for p in (
    r"ghp_[A-Za-z0-9]{16,}",
    r"github_pat_[A-Za-z0-9_]{16,}",
    r"sk-[A-Za-z0-9]{16,}",
    r"AKIA[0-9A-Z]{16}",
)]


def repo_text_files():
    """Собирает текстовые файлы репозитория без .git и кэшей.

    Returns:
        list: Кортежи (относительный путь, содержимое) всех текстовых файлов.
    """
    result = []
    for path in ROOT.rglob("*"):
        rel = path.relative_to(ROOT)
        if any(part in {".git", "__pycache__", ".pytest_cache"} for part in rel.parts):
            continue
        if path.name.startswith("."):
            continue
        if path.is_file() and path.suffix.lower() in {".md", ".py", ".yml", ".json", ".html", ".gitignore", ""}:
            result.append((rel.as_posix(), path.read_text(encoding="utf-8")))
    return result


def is_attachment(rel: str) -> bool:
    """Определяет вложение совещания: файлы в meetings/*/files/ — данные, не документация.

    Args:
        rel: относительный путь файла в репозитории.

    Returns:
        bool: True — файл лежит в каталоге вложений meetings/{slug}/files/.
    """
    parts = rel.split("/")
    return len(parts) > 2 and parts[0] == "meetings" and parts[-2] == "files"


def test_markdown_files_follow_template():
    """Каждый .md репозитория — кроме вложений совещаний — несёт заголовок zai-template.

    Вложения (meetings/*/files/) — произвольные файлы участников, файловый
    шаблон к ним не применим; правда и транскрипты (truth.md, log.md) остаются
    под стандартом.

    Returns:
        None: Ошибка теста падает ассертом.
    """
    for rel, text in repo_text_files():
        if path_suffix(rel) == ".md" and not is_attachment(rel):
            assert text.startswith("<!--\nzai-template: v1"), f"{rel}: нет заголовка zai-template"
            for marker in ("version:", "updated:", "description:"):
                assert marker in text[:1500], f"{rel}: нет поля {marker}"


def test_attachment_paths_are_detected():
    """Вложения совещаний распознаются по пути meetings/{slug}/files/ — и только они.

    Returns:
        None: Ошибка теста падает ассертом.
    """
    assert is_attachment("meetings/аудит-моста/files/F-0002-a104a2-решение.md")
    assert is_attachment("meetings/x/files/y.md")
    assert not is_attachment("meetings/аудит-моста/truth.md")
    assert not is_attachment("meetings/аудит-моста/log.md")
    assert not is_attachment("online/README.md")
    assert not is_attachment("meetings/files.md")


def test_python_files_have_module_docstring():
    """Каждый .py репозитория несёт докстринг с Version и Updated.

    Returns:
        None: Ошибка теста падает ассертом.
    """
    for rel, text in repo_text_files():
        if path_suffix(rel) == ".py":
            assert text.startswith('#!/usr/bin/env python3\n"""') or text.startswith('"""'), \
                f"{rel}: нет модульного докстринга"
            assert "Version:" in text[:2500], f"{rel}: нет Version"
            assert "Updated:" in text[:2500], f"{rel}: нет Updated"


def test_hub_template_carries_snapshot_tag():
    """Шаблон хаба несёт заголовок zai-template и тег team-snapshot.

    Returns:
        None: Ошибка теста падает ассертом.
    """
    template = (ROOT / "ui" / "team-hub.template.html").read_text(encoding="utf-8")
    assert template.startswith("<!DOCTYPE html>\n<!-- zai-template: v1")
    assert 'id="team-snapshot">' in template
    assert template.rstrip().endswith("</html>")


def test_workflow_pins_actions():
    """Workflow не содержит плавающих тегов экшенов — только пины по SHA.

    Returns:
        None: Ошибка теста падает ассертом.
    """
    workflow = (ROOT / ".github" / "workflows" / "ui-teams-gates.yml").read_text(encoding="utf-8")
    uses = re.findall(r"uses:\s*(\S+)", workflow)
    assert uses, "в workflow нет шагов uses"
    for ref in uses:
        assert re.match(r"^[\w-]+/[\w-]+@[0-9a-f]{40}$", ref), f"экшен не запинен по SHA: {ref}"


def test_no_secrets_in_repo():
    """Ни один текстовый файл репозитория не содержит паттернов секретов.

    Returns:
        None: Ошибка теста падает ассертом.
    """
    for rel, text in repo_text_files():
        for pattern in SECRET_PATTERNS:
            assert not pattern.search(text), f"{rel}: найден паттерн секрета {pattern.pattern}"


def test_contract_schema_is_valid_json():
    """Схема контракта — валидный JSON с ключами oneOf и определениями пакетов.

    Returns:
        None: Ошибка теста падает ассертом.
    """
    schema = json.loads((ROOT / ".ai" / "contracts" / "ui-team-packet.schema.json").read_text(encoding="utf-8"))
    assert schema["x-version"] == "1.0.0"
    assert "action_packet" in schema["definitions"] and "event_packet" in schema["definitions"]
    assert len(sb_snapshot.REPOS) == 4


def path_suffix(rel: str) -> str:
    """Возвращает суффикс файла по относительному пути.

    Args:
        rel: Относительный путь файла.

    Returns:
        str: Суффикс в нижнем регистре, «» для файлов без суффикса.
    """
    return ("." + rel.rsplit(".", 1)[-1]).lower() if "." in rel.split("/")[-1] else ""
