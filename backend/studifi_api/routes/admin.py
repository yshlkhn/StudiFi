from flask import Blueprint, jsonify, request

from ..auth import require_admin
from ..services import analytics, quiz_service

bp = Blueprint("admin", __name__, url_prefix="/api/admin")


@bp.get("/overview")
@require_admin
def overview():
    return jsonify(analytics.admin_overview())


@bp.get("/students")
@require_admin
def students():
    return jsonify(analytics.admin_students(request.args.get("q")))


@bp.get("/students/<student_id>")
@require_admin
def student_detail(student_id):
    return jsonify(analytics.admin_student_detail(student_id))


@bp.get("/quizzes")
@require_admin
def quizzes():
    return jsonify(analytics.admin_quizzes(min(500, int(request.args.get("limit", 100)))))


@bp.get("/quizzes/<quiz_id>")
@require_admin
def quiz_detail(quiz_id):
    return jsonify(quiz_service.get_quiz(quiz_id, None, admin=True))
