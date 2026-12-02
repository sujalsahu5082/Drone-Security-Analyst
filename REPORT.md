# FlytBase Hiring Assignment: Drone Security Analyst Agent — Technical Report & Walkthrough

**Author:** Sujal Sahu  
**Email:** `sujalsahu177@gmail.com`  
**Repository:** https://github.com/sujalsahu5082/Drone-Security-Analyst  
**Date:** December 2026  

---

## 1. Executive Summary & Feature Specification

### Problem Statement
A security drone sits in a dock and monitors a fixed property daily. Reviewing raw video feeds manually is slow and error-prone. The goal is to build an autonomous **Drone Security Analyst Agent** that ingests live telemetry and video frame descriptions, reasons over context across frames, raises immediate security/safety alerts, and indexes every frame for natural-language search and follow-up investigation.

### Value to a Property Owner
1. **Continuous Automated Triage**: Converts raw telemetry + vision captions into structured event logs (e.g., *"Blue Ford F150 truck spotted entering near the Garage"*).
2. **Cross-Frame Context Awareness**: Tracks recurring sightings across a patrol session (e.g., flagging when the same vehicle enters twice) rather than treating every frame in isolation.
3. **Real-Time Security & Safety Alerting**: Immediately flags after-hours loitering (`22:00–05:00`), perimeter gate tampering, and drone flight safety hazards (altitude `< 5.0 m`) with actionable recommendations.
4. **Instant Investigation**: Enables semantic search (`"blue truck"`), one-sentence patrol summaries, and interactive follow-up Q&A (`"What objects were in the video?"`).

---

## 2. System Design & Architecture

### End-to-End Data Pipeline

```mermaid
flowchart TD
    A["DroneSimulator (Telemetry + VLM Frames)"] -->|"POST /process-tick"| B["FastAPI Backend"]
    B --> C["LangGraph StateGraph"]
    C --> D["Analyze Node: GPT-4o-mini + SessionMemory"]
    D -->|"Structured SecurityAssessment"| E["Index Node: ChromaDB Upsert"]
    D -->|"is_alert = true (WARNING / CRITICAL)"| F["Security & Safety Alert Feed"]
    E -->|"GET /search & GET /frames"| G["React Command Center HUD"]
    F --> G
    E -->|"RAG Context: GET /summary & POST /ask"| H["One-Sentence Summary & Follow-Up Q&A"]
    H --> G
```

### Component Breakdown

| Layer | File | Responsibility |
|---|---|---|
| **Simulation** | `backend/core/simulation.py` | `DroneSimulator` generates synchronized `(telemetry, frame)` pairs across 5 property zones (`Main Gate`, `Garage`, `Perimeter Fence`, `Front Desk`, `Side Gate`) and supports deterministic scenario injection (`repeat_vehicle`, `midnight_loitering`, `perimeter_breach`, `low_altitude`, `normal`). |
| **Agentic Workflow** | `backend/core/agent.py` | `DroneSecurityAgent` runs a 2-node LangGraph (`analyze` → `index`). It injects `SessionMemory` (cumulative object counts + recent 15 events) into `gpt-4o-mini` with Pydantic structured output (`SecurityAssessment`), plus a deterministic rule-based **Demo Fallback** when no API key is active. |
| **Frame Indexing** | `backend/core/indexing.py` | `FrameIndexer` stores each frame description and metadata (`timestamp`, `zone`, `altitude`, `battery`, `is_alert`, `severity`, `objects`, `analysis`, `recommendation`) in ChromaDB using `upsert`, supporting semantic search and reverse-chronological filtering. |
| **REST API** | `backend/main.py` | FastAPI server exposing `/process-tick`, `/search`, `/frames`, `/summary`, `/ask`, `/status`, `/stream`, `/config/status`, and `/config/api-key`. |
| **Dashboard UI** | `frontend/src/App.jsx` | React 18 + Tailwind CSS Command Center HUD featuring live telemetry KPIs, optical VLM viewport, scenario simulator bar, session memory pills, searchable frame table, alert log, and follow-up Q&A chat. |

### Why These Tools?
- **LangGraph over a plain LLM call**: Separates reasoning (`analyze`) from persistence (`index`) in an explicit state machine (`AgentState`), making it straightforward to add future nodes (e.g., `dispatch_guard` or `reposition_drone`).
- **OpenAI `gpt-4o-mini` with Pydantic `with_structured_output`**: Guarantees typed `SecurityAssessment` fields (`is_alert`, `severity`, `detected_objects`, `recommendation`) instead of brittle substring parsing.
- **ChromaDB with Default Embeddings**: Zero-external-infra local vector store that supports both semantic similarity queries (`"blue truck"`) and metadata filtering (`alert_only=true`, `zone`).
- **Deterministic Fallback Mode**: Ensures the prototype remains testable and demoable offline or under API quota limits, while enforcing hard safety invariants (such as altitude `< 5.0 m`).

---

## 3. Assumptions
- **Simulated VLM Captions**: Rather than running a heavy local Vision-Language Model on raw MP4 video, `DroneSimulator` emits realistic VLM frame descriptions paired with synchronized GPS/altitude/battery telemetry. In production, a frame captioner (e.g., Qwen2-VL or GPT-4o Vision) replaces `generate_tick()`.
- **Single-Drone Session Scope**: `SessionMemory` tracks object counts in-memory for the active patrol session while ChromaDB persists historical frames across restarts.
- **Alert Thresholds**: After-hours is defined as `22:00–05:00` local/simulated time, and the minimum safe flight floor is `5.0 m`.

---

## 4. Testing & Observed Results

### Automated Unit Tests (`pytest -v`)
Located in `backend/tests/test_drone_analyst.py` using an isolated in-memory ChromaDB client:
- `test_truck_logged_and_repeat_sighting_detected` — **PASSED**
- `test_alert_raised_at_midnight_loitering` — **PASSED**
- `test_safety_alert_raised_on_low_altitude` — **PASSED**
- `test_summary_and_followup_qa` — **PASSED**  
*(4 passed in 4.03s)*

### End-to-End Dashboard Input → Output Results

1. **Repeat Vehicle Detection (`repeat_vehicle`)**
   - *1st sighting (`12:20:22`, `Garage`)*: `FRM-1001` | `Severity: INFO` | `is_alert: false`  
     `Observed at Garage (12:20:22): Blue Ford F150 truck spotted entering near the Garage.`
   - *2nd sighting (`12:58:12`, `Garage`)*: `FRM-1002` | `Severity: WARNING` | `is_alert: true`  
     `ALERT: Repeat vehicle sighting (Blue Ford F150 seen 2 times today). Observed at Garage (12:58:12): Blue Ford F150 truck spotted entering near the Garage.`
2. **Midnight Loitering (`midnight_loitering`)**
   - *Input (`00:22:23`, `Main Gate`)*: `Person in a dark hoodie loitering near the Main Gate.`
   - *Output*: `FRM-1003` | `Severity: CRITICAL` | `is_alert: true`  
     `Recommendation: Verify authorization for after-hours entry and archive high-res clip.`
3. **Low Altitude Safety Floor (`low_altitude`)**
   - *Input (`4.18 m`, `Perimeter Fence`)*: `Drone descending rapidly near Perimeter Fence due to wind gust.`
   - *Output*: `Severity: CRITICAL` | `is_alert: true`  
     `ALERT: Low drone altitude (4.18m < 5m safety threshold).`
4. **Semantic Search (`GET /search?query=blue truck`)**
   - Returned matching Ford F150 frames ranked by vector distance.
5. **One-Sentence Summary (`GET /summary`)**
   - `Drone monitored 25 frames across property zones, detecting blue ford f150 (x2), truck (x2), vehicle (x2), person (x1) and raising 18 security/safety alert(s).`
6. **Follow-Up Q&A (`POST /ask`: `"What objects were in the video?"`)**
   - `Objects detected during this session: blue ford f150 (2x), truck (2x), vehicle (2x), person (1x), hoodie (1x), perimeter fence (1x).`

---

## 5. AI Tool Usage & Engineering Process

1. **Initial Decomposition**: Before prompting, I mapped the assignment requirements into four decoupled modules: `simulation`, `agent`, `indexing`, and `dashboard`.
2. **Iterative Refinement**:
   - Upgraded the initial stateless prompt to inject `SessionMemory` and Pydantic structured outputs (`SecurityAssessment`) so recurring vehicle entries are caught automatically.
   - Added a deterministic fallback analyzer after observing how missing `.env` keys crashed startup, ensuring graceful degradation.
   - Fixed Windows ChromaDB `TemporaryDirectory` file-lock errors during `pytest` by adding an `in_memory=True` `EphemeralClient` mode to `FrameIndexer`.
3. **UI & Developer Ergonomics**: Built a tactical HUD in React + Tailwind CSS with scenario injection buttons and a one-click `start.bat` launcher so evaluators can test emergency scenarios immediately.

---

## 6. Scalability & Next Steps

- **Real Video + Edge VLM**: Replace `DroneSimulator` with WebSocket/RTSP stream ingestion and an edge VLM (Qwen2-VL / CLIP) to caption frames before passing them to LangGraph.
- **Multi-Drone Fleet Architecture**: Introduce a message broker (Kafka / Redis Streams) keyed by `drone_id` and `property_id`, with ChromaDB metadata partitioning and PostgreSQL/TimescaleDB for long-term telemetry retention.
- **Autonomous Dock Actions**: Connect `recommendation` outputs to FlytBase/MAVLink flight primitives (e.g., auto-climb on `< 5m` altitude, spotlight toggle, or return-to-dock on `< 20%` battery).

---

## 7. Video Walkthrough Script (5–8 Minutes)

> **Split:** ~80% Live Demo | ~20% Engineering Process

### Part 1: Engineering Process (~1.5 mins — 20%)
1. **Problem Framing**: Show `FlytBase Agentic AI Assignment (1).pdf` and explain how you broke the problem into telemetry/frame simulation, stateful LangGraph reasoning, ChromaDB indexing, and a React Command Center.
2. **Code Walkthrough**: Briefly open `backend/core/agent.py` and `backend/core/indexing.py` in your IDE, highlighting `SessionMemory`, `SecurityAssessment`, and `FrameIndexer`.
3. **Testing**: Run `.\venv\Scripts\python.exe -m pytest -v` in the terminal to show all 4 behavioral tests passing.

### Part 2: Live Demo (~4.5–5.5 mins — 80%)
1. **Launch**: Run `start.bat` to open the Command Center at `http://localhost:5173`.
2. **Normal & Repeat Vehicle**: Click **Blue Ford F150** once (`INFO`), then click **Blue Ford F150** a second time—point out how **Session Memory** (`blue ford f150 ×2`) triggers a `WARNING` repeat-sighting alert.
3. **Emergency Scenarios**:
   - Click **Midnight Loitering** → show `CRITICAL` alert, timestamp (`00:xx`), and recommended operator action.
   - Click **Low Altitude (<5m)** → show the Altitude KPI turning red and the `< 5m` safety alert firing.
4. **Indexing & Search**: Search `"blue truck"` in the **Frame-by-Frame Vector Index** and toggle **Showing Alerts Only**.
5. **Brownie Points**: Point out the **AI Patrol Session Summary** banner at the top, and ask `"What objects were in the video?"` in the **Ask Drone Analyst** panel.
6. **Closing on Scale**: Briefly explain how this architecture scales to real RTSP feeds and multi-drone fleets using Redis/Kafka + PostgreSQL.
