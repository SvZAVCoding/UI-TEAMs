"""Тесты сборщика снимка sb_snapshot.py (T-0002-002).

Фикстура — мини-песочница со всеми видами файлов: шаблон ok/fail,
бинарники по расширению и по содержимому, секрет, лимиты, симлинк,
исключённые каталоги и файлы. Проверяются все секции манифеста
и коды выхода CLI.

Version: 1.0.0
Updated: 2026-12-09
"""

import json
import pathlib
import sys

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "tools"))

import sb_snapshot  # noqa: E402

MD_OK = """<!--
zai-template: v1
version: 1.0.0
updated: 2026-12-09
description: Пример файла со стандартом.
-->

# Пример
"""

PY_OK = '"""Модуль пример.\n\nVersion: 1.0.0\nUpdated: 2026-12-09\n"""\n'


@pytest.fixture(name="sandbox")
def sandbox_fixture(tmp_path: pathlib.Path) -> pathlib.Path:
    """Собирает мини-песочницу со всеми видами файлов.

    Args:
        tmp_path: Временный каталог pytest.

    Returns:
        pathlib.Path: Корень мини-песочницы.
    """
    root = tmp_path / "sb"
    (root / "docs").mkdir(parents=True)
    (root / "src").mkdir()
    (root / "img").mkdir()
    (root / "data").mkdir()
    (root / "secret").mkdir()
    (root / "big").mkdir()
    (root / "upload").mkdir()
    (root / "workspace-zip").mkdir()
    (root / "nested" / "__pycache__").mkdir(parents=True)
    (root / "node_modules").mkdir()
    (root / "docs" / "good.md").write_text(MD_OK, encoding="utf-8")
    (root / "docs" / "bad.md").write_text("# Без стандарта\n", encoding="utf-8")
    (root / "src" / "tool.py").write_text(PY_OK, encoding="utf-8")
    (root / "src" / "broken.py").write_text("x = 1\n", encoding="utf-8")
    (root / "img" / "logo.png").write_bytes(b"\x89PNG")
    (root / "data" / "blob.txt").write_bytes(b"\xff\xfe\x00")
    (root / "secret" / "leak.md").write_text("token ghp_" + "A" * 26 + "\n", encoding="utf-8")
    (root / "big" / "huge.txt").write_text("a" * (sb_snapshot.PER_FILE_LIMIT + 1), encoding="utf-8")
    (root / "note.txt").write_text("просто заметка\n", encoding="utf-8")
    (root / "upload" / "AI token.txt").write_text("secret", encoding="utf-8")
    (root / "workspace-zip" / "dup.md").write_text("дубликат", encoding="utf-8")
    (root / "node_modules" / "lib.js").write_text("module.exports = 1", encoding="utf-8")
    (root / "nested" / "__pycache__" / "x.pyc").write_bytes(b"\x00")
    (root / "nested" / "main.py").write_text(PY_OK, encoding="utf-8")
    (root / ".env").write_text("KEY=1", encoding="utf-8")
    (root / "команда.html").write_text("<html></html>", encoding="utf-8")
    (root / ".git").mkdir()
    (root / ".git" / "config").write_text("[core]", encoding="utf-8")
    (root / "link.txt").symlink_to(root / "note.txt")
    return root


@pytest.fixture(name="studio")
def studio_fixture(tmp_path: pathlib.Path) -> pathlib.Path:
    """Собирает мини-копию студии: пул ролей, протоколы, проекты.

    Args:
        tmp_path: Временный каталог pytest.

    Returns:
        pathlib.Path: Корень мини-студии.
    """
    studio = tmp_path / "studio-new"
    pool = studio / ".ai" / "hr"
    pool.mkdir(parents=True)
    (pool / "role-pool.json").write_text(json.dumps({
        "_meta": {},
        "roles": [
            {"id": "producer", "title": "Продюсер", "status": "active", "zone": "management",
             "projects": ["P-0002"], "academy": "graduated"},
            {"id": "critic", "title": "Критик"},
        ],
    }, ensure_ascii=False), encoding="utf-8")
    archive = studio / "meetings" / "archive"
    archive.mkdir(parents=True)
    (archive / "M-0001-kickoff.md").write_text(
        "# M-0001 — kickoff\n\n```yaml\nid: M-0001\ntype: kickoff\nproject_id: P-0002\n"
        "moderator: producer\nstatus: closed\n```\n\n## Повестка\n",
        encoding="utf-8",
    )
    (archive / "M-0002-daily.md").write_text("# Ежедневка без yaml\n", encoding="utf-8")
    project = studio / "projects" / "P-0002"
    project.mkdir(parents=True)
    (project / "brief.md").write_text(
        "# Бриф\n\n```yaml\nid: P-0002\ntitle: \"UI-TEAMs\"\nscale_profile: M\nkind: app\n"
        "goal: \"Цель\"\nstatus: development\n```\n",
        encoding="utf-8",
    )
    (project / "board.md").write_text(
        "| Задача | Роль | Что сделать | Приёмка | Статус |\n"
        "|---|---|---|---|---|\n"
        "| T-0002-001 | system-architect | Контракт | тесты | done |\n"
        "| T-0002-004 | frontend-developer | Хаб | проверки | in progress |\n"
        "| не задача | role | текст | текст | todo |\n",
        encoding="utf-8",
    )
    return studio


@pytest.fixture(name="platform")
def platform_fixture(tmp_path: pathlib.Path) -> pathlib.Path:
    """Собирает мини-копию платформы с реестром ролей слоя 1.

    Args:
        tmp_path: Временный каталог pytest.

    Returns:
        pathlib.Path: Корень мини-платформы.
    """
    platform = tmp_path / "platform"
    registry = platform / ".ai" / "registry"
    registry.mkdir(parents=True)
    (registry / "roles.json").write_text(json.dumps({
        "roles": [
            {"id": "product-owner", "name": "Владелец продукта", "type": "product",
             "status": "active", "mandate": "Требования"},
            {"id": "architect"},
        ],
    }, ensure_ascii=False), encoding="utf-8")
    return platform


def test_iter_files_excludes_and_sorts(sandbox: pathlib.Path):
    """Обход исключает служебные каталоги, симлинки и сам хаб, выдаёт сортировку.

    Args:
        sandbox: Корень мини-песочницы.
    """
    names = [p.relative_to(sandbox).as_posix() for p in sb_snapshot.iter_files(sandbox)]
    assert names == sorted(names)
    assert ".git/config" not in names
    assert "node_modules/lib.js" not in names
    assert "upload/AI token.txt" not in names
    assert "workspace-zip/dup.md" not in names
    assert "nested/__pycache__/x.pyc" not in names
    assert ".env" not in names
    assert "команда.html" not in names
    assert "link.txt" not in names
    assert "nested/main.py" in names


@pytest.mark.parametrize("sample,expected", [
    ("ghp_" + "A" * 26, True),
    ("github_pat_" + "1" * 26, True),
    ("sk-" + "A" * 26, True),
    ("xoxb-" + "1" * 16, True),
    ("AKIA" + "A" * 16, True),
    ("-----BEGIN RSA " + "PRIVATE KEY-----", True),
    ("Bearer " + "a" * 26, True),
    ("обычный текст без секретов", False),
])
def test_has_secret(sample: str, expected: bool):
    """Каждый паттерн секрета распознаётся, чистый текст — нет.

    Args:
        sample: Фрагмент текста.
        expected: Ожидаемый вердикт.
    """
    assert sb_snapshot.has_secret(sample) is expected


def test_check_template_branches(sandbox: pathlib.Path):
    """Статус стандарта: md ok/fail, py ok/fail, прочее none.

    Args:
        sandbox: Корень мини-песочницы.
    """
    assert sb_snapshot.check_template(pathlib.Path("a.md"), MD_OK) == "ok"
    assert sb_snapshot.check_template(pathlib.Path("a.md"), "# нет") == "fail"
    assert sb_snapshot.check_template(pathlib.Path("a.py"), PY_OK) == "ok"
    assert sb_snapshot.check_template(pathlib.Path("a.py"), "x = 1") == "fail"
    assert sb_snapshot.check_template(pathlib.Path("a.js"), "let x") == "none"


def test_file_entry_variants(sandbox: pathlib.Path):
    """Запись файла: бинарник, секрет, лимит файла, бюджет, обычный файл.

    Args:
        sandbox: Корень мини-песочницы.
    """
    binary, spent = sb_snapshot.file_entry(sandbox / "img" / "logo.png", sandbox, 1000)
    assert binary["skip_reason"] == "binary" and spent == 0 and binary["tpl"] == "none"
    undecoded, _ = sb_snapshot.file_entry(sandbox / "data" / "blob.txt", sandbox, 1000)
    assert undecoded["skip_reason"] == "binary"
    secret, _ = sb_snapshot.file_entry(sandbox / "secret" / "leak.md", sandbox, 1000)
    assert secret["skip_reason"] == "secret" and secret["is_text"] is True
    huge, _ = sb_snapshot.file_entry(sandbox / "big" / "huge.txt", sandbox, 10 ** 9)
    assert huge["skip_reason"] == "limit"
    budget, _ = sb_snapshot.file_entry(sandbox / "note.txt", sandbox, 3)
    assert budget["skip_reason"] == "budget"
    ok, spent = sb_snapshot.file_entry(sandbox / "docs" / "good.md", sandbox, 1000)
    assert "content" in ok and ok["tpl"] == "ok" and spent == len(MD_OK.encode("utf-8"))


def test_build_files_section_counts(sandbox: pathlib.Path):
    """Секция files считает пропуски по причинам и включённые файлы.

    Args:
        sandbox: Корень мини-песочницы.
    """
    section = sb_snapshot.build_files_section(sandbox)
    assert section["skipped"] == {"binary": 2, "secret": 1, "limit": 1, "budget": 0}
    assert section["included"] == len(section["files"]) - 4
    paths = [f["path"] for f in section["files"]]
    assert "docs/good.md" in paths and "secret/leak.md" in paths


def test_load_team(sandbox: pathlib.Path, studio: pathlib.Path, platform: pathlib.Path):
    """Секция team: два слоя, значения по умолчанию и назначения.

    Args:
        sandbox: Корень мини-песочницы.
        studio: Корень мини-студии.
        platform: Корень мини-платформы.
    """
    team = sb_snapshot.load_team(platform / ".ai" / "registry" / "roles.json",
                                 studio / ".ai" / "hr" / "role-pool.json")
    assert team["layers"][1][0] == {"id": "product-owner", "name": "Владелец продукта",
                                    "zone": "product", "mandate": "Требования", "status": "active"}
    assert team["layers"][1][1] == {"id": "architect", "name": "", "zone": "",
                                    "mandate": "", "status": "active"}
    assert team["layers"][2][1] == {"id": "critic", "name": "Критик", "zone": "",
                                    "status": "active", "projects": [], "academy": ""}
    assert team["assignments"] == [{"role": "producer", "layer": 2, "project": "P-0002"}]


def test_load_projects(studio: pathlib.Path):
    """Секция projects: поля брифа и задачи доски, лишние строки игнорируются.

    Args:
        studio: Корень мини-студии.
    """
    projects = sb_snapshot.load_projects(studio)
    assert len(projects) == 1
    p = projects[0]
    assert (p["id"], p["title"], p["scale"], p["kind"], p["status"]) == \
        ("P-0002", "UI-TEAMs", "M", "app", "development")
    assert [t["id"] for t in p["tasks"]] == ["T-0002-001", "T-0002-004"]
    assert p["tasks"][1]["status"] == "in progress"
    no_board = studio / "projects" / "P-0003"
    no_board.mkdir()
    (no_board / "brief.md").write_text("# Бриф без полей\n", encoding="utf-8")
    again = sb_snapshot.load_projects(studio)
    assert again[1]["id"] == "P-0003" and again[1]["title"] == "" and again[1]["tasks"] == []


def test_load_meetings(studio: pathlib.Path):
    """Секция meetings: yaml-поля протокола и запасные значения без yaml.

    Args:
        studio: Корень мини-студии.
    """
    meetings = sb_snapshot.load_meetings(studio)
    assert meetings[0]["id"] == "M-0001" and meetings[0]["type"] == "kickoff"
    assert meetings[0]["project"] == "P-0002" and meetings[0]["status"] == "closed"
    assert meetings[0]["title"] == "M-0001 — kickoff" and "Повестка" in meetings[0]["content"]
    assert meetings[1]["id"] == "M-0002-daily" and meetings[1]["type"] == ""
    assert meetings[1]["title"] == "M-0002-daily.md"


def test_checksum_stable_and_sensitive(sandbox: pathlib.Path, studio: pathlib.Path,
                                        platform: pathlib.Path):
    """Чексумма воспроизводима, меняется от содержимого и не зависит от самой себя.

    Args:
        sandbox: Корень мини-песочницы.
        studio: Корень мини-студии.
        platform: Корень мини-платформы.
    """
    m1 = sb_snapshot.build_manifest(sandbox, studio, platform, total_limit=1000)
    m2 = sb_snapshot.build_manifest(sandbox, studio, platform, total_limit=1000)
    assert m1["meta"]["checksum"] == m2["meta"]["checksum"]
    m2["files"][0]["size"] += 1
    assert sb_snapshot.checksum(m2) != m1["meta"]["checksum"]
    m3 = dict(m1)
    m3["meta"] = dict(m1["meta"])
    m3["meta"]["checksum"] = "sha256:ffffffffffff"
    assert sb_snapshot.checksum(m3) == m1["meta"]["checksum"]


def test_build_manifest_structure(sandbox: pathlib.Path, studio: pathlib.Path,
                                   platform: pathlib.Path):
    """Манифест содержит все секции, лимиты и чексумму формата sha256:12hex.

    Args:
        sandbox: Корень мини-песочницы.
        studio: Корень мини-студии.
        platform: Корень мини-платформы.
    """
    manifest = sb_snapshot.build_manifest(sandbox, studio, platform, total_limit=100000)
    assert set(manifest) == {"meta", "files", "team", "meetings", "projects", "repos"}
    assert manifest["meta"]["limits"] == {"per_file": sb_snapshot.PER_FILE_LIMIT, "total": 100000}
    assert manifest["meta"]["checksum"].startswith("sha256:")
    assert len(manifest["repos"]) == 4
    assert manifest["meta"]["files_total"] >= manifest["meta"]["files_included"]


def test_main_writes_manifest(sandbox: pathlib.Path, studio: pathlib.Path,
                               platform: pathlib.Path, tmp_path: pathlib.Path, capsys):
    """CLI с явными путями записывает манифест и печатает сводку.

    Args:
        sandbox: Корень мини-песочницы.
        studio: Корень мини-студии.
        platform: Корень мини-платформы.
        tmp_path: Временный каталог pytest.
        capsys: Фикстура захвата stdout.
    """
    out = tmp_path / "snapshot.json"
    rc = sb_snapshot.main([
        "--root", str(sandbox), "--studio", str(studio), "--platform", str(platform),
        "--out", str(out),
    ])
    assert rc == 0
    manifest = json.loads(out.read_text(encoding="utf-8"))
    assert manifest["meta"]["files_total"] > 0
    assert "чексумма sha256:" in capsys.readouterr().out


def test_main_default_paths(sandbox: pathlib.Path, studio: pathlib.Path,
                             platform: pathlib.Path, tmp_path: pathlib.Path):
    """CLI без --studio/--platform берёт studio-new и platform из корня песочницы.

    Args:
        studio: Корень мини-студии (создан внутри tmp_path как studio-new).
        platform: Корень мини-платформы (создан внутри tmp_path как platform).
        tmp_path: Временный каталог pytest.
    """
    assert studio.name == "studio-new" and platform.name == "platform"
    rc = sb_snapshot.main(["--root", str(tmp_path), "--out", str(tmp_path / "s.json")])
    assert rc == 0


def test_main_errors(sandbox: pathlib.Path, studio: pathlib.Path, tmp_path: pathlib.Path):
    """CLI возвращает 2, когда нет корня, пула ролей или реестра платформы.

    Args:
        sandbox: Корень мини-песочницы.
        studio: Корень мини-студии.
        tmp_path: Временный каталог pytest.
    """
    assert sb_snapshot.main(["--root", str(tmp_path / "nope")]) == 2
    assert sb_snapshot.main(["--root", str(sandbox), "--studio", str(tmp_path)]) == 2
    empty = tmp_path / "empty-studio"
    (empty / ".ai" / "hr").mkdir(parents=True)
    (empty / ".ai" / "hr" / "role-pool.json").write_text("{}", encoding="utf-8")
    assert sb_snapshot.main(["--root", str(sandbox), "--studio", str(empty),
                             "--platform", str(tmp_path)]) == 2
