import json
from datetime import UTC, date, datetime

import pytest
from sqlalchemy import select

from newsletter.auth import verify_password
from newsletter.cli import email_job, main
from newsletter.config import get_settings
from newsletter.db import make_engine, sessionmaker_for
from newsletter.models import Base, Issue
from tests.fakes import FakeAdapter


@pytest.fixture
def temp_db(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path}/w.sqlite"
    Base.metadata.create_all(make_engine(url))
    monkeypatch.setenv("DATABASE_URL", url)
    get_settings.cache_clear()
    yield url
    get_settings.cache_clear()


class Sender:
    def __init__(self):
        self.calls = []

    def send(self, to, subject, text, html):
        self.calls.append(subject)


def test_cli_build_date(temp_db, capsys):
    assert main(["build", "--date", "2026-10-27"]) == 0
    with sessionmaker_for(temp_db)() as s:
        issue = s.scalars(select(Issue)).one()
    assert issue.issue_date == date(2026, 10, 27) and issue.status == "ok"
    assert "2026-10-27" in capsys.readouterr().out


def test_cli_hash_password(monkeypatch, capsys):
    monkeypatch.setattr("newsletter.cli.getpass", lambda prompt="": "s3cret")
    assert main(["hash-password"]) == 0
    assert verify_password("s3cret", capsys.readouterr().out.strip())


def test_email_job_builds_a_missing_issue_then_sends(temp_db):
    sender = Sender()
    with sessionmaker_for(temp_db)() as s:
        assert email_job(s, datetime(2026, 10, 27, 11, 0, tzinfo=UTC), sender, get_settings()) == "No new posts today"
        assert s.scalar(select(Issue.status).where(Issue.issue_date == date(2026, 10, 27))) == "ok"
    assert sender.calls == ["No new posts today"]


@pytest.mark.parametrize("hour_utc", [10, 12, 23])  # 06:00, 08:00 and 19:00 ET
def test_email_job_sends_only_between_7_and_8_et(temp_db, hour_utc):
    sender = Sender()
    with sessionmaker_for(temp_db)() as s:
        assert email_job(s, datetime(2026, 10, 27, hour_utc, 0, tzinfo=UTC), sender, get_settings()) is None
    assert sender.calls == []


def test_cli_preview_json(temp_db, monkeypatch, capsys):
    monkeypatch.setattr("newsletter.cli.default_adapters", lambda: [FakeAdapter()])
    assert main(["preview", "https://nothing.example", "--json"]) == 0
    assert json.loads(capsys.readouterr().out) == {"found": False}
