# StudiFi: Adaptive Learning, RAG and Admin Dashboard

This document covers the features added on top of the original StudiFi app:

1. **Adaptive quizzes**: every student gets quizzes generated from their own course
   material, and each new quiz adapts to how they did in the previous ones.
2. **AI tutor chatbot**: answers questions from the student's notes (with citations), knows
   their weak topics, and creates an adaptive quiz when the student asks for one.
3. **RAG backend**: a Python (Flask) backend that indexes uploaded documents into Postgres
   (pgvector + full-text search) and retrieves the relevant passages for every quiz and answer.
4. **Admin dashboard**: monitor every student's progress, scores, topic mastery and quizzes.

---

## 1. How the original app works (before these changes)

| Layer | What it is |
|---|---|
| Frontend | React 19 + Vite, Tailwind CSS 4, Framer Motion, React Router 7, TanStack Query, Recharts |
| Auth | Supabase Auth (email/password), session kept by `supabase-js` (`AuthContext`, `ProtectedRoute`) |
| Data | Supabase Postgres tables `folders` (a course/subject) and `files` (an uploaded document) |
| Files | Supabase Storage bucket `study-files`, path `user_id/folder_id/uuid.pdf` |
| Upload pipeline | Supabase Edge Function `convert-upload` (Deno): checks the user owns the folder, converts DOC/DOCX/PPT/PPTX to PDF with CloudConvert, stores the PDF, inserts the `files` row |
| Pages | Landing, login/signup, Dashboard (mostly mock data), My Folders, Folder details, PDF viewer. **Quizzes and Analytics were empty placeholders and there was no AI/LLM integration yet.** |

Because every uploaded document ends up as a PDF in storage, the new backend only has to
read PDFs.

## 2. New architecture

```
 Browser (React)                      Flask backend  (backend/)                    Supabase
 ───────────────                      ──────────────────────────                   ────────
 Quizzes / Tutor / Analytics  ──JWT──▶ /api/...                                    Auth  (token check)
 Admin pages                           ├─ auth.py      verify Supabase token ─────▶
                                       ├─ rag/ingest   download PDF ─────────────▶ Storage (study-files)
                                       │               extract → chunk → embed
                                       ├─ rag/retrieve hybrid search ────────────▶ Postgres + pgvector
                                       ├─ adaptive/engine  mastery model + planner    (document_chunks, topics,
                                       ├─ services/quiz_service  ─────▶ Gemini        quizzes, quiz_questions,
                                       ├─ services/tutor (tool use) ──▶ Gemini        topic_mastery, profiles)
                                       └─ services/analytics (student + admin)
```

* The frontend keeps using Supabase directly for login, folders and uploads (unchanged).
* Everything AI-related goes through the Flask backend, which holds the secret keys
  (Supabase service role, Gemini). The browser never sees them.
* The backend talks to the database directly (`DATABASE_URL`), so it can run real SQL:
  vector search, full-text search, analytics queries and transactions.
* Correct answers are never sent to the browser before a quiz is submitted, and the
  `quiz_questions` table has no row-level-security policy for students, so they cannot be
  read with the public anon key either.

### LLM provider

The original project had no LLM provider. The backend uses **Google Gemini on its free tier**
through the official `google-genai` Python SDK, so running the AI costs nothing:

* quiz generation and topic extraction use **structured output** (a JSON schema), so the
  response is always JSON in the expected shape;
* the tutor uses **function calling**: the model can call `create_adaptive_quiz` when the
  student asks to be quizzed;
* embeddings for semantic search also come from Gemini (`gemini-embedding-001`), with the same key.

Free-tier quotas are small and per Google project (roughly 5 to 15 requests a minute and a few
hundred a day for the Flash-Lite models, fewer for Flash; see your live limits at
https://aistudio.google.com/rate-limit). To stretch them, every request first tries
`GEMINI_MODEL` (default `gemini-3.8-flash`, best quality) and automatically falls back to
`GEMINI_FALLBACK_MODELS` (default `gemini-3.5-flash-lite`, higher limits) when the first is rate
limited or not available to your key. If every model is out of quota, the student sees "The free
AI quota is used up for now" instead of an error. One quiz uses one request (plus one for topic
extraction when a folder's material changes); one tutor message uses one or two.

> Google may use free-tier prompts to improve its products, so don't upload sensitive or
> personal documents while on the free tier. Apps serving users in the EU/EEA, UK or
> Switzerland must use the paid tier.

Google renames and retires Gemini models often. If you get "model unavailable" errors, open
https://ai.google.dev/gemini-api/docs/models, pick a current free Flash model, and put its id in
`GEMINI_MODEL` (no code changes needed).

## 3. RAG pipeline

1. **Ingest** (`backend/studifi_api/rag/ingest.py`). The first time a folder is used for a
   quiz or the tutor, every un-indexed PDF in it is downloaded from Storage, its text is
   extracted page by page (`pypdf`), and split into ~1,200-character chunks with 200
   characters of overlap, breaking on sentence boundaries. Chunks keep their page number.
   Indexing status is stored on `files.index_status`.
2. **Embed**. Each chunk gets a 1024-dimension Gemini embedding (`gemini-embedding-001`,
   free) stored in a `pgvector` column with an HNSW index. Set `USE_EMBEDDINGS=false` to skip it.
3. **Topics** (`services/topics.py`). Gemini reads a spread of chunks from the folder and lists
   4 to 12 concrete topics. When new files are added the topics are refreshed, reusing existing
   names so the student's progress is kept.
4. **Retrieve** (`rag/retrieve.py`). Hybrid search per query:
   Postgres full-text search (`ts_rank_cd` on a generated `tsvector` column) plus, when
   embeddings are enabled, cosine similarity in pgvector. The two ranked lists are merged with
   **Reciprocal Rank Fusion**. If embeddings are off or fail (for example, free quota used up), the app still works with keyword retrieval.
5. **Generate**. For each topic in the adaptive plan, the top chunks are put in the prompt with
   their ids. The model must write questions only from those excerpts and return the ids that
   support each answer; ids that were not in the context are discarded. The results page
   shows those passages under "From your notes".

## 4. Adaptive learning model

All logic lives in `backend/studifi_api/adaptive/engine.py` (pure functions, unit tested).

### Mastery (per student, per topic)

Each student has a mastery value `m` between 0 and 1 for every topic in a folder (start 0.35).
Each question difficulty has a weight `b`: easy 0.30, medium 0.55, hard 0.80.

```
expected chance of a correct answer   p  = 1 / (1 + e^(-6 (m - b)))
after the answer                      m' = m + lr × (outcome − p)      outcome = 1 or 0
learning rate                         lr = max(0.08, 0.35 / √(1 + attempts/3))
```

This is an Elo / Item-Response-Theory style update:

* a correct answer to a **hard** question raises mastery more than a correct easy one;
* missing an **easy** question lowers mastery more than missing a hard one;
* the estimate moves quickly at first and settles as evidence builds up.

Labels: below 45% "Needs work", 45 to 75% "Developing", above 75% "Mastered".

### Planning the next quiz

Every topic gets a priority:

| Situation | Priority |
|---|---|
| Never tested | 1.0 (we need evidence) |
| Tested | 0.70 × (1 − mastery) + 0.20 × review-due + 0.15 if questions were missed last quiz |

*review-due* implements spaced repetition: a topic becomes due again after
`1 + 10 × mastery²` days, so mastered topics come back for review less often.

The quiz focuses on the highest-priority topics (about half as many topics as questions),
splits the questions in proportion to priority (at most 40% on one topic), and picks the
difficulty per topic:

* mastery below 45% → easy, 45 to 75% → medium, above 75% → hard;
* 3 or more correct in a row → one level harder (stretch);
* 2 or more wrong in a row, or missed last time → one level easier (rebuild confidence).

The questions the student got wrong in their last quiz are passed to the model with the instruction
to test the same concept from a different angle. The plan and the reason for it ("Your last
quiz score was 50%. This quiz focuses on Hash tables...") are shown to the student before they
generate the quiz and stored with the quiz for the admin to see.

## 5. What's new in the app

| Page | Route | What it does |
|---|---|---|
| Quizzes | `/quizes` | Pick a folder and length, preview the adaptive plan, generate, quiz history |
| Take quiz / results | `/quizes/:id` | One question at a time; on submit: score, per-topic mastery change, explanations, source passages, "Next adaptive quiz" |
| AI Tutor | `/tutor` | Chat grounded in the folder's notes with citations; "quiz me on…" creates a quiz in the chat |
| Analytics | `/analytics` | The student's stats, score trend, mastery per topic, recommendations |
| Admin overview | `/admin` | Totals, quizzes per day, hardest topics, students needing attention, mastery distribution |
| Admin students | `/admin/students`, `/admin/students/:id` | Searchable table; per-student mastery, trend, quiz history, indexed material |
| Admin quizzes | `/admin/quizzes`, `/admin/quizzes/:id` | Every quiz, with the plan used and each answer |

The Dashboard's "Ask StudiFi" box now opens the tutor with the question filled in. The
sidebar shows **AI Tutor** for everyone and **Admin** only for admins.

### Studying one file (file viewer)

Opening a file in **My Folders** shows the PDF with a study panel beside it:

- **Chat**: questions are answered only from that file. Citations become page links (`p.4`) that
  scroll the PDF to that page. Saying "quiz me" creates a quiz on the file.
- **Summary**: overview, key points per section with page links, key terms and self-test
  questions. Saved in `files.summary`, so it opens instantly next time.
- **Quiz**: an adaptive quiz from that file only. The file's topics are found once (saved in
  `files.file_topics`) and reuse the course's topic names, so mastery from file quizzes and
  course quizzes is the same record.

Re-indexing a file clears its summary and topics so they are rebuilt from the new text.

## 6. Setup

### 6.1 Database (once)

1. Open your Supabase project → **SQL Editor**.
2. Paste and run `supabase/migrations/20261113000000_adaptive_learning.sql`.
   It enables `pgvector`, creates `profiles` (with roles), `document_chunks`, `topics`,
   `quizzes`, `quiz_questions`, `topic_mastery`, the search functions and RLS policies, and adds
   indexing columns to `files`. It adapts to whether your `folders.id` / `files.id` are uuid or
   bigint, and is safe to run again.
   If tables with these names already exist from an earlier experiment with different columns
   (the cause of errors like `column "fts" does not exist`), they are renamed to
   `<name>_backup_<timestamp>` rather than deleted, and fresh tables are created.
3. Make yourself an admin:
   ```sql
   update public.profiles set role = 'admin' where email = 'you@example.com';
   ```

### 6.2 Backend

Requires Python 3.11+.

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate     macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env        # then fill it in (see below)
python wsgi.py              # http://localhost:5000/api/health
```

`.env` values:

| Variable | Where to find it |
|---|---|
| `SUPABASE_URL` | Supabase → Project Settings → API |
| `SUPABASE_SERVICE_ROLE_KEY` | Same page, `service_role` key. **Server only, never put it in the frontend.** |
| `DATABASE_URL` | Supabase → Connect → Connection string (URI). The "Session pooler" one works on any network. |
| `GEMINI_API_KEY` | Free, see below |
| `GEMINI_MODEL` / `GEMINI_FALLBACK_MODELS` | Optional, defaults `gemini-3.8-flash` / `gemini-3.5-flash-lite` |
| `USE_EMBEDDINGS` | Optional, `true` (default) for semantic + keyword search, `false` for keyword only |
| `FRONTEND_ORIGIN` | `http://localhost:5173` locally; your Vercel URL in production (comma-separate several) |

**Getting the free Gemini API key (2 minutes, no credit card):**

1. Go to https://aistudio.google.com/apikey and sign in with any Google account.
2. Accept the terms, then click **Create API key** (let it create a new Google Cloud project if asked).
3. Copy the key (it starts with `AIza`) into `backend/.env` as `GEMINI_API_KEY=...`.
4. Keep the project on the free tier: don't enable billing on it, and you will never be charged.

Check it works: `python wsgi.py`, then open http://localhost:5000/api/health.

### 6.3 Frontend

```bash
npm install
npm run dev
```

Add the backend URL to the frontend `.env` (already added for local development):

```
VITE_API_URL=http://localhost:5000
```

### 6.4 Deploying

* **Frontend**: Vercel as before; add `VITE_API_URL` = your backend URL in the Vercel project settings.
* **Backend**: any Python host (Render, Railway, Fly.io...). Start command:
  `gunicorn -w 2 -k gthread --threads 4 --timeout 180 wsgi:app` (from the `backend` folder).
  Quiz generation can take 20 to 60 seconds, so keep the timeout generous.
  Set the same environment variables as `.env`, with `FRONTEND_ORIGIN` = your Vercel URL.

## 7. API reference

All endpoints need `Authorization: Bearer <supabase access token>`.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Health check (no auth) |
| GET | `/api/me` | Current profile and role |
| GET | `/api/me/progress` | Student stats, mastery, trend, recommendations |
| POST | `/api/folders/:id/index` | Index the folder's files now (`{"force": true}` re-indexes) |
| GET | `/api/folders/:id/topics` | Topics with the student's mastery |
| POST | `/api/folders/:id/plan` | Preview the next adaptive plan `{num_questions}` |
| GET | `/api/quizzes` | The student's quizzes |
| POST | `/api/quizzes` | Generate `{folder_id, num_questions, focus_topic?}`, or from one file `{file_id, num_questions}` |
| GET | `/api/quizzes/:id` | A quiz (answers hidden until completed) |
| POST | `/api/quizzes/:id/submit` | `{answers: {question_id: option_index}}` → graded results + mastery changes |
| POST | `/api/tutor/chat` | `{folder_id, message, history}` → `{reply, sources, quiz}`; with `file_id` it answers from that file only |
| GET | `/api/files/:id/study` | Indexing status and cached summary of one file |
| POST | `/api/files/:id/summary` | Summarise one file (cached; `{"refresh": true}` writes a new one) |
| GET | `/api/admin/overview` | Admin only |
| GET | `/api/admin/students?q=` | Admin only |
| GET | `/api/admin/students/:id` | Admin only |
| GET | `/api/admin/quizzes` / `/api/admin/quizzes/:id` | Admin only |

## 7b. When something goes wrong

Open **http://localhost:5000/api/health** in the browser. It runs a self-check and lists each
problem with the fix:

- `config`: which settings are missing from `backend/.env`.
- `database`: whether `DATABASE_URL` connects (wrong password, wrong host, project paused).
- `schema`: which tables or columns are missing (run the migration again).
- `admins`: how many admins exist, with the SQL to make one.

Add `?ai=1` (`/api/health?ai=1`) to also send one tiny request to Gemini and see which model
answered. If a configured model name doesn't exist any more, the backend asks Google for the
available Flash models and uses the newest one automatically.

Error messages in the website now include the technical reason in brackets
(`SHOW_ERROR_DETAILS=true`); set it to `false` when you deploy.

The student dashboard and the admin role check read straight from Supabase, so the dashboard
and the Admin menu item work even when the backend is stopped. Quizzes, the tutor, Analytics
and the admin pages need the backend running.

## 8. Tests

```bash
cd backend
pip install pytest
pytest
```

* `tests/test_engine.py`: the mastery update and quiz planner.
* `tests/test_e2e.py`: the full flow against a real Postgres with pgvector (indexing a real PDF,
  topic extraction, plan, generation, grading, mastery update, the next quiz adapting, admin
  endpoints, access control, the tutor creating a quiz, retrieval ranking). Gemini, Supabase
  Auth and Storage are replaced by fakes.
* `tests/test_llm_gemini.py`: the Gemini wrapper (structured output, model fallback on rate
  limits, the function-calling loop) against a scripted fake client. It needs a local Postgres with the `vector` extension;
  set `TEST_DATABASE_URL` (default `postgresql://postgres@/studifi_e2e?host=/tmp&port=5433`).

## 9. Limitations and ideas

* Scanned PDFs (images only) have no extractable text; they are marked `failed` with a
  message. OCR could be added in `rag/chunking.py`.
* Indexing runs inside the request the first time a folder is used, so the first quiz for a big
  folder is slower. A background job (or calling `/api/folders/:id/index` right after upload)
  would remove that wait.
* The free Gemini quota limits how many quizzes a whole class can generate per day. For a
  demo or a small class it's enough; for more, enable billing on the Google project (Flash-Lite
  is very cheap) or add a second free project's key.
