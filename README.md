# Drone Security Analyst Agent

**Author:** Sujal Sahu (`sujalsahu177@gmail.com`)  
**Live Dashboard:** https://drone-security-analyst-1.onrender.com/  
**Backend API Docs:** https://drone-security-analyst-a9bg.onrender.com/docs  
**Stack:** FastAPI · LangGraph · OpenAI `gpt-4o-mini` · ChromaDB · React 18 · Tailwind CSS

An autonomous **Drone Security Analyst Agent** built for continuous property monitoring from a docked drone. The system ingests synchronized drone telemetry and simulated VLM video frame descriptions, reasons across session history using a LangGraph workflow, raises real-time security and safety alerts, indexes every frame in a vector store for semantic search, and exposes an interactive Command Center dashboard with one-sentence patrol summaries and follow-up Q&A.

---

## Feature Specification

### Value to a Property Owner
A docked security drone patrols fixed property zones (Main Gate, Garage, Perimeter Fence, Front Desk, Side Gate) 24/7. Rather than requiring manual video review, this agent acts as an always-on analyst that:
1. **Converts raw telemetry + vision feeds into structured logs** (e.g., *"Blue Ford F150 truck spotted entering near the Garage"*).
2. **Maintains cross-frame session memory** to detect recurring patterns (e.g., flagging when the same vehicle enters multiple times).
3. **Raises immediate security and safety alerts** based on configurable rules (after-hours loitering, unauthorized gate tampering, or drone altitude dropping below `5.0 m`).
4. **Enables natural-language investigation** via frame-by-frame semantic search, one-sentence patrol summaries, and follow-up Q&A.

---

## System Architecture

```mermaid
flowchart TD
    A["Drone Simulator (Telemetry + VLM Frames)"] --> B["FastAPI Backend"]
    B --> C["LangGraph Workflow"]
    C --> D["Analyze Node (GPT-4o-mini + SessionMemory)"]
    D -->|"Structured SecurityAssessment"| E["Index Node (ChromaDB Vector Store)"]
    D -->|"Alert Triggered (WARNING / CRITICAL)"| F["Real-Time Threat & Safety Log"]
    E -->|"Semantic Search & Timeline"| G["React Command Center Dashboard"]
    F --> G
    E -->|"RAG Context"| H["One-Sentence Summary & Follow-Up Q&A"]
    H --> G
```

### Pipeline Stages
1. **Ingestion (`core/simulation.py`)**: `DroneSimulator` generates synchronized telemetry (`timestamp`, `altitude`, `position`, `zone`, `battery`, `speed_mps`, `heading`) and VLM frame descriptions (`frame_id`, `description`, `objects`, `zone`), with on-demand scenario injection (`normal`, `repeat_vehicle`, `midnight_loitering`, `delivery`, `perimeter_breach`, `low_altitude`).
2. **Agentic Reasoning (`core/agent.py`)**: `DroneSecurityAgent` runs a two-node LangGraph state machine (`analyze` → `index`). It injects `SessionMemory` (cumulative object counts and recent events) into `gpt-4o-mini` using Pydantic structured output (`SecurityAssessment`), and includes a deterministic rule-based **Demo Fallback** when no `OPENAI_API_KEY` is configured.
3. **Frame-by-Frame Indexing (`core/indexing.py`)**: `FrameIndexer` upserts each frame description and its telemetry/alert metadata into ChromaDB for semantic search (`"blue truck"`, `"loitering"`) and reverse-chronological filtering.
4. **Dashboard & Investigation (`frontend/src/App.jsx`)**: Displays live telemetry KPIs, VLM HUD with recommended actions, scenario simulator buttons, one-sentence AI patrol summary, searchable frame index, alert log, and follow-up Q&A assistant.

---

## Alert Rules & Sample Outputs

| Trigger | Rule | Severity |
|---|---|---|
| Suspicious activity | Loitering, unknown individuals, or gate tampering | `WARNING` / `CRITICAL` |
| Unauthorized timing | Activity near gates between `22:00` and `05:00` | `WARNING` / `CRITICAL` |
| Repeat vehicle sighting | Same vehicle (e.g., Blue Ford F150) spotted multiple times | `WARNING` |
| Drone safety floor | Altitude `< 5.0 m` | `CRITICAL` |

**Example Outputs:**
- **Log:** `Observed at Garage (12:xx:xx): Blue Ford F150 truck spotted entering near the Garage.`
- **Alert:** `ALERT: Suspicious human activity detected; After-hours activity detected at 00:00. Observed at Main Gate: Person in a dark hoodie loitering near the Main Gate.`
- **Safety Alert:** `ALERT: Low drone altitude (3.4m < 5m safety threshold).`

---

## API Reference

| Endpoint | Method | Description |
|---|---|---|
| `/` | `GET` | Service health check and active AI mode |
| `/config/status` | `GET` | Current AI engine (`openai` or `demo_fallback`) and indexed frame count |
| `/config/api-key` | `POST` | Configure `OPENAI_API_KEY` at runtime |
| `/status` | `GET` | Simulated drone telemetry |
| `/stream` | `GET` | Latest simulated VLM frame description |
| `/process-tick` | `POST` | Run one LangGraph cycle (`?scenario=...` optional) |
| `/search` | `GET` | Semantic search over indexed frames (`?query=blue truck&limit=5`) |
| `/frames` | `GET` | List indexed frames (`?limit=30&alert_only=false&zone=...`) |
| `/summary` | `GET` | One-sentence AI summary of the patrol session |
| `/ask` | `POST` | Follow-up Q&A over indexed frames (`{"question": "..."}`) |

---

## Quick Start

### Prerequisites
- Python 3.10+
- Node.js 18+
- OpenAI API Key (optional — runs in Demo Fallback mode without a key)

### One-Click Launch (Windows)
1. Copy `backend/.env.example` to `backend/.env` and set your `OPENAI_API_KEY`.
2. Double-click `start.bat` (or run `.\start.bat` in PowerShell) to start both servers and open `http://localhost:5173`.

### Manual Setup

**Backend (`http://localhost:8000`)**
```bash
cd backend
python -m venv venv
.\venv\Scripts\activate          # Windows (macOS/Linux: source venv/bin/activate)
pip install -r requirements.txt
copy .env.example .env            # Add your OPENAI_API_KEY
uvicorn main:app --reload
```

**Frontend (`http://localhost:5173`)**
```bash
cd frontend
npm install
npm run dev
```

---

## Testing

Automated unit tests in `backend/tests/test_drone_analyst.py` verify core agent and indexing behaviour:
- Repeat truck logging, session count tracking, and semantic search
- Midnight loitering alert generation
- Low-altitude (`< 5.0 m`) safety alert enforcement
- One-sentence patrol summary and follow-up Q&A

Run the test suite:
```bash
cd backend
.\venv\Scripts\python.exe -m pytest -v
```

---

## Project Structure

```text
Drone-Security-Analyst/
├── backend/
│   ├── core/
│   │   ├── agent.py              # LangGraph workflow, SessionMemory, Q&A, summary
│   │   ├── indexing.py           # ChromaDB FrameIndexer
│   │   └── simulation.py         # Synchronized DroneSimulator & scenarios
│   ├── tests/
│   │   └── test_drone_analyst.py # Unit tests for alerts, indexing, and Q&A
│   ├── main.py                   # FastAPI application
│   ├── requirements.txt          # Python dependencies
│   └── .env.example              # Environment variable template
├── frontend/
│   ├── src/
│   │   ├── App.jsx               # Command Center dashboard
│   │   └── index.css             # Tailwind styles
│   └── package.json              # Node dependencies
├── start.bat                     # Windows launcher for backend + frontend
└── README.md
```

---

## Scalability & Future Improvements
- **Live Video & Telemetry Streams**: Replace `DroneSimulator` with WebSockets/RTSP ingestion and an edge VLM (e.g., Qwen2-VL / CLIP) for real-time frame captioning.
- **Multi-Drone Fleet Support**: Partition ChromaDB collections or metadata by `drone_id` and `property_id` with a message broker (Kafka/Redis Streams) ahead of LangGraph workers.
- **Persistent Audit Store**: Pair ChromaDB vector search with PostgreSQL/TimescaleDB for long-term telemetry and compliance retention.

---

## License

Copyright © 2026 **Sujal Sahu**.  
Licensed under the MIT License.
