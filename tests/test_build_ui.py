#!/usr/bin/env python3
"""Тесты сборки окна «Совещание» из модульных исходников (tools/build_ui.py).

Сборка детерминирована и держит единый файл окна на месте: check ловит
рассинхрон meeting.html и ui-src/, посторонние файлы в зонах стилей и
скриптов — ошибка сборки, потеря page.html — ошибка сборки. Итоговая
сборка репозитория обязана содержать заголовок шаблона, контракт
meeting-packet и карту активного совещания.

Version: 1.0.0
Updated: 2026-12-11
"""

import pathlib
import sys

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))

import build_ui  # noqa: E402

REAL_UI = ROOT / "online" / "ui-src"


def make_ui(root):
    """Собирает минимальное дерево исходников окна во временном каталоге.

    Args:
        root: временный каталог теста.

    Returns:
        pathlib.Path: каталог ui-src с одним стилем, одним скриптом и page.html.
    """
    ui = root / "ui-src"
    (ui / "css").mkdir(parents=True)
    (ui / "js").mkdir()
    (ui / "css" / "01-base.css").write_text("body { margin: 0; }\n", encoding="utf-8")
    (ui / "js" / "01-boot.js").write_text("'use strict';\n", encoding="utf-8")
    (ui / "page.html").write_text("<body>зал</body>\n", encoding="utf-8")
    return ui


def test_assemble_is_deterministic_and_complete():
    """Сборка реальных исходников стабильна и несёт контракт и карту активного совещания.

    Returns:
        None: Ошибка теста падает ассертом.
    """
    first = build_ui.assemble(REAL_UI)
    second = build_ui.assemble(REAL_UI)
    assert first == second
    assert first.startswith("<!DOCTYPE html>\n<!-- zai-template: v1")
    assert "version: 1.9.8" in first
    assert "const REQUIRED = {" in first
    assert "function renderActiveMeeting" in first
    assert 'id="activeBox"' in first
    assert 'id="activeItems"' in first
    assert "скриншот-" in first
    assert "max-height: min(240px, 32vh)" in first
    assert "PAGE_VER = '1.9.8'" in first
    assert "file-media" in first
    assert first.rstrip().endswith("</html>")


def test_role_rounds_are_in_build():
    """Раунды ролей (v1.9.0): handoff в контракте, очередь и предохранитель цепочки.

    Сборка обязана нести событие handoff, очередь передач заданий между ролями,
    поле from в пакете раунда и ограничение цепочки раундов ролей.

    Returns:
        None: Ошибка теста падает ассертом.
    """
    first = build_ui.assemble(REAL_UI)
    assert "handoff: ['from', 'to', 'text']" in first
    assert "type === 'handoff'" in first
    assert "function pendingAll()" in first
    assert "const ROLE_ROUND_LIMIT = 5" in first
    assert "state.roleChain" in first
    assert "item.from = roleRef(a.from)" in first
    assert "handoff-line" in first
    assert "'master-of-plans'" in first


def test_assemble_without_page_is_error(tmp_path):
    """Потеря page.html останавливает сборку с понятной причиной.

    Args:
        tmp_path: временный каталог pytest.

    Returns:
        None: Ошибка теста падает ассертом.
    """
    ui = make_ui(tmp_path)
    (ui / "page.html").unlink()
    with pytest.raises(RuntimeError, match="page.html"):
        build_ui.assemble(ui)


def test_read_modules_rejects_stray_files(tmp_path):
    """Посторонний файл в зоне стилей не даёт собрать окно.

    Args:
        tmp_path: временный каталог pytest.

    Returns:
        None: Ошибка теста падает ассертом.
    """
    ui = make_ui(tmp_path)
    (ui / "css" / "notes.txt").write_text("не стиль", encoding="utf-8")
    with pytest.raises(RuntimeError, match="посторонний файл"):
        build_ui.assemble(ui)


def test_read_modules_rejects_empty_zone(tmp_path):
    """Пустая зона скриптов — нечего собирать, ошибка.

    Args:
        tmp_path: временный каталог pytest.

    Returns:
        None: Ошибка теста падает ассертом.
    """
    ui = make_ui(tmp_path)
    (ui / "js" / "01-boot.js").unlink()
    with pytest.raises(RuntimeError, match="пуст"):
        build_ui.assemble(ui)


def test_read_modules_rejects_missing_zone(tmp_path):
    """Пропавшая зона стилей — ошибка сборки, а не пустое окно.

    Args:
        tmp_path: временный каталог pytest.

    Returns:
        None: Ошибка теста падает ассертом.
    """
    ui = make_ui(tmp_path)
    for css in (ui / "css").iterdir():
        css.unlink()
    (ui / "css").rmdir()
    with pytest.raises(RuntimeError, match="нет каталога"):
        build_ui.assemble(ui)


def test_build_writes_assembled_file(tmp_path):
    """build кладёт на место ровно то, что собрали исходники.

    Args:
        tmp_path: временный каталог pytest.

    Returns:
        None: Ошибка теста падает ассертом.
    """
    ui = make_ui(tmp_path)
    out = tmp_path / "meeting.html"
    report = build_ui.build(ui, out)
    assert "meeting.html" in report
    assert out.read_text(encoding="utf-8") == build_ui.assemble(ui)


def test_check_detects_stale_and_missing_output(tmp_path):
    """check честен: свежая сборка — правда, устаревшая и пропавшая — ложь.

    Args:
        tmp_path: временный каталог pytest.

    Returns:
        None: Ошибка теста падает ассертом.
    """
    ui = make_ui(tmp_path)
    out = tmp_path / "meeting.html"
    ok, report = build_ui.check(ui, out)
    assert not ok and "не собран" in report
    build_ui.build(ui, out)
    ok, _ = build_ui.check(ui, out)
    assert ok
    (ui / "js" / "01-boot.js").write_text("'use strict';\nvar x = 1;\n", encoding="utf-8")
    ok, report = build_ui.check(ui, out)
    assert not ok and "устарел" in report


def test_main_dispatch(tmp_path, capsys, monkeypatch):
    """Точка входа собирает по умолчанию, проверяет свежесть и отвергает незнакомые команды.

    Args:
        tmp_path: временный каталог pytest.
        capsys: перехват вывода pytest.
        monkeypatch: подмена путей pytest.

    Returns:
        None: Ошибка теста падает ассертом.
    """
    ui = make_ui(tmp_path)
    out = tmp_path / "meeting.html"
    monkeypatch.setattr(build_ui, "UI_SRC", ui)
    monkeypatch.setattr(build_ui, "OUT_FILE", out)
    assert build_ui.main([]) == 0
    assert out.is_file()
    captured = capsys.readouterr()
    assert "собрано" in captured.out
    assert build_ui.main(["check"]) == 0
    assert "свежий" in capsys.readouterr().out
    (ui / "css" / "01-base.css").write_text("body { margin: 8px; }\n", encoding="utf-8")
    assert build_ui.main(["check"]) == 1
    assert "устарел" in capsys.readouterr().out
    assert build_ui.main(["nonsense"]) == 2
    assert "использование" in capsys.readouterr().err


def test_reading_helpers_v198():
    """Фичи 1.9.8: живой заголовок, непрочитанные, поиск, «новые реплики», адресация роли.

    Сборка обязана нести строку поиска с счётчиком находок, кнопку «новые реплики»,
    счётчик непрочитанных со сбросом при возврате во вкладку и адресацию роли с реплики.
    """
    first = build_ui.assemble(REAL_UI)
    assert 'id="searchLine"' in first
    assert 'id="searchBox"' in first
    assert "function applySearchFilter" in first
    assert 'id="newMsgs"' in first
    assert 'data-act="jump-new"' in first
    assert 'data-act="quote-role"' in first
    assert "document.addEventListener('visibilitychange'" in first
    assert "logNodeBase" in first


def test_repo_meeting_is_fresh():
    """Собранный в репозитории meeting.html совпадает с исходниками ui-src/.

    Returns:
        None: Ошибка теста падает ассертом.
    """
    ok, report = build_ui.check(REAL_UI, ROOT / "online" / "meeting.html")
    assert ok, report
