import os
from dataclasses import dataclass, field

from dotenv import load_dotenv

load_dotenv()


def _bool(name: str, default: bool) -> bool:
    value = os.getenv(name)
    if value is None or value == "":
        return default
    return value.strip().lower() in ("1", "true", "yes", "on")


@dataclass
class Settings:
    supabase_url: str = field(default_factory=lambda: os.getenv("SUPABASE_URL", "").rstrip("/"))
    supabase_service_key: str = field(default_factory=lambda: os.getenv("SUPABASE_SERVICE_ROLE_KEY", ""))
    database_url: str = field(default_factory=lambda: os.getenv("DATABASE_URL", ""))
    storage_bucket: str = field(default_factory=lambda: os.getenv("STORAGE_BUCKET", "study-files"))

    # Google Gemini (free tier with a Google AI Studio key)
    gemini_api_key: str = field(default_factory=lambda: os.getenv("GEMINI_API_KEY", ""))
    gemini_model: str = field(default_factory=lambda: os.getenv("GEMINI_MODEL", "gemini-3.8-flash"))
    gemini_fallback_models: str = field(
        default_factory=lambda: os.getenv(
            "GEMINI_FALLBACK_MODELS", "gemini-3.5-flash-lite,gemini-flash-latest,gemini-flash-lite-latest"))
    embedding_model: str = field(default_factory=lambda: os.getenv("EMBEDDING_MODEL", "gemini-embedding-001"))
    use_embeddings: bool = field(default_factory=lambda: _bool("USE_EMBEDDINGS", True))
    embedding_dim: int = 1024

    # Include the technical reason in 500 errors (handy while developing; set false in production)
    show_error_details: bool = field(default_factory=lambda: _bool("SHOW_ERROR_DETAILS", True))

    frontend_origin: str = field(default_factory=lambda: os.getenv("FRONTEND_ORIGIN", "http://localhost:5173"))

    # RAG tuning
    chunk_chars: int = 1200
    chunk_overlap: int = 200
    max_chunks_per_file: int = 400
    context_chunks_per_topic: int = 4

    # Quiz tuning
    min_questions: int = 3
    max_questions: int = 15

    @property
    def gemini_models(self) -> list[str]:
        extra = [m.strip() for m in self.gemini_fallback_models.split(",") if m.strip()]
        return [self.gemini_model] + [m for m in extra if m != self.gemini_model]

    @property
    def embeddings_enabled(self) -> bool:
        return bool(self.gemini_api_key) and self.use_embeddings


settings = Settings()
