import os
from typing import Optional
from fastapi import FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from dotenv import load_dotenv

from core.simulation import DroneSimulator
from core.agent import security_agent, indexer

load_dotenv()

app = FastAPI(
    title="Drone Security Analyst API",
    description="Backend for real-time drone telemetry, LangGraph security analysis, and frame indexing.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
async def verify_configs():
    if security_agent.mode == "openai":
        print("[+] Drone Analyst Backend connected to OpenAI (gpt-4o-mini) successfully.")
    else:
        print("[!] OPENAI_API_KEY not configured. Running in Demo Rule-Based Fallback mode.")


sim = DroneSimulator()


class AskRequest(BaseModel):
    question: str


class ApiKeyRequest(BaseModel):
    api_key: str


@app.get("/")
def health_check():
    return {
        "status": "online",
        "mode": security_agent.mode,
        "message": "Drone Security Agent is active.",
    }


@app.get("/config/status")
def get_config_status():
    return {
        "mode": security_agent.mode,
        "openai_configured": security_agent.mode == "openai",
        "model": "gpt-4o-mini" if security_agent.mode == "openai" else "rule-based-fallback",
        "total_frames_indexed": indexer.collection.count(),
    }


@app.post("/config/api-key")
def set_api_key(payload: ApiKeyRequest):
    ok = security_agent.set_api_key(payload.api_key)
    return {
        "configured": ok,
        "mode": security_agent.mode,
    }


@app.get("/status")
def get_drone_status():
    """Returns simulated drone telemetry (GPS, Altitude, Battery, Zone)."""
    return sim.generate_telemetry()


@app.get("/stream")
def get_video_stream():
    """Returns the latest simulated VLM frame description."""
    return sim.generate_frame_description()


@app.post("/process-tick")
async def process_drone_tick(
    scenario: Optional[str] = Query(
        None,
        description="Optional scenario: normal, repeat_vehicle, midnight_loitering, delivery, perimeter_breach, low_altitude",
    )
):
    """Executes one cycle of the Agentic Workflow: Telemetry -> LangGraph Analysis -> ChromaDB Index."""
    telemetry, frame = sim.generate_tick(scenario_key=scenario)
    result = await security_agent.process_tick(telemetry, frame)

    return {
        "status": "success",
        "mode": security_agent.mode,
        "analysis": result.get("analysis"),
        "is_alert": result.get("is_alert"),
        "severity": result.get("severity"),
        "detected_objects": result.get("detected_objects", []),
        "recommendation": result.get("recommendation"),
        "telemetry": telemetry,
        "frame": frame,
        "session_stats": {
            "total_frames": security_agent.memory.total_frames,
            "total_alerts": security_agent.memory.total_alerts,
            "object_counts": security_agent.memory.object_counts,
        },
    }


@app.get("/search")
def search_history(
    query: str = Query(..., description="Query (e.g., 'blue truck' or 'loitering')"),
    limit: int = Query(5, ge=1, le=20),
):
    """Semantic search over indexed frames in ChromaDB."""
    results = indexer.search_frames(query, n_results=limit)
    return {
        "query": query,
        "results": results,
    }


@app.get("/frames")
def list_indexed_frames(
    limit: int = Query(30, ge=1, le=100),
    alert_only: bool = Query(False),
    zone: Optional[str] = Query(None),
):
    """Lists indexed frames in reverse chronological order."""
    frames = indexer.list_frames(limit=limit, alert_only=alert_only, zone=zone)
    return {
        "count": len(frames),
        "frames": frames,
    }


@app.get("/summary")
def get_session_summary():
    """Returns a one-sentence AI summary of the patrol session."""
    return {
        "summary": security_agent.generate_session_summary(),
        "mode": security_agent.mode,
    }


@app.post("/ask")
def ask_followup_question(payload: AskRequest):
    """Answers follow-up questions about indexed video frames and events."""
    return security_agent.answer_followup(payload.question)
