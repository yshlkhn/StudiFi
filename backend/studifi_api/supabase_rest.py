"""The two Supabase REST calls the backend needs: verify a user token and download a file."""
import httpx

from .config import settings
from .errors import ApiError

_client = httpx.Client(timeout=30.0)


def get_user_from_token(access_token: str) -> dict:
    """Validate a Supabase access token with Supabase Auth and return the user."""
    if not settings.supabase_url or not settings.supabase_service_key:
        raise ApiError("Backend is not configured: set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY "
                       "in backend/.env", 503)
    try:
        resp = _client.get(
            f"{settings.supabase_url}/auth/v1/user",
            headers={"Authorization": f"Bearer {access_token}", "apikey": settings.supabase_service_key},
        )
    except httpx.HTTPError as exc:
        raise ApiError(f"Could not reach Supabase at {settings.supabase_url} ({exc.__class__.__name__}). "
                       "Check SUPABASE_URL in backend/.env", 502) from exc
    if resp.status_code == 401 and "api key" in resp.text.lower():
        raise ApiError("Supabase rejected the backend's key: check SUPABASE_SERVICE_ROLE_KEY in "
                       "backend/.env (it must be from the same project as the website)", 503)
    if resp.status_code != 200:
        raise ApiError("Invalid or expired session", 401)
    return resp.json()


def _service_headers() -> dict:
    """Works with both the legacy `service_role` JWT and the newer `sb_secret_...` keys
    (new-style keys go only in the `apikey` header; they are not JWTs)."""
    key = settings.supabase_service_key
    headers = {"apikey": key}
    if key.startswith("eyJ"):
        headers["Authorization"] = f"Bearer {key}"
    return headers


def download_storage_object(path: str) -> bytes:
    try:
        resp = _client.get(
            f"{settings.supabase_url}/storage/v1/object/{settings.storage_bucket}/{path}",
            headers=_service_headers(),
        )
    except httpx.HTTPError as exc:
        raise ApiError("Could not reach Supabase Storage, please try again", 502) from exc
    if resp.status_code != 200:
        raise ApiError(f"Could not download file from storage ({resp.status_code})", 502)
    return resp.content
