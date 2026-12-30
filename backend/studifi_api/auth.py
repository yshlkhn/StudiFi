"""Request authentication: every API call carries the Supabase access token."""
import logging
from functools import wraps

import psycopg

from flask import g, request

from . import db
from .errors import ApiError
from . import supabase_rest

log = logging.getLogger(__name__)

# Tests replace this to avoid calling Supabase Auth.
token_verifier = supabase_rest.get_user_from_token


def _load_user():
    header = request.headers.get("Authorization", "")
    if not header.startswith("Bearer "):
        raise ApiError("Missing Authorization header", 401)
    user = token_verifier(header.removeprefix("Bearer ").strip())
    user_id = user["id"]
    meta = user.get("user_metadata") or {}
    profile = db.fetch_one("select id::text, email, full_name, role from profiles where id = %s", (user_id,))
    if profile is None:
        try:
            profile = db.fetch_one(
                """
                insert into profiles (id, email, full_name)
                values (%s, %s, %s)
                on conflict (id) do update set email = excluded.email
                returning id::text, email, full_name, role
                """,
                (user_id, user.get("email"), meta.get("full_name", "")),
            )
        except psycopg.Error:
            # an older `profiles` table may have extra required columns; don't block the user
            log.warning("Could not create profile row for %s", user_id, exc_info=True)
    g.user = profile or {"id": user_id, "email": user.get("email"),
                         "full_name": meta.get("full_name", ""), "role": "student"}
    if not g.user.get("role"):
        g.user["role"] = "student"


def require_user(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        _load_user()
        return fn(*args, **kwargs)

    return wrapper


def require_admin(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        _load_user()
        if g.user["role"] != "admin":
            raise ApiError("Admin access required", 403)
        return fn(*args, **kwargs)

    return wrapper
