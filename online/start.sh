#!/usr/bin/env bash
# Мост «Совещание» онлайн — запуск в облаке ZCode Sites.
# zai-template: v1
# version: 1.3.0
# updated: 2026-12-10
# description: Стартует сервер моста (server.mjs) на порту из $PORT (по умолчанию 3000).
# AGENT_KEY берётся из окружения: агентские методы /api/agent/* без него закрыты.
# При развёртывании реальный ключ подставляется в копию start.sh на этапе деплоя — в репозитории его нет.
set -euo pipefail
cd "$(dirname "$0")"
export PORT="${PORT:-3000}"
export AGENT_KEY="${AGENT_KEY:-}"
exec node server.mjs
