#!/usr/bin/env python3
"""Сквозные тесты сервера моста: файлы человека и роли, скачивание, лимиты,
санитизация seq в restore и заголовки скачивания.

Поднимает online/server.mjs на свободном порту, проверяет запуск совещания,
загрузку файла человеком, событие роли с файлом, скачивание обоих файлов,
аудит 1.6.1: номера seq в restore приводятся к числам (мусорный seq не гасит
очередь событий), скачивание отдаёт X-Content-Type-Options: nosniff,
чужой токен окна и чужой ключ агента отклоняются.
С 1.7.0: GET /api/active отдаёт стартовому экрану проект и токен активного
совещания, а POST /api/window/create переиспользует валидный токен прошлой
сессии — ссылка /m/{токен} живёт и после перезагрузки.

Version: 1.2.0
Updated: 2026-12-11
"""

import base64
import json
import os
import pathlib
import socket
import subprocess
import time
import urllib.error
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[1]
ONLINE = ROOT / "online"


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def request(base, path, payload=None, agent_key=None):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Content-Type": "application/json"}
    if agent_key:
        headers["x-agent-key"] = agent_key
    req = urllib.request.Request(base + path, data=data, headers=headers,
                                 method="POST" if data is not None else "GET")
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            return resp.status, resp.read()
    except urllib.error.HTTPError as err:
        return err.code, err.read()


def wait_health(base, proc):
    deadline = time.time() + 15
    while time.time() < deadline:
        if proc.poll() is not None:
            raise RuntimeError("сервер моста упал при старте")
        try:
            with urllib.request.urlopen(base + "/healthz", timeout=1) as resp:
                if resp.status == 200:
                    return
        except Exception:
            time.sleep(0.2)
    raise RuntimeError("сервер моста не ответил на /healthz")


def test_online_files_roundtrip():
    """Файл человека и файл роли проходят через мост и скачиваются обратно.

    Returns:
        None: Ошибка теста падает ассертом.
    """
    port = free_port()
    base = f"http://127.0.0.1:{port}"
    key = "test-agent-key"
    proc = subprocess.Popen(
        ["node", "server.mjs"], cwd=str(ONLINE),
        env={"PORT": str(port), "AGENT_KEY": key, "PATH": os.environ["PATH"]},
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        wait_health(base, proc)
        launch = {
            "contract": "meeting-packet", "version": "1.3.0", "kind": "launch",
            "meeting": {"id": "M-9001", "type": "kickoff"},
            "project": {"id": None, "name": "Тест файлов", "new": True, "profile": "S", "lifecycle_stage": "intake"},
            "mode": "online", "participants": [{"slug": "producer", "layer": 2}],
        }
        status, body = request(base, "/api/agent/launch", {"launch": launch, "token": "filetest123"}, key)
        assert status == 200, body
        token = "filetest123"

        human_data = base64.b64encode("привет".encode("utf-8")).decode("ascii")
        status, body = request(base, "/api/files", {
            "token": token, "name": "привет.txt", "mime": "text/plain", "data": human_data})
        assert status == 200, body
        human_file = json.loads(body)["file"]
        assert human_file["mime"] == "text/plain"

        status, body = request(base, "/api/files/" + human_file["id"] + "?token=" + token)
        assert status == 200 and body == "привет".encode("utf-8"), body

        role_data = base64.b64encode("файл роли".encode("utf-8")).decode("ascii")
        packet = {
            "contract": "meeting-packet", "version": "1.3.0", "kind": "response",
            "meeting_id": "M-9001", "round": 1,
            "events": [{"type": "role_reply", "role": {"slug": "producer", "layer": 2},
                         "text": "держите файл", "files": [{"name": "роль.txt", "mime": "text/plain", "data": role_data}]}],
        }
        status, body = request(base, "/api/agent/events", {"packet": packet}, key)
        assert status == 200, body

        status, body = request(base, "/api/agent/state", None, key)
        state = json.loads(body)
        role_file = [f for f in state["files"] if f["from"] == "role"]
        assert len(role_file) == 1, state["files"]
        assert role_file[0]["name"] == "роль.txt"
        status, body = request(base, "/api/agent/files/" + role_file[0]["id"], None, key)
        assert status == 200 and body == "файл роли".encode("utf-8"), body
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait(timeout=5)


def test_restore_seq_nosniff_and_auth():
    """Аудит 1.6.1: мусорные seq в restore не гасят события, скачивание с nosniff, чужие секреты отклоняются.

    Returns:
        None: Ошибка теста падает ассертом.
    """
    port = free_port()
    base = f"http://127.0.0.1:{port}"
    key = "test-agent-key"
    proc = subprocess.Popen(
        ["node", "server.mjs"], cwd=str(ONLINE),
        env={"PORT": str(port), "AGENT_KEY": key, "PATH": os.environ["PATH"]},
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        wait_health(base, proc)
        launch = {
            "contract": "meeting-packet", "version": "1.3.0", "kind": "launch",
            "meeting": {"id": "M-9002", "type": "kickoff"},
            "project": {"id": None, "name": "Аудит", "new": True, "profile": "S", "lifecycle_stage": "intake"},
            "mode": "online", "participants": [{"slug": "producer", "layer": 2}],
        }
        # restore с мусорными seq: строки вместо чисел не должны ломать нумерацию событий
        status, body = request(base, "/api/agent/restore", {
            "launch": launch, "token": "audittest123",
            "rounds": [{"seq": "abc", "packet": {"kind": "request"}}],
            "events": [{"seq": "x", "packet": {"kind": "response"}}]}, key)
        assert status == 200, body

        packet = {
            "contract": "meeting-packet", "version": "1.3.0", "kind": "response",
            "meeting_id": "M-9002", "round": 1,
            "events": [{"type": "role_reply", "role": {"slug": "producer", "layer": 2}, "text": "после restore"}],
        }
        status, body = request(base, "/api/agent/events", {"packet": packet}, key)
        assert status == 200, body

        status, body = request(base, "/api/events?token=audittest123&after=0")
        events = json.loads(body)["events"]
        assert status == 200 and len(events) == 1, body
        assert events[0]["packet"]["events"][0]["text"] == "после restore"

        # скачивание файла: nosniff и отказ без токена
        data = base64.b64encode("аудит".encode("utf-8")).decode("ascii")
        status, body = request(base, "/api/files", {
            "token": "audittest123", "name": "аудит.txt", "mime": "text/plain", "data": data})
        assert status == 200, body
        file_id = json.loads(body)["file"]["id"]
        req = urllib.request.Request(base + f"/api/files/{file_id}?token=audittest123")
        with urllib.request.urlopen(req, timeout=5) as resp:
            assert resp.headers.get("X-Content-Type-Options") == "nosniff"
            assert resp.read() == "аудит".encode("utf-8")
        status, _ = request(base, f"/api/files/{file_id}?token=wr0ng-token")
        assert status == 403
        status, _ = request(base, "/api/agent/status", None, agent_key="wr0ng-key")
        assert status == 403
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait(timeout=5)


def test_active_endpoint_and_token_reuse():
    """1.7.0: стартовый экран видит активное совещание, window/create переиспользует токен.

    Returns:
        None: Ошибка теста падает ассертом.
    """
    port = free_port()
    base = f"http://127.0.0.1:{port}"
    key = "test-agent-key"
    proc = subprocess.Popen(
        ["node", "server.mjs"], cwd=str(ONLINE),
        env={"PORT": str(port), "AGENT_KEY": key, "PATH": os.environ["PATH"]},
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        wait_health(base, proc)

        # пустой мост: стартовый экран честно говорит «нет активного совещания»
        status, body = request(base, "/api/active")
        active = json.loads(body)
        assert status == 200 and active["open"] is False and active["token"] == ""

        launch = {
            "contract": "meeting-packet", "version": "1.3.0", "kind": "launch",
            "meeting": {"id": "M-9003", "type": "kickoff"},
            "project": {"id": None, "name": "Токен сессии", "new": True, "profile": "S", "lifecycle_stage": "intake"},
            "mode": "online", "participants": [{"slug": "producer", "layer": 2}],
        }

        # окно перерегистрировало совещание с прежним валидным токеном — мост переиспользует его
        status, body = request(base, "/api/window/create", {"launch": launch, "token": "resume-tok-77"})
        assert status == 200, body
        assert json.loads(body)["token"] == "resume-tok-77"

        status, body = request(base, "/api/active")
        active = json.loads(body)
        assert active["open"] is True
        assert active["token"] == "resume-tok-77"
        assert active["project"] == "Токен сессии" and active["meeting_id"] == "M-9003"

        # токен-мусор не переиспользуется: мост выдаёт свой
        status, body = request(base, "/api/window/create", {"launch": launch, "token": "ко"})
        assert status == 200, body
        fresh_token = json.loads(body)["token"]
        assert fresh_token != "ко" and len(fresh_token) >= 6

        # закрытое совещание больше не «активное»
        status, body = request(base, "/api/close", {"token": fresh_token})
        assert status == 200
        status, body = request(base, "/api/active")
        active = json.loads(body)
        assert active["open"] is False and active["token"] == ""
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait(timeout=5)
