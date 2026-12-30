"""Saved tutor conversations: one thread per student per course folder (file_id is null)
and one thread per student per document."""
import json

from .. import db

HISTORY_LIMIT = 200  # most recent messages returned to the browser


def list_messages(user_id: str, folder_id: str, file_id: str | None = None,
                  limit: int = HISTORY_LIMIT) -> list[dict]:
    """Newest `limit` messages of one thread, oldest first."""
    if file_id:
        return db.fetch_all(
            """select * from (
                   select id, role, content, quiz, sources, created_at from chat_messages
                   where user_id = %s and file_id::text = %s order by id desc limit %s
               ) t order by id""", (user_id, str(file_id), limit))
    return db.fetch_all(
        """select * from (
               select id, role, content, quiz, sources, created_at from chat_messages
               where user_id = %s and folder_id::text = %s and file_id is null
               order by id desc limit %s
           ) t order by id""", (user_id, str(folder_id), limit))


def save_exchange(user_id: str, folder_id: str, file_id: str | None, user_text: str,
                  reply: str, quiz: dict | None, sources: list[dict]) -> None:
    """Store the student's message and the AI reply together (one transaction)."""
    with db.tx() as cur:
        cur.execute(
            """insert into chat_messages (user_id, folder_id, file_id, role, content)
               values (%s, %s, %s, 'user', %s)""",
            (user_id, folder_id, file_id, user_text))
        cur.execute(
            """insert into chat_messages (user_id, folder_id, file_id, role, content, quiz, sources)
               values (%s, %s, %s, 'assistant', %s, %s::jsonb, %s::jsonb)""",
            (user_id, folder_id, file_id, reply,
             json.dumps(quiz) if quiz else None,
             json.dumps(sources) if sources else None))