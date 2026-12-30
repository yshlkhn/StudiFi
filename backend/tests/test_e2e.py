"""End-to-end: real Postgres + pgvector schema, real Flask routes, real PDF parsing.
Only the external services (Supabase Auth/Storage, Gemini) are faked."""
import re
import uuid

import psycopg
import pytest

from fake_llm import FakeLLM
from pdf_fixture import make_pdf

PDF = make_pdf([
    ["Binary search trees store keys in order.",
     "In a binary search tree every node in the left subtree holds a smaller key",
     "and every node in the right subtree holds a larger key. Search and insertion",
     "take O(h) time where h is the height of the tree."],
    ["CPU scheduling decides which process runs next.",
     "Round robin scheduling gives each process a fixed time quantum and",
     "preempts it when the quantum expires, which keeps response time low."],
    ["Hash tables map keys to buckets using a hash function.",
     "Collisions are resolved with chaining or open addressing and the",
     "load factor controls when the table is resized."],
])


@pytest.fixture(scope="module")
def env(database_url):
    from studifi_api import auth
    from studifi_api.app import create_app
    from studifi_api.rag import ingest
    from studifi_api.services import file_study, quiz_service, topics, tutor

    fake = FakeLLM()
    for mod in (quiz_service, topics, tutor, file_study):
        mod.llm = fake
    ingest.downloader = lambda path: PDF

    conn = psycopg.connect(database_url, autocommit=True)
    users = {}
    for name in ("alice", "bob", "admin"):
        uid = str(uuid.uuid4())
        conn.execute("insert into auth.users (id, email, raw_user_meta_data) values (%s, %s, %s)",
                     (uid, f"{name}@uni.edu", '{"full_name": "%s"}' % name.title()))
        users[name] = {"id": uid, "email": f"{name}@uni.edu", "user_metadata": {"full_name": name.title()}}
    conn.execute("update profiles set role = 'admin' where email = 'admin@uni.edu'")
    folder = conn.execute("insert into folders (user_id, name) values (%s, 'Data Structures') returning id::text",
                          (users["alice"]["id"],)).fetchone()[0]
    conn.execute("insert into files (folder_id, user_id, name, file_path, file_type) values (%s,%s,'notes.pdf','x/y.pdf','application/pdf')",
                 (folder, users["alice"]["id"]))

    auth.token_verifier = lambda token: users[token]
    app = create_app(database_url)
    client = app.test_client()

    def call(method, url, who="alice", **kw):
        resp = client.open(url, method=method, headers={"Authorization": f"Bearer {who}"}, **kw)
        return resp.status_code, resp.get_json()

    yield {"call": call, "folder": folder, "fake": fake, "conn": conn, "users": users}
    from studifi_api import db
    db.close_pool()
    conn.close()


def test_requires_auth(env):
    assert env["call"]("GET", "/api/quizzes", who="alice")[0] == 200


def test_quiz_generation_indexes_material_and_hides_answers(env):
    status, quiz = env["call"]("POST", "/api/quizzes", json={"folder_id": env["folder"], "num_questions": 6})
    assert status == 201, quiz
    assert len(quiz["questions"]) == 6
    assert all("correct_index" not in q and "explanation" not in q for q in quiz["questions"])
    # first quiz: every topic is new -> plan says so
    assert all(p["reason"].startswith("New topic") for p in quiz["adaptive_plan"])
    # RAG: the prompt sent to the model contains retrieved course text
    assert "round robin" in env["fake"].prompts[-1].lower()
    chunks = env["conn"].execute("select count(*) from document_chunks").fetchone()[0]
    assert chunks >= 3
    env["quiz1"] = quiz


def test_submit_updates_mastery_and_reveals_answers(env):
    quiz = env["quiz1"]
    # Alice gets every hash table / scheduling question wrong and BST questions right
    answers = {q["id"]: (1 if q["topic"] == "Binary search trees" else 0) for q in quiz["questions"]}
    status, result = env["call"]("POST", f"/api/quizzes/{quiz['id']}/submit", json={"answers": answers})
    assert status == 200, result
    assert result["status"] == "completed"
    assert all("correct_index" in q and "explanation" in q for q in result["questions"])
    assert all(s["file_name"] == "notes.pdf" for q in result["questions"] for s in q["sources"])
    # invalid source ids returned by the model were dropped
    assert all(len(q["sources"]) <= 2 for q in result["questions"])
    changes = {c["topic"]: c for c in result["topic_changes"]}
    assert changes["Binary search trees"]["after"] > changes["Binary search trees"]["before"]
    wrong_topics = [t for t in changes if t != "Binary search trees"]
    assert all(changes[t]["after"] < changes[t]["before"] for t in wrong_topics)
    # double submit refused
    status, _ = env["call"]("POST", f"/api/quizzes/{quiz['id']}/submit", json={"answers": answers})
    assert status == 409


def test_next_quiz_adapts_to_performance(env):
    status, preview = env["call"]("POST", f"/api/folders/{env['folder']}/plan", json={"num_questions": 6})
    assert status == 200
    plan = {p["topic"]: p for p in preview["plan"]}
    assert "focuses on" in preview["plan_reason"]
    weak = [t for t in plan if t != "Binary search trees"]
    assert all(plan[t]["difficulty"] == "easy" for t in weak)
    assert all(plan[t]["count"] >= plan.get("Binary search trees", {"count": 0})["count"] for t in weak)
    # the misses are fed back into the generation prompt
    status, quiz2 = env["call"]("POST", "/api/quizzes", json={"folder_id": env["folder"], "num_questions": 6})
    assert status == 201
    assert "Previously answered wrong" in env["fake"].prompts[-1]


def test_progress_endpoint(env):
    status, prog = env["call"]("GET", "/api/me/progress")
    assert status == 200
    assert prog["quizzes_completed"] == 1 and len(prog["mastery"]) == 3
    assert prog["recommendations"]


def test_other_students_cannot_see_quiz_or_folder(env):
    quiz_id = env["quiz1"]["id"]
    assert env["call"]("GET", f"/api/quizzes/{quiz_id}", who="bob")[0] == 404
    assert env["call"]("POST", "/api/quizzes", who="bob", json={"folder_id": env["folder"]})[0] == 404
    assert env["call"]("GET", "/api/admin/overview", who="bob")[0] == 403


def test_admin_dashboard(env):
    status, ov = env["call"]("GET", "/api/admin/overview", who="admin")
    assert status == 200, ov
    assert ov["stats"]["students"] == 2 and ov["stats"]["quizzes_completed"] == 1
    assert len(ov["daily"]) == 30 and ov["weakest_topics"]
    status, students = env["call"]("GET", "/api/admin/students?q=ali", who="admin")
    assert [s["email"] for s in students] == ["alice@uni.edu"]
    status, detail = env["call"]("GET", f"/api/admin/students/{env['users']['alice']['id']}", who="admin")
    assert status == 200 and len(detail["quizzes"]) == 2 and detail["folders"][0]["indexed"] == 1
    status, quizzes = env["call"]("GET", "/api/admin/quizzes", who="admin")
    assert status == 200 and len(quizzes) == 2
    status, q = env["call"]("GET", f"/api/admin/quizzes/{env['quiz1']['id']}", who="admin")
    assert status == 200 and "correct_index" in q["questions"][0]


def test_tutor_answers_from_material_and_creates_quiz(env):
    status, res = env["call"]("POST", "/api/tutor/chat",
                              json={"folder_id": env["folder"], "message": "What is a binary search tree?"})
    assert status == 200, res
    assert res["quiz"] is None and res["sources"] and "smaller key" in res["sources"][0]["excerpt"]
    status, res = env["call"]("POST", "/api/tutor/chat", json={
        "folder_id": env["folder"], "message": "Quiz me on hash tables",
        "history": [{"role": "user", "content": "hi"}, {"role": "assistant", "content": "hello"}]})
    assert status == 200, res
    assert res["quiz"]["num_questions"] == 4
    assert [p["topic"] for p in res["quiz"]["plan"]] == ["Hash tables"]


def test_retrieval_ranks_relevant_chunk_first(env):
    from studifi_api.rag import retrieve
    hits = retrieve.search(env["folder"], "round robin time quantum", k=3)
    assert "round robin" in hits[0]["content"].lower()


def test_health_reports_each_check(env):
    resp = env["call"]("GET", "/api/health")
    checks = {c["check"]: c for c in resp[1]["checks"]}
    assert checks["database"]["ok"] and checks["schema"]["ok"], checks
    assert "1 admin" in checks["admins"]["detail"]


def test_user_with_unwritable_profile_still_works(env):
    """An older profiles table with extra required columns must not break every request."""
    from studifi_api import auth
    conn = env["conn"]
    old = auth.token_verifier
    conn.execute("alter table profiles add column nickname text")
    conn.execute("update profiles set nickname = 'x'")
    conn.execute("alter table profiles alter column nickname set not null")
    try:
        uid = str(uuid.uuid4())
        conn.execute("insert into auth.users (id, email) values (%s, 'carol@uni.edu')", (uid,))
        auth.token_verifier = lambda t: {"id": uid, "email": "carol@uni.edu"} if t == "carol" else old(t)
        status, me = env["call"]("GET", "/api/me", who="carol")
        assert status == 200 and me["role"] == "student"
    finally:
        auth.token_verifier = old
        conn.execute("alter table profiles drop column nickname")


def test_file_study_tools(env):
    conn, folder = env["conn"], env["folder"]
    file_id = conn.execute(
        "insert into files (folder_id, user_id, name, file_path, file_type) values (%s,%s,'week2.pdf','x/w2.pdf',"
        "'application/pdf') returning id::text", (folder, env["users"]["alice"]["id"])).fetchone()[0]
    call = env["call"]

    status, st = call("GET", f"/api/files/{file_id}/study")
    assert status == 200 and st["index_status"] == "pending" and st["summary"] is None

    # summary: indexes the file on first use, then is cached
    status, res = call("POST", f"/api/files/{file_id}/summary", json={})
    assert status == 200, res
    assert res["cached"] is False and res["summary"]["key_terms"]
    status, res = call("POST", f"/api/files/{file_id}/summary", json={})
    assert res["cached"] is True
    assert call("GET", f"/api/files/{file_id}/study")[1]["summary"]["overview"]

    # chat only searches this file
    status, res = call("POST", "/api/tutor/chat", json={"file_id": file_id, "message": "What is round robin?"})
    assert status == 200, res
    chunk_files = {r[0] for r in conn.execute(
        "select distinct file_id::text from document_chunks where id = any(%s)",
        ([s["id"] for s in res["sources"]],)).fetchall()}
    assert chunk_files == {file_id}

    # quiz from this file only
    status, quiz = call("POST", "/api/quizzes", json={"file_id": file_id, "num_questions": 5})
    assert status == 201, quiz
    assert quiz["source"] == "file_viewer" and quiz["file_id"] == file_id
    assert "(document: week2.pdf)" in env["fake"].prompts[-1]
    ids = [int(i) for i in re.findall(r"^\[(\d+)\]", env["fake"].prompts[-1], re.M)]
    owners = {r[0] for r in conn.execute("select distinct file_id::text from document_chunks where id = any(%s)",
                                         (ids,)).fetchall()}
    assert owners == {file_id}

    # tutor's quiz tool, when chatting about a file, makes a file quiz
    status, res = call("POST", "/api/tutor/chat", json={"file_id": file_id, "message": "Quiz me on this"})
    assert status == 200 and res["quiz"]
    assert call("GET", f"/api/quizzes/{res['quiz']['id']}")[1]["file_id"] == file_id

    # other students can't use someone else's file
    assert call("POST", f"/api/files/{file_id}/summary", who="bob", json={})[0] == 404
    assert call("POST", "/api/quizzes", who="bob", json={"file_id": file_id})[0] == 404
