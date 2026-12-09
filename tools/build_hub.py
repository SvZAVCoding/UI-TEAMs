#!/usr/bin/env python3
"""Сборщик хаба «Команда» (T-0002-004).

Что делает: читает шаблон ui/team-hub.template.html и манифест снимка
(tools/sb_snapshot.py), вшивает манифест в тег team-snapshot и записывает
готовый самодостаточный HTML.
Для чего нужен: хаб открывается по ссылке из песочницы и работает офлайн —
снимок лежит внутри файла, а не рядом с ним; экранирование «<» не даёт
содержимому файлов закрыть тег script.

Version: 1.0.0
Updated: 2026-12-09
"""

import argparse
import json
import pathlib
import re
import sys

TAG_RE = re.compile(
    r'(<script type="application/json" id="team-snapshot">).*?(</script>)',
    re.DOTALL,
)


def inject(template: str, manifest: dict) -> str:
    """Вшивает манифест снимка в тег team-snapshot шаблона.

    Args:
        template: Содержимое ui/team-hub.template.html.
        manifest: Манифест снимка (объект из tools/sb_snapshot.py).

    Returns:
        str: Готовый HTML хаба со вшитым снимком.

    Raises:
        ValueError: В шаблоне нет тега team-snapshot.
    """
    payload = json.dumps(manifest, ensure_ascii=False).replace("<", "\\u003c")
    result, count = TAG_RE.subn(
        lambda m: m.group(1) + payload + m.group(2), template, count=1
    )
    if count != 1:
        raise ValueError("в шаблоне нет тега team-snapshot")
    return result


def main(argv=None) -> int:
    """Точка входа: собирает хаб из шаблона и манифеста.

    Args:
        argv: Аргументы командной строки (по умолчанию sys.argv[1:]).

    Returns:
        int: Код выхода: 0 — хаб собран, 2 — ошибка входных данных.
    """
    parser = argparse.ArgumentParser(description="Сборщик хаба «Команда»")
    parser.add_argument("--template", default="ui/team-hub.template.html",
                        help="шаблон хаба")
    parser.add_argument("--snapshot", default="snapshot.json",
                        help="манифест снимка (tools/sb_snapshot.py)")
    parser.add_argument("--out", required=True, help="куда записать собранный HTML")
    args = parser.parse_args(argv)

    template_path = pathlib.Path(args.template)
    snapshot_path = pathlib.Path(args.snapshot)
    if not template_path.is_file():
        print(f"ОШИБКА: шаблон не найден: {template_path}", file=sys.stderr)
        return 2
    if not snapshot_path.is_file():
        print(f"ОШИБКА: снимок не найден: {snapshot_path}", file=sys.stderr)
        return 2

    manifest = json.loads(snapshot_path.read_text(encoding="utf-8"))
    html = inject(template_path.read_text(encoding="utf-8"), manifest)
    out = pathlib.Path(args.out)
    out.write_text(html, encoding="utf-8")
    files_total = manifest.get("meta", {}).get("files_total", "?")
    print(
        f"хаб собран: {out} ({len(html.encode('utf-8')) / 1024:.0f} КБ), "
        f"снимок: {files_total} файлов, чексумма {manifest.get('meta', {}).get('checksum', '?')}"
    )
    return 0


if __name__ == "__main__":  # pragma: no cover
    sys.exit(main())
