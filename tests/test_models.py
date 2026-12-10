import pytest
from sqlalchemy.exc import IntegrityError

from newsletter.config import Settings
from newsletter.models import Source


def test_datetime_roundtrip_is_aware_utc(session, make_source):
    src = make_source()
    session.commit(); session.expire_all()
    assert session.get(Source, src.id).created_at.tzinfo is not None


def test_canonical_url_unique(session, make_source, make_item):
    s = make_source()
    make_item(s, canonical_url="https://a.com/x")
    with pytest.raises(IntegrityError):
        make_item(s, canonical_url="https://a.com/x"); session.flush()


def test_hawk_postgres_url_uses_psycopg():
    url = Settings(database_url="postgres://budgie:pw@postgres:5432/apps").database_url
    assert url == "postgresql+psycopg://budgie:pw@postgres:5432/apps"
    assert Settings(database_url="sqlite://").database_url == "sqlite://"
