"""Фикстуры тестов UI-TEAMs: валидатор контракта ui-team-packet.

Version: 1.0.0
Updated: 2026-12-09
"""

import json
import pathlib

import jsonschema
import pytest

SCHEMA = pathlib.Path(__file__).resolve().parents[1] / ".ai" / "contracts" / "ui-team-packet.schema.json"


@pytest.fixture(name="validator")
def validator_fixture():
    """Возвращает готовый Draft7-валидатор контракта ui-team-packet.

    Returns:
        jsonschema.Draft7Validator: Валидатор схемы ui-team-packet.schema.json.
    """
    schema = json.loads(SCHEMA.read_text(encoding="utf-8"))
    return jsonschema.Draft7Validator(schema)
