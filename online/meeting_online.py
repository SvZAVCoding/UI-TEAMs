#!/usr/bin/env python3
"""
Онлайн-мост «Совещание» — инструмент оператора (агента чата).

CLI для команды «Запусти совещание по проекту {имя}»: разворачивает совещание
на сервере моста (launch), держит цикл ожидания — проверка очереди каждые 10 секунд (wait),
принимает пакеты раундов человека (rounds), отвечает событиями контракта meeting-packet 1.2.0
как роли (say), синхронизирует файлы правды в песочницу и GitHub (sync-truth), восстанавливает
совещание после разрыва сессии (restore, в том числе из GitHub). Конфиг: scripts/.meeting_online.json.

С 1.5.0 интерфейс «Совещание» публикуется на GitHub Pages, поэтому ссылка окна — обычный
адрес вида https://svzavcoding.github.io/UI-TEAMs/m/{токен} (без хэша; регистр важен).
Сервер моста остаётся на раннере: его публичный адрес передаётся в ссылке параметром
?bridge= (или публикуется в docs/bridge.json на Pages). Команда launch печатает обе
ссылки — рабочую с ?bridge= и чистую.

Коды выхода wait: 0 — совещание закрыто; 10 — есть раунды; 5 — окно закрыли (heartbeat угас);
4 — окно так и не открыли; 124 — таймаут ожидания.

Version: 1.5.0
Updated: 2026-12-11
"""
import argparse
import datetime as dt
import json
import secrets
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path('/home/z/my-project')
CONFIG_PATH = ROOT / 'scripts/.meeting_online.json'
PAGES_DEFAULT = 'https://svzavcoding.github.io/UI-TEAMs'

KICKOFF_L1 = ['product-owner', 'architect', 'critic', 'idea-generator', 'qa-engineer', 'ops-hr', 'flow-coordinator']
CORE_L2 = ['producer', 'hr-department']
ZONE_L2 = ['business-analyst', 'system-architect', 'frontend-developer', 'backend-developer', 'qa-engineer']


def load_config():
    cfg = {}
    if CONFIG_PATH.exists():
        try:
            cfg = json.loads(CONFIG_PATH.read_text(encoding='utf-8'))
        except ValueError:
            cfg = {}
    return cfg


def save_config(cfg):
    CONFIG_PATH.write_text(json.dumps(cfg, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def api(site, path, payload=None, method=None, agent_key=None, timeout=25):
    url = site.rstrip('/') + path
    data = None
    headers = {}
    if payload is not None:
        data = json.dumps(payload, ensure_ascii=False).encode('utf-8')
        headers['Content-Type'] = 'application/json'
    if agent_key:
        headers['x-agent-key'] = agent_key
    req = urllib.request.Request(url, data=data, headers=headers, method=method or ('POST' if data is not None else 'GET'))
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode('utf-8'))


def agent(cfg, path, payload=None):
    return api(cfg['site'], path, payload, agent_key=cfg['agent_key'])


def slug(name):
    keep = ''.join((c if (c.isascii() and (c.isalnum() or c == '-')) else '') for c in name.strip().lower())
    while '--' in keep:
        keep = keep.replace('--', '-')
    return keep.strip('-') or 'meeting'


def fmt_ts(ms):
    if not ms:
        return '—'
    return dt.datetime.fromtimestamp(ms / 1000, dt.timezone.utc).astimezone().strftime('%Y-%m-%d %H:%M:%S')


def build_launch(project, meeting_id, mtype, profile, is_new, mode='online'):
    participants = []
    if is_new:
        participants += [{'slug': s, 'layer': 1} for s in KICKOFF_L1]
    else:
        participants += [{'slug': s, 'layer': 2} for s in ZONE_L2]
    participants += [{'slug': s, 'layer': 2} for s in CORE_L2]
    return {
        'contract': 'meeting-packet',
        'version': '1.2.0',
        'kind': 'launch',
        'meeting': {'id': meeting_id, 'type': mtype},
        'project': {
            'id': None,
            'name': project,
            'new': is_new,
            'profile': profile,
            'lifecycle_stage': 'intake' if is_new else 'development',
        },
        'mode': mode,
        'participants': participants,
    }


def pages_links(token, cfg, bridge=None, pages=None):
    """Ссылка окна на GitHub Pages: рабочая (с адресом моста) и чистая.

    Args:
        token: Токен совещания.
        cfg: Конфиг моста (ключи pages, bridge_public).
        bridge: Публичный адрес сервера моста; None — берётся из конфига.
        pages: Базовый URL GitHub Pages; None — берётся из конфига или PAGES_DEFAULT.

    Returns:
        Кортеж (рабочая ссылка с ?bridge=, чистая ссылка /m/{токен}).
        Если адрес моста не задан, обе ссылки совпадают с чистой.
    """
    base = (pages or cfg.get('pages') or PAGES_DEFAULT).rstrip('/')
    clean = base + '/m/' + token
    public = (bridge or cfg.get('bridge_public') or '').rstrip('/')
    if public:
        return clean + '?bridge=' + urllib.parse.quote(public, safe=''), clean
    return clean, clean


def bridge_warning(cfg, bridge=None):
    """Предупреждение, если адрес моста не задан: чистая ссылка не подключится."""
    if bridge or cfg.get('bridge_public'):
        return None
    return ('адрес моста не задан: передайте --bridge или опубликуйте docs/bridge.json — '
            'иначе чистая ссылка /m/{токен} не подключится к серверу')


def cmd_launch(args, cfg):
    launch = build_launch(args.project, args.meeting_id, args.type, args.profile, not args.existing)
    token = args.token or secrets.token_urlsafe(12)
    res = agent(cfg, '/api/agent/launch', {'launch': launch, 'token': token})
    cfg.update({'token': res['token'], 'project': args.project, 'meeting_id': args.meeting_id})
    save_config(cfg)
    link, clean = pages_links(res['token'], cfg, args.bridge, args.pages)
    print(json.dumps({'ok': True, 'url': link, 'url_clean': clean, 'token': res['token'],
                      'bridge': args.bridge or cfg.get('bridge_public'),
                      'warning': bridge_warning(cfg, args.bridge), 'launch': launch},
                     ensure_ascii=False, indent=2))
    return 0


def cmd_status(args, cfg):
    res = agent(cfg, '/api/agent/status')
    print(json.dumps(res, ensure_ascii=False, indent=2))
    return 0


def cmd_rounds(args, cfg):
    res = agent(cfg, '/api/agent/rounds?mark=routed')
    print(json.dumps(res, ensure_ascii=False, indent=2))
    return 0


def cmd_say(args, cfg):
    text = Path(args.file).read_text(encoding='utf-8') if args.file else sys.stdin.read()
    packet = json.loads(text)
    res = agent(cfg, '/api/agent/events', {'packet': packet})
    print(json.dumps(res, ensure_ascii=False, indent=2))
    return 0


def cmd_wait(args, cfg):
    """Цикл ожидания: проверка совещания каждые args.interval секунд.
    Выход: 10 — есть раунды человека; 0 — совещание закрыто; 5 — окно закрыли;
    4 — окно не открывали; 124 — таймаут."""
    deadline = time.time() + args.timeout
    first_open_at = None
    heartbeat_timeout_ms = args.heartbeat_timeout * 1000
    never_opened_ms = args.never_opened * 1000
    while True:
        try:
            st = agent(cfg, '/api/agent/status')
        except Exception as err:  # сервер моста недоступен — это не закрытие, пробуем дальше
            print(json.dumps({'poll_error': str(err)}, ensure_ascii=False), flush=True)
            if time.time() >= deadline:
                print(json.dumps({'exit': 'timeout', 'reason': 'server unreachable'}, ensure_ascii=False), flush=True)
                return 124
            time.sleep(args.interval)
            continue
        if st.get('open') and (st.get('heartbeat_age_ms') is not None or st.get('last_seen_ago_ms') is not None):
            if first_open_at is None and (st.get('last_seen_ago_ms') is not None):
                first_open_at = time.time()
        if st.get('closed_at'):
            print(json.dumps({'exit': 'closed', 'status': st}, ensure_ascii=False), flush=True)
            return 0
        if st.get('pending_rounds'):
            rounds = agent(cfg, '/api/agent/rounds?mark=routed')
            print(json.dumps({'exit': 'rounds', 'status': st, 'rounds': rounds['rounds']}, ensure_ascii=False), flush=True)
            return 10
        age = st.get('heartbeat_age_ms')
        left = st.get('left_ago_ms')
        if age is not None and age > heartbeat_timeout_ms and (left is not None or (st.get('rounds_total') or 0) > 0):
            print(json.dumps({'exit': 'window-closed', 'status': st}, ensure_ascii=False), flush=True)
            return 5
        if age is None and (st.get('last_seen_ago_ms') is not None) and (st.get('last_seen_ago_ms') > never_opened_ms):
            print(json.dumps({'exit': 'no-window', 'status': st}, ensure_ascii=False), flush=True)
            return 4
        if time.time() >= deadline:
            print(json.dumps({'exit': 'timeout', 'status': st}, ensure_ascii=False), flush=True)
            return 124
        time.sleep(args.interval)


def truth_md(snapshot, project_name):
    st = snapshot.get('status', {})
    state = snapshot.get('state') or {}
    lines = []
    lines.append("<!--")
    lines.append("zai-template: v1")
    lines.append("version: 1.0.0")
    lines.append("updated: " + dt.datetime.now(dt.timezone.utc).astimezone().strftime('%Y-%m-%d'))
    lines.append("description: Файл правды онлайн-совещания " + project_name + ": зал, этап, очередь, решения, задачи. Генерируется meeting_online.py sync-truth из состояния на сервере моста.")
    lines.append("-->")
    lines.append("")
    lines.append(f"# Файл правды — {project_name}")
    meeting = state.get('meeting') or {}
    lines.append('')
    lines.append(f"- Совещание: **{meeting.get('id', '—')}** ({meeting.get('type', '—')})")
    lines.append(f"- Этап: **{state.get('stage', '—')}** · Раунд: {state.get('round', 0)} · Ждём: {state.get('awaiting', '—')}")
    lines.append(f"- Обновлено: {fmt_ts(state.get('updated'))} · Версий правды: {st.get('state_version', 0)}")
    if state.get('closed'):
        lines.append(f"- Закрыто: **{state['closed']}** — итог: {state.get('summary') or '—'}")
    lines.append('')
    lines.append('## Зал')
    parts = state.get('participants') or []
    if parts:
        lines.append('| Слой | Роль | Статус |')
        lines.append('|---|---|---|')
        for p in parts:
            lines.append(f"| {p.get('layer', '?')} | {p.get('slug', '?')} | {p.get('status', '?')} |")
    lines.append('')
    lines.append('## Очередь сообщений')
    queue = state.get('queue') or []
    if queue:
        lines.append('| ID | От | Кому | Статус | Сообщение |')
        lines.append('|---|---|---|---|---|')
        for m in queue:
            to = m.get('to') or {'slug': 'всем'}
            lines.append(f"| {m.get('id', '—')} | {(m.get('from') or {}).get('slug', '—')} | {to.get('slug', 'всем')} | {m.get('status', 'pending')} | {str(m.get('text', ''))[:120]} |")
    else:
        lines.append('_Пуста._')
    lines.append('')
    lines.append('## Решения')
    decisions = state.get('decisions') or []
    if decisions:
        for d in decisions:
            owner = (d.get('owner') or {}).get('slug', '—')
            lines.append(f"- **{d.get('id', '—')}** ({d.get('status', '—')}, владелец {owner}): {d.get('text', '')}")
    else:
        lines.append('_Пока нет._')
    lines.append('')
    lines.append('## Задачи')
    tasks = state.get('tasks') or []
    if tasks:
        for t in tasks:
            owner = (t.get('owner') or {}).get('slug', '—')
            lines.append(f"- **{t.get('id', '—')}** [{t.get('status', 'todo')}] {t.get('title', '')} — исполнитель {owner}, приёмка: {t.get('acceptance', '')}")
    else:
        lines.append('_Пока нет._')
    return '\n'.join(lines) + '\n'


def log_md(snapshot):
    state = snapshot.get('state') or {}
    project = state.get('project', {}).get('name', 'совещание')
    lines = ['<!--',
             'zai-template: v1',
             'version: 1.0.0',
             'updated: ' + dt.datetime.now(dt.timezone.utc).astimezone().strftime('%Y-%m-%d'),
             'description: Транскрипт онлайн-совещания ' + project + ' (M-номер в yaml ниже). Генерируется meeting_online.py sync-truth.',
             '-->',
             '',
             '# Транскрипт совещания', '']
    for item in state.get('log') or []:
        kind = item.get('kind', 'note')
        ts = fmt_ts(item.get('ts'))
        who = 'Человек'
        if kind == 'role_reply' or kind == 'report':
            role = item.get('role') or {}
            who = f"Роль {role.get('slug', '?')} (слой {role.get('layer', '?')})"
        elif kind == 'system':
            who = 'Система'
        elif kind == 'human_action':
            who = 'Действие человека'
        text = item.get('text') or item.get('done') or ''
        extra = ''
        if kind == 'report':
            extra = f" · сделано: {item.get('done')} · далее: {item.get('next')} · блокеры: {item.get('blockers')}"
        lines.append(f"**[{ts}] {who}:** {text}{extra}")
        lines.append('')
    return '\n'.join(lines)


def cmd_sync_truth(args, cfg):
    snapshot = agent(cfg, '/api/agent/state')
    out = Path(args.dir)
    out.mkdir(parents=True, exist_ok=True)
    project = cfg.get('project') or (snapshot.get('launch') or {}).get('project', {}).get('name', 'meeting')
    (out / 'launch.json').write_text(json.dumps(snapshot.get('launch'), ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    (out / 'state.json').write_text(json.dumps(snapshot.get('state'), ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    queue = {'queue': ((snapshot.get('state') or {}).get('queue') or []), 'taken_at': int(time.time() * 1000)}
    (out / 'queue.json').write_text(json.dumps(queue, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    (out / 'truth.md').write_text(truth_md(snapshot, project), encoding='utf-8')
    (out / 'log.md').write_text(log_md(snapshot), encoding='utf-8')
    print(json.dumps({'ok': True, 'dir': str(out), 'files': ['launch.json', 'state.json', 'queue.json', 'truth.md', 'log.md']}, ensure_ascii=False))
    return 0


def cmd_close(args, cfg):
    res = agent(cfg, '/api/agent/close')
    print(json.dumps(res, ensure_ascii=False, indent=2))
    return 0


def cmd_restore(args, cfg):
    state = None
    if args.state_file:
        state = json.loads(Path(args.state_file).read_text(encoding='utf-8'))
    elif args.from_github:
        owner, repo = args.repo.split('/')
        raw = f'https://raw.githubusercontent.com/{owner}/{repo}/{args.branch}/meetings/{args.from_github}/state.json'
        with urllib.request.urlopen(raw, timeout=30) as resp:
            state = json.loads(resp.read().decode('utf-8'))
    launch = json.loads(Path(args.launch_file).read_text(encoding='utf-8')) if args.launch_file else None
    if launch is None and state:
        launch = {
            'contract': 'meeting-packet', 'version': '1.2.0', 'kind': 'launch',
            'meeting': state.get('meeting'), 'project': state.get('project'),
            'mode': 'online',
            'participants': [{'slug': p['slug'], 'layer': p['layer']} for p in (state.get('participants') or [])],
        }
    payload = {'launch': launch, 'state': state}
    if args.token:
        payload['token'] = args.token
    res = agent(cfg, '/api/agent/restore', payload)
    if args.token:
        cfg.update({'token': res['token']})
        save_config(cfg)
    link, clean = pages_links(res['token'], cfg, args.bridge, args.pages)
    print(json.dumps({'ok': True, 'url': link, 'url_clean': clean, 'token': res['token'],
                      'warning': bridge_warning(cfg, args.bridge), 'status': res['status']},
                     ensure_ascii=False, indent=2))
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest='cmd', required=True)

    p = sub.add_parser('launch', help='развернуть совещание на сервере моста')
    p.add_argument('--project', required=True)
    p.add_argument('--meeting-id', default='M-0000')
    p.add_argument('--type', default='kickoff')
    p.add_argument('--profile', default='M', choices=['S', 'M', 'L', 'XL'])
    p.add_argument('--existing', action='store_true', help='существующий проект: роли слоя 2 по зонам')
    p.add_argument('--token', default=None)
    p.add_argument('--bridge', default=None, help='публичный адрес сервера моста для ссылки окна (по умолчанию bridge_public из конфига)')
    p.add_argument('--pages', default=None, help='базовый URL GitHub Pages (по умолчанию из конфига)')

    sub.add_parser('status', help='статус совещания')
    sub.add_parser('rounds', help='забрать пакеты раундов (пометить переданными)')
    p = sub.add_parser('say', help='отправить пакет событий (как роли)')
    p.add_argument('--file', default=None)

    p = sub.add_parser('wait', help='цикл ожидания: проверка каждые N секунд')
    p.add_argument('--timeout', type=int, default=540)
    p.add_argument('--interval', type=int, default=10)
    p.add_argument('--heartbeat-timeout', type=int, default=120)
    p.add_argument('--never-opened', type=int, default=900)

    p = sub.add_parser('sync-truth', help='выгрузить файлы правды в каталог песочницы')
    p.add_argument('--dir', required=True)

    sub.add_parser('close', help='закрыть совещание от имени агента')

    p = sub.add_parser('restore', help='восстановить совещание на (перезапущенном) сервере')
    p.add_argument('--state-file', default=None)
    p.add_argument('--launch-file', default=None)
    p.add_argument('--from-github', default=None, help='slug проекта в UI-TEAMs/meetings/')
    p.add_argument('--repo', default='SvZAVCoding/UI-TEAMs')
    p.add_argument('--branch', default='main', help='ветка с файлами правды (быстрая: meetings/genom-war)')
    p.add_argument('--token', default=None)
    p.add_argument('--bridge', default=None, help='публичный адрес сервера моста для ссылки окна')
    p.add_argument('--pages', default=None, help='базовый URL GitHub Pages')

    args = parser.parse_args()
    cfg = load_config()
    if not cfg.get('site'):
        cfg.setdefault('site', input('Сайт моста (https://...): ').strip() if sys.stdin.isatty() else '')
        if not cfg['site']:
            print('Не задан сайт моста в scripts/.meeting_online.json', file=sys.stderr)
            return 2
    handlers = {
        'launch': cmd_launch, 'status': cmd_status, 'rounds': cmd_rounds, 'say': cmd_say,
        'wait': cmd_wait, 'sync-truth': cmd_sync_truth, 'close': cmd_close, 'restore': cmd_restore,
    }
    return handlers[args.cmd](args, cfg)


if __name__ == '__main__':
    sys.exit(main())
