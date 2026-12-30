-- =====================================================================
-- StudiFi: Adaptive learning + RAG + admin dashboard
-- Run once in the Supabase SQL editor (or `supabase db push`).
-- Safe to re-run: every statement is idempotent.
-- =====================================================================

create extension if not exists vector;
create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- 0. Older tables with the same names.
--    If an earlier experiment created tables called document_chunks, topics,
--    quizzes, quiz_questions or topic_mastery with a different shape, they are
--    RENAMED (not deleted) to <name>_backup_<timestamp>, so nothing is lost and
--    the new tables can be created. Tables that already have the right shape
--    (from a previous run of this file) are left alone.
-- ---------------------------------------------------------------------
do $$
declare
    t record;
    idx record;
    suffix text := '_backup_' || to_char(now(), 'YYYYMMDD_HH24MISS');
begin
    for t in
        select * from (values
            ('quiz_questions',  'correct_index'),
            ('quizzes',         'adaptive_plan'),
            ('topic_mastery',   'mastery'),
            ('topics',          'summary'),
            ('document_chunks', 'fts')
        ) as v(tbl, signature_col)
    loop
        if to_regclass('public.' || t.tbl) is not null and not exists (
            select 1 from information_schema.columns
            where table_schema = 'public' and table_name = t.tbl and column_name = t.signature_col
        ) then
            -- free the index / constraint names so the new table can reuse them
            for idx in select indexname from pg_indexes where schemaname = 'public' and tablename = t.tbl loop
                execute format('alter index public.%I rename to %I', idx.indexname, left(idx.indexname, 40) || suffix);
            end loop;
            execute format('alter table public.%I rename to %I', t.tbl, t.tbl || suffix);
            raise notice 'Renamed old table % to %', t.tbl, t.tbl || suffix;
        end if;
    end loop;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. Profiles + roles (student / admin)
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
    id          uuid primary key references auth.users (id) on delete cascade,
    email       text,
    full_name   text,
    role        text not null default 'student' check (role in ('student', 'admin')),
    created_at  timestamptz not null default now()
);
-- an existing `profiles` table (from another tutorial, say) just gets the missing columns
alter table public.profiles add column if not exists email      text;
alter table public.profiles add column if not exists full_name  text;
alter table public.profiles add column if not exists role       text not null default 'student';
alter table public.profiles add column if not exists created_at timestamptz not null default now();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    begin
        insert into public.profiles (id, email, full_name)
        values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name', ''))
        on conflict (id) do nothing;
    exception when others then
        -- never block a sign-up because of the profile row (e.g. an older profiles table
        -- with extra required columns); the backend creates it later if it can
        raise warning 'handle_new_user: could not create profile for %: %', new.id, sqlerrm;
    end;
    return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
    after insert on auth.users
    for each row execute function public.handle_new_user();

-- Backfill profiles for users that signed up before this migration.
insert into public.profiles (id, email, full_name)
select u.id, u.email, coalesce(u.raw_user_meta_data ->> 'full_name', '')
from auth.users u
on conflict (id) do nothing;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

-- ---------------------------------------------------------------------
-- 2. Indexing status on the existing `files` table
-- ---------------------------------------------------------------------
alter table public.files add column if not exists index_status text default 'pending';
alter table public.files add column if not exists index_error  text;
alter table public.files add column if not exists indexed_at   timestamptz;
alter table public.files add column if not exists chunk_count  integer default 0;
-- per-file study tools: cached AI summary and the topics this file covers
alter table public.files add column if not exists summary       jsonb;
alter table public.files add column if not exists summary_at    timestamptz;
alter table public.files add column if not exists file_topics   jsonb;

-- ---------------------------------------------------------------------
-- 3. RAG + adaptive tables.
--    `folders.id` / `files.id` may be uuid or bigint depending on how the
--    tables were created in the dashboard, so the FK columns copy that type.
-- ---------------------------------------------------------------------
do $$
declare
    folder_id_type text;
    file_id_type   text;
begin
    select format_type(a.atttypid, a.atttypmod) into folder_id_type
    from pg_attribute a
    where a.attrelid = 'public.folders'::regclass and a.attname = 'id';

    select format_type(a.atttypid, a.atttypmod) into file_id_type
    from pg_attribute a
    where a.attrelid = 'public.files'::regclass and a.attname = 'id';

    -- Chunks of course material used for retrieval (RAG)
    execute format($f$
        create table if not exists public.document_chunks (
            id           bigserial primary key,
            file_id      %1$s not null references public.files (id) on delete cascade,
            folder_id    %2$s not null references public.folders (id) on delete cascade,
            user_id      uuid not null references auth.users (id) on delete cascade,
            chunk_index  integer not null,
            page_number  integer,
            content      text not null,
            token_count  integer,
            embedding    vector(1024),
            fts          tsvector generated always as (to_tsvector('english', content)) stored,
            created_at   timestamptz not null default now(),
            unique (file_id, chunk_index)
        )$f$, file_id_type, folder_id_type);

    -- Topics extracted from a folder's material (a folder = a course/subject)
    execute format($f$
        create table if not exists public.topics (
            id          bigserial primary key,
            folder_id   %1$s not null references public.folders (id) on delete cascade,
            user_id     uuid not null references auth.users (id) on delete cascade,
            name        text not null,
            summary     text,
            created_at  timestamptz not null default now(),
            unique (folder_id, name)
        )$f$, folder_id_type);

    -- Quizzes
    execute format($f$
        create table if not exists public.quizzes (
            id             uuid primary key default gen_random_uuid(),
            user_id        uuid not null references auth.users (id) on delete cascade,
            folder_id      %1$s not null references public.folders (id) on delete cascade,
            title          text not null,
            status         text not null default 'in_progress' check (status in ('in_progress', 'completed')),
            source         text not null default 'quiz_page' check (source in ('quiz_page', 'tutor_chat')),
            adaptive_plan  jsonb not null default '[]'::jsonb,
            plan_reason    text,
            num_questions  integer not null,
            score          integer,
            percent        numeric(5,2),
            model          text,
            created_at     timestamptz not null default now(),
            completed_at   timestamptz
        )$f$, folder_id_type);

    -- Per-student, per-topic mastery (the adaptive learner model)
    execute format($f$
        create table if not exists public.topic_mastery (
            user_id          uuid not null references auth.users (id) on delete cascade,
            folder_id        %1$s not null references public.folders (id) on delete cascade,
            topic            text not null,
            mastery          numeric(5,4) not null default 0.35,
            attempts         integer not null default 0,
            correct          integer not null default 0,
            streak           integer not null default 0,
            last_difficulty  text,
            last_seen_at     timestamptz,
            updated_at       timestamptz not null default now(),
            primary key (user_id, folder_id, topic)
        )$f$, folder_id_type);
end;
$$;

-- quizzes made from a single file (file viewer)
alter table public.quizzes add column if not exists file_id text;
alter table public.quizzes drop constraint if exists quizzes_source_check;
alter table public.quizzes add constraint quizzes_source_check
    check (source in ('quiz_page', 'tutor_chat', 'file_viewer'));

create table if not exists public.quiz_questions (
    id                uuid primary key default gen_random_uuid(),
    quiz_id           uuid not null references public.quizzes (id) on delete cascade,
    position          integer not null,
    topic             text not null,
    difficulty        text not null check (difficulty in ('easy', 'medium', 'hard')),
    question          text not null,
    options           jsonb not null,
    correct_index     integer not null,
    explanation       text not null,
    source_chunk_ids  bigint[] not null default '{}',
    selected_index    integer,
    is_correct        boolean,
    mastery_before    numeric(5,4),
    mastery_after     numeric(5,4),
    answered_at       timestamptz,
    unique (quiz_id, position)
);

create index if not exists document_chunks_folder_idx on public.document_chunks (folder_id);
create index if not exists document_chunks_fts_idx    on public.document_chunks using gin (fts);
create index if not exists document_chunks_embedding_idx
    on public.document_chunks using hnsw (embedding vector_cosine_ops);
create index if not exists topics_folder_idx          on public.topics (folder_id);
create index if not exists quizzes_user_created_idx   on public.quizzes (user_id, created_at desc);
create index if not exists quizzes_created_idx        on public.quizzes (created_at desc);
create index if not exists quiz_questions_quiz_idx    on public.quiz_questions (quiz_id);
create index if not exists topic_mastery_folder_idx   on public.topic_mastery (folder_id);

-- ---------------------------------------------------------------------
-- 4. Retrieval functions (called by the backend with the service role)
-- ---------------------------------------------------------------------
create or replace function public.match_chunks_vector(
    p_folder text, p_embedding vector(1024), p_count integer default 6
)
returns table (id bigint, file_id text, page_number integer, content text, score double precision)
language sql stable
as $$
    select c.id, c.file_id::text, c.page_number, c.content,
           1 - (c.embedding <=> p_embedding) as score
    from public.document_chunks c
    where c.folder_id::text = p_folder and c.embedding is not null
    order by c.embedding <=> p_embedding
    limit p_count;
$$;

create or replace function public.match_chunks_text(
    p_folder text, p_query text, p_count integer default 6
)
returns table (id bigint, file_id text, page_number integer, content text, score double precision)
language sql stable
as $$
    -- p_query uses web-search syntax; the backend sends "term1 or term2 or ..."
    select c.id, c.file_id::text, c.page_number, c.content,
           ts_rank_cd(c.fts, websearch_to_tsquery('english', p_query), 32)::double precision as score
    from public.document_chunks c
    where c.folder_id::text = p_folder
      and c.fts @@ websearch_to_tsquery('english', p_query)
    order by score desc
    limit p_count;
$$;

revoke all on function public.match_chunks_vector(text, vector, integer) from public, anon, authenticated;
revoke all on function public.match_chunks_text(text, text, integer)     from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 5. Row level security.
--    The Flask backend uses the service role (bypasses RLS). These policies
--    protect the tables from direct browser access with the anon key.
--    quiz_questions has NO student policy, so correct answers can only be
--    obtained through the backend after a quiz is submitted.
-- ---------------------------------------------------------------------
alter table public.profiles        enable row level security;
alter table public.document_chunks enable row level security;
alter table public.topics          enable row level security;
alter table public.quizzes         enable row level security;
alter table public.quiz_questions  enable row level security;
alter table public.topic_mastery   enable row level security;

drop policy if exists "profiles: own or admin read" on public.profiles;
create policy "profiles: own or admin read" on public.profiles
    for select using (id = auth.uid() or public.is_admin());

drop policy if exists "chunks: own read" on public.document_chunks;
create policy "chunks: own read" on public.document_chunks
    for select using (user_id = auth.uid() or public.is_admin());

drop policy if exists "topics: own read" on public.topics;
create policy "topics: own read" on public.topics
    for select using (user_id = auth.uid() or public.is_admin());

drop policy if exists "quizzes: own read" on public.quizzes;
create policy "quizzes: own read" on public.quizzes
    for select using (user_id = auth.uid() or public.is_admin());

drop policy if exists "quiz_questions: admin read" on public.quiz_questions;
create policy "quiz_questions: admin read" on public.quiz_questions
    for select using (public.is_admin());

drop policy if exists "mastery: own read" on public.topic_mastery;
create policy "mastery: own read" on public.topic_mastery
    for select using (user_id = auth.uid() or public.is_admin());

-- ---------------------------------------------------------------------
-- 6. Make yourself an admin (replace the email, then run this line):
--    update public.profiles set role = 'admin' where email = 'you@example.com';
-- ---------------------------------------------------------------------
