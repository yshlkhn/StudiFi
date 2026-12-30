"""The Gemini wrapper, with the network call replaced by a scripted fake client."""
import json
from types import SimpleNamespace as NS

import pytest
from google.genai import errors, types

from studifi_api.errors import ApiError
from studifi_api.llm import LLM, _strip_unsupported


def text_response(text):
    return types.GenerateContentResponse(candidates=[types.Candidate(
        content=types.Content(role="model", parts=[types.Part.from_text(text=text)]))])


def call_response(name, args):
    return types.GenerateContentResponse(candidates=[types.Candidate(content=types.Content(
        role="model", parts=[types.Part(function_call=types.FunctionCall(name=name, args=args))]))])


class ScriptedClient:
    def __init__(self, script):
        self.script = list(script)
        self.calls = []
        self.models = NS(generate_content=self.generate_content)

    def generate_content(self, *, model, contents, config):
        self.calls.append((model, contents, config))
        item = self.script.pop(0)
        if isinstance(item, Exception):
            raise item
        return item


def make(script, models=("main-model", "backup-model")):
    llm = LLM(list(models))
    llm._client = ScriptedClient(script)
    return llm


def test_generate_json_uses_schema_and_parses():
    llm = make([text_response(json.dumps({"title": "T", "questions": []}))])
    schema = {"type": "object", "properties": {"title": {"type": "string"}}, "additionalProperties": False}
    assert llm.generate_json(system="s", prompt="p", schema=schema) == {"title": "T", "questions": []}
    _, _, config = llm._client.calls[0]
    assert config.response_mime_type == "application/json"
    assert "additionalProperties" not in json.dumps(config.response_json_schema)


def test_falls_back_to_next_model_when_rate_limited():
    llm = make([errors.ClientError(429, {"error": {"message": "quota"}}), text_response('{"ok": true}')])
    assert llm.generate_json(system="s", prompt="p", schema={"type": "object"}) == {"ok": True}
    assert [c[0] for c in llm._client.calls] == ["main-model", "backup-model"]
    assert llm.model == "backup-model"


def test_all_models_rate_limited_gives_friendly_error():
    llm = make([errors.ClientError(429, {}), errors.ClientError(429, {})])
    with pytest.raises(ApiError) as exc:
        llm.generate_json(system="s", prompt="p", schema={"type": "object"})
    assert exc.value.status == 429 and "free AI quota" in exc.value.message


def test_tool_chat_runs_tool_and_returns_final_text():
    llm = make([call_response("create_adaptive_quiz", {"num_questions": 4, "focus_topic": "Hash tables"}),
                text_response("Your quiz is ready!")])
    seen = []
    reply = llm.tool_chat(
        system="s", messages=[{"role": "user", "content": "hi"}, {"role": "assistant", "content": "hello"},
                              {"role": "user", "content": "quiz me"}],
        tools=[{"name": "create_adaptive_quiz", "description": "d",
                "parameters": {"type": "object", "properties": {}, "additionalProperties": False}}],
        handler=lambda name, args: seen.append((name, args)) or {"id": "q1"})
    assert reply == "Your quiz is ready!"
    assert seen == [("create_adaptive_quiz", {"num_questions": 4, "focus_topic": "Hash tables"})]
    second_contents = llm._client.calls[1][1]
    assert [c.role for c in second_contents] == ["user", "model", "user", "model", "user"]
    assert second_contents[-1].parts[0].function_response.response == {"id": "q1"}


def test_strip_unsupported_is_recursive():
    s = {"type": "object", "additionalProperties": False,
         "properties": {"a": {"type": "array", "items": {"type": "object", "additionalProperties": False}}}}
    assert "additionalProperties" not in json.dumps(_strip_unsupported(s))


def test_unknown_model_names_fall_back_to_discovered_models():
    llm = make([errors.ClientError(404, {}), errors.ClientError(404, {}), text_response('{"ok": true}')])
    listed = [NS(name="models/gemini-2.5-flash", supported_actions=["generateContent"]),
              NS(name="models/gemini-9.1-flash-image", supported_actions=["generateContent"]),
              NS(name="models/gemini-embedding-001", supported_actions=["embedContent"])]
    llm._client.models.list = lambda: listed
    assert llm.generate_json(system="s", prompt="p", schema={"type": "object"}) == {"ok": True}
    assert [c[0] for c in llm._client.calls] == ["main-model", "backup-model", "gemini-2.5-flash"]
    assert llm.models[0] == "gemini-2.5-flash"  # later calls start with the working model
