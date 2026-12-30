"""Adaptive quiz generation (RAG-grounded) and grading."""
import json
from datetime import datetime, timezone

from .. import db
from ..adaptive import engine
from ..config import settings
from ..errors import ApiError
from ..llm import llm
from ..rag import ingest, retrieve
from . import topics as topic_service

QUIZ_SCHEMA = {
    "type": "object",
    "properties": {
        "title": {"type": "string"},
        "questions": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "topic": {"type": "string"},
                    "difficulty": {"type": "string", "enum": ["easy", "medium", "hard"]},
                    "question": {"type": "string"},
                    "options": {"type": "array", "items": {"type": "string"}},
                    "correct_index": {"type": "integer"},
                    "explanation": {"type": "string"},
                    "source_ids": {"type": "array", "items": {"type": "integer"}},
                },
                "required": ["topic", "difficulty", "question", "options", "correct_index",
                             "explanation", "source_ids"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["title", "questions"],
    "additionalProperties": False,
}

SYSTEM = """You are StudiFi's quiz author. You write multiple-choice questions that are grounded
ONLY in the course excerpts you are given, so every question can be answered from the student's
own material.

Rules:
- Write exactly the number of questions requested for each topic, at the requested difficulty.
  easy = recall a definition or fact; medium = apply or compare concepts;
  hard = multi-step reasoning, edge cases, or analysing a scenario.
- Exactly 4 options per question, one clearly correct, plausible distractors based on common
  misconceptions. Do not use "All of the above" or "None of the above".
- Vary the position of the correct option.
- `explanation`: 1-3 sentences saying why the answer is right and why the tempting wrong option is wrong.
- `source_ids`: the ids of the excerpts that support the answer (from the [id] labels).
- When a topic lists questions the student previously got wrong, test the same concept again
  from a different angle. Never repeat a previous question verbatim.
- Use the exact topic name given."""


def _assert_folder_owner(folder_id: str, user_id: str) -> dict:
    folder = db.fetch_one(
        "select id::text as id, name from folders where id::text = %s and user_id = %s",
        (str(folder_id), user_id))
    if not folder:
        raise ApiError("Folder not found", 404)
    return folder


def load_mastery(user_id: str, folder_id: str) -> dict[str, engine.MasteryState]:
    rows = db.fetch_all(
        """select topic, mastery, attempts, correct, streak, last_difficulty, last_seen_at
           from topic_mastery where user_id = %s and folder_id::text = %s""",
        (user_id, folder_id))
    return {
        r["topic"]: engine.MasteryState(
            mastery=float(r["mastery"]), attempts=r["attempts"], correct=r["correct"],
            streak=r["streak"], last_difficulty=r["last_difficulty"], last_seen_at=r["last_seen_at"])
        for r in rows
    }


def recent_misses(user_id: str, folder_id: str) -> tuple[dict[str, list[str]], float | None]:
    """Wrong answers from the student's most recent completed quiz in this folder."""
    last = db.fetch_one(
        """select id, percent from quizzes where user_id = %s and folder_id::text = %s
           and status = 'completed' order by completed_at desc limit 1""",
        (user_id, folder_id))
    if not last:
        return {}, None
    rows = db.fetch_all(
        "select topic, question from quiz_questions where quiz_id = %s and is_correct = false",
        (last["id"],))
    misses: dict[str, list[str]] = {}
    for r in rows:
        misses.setdefault(r["topic"], []).append(r["question"])
    return misses, float(last["percent"]) if last["percent"] is not None else None


def build_plan(user_id: str, folder_id: str, num_questions: int, focus_topic: str | None = None,
               topic_rows: list[dict] | None = None):
    if topic_rows is None:
        topic_rows = topic_service.ensure_topics(folder_id, user_id)
    names = [t["name"] for t in topic_rows]
    mastery = load_mastery(user_id, folder_id)
    misses, last_percent = recent_misses(user_id, folder_id)

    if focus_topic:
        match = next((n for n in names if n.lower() == focus_topic.lower()), None) \
            or next((n for n in names if focus_topic.lower() in n.lower()), None)
        if match:
            names = [match]
    plan = engine.plan_quiz(names, mastery, misses, num_questions)
    return plan, engine.summarize_plan(plan, last_percent), {t["name"]: t["summary"] for t in topic_rows}


def _context_for(folder_id: str, plan: list[engine.PlanItem], summaries: dict[str, str],
                 file_id: str | None = None):
    sections, allowed_ids = [], set()
    for item in plan:
        query = f"{item.topic}. {summaries.get(item.topic, '')} " + " ".join(item.missed_questions)
        hits = retrieve.search(folder_id, query, k=settings.context_chunks_per_topic + item.count // 2,
                               file_id=file_id)
        excerpt_text = "\n".join(f"[{h['id']}] (page {h['page_number']}) {h['content']}" for h in hits)
        allowed_ids.update(h["id"] for h in hits)
        missed = "".join(f"\n  - {q}" for q in item.missed_questions)
        sections.append(
            f"<topic name=\"{item.topic}\" questions=\"{item.count}\" difficulty=\"{item.difficulty}\">\n"
            f"Student mastery: {item.mastery:.2f} ({engine.mastery_label(item.mastery)})"
            + (f"\nPreviously answered wrong:{missed}" if missed else "")
            + f"\n<excerpts>\n{excerpt_text}\n</excerpts>\n</topic>")
    return "\n\n".join(sections), allowed_ids


def _validate_questions(raw: list[dict], plan: list[engine.PlanItem], allowed_ids: set[int]) -> list[dict]:
    plan_by_topic = {p.topic.lower(): p for p in plan}
    out = []
    for q in raw:
        opts = [str(o).strip() for o in q["options"] if str(o).strip()]
        if len(opts) < 3 or not (0 <= q["correct_index"] < len(opts)) or not q["question"].strip():
            continue
        item = plan_by_topic.get(q["topic"].strip().lower())
        if item is None:
            continue
        out.append({
            "topic": item.topic,
            "difficulty": q["difficulty"] if q["difficulty"] in engine.DIFFICULTY_B else item.difficulty,
            "question": q["question"].strip(),
            "options": opts[:6],
            "correct_index": q["correct_index"] if q["correct_index"] < 6 else 0,
            "explanation": q["explanation"].strip(),
            "source_ids": [i for i in q["source_ids"] if i in allowed_ids][:5],
        })
    return out


def generate_quiz(user_id: str, folder_id: str | None, num_questions: int = 8,
                  focus_topic: str | None = None, source: str = "quiz_page",
                  file_id: str | None = None) -> dict:
    num_questions = max(settings.min_questions, min(settings.max_questions, int(num_questions)))
    file = None
    if file_id:
        # quiz on one file (file viewer): only that file's text and the topics it covers
        from . import file_study
        file = file_study.ensure_indexed(file_study.get_file(file_id, user_id))
        folder = {"id": file["folder_id"], "name": file["folder_name"]}
        folder_id = folder["id"]
        plan, plan_reason, summaries = build_plan(user_id, folder_id, num_questions, focus_topic,
                                                  topic_rows=file_study.file_topics(file))
    else:
        folder = _assert_folder_owner(folder_id, user_id)
        folder_id = folder["id"]
        status = ingest.index_folder(folder_id, user_id)
        if status["ready"] == 0:
            raise ApiError(
                "None of the files in this folder could be read. Upload a text-based PDF, DOCX or PPTX.", 400)
        plan, plan_reason, summaries = build_plan(user_id, folder_id, num_questions, focus_topic)
    if not plan:
        raise ApiError("No topics were found in this material", 400)

    context, allowed_ids = _context_for(folder_id, plan, summaries, file_id=file["id"] if file else None)
    request_lines = "\n".join(f"- {p.topic}: {p.count} question(s), {p.difficulty}" for p in plan)
    prompt = (
        f"Course: {folder['name']}" + (f" (document: {file['name']})" if file else "") + f"\n\nWrite a {num_questions}-question adaptive quiz with exactly this "
        f"breakdown:\n{request_lines}\n\nMaterial and student context per topic:\n\n{context}\n\n"
        "Also give the quiz a short, specific title (max 8 words)."
    )
    result = llm.generate_json(system=SYSTEM, prompt=prompt, schema=QUIZ_SCHEMA, effort="medium")
    questions = _validate_questions(result["questions"], plan, allowed_ids)
    if len(questions) < min(settings.min_questions, num_questions):
        raise ApiError("The AI could not write enough valid questions, please try again", 502)

    plan_json = [
        {"topic": p.topic, "count": p.count, "difficulty": p.difficulty, "reason": p.reason,
         "mastery": round(p.mastery, 3)} for p in plan
    ]
    with db.tx() as cur:
        cur.execute(
            """insert into quizzes (user_id, folder_id, title, source, adaptive_plan, plan_reason,
                                    num_questions, model, file_id)
               select %s, f.id, %s, %s, %s::jsonb, %s, %s, %s, %s from folders f where f.id::text = %s
               returning id::text""",
            (user_id, result["title"].strip()[:120] or f"{folder['name']} quiz",
             "file_viewer" if file and source == "quiz_page" else source,
             json.dumps(plan_json), plan_reason, len(questions), llm.model,
             file["id"] if file else None, folder_id))
        quiz_id = cur.fetchone()["id"]
        for pos, q in enumerate(questions):
            cur.execute(
                """insert into quiz_questions (quiz_id, position, topic, difficulty, question, options,
                                               correct_index, explanation, source_chunk_ids)
                   values (%s, %s, %s, %s, %s, %s::jsonb, %s, %s, %s)""",
                (quiz_id, pos, q["topic"], q["difficulty"], q["question"], json.dumps(q["options"]),
                 q["correct_index"], q["explanation"], q["source_ids"]))
    return get_quiz(quiz_id, user_id)


def get_quiz(quiz_id: str, user_id: str | None, admin: bool = False) -> dict:
    """Return a quiz. Answers/explanations are only included once it is completed (or for admins)."""
    params = (quiz_id,) if admin else (quiz_id, user_id)
    owner_clause = "" if admin else "and q.user_id = %s"
    quiz = db.fetch_one(
        f"""select q.id::text, q.title, q.status, q.source, q.adaptive_plan, q.plan_reason,
                   q.num_questions, q.score, q.percent::float, q.created_at, q.completed_at, q.file_id,
                   q.folder_id::text, f.name as folder_name, q.user_id::text,
                   p.full_name as student_name, p.email as student_email
            from quizzes q join folders f on f.id = q.folder_id
            left join profiles p on p.id = q.user_id
            where q.id::text = %s {owner_clause}""", params)
    if not quiz:
        raise ApiError("Quiz not found", 404)
    reveal = admin or quiz["status"] == "completed"
    questions = db.fetch_all(
        """select id::text, position, topic, difficulty, question, options, correct_index, explanation,
                  source_chunk_ids, selected_index, is_correct, mastery_before::float, mastery_after::float
           from quiz_questions where quiz_id::text = %s order by position""", (quiz_id,))
    sources = {}
    if reveal:
        ids = sorted({i for q in questions for i in (q["source_chunk_ids"] or [])})
        if ids:
            for s in db.fetch_all(
                    """select c.id, c.page_number, left(c.content, 400) as excerpt, fl.name as file_name
                       from document_chunks c join files fl on fl.id = c.file_id
                       where c.id = any(%s)""", (ids,)):
                sources[s["id"]] = s
    for q in questions:
        chunk_ids = q.pop("source_chunk_ids") or []
        if reveal:
            q["sources"] = [sources[i] for i in chunk_ids if i in sources]
        else:
            for key in ("correct_index", "explanation", "is_correct", "mastery_before", "mastery_after"):
                q.pop(key, None)
    quiz["questions"] = questions
    return quiz


def submit_quiz(quiz_id: str, user_id: str, answers: dict) -> dict:
    """Grade a quiz, update per-topic mastery, and return results + next recommendation."""
    now = datetime.now(timezone.utc)
    with db.tx() as cur:
        cur.execute(
            """select id, folder_id::text as folder_id, status from quizzes
               where id::text = %s and user_id = %s for update""", (quiz_id, user_id))
        quiz = cur.fetchone()
        if not quiz:
            raise ApiError("Quiz not found", 404)
        if quiz["status"] == "completed":
            raise ApiError("This quiz was already submitted", 409)
        folder_id = quiz["folder_id"]

        cur.execute(
            """select id::text, topic, difficulty, options, correct_index from quiz_questions
               where quiz_id = %s order by position""", (quiz["id"],))
        questions = cur.fetchall()

        cur.execute(
            """select topic, mastery, attempts, correct, streak, last_difficulty, last_seen_at
               from topic_mastery where user_id = %s and folder_id::text = %s for update""",
            (user_id, folder_id))
        states = {r["topic"]: engine.MasteryState(
            mastery=float(r["mastery"]), attempts=r["attempts"], correct=r["correct"], streak=r["streak"],
            last_difficulty=r["last_difficulty"], last_seen_at=r["last_seen_at"]) for r in cur.fetchall()}
        start_mastery = {t: s.mastery for t, s in states.items()}

        score = 0
        for q in questions:
            selected = answers.get(q["id"])
            try:
                selected = int(selected) if selected is not None else None
            except (TypeError, ValueError):
                selected = None
            if selected is not None and not (0 <= selected < len(q["options"])):
                selected = None
            correct = selected == q["correct_index"]
            score += int(correct)
            before = states.get(q["topic"], engine.MasteryState())
            after = engine.update_mastery(before, correct, q["difficulty"], now)
            states[q["topic"]] = after
            cur.execute(
                """update quiz_questions set selected_index = %s, is_correct = %s, answered_at = %s,
                          mastery_before = %s, mastery_after = %s where id::text = %s""",
                (selected, correct, now, before.mastery, after.mastery, q["id"]))

        touched = {q["topic"] for q in questions}
        for topic in touched:
            s = states[topic]
            cur.execute(
                """insert into topic_mastery (user_id, folder_id, topic, mastery, attempts, correct, streak,
                                              last_difficulty, last_seen_at, updated_at)
                   select %s, f.id, %s, %s, %s, %s, %s, %s, %s, now() from folders f where f.id::text = %s
                   on conflict (user_id, folder_id, topic) do update set
                     mastery = excluded.mastery, attempts = excluded.attempts, correct = excluded.correct,
                     streak = excluded.streak, last_difficulty = excluded.last_difficulty,
                     last_seen_at = excluded.last_seen_at, updated_at = now()""",
                (user_id, topic, s.mastery, s.attempts, s.correct, s.streak, s.last_difficulty,
                 s.last_seen_at, folder_id))

        percent = round(100.0 * score / len(questions), 2) if questions else 0
        cur.execute(
            """update quizzes set status = 'completed', score = %s, percent = %s, completed_at = %s
               where id = %s""", (score, percent, now, quiz["id"]))

    topic_changes = [
        {"topic": t, "before": round(start_mastery.get(t, engine.INITIAL_MASTERY), 3),
         "after": round(states[t].mastery, 3), "label": engine.mastery_label(states[t].mastery)}
        for t in sorted(touched)
    ]
    weakest = min(topic_changes, key=lambda c: c["after"]) if topic_changes else None
    if percent >= 80:
        advice = "Great work! Your next quiz will raise the difficulty and bring in spaced review."
    elif percent >= 50:
        advice = f"Good progress. Next quiz will reinforce {weakest['topic']}." if weakest else "Good progress."
    else:
        advice = (f"Let's rebuild the basics. Next quiz will focus on {weakest['topic']} with easier "
                  "questions first.") if weakest else "Let's rebuild the basics."
    result = get_quiz(quiz_id, user_id)
    result["topic_changes"] = topic_changes
    result["advice"] = advice
    return result


def list_quizzes(user_id: str, limit: int = 50) -> list[dict]:
    return db.fetch_all(
        """select q.id::text, q.title, q.status, q.source, q.file_id, q.num_questions, q.score, q.percent::float,
                  q.created_at, q.completed_at, q.folder_id::text, f.name as folder_name
           from quizzes q join folders f on f.id = q.folder_id
           where q.user_id = %s order by q.created_at desc limit %s""", (user_id, limit))
