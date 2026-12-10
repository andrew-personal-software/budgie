import os
from functools import lru_cache

from sqlalchemy import Engine, create_engine, event
from sqlalchemy.orm import Session, sessionmaker


def make_engine(url: str) -> Engine:
    is_sqlite = url.startswith("sqlite")
    if not is_sqlite:
        # UTCDateTime reads timestamptz as UTC wall time. On hawk the role's search_path is set; locally DB_SCHEMA is.
        schema = os.environ.get("DB_SCHEMA")
        options = "-c timezone=UTC" + (f" -c search_path={schema},public" if schema else "")
        return create_engine(url, connect_args={"options": options}, pool_pre_ping=True)
    engine = create_engine(url, connect_args={"check_same_thread": False})

    @event.listens_for(engine, "connect")
    def _pragmas(dbapi_conn, _record):
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()

    return engine


def make_sessionmaker(engine: Engine) -> sessionmaker[Session]:
    return sessionmaker(engine, expire_on_commit=False)


@lru_cache
def sessionmaker_for(url: str) -> sessionmaker[Session]:
    """One engine per URL per process."""
    return make_sessionmaker(make_engine(url))
