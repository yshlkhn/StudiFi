"""Progress analytics for students (own data) and admins (everyone)."""
from .. import db
from ..adaptive import engine
from ..errors import ApiError
from . import quiz_service


def _mastery_rows(user_id: str) -> list[dict]:
    rows = db.fetch_all(
        """select m.folder_id::text, f.name as folder_name, m.topic, m.mastery::float, m.attempts,
                  m.correct, m.streak, m.last_seen_at
           from topic_mastery m join folders f on f.id = m.folder_id
           where m.user_id = %s order by f.name, m.mastery""", (user_id,))
    for r in rows:
        r["label"] = engine.mastery_label(r["mastery"])
        r["accuracy"] = round(100.0 * r["correct"] / r["attempts"], 1) if r["attempts"] else None
    return rows


def _score_trend(user_id: str, limit: int = 20) -> list[dict]:
    rows = db.fetch_all(
        """select id::text, title, percent::float, completed_at from quizzes
           where user_id = %s and status = 'completed' order by completed_at desc limit %s""",
        (user_id, limit))
    return list(reversed(rows))


def student_progress(user_id: str) -> dict:
    mastery = _mastery_rows(user_id)
    trend = _score_trend(user_id)
    totals = db.fetch_one(
        """select count(*) filter (where status = 'completed') as quizzes_completed,
                  round(avg(percent) filter (where status = 'completed'), 1)::float as avg_percent,
                  coalesce(sum(num_questions) filter (where status = 'completed'), 0) as questions_answered
           from quizzes where user_id = %s""", (user_id,))
    recommendations = []
    for row in sorted(mastery, key=lambda r: r["mastery"])[:3]:
        if row["mastery"] < 0.75:
            recommendations.append({
                "folder_id": row["folder_id"], "folder_name": row["folder_name"], "topic": row["topic"],
                "mastery": row["mastery"],
                "message": f"Practise {row['topic']} ({row['folder_name']}): mastery {row['mastery'] * 100:.0f}%",
            })
    avg_mastery = round(sum(r["mastery"] for r in mastery) / len(mastery), 3) if mastery else None
    return {**totals, "avg_mastery": avg_mastery, "mastery": mastery, "trend": trend,
            "recommendations": recommendations}


# ---------------------------------------------------------------- admin

def admin_overview() -> dict:
    stats = db.fetch_one(
        """select (select count(*) from profiles where role = 'student') as students,
                  (select count(*) from quizzes where status = 'completed') as quizzes_completed,
                  (select round(avg(percent), 1)::float from quizzes where status = 'completed') as avg_percent,
                  (select count(distinct user_id) from quizzes where created_at > now() - interval '7 days')
                      as active_students_7d,
                  (select count(*) from files where index_status = 'ready') as documents_indexed,
                  (select round(avg(mastery), 3)::float from topic_mastery) as avg_mastery""")
    daily = db.fetch_all(
        """select to_char(d::date, 'YYYY-MM-DD') as day,
                  count(q.id) as quizzes, round(avg(q.percent), 1)::float as avg_percent
           from generate_series(current_date - 29, current_date, interval '1 day') d
           left join quizzes q on q.completed_at::date = d::date and q.status = 'completed'
           group by d order by d""")
    weakest_topics = db.fetch_all(
        """select m.topic, f.name as folder_name, count(*) as students,
                  round(avg(m.mastery), 3)::float as avg_mastery
           from topic_mastery m join folders f on f.id = m.folder_id
           group by m.topic, f.name having count(*) >= 1
           order by avg(m.mastery) asc limit 8""")
    distribution = db.fetch_all(
        """select case when mastery < 0.45 then 'Needs work'
                       when mastery < 0.75 then 'Developing' else 'Mastered' end as label,
                  count(*) as topics
           from topic_mastery group by 1""")
    at_risk = [s for s in admin_students() if s["at_risk"]][:6]
    return {"stats": stats, "daily": daily, "weakest_topics": weakest_topics,
            "mastery_distribution": distribution, "at_risk": at_risk}


def admin_students(search: str | None = None) -> list[dict]:
    pattern = f"%{search.strip()}%" if search else None
    rows = db.fetch_all(
        """select p.id::text, p.email, p.full_name, p.role, p.created_at,
                  count(q.id) filter (where q.status = 'completed') as quizzes_completed,
                  round(avg(q.percent) filter (where q.status = 'completed'), 1)::float as avg_percent,
                  max(q.completed_at) as last_quiz_at,
                  (select round(avg(m.mastery), 3)::float from topic_mastery m where m.user_id = p.id)
                      as avg_mastery,
                  (select count(*) from topic_mastery m where m.user_id = p.id and m.mastery < 0.45)
                      as weak_topics,
                  (select q2.percent::float from quizzes q2 where q2.user_id = p.id and q2.status = 'completed'
                     order by q2.completed_at desc limit 1) as last_percent
           from profiles p left join quizzes q on q.user_id = p.id
           where p.role = 'student'
             and (%s::text is null or p.email ilike %s or p.full_name ilike %s)
           group by p.id order by max(q.completed_at) desc nulls last, p.created_at desc""",
        (pattern, pattern, pattern))
    for r in rows:
        r["at_risk"] = bool(r["quizzes_completed"]) and (
            (r["avg_percent"] or 0) < 50 or (r["last_percent"] is not None and r["last_percent"] < 40))
    return rows


def admin_student_detail(student_id: str) -> dict:
    profile = db.fetch_one(
        "select id::text, email, full_name, role, created_at from profiles where id::text = %s", (student_id,))
    if not profile:
        raise ApiError("Student not found", 404)
    progress = student_progress(student_id)
    quizzes = quiz_service.list_quizzes(student_id, limit=100)
    folders = db.fetch_all(
        """select f.id::text, f.name, count(distinct fl.id) as files,
                  count(distinct fl.id) filter (where fl.index_status = 'ready') as indexed
           from folders f left join files fl on fl.folder_id = f.id
           where f.user_id::text = %s group by f.id order by f.name""", (student_id,))
    return {"profile": profile, "progress": progress, "quizzes": quizzes, "folders": folders}


def admin_quizzes(limit: int = 100) -> list[dict]:
    return db.fetch_all(
        """select q.id::text, q.title, q.status, q.source, q.num_questions, q.score, q.percent::float,
                  q.created_at, q.completed_at, f.name as folder_name, q.user_id::text,
                  p.full_name as student_name, p.email as student_email,
                  (select string_agg(distinct qq.difficulty, ', ') from quiz_questions qq where qq.quiz_id = q.id)
                      as difficulties
           from quizzes q join folders f on f.id = q.folder_id left join profiles p on p.id = q.user_id
           order by q.created_at desc limit %s""", (limit,))
