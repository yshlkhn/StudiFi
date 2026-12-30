"""Study tools for one opened file: make sure it is indexed, summarise it, and work out which
topics it covers (used by the file viewer's chat, summary and quiz buttons)."""
import json

from .. import db
from ..errors import ApiError
from ..llm import llm
from ..rag import ingest, retrieve

SUMMARY_SCHEMA = {
    "type": "object",
    "properties": {
        "title": {"type": "string"},
        "overview": {"type": "string"},
        "sections": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "heading": {"type": "string"},
                    "points": {"type": "array", "items": {"type": "string"}},
                    "pages": {"type": "array", "items": {"type": "integer"}},
                },
                "required": ["heading", "points", "pages"],
                "additionalProperties": False,
            },
        },
        "key_terms": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"term": {"type": "string"}, "definition": {"type": "string"}},
                "required": ["term", "definition"],
                "additionalProperties": False,
            },
        },
        "review_questions": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["title", "overview", "sections", "key_terms", "review_questions"],
    "additionalProperties": False,
}

SUMMARY_SYSTEM = """You write study summaries of a student's lecture notes. Use ONLY the excerpts
given. Be accurate and concrete: keep definitions, formulas, algorithm steps and examples rather
than vague statements. Write for a university student revising for an exam.

- overview: 2-4 sentences on what the document covers.
- sections: 3-8 sections in the document's order, each with 2-6 short bullet points and the page
  numbers they come from.
- key_terms: the 5-12 most important terms with one-sentence definitions.
- review_questions: 3-5 short self-test questions (no answers)."""

TOPICS_SCHEMA = {
    "type": "object",
    "properties": {
        "topics": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"name": {"type": "string"}, "summary": {"type": "string"}},
                "required": ["name", "summary"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["topics"],
    "additionalProperties": False,
}


def get_file(file_id: str, user_id: str) -> dict:
    row = db.fetch_one(
        """select f.id::text as id, f.folder_id::text as folder_id, f.user_id::text as user_id,
                  f.name, f.file_path, f.index_status, f.index_error, f.chunk_count,
                  f.summary, f.summary_at, f.file_topics, fo.name as folder_name
           from files f join folders fo on fo.id = f.folder_id
           where f.id::text = %s and f.user_id = %s""", (str(file_id), user_id))
    if not row:
        raise ApiError("File not found", 404)
    return row


def ensure_indexed(file: dict) -> dict:
    """Index the file the first time it is used. Raises a readable error if it has no text."""
    if file["index_status"] != "ready":
        ingest.index_file({"id": file["id"], "folder_id": file["folder_id"], "user_id": file["user_id"],
                           "file_path": file["file_path"], "name": file["name"]})
        file = get_file(file["id"], file["user_id"])
    if file["index_status"] != "ready":
        raise ApiError(f"This file couldn't be read: {file['index_error'] or 'no text found'}. "
                       "Upload a text-based PDF, DOCX or PPTX (scanned pages need OCR first).", 400)
    return file


def status(file_id: str, user_id: str) -> dict:
    file = get_file(file_id, user_id)
    return {"id": file["id"], "name": file["name"], "folder_id": file["folder_id"],
            "folder_name": file["folder_name"], "index_status": file["index_status"] or "pending",
            "index_error": file["index_error"], "chunk_count": file["chunk_count"],
            "summary": file["summary"], "summary_at": file["summary_at"]}


def _excerpts(file_id: str, max_chunks: int, chars: int) -> str:
    rows = retrieve.file_overview(file_id, max_chunks=max_chunks, chars_per_chunk=chars)
    return "\n\n".join(f"<excerpt page=\"{r['page_number']}\">{r['content']}</excerpt>" for r in rows)


def summarize(file_id: str, user_id: str, refresh: bool = False) -> dict:
    file = ensure_indexed(get_file(file_id, user_id))
    if file["summary"] and not refresh:
        return {"summary": file["summary"], "summary_at": file["summary_at"], "cached": True}
    prompt = (f"Document: {file['name']} (course: {file['folder_name']})\n\n"
              f"{_excerpts(file['id'], max_chunks=45, chars=1400)}\n\nWrite the study summary.")
    summary = llm.generate_json(system=SUMMARY_SYSTEM, prompt=prompt, schema=SUMMARY_SCHEMA,
                                effort="medium", max_tokens=8000)
    row = db.fetch_one(
        "update files set summary = %s::jsonb, summary_at = now() where id::text = %s returning summary_at",
        (json.dumps(summary), file["id"]))
    return {"summary": summary, "summary_at": row["summary_at"], "cached": False}


def file_topics(file: dict) -> list[dict]:
    """Topics this file covers. Names reuse the folder's topic names where they fit, so mastery
    earned from file quizzes and folder quizzes is the same record."""
    if file["file_topics"]:
        return file["file_topics"]
    existing = [r["name"] for r in db.fetch_all(
        "select distinct topic as name from topic_mastery where folder_id::text = %s "
        "union select name from topics where folder_id::text = %s", (file["folder_id"], file["folder_id"]))]
    reuse = ("\nTopic names already used in this course (reuse the exact name when a topic is the "
             "same concept): " + "; ".join(existing)) if existing else ""
    prompt = (f"Excerpts from the document '{file['name']}':\n\n{_excerpts(file['id'], 30, 700)}\n\n"
              "List the 2 to 8 key topics this document covers, in order. Short names (2-5 words), "
              "concrete concepts a student can be tested on (not 'Introduction'), each with a "
              "one-sentence summary mentioning its key terms." + reuse)
    result = llm.generate_json(
        system="You organise course material into study topics for an adaptive quiz system.",
        prompt=prompt, schema=TOPICS_SCHEMA, effort="low", max_tokens=3000)
    topics, seen = [], set()
    for t in result["topics"]:
        name = t["name"].strip()[:80]
        if name and name.lower() not in seen:
            seen.add(name.lower())
            topics.append({"name": name, "summary": t["summary"].strip()[:400]})
    if not topics:
        raise ApiError("Could not identify topics in this file", 502)
    db.execute("update files set file_topics = %s::jsonb where id::text = %s", (json.dumps(topics), file["id"]))
    return topics
