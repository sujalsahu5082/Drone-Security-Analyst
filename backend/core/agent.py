import os
import datetime
from typing import TypedDict, List, Literal, Optional
from dotenv import load_dotenv
from pydantic import BaseModel, Field
from langchain_openai import ChatOpenAI
from langgraph.graph import StateGraph, END

from core.indexing import FrameIndexer

load_dotenv()


class SecurityAssessment(BaseModel):
    """Structured security analysis returned by the agent."""
    analysis: str = Field(description="Concise security and context log for the frame.")
    is_alert: bool = Field(description="True if a security or safety alert must be raised.")
    severity: Literal["INFO", "WARNING", "CRITICAL"] = Field(description="Alert severity level.")
    detected_objects: List[str] = Field(default_factory=list, description="Key objects/entities spotted.")
    recommendation: str = Field(description="Recommended operator or automated drone action.")


class AgentState(TypedDict):
    telemetry: dict
    frame: dict
    context_summary: str
    analysis: str
    is_alert: bool
    severity: str
    detected_objects: List[str]
    recommendation: str
    logs: List[str]


class SessionMemory:
    """Maintains cross-frame context across the drone patrol session."""

    def __init__(self):
        self.object_counts: dict[str, int] = {}
        self.recent_events: List[str] = []
        self.total_frames: int = 0
        self.total_alerts: int = 0

    def record(self, frame: dict, assessment: dict):
        self.total_frames += 1
        if assessment.get("is_alert"):
            self.total_alerts += 1
        for obj in assessment.get("detected_objects", []):
            key = obj.strip().lower()
            if key:
                self.object_counts[key] = self.object_counts.get(key, 0) + 1

        ts = frame.get("timestamp", "")[-8:]
        entry = f"[{ts}] {frame.get('zone', 'Unknown')}: {frame.get('description', '')}"
        self.recent_events.append(entry)
        self.recent_events = self.recent_events[-15:]

    def get_context_text(self) -> str:
        if not self.recent_events:
            return "No prior frames in this patrol session."
        counts = ", ".join(f"{k} (x{v})" for k, v in self.object_counts.items()) or "none"
        history = "\n".join(self.recent_events[-5:])
        return f"Cumulative object sightings: {counts}\nRecent events:\n{history}"


def _build_llm(api_key: Optional[str]) -> Optional[ChatOpenAI]:
    if api_key and api_key.startswith("sk-") and "your-" not in api_key:
        return ChatOpenAI(model="gpt-4o-mini", api_key=api_key, temperature=0)
    return None


def _parse_hour(timestamp: str) -> Optional[int]:
    try:
        return datetime.datetime.fromisoformat(timestamp).hour
    except Exception:
        return None


def _rule_based_fallback(telemetry: dict, frame: dict, memory: SessionMemory) -> SecurityAssessment:
    """Deterministic fallback analyzer when OPENAI_API_KEY is not configured."""
    desc = frame.get("description", "")
    desc_lower = desc.lower()
    zone = telemetry.get("zone", frame.get("zone", "Unknown"))
    altitude = float(telemetry.get("altitude", 20.0))
    hour = _parse_hour(telemetry.get("timestamp", ""))
    objects = list(frame.get("objects", []))

    reasons = []
    severity: Literal["INFO", "WARNING", "CRITICAL"] = "INFO"
    recommendation = "Continue routine automated perimeter patrol."

    if altitude < 5.0:
        reasons.append(f"Low drone altitude ({altitude}m < 5m safety threshold)")
        severity = "CRITICAL"
        recommendation = "Initiate immediate climb to safe patrol altitude (15m+) and check wind telemetry."

    if any(word in desc_lower for word in ["loitering", "attempting to open", "breach", "unknown individual"]):
        reasons.append("Suspicious human activity detected")
        severity = "CRITICAL" if "attempting" in desc_lower or (hour is not None and (hour >= 22 or hour < 5)) else "WARNING"
        recommendation = "Dispatch security guard to zone, activate spotlight, and lock drone tracking on subject."

    if hour is not None and (hour >= 22 or hour < 5) and any(word in desc_lower for word in ["person", "individual", "truck", "van"]):
        reasons.append(f"After-hours activity detected at {hour:02d}:00")
        if severity == "INFO":
            severity = "WARNING"
        recommendation = "Verify authorization for after-hours entry and archive high-res clip."

    if not reasons and any(word in desc_lower for word in ["f150", "truck", "van"]):
        prev_count = memory.object_counts.get("blue ford f150", 0)
        if "f150" in desc_lower and prev_count >= 1:
            reasons.append(f"Repeat vehicle sighting (Blue Ford F150 seen {prev_count + 1} times today)")
            severity = "WARNING"
            recommendation = "Flag repeat vehicle entry for property owner review."

    is_alert = len(reasons) > 0
    ts_short = telemetry.get("timestamp", "")[-8:]
    summary = (
        f"{'ALERT: ' + '; '.join(reasons) + '. ' if is_alert else ''}"
        f"Observed at {zone} ({ts_short}): {desc}"
    )

    return SecurityAssessment(
        analysis=summary,
        is_alert=is_alert,
        severity=severity,
        detected_objects=objects,
        recommendation=recommendation,
    )


class DroneSecurityAgent:
    """LangGraph-powered Drone Security Analyst with session memory and Q&A."""

    def __init__(self, indexer: Optional[FrameIndexer] = None):
        self.indexer = indexer or FrameIndexer()
        self.memory = SessionMemory()
        self.api_key = os.getenv("OPENAI_API_KEY", "")
        self.llm = _build_llm(self.api_key)
        self.executor = self._build_graph()

    @property
    def mode(self) -> str:
        return "openai" if self.llm is not None else "demo_fallback"

    def set_api_key(self, api_key: str) -> bool:
        self.api_key = api_key.strip()
        self.llm = _build_llm(self.api_key)
        return self.llm is not None

    def _analyze_node(self, state: AgentState) -> dict:
        telemetry = state["telemetry"]
        frame = state["frame"]
        context_text = state["context_summary"]

        if self.llm is not None:
            try:
                structured_llm = self.llm.with_structured_output(SecurityAssessment)
                prompt = f"""You are an expert Drone Security Analyst monitoring a fixed property.
Analyze the current telemetry, vision frame description, and prior session context.

Current Telemetry: {telemetry}
Current Frame: {frame}
Session Context:
{context_text}

ALERT RULES:
1. Suspicious activity (loitering, unknown individuals, tampering with gates).
2. Unauthorized timing (activity near gates after 22:00 or before 05:00).
3. Drone safety issues (altitude < 5.0 meters or battery < 20%).
4. Note repeated vehicle/person sightings using Session Context (e.g., "Blue Ford F150 entered twice").

Return a concise structured SecurityAssessment."""
                assessment: SecurityAssessment = structured_llm.invoke(prompt)
            except Exception:
                assessment = _rule_based_fallback(telemetry, frame, self.memory)
        else:
            assessment = _rule_based_fallback(telemetry, frame, self.memory)

        # Enforce hard safety guard even if LLM misses altitude < 5m
        if float(telemetry.get("altitude", 20.0)) < 5.0 and not assessment.is_alert:
            assessment.is_alert = True
            assessment.severity = "CRITICAL"
            assessment.analysis = f"SAFETY ALERT: Low altitude ({telemetry['altitude']}m). {assessment.analysis}"

        result_dict = assessment.model_dump()
        self.memory.record(frame, result_dict)
        return result_dict

    def _index_node(self, state: AgentState) -> dict:
        frame = state["frame"]
        telemetry = state["telemetry"]
        objects_str = ", ".join(state.get("detected_objects", []))

        self.indexer.index_frame(
            frame_id=frame["frame_id"],
            description=frame["description"],
            metadata={
                "timestamp": telemetry["timestamp"],
                "zone": telemetry.get("zone", frame.get("zone", "Unknown")),
                "altitude": float(telemetry["altitude"]),
                "battery": int(telemetry.get("battery", 0)),
                "is_alert": bool(state["is_alert"]),
                "severity": state.get("severity", "INFO"),
                "objects": objects_str,
                "analysis": state["analysis"][:240],
                "recommendation": state.get("recommendation", "")[:240],
            },
        )
        return {"logs": [f"Frame {frame['frame_id']} indexed ({state['severity']})."]}

    def _build_graph(self):
        workflow = StateGraph(AgentState)
        workflow.add_node("analyze", self._analyze_node)
        workflow.add_node("index", self._index_node)
        workflow.set_entry_point("analyze")
        workflow.add_edge("analyze", "index")
        workflow.add_edge("index", END)
        return workflow.compile()

    async def process_tick(self, telemetry: dict, frame: dict) -> dict:
        inputs: AgentState = {
            "telemetry": telemetry,
            "frame": frame,
            "context_summary": self.memory.get_context_text(),
            "analysis": "",
            "is_alert": False,
            "severity": "INFO",
            "detected_objects": [],
            "recommendation": "",
            "logs": [],
        }
        return await self.executor.ainvoke(inputs)

    def generate_session_summary(self) -> str:
        """Produces a one-sentence AI summary of the patrol session."""
        frames = self.indexer.list_frames(limit=25)
        if not frames:
            return "No patrol frames recorded yet; start a patrol tick to begin property monitoring."

        if self.llm is not None:
            try:
                events = "\n".join(
                    f"- [{f['metadata'].get('timestamp', '')}] ({f['metadata'].get('severity', 'INFO')}) {f['description']}"
                    for f in frames[:15]
                )
                resp = self.llm.invoke(
                    f"Summarize this drone security patrol session in exactly ONE clear, concise sentence:\n{events}"
                )
                return resp.content.strip()
            except Exception:
                pass

        alerts = sum(1 for f in frames if f["metadata"].get("is_alert") is True)
        top_objects = ", ".join(f"{k} (x{v})" for k, v in list(self.memory.object_counts.items())[:4]) or "routine perimeter activity"
        return (
            f"Drone monitored {len(frames)} frames across property zones, detecting {top_objects} "
            f"and raising {alerts} security/safety alert(s)."
        )

    def answer_followup(self, question: str) -> dict:
        """Answers follow-up questions over indexed frames and session memory."""
        matches = self.indexer.search_frames(question, n_results=5)
        recent = self.indexer.list_frames(limit=10)
        evidence = matches or recent

        if not evidence:
            return {
                "answer": "No frames have been indexed yet. Run at least one patrol tick first.",
                "sources": [],
                "mode": self.mode,
            }

        if self.llm is not None:
            try:
                context_lines = "\n".join(
                    f"- {item['frame_id']} [{item['metadata'].get('timestamp', '')}] "
                    f"({item['metadata'].get('zone', '')}, Alert={item['metadata'].get('is_alert')}): "
                    f"{item['description']} | Analysis: {item['metadata'].get('analysis', '')}"
                    for item in evidence
                )
                prompt = f"""Answer the user's question about the drone security patrol using ONLY the evidence below and session object counts ({self.memory.object_counts}).
Be concise and cite frame IDs or timestamps when relevant.

Evidence:
{context_lines}

Question: {question}"""
                resp = self.llm.invoke(prompt)
                return {"answer": resp.content.strip(), "sources": evidence, "mode": self.mode}
            except Exception:
                pass

        # Deterministic fallback Q&A
        q_lower = question.lower()
        if "object" in q_lower or "what" in q_lower and "seen" in q_lower:
            if self.memory.object_counts:
                summary = ", ".join(f"{k} ({v}x)" for k, v in self.memory.object_counts.items())
                answer = f"Objects detected during this session: {summary}."
            else:
                answer = "Only clear-sky/routine frames have been observed so far."
        else:
            top = evidence[0]
            answer = (
                f"Top matching frame {top['frame_id']} at {top['metadata'].get('timestamp', 'unknown time')} "
                f"({top['metadata'].get('zone', 'unknown zone')}): {top['description']}"
            )

        return {"answer": answer, "sources": evidence, "mode": self.mode}


# Singleton instances used by FastAPI
indexer = FrameIndexer()
security_agent = DroneSecurityAgent(indexer=indexer)
agent_executor = security_agent.executor
