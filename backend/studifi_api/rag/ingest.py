"""Index course material: download PDF -> extract text -> chunk -> embed -> store."""
import logging

from .. import db, supabase_rest
from ..config import settings
from . import chunking, embeddings
from .retrieve import _vector_literal

log = logging.getLogger(__name__)

# Tests replace this to avoid calling Supabase Storage.
downloader = supabase_rest.download_storage_object


def index_file(file_row: dict) -> int:
    """Index one row of `files`. Returns number of chunks stored."""
    file_id = file_row["id"]
    db.execute("update files set index_status = 'indexing', index_error = null where id = %s", (file_id,))
    try:
        pdf_bytes = downloader(file_row["file_path"])
        pages = chunking.extract_pages(pdf_bytes)
        chunks = chunking.chunk_pages(pages, settings.chunk_chars, settings.chunk_overlap,
                                      settings.max_chunks_per_file)
        if not chunks:
            raise ValueError("No readable text found (scanned PDFs need OCR first)")
        vectors = embeddings.embed([c.text for c in chunks], input_type="document")

        with db.tx() as cur:
            cur.execute("delete from document_chunks where file_id = %s", (file_id,))
            for i, c in enumerate(chunks):
                cur.execute(
                    """insert into document_chunks
                       (file_id, folder_id, user_id, chunk_index, page_number, content, token_count, embedding)
                       values (%s, %s, %s, %s, %s, %s, %s, %s::vector)""",
                    (file_id, file_row["folder_id"], file_row["user_id"], c.index, c.page, c.text,
                     len(c.text) // 4, _vector_literal(vectors[i]) if vectors else None),
                )
            cur.execute(
                """update files set index_status = 'ready', indexed_at = now(), chunk_count = %s,
                          summary = null, summary_at = null, file_topics = null
                   where id = %s""", (len(chunks), file_id))
        return len(chunks)
    except Exception as exc:
        log.exception("Indexing failed for file %s", file_id)
        db.execute("update files set index_status = 'failed', index_error = %s where id = %s",
                   (str(exc)[:500], file_id))
        return 0


def index_folder(folder_id: str, user_id: str, force: bool = False) -> dict:
    """Index every not-yet-indexed PDF in a folder. Returns a status summary."""
    status_filter = "" if force else "and coalesce(index_status, 'pending') <> 'ready'"
    files = db.fetch_all(
        f"""select id, folder_id, user_id::text as user_id, file_path, name from files
            where folder_id::text = %s and user_id = %s {status_filter}""",
        (str(folder_id), user_id))
    indexed = 0
    for f in files:
        if index_file(f) > 0:
            indexed += 1
    counts = db.fetch_one(
        """select count(*) filter (where index_status = 'ready') as ready,
                  count(*) filter (where index_status = 'failed') as failed,
                  count(*) as total
           from files where folder_id::text = %s and user_id = %s""",
        (str(folder_id), user_id))
    return {"newly_indexed": indexed, **counts}
