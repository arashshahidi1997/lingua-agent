"""Official mock exam results (MOCK): store, edit, delete, verdicts, per-learner data."""

from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from lingua_agent.api.main import build_app

GUEST = {"Tailscale-User-Login": "guest@example.test"}
Q = "?target=de"


@pytest.fixture
def client(tmp_settings, monkeypatch):
    monkeypatch.setenv("LINGUA_OWNER_LOGINS", "")
    with TestClient(build_app(tmp_settings)) as c:
        yield c


def _goethe(lesen=80, hoeren=75, schreiben=72, sprechen=90, **kw):
    mods = [{"module": m, "points": p, "max": 100}
            for m, p in (("lesen", lesen), ("hoeren", hoeren), ("schreiben", schreiben), ("sprechen", sprechen))
            if p is not None]
    return {"kind": "goethe-modellsatz", "taken_on": date.today().isoformat(), "modules": mods, "timed": True, **kw}


def test_log_edit_delete(client):
    r = client.post(f"/api/stats/mocks{Q}", json=_goethe(note="  kitchen table  "))
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["title"] == "Goethe B1 Modellsatz Erwachsene" and out["format"] == "goethe"
    assert out["note"] == "kitchen table" and out["timed"]
    assert out["verdict"]["level"] == "ready" and out["verdict"]["headline"] == "Ready to book"
    assert "modular" in out["verdict"]["pass_rule"]
    mid = out["id"]

    r = client.put(f"/api/stats/mocks/{mid}{Q}", json=_goethe(hoeren=64))
    assert r.json()["verdict"]["level"] == "book-later" and r.json()["verdict"]["weak"] == ["Hören"]
    listed = client.get(f"/api/stats/mocks{Q}").json()
    assert [m["id"] for m in listed["results"]] == [mid]
    assert listed["formats"]["telc"][1]["module"] == "sprachbausteine"
    assert {k["kind"] for k in listed["kinds"]} >= {"goethe-uebungssatz", "telc-uebungstest-1", "other"}

    assert client.delete(f"/api/stats/mocks/{mid}{Q}").json() == {"ok": True}
    assert client.get(f"/api/stats/mocks{Q}").json()["results"] == []
    assert client.delete(f"/api/stats/mocks/{mid}{Q}").status_code == 404
    assert client.put(f"/api/stats/mocks/{mid}{Q}", json=_goethe()).status_code == 404


def test_verdict_rules(client):
    def verdict(**kw):
        return client.post(f"/api/stats/mocks{Q}", json=_goethe(**kw)).json()["verdict"]

    assert verdict(lesen=70, hoeren=70, schreiben=70, sprechen=70)["level"] == "ready"
    v = verdict(schreiben=69)
    assert v["level"] == "book-later" and "4–6 weeks" in v["headline"] and v["weak"] == ["Schreiben"]
    v = verdict(schreiben=55, hoeren=65)
    assert v["level"] == "train" and v["weak"] == ["Schreiben"] and "Two weeks on Schreiben" in v["headline"]
    assert "would have passed Lesen, Hören and Sprechen" in v["pass_rule"]
    v = verdict(sprechen=None)
    assert v["missing"] == ["Sprechen"] and v["level"] == "ready" and "Not logged: Sprechen" in v["detail"]
    assert v["headline"] == "Ready to book Lesen, Hören and Schreiben"


def test_telc_written_and_oral_rule(client):
    mods = [{"module": "lesen", "points": 50, "max": 75}, {"module": "sprachbausteine", "points": 15, "max": 30},
            {"module": "hoeren", "points": 50, "max": 75}, {"module": "schreiben", "points": 30, "max": 45},
            {"module": "sprechen", "points": 60, "max": 75}]
    body = {"kind": "telc-uebungstest-1", "taken_on": "2026-12-01", "modules": mods}
    out = client.post(f"/api/stats/mocks{Q}", json=body).json()
    assert [r["module"] for r in out["results"]] == ["lesen", "sprachbausteine", "hoeren", "schreiben", "sprechen"]
    sb = out["results"][1]
    assert sb["skill"] == "grammatik" and sb["band"] == "weak"
    # Sprachbausteine at 50% gives "train", but the written part passes as a whole (145/225 = 64%).
    assert out["verdict"]["level"] == "train"
    assert "written 145/225 (64%, pass)" in out["verdict"]["pass_rule"]
    assert "oral 60/75 (80%, pass)" in out["verdict"]["pass_rule"]


def test_other_needs_name_and_format(client):
    base = {"kind": "other", "taken_on": "2026-12-01", "modules": [{"module": "lesen", "points": 40, "max": 60}]}
    assert client.post(f"/api/stats/mocks{Q}", json=base).status_code == 422
    assert client.post(f"/api/stats/mocks{Q}", json={**base, "name": "Book mock 2"}).status_code == 422
    out = client.post(f"/api/stats/mocks{Q}", json={**base, "name": "Book mock 2", "format": "goethe"}).json()
    assert out["title"] == "Book mock 2" and out["results"][0]["share"] == pytest.approx(2 / 3)


@pytest.mark.parametrize("modules", [
    [{"module": "lesen", "points": 101, "max": 100}],                     # above the maximum
    [{"module": "sprachbausteine", "points": 20, "max": 30}],             # not a Goethe module
    [{"module": "lesen", "points": 1, "max": 100}, {"module": "lesen", "points": 2, "max": 100}],
    [],
])
def test_rejects_bad_scores(client, modules):
    body = {"kind": "goethe-uebungssatz", "taken_on": "2026-12-01", "modules": modules}
    assert client.post(f"/api/stats/mocks{Q}", json=body).status_code == 422


def test_rejects_future_date_and_bad_language(client):
    body = _goethe(taken_on=(date.today() + timedelta(days=5)).isoformat())
    assert client.post(f"/api/stats/mocks{Q}", json=body).status_code == 422
    assert client.get("/api/stats/mocks?target=../x").status_code == 422


def test_guests_keep_their_own_results(client):
    client.post(f"/api/stats/mocks{Q}", json=_goethe())
    assert client.get(f"/api/stats/mocks{Q}", headers=GUEST).json()["results"] == []
    gid = client.post(f"/api/stats/mocks{Q}", json=_goethe(lesen=40), headers=GUEST).json()["id"]
    assert len(client.get(f"/api/stats/mocks{Q}").json()["results"]) == 1
    assert client.delete(f"/api/stats/mocks/{gid}{Q}").status_code == 404   # the owner can't touch a guest's
    newest = client.get(f"/api/stats/mocks{Q}", headers=GUEST).json()["results"][0]
    assert newest["verdict"]["level"] == "train"
