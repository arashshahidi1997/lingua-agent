"""Settings synced across devices (PREFS): merge rules, the per-learner file and the routes."""

import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from lingua_agent import prefs as P
from lingua_agent.api.main import build_app
from lingua_agent.config import Settings

GUEST = {"Tailscale-User-Login": "guest@example.test"}
DEFAULTS = {"pair": {"source": "en", "target": "fa", "support": "en"}, "recentPairs": [], "voice": "auto",
            "lookAutoAdd": False, "dailyGoal": 10}
DE = {"source": "en", "target": "de", "support": "en"}
NOW = 10_000_000


def pref(value, at):
    return {"value": value, "at": at}


# ---- resolve: last write wins per key ------------------------------------------------------------

def test_later_time_wins_and_a_tie_keeps_the_incumbent():
    assert P.resolve(pref(1, 100), pref(2, 200)) == pref(2, 200)
    assert P.resolve(pref(1, 200), pref(2, 100)) == pref(1, 200)
    assert P.resolve(pref(1, 100), pref(2, 100)) == pref(1, 100)


def test_the_same_value_keeps_the_incumbents_time():
    assert P.resolve(pref(True, 100), pref(True, 500)) == pref(True, 100)
    assert P.resolve(pref({"a": 1, "b": 2}, 100), pref({"b": 2, "a": 1}, 500))["at"] == 100


def test_true_is_not_one():
    assert P.resolve(pref(1, 100), pref(True, 200)) == pref(True, 200)


def test_missing_sides():
    assert P.resolve(None, pref(1, 5)) == pref(1, 5)
    assert P.resolve(pref(1, 5), None) == pref(1, 5)
    assert P.resolve(None, None) is None


# ---- apply_changes: a device's write on the server -------------------------------------------------

def test_unknown_keys_and_bad_values_are_ignored():
    out, changed = P.apply_changes({}, {"syncHost": pref("http://x", 100), "voice": pref("piper", 100),
                                        "dailyGoal": pref(True, 100), "rate": pref(0.75, 100)}, NOW)
    assert out == {"rate": pref(0.75, 100)} and changed == ["rate"]


def test_device_clock_offset_is_corrected():
    # The device's clock runs an hour behind: its change made "at 1000" was sent "at 2000" by its clock.
    hour = 3_600_000
    out, _ = P.apply_changes({}, {"voice": pref("off", NOW - hour - 1000)}, NOW, sent_at=NOW - hour)
    assert out["voice"]["at"] == NOW - 1000


def test_no_time_later_than_the_servers_now():
    out, _ = P.apply_changes({}, {"voice": pref("off", NOW + 10**9)}, NOW)
    assert out["voice"]["at"] == NOW


def test_a_replayed_change_changes_nothing():
    first, changed = P.apply_changes({}, {"voice": pref("off", 500)}, NOW)
    again, changed2 = P.apply_changes(first, {"voice": pref("off", 500)}, NOW)
    assert changed == ["voice"] and changed2 == [] and again == first


def test_an_older_write_doesnt_undo_a_newer_one():
    stored = {"voice": pref("off", 900)}
    out, changed = P.apply_changes(stored, {"voice": pref("browser", 800)}, NOW)
    assert out == stored and changed == []


def test_a_legacy_value_is_not_shifted():
    out, _ = P.apply_changes({}, {"voice": pref("off", P.LEGACY_AT)}, NOW, sent_at=NOW - 5000)
    assert out["voice"]["at"] == P.LEGACY_AT


# ---- merge_on_load: a device starting with the server's copy ----------------------------------------

def test_first_run_takes_the_servers_values_over_old_local_ones():
    # A device that had settings before sync (no stamps) meets a server that has some: the server's stay.
    local = {**DEFAULTS, "pair": DE, "voice": "off"}
    server = {"pair": pref({"source": "en", "target": "ru", "support": "en"}, 5000)}
    values, stamps, push = P.merge_on_load(local, {}, server, DEFAULTS)
    assert values["pair"]["target"] == "ru" and stamps["pair"] == 5000
    # The device's own setting the server doesn't have yet goes up, as legacy (older than any real change).
    assert values["voice"] == "off" and push == {"voice": pref("off", P.LEGACY_AT)}


def test_defaults_are_not_pushed():
    values, stamps, push = P.merge_on_load(dict(DEFAULTS), {}, {}, DEFAULTS)
    assert values == DEFAULTS and stamps == {} and push == {}


def test_two_old_devices_the_first_to_sync_wins():
    _, _, push_a = P.merge_on_load({**DEFAULTS, "dailyGoal": 20}, {}, {}, DEFAULTS)
    server, _ = P.apply_changes({}, push_a, NOW)
    values_b, _, push_b = P.merge_on_load({**DEFAULTS, "dailyGoal": 5}, {}, server, DEFAULTS)
    assert values_b["dailyGoal"] == 20 and push_b == {}


def test_a_newer_local_change_is_kept_and_sent():
    server = {"lookAutoAdd": pref(False, 1000)}
    values, stamps, push = P.merge_on_load({**DEFAULTS, "lookAutoAdd": True}, {"lookAutoAdd": 2000}, server, DEFAULTS)
    assert values["lookAutoAdd"] is True and push == {"lookAutoAdd": pref(True, 2000)}


def test_a_newer_server_change_replaces_the_local_one():
    server = {"lookAutoAdd": pref(True, 3000)}
    values, stamps, push = P.merge_on_load(dict(DEFAULTS), {"lookAutoAdd": 2000}, server, DEFAULTS)
    assert values["lookAutoAdd"] is True and stamps["lookAutoAdd"] == 3000 and push == {}


def test_a_server_value_this_build_cant_use_is_skipped():
    values, _, push = P.merge_on_load(dict(DEFAULTS), {}, {"voice": pref("piper", 3000)}, DEFAULTS)
    assert values["voice"] == "auto" and push == {}


def test_same_value_adopts_the_servers_time():
    # The server clamped a time from a clock running ahead; the device takes the server's time, no resend.
    values, stamps, push = P.merge_on_load({**DEFAULTS, "voice": "off"}, {"voice": NOW + 999},
                                           {"voice": pref("off", NOW)}, DEFAULTS)
    assert stamps["voice"] == NOW and push == {}


# ---- the routes: per learner ---------------------------------------------------------------------------

@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("LINGUA_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("LINGUA_AI_PROVIDER", "mock")
    monkeypatch.setenv("LINGUA_OWNER_LOGINS", "")
    with TestClient(build_app(Settings.load(cwd=tmp_path))) as c:
        yield c


def test_owner_and_guest_keep_their_own_settings(client, tmp_path):
    assert client.get("/api/prefs").json() == {"prefs": {}}
    r = client.put("/api/prefs", json={"changes": {"pair": pref(DE, 1000), "lookAutoAdd": pref(True, 1000)}})
    assert r.status_code == 200 and r.json()["prefs"]["pair"]["value"] == DE
    assert client.get("/api/prefs", headers=GUEST).json() == {"prefs": {}}
    client.put("/api/prefs", headers=GUEST, json={"changes": {"voice": pref("off", 1000)}})
    assert set(client.get("/api/prefs").json()["prefs"]) == {"pair", "lookAutoAdd"}
    assert set(client.get("/api/prefs", headers=GUEST).json()["prefs"]) == {"voice"}
    owner_file = tmp_path / "data" / "prefs.json"
    guest_file = tmp_path / "data" / "guests" / "guest_example.test" / "prefs.json"
    assert json.loads(owner_file.read_text())["prefs"]["lookAutoAdd"]["value"] is True
    assert json.loads(guest_file.read_text())["prefs"]["voice"]["value"] == "off"


def test_put_merges_last_write_wins(client):
    client.put("/api/prefs", json={"changes": {"voice": pref("off", 2000)}})
    r = client.put("/api/prefs", json={"changes": {"voice": pref("browser", 1500), "rate": pref(0.75, 1500)}})
    got = r.json()["prefs"]
    assert got["voice"] == pref("off", 2000) and got["rate"] == pref(0.75, 1500)


def test_a_broken_file_reads_as_empty(client, tmp_path):
    (tmp_path / "data" / "prefs.json").write_text("{nope", "utf-8")
    assert client.get("/api/prefs").json() == {"prefs": {}}
    assert client.put("/api/prefs", json={"changes": {"voice": pref("off", 5)}}).status_code == 200


@pytest.mark.skipif(shutil.which("node") is None, reason="needs node >= 22.6 for the parity check")
def test_the_app_merges_like_the_server():
    root = Path(__file__).resolve().parents[1]
    run = subprocess.run([sys.executable, str(root / "tools" / "prefs_parity.py")], capture_output=True, text=True,
                         env={"PYTHONPATH": str(root / "src"), "PATH": __import__("os").environ["PATH"]})
    assert run.returncode == 0, run.stdout + run.stderr
