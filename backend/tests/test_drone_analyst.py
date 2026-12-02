import os
import sys
import asyncio
import uuid

# Ensure backend root is on sys.path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from core.indexing import FrameIndexer
from core.agent import DroneSecurityAgent
from core.simulation import DroneSimulator


def _make_isolated_agent() -> DroneSecurityAgent:
    indexer = FrameIndexer(collection_name=f"test_frames_{uuid.uuid4().hex}", in_memory=True)
    agent = DroneSecurityAgent(indexer=indexer)
    # Force deterministic fallback mode for repeatable unit tests without external API calls
    agent.llm = None
    return agent


def test_truck_logged_and_repeat_sighting_detected():
    agent = _make_isolated_agent()
    sim = DroneSimulator()

    t1, f1 = sim.generate_tick(scenario_key="repeat_vehicle")
    res1 = asyncio.run(agent.process_tick(t1, f1))
    assert "Ford F150" in res1["analysis"]
    assert res1["is_alert"] is False

    t2, f2 = sim.generate_tick(scenario_key="repeat_vehicle")
    res2 = asyncio.run(agent.process_tick(t2, f2))
    assert res2["is_alert"] is True
    assert "2 times" in res2["analysis"]

    matches = agent.indexer.search_frames("blue truck", n_results=3)
    assert len(matches) >= 1
    assert any("Ford F150" in m["description"] for m in matches)


def test_alert_raised_at_midnight_loitering():
    agent = _make_isolated_agent()
    sim = DroneSimulator()

    telemetry, frame = sim.generate_tick(scenario_key="midnight_loitering")
    res = asyncio.run(agent.process_tick(telemetry, frame))

    assert res["is_alert"] is True
    assert res["severity"] == "CRITICAL"
    assert "loitering" in frame["description"].lower()


def test_safety_alert_raised_on_low_altitude():
    agent = _make_isolated_agent()
    sim = DroneSimulator()

    telemetry, frame = sim.generate_tick(scenario_key="low_altitude")
    assert telemetry["altitude"] < 5.0

    res = asyncio.run(agent.process_tick(telemetry, frame))
    assert res["is_alert"] is True
    assert res["severity"] == "CRITICAL"
    assert "altitude" in res["analysis"].lower()


def test_summary_and_followup_qa():
    agent = _make_isolated_agent()
    sim = DroneSimulator()

    t, f = sim.generate_tick(scenario_key="repeat_vehicle")
    asyncio.run(agent.process_tick(t, f))

    summary = agent.generate_session_summary()
    assert isinstance(summary, str)
    assert len(summary) > 10

    qa = agent.answer_followup("What objects were seen?")
    assert "ford f150" in qa["answer"].lower() or "truck" in qa["answer"].lower()
