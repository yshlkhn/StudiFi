import logging

from flask import Flask, jsonify
from flask_cors import CORS
import psycopg
from psycopg_pool import PoolTimeout

from . import db
from .config import settings
from .errors import ApiError


def _short(err: Exception) -> str:
    return f"{err.__class__.__name__}: {str(err).strip().splitlines()[0] if str(err).strip() else ''}"[:300]


def create_app(database_url: str | None = None) -> Flask:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    app = Flask(__name__)
    CORS(app, resources={r"/api/*": {"origins": [o.strip() for o in settings.frontend_origin.split(",")]}})
    db.init_pool(database_url or settings.database_url)

    from .routes import admin, student
    app.register_blueprint(student.bp)
    app.register_blueprint(admin.bp)

    @app.get("/api/health")
    def health():
        """Self-check: open http://localhost:5000/api/health in a browser to see what is wrong.
        Add ?ai=1 to also send a tiny test request to Gemini."""
        from flask import request
        from .diagnostics import run_checks
        report = run_checks(test_ai=request.args.get("ai") == "1")
        return jsonify(report), (200 if report["status"] == "ok" else 500)

    @app.errorhandler(ApiError)
    def handle_api_error(err: ApiError):
        return jsonify({"error": err.message}), err.status

    @app.errorhandler(ValueError)
    def handle_value_error(err):
        return jsonify({"error": "Invalid input"}), 400

    @app.errorhandler(Exception)
    def handle_unexpected(err):
        from werkzeug.exceptions import HTTPException
        if isinstance(err, HTTPException):
            return jsonify({"error": err.description}), err.code
        logging.getLogger("studifi").exception("Unhandled error")
        if isinstance(err, psycopg.OperationalError):
            return jsonify({"error": "Can't connect to the database. Check DATABASE_URL in backend/.env "
                                     "and open /api/health for details.",
                            "detail": _short(err)}), 503
        if isinstance(err, PoolTimeout):
            return jsonify({"error": "The database is not answering (connection pool timeout). Check "
                                     "DATABASE_URL in backend/.env and open /api/health for details."}), 503
        if isinstance(err, psycopg.errors.UndefinedTable) or isinstance(err, psycopg.errors.UndefinedColumn):
            return jsonify({"error": "The database is missing a table or column. Run the migration file "
                                     "supabase/migrations/20261113000000_adaptive_learning.sql again.",
                            "detail": _short(err)}), 500
        body = {"error": "Internal server error"}
        if settings.show_error_details:
            body["detail"] = _short(err)
        return jsonify(body), 500

    return app
