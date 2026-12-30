"""Postgres access (Supabase database) through a small psycopg pool."""
from contextlib import contextmanager

from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

_pool: ConnectionPool | None = None


def init_pool(database_url: str) -> None:
    global _pool
    if _pool is None:
        _pool = ConnectionPool(
            database_url,
            min_size=1,
            max_size=10,
            # prepare_threshold=None: works with Supabase's transaction pooler (port 6543)
            kwargs={"row_factory": dict_row, "autocommit": False, "prepare_threshold": None,
                    "connect_timeout": 10},
            # Supabase closes idle connections; test each one before use and recycle old ones
            check=ConnectionPool.check_connection,
            max_idle=300,
            max_lifetime=1800,
            timeout=15,
            open=True,
        )


@contextmanager
def tx():
    """Yield a cursor inside a transaction; commits on success, rolls back on error."""
    if _pool is None:
        raise RuntimeError("Database pool not initialised")
    with _pool.connection() as conn:
        with conn.cursor() as cur:
            yield cur


def fetch_all(sql: str, params=None) -> list[dict]:
    with tx() as cur:
        cur.execute(sql, params or ())
        return cur.fetchall()


def fetch_one(sql: str, params=None) -> dict | None:
    with tx() as cur:
        cur.execute(sql, params or ())
        return cur.fetchone()


def execute(sql: str, params=None) -> None:
    with tx() as cur:
        cur.execute(sql, params or ())


def close_pool() -> None:
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None
