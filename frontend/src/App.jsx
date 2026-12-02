import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import {
  Shield,
  ShieldAlert,
  Radio,
  Battery,
  Compass,
  MapPin,
  Search,
  Play,
  Pause,
  StepForward,
  Sparkles,
  MessageSquare,
  Send,
  KeyRound,
  AlertTriangle,
  Eye,
  Clock,
  CheckCircle2,
  X,
} from 'lucide-react';

const API_BASE = 'http://localhost:8000';

const SCENARIOS = [
  { key: null, label: 'Auto Patrol' },
  { key: 'normal', label: 'Clear Gate' },
  { key: 'repeat_vehicle', label: 'Blue Ford F150' },
  { key: 'midnight_loitering', label: 'Midnight Loitering' },
  { key: 'perimeter_breach', label: 'Side Gate Breach' },
  { key: 'low_altitude', label: 'Low Altitude (<5m)' },
];

const QUICK_QUESTIONS = [
  'What objects were in the video?',
  'How many times was the Blue Ford F150 spotted?',
  'Were there any midnight or critical alerts?',
];

function severityBadge(severity) {
  if (severity === 'CRITICAL') {
    return 'bg-red-500/20 text-red-300 border border-red-500/40';
  }
  if (severity === 'WARNING') {
    return 'bg-amber-500/20 text-amber-300 border border-amber-500/40';
  }
  return 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30';
}

function App() {
  const [telemetry, setTelemetry] = useState(null);
  const [currentFrame, setCurrentFrame] = useState(null);
  const [latestAnalysis, setLatestAnalysis] = useState(null);
  const [alerts, setAlerts] = useState([]);
  const [frames, setFrames] = useState([]);
  const [alertOnlyFilter, setAlertOnlyFilter] = useState(false);

  const [sessionSummary, setSessionSummary] = useState(
    'Initializing drone patrol session...'
  );
  const [sessionStats, setSessionStats] = useState({
    total_frames: 0,
    total_alerts: 0,
    object_counts: {},
  });

  const [isAutoPatrol, setIsAutoPatrol] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);
  const [backendOnline, setBackendOnline] = useState(true);
  const [aiMode, setAiMode] = useState('demo_fallback');

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState(null);

  // Follow-up Q&A state
  const [question, setQuestion] = useState('');
  const [qaMessages, setQaMessages] = useState([]);
  const [askingQa, setAskingQa] = useState(false);

  // API Key modal state
  const [showKeyModal, setShowKeyModal] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [keyStatusMsg, setKeyStatusMsg] = useState('');

  const refreshFramesAndSummary = useCallback(async (onlyAlerts = alertOnlyFilter) => {
    try {
      const [framesRes, summaryRes, statusRes] = await Promise.all([
        axios.get(`${API_BASE}/frames?limit=25&alert_only=${onlyAlerts}`),
        axios.get(`${API_BASE}/summary`),
        axios.get(`${API_BASE}/config/status`),
      ]);
      setFrames(framesRes.data.frames || []);
      setSessionSummary(summaryRes.data.summary);
      setAiMode(statusRes.data.mode);
      setBackendOnline(true);
    } catch {
      setBackendOnline(false);
    }
  }, [alertOnlyFilter]);

  const processTick = useCallback(
    async (scenarioKey = null) => {
      setIsProcessing(true);
      try {
        const url = scenarioKey
          ? `${API_BASE}/process-tick?scenario=${scenarioKey}`
          : `${API_BASE}/process-tick`;
        const res = await axios.post(url);
        const data = res.data;

        setTelemetry(data.telemetry);
        setCurrentFrame(data.frame);
        setLatestAnalysis({
          analysis: data.analysis,
          is_alert: data.is_alert,
          severity: data.severity,
          detected_objects: data.detected_objects || [],
          recommendation: data.recommendation,
        });
        if (data.session_stats) {
          setSessionStats(data.session_stats);
        }
        setAiMode(data.mode);
        setBackendOnline(true);

        if (data.is_alert) {
          setAlerts((prev) =>
            [
              {
                id: `${data.frame.frame_id}-${Date.now()}`,
                frame_id: data.frame.frame_id,
                time: data.telemetry.timestamp.slice(11, 19),
                zone: data.telemetry.zone,
                severity: data.severity,
                msg: data.analysis,
                recommendation: data.recommendation,
              },
              ...prev,
            ].slice(0, 20)
          );
        }

        await refreshFramesAndSummary();
      } catch (err) {
        console.error('Tick error:', err);
        setBackendOnline(false);
      } finally {
        setIsProcessing(false);
      }
    },
    [refreshFramesAndSummary]
  );

  useEffect(() => {
    processTick();
  }, [processTick]);

  useEffect(() => {
    if (!isAutoPatrol) return;
    const interval = setInterval(() => {
      processTick();
    }, 6000);
    return () => clearInterval(interval);
  }, [isAutoPatrol, processTick]);

  useEffect(() => {
    refreshFramesAndSummary(alertOnlyFilter);
  }, [alertOnlyFilter, refreshFramesAndSummary]);

  const handleSearch = async (e) => {
    e?.preventDefault();
    if (!searchQuery.trim()) {
      setSearchResults(null);
      return;
    }
    try {
      const res = await axios.get(
        `${API_BASE}/search?query=${encodeURIComponent(searchQuery.trim())}&limit=6`
      );
      setSearchResults(res.data.results || []);
    } catch (err) {
      console.error('Search error:', err);
    }
  };

  const handleAsk = async (qText) => {
    const q = (qText ?? question).trim();
    if (!q) return;
    setAskingQa(true);
    setQuestion('');
    setQaMessages((prev) => [...prev, { role: 'user', text: q }]);
    try {
      const res = await axios.post(`${API_BASE}/ask`, { question: q });
      setQaMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: res.data.answer,
          sources: res.data.sources || [],
        },
      ]);
    } catch {
      setQaMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: 'Failed to reach backend Q&A endpoint. Ensure FastAPI is running on port 8000.',
          sources: [],
        },
      ]);
    } finally {
      setAskingQa(false);
    }
  };

  const handleSaveApiKey = async (e) => {
    e.preventDefault();
    setKeyStatusMsg('');
    try {
      const res = await axios.post(`${API_BASE}/config/api-key`, {
        api_key: apiKeyInput,
      });
      setAiMode(res.data.mode);
      if (res.data.configured) {
        setKeyStatusMsg('OpenAI GPT-4o-mini connected for this session.');
        setApiKeyInput('');
        setTimeout(() => setShowKeyModal(false), 900);
      } else {
        setKeyStatusMsg('Invalid key format (expected sk-...). Remaining in Demo mode.');
      }
    } catch {
      setKeyStatusMsg('Could not reach backend.');
    }
  };

  const lowAlt = telemetry && telemetry.altitude < 5.0;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Top Command Bar */}
      <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-400">
              <Shield className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-white">
                Drone Security Analyst
              </h1>
              <p className="text-xs text-slate-400">
                Autonomous Dock Patrol • LangGraph + ChromaDB
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Connection Status */}
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${
                backendOnline
                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                  : 'bg-red-500/10 text-red-300 border-red-500/30'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  backendOnline ? 'bg-emerald-400 animate-pulse' : 'bg-red-400'
                }`}
              />
              {backendOnline ? 'API Online' : 'API Offline'}
            </span>

            {/* AI Mode Button */}
            <button
              onClick={() => setShowKeyModal(true)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition ${
                aiMode === 'openai'
                  ? 'bg-violet-500/15 text-violet-300 border-violet-500/30 hover:bg-violet-500/25'
                  : 'bg-amber-500/15 text-amber-300 border-amber-500/30 hover:bg-amber-500/25'
              }`}
              title="Configure OpenAI API Key"
            >
              <KeyRound className="w-3.5 h-3.5" />
              {aiMode === 'openai' ? 'GPT-4o-mini Active' : 'Demo Fallback (Set Key)'}
            </button>

            {/* Patrol Controls */}
            <button
              onClick={() => setIsAutoPatrol((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                isAutoPatrol
                  ? 'bg-cyan-500/20 text-cyan-200 border-cyan-500/40 hover:bg-cyan-500/30'
                  : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
              }`}
            >
              {isAutoPatrol ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {isAutoPatrol ? 'Pause Patrol' : 'Resume Patrol'}
            </button>

            <button
              onClick={() => processTick()}
              disabled={isProcessing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-50 transition"
            >
              <StepForward className="w-3.5 h-3.5" />
              {isProcessing ? 'Analyzing...' : 'Run Tick'}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 space-y-5 flex-1">
        {/* One-Sentence AI Summary Banner */}
        <section className="rounded-xl border border-cyan-500/25 bg-gradient-to-r from-slate-900 via-slate-900 to-cyan-950/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <Sparkles className="w-5 h-5 text-cyan-400 shrink-0 mt-0.5" />
            <div>
              <div className="text-[11px] uppercase tracking-wider text-cyan-400 font-semibold">
                AI Patrol Session Summary
              </div>
              <p className="text-sm text-slate-200 mt-0.5">{sessionSummary}</p>
            </div>
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-400 shrink-0">
            <div>
              Frames: <span className="text-slate-100 font-semibold">{sessionStats.total_frames}</span>
            </div>
            <div>
              Alerts:{' '}
              <span className="text-red-400 font-semibold">{sessionStats.total_alerts}</span>
            </div>
          </div>
        </section>

        {/* Scenario Injector Bar */}
        <section className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-400 mr-1">Simulate Scenario:</span>
          {SCENARIOS.map((sc) => (
            <button
              key={sc.label}
              onClick={() => processTick(sc.key)}
              disabled={isProcessing}
              className="px-2.5 py-1 rounded-md text-xs font-medium bg-slate-900 border border-slate-700 text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300 disabled:opacity-50 transition"
            >
              {sc.label}
            </button>
          ))}
        </section>

        {/* Main 12-col Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left 8 columns: Telemetry, Live Vision HUD, Frame Index */}
          <div className="lg:col-span-8 space-y-5">
            {/* Telemetry KPI Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div
                className={`rounded-xl border p-3.5 ${
                  lowAlt
                    ? 'bg-red-950/40 border-red-500/50'
                    : 'bg-slate-900 border-slate-800'
                }`}
              >
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>ALTITUDE</span>
                  <Radio className={`w-4 h-4 ${lowAlt ? 'text-red-400' : 'text-cyan-400'}`} />
                </div>
                <div className={`text-2xl font-bold mt-1 ${lowAlt ? 'text-red-300' : 'text-white'}`}>
                  {telemetry ? `${telemetry.altitude} m` : '--'}
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  {lowAlt ? 'CRITICAL: < 5m floor' : 'Safe patrol band'}
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-900 p-3.5">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>BATTERY</span>
                  <Battery className="w-4 h-4 text-emerald-400" />
                </div>
                <div className="text-2xl font-bold text-white mt-1">
                  {telemetry ? `${telemetry.battery}%` : '--'}
                </div>
                <div className="w-full h-1.5 bg-slate-800 rounded-full mt-2 overflow-hidden">
                  <div
                    className="h-full bg-emerald-400 transition-all"
                    style={{ width: `${telemetry?.battery ?? 0}%` }}
                  />
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-900 p-3.5">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>PATROL ZONE</span>
                  <MapPin className="w-4 h-4 text-violet-400" />
                </div>
                <div className="text-base font-bold text-white mt-1 truncate">
                  {telemetry?.zone || '--'}
                </div>
                <div className="text-[11px] text-slate-400 mt-1 font-mono truncate">
                  {telemetry
                    ? `${telemetry.position.lat}, ${telemetry.position.lng}`
                    : '0.000, 0.000'}
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-900 p-3.5">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>SPEED / HDG</span>
                  <Compass className="w-4 h-4 text-amber-400" />
                </div>
                <div className="text-2xl font-bold text-white mt-1">
                  {telemetry ? `${telemetry.speed_mps} m/s` : '--'}
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Heading: {telemetry ? `${telemetry.heading}°` : '--'}
                </div>
              </div>
            </div>

            {/* Live Vision Feed + Agent Reasoning HUD */}
            <div className="rounded-xl border border-slate-800 bg-slate-900 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Eye className="w-4 h-4 text-cyan-400" />
                  <h2 className="text-sm font-semibold text-white">
                    Live VLM Vision Feed & Agent Reasoning
                  </h2>
                </div>
                {currentFrame && (
                  <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
                    <span>{currentFrame.frame_id}</span>
                    <span>•</span>
                    <span>{currentFrame.timestamp?.slice(11, 19)}</span>
                  </div>
                )}
              </div>

              <div className="p-4 space-y-4">
                <div className="rounded-lg bg-slate-950 border border-slate-800 p-4 relative">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <span className="text-xs font-mono uppercase tracking-wider text-cyan-400">
                      CAM-01 // {currentFrame?.zone || 'STANDBY'}
                    </span>
                    {latestAnalysis && (
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${severityBadge(
                          latestAnalysis.severity
                        )}`}
                      >
                        {latestAnalysis.severity}
                      </span>
                    )}
                  </div>

                  <p className="text-base text-slate-100 font-medium">
                    {currentFrame?.description || 'Awaiting first telemetry & video frame...'}
                  </p>

                  {latestAnalysis?.detected_objects?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-3">
                      {latestAnalysis.detected_objects.map((obj, i) => (
                        <span
                          key={i}
                          className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 text-xs border border-slate-700"
                        >
                          #{obj}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {latestAnalysis && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-3">
                      <div className="text-slate-400 font-semibold mb-1">AGENT ANALYSIS</div>
                      <p className="text-slate-200 leading-relaxed">{latestAnalysis.analysis}</p>
                    </div>
                    <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-3">
                      <div className="text-slate-400 font-semibold mb-1">RECOMMENDED ACTION</div>
                      <p className="text-cyan-200 leading-relaxed">
                        {latestAnalysis.recommendation}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Frame-by-Frame Index & Semantic Search */}
            <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-cyan-400" />
                  <h2 className="text-sm font-semibold text-white">
                    Frame-by-Frame Vector Index (ChromaDB)
                  </h2>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setAlertOnlyFilter((v) => !v)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium border transition ${
                      alertOnlyFilter
                        ? 'bg-red-500/20 text-red-300 border-red-500/40'
                        : 'bg-slate-800 text-slate-300 border-slate-700'
                    }`}
                  >
                    {alertOnlyFilter ? 'Showing Alerts Only' : 'All Frames'}
                  </button>
                </div>
              </div>

              {/* Search Bar */}
              <form onSubmit={handleSearch} className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      if (!e.target.value.trim()) setSearchResults(null);
                    }}
                    placeholder="Semantic search indexed frames (e.g. 'blue truck', 'loitering', 'side gate')..."
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg pl-9 pr-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 transition"
                >
                  Search
                </button>
                {searchResults !== null && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSearchResults(null);
                    }}
                    className="px-3 py-2 rounded-lg bg-slate-800 text-slate-300 text-xs hover:bg-slate-700"
                  >
                    Clear
                  </button>
                )}
              </form>

              {/* Results or Timeline Table */}
              <div className="max-h-72 overflow-y-auto border border-slate-800 rounded-lg">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950 text-slate-400 sticky top-0">
                    <tr>
                      <th className="py-2 px-3">Frame</th>
                      <th className="py-2 px-3">Time</th>
                      <th className="py-2 px-3">Zone</th>
                      <th className="py-2 px-3">Description</th>
                      <th className="py-2 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {(searchResults !== null ? searchResults : frames).length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-slate-500">
                          No matching frames indexed yet.
                        </td>
                      </tr>
                    ) : (
                      (searchResults !== null ? searchResults : frames).map((item) => {
                        const meta = item.metadata || {};
                        const sev = meta.severity || (meta.is_alert ? 'WARNING' : 'INFO');
                        return (
                          <tr key={item.frame_id} className="hover:bg-slate-800/40">
                            <td className="py-2 px-3 font-mono text-cyan-300 whitespace-nowrap">
                              {item.frame_id}
                            </td>
                            <td className="py-2 px-3 font-mono text-slate-400 whitespace-nowrap">
                              {meta.timestamp ? meta.timestamp.slice(11, 19) : '--'}
                            </td>
                            <td className="py-2 px-3 text-slate-300 whitespace-nowrap">
                              {meta.zone || '--'}
                            </td>
                            <td className="py-2 px-3 text-slate-200">{item.description}</td>
                            <td className="py-2 px-3 whitespace-nowrap">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${severityBadge(
                                  sev
                                )}`}
                              >
                                {sev}
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Right 4 columns: Threat Log + Follow-Up Q&A */}
          <div className="lg:col-span-4 space-y-5">
            {/* Real-time Threat & Safety Alerts */}
            <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 flex flex-col h-80">
              <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-red-400" />
                  <h2 className="text-sm font-semibold text-white">Security & Safety Alerts</h2>
                </div>
                <span className="text-xs text-slate-400">{alerts.length} active</span>
              </div>

              <div className="flex-1 overflow-y-auto pt-3 space-y-2.5">
                {alerts.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-slate-500 text-xs text-center gap-2">
                    <CheckCircle2 className="w-6 h-6 text-emerald-500/60" />
                    <p>No security or safety threats detected in current session.</p>
                  </div>
                ) : (
                  alerts.map((a) => (
                    <div
                      key={a.id}
                      className="rounded-lg border border-red-500/30 bg-red-950/20 p-2.5 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-red-300 font-semibold">
                          [{a.time}] {a.zone}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${severityBadge(
                            a.severity
                          )}`}
                        >
                          {a.severity}
                        </span>
                      </div>
                      <p className="text-slate-200">{a.msg}</p>
                      {a.recommendation && (
                        <p className="text-[11px] text-amber-300/90 flex items-start gap-1">
                          <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                          {a.recommendation}
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Follow-up Q&A Assistant */}
            <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 flex flex-col h-[410px]">
              <div className="flex items-center gap-2 pb-3 border-b border-slate-800">
                <MessageSquare className="w-4 h-4 text-cyan-400" />
                <h2 className="text-sm font-semibold text-white">Ask Drone Analyst</h2>
              </div>

              <div className="flex flex-wrap gap-1.5 py-2.5">
                {QUICK_QUESTIONS.map((qq) => (
                  <button
                    key={qq}
                    onClick={() => handleAsk(qq)}
                    className="text-[11px] px-2 py-1 rounded bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-cyan-300 transition text-left"
                  >
                    {qq}
                  </button>
                ))}
              </div>

              <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
                {qaMessages.length === 0 ? (
                  <p className="text-xs text-slate-500 italic pt-4 text-center">
                    Ask follow-up questions about objects, vehicles, or alerts observed during patrol.
                  </p>
                ) : (
                  qaMessages.map((m, idx) => (
                    <div
                      key={idx}
                      className={`rounded-lg p-2.5 text-xs ${
                        m.role === 'user'
                          ? 'bg-cyan-500/15 border border-cyan-500/30 text-cyan-100 ml-6'
                          : 'bg-slate-950 border border-slate-800 text-slate-200 mr-4'
                      }`}
                    >
                      <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-1">
                        {m.role === 'user' ? 'Operator' : 'Drone Analyst'}
                      </div>
                      <p className="leading-relaxed">{m.text}</p>
                    </div>
                  ))
                )}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAsk();
                }}
                className="flex gap-2 pt-3 border-t border-slate-800 mt-2"
              >
                <input
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask about video events..."
                  className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                />
                <button
                  type="submit"
                  disabled={askingQa}
                  className="px-3 py-2 rounded-lg bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-50 transition"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
          </div>
        </div>
      </main>

      {/* OpenAI API Key Modal */}
      {showKeyModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-cyan-400" />
                Configure OpenAI API Key
              </h3>
              <button
                onClick={() => setShowKeyModal(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              The backend uses <code className="text-cyan-300">gpt-4o-mini</code> for LangGraph
              threat reasoning, session summaries, and follow-up Q&amp;A. Without a key, it runs in
              deterministic Demo Fallback mode.
            </p>
            <form onSubmit={handleSaveApiKey} className="space-y-3">
              <input
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="sk-..."
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
              />
              {keyStatusMsg && <p className="text-xs text-cyan-300">{keyStatusMsg}</p>}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowKeyModal(false)}
                  className="px-3 py-1.5 rounded-lg text-xs bg-slate-800 text-slate-300 hover:bg-slate-700"
                >
                  Close
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400"
                >
                  Connect Key
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
