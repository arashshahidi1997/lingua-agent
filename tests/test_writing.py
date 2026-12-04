"""German B1 Schreiben: tasks, submissions, self review, signal, recommendation and grounded feedback."""

from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from lingua_agent.ai.codex_provider import CodexProvider, strict_json_schema
from lingua_agent.api.main import build_app
from lingua_agent.config import Settings
from lingua_agent.course import store, writing, writing_feedback

ROOT = "/api/courses/de-en-b1"
W = f"{ROOT}/writing"
GUEST = {"Tailscale-User-Login": "guest@example.test"}
MET = {c: "met" for c in writing.CRITERIA}
TEXT = ("Sehr geehrte Frau Hoffmann,\n\nich kann am Donnerstag nicht zu Hause sein, weil ich habe einen "
        "Arzttermin. Tut mir leid. Kannst du am Freitag kommen?\n\nViele Grüße\nAlex")


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("LINGUA_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("LINGUA_AI_PROVIDER", "mock")
    monkeypatch.setenv("LINGUA_FEEDBACK_PROVIDER", "")
    monkeypatch.setenv("LINGUA_OWNER_LOGINS", "")
    with TestClient(build_app(Settings.load(cwd=tmp_path))) as test_client:
        yield test_client


def _submit(client, task_id="schreiben-vermieterin", text=TEXT, **extra):
    body = {"id": str(uuid4()), "version": 1, "text": text, "elapsed_seconds": 600, **extra}
    response = client.post(f"{W}/{task_id}/submit", json=body)
    assert response.status_code == 200, response.text
    return response.json()


def test_six_original_tasks_two_per_type_pending_review(client):
    course = store.get_course(client.app.state.settings, "de-en-b1")
    assert course is not None
    by_type = {}
    for task in course.writing:
        by_type.setdefault(task.type, []).append(task)
        assert task.review == "pending"
        assert len(task.points) >= 3
    assert {t: len(v) for t, v in by_type.items()} == {"informal-email": 2, "forum": 2, "formal-email": 2}
    assert sum(t.probe for t in course.writing) == 1
    view = client.get(f"{W}/schreiben-umzug").json()
    assert view["answer"] is None  # model answer hidden until the first submission
    assert (view["words"], view["minutes"]) == (80, 20)
    assert len(view["checklist"]) == 3 + len(writing.GENERAL_CHECKLIST["informal-email"])
    assert client.get(f"{W}/schreiben-umzug?review=true").json()["answer"]["text"].startswith("Liebe Lena")


def test_word_count():
    assert writing.count_words("Hallo Lena, wie geht's? E-Mail-Adresse: 3 Wörter.") == 7


def test_guests_see_only_approved_tasks(client):
    assert client.get(f"{W}/schreiben-umzug", headers=GUEST).status_code == 404
    assert client.put(f"{W}/schreiben-umzug/status", json={"version": 1, "review": "approved"},
                      headers=GUEST).status_code == 403
    assert client.put(f"{W}/schreiben-umzug/status", json={"version": 1, "review": "approved"}).status_code == 204
    assert client.get(f"{W}/schreiben-umzug", headers=GUEST).status_code == 200
    kinds = [a["kind"] for a in client.get(ROOT, headers=GUEST).json()["exam"]["activities"]]
    assert kinds.count("writing") == 1


def test_submit_is_idempotent_and_reveals_model_answer(client):
    body = {"id": str(uuid4()), "version": 1, "text": TEXT, "elapsed_seconds": 600}
    first = client.post(f"{W}/schreiben-vermieterin/submit", json=body).json()
    again = client.post(f"{W}/schreiben-vermieterin/submit", json=body).json()
    assert first["attempt"]["id"] == again["attempt"]["id"]
    assert first["attempt"]["words"] == writing.count_words(TEXT)
    assert first["answer"]["text"].startswith("Sehr geehrte Frau Hoffmann")
    view = client.get(f"{W}/schreiben-vermieterin").json()
    assert len(view["attempts"]) == 1 and view["answer"] is not None
    assert client.post(f"{W}/schreiben-vermieterin/submit",
                       json={**body, "id": str(uuid4()), "text": "   "}).status_code == 422
    assert client.post(f"{W}/schreiben-vermieterin/submit",
                       json={**body, "id": str(uuid4()), "revision_of": str(uuid4())}).status_code == 422


def test_self_review_drives_the_writing_signal(client):
    def signal():
        return next(s for s in client.get(ROOT).json()["exam"]["signals"] if s["skill"] == "writing")

    assert signal()["status"] == "unassessed"
    a = _submit(client)["attempt"]
    url = f"{W}/schreiben-vermieterin/attempts/{a['id']}/self-review"
    assert client.put(url, json={"checklist": [0], "ratings": {"task": "met"}}).status_code == 422
    assert client.put(url, json={"checklist": [99], "ratings": MET}).status_code == 422
    weak = {**MET, "register": "not yet"}
    assert client.put(url, json={"checklist": [0, 1], "ratings": weak}).status_code == 200
    assert signal()["status"] == "needs practice" and "register" in signal()["reason"]
    assert client.put(url, json={"checklist": [], "ratings": MET}).status_code == 200
    assert signal()["status"] == "unassessed"  # one good task: confirm on another
    # A revision of the same task is practice, not independent evidence.
    rev = _submit(client, revision_of=a["id"])["attempt"]
    client.put(f"{W}/schreiben-vermieterin/attempts/{rev['id']}/self-review", json={"checklist": [], "ratings": MET})
    assert signal()["status"] == "unassessed"
    other = _submit(client, "schreiben-kurs")["attempt"]
    client.put(f"{W}/schreiben-kurs/attempts/{other['id']}/self-review", json={"checklist": [], "ratings": MET})
    assert signal()["status"] == "consistent"
    assert "self-assessed" in signal()["label"]


def test_today_recommends_writing_probe_after_placement_then_alternates(client):
    def rec():
        return client.get(ROOT).json()["exam"]["recommendation"]

    assert rec()["activity_id"] == "placement"
    placement = client.get(f"{ROOT}/exam/placement?review=true").json()
    answers = {k: v["answer"] for k, v in placement["keys"].items()}
    body = {"id": str(uuid4()), "version": placement["version"], "elapsed_seconds": 60, "answers": answers}
    assert client.post(f"{ROOT}/exam/placement/submit", json=body).status_code == 200
    assert rec() == {**rec(), "activity_id": "schreiben-vermieterin", "kind": "writing"}
    assert "Placement, part 2" in rec()["reason"]
    _submit(client)
    assert rec()["kind"] == "exam"  # last activity was writing: back to reading
    lesen = client.get(f"{ROOT}/exam/lesen-1").json()
    body = {"id": str(uuid4()), "version": lesen["version"], "elapsed_seconds": 60, "answers": {}}
    assert client.post(f"{ROOT}/exam/lesen-1/submit", json=body).status_code == 200
    nxt = rec()
    assert nxt["kind"] == "writing" and nxt["activity_id"] == "schreiben-umzug"  # an untried task type
    assert "not tried yet" in nxt["reason"]
    assert client.get(ROOT).json()["exam"]["sessions_done"] == 3  # placement, a writing task, lesen-1


def test_no_feedback_model_means_503_and_self_review(client):
    a = _submit(client)["attempt"]
    assert client.get(f"{W}/schreiben-vermieterin").json()["feedback_available"] is False
    response = client.post(f"{W}/schreiben-vermieterin/attempts/{a['id']}/feedback")
    assert response.status_code == 503


def _draft(**overrides):
    data = {
        "summary": "Clear reason; keep Sie throughout.",
        "points": [{"point": "x", "covered": "yes", "quote": "weil ich habe einen Arzttermin"},
                   {"point": "y", "covered": "no", "quote": "invented words"}],
        "criteria": [{"criterion": c, "rating": "partly", "comment": "ok"} for c in writing.CRITERIA],
        "corrections": [
            {"quote": "weil ich habe einen Arzttermin", "issue": "verb position",
             "suggestion": "weil ich einen Arzttermin habe", "explanation": "verb last after weil"},
            {"quote": "Kannst du am Freitag kommen?", "issue": "register",
             "suggestion": "Könnten Sie am Freitag kommen?", "explanation": "Sie"},
            {"quote": "Ich habe keine Zeit gehabt", "issue": "invented", "suggestion": "x", "explanation": "x"},
        ],
    }
    data.update(overrides)
    return writing.FeedbackDraft.model_validate(data)


def test_grounding_drops_corrections_that_do_not_quote_the_text():
    course = store.get_course(Settings.load(), "de-en-b1")
    task = next(t for t in course.writing if t.id == "schreiben-vermieterin")
    grounded, dropped = writing_feedback.ground(_draft(), task, TEXT)
    assert dropped == 1
    assert [c.quote for c in grounded.corrections] == ["weil ich habe einen Arzttermin",
                                                        "Kannst du am Freitag kommen?"]
    assert grounded.points[1].quote == ""
    with pytest.raises(Exception):
        writing_feedback.ground(_draft(criteria=[]), task, TEXT)


class FakeProvider:
    def __init__(self, result=None, error=None):
        self.result, self.error, self.calls = result, error, 0

    def generate_structured(self, prompt, schema, context=None):
        self.calls += 1
        assert "<learner_text>" in prompt and "weil ich habe" in prompt
        if self.error:
            raise self.error
        return self.result


def test_feedback_is_codex_for_the_owner_only_then_the_rubric(client, monkeypatch):
    settings = client.app.state.settings
    codex = FakeProvider(result=_draft())
    monkeypatch.setattr(writing_feedback, "_codex", lambda s: codex)
    monkeypatch.setattr("lingua_agent.ai.codex_provider.available", lambda s: True)
    from dataclasses import replace
    # A real local model is configured, but it is no longer a feedback fallback.
    client.app.state.settings = replace(settings, feedback_provider="codex", ai_provider="openai")
    assert [n for n, _ in writing_feedback.chain(client.app.state.settings, owner=True)] == ["codex"]
    assert writing_feedback.chain(client.app.state.settings, owner=False) == []

    a = _submit(client)["attempt"]
    out = client.post(f"{W}/schreiben-vermieterin/attempts/{a['id']}/feedback").json()
    assert out["feedback"]["provider"] == "codex" and out["feedback"]["dropped"] == 1
    # Cached on the attempt: a second request makes no model call.
    client.post(f"{W}/schreiben-vermieterin/attempts/{a['id']}/feedback")
    assert codex.calls == 1

    # Codex failing means the rubric: 503, nothing stored.
    codex.error = RuntimeError("timed out")
    b = _submit(client)["attempt"]
    assert client.post(f"{W}/schreiben-vermieterin/attempts/{b['id']}/feedback").status_code == 503
    assert client.get(f"{W}/schreiben-vermieterin").json()["attempts"][0]["feedback"] is None

    # Guests never reach Codex: no feedback button, 503 and no model call.
    client.put(f"{W}/schreiben-vermieterin/status", json={"version": 1, "review": "approved"})
    assert client.get(f"{W}/schreiben-vermieterin", headers=GUEST).json()["feedback_available"] is False
    body = {"id": str(uuid4()), "version": 1, "text": TEXT, "elapsed_seconds": 5}
    g = client.post(f"{W}/schreiben-vermieterin/submit", json=body, headers=GUEST).json()["attempt"]
    calls = codex.calls
    assert client.post(f"{W}/schreiben-vermieterin/attempts/{g['id']}/feedback", headers=GUEST).status_code == 503
    assert codex.calls == calls

    # Without the setting, the owner has no feedback model either.
    client.app.state.settings = replace(settings, feedback_provider="", ai_provider="openai")
    assert writing_feedback.chain(client.app.state.settings, owner=True) == []


def test_strict_schema_and_codex_guards(tmp_path, monkeypatch):
    schema = strict_json_schema(writing.FeedbackDraft)

    def objects(node):
        if isinstance(node, dict):
            if node.get("type") == "object" and "properties" in node:
                yield node
            for v in node.values():
                yield from objects(v)
        elif isinstance(node, list):
            for v in node:
                yield from objects(v)

    for obj in objects(schema):
        assert obj["additionalProperties"] is False and set(obj["required"]) == set(obj["properties"])

    fake = tmp_path / "codex"
    fake.write_text("#!/bin/sh\nexit 0\n")
    fake.chmod(0o755)
    monkeypatch.setenv("LINGUA_CODEX_BIN", str(fake))
    provider = CodexProvider(Settings.load(cwd=tmp_path))
    cmd = provider._command(tmp_path, tmp_path / "s.json", tmp_path / "o.txt")
    joined = " ".join(cmd)
    for flag in ("--ignore-user-config", "--ephemeral", "-s read-only", 'approval_policy="never"',
                 'web_search="disabled"', "--disable apps", "--disable plugins", "--disable browser_use",
                 "--disable computer_use", "--disable image_generation", "--output-schema"):
        assert flag in joined
    assert "dangerously" not in joined and "--trust" not in joined
