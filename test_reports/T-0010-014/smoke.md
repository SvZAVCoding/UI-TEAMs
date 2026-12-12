<!--
zai-template: v1
version: 1.0.0
updated: 2026-12-12
description: Smoke-отчёт релиза v1.0.0 окна «Совещание» (T-0010-014): критические пути 5/5. Заголовок zai-template восстановлен (гейт test_repo_standards красный после релиза — QA-прогон M-0010 Q-38).
-->

# SMOKE | T-0010-014 | v1.0.0

- Сборка собирается: python3 tools/build_ui.py build — OK (meeting.html 218178 байт, совпадает с ui-src)
- Тесты: python3 -m pytest -q — 51/51 passed
- Свежесть: build_ui.py check — свежая
- Сервер моста: healthz — ok, version 1.9.x, окна /m/{токен} отдаются (HTTP 200)
- Критические пути: запуск, раунды, очередь, решения, файлы, синхронизация правды — живые (состояние моста M-0009/M-0010)

Вердикт: smoke 5/5 PASS
