from datetime import datetime, timedelta, timezone

from studifi_api.adaptive import engine
from studifi_api.adaptive.engine import MasteryState


def test_correct_hard_answer_raises_mastery_more_than_easy():
    s = MasteryState(mastery=0.5, attempts=3)
    hard = engine.update_mastery(s, True, "hard")
    easy = engine.update_mastery(s, True, "easy")
    assert hard.mastery > easy.mastery > s.mastery


def test_missing_easy_question_hurts_more_than_missing_hard():
    s = MasteryState(mastery=0.5, attempts=3)
    easy = engine.update_mastery(s, False, "easy")
    hard = engine.update_mastery(s, False, "hard")
    assert easy.mastery < hard.mastery < s.mastery


def test_mastery_stays_in_bounds_and_tracks_streaks():
    s = MasteryState()
    for _ in range(40):
        s = engine.update_mastery(s, True, "hard")
    assert s.mastery <= engine.MAX_M and s.streak == 40 and s.correct == 40
    s = engine.update_mastery(s, False, "easy")
    assert s.streak == -1


def test_difficulty_follows_mastery():
    assert engine.difficulty_for(MasteryState(mastery=0.2, attempts=5), False) == "easy"
    assert engine.difficulty_for(MasteryState(mastery=0.6, attempts=5), False) == "medium"
    assert engine.difficulty_for(MasteryState(mastery=0.9, attempts=5), False) == "hard"
    # on a streak -> stretch, after misses -> step back
    assert engine.difficulty_for(MasteryState(mastery=0.6, attempts=5, streak=3), False) == "hard"
    assert engine.difficulty_for(MasteryState(mastery=0.6, attempts=5), True) == "easy"


def test_plan_focuses_on_weak_topics_and_sums_to_n():
    now = datetime.now(timezone.utc)
    mastery = {
        "Strong": MasteryState(mastery=0.92, attempts=10, last_seen_at=now),
        "Weak": MasteryState(mastery=0.15, attempts=6, last_seen_at=now),
        "Middle": MasteryState(mastery=0.55, attempts=6, last_seen_at=now),
    }
    plan = engine.plan_quiz(["Strong", "Weak", "Middle", "Unseen"], mastery, {"Weak": ["q"]}, 8, now)
    counts = {p.topic: p.count for p in plan}
    assert sum(counts.values()) == 8
    assert counts["Weak"] >= counts.get("Middle", 0) >= counts.get("Strong", 0)
    assert "Unseen" in counts
    assert next(p for p in plan if p.topic == "Weak").difficulty == "easy"


def test_mastered_topic_comes_back_for_spaced_review():
    now = datetime.now(timezone.utc)
    fresh = MasteryState(mastery=0.9, attempts=10, last_seen_at=now)
    old = MasteryState(mastery=0.9, attempts=10, last_seen_at=now - timedelta(days=30))
    assert engine.topic_priority(old, False, now)[0] > engine.topic_priority(fresh, False, now)[0]


def test_small_quiz_on_many_topics():
    plan = engine.plan_quiz([f"T{i}" for i in range(10)], {}, {}, 3)
    assert sum(p.count for p in plan) == 3
