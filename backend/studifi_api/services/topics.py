"""Extract the list of study topics for a folder from its indexed material."""
from .. import db
from ..errors import ApiError
from ..llm import llm

TOPIC_SCHEMA = {
    "type": "object",
    "properties": {
        "topics": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "name": {"type": "string"},
                    "summary": {"type": "string"},
                },
                "required": ["name", "summary"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["topics"],
    "additionalProperties": False,
}

SYSTEM = (
    "You organise university course material into study topics for an adaptive quiz system. "
    "Topics must be concrete concepts a student can be tested on (e.g. 'Binary search trees', "
    "'Round-robin scheduling'), not document sections like 'Introduction' or 'Summary'."
)


def _sample_material(folder_id: str, max_chunks: int = 40, chars_per_chunk: int = 700) -> list[str]:
    rows = db.fetch_all(
        """with numbered as (
               select content, row_number() over (order by file_id, chunk_index) as rn,
                      count(*) over () as total
               from document_chunks where folder_id::text = %s)
           select content from numbered
           where total <= %s or rn %% greatest(1, total / %s) = 0
           order by rn limit %s""",
        (folder_id, max_chunks, max_chunks, max_chunks))
    return [r["content"][:chars_per_chunk] for r in rows]


def topics_are_stale(folder_id: str) -> bool:
    row = db.fetch_one(
        """select (select max(created_at) from topics where folder_id::text = %s) as topics_at,
                  (select max(indexed_at) from files where folder_id::text = %s
                     and index_status = 'ready') as indexed_at""",
        (folder_id, folder_id))
    if row["indexed_at"] is None:
        return False
    return row["topics_at"] is None or row["indexed_at"] > row["topics_at"]


def extract_topics(folder_id: str, user_id: str) -> list[dict]:
    samples = _sample_material(folder_id)
    if not samples:
        raise ApiError("This folder has no readable course material yet. Upload a PDF, DOCX or PPTX first.", 400)
    existing = [r["name"] for r in db.fetch_all(
        "select name from topics where folder_id::text = %s order by id", (folder_id,))]

    excerpts = "\n\n".join(f"<excerpt>{s}</excerpt>" for s in samples)
    reuse = (
        "\nExisting topic names (reuse these exact names where they still fit, so the student's "
        "progress is kept): " + "; ".join(existing)
    ) if existing else ""
    prompt = (
        f"Here are excerpts from a student's course material:\n\n{excerpts}\n\n"
        "List the 4 to 12 key topics this material covers, ordered as a student would learn them. "
        "Give each a short name (2 to 5 words) and a one-sentence summary that mentions the key terms."
        + reuse
    )
    result = llm.generate_json(system=SYSTEM, prompt=prompt, schema=TOPIC_SCHEMA, effort="low", max_tokens=4000)

    topics, seen = [], set()
    for t in result["topics"]:
        name = t["name"].strip()[:80]
        if name and name.lower() not in seen:
            seen.add(name.lower())
            topics.append({"name": name, "summary": t["summary"].strip()[:400]})
    if not topics:
        raise ApiError("Could not identify topics in this material", 502)

    with db.tx() as cur:
        for t in topics:
            cur.execute(
                """insert into topics (folder_id, user_id, name, summary)
                   select f.id, %s, %s, %s from folders f where f.id::text = %s
                   on conflict (folder_id, name) do update
                     set summary = excluded.summary, created_at = now()""",
                (user_id, t["name"], t["summary"], folder_id))
        # topics that disappeared from the material but have no progress are dropped
        cur.execute(
            """delete from topics t where t.folder_id::text = %s and not (t.name = any(%s))
               and not exists (select 1 from topic_mastery m
                               where m.folder_id = t.folder_id and m.topic = t.name)""",
            (folder_id, [t["name"] for t in topics]))
    return get_topics(folder_id)


def get_topics(folder_id: str) -> list[dict]:
    return db.fetch_all(
        "select name, summary from topics where folder_id::text = %s order by id", (folder_id,))


def ensure_topics(folder_id: str, user_id: str) -> list[dict]:
    topics = get_topics(folder_id)
    if not topics or topics_are_stale(folder_id):
        topics = extract_topics(folder_id, user_id)
    return topics
