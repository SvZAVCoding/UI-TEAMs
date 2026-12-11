#!/usr/bin/env python3
"""
Онлайн-мост «Совещание» — инструмент оператора (агента чата).

CLI для команды «Запусти совещание по проекту {имя}»: перед запуском берёт
актуальные файлы моста (server.mjs, meeting.html) из GitHub, поднимает сервер
в песочнице чата (порт 3000 — панель Preview), разворачивает совещание (launch),
держит цикл ожидания (wait), отвечает событиями контракта meeting-packet 1.3.0
как роли (say), синхронизирует файлы правды и файлы совещания в песочницу и GitHub
(sync-truth --push), восстанавливает совещание после разрыва сессии (restore,
в том числе из GitHub). Конфиг: scripts/.meeting_online.json.

С 1.6.0: запуск по умолчанию берёт файлы моста из GitHub (публичный raw,
токен — если есть в upload/AI token.txt), сервер стартует сам, ссылка на окно
/m/{токен} открывается в панели Preview. Файлы к сообщениям — до 5 МБ,
попадают в правду и в GitHub (meetings/{проект}/files/).

Аудит 1.6.1: stop_server не убивает чужой процесс при переиспользовании pid
(проверка /proc/{pid}/cmdline на Linux), повторное использование сервера
допускается только если ключ агента подходит (GET /api/agent/status).

Коды выхода wait: 0 — совещание закрыто; 10 — есть раунды; 5 — окно закрыли (heartbeat угас);
4 — окно так и не открыли; 124 — таймаут ожидания.

С 1.8.0: мост мультисовещательный — сервер держит несколько совещаний одновременно,
CLI адресует своё совещание токеном из конфига (token) во все агентские вызовы
(status/rounds/events/state/files/close); base правды на GitHub — имя каталога,
переданного в --dir (meetings/{имя-каталога}), а не пересчёт slug из имени проекта.

Version: 1.8.0
Updated: 2026-12-11
"""
import argparse
import base64
import datetime as dt
import json
import os
import secrets
import signal
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import quote, urlparse

ROOT = Path('/home/z/my-project')
CONFIG_PATH = Path(os.environ.get('MEETING_CONFIG_PATH') or (ROOT / 'scripts/.meeting_online.json'))
TOKEN_PATH = ROOT / 'upload/AI token.txt'
DEFAULT_REPO = 'SvZAVCoding/UI-TEAMs'
DEFAULT_BRANCH = 'main'
DEFAULT_SITE = 'http://127.0.0.1:3000'

KICKOFF_L1 = ['product-owner', 'architect', 'critic', 'idea-generator', 'qa-engineer', 'ops-hr', 'flow-coordinator']
CORE_L2 = ['producer', 'hr-department']
ZONE_L2 = ['business-analyst', 'system-architect', 'frontend-developer', 'backend-developer', 'qa-engineer']


def load_config():
    cfg = {
        'site': DEFAULT_SITE,
        'repo': DEFAULT_REPO,
        'branch': DEFAULT_BRANCH,
        'agent_key': '',
    }
    if CONFIG_PATH.exists():
        try:
            cfg.update(json.loads(CONFIG_PATH.read_text(encoding='utf-8')))
        except ValueError:
            pass
    cfg.setdefault('site', DEFAULT_SITE)
    cfg.setdefault('repo', DEFAULT_REPO)
    cfg.setdefault('branch', DEFAULT_BRANCH)
    cfg.setdefault('agent_key', '')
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


def agent(cfg, path, payload=None, timeout=25, token=None):
    """Агентский вызов: токен совещания из конфига (или явный token='').

    Args:
        cfg: конфиг (site, agent_key, token).
        path: путь агентского API (возможно уже с query).
        payload: тело POST или None для GET.
        timeout: таймаут запроса.
        token: None — взять cfg['token']; '' — не отправлять токен (проверка ключа);
            строка — адресовать конкретное совещание.

    Returns:
        dict: разобранный JSON ответа моста.
    """
    tok = cfg.get('token') if token is None else token
    if tok:
        sep = '&' if '?' in path else '?'
        path = path + sep + 'token=' + quote(tok)
    return api(cfg['site'], path, payload, agent_key=cfg['agent_key'], timeout=timeout)


def agent_bytes(cfg, path, timeout=60, token=None):
    tok = cfg.get('token') if token is None else token
    if tok:
        sep = '&' if '?' in path else '?'
        path = path + sep + 'token=' + quote(tok)
    req = urllib.request.Request(cfg['site'].rstrip('/') + path, headers={'x-agent-key': cfg['agent_key']})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def slug(name):
    value = str(name).lower().replace(' ', '-')
    keep = ''.join((c if (c.isalnum() or c == '-') else '') for c in value)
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
        'version': '1.3.0',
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


# ---------- GitHub: файлы моста и файлы правды ----------

def github_token():
    try:
        return TOKEN_PATH.read_text(encoding='utf-8').strip()
    except OSError:
        return ''


def gh_headers():
    headers = {'Accept': 'application/vnd.github+json', 'User-Agent': 'zai-ops',
               'X-GitHub-Api-Version': '2022-11-28'}
    token = github_token()
    if token:
        headers['Authorization'] = 'Bearer ' + token
    return headers


def gh_file(repo, branch, path):
    """Читает файл из ветки через Contents API (без кэша raw CDN).

    Args:
        repo: owner/repo.
        branch: ветка.
        path: путь в репозитории.

    Returns:
        bytes: содержимое файла.

    Raises:
        RuntimeError: файл не найден.
    """
    status, resp = gh_api(f'/repos/{repo}/contents/{quote(path)}?ref={branch}')
    if status != 200 or not isinstance(resp, dict):
        raise RuntimeError(f'GitHub {status} {path}: {resp.get("message") if isinstance(resp, dict) else resp}')
    return base64.b64decode(resp.get('content', ''))


def fetch_assets(repo, branch, dest):
    """Скачивает server.mjs и meeting.html из GitHub в каталог моста.

    Args:
        repo: owner/repo.
        branch: ветка с файлами.
        dest: каталог online (рядом с meeting_online.py или ui-teams/online).

    Returns:
        dict: список скачанных файлов и их размер.

    Raises:
        RuntimeError: файл не скачался или не похож на файл моста.
    """
    dest = Path(dest)
    dest.mkdir(parents=True, exist_ok=True)
    loaded = []
    for name, marker in (('server.mjs', 'createServer'), ('meeting.html', 'meeting-launch')):
        data = gh_file(repo, branch, 'online/' + name)
        text = data.decode('utf-8', 'replace')
        if marker not in text:
            raise RuntimeError(f'{name} из GitHub не похож на файл моста')
        (dest / name).write_bytes(data)
        loaded.append({'path': 'online/' + name, 'bytes': len(data)})
    return {'repo': repo, 'branch': branch, 'assets': loaded, 'dir': str(dest)}


def online_dir():
    here = Path(__file__).resolve().parent
    if (here / 'server.mjs').exists():
        return here
    return ROOT / 'ui-teams' / 'online'


def site_port(site):
    parsed = urlparse(site)
    return parsed.port or (443 if parsed.scheme == 'https' else 80)


def server_healthy(site, expect_pid=None):
    try:
        req = urllib.request.Request(site.rstrip('/') + '/healthz', headers={'User-Agent': 'zai-ops'})
        with urllib.request.urlopen(req, timeout=2) as resp:
            if resp.status != 200:
                return False
            data = json.loads(resp.read().decode('utf-8') or '{}')
            if expect_pid is not None and int(data.get('pid') or 0) != int(expect_pid):
                return False
            return True
    except Exception:
        return False


def pid_is_bridge(pid):
    """Проверяет, что pid принадлежит процессу server.mjs (защита от переиспользования pid).

    Args:
        pid: номер процесса.

    Returns:
        bool: True — это процесс моста (или /proc недоступен, поведение как раньше).
    """
    try:
        cmdline = Path(f'/proc/{int(pid)}/cmdline').read_bytes().decode('utf-8', 'replace')
    except (FileNotFoundError, NotADirectoryError):
        return True  # /proc нет — не Linux, верим номеру как раньше
    except (OSError, ValueError):
        return False
    return 'server.mjs' in cmdline


def stop_server(cfg):
    pid = cfg.get('pid')
    if not pid:
        return
    if pid_is_bridge(pid):
        try:
            os.kill(int(pid), signal.SIGTERM)
        except (OSError, ValueError):
            pass
    else:
        print(json.dumps({'warning': f'pid {pid} больше не процесс моста — не трогаю (pid переиспользован)'}, ensure_ascii=False), flush=True)
    cfg.pop('pid', None)
    save_config(cfg)
    time.sleep(0.5)


def ensure_server(cfg, restart=False):
    """Поднимает сервер моста, если он не отвечает; при restart — перезапускает.

    Args:
        cfg: конфиг (site, agent_key, repo, branch).
        restart: убить старый процесс и стартовать заново.

    Returns:
        bool: сервер отвечает по /healthz.
    """
    site = cfg['site'].rstrip('/')
    if restart:
        stop_server(cfg)
    if not restart and server_healthy(site):
        try:
            agent(cfg, '/api/agent/status', timeout=5, token='')
        except Exception as err:
            # ключ не подходит: сервер чужой или перезапущен с другим ключом — поднимаем свой
            print(json.dumps({'warning': 'мост отвечает, но ключ агента не подходит — перезапускаю',
                              'error': str(err)}, ensure_ascii=False), flush=True)
            stop_server(cfg)
        else:
            print(json.dumps({'server': 'reuse', 'site': site}, ensure_ascii=False), flush=True)
            return True
    dest = online_dir()
    if not (dest / 'server.mjs').exists():
        fetch_assets(cfg.get('repo', DEFAULT_REPO), cfg.get('branch', DEFAULT_BRANCH), dest)
    if not cfg.get('agent_key'):
        cfg['agent_key'] = secrets.token_hex(20)
        save_config(cfg)
    env = os.environ.copy()
    env['PORT'] = str(site_port(site))
    env['AGENT_KEY'] = cfg['agent_key']
    log_path = ROOT / 'scripts/.meeting_server.log'
    log = open(log_path, 'ab')
    proc = subprocess.Popen(['node', 'server.mjs'], cwd=str(dest), env=env,
                            stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT,
                            start_new_session=True)
    cfg['pid'] = proc.pid
    save_config(cfg)
    deadline = time.time() + 20
    while time.time() < deadline:
        if proc.poll() is not None:
            break
        if server_healthy(site, proc.pid):
            print(json.dumps({'server': 'started', 'site': site, 'pid': proc.pid,
                              'log': str(log_path)}, ensure_ascii=False), flush=True)
            return True
        time.sleep(0.3)
    print(json.dumps({'error': 'сервер моста не поднялся', 'log': str(log_path),
                      'pid': proc.pid}, ensure_ascii=False), flush=True)
    return False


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
    files = (snapshot.get('files') or state.get('files') or [])
    if files:
        lines.append('')
        lines.append('## Файлы')
        for f in files:
            lines.append(f"- **{f.get('name', 'file')}** ({f.get('id', '—')}, {f.get('size', 0)} Б)")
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
        if item.get('files'):
            extra += ' · файлы: ' + ', '.join(f.get('name', 'file') for f in item['files'])
        lines.append(f"**[{ts}] {who}:** {text}{extra}")
        lines.append('')
    return '\n'.join(lines)


def cmd_launch(args, cfg):
    if not args.no_fetch:
        try:
            assets = fetch_assets(cfg.get('repo', DEFAULT_REPO), cfg.get('branch', DEFAULT_BRANCH), online_dir())
            print(json.dumps({'assets': assets}, ensure_ascii=False), flush=True)
        except Exception as err:
            print(json.dumps({'warning': 'файлы моста не скачаны из GitHub, используется локальная копия',
                              'error': str(err)}, ensure_ascii=False), flush=True)
    if not ensure_server(cfg, restart=True):
        return 1
    launch = build_launch(args.project, args.meeting_id, args.type, args.profile, not args.existing)
    token = args.token or secrets.token_urlsafe(12)
    res = agent(cfg, '/api/agent/launch', {'launch': launch, 'token': token})
    cfg.update({'token': res['token'], 'project': args.project, 'meeting_id': args.meeting_id})
    save_config(cfg)
    url = cfg['site'].rstrip('/') + '/m/' + res['token']
    print(json.dumps({'ok': True, 'url': url, 'preview': url, 'token': res['token'],
                      'launch': launch, 'server': cfg['site'].rstrip('/')},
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
    payload = {'packet': packet}
    if cfg.get('token'):
        payload['token'] = cfg['token']
    res = agent(cfg, '/api/agent/events', payload)
    print(json.dumps(res, ensure_ascii=False, indent=2))
    return 0


def cmd_wait(args, cfg):
    """Цикл ожидания: проверка совещания каждые args.interval секунд.

    Выход: 10 — есть раунды человека; 0 — совещание закрыто; 5 — окно закрыли;
    4 — окно не открывали; 124 — таймаут ожидания.
    """
    deadline = time.time() + args.timeout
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


def safe_file_name(name):
    value = str(name or 'file').replace('/', '_').replace('\\', '_')
    value = ''.join(c for c in value if c.isprintable() and c not in '<>:"|?*')
    value = value.strip().rstrip('. ')[:80]
    return value or 'file'


def gh_api(path, method='GET', payload=None):
    data = json.dumps(payload).encode('utf-8') if payload is not None else None
    req = urllib.request.Request('https://api.github.com' + path, data=data, method=method,
                                headers=dict(gh_headers(), **{'Content-Type': 'application/json'}))
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            body = resp.read()
            return resp.status, (json.loads(body) if body else {})
    except urllib.error.HTTPError as err:
        body = err.read()
        try:
            return err.code, json.loads(body)
        except Exception:
            return err.code, {'message': body.decode('utf-8', 'replace')[:300]}


def gh_put_file(repo, branch, path, data, message):
    """Кладёт файл в ветку через Contents API (создание или обновление).

    Args:
        repo: owner/repo.
        branch: ветка.
        path: путь в репозитории.
        data: байты файла.
        message: сообщение коммита.

    Returns:
        dict: ответ GitHub или ошибка.
    """
    status, current = gh_api(f'/repos/{repo}/contents/{quote(path)}?ref={branch}')
    payload = {'message': message, 'content': base64.b64encode(data).decode('ascii'), 'branch': branch}
    if status == 200 and isinstance(current, dict):
        payload['sha'] = current.get('sha')
    status, resp = gh_api(f'/repos/{repo}/contents/{quote(path)}', 'PUT', payload)
    if status not in (200, 201):
        raise RuntimeError(f'GitHub {status} {path}: {resp.get("message") if isinstance(resp, dict) else resp}')
    return resp


def push_truth(cfg, project, out):
    """Пушит файлы правды и файлы совещания в meetings/{имя-каталога}/ на GitHub.

    Args:
        cfg: конфиг с repo/branch.
        project: имя проекта (для сообщений коммитов).
        out: каталог с файлами правды — его имя и есть адрес совещания в meetings/.

    Returns:
        dict: репозиторий, ветка, путь, список файлов.
    """
    repo = cfg.get('repo', DEFAULT_REPO)
    branch = cfg.get('branch', DEFAULT_BRANCH)
    base = 'meetings/' + Path(out).name
    names = ['launch.json', 'state.json', 'queue.json', 'truth.md', 'log.md', 'files.json']
    files = []
    for name in names:
        path = out / name
        if path.exists():
            gh_put_file(repo, branch, f'{base}/{name}', path.read_bytes(),
                        f'meetings: {name} {project} (sync-truth)')
            files.append(f'{base}/{name}')
    files_dir = out / 'files'
    if files_dir.exists():
        for path in sorted(files_dir.iterdir()):
            if path.is_file():
                gh_put_file(repo, branch, f'{base}/files/{path.name}', path.read_bytes(),
                            f'meetings: файл {path.name} {project} (sync-truth)')
                files.append(f'{base}/files/{path.name}')
    print(json.dumps({'ok': True, 'repo': repo, 'branch': branch, 'base': base, 'pushed': files},
                     ensure_ascii=False, indent=2))
    return {'repo': repo, 'branch': branch, 'base': base, 'pushed': files}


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

    files_dir = out / 'files'
    files_dir.mkdir(parents=True, exist_ok=True)
    manifest = []
    for f in snapshot.get('files') or []:
        try:
            data = agent_bytes(cfg, '/api/agent/files/' + f['id'])
        except Exception as err:
            print(json.dumps({'warning': f'файл {f.get("name")} не скачан', 'error': str(err)}, ensure_ascii=False), flush=True)
            continue
        local = safe_file_name(f['id'] + '-' + f.get('name', 'file'))
        (files_dir / local).write_bytes(data)
        manifest.append({'id': f['id'], 'name': f.get('name', 'file'), 'mime': f.get('mime'),
                         'size': f.get('size', len(data)), 'path': local, 'from': f.get('from', 'human')})
    (out / 'files.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

    result = {'ok': True, 'dir': str(out), 'files': ['launch.json', 'state.json', 'queue.json', 'truth.md', 'log.md', 'files.json'],
              'attachments': len(manifest)}
    if args.push:
        result['push'] = push_truth(cfg, project, out)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


def fetch_github_truth(repo, branch, project_slug):
    """Собирает файлы правды и вложения из GitHub для restore.

    Args:
        repo: owner/repo.
        branch: ветка.
        project_slug: каталог meetings/{slug}.

    Returns:
        tuple: (launch, state, files) — файлы как dict с base64 data.
    """
    base = f'meetings/{project_slug}'
    launch = json.loads(gh_file(repo, branch, base + '/launch.json').decode('utf-8'))
    state = json.loads(gh_file(repo, branch, base + '/state.json').decode('utf-8'))
    if not state:
        raise RuntimeError(f'в {base}/state.json нет состояния — совещание не начиналось')
    files = []
    try:
        manifest = json.loads(gh_file(repo, branch, base + '/files.json').decode('utf-8'))
    except Exception:
        manifest = []
    for item in manifest:
        data = gh_file(repo, branch, base + '/files/' + item['path'])
        files.append({'id': item.get('id'), 'name': item.get('name'), 'mime': item.get('mime'),
                      'data': base64.b64encode(data).decode('ascii'), 'from': item.get('from', 'human')})
    return launch, state, files


def cmd_restore(args, cfg):
    state = None
    launch = None
    files = []
    if args.state_file:
        state = json.loads(Path(args.state_file).read_text(encoding='utf-8'))
    if args.launch_file:
        launch = json.loads(Path(args.launch_file).read_text(encoding='utf-8'))
    if args.from_github:
        launch, state, files = fetch_github_truth(args.repo, args.branch, slug(args.from_github))
    if launch is None and state:
        launch = {
            'contract': 'meeting-packet', 'version': '1.3.0', 'kind': 'launch',
            'meeting': state.get('meeting'), 'project': state.get('project'),
            'mode': 'online',
            'participants': [{'slug': p['slug'], 'layer': p['layer']} for p in (state.get('participants') or [])],
        }
    payload = {'launch': launch, 'state': state, 'files': files}
    if args.token:
        payload['token'] = args.token
    res = agent(cfg, '/api/agent/restore', payload)
    if args.token:
        cfg.update({'token': res['token']})
        save_config(cfg)
    print(json.dumps({'ok': True, 'url': cfg['site'].rstrip('/') + '/m/' + res['token'],
                      'token': res['token'], 'status': res['status'], 'files': len(files)},
                     ensure_ascii=False, indent=2))
    return 0


def cmd_close(args, cfg):
    res = agent(cfg, '/api/agent/close')
    print(json.dumps(res, ensure_ascii=False, indent=2))
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest='cmd', required=True)

    p = sub.add_parser('launch', help='взять файлы моста из GitHub, поднять сервер и развернуть совещание')
    p.add_argument('--project', required=True)
    p.add_argument('--meeting-id', default='M-0000')
    p.add_argument('--type', default='kickoff')
    p.add_argument('--profile', default='M', choices=['S', 'M', 'L', 'XL'])
    p.add_argument('--existing', action='store_true', help='существующий проект: роли слоя 2 по зонам')
    p.add_argument('--token', default=None)
    p.add_argument('--no-fetch', action='store_true', help='не скачивать server.mjs/meeting.html из GitHub')

    sub.add_parser('status', help='статус совещания')
    sub.add_parser('rounds', help='забрать пакеты раундов (пометить переданными)')
    p = sub.add_parser('say', help='отправить пакет событий (как роли)')
    p.add_argument('--file', default=None)

    p = sub.add_parser('wait', help='цикл ожидания: проверка каждые N секунд')
    p.add_argument('--timeout', type=int, default=540)
    p.add_argument('--interval', type=int, default=10)
    p.add_argument('--heartbeat-timeout', type=int, default=120)
    p.add_argument('--never-opened', type=int, default=900)

    p = sub.add_parser('sync-truth', help='выгрузить файлы правды и вложения в каталог песочницы')
    p.add_argument('--dir', required=True)
    p.add_argument('--push', action='store_true', help='запушить правду и файлы в GitHub')

    sub.add_parser('close', help='закрыть совещание от имени агента')

    p = sub.add_parser('restore', help='восстановить совещание на (перезапущенном) сервере')
    p.add_argument('--state-file', default=None)
    p.add_argument('--launch-file', default=None)
    p.add_argument('--from-github', default=None, help='slug проекта в UI-TEAMs/meetings/')
    p.add_argument('--repo', default=DEFAULT_REPO)
    p.add_argument('--branch', default=DEFAULT_BRANCH, help='ветка с файлами правды')
    p.add_argument('--token', default=None)

    args = parser.parse_args()
    cfg = load_config()
    if not cfg.get('site'):
        cfg['site'] = input('Сайт моста (https://...): ').strip() if sys.stdin.isatty() else DEFAULT_SITE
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
