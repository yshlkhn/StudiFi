"""The adaptive learner model.

Pure functions only (no database, no LLM) so the behaviour is easy to test and to
explain in the FYP report.

1. Mastery model (Elo / IRT style)
   Each student has a mastery value m in [0, 1] for every topic of a folder.
   Each question has a difficulty b (easy 0.30, medium 0.55, hard 0.80).
   The chance the student answers correctly is predicted with a logistic curve:

        p = 1 / (1 + exp(-K * (m - b)))          K = 6

   After the answer, mastery moves toward the evidence:

        m' = m + lr * (outcome - p)              outcome = 1 if correct else 0

   So a correct answer to a hard question raises mastery a lot, a correct answer to
   an easy one only a little, and missing an easy question lowers it the most.
   The learning rate lr shrinks as attempts grow, so early quizzes move the estimate
   quickly and later ones fine-tune it.

2. Quiz planner
   Every topic gets a priority:
        unseen topic      -> 1.0 (we need evidence about it)
        seen topic        -> 0.70 * (1 - m)                 weakness
                           + 0.20 * review_due              spaced repetition
                           + 0.15 if missed last time       remediation
   The quiz focuses on the highest-priority topics, gives more questions to weaker
   ones, and picks each topic's difficulty from its mastery so the student is
   always working just above their current level.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from datetime import datetime, timezone

DIFFICULTY_B = {"easy": 0.30, "medium": 0.55, "hard": 0.80}
LEVELS = ["easy", "medium", "hard"]
K = 6.0
INITIAL_MASTERY = 0.35
MIN_M, MAX_M = 0.02, 0.98


@dataclass
class MasteryState:
    mastery: float = INITIAL_MASTERY
    attempts: int = 0
    correct: int = 0
    streak: int = 0           # >0 consecutive correct, <0 consecutive wrong
    last_difficulty: str | None = None
    last_seen_at: datetime | None = None


@dataclass
class PlanItem:
    topic: str
    count: int
    difficulty: str
    priority: float
    reason: str
    mastery: float
    missed_questions: list[str] = field(default_factory=list)


def expected_correct(mastery: float, difficulty: str) -> float:
    return 1.0 / (1.0 + math.exp(-K * (mastery - DIFFICULTY_B[difficulty])))


def learning_rate(attempts: int) -> float:
    return max(0.08, 0.35 / math.sqrt(1 + attempts / 3))


def update_mastery(state: MasteryState, correct: bool, difficulty: str,
                   now: datetime | None = None) -> MasteryState:
    p = expected_correct(state.mastery, difficulty)
    outcome = 1.0 if correct else 0.0
    new_m = state.mastery + learning_rate(state.attempts) * (outcome - p)
    new_m = min(MAX_M, max(MIN_M, new_m))
    if correct:
        streak = state.streak + 1 if state.streak > 0 else 1
    else:
        streak = state.streak - 1 if state.streak < 0 else -1
    return MasteryState(
        mastery=round(new_m, 4),
        attempts=state.attempts + 1,
        correct=state.correct + (1 if correct else 0),
        streak=streak,
        last_difficulty=difficulty,
        last_seen_at=now or datetime.now(timezone.utc),
    )


def mastery_label(m: float) -> str:
    if m < 0.45:
        return "Needs work"
    if m < 0.75:
        return "Developing"
    return "Mastered"


def difficulty_for(state: MasteryState | None, missed_recently: bool) -> str:
    if state is None or state.attempts == 0:
        return "easy" if missed_recently else "medium"
    m = state.mastery
    level = 0 if m < 0.45 else 1 if m < 0.75 else 2
    if state.streak >= 3:
        level += 1                       # on a roll: stretch them
    if state.streak <= -2 or missed_recently:
        level -= 1                       # struggling: rebuild confidence
    return LEVELS[max(0, min(2, level))]


def review_due(state: MasteryState, now: datetime) -> float:
    """0..1, how overdue a topic is for review. Stronger topics wait longer (1 to 11 days)."""
    if state.last_seen_at is None:
        return 1.0
    interval_days = 1 + 10 * state.mastery ** 2
    days = (now - state.last_seen_at).total_seconds() / 86400
    return max(0.0, min(1.0, days / interval_days))


def topic_priority(state: MasteryState | None, missed: bool, now: datetime) -> tuple[float, str]:
    if state is None or state.attempts == 0:
        return 1.0, "New topic: checking what you already know"
    weakness = 1.0 - state.mastery
    due = review_due(state, now)
    score = 0.70 * weakness + 0.20 * due + (0.15 if missed else 0.0)
    if missed:
        reason = "You missed questions on this last time"
    elif state.mastery < 0.45:
        reason = "Weak topic: extra practice"
    elif state.mastery < 0.75:
        reason = "Developing: keep building"
    elif due >= 1.0:
        reason = "Mastered earlier: due for spaced review"
    else:
        reason = "Mastered: challenge question"
    return round(score, 4), reason


def plan_quiz(topics: list[str], mastery: dict[str, MasteryState],
              recent_misses: dict[str, list[str]], num_questions: int,
              now: datetime | None = None) -> list[PlanItem]:
    """Decide which topics to test, how many questions each, and at what difficulty."""
    if not topics:
        return []
    now = now or datetime.now(timezone.utc)

    scored = []
    for t in topics:
        state = mastery.get(t)
        missed = bool(recent_misses.get(t))
        prio, reason = topic_priority(state, missed, now)
        scored.append((prio, t, reason, state, missed))
    scored.sort(key=lambda x: (-x[0], x[1]))

    focus = min(len(topics), num_questions, max(2, round(num_questions / 2)))
    chosen = scored[:focus]

    # Largest-remainder apportionment of questions by priority, at least 1 each,
    # at most 40% of the quiz on a single topic (when there are enough topics).
    cap = max(1, math.ceil(num_questions * 0.4)) if focus >= 3 else num_questions
    weights = [max(p, 0.05) for p, *_ in chosen]
    total_w = sum(weights)
    raw = [w / total_w * num_questions for w in weights]
    counts = [max(1, min(cap, int(r))) for r in raw]
    order = sorted(range(len(chosen)), key=lambda i: raw[i] - int(raw[i]), reverse=True)
    while sum(counts) < num_questions:
        progressed = False
        for i in order:
            if sum(counts) >= num_questions:
                break
            if counts[i] < cap:
                counts[i] += 1
                progressed = True
        if not progressed:
            cap += 1
    while sum(counts) > num_questions:
        i = max(range(len(counts)), key=lambda j: (counts[j], -weights[j]))
        counts[i] -= 1

    plan = []
    for (prio, t, reason, state, missed), count in zip(chosen, counts):
        if count <= 0:
            continue
        plan.append(PlanItem(
            topic=t, count=count, difficulty=difficulty_for(state, missed), priority=prio,
            reason=reason, mastery=state.mastery if state else INITIAL_MASTERY,
            missed_questions=recent_misses.get(t, [])[:3],
        ))
    return plan


def summarize_plan(plan: list[PlanItem], last_percent: float | None) -> str:
    if not plan:
        return ""
    weak = [p.topic for p in plan if p.mastery < 0.45 and p.reason != "New topic: checking what you already know"]
    new = [p.topic for p in plan if p.reason.startswith("New topic")]
    parts = []
    if last_percent is not None:
        parts.append(f"Your last quiz score was {last_percent:.0f}%.")
    if weak:
        parts.append("This quiz focuses on " + ", ".join(weak[:3]) + " where your mastery is lowest.")
    if new:
        parts.append("It also checks new topics: " + ", ".join(new[:3]) + ".")
    if not weak and not new:
        parts.append("You're doing well, so questions are harder and include spaced review.")
    return " ".join(parts)
