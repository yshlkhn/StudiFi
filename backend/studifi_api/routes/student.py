from flask import Blueprint, g, jsonify, request

from ..auth import require_user
from ..errors import ApiError
from ..rag import ingest
from ..services import analytics, chat_history, file_study, quiz_service, topics, tutor

bp = Blueprint("student", __name__, url_prefix="/api")


def _body() -> dict:
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError("Expected a JSON body", 400)
    return data


@bp.get("/me")
@require_user
def me():
    return jsonify(g.user)


@bp.get("/me/progress")
@require_user
def my_progress():
    return jsonify(analytics.student_progress(g.user["id"]))


@bp.post("/folders/<folder_id>/index")
@require_user
def index_folder(folder_id):
    quiz_service._assert_folder_owner(folder_id, g.user["id"])
    force = bool((request.get_json(silent=True) or {}).get("force"))
    status = ingest.index_folder(folder_id, g.user["id"], force=force)
    return jsonify(status)


@bp.get("/folders/<folder_id>/topics")
@require_user
def folder_topics(folder_id):
    quiz_service._assert_folder_owner(folder_id, g.user["id"])
    mastery = quiz_service.load_mastery(g.user["id"], folder_id)
    rows = topics.get_topics(folder_id)
    return jsonify([{**t, "mastery": mastery[t["name"]].mastery if t["name"] in mastery else None}
                    for t in rows])


@bp.post("/folders/<folder_id>/plan")
@require_user
def preview_plan(folder_id):
    """Preview what the next adaptive quiz would focus on (no quiz is created)."""
    quiz_service._assert_folder_owner(folder_id, g.user["id"])
    ingest.index_folder(folder_id, g.user["id"])
    n = int((request.get_json(silent=True) or {}).get("num_questions", 8))
    plan, reason, _ = quiz_service.build_plan(g.user["id"], folder_id, n)
    return jsonify({"plan_reason": reason, "plan": [
        {"topic": p.topic, "count": p.count, "difficulty": p.difficulty, "reason": p.reason,
         "mastery": round(p.mastery, 3)} for p in plan]})


@bp.get("/quizzes")
@require_user
def list_quizzes():
    return jsonify(quiz_service.list_quizzes(g.user["id"]))


@bp.post("/quizzes")
@require_user
def create_quiz():
    data = _body()
    if not data.get("folder_id") and not data.get("file_id"):
        raise ApiError("folder_id or file_id is required", 400)
    quiz = quiz_service.generate_quiz(
        g.user["id"], str(data.get("folder_id") or ""), int(data.get("num_questions", 8)),
        (data.get("focus_topic") or "").strip() or None,
        file_id=str(data["file_id"]) if data.get("file_id") else None)
    return jsonify(quiz), 201


@bp.get("/quizzes/<quiz_id>")
@require_user
def get_quiz(quiz_id):
    return jsonify(quiz_service.get_quiz(quiz_id, g.user["id"]))


@bp.post("/quizzes/<quiz_id>/submit")
@require_user
def submit_quiz(quiz_id):
    answers = _body().get("answers") or {}
    if not isinstance(answers, dict):
        raise ApiError("answers must be an object of {question_id: option_index}", 400)
    return jsonify(quiz_service.submit_quiz(quiz_id, g.user["id"], answers))


@bp.post("/tutor/chat")
@require_user
def tutor_chat():
    data = _body()
    if not data.get("folder_id") and not data.get("file_id"):
        raise ApiError("folder_id or file_id is required", 400)
    return jsonify(tutor.chat(g.user["id"], str(data.get("folder_id") or ""), data.get("message", ""),
                              data.get("history") or [],
                              file_id=str(data["file_id"]) if data.get("file_id") else None))


@bp.get("/tutor/history")
@require_user
def tutor_history():
    """Saved conversation: ?folder_id=... (AI Tutor page) or ?file_id=... (file viewer chat)."""
    file_id = request.args.get("file_id") or None
    if file_id:
        f = file_study.get_file(file_id, g.user["id"])          # 404 if not the student's file
        folder_id, file_id = f["folder_id"], f["id"]
    else:
        folder_id = request.args.get("folder_id")
        if not folder_id:
            raise ApiError("folder_id or file_id is required", 400)
        folder_id = quiz_service._assert_folder_owner(folder_id, g.user["id"])["id"]
    return jsonify(chat_history.list_messages(g.user["id"], folder_id, file_id))


@bp.get("/files/<file_id>/study")
@require_user
def file_study_status(file_id):
    return jsonify(file_study.status(file_id, g.user["id"]))


@bp.post("/files/<file_id>/summary")
@require_user
def file_summary(file_id):
    refresh = bool((request.get_json(silent=True) or {}).get("refresh"))
    return jsonify(file_study.summarize(file_id, g.user["id"], refresh=refresh))