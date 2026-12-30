"""Checks behind /api/health. Each check says what is wrong and how to fix it, so problems
with .env, the database migration or the Gemini key can be found without reading logs."""
from . import db
from .config import settings

REQUIRED = {
    "folders": ["id", "user_id", "name"],
    "files": ["id", "folder_id", "user_id", "name", "file_path", "index_status", "chunk_count"],
    "profiles": ["id", "email", "full_name", "role"],
    "document_chunks": ["id", "file_id", "folder_id", "content", "embedding", "fts"],
    "topics": ["id", "folder_id", "name", "summary"],
    "quizzes": ["id", "user_id", "folder_id", "adaptive_plan", "percent"],
    "quiz_questions": ["id", "quiz_id", "correct_index", "source_chunk_ids"],
    "topic_mastery": ["user_id", "folder_id", "topic", "mastery"],
}
MIGRATION = "supabase/migrations/20261113000000_adaptive_learning.sql"


def _check(name, fn):
    try:
        detail = fn()
        return {"check": name, "ok": True, "detail": detail or "ok"}
    except Exception as exc:  # report every failure instead of stopping at the first
        return {"check": name, "ok": False, "detail": str(exc).strip().splitlines()[0][:300] if str(exc).strip()
                else exc.__class__.__name__}


def _config():
    missing = [k for k, v in {"SUPABASE_URL": settings.supabase_url,
                              "SUPABASE_SERVICE_ROLE_KEY": settings.supabase_service_key,
                              "DATABASE_URL": settings.database_url,
                              "GEMINI_API_KEY": settings.gemini_api_key}.items() if not v]
    if missing:
        raise RuntimeError(f"Missing in backend/.env: {', '.join(missing)}")
    if "[YOUR-PASSWORD]" in settings.database_url:
        raise RuntimeError("DATABASE_URL still contains [YOUR-PASSWORD]; put your database password there")
    return "all settings present"


def _database():
    db.fetch_one("select 1 as ok")
    return "connected"


def _schema():
    rows = db.fetch_all(
        "select table_name, column_name from information_schema.columns where table_schema = 'public' "
        "and table_name = any(%s)", (list(REQUIRED),))
    have: dict[str, set] = {}
    for r in rows:
        have.setdefault(r["table_name"], set()).add(r["column_name"])
    problems = []
    for table, cols in REQUIRED.items():
        if table not in have:
            problems.append(f"table {table} is missing")
        else:
            gone = [c for c in cols if c not in have[table]]
            if gone:
                problems.append(f"{table} lacks {', '.join(gone)}")
    if problems:
        raise RuntimeError("; ".join(problems) + f". Run {MIGRATION} in the Supabase SQL editor.")
    return "all tables and columns present"


def _admins():
    row = db.fetch_one("select count(*) filter (where role = 'admin') as admins, count(*) as total from profiles")
    if not row["admins"]:
        return (f"{row['total']} profiles, no admin yet. Run: update public.profiles set role = 'admin' "
                "where email = 'you@example.com';")
    return f"{row['total']} profiles, {row['admins']} admin(s)"


def _ai():
    from .llm import llm
    reply = llm.ping()
    return f"model {llm.model} answered: {reply[:40]}"


def run_checks(test_ai: bool = False) -> dict:
    checks = [_check("config", _config), _check("database", _database)]
    if checks[1]["ok"]:
        checks += [_check("schema", _schema), _check("admins", _admins)]
    if test_ai:
        checks.append(_check("gemini", _ai))
    ok = all(c["ok"] for c in checks)
    return {"status": "ok" if ok else "error", "checks": checks, "model": settings.gemini_model,
            "fallback_models": settings.gemini_models[1:],
            "retrieval": "hybrid" if settings.embeddings_enabled else "keyword"}
