#!/usr/bin/env python3
"""Сборка окна «Совещание» (online/meeting.html) из модульных исходников ui-src/.

meeting.html обязан оставаться одним самодостаточным файлом: его отдаёт сервер
моста (online/server.mjs), его тянет из GitHub CLI meeting_online.py launch,
его открывает окно по ссылке /m/{токен}. Поэтому исходники хранятся модульно
в online/ui-src/ — стили и скрипты по зонам, page.html — разметка — и склеиваются
в один файл этой сборкой. Редактировать meeting.html руками нельзя:
«python3 tools/build_ui.py build» пересобирает его из исходников,
«python3 tools/build_ui.py check» проверяет, что сборка свежая (гейт CI).
Порядок склейки — по именам файлов (01-…, 02-…): сборка детерминирована.

Version: 1.0.0
Updated: 2026-12-11
"""

import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
ONLINE = ROOT / "online"
UI_SRC = ONLINE / "ui-src"
OUT_FILE = ONLINE / "meeting.html"

CSS_EXTS = {".css"}
JS_EXTS = {".js"}

HEADER = """<!DOCTYPE html>
<!-- zai-template: v1
version: 1.9.8
updated: 2026-12-12
description: Интерфейс «Совещание» студии (слой 2): собирается из модульных исходников online/ui-src/ сборкой tools/build_ui.py (build — собрать, check — проверить свежесть); редактировать meeting.html руками нельзя. Ход совещания по протоколу meetings/protocol.md — ожидание первого сообщения, повестка, обсуждение, решения, отчёты, закрытие — с параллельными дорожками кадров и доски реализации. Обмен с ИИ-оператором идёт пакетами контракта meeting-packet.schema.json: интерфейс не вызывает модель напрямую. Онлайн-версия (mode online) обменивается теми же пакетами с сервером моста автоматически: раунды уходят POST /api/round, события ИИ приходят опросом GET /api/events, состояние после каждого сохранения становится файлом правды на сервере (POST /api/sync). Открытие окна — по ссылке-адресу с токеном (/m/{токен}); конфиг запуска и файл правды приходят с сервера; на стартовом экране карты «Продолжить» — по одной на каждое открытое совещание мультисовещательного моста (GET /api/active). Совещание, созданное в самом окне, регистрируется на мосту через POST /api/window/create. Очередь двусторонняя: сообщения человека и ролей копятся и передаются координатором потока. С 1.7.0: вставка скриншота из буфера (Ctrl+V в поле ввода), очередь ограничена по высоте и не вытесняет ввод, высота шапки подстраивается под содержимое, тосты получили токен --ink. С 1.8.0: картинки и видео показываются в транскрипте сразу (инлайн, роли прикладывают их к сообщениям), низкие окна больше не распухают — транскрипт ограничен по высоте, страница скроллится аккуратным потоком, окно само перезагружается на свежую сборку моста по метке версии. С 1.9.0: общение ролей идёт через раунды — событие handoff передаёт задание от роли роли через чат, сообщение встаёт в очередь и образует следующий раунд, исполнитель берёт задание в новом раунде и отчитывается в чат; цепочка раундов ролей без человека ограничена пятью, сообщение человека разрывает цепочку. С 1.9.2: «К списку совещаний» ведёт на главную страницу без токена — карта всех совещаний моста. С 1.9.3: клик по роли в зале открывает компактное окно роли с миссией и промптом. С 1.9.4: заголовок панели совещания, закрытые пункты повестки отдельным блоком. С 1.9.7: очередь показывает и сообщения «у ролей» (переданные в текущий раунд) — после перезагрузки страницы очередь не пропадает (Q-39), полоса очереди остаётся видимой, пока раунд формирует ответ. С 1.9.8: живой заголовок вкладки (проект, раунд и этап), счётчик непрочитанных реплик в заголовке, пока окно свёрнуто, поиск по стенограмме (кнопка и клавиша «/», Esc — сброс, фильтр с счётчиком находок), кнопка «новые реплики», когда стенограмма прокручена вверх, адресация роли одной кнопкой с её реплики (цикл идей M-0010, раунд 27).
-->
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="description" content="Совещание Z.AI Studio: интерфейс хода совещания человека и ролей студии">
<title>Совещание — Z.AI Studio</title>
"""


def _read_modules(folder, exts, what):
    """Читает модули каталога по имени файла; посторонние файлы — ошибка.

    Args:
        folder: каталог с модулями.
        exts: допустимые суффиксы файлов.
        what: имя зоны для сообщений об ошибках.

    Returns:
        str: склеенное содержимое модулей в порядке имён.
    """
    if not folder.is_dir():
        raise RuntimeError(f"нет каталога {_rel(folder)}")
    names = sorted(p.name for p in folder.iterdir())
    if not names:
        raise RuntimeError(f"каталог {_rel(folder)} пуст — нечего собирать")
    parts = []
    for name in names:
        if pathlib.Path(name).suffix.lower() not in exts:
            raise RuntimeError(f"посторонний файл {folder.name}/{name} — в зоне {what} ждём только {sorted(exts)}")
        parts.append((folder / name).read_text(encoding="utf-8"))
    return "".join(parts)


def assemble(ui_src=UI_SRC):
    """Собирает полный текст meeting.html из исходников.

    Args:
        ui_src: каталог исходников (переопределяется тестами).

    Returns:
        str: содержимое единого файла окна.
    """
    css = _read_modules(ui_src / "css", CSS_EXTS, "стилей")
    js = _read_modules(ui_src / "js", JS_EXTS, "скриптов")
    page_path = ui_src / "page.html"
    if not page_path.is_file():
        raise RuntimeError("нет online/ui-src/page.html — разметка окна потеряна")
    page = page_path.read_text(encoding="utf-8")
    return (
        HEADER
        + "<style>\n"
        + css
        + "</style>\n</head>\n"
        + page
        + "<script>\n"
        + js
        + "</script>\n</body>\n</html>\n"
    )


def _rel(path):
    """Путь для отчётов: внутри репозитория — относительный, снаружи — как есть.

    Args:
        path: путь файла или каталога.

    Returns:
        str: путь для человекочитаемых сообщений.
    """
    try:
        return str(path.relative_to(ROOT))
    except ValueError:
        return str(path)


def build(ui_src=None, out_file=None):
    """Пересобирает meeting.html и возвращает подтверждение.

    Args:
        ui_src: каталог исходников (по умолчанию — глобальный ui-src, разрешается в момент вызова).
        out_file: файл результата (по умолчанию — глобальный meeting.html).

    Returns:
        str: человекочитаемый отчёт сборки.
    """
    ui_src = ui_src if ui_src is not None else UI_SRC
    out_file = out_file if out_file is not None else OUT_FILE
    text = assemble(ui_src)
    out_file.write_text(text, encoding="utf-8")
    return f"собрано {_rel(out_file)}: {len(text)} байт"


def check(ui_src=None, out_file=None):
    """Проверяет, что meeting.html совпадает со сборкой исходников.

    Args:
        ui_src: каталог исходников (по умолчанию — глобальный ui-src, разрешается в момент вызова).
        out_file: файл результата (по умолчанию — глобальный meeting.html).

    Returns:
        tuple: (bool совпадает, str отчёт).
    """
    ui_src = ui_src if ui_src is not None else UI_SRC
    out_file = out_file if out_file is not None else OUT_FILE
    if not out_file.is_file():
        return False, f"{_rel(out_file)} не собран — запустите build"
    fresh = assemble(ui_src)
    current = out_file.read_text(encoding="utf-8")
    if fresh != current:
        return False, f"{_rel(out_file)} устарел: исходники изменены — пересоберите build"
    return True, f"{_rel(out_file)} свежий: совпадает с исходниками ui-src"


def main(argv=None):
    """Точка входа: build (по умолчанию) или check.

    Args:
        argv: аргументы командной строки.

    Returns:
        int: код выхода — 0 успех, 1 рассинхрон, 2 неверная команда.
    """
    args = list(sys.argv[1:] if argv is None else argv)
    cmd = args[0] if args else "build"
    if cmd == "build":
        print(build())
        return 0
    if cmd == "check":
        ok, report = check()
        print(report)
        return 0 if ok else 1
    print("использование: build_ui.py [build|check]", file=sys.stderr)
    return 2


if __name__ == "__main__":  # pragma: no cover
    sys.exit(main())
