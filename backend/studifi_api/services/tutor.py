"""AI tutor chatbot: answers grounded in the folder's material (RAG), aware of the student's
weak topics, and able to create an adaptive quiz when the student asks for one (tool use)."""
import logging

from .. import db
from ..adaptive import engine
from ..errors import ApiError
from ..llm import llm
from ..rag import ingest, retrieve
from . import chat_history, quiz_service

log = logging.getLogger(__name__)

QUIZ_TOOL = {
    "name": "create_adaptive_quiz",
    "description": (
        "Create a personalised multiple-choice quiz for the student from their course material. "
        "The quiz adapts to the student's per-topic mastery: it focuses on weak topics and sets the "
        "difficulty automatically. Use it when the student asks to be quizzed/tested/practise, or "
        "agrees to your offer of a quiz."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "num_questions": {"type": "integer", "description": "Number of questions, 3 to 15. Default 5."},
            "focus_topic": {
                "type": "string",
                "description": "A topic to focus on if the student named one, otherwise an empty string.",
            },
        },
        "required": ["num_questions", "focus_topic"],
        "additionalProperties": False,
    },
}

SYSTEM_TEMPLATE = """You are StudiFi Tutor, a friendly and precise study assistant for a university student.

Answer using the course excerpts provided in <course_material>. Cite excerpts inline like [12]
using their ids. If the material does not cover the question, say so briefly and then give a short
general explanation, clearly marked as not from their notes.

Keep answers focused and readable: short paragraphs or bullet points, worked examples when useful.

What you know about this student in the course "{folder_name}":
{mastery_summary}

If the student seems unsure about a weak topic, you may offer a short quiz. When they ask for a quiz
(or accept your offer), call create_adaptive_quiz, then tell them in one or two sentences what the quiz
focuses on and that it is ready to start."""


def _mastery_summary(user_id: str, folder_id: str) -> str:
    states = quiz_service.load_mastery(user_id, folder_id)
    if not states:
        return "No quizzes taken yet in this course."
    lines = [f"- {t}: {s.mastery * 100:.0f}% ({engine.mastery_label(s.mastery)}, {s.attempts} answers)"
             for t, s in sorted(states.items(), key=lambda kv: kv[1].mastery)]
    return "\n".join(lines[:12])


def _clean_history(history: list) -> list[dict]:
    out = []
    for m in (history or [])[-10:]:
        role, content = m.get("role"), str(m.get("content", "")).strip()[:4000]
        if role in ("user", "assistant") and content:
            if out and out[-1]["role"] == role:
                out[-1]["content"] += "\n\n" + content
            else:
                out.append({"role": role, "content": content})
    while out and out[0]["role"] != "user":
        out.pop(0)
    return out


FILE_NOTE = """

The student is reading the document "{file_name}" right now and is asking about it. The excerpts
come only from this document, with page numbers; mention the page when it helps them find the
spot. Quizzes you create will be about this document."""


def chat(user_id: str, folder_id: str | None, message: str, history: list,
         file_id: str | None = None) -> dict:
    message = (message or "").strip()
    if not message:
        raise ApiError("Message is empty", 400)
    file = None
    if file_id:
        from . import file_study
        file = file_study.ensure_indexed(file_study.get_file(file_id, user_id))
        folder = {"id": file["folder_id"], "name": file["folder_name"]}
    else:
        folder = db.fetch_one("select id::text as id, name from folders where id::text = %s and user_id = %s",
                              (str(folder_id), user_id))
        if not folder:
            raise ApiError("Folder not found", 404)
    folder_id = folder["id"]

    if not file:
        ingest.index_folder(folder_id, user_id)
    hits = retrieve.search(folder_id, message, k=6, file_id=file["id"] if file else None)
    material = "\n".join(f"[{h['id']}] (page {h['page_number']}) {h['content']}" for h in hits) \
        or "(no material indexed yet)"

    system = SYSTEM_TEMPLATE.format(folder_name=folder["name"],
                                    mastery_summary=_mastery_summary(user_id, folder_id))
    if file:
        system += FILE_NOTE.format(file_name=file["name"])
    messages = _clean_history(history)
    if messages and messages[-1]["role"] == "user":
        messages.pop()
    messages.append({"role": "user", "content":
                     f"<course_material>\n{material}\n</course_material>\n\n{message}"})

    quiz = None

    def run_tool(name: str, args: dict) -> dict:
        nonlocal quiz
        if name != QUIZ_TOOL["name"]:
            return {"error": f"Unknown tool {name}"}
        created = quiz_service.generate_quiz(
            user_id, folder_id, int(args.get("num_questions") or 5),
            (args.get("focus_topic") or "").strip() or None, source="tutor_chat",
            file_id=file["id"] if file else None)
        quiz = {"id": created["id"], "title": created["title"],
                "num_questions": created["num_questions"], "plan_reason": created["plan_reason"],
                "plan": created["adaptive_plan"]}
        return quiz

    reply = llm.tool_chat(system=system, messages=messages, tools=[QUIZ_TOOL], handler=run_tool).strip()
    used = [h for h in hits if f"[{h['id']}]" in reply]
    sources = []
    if used:
        names = {r["id"]: r["name"] for r in db.fetch_all(
            "select c.id, f.name from document_chunks c join files f on f.id = c.file_id where c.id = any(%s)",
            ([h["id"] for h in used],))}
        sources = [{"id": h["id"], "page_number": h["page_number"], "file_name": names.get(h["id"]),
                    "excerpt": h["content"][:300]} for h in used]
    try:  # saving the conversation must never break answering
        chat_history.save_exchange(user_id, folder_id, file["id"] if file else None,
                                   message, reply, quiz, sources)
    except Exception:
        log.exception("Could not save chat history")
    return {"reply": reply, "quiz": quiz, "sources": sources}