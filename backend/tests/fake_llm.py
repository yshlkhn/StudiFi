"""A deterministic stand-in for Gemini so the full pipeline can be tested offline."""
import re


class FakeLLM:
    model = "fake-gemini"

    def __init__(self):
        self.prompts = []

    def generate_json(self, *, system, prompt, schema, effort="medium", max_tokens=16000):
        self.prompts.append(prompt)
        if "key_terms" in schema["properties"]:
            pages = sorted({int(p) for p in re.findall(r'page="(\d+)"', prompt)})
            return {"title": "Summary", "overview": "Covers BSTs, scheduling and hashing.",
                    "sections": [{"heading": "Binary search trees", "points": ["Left keys are smaller."],
                                  "pages": pages[:1]}],
                    "key_terms": [{"term": "Load factor", "definition": "Entries per bucket."}],
                    "review_questions": ["What is round robin?"]}
        if "topics" in schema["properties"]:
            return {"topics": [
                {"name": "Binary search trees", "summary": "BST insertion search ordering property nodes"},
                {"name": "CPU scheduling", "summary": "round robin scheduling quantum process scheduler"},
                {"name": "Hash tables", "summary": "hashing collisions chaining load factor"},
            ]}
        questions = []
        for topic, n, diff in re.findall(r"^- (.+?): (\d+) question\(s\), (\w+)$", prompt, re.M):
            block = prompt.split(f'<topic name="{topic}"', 1)[1].split("</topic>", 1)[0]
            ids = [int(i) for i in re.findall(r"^\[(\d+)\]", block, re.M)]
            for i in range(int(n)):
                questions.append({
                    "topic": topic, "difficulty": diff,
                    "question": f"{topic} question {i + 1} ({diff})?",
                    "options": ["A", "B", "C", "D"], "correct_index": 1,
                    "explanation": "B is right.", "source_ids": ids[:2] + [999999],
                })
        return {"title": "Adaptive practice", "questions": questions}

    def tool_chat(self, *, system, messages, tools, handler, max_tokens=8000):
        last = messages[-1]["content"]
        if "quiz me" in last.lower():
            result = handler("create_adaptive_quiz", {"num_questions": 4, "focus_topic": "hash tables"})
            assert "id" in result
            return "Your quiz is ready!"
        ids = re.findall(r"^\[(\d+)\]", last, re.M)
        return f"A BST keeps smaller keys on the left [{ids[0]}]."
