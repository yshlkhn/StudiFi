"""Hybrid retrieval over a folder's chunks: pgvector similarity + Postgres full-text search,
merged with Reciprocal Rank Fusion."""
import re


from .. import db
from . import embeddings

STOPWORDS = set("""a an and are as at be by for from has have how in is it its of on or that the
this to was were what when where which who why with explain describe define give list
between about into than then there these those does do did can could should would""".split())


def keyword_query(text: str, max_terms: int = 12) -> str:
    """Build a websearch_to_tsquery string that ORs the meaningful words."""
    words = re.findall(r"[A-Za-z][A-Za-z0-9+#-]{1,}", text.lower())
    seen, terms = set(), []
    for w in words:
        if w not in STOPWORDS and w not in seen:
            seen.add(w)
            terms.append(w)
    return " or ".join(terms[:max_terms])


def _vector_literal(vec: list[float]) -> str:
    return "[" + ",".join(f"{x:.6f}" for x in vec) + "]"


def search(folder_id: str, query: str, k: int = 6, file_id: str | None = None) -> list[dict]:
    """Return the top-k chunks for `query` within one folder (course), or within a single
    file of that folder when `file_id` is given (the file viewer's chat, summary and quiz)."""
    folder_id = str(folder_id)
    ranked_lists: list[list[dict]] = []

    kw = keyword_query(query)
    vecs = embeddings.embed([query], input_type="query")
    if file_id is None:
        if kw:
            ranked_lists.append(db.fetch_all(
                "select * from match_chunks_text(%s, %s, %s)", (folder_id, kw, k * 2)))
        if vecs:
            ranked_lists.append(db.fetch_all(
                "select * from match_chunks_vector(%s, %s::vector, %s)",
                (folder_id, _vector_literal(vecs[0]), k * 2)))
    else:
        file_id = str(file_id)
        if kw:
            ranked_lists.append(db.fetch_all(
                """select c.id, c.file_id::text, c.page_number, c.content,
                          ts_rank_cd(c.fts, websearch_to_tsquery('english', %s), 32)::float as score
                   from document_chunks c
                   where c.file_id::text = %s and c.fts @@ websearch_to_tsquery('english', %s)
                   order by score desc limit %s""", (kw, file_id, kw, k * 2)))
        if vecs:
            ranked_lists.append(db.fetch_all(
                """select c.id, c.file_id::text, c.page_number, c.content,
                          1 - (c.embedding <=> %s::vector) as score
                   from document_chunks c
                   where c.file_id::text = %s and c.embedding is not null
                   order by c.embedding <=> %s::vector limit %s""",
                (_vector_literal(vecs[0]), file_id, _vector_literal(vecs[0]), k * 2)))

    # Reciprocal Rank Fusion
    fused: dict[int, dict] = {}
    for results in ranked_lists:
        for rank, row in enumerate(results):
            entry = fused.setdefault(row["id"], {**row, "rrf": 0.0})
            entry["rrf"] += 1.0 / (60 + rank)
    hits = sorted(fused.values(), key=lambda r: r["rrf"], reverse=True)[:k]

    if not hits:
        # Nothing matched (e.g. a vague query): fall back to spread-out chunks.
        scope = "file_id" if file_id is not None else "folder_id"
        hits = db.fetch_all(
            f"""select id, file_id::text, page_number, content from document_chunks
               where {scope}::text = %s order by md5(id::text || %s) limit %s""",
            (file_id if file_id is not None else folder_id, query, k))
    return hits


def file_overview(file_id: str, max_chunks: int = 40, chars_per_chunk: int = 1200) -> list[dict]:
    """Chunks spread evenly through one file, in reading order (for summaries and topics)."""
    return db.fetch_all(
        """with numbered as (
               select id, page_number, content, row_number() over (order by chunk_index) as rn,
                      count(*) over () as total
               from document_chunks where file_id::text = %s)
           select id, page_number, left(content, %s) as content from numbered
           where total <= %s or rn %% greatest(1, total / %s) = 0
           order by rn limit %s""",
        (str(file_id), chars_per_chunk, max_chunks, max_chunks, max_chunks))
