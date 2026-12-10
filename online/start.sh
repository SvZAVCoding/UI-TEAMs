#!/usr/bin/env bash
# Мост «Совещание» онлайн — запуск на раннере (любая машина с Node LTS:
# песочница сессии, локальный ПК, облачный хост; до 1.4.1 — облако ZCode Sites).
# zai-template: v1
# version: 1.4.1
# updated: 2026-12-10
# description: Стартует сервер моста (server.mjs) на порту из $PORT (по умолчанию 3000).
# Окно совещания открывается обычным адресом: http://<адрес-раннера>:<порт>/m/<токен>
# (ранее — хэш …/#t=<токен>; хэш тоже работает). Совещание после старта сервера
# восстанавливается из GitHub: meeting_online.py restore --from-github <slug> --token <токен>.
# AGENT_KEY берётся из окружения: агентские методы /api/agent/* без него закрыты.
# Ключ задаёт оператор раннера при запуске; в репозитории его нет.
set -euo pipefail
cd "$(dirname "$0")"
export PORT="${PORT:-3000}"
export AGENT_KEY="${AGENT_KEY:-}"
exec node server.mjs
