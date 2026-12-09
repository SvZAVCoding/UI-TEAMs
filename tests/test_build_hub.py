"""Тесты сборщика хаба build_hub.py (T-0002-004).

Проверяется вшивание манифеста в тег team-snapshot: круг туда-обратно,
экранирование «<», отказ без тега и коды выхода CLI.

Version: 1.0.0
Updated: 2026-12-09
"""

import json
import pathlib
import re
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "tools"))

import build_hub  # noqa: E402

TEMPLATE = (
    '<!DOCTYPE html>\n<html><body>\n'
    '<script type="application/json" id="team-snapshot">null</script>\n'
    '<script>\nvar SNAPSHOT = JSON.parse('
    'document.getElementById("team-snapshot").textContent);\n</script>\n'
    '</body></html>\n'
)


def test_inject_roundtrip():
    """Манифест вшивается и извлекается обратно без потерь.

    Returns:
        None: Ошибка теста падает ассертом.
    """
    manifest = {"meta": {"generated_at": "2026-12-09T20:00:00", "files_total": 5}}
    html = build_hub.inject(TEMPLATE, manifest)
    m = re.search(
        r'<script type="application/json" id="team-snapshot">(.*?)</script>',
        html, re.DOTALL,
    )
    assert m
    assert json.loads(m.group(1)) == manifest


def test_inject_escapes_closing_tag():
    """Символ «<» экранируется: содержимое файлов не закроет тег script.

    Returns:
        None: Ошибка теста падает ассертом.
    """
    evil = "</script><b>зло</b>"
    manifest = {"files": [{"path": "x.md", "content": evil}]}
    html = build_hub.inject(TEMPLATE, manifest)
    assert "</script><b>" not in html.split('id="team-snapshot">')[1].split("</script>")[0]
    m = re.search(
        r'<script type="application/json" id="team-snapshot">(.*?)</script>',
        html, re.DOTALL,
    )
    assert json.loads(m.group(1))["files"][0]["content"] == evil


def test_inject_without_tag_raises():
    """Без тега team-snapshot сборщик отказывает с ValueError.

    Returns:
        None: Ошибка теста падает ассертом.
    """
    try:
        build_hub.inject("<html><body></body></html>", {})
        raised = False
    except ValueError:
        raised = True
    assert raised


def test_main_cli(tmp_path: pathlib.Path, capsys):
    """CLI собирает хаб из шаблона и снимка и печатает сводку.

    Args:
        tmp_path: Временный каталог pytest.
        capsys: Фикстура захвата stdout.
    """
    template = tmp_path / "tpl.html"
    snapshot = tmp_path / "snapshot.json"
    out = tmp_path / "команда.html"
    template.write_text(TEMPLATE, encoding="utf-8")
    snapshot.write_text(json.dumps({"meta": {"files_total": 7, "checksum": "sha256:0123456789ab"}}),
                        encoding="utf-8")
    rc = build_hub.main(["--template", str(template), "--snapshot", str(snapshot), "--out", str(out)])
    assert rc == 0
    text = out.read_text(encoding="utf-8")
    assert 'id="team-snapshot"' in text and "sha256:0123456789ab" in text
    assert "хаб собран" in capsys.readouterr().out


def test_main_errors(tmp_path: pathlib.Path):
    """CLI возвращает 2 без шаблона или без снимка.

    Args:
        tmp_path: Временный каталог pytest.
    """
    snapshot = tmp_path / "s.json"
    snapshot.write_text("{}", encoding="utf-8")
    template = tmp_path / "tpl.html"
    template.write_text(TEMPLATE, encoding="utf-8")
    assert build_hub.main(["--template", str(tmp_path / "nope.html"),
                           "--snapshot", str(snapshot), "--out", str(tmp_path / "o.html")]) == 2
    assert build_hub.main(["--template", str(template),
                           "--snapshot", str(tmp_path / "nope.json"), "--out", "o.html"]) == 2
    assert build_hub.main(["--template", str(tmp_path / "nope.html"),
                           "--snapshot", str(tmp_path / "nope.json"), "--out", "o.html"]) == 2
