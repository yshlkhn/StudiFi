"""Semantic embeddings with Gemini (free tier). If they fail or are switched off
(USE_EMBEDDINGS=false), retrieval falls back to Postgres keyword search."""
import logging

from ..config import settings

log = logging.getLogger(__name__)
_client = None

TASK_TYPES = {"document": "RETRIEVAL_DOCUMENT", "query": "RETRIEVAL_QUERY"}


def _gemini():
    global _client
    if _client is None:
        from google import genai
        _client = genai.Client(api_key=settings.gemini_api_key)
    return _client


# Tests can replace this with a fake: fn(texts, input_type) -> list[list[float]] | None
def embed(texts: list[str], input_type: str) -> list[list[float]] | None:
    if not settings.embeddings_enabled or not texts:
        return None
    try:
        from google.genai import types
        out: list[list[float]] = []
        for i in range(0, len(texts), 100):  # API batch limit
            result = _gemini().models.embed_content(
                model=settings.embedding_model,
                contents=texts[i:i + 100],
                config=types.EmbedContentConfig(task_type=TASK_TYPES[input_type],
                                                output_dimensionality=settings.embedding_dim),
            )
            out.extend(e.values for e in result.embeddings)
        return out
    except Exception:
        log.exception("Embedding failed; continuing with keyword search only")
        return None
