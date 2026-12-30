"""Thin wrapper around Google Gemini (free tier via a Google AI Studio API key).

Everything the app asks the model for goes through here, so the rest of the code never
touches the SDK directly and tests can swap in a fake.

* generate_json(): structured output that matches a JSON schema (quizzes, topics).
* tool_chat():     a chat turn where the model may call one of our functions
                   (the tutor's `create_adaptive_quiz`), with the tool loop handled here.

Free-tier quotas are small (requests per minute and per day), so every call tries the
models in GEMINI_MODEL, then GEMINI_FALLBACK_MODELS, moving on when a model is rate
limited or not available to this key.
"""
import json
import logging
from typing import Callable

from .config import settings
from .errors import ApiError

log = logging.getLogger(__name__)


def _strip_unsupported(schema):
    """Gemini's schema subset has no `additionalProperties`; our schemas use it for clarity."""
    if isinstance(schema, dict):
        return {k: _strip_unsupported(v) for k, v in schema.items() if k != "additionalProperties"}
    if isinstance(schema, list):
        return [_strip_unsupported(v) for v in schema]
    return schema


class LLM:
    def __init__(self, models: list[str] | None = None):
        self.models = models or settings.gemini_models
        self.model = self.models[0]
        self._client = None

    @property
    def client(self):
        if self._client is None:
            if not settings.gemini_api_key:
                raise ApiError("The AI service is not configured (set GEMINI_API_KEY in backend/.env)", 503)
            from google import genai
            self._client = genai.Client(api_key=settings.gemini_api_key)
        return self._client

    def _discover_models(self) -> list[str]:
        """Ask Google which text models this key can use (names change between releases),
        newest Flash models first. Used when none of the configured names exist."""
        try:
            names = []
            for m in self.client.models.list():
                name = (m.name or "").removeprefix("models/")
                actions = getattr(m, "supported_actions", None) or []
                if "flash" in name and "generateContent" in actions and not any(
                        x in name for x in ("image", "tts", "audio", "live", "embedding", "exp")):
                    names.append(name)
        except Exception:  # discovery is best effort
            log.warning("Could not list Gemini models", exc_info=True)
            return []

        def rank(n):
            import re
            v = re.search(r"(\d+(?:\.\d+)?)", n)
            return (-(float(v.group(1)) if v else 0), "lite" in n, "preview" in n, n)
        return sorted(set(names), key=rank)

    def _generate(self, contents, config):
        """Call generate_content, falling back to the next model on quota / availability errors."""
        from google.genai import errors

        last_exc = None
        tried, queue, discovered = set(), list(self.models), False
        while queue:
            model = queue.pop(0)
            if model in tried:
                continue
            tried.add(model)
            try:
                response = self.client.models.generate_content(model=model, contents=contents, config=config)
                if model != self.models[0]:
                    # remember a working model so later calls start with it
                    self.models = [model] + [m for m in self.models if m != model]
                self.model = model
                return response
            except errors.ClientError as exc:
                last_exc = exc
                if exc.code in (404, 429):  # model not available to this key / free quota used up
                    log.warning("Gemini model %s unavailable (%s), trying next", model, exc.code)
                    if not queue and not discovered:
                        discovered = True
                        queue = [m for m in self._discover_models() if m not in tried][:4]
                    continue
                if exc.code in (401, 403) or "API key" in str(exc):
                    raise ApiError("The Gemini API key is invalid (check GEMINI_API_KEY in backend/.env)",
                                   503) from exc
                log.exception("Gemini client error")
                raise ApiError(f"AI request was rejected ({exc.code}): {str(exc)[:200]}", 502) from exc
            except errors.ServerError as exc:
                last_exc = exc
                log.warning("Gemini server error on %s (%s), trying next", model, exc.code)
                continue
            except errors.APIError as exc:
                log.exception("Gemini API error")
                raise ApiError("AI service error", 502) from exc
        if getattr(last_exc, "code", None) == 429:
            raise ApiError("The free AI quota is used up for now. Wait a minute (or until tomorrow) "
                           "and try again.", 429) from last_exc
        raise ApiError("The AI service is unavailable right now, please try again", 502) from last_exc

    def ping(self) -> str:
        """Tiny request used by /api/health?ai=1."""
        from google.genai import types
        return self._text(self._generate("Reply with the single word: ready",
                                         types.GenerateContentConfig(max_output_tokens=512)))

    @staticmethod
    def _text(response) -> str:
        text = response.text
        if not text:
            reason = None
            if response.candidates:
                reason = response.candidates[0].finish_reason
            elif response.prompt_feedback:
                reason = response.prompt_feedback.block_reason
            if reason and "MAX_TOKENS" in str(reason):
                raise ApiError("The AI response was cut off, try fewer questions", 502)
            raise ApiError("The AI declined or returned an empty response, please try again", 502)
        return text

    def generate_json(self, *, system: str, prompt: str, schema: dict,
                      effort: str = "medium", max_tokens: int = 16000) -> dict:
        """Return a dict matching `schema` (Gemini structured output)."""
        from google.genai import types

        config = types.GenerateContentConfig(
            system_instruction=system,
            response_mime_type="application/json",
            response_json_schema=_strip_unsupported(schema),
            max_output_tokens=max_tokens,
            temperature=0.7 if effort != "low" else 0.4,
        )
        text = self._text(self._generate(prompt, config))
        try:
            return json.loads(text)
        except json.JSONDecodeError as exc:
            raise ApiError("The AI returned malformed JSON, please try again", 502) from exc

    def tool_chat(self, *, system: str, messages: list[dict], tools: list[dict],
                  handler: Callable[[str, dict], dict], max_tokens: int = 8000) -> str:
        """Run a chat turn. `messages` are {role: user|assistant, content: str}.
        `tools` are {name, description, parameters (JSON schema)}. When the model calls a tool,
        `handler(name, args)` runs and its dict result is sent back; returns the final text."""
        from google.genai import types

        contents = [
            types.Content(role="model" if m["role"] == "assistant" else "user",
                          parts=[types.Part.from_text(text=m["content"])])
            for m in messages
        ]
        config = types.GenerateContentConfig(
            system_instruction=system,
            max_output_tokens=max_tokens,
            tools=[types.Tool(function_declarations=[
                types.FunctionDeclaration(name=t["name"], description=t["description"],
                                          parameters_json_schema=_strip_unsupported(t["parameters"]))
                for t in tools])],
            automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
        )
        for _ in range(3):  # at most a couple of tool rounds
            response = self._generate(contents, config)
            calls = response.function_calls or []
            if not calls:
                return self._text(response)
            # keep the model's turn as-is (it carries thought signatures Gemini needs back)
            contents.append(response.candidates[0].content)
            parts = []
            for call in calls:
                try:
                    result = handler(call.name, dict(call.args or {}))
                except ApiError as exc:
                    result = {"error": exc.message}
                parts.append(types.Part.from_function_response(name=call.name, response=result))
            contents.append(types.Content(role="user", parts=parts))
        return self._text(response)


llm = LLM()
