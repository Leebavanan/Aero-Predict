import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  CircleAlert,
  Cpu,
  Info,
  MapPin,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  SkipBack,
  SkipForward,
  TriangleAlert,
} from "lucide-react";
import { LineChart } from "../components/charts";
import EngineScene from "../components/EngineScene";
import {
  ErrorState,
  Explain,
  InfoNote,
  KpiStrip,
  LoadingBlock,
  MicroBar,
  Panel,
  RangeField,
  Segmented,
  StatusBadge,
  SwitchField,
  cx,
} from "../components/ui";
import { api } from "../lib/api";
import { useAppData } from "../lib/appData";
import { focusFromTwin, getFocusView } from "../lib/componentFocus";
import { normalizeEngineId } from "../lib/engine";
import { ENGINE_MODEL_NOTE } from "../lib/engineModels";
import {
  CHART_COLORS,
  clamp,
  formatNumber,
  formatPercent,
  formatSigned,
  rollingMean,
  statusMeta,
} from "../lib/format";
import { useReducedMotion } from "../lib/hooks";
import { SENSORS, SENSOR_BY_ID, formatSensorValue } from "../lib/sensors";
import { useApi } from "../lib/useApi";

const DEFAULT_ENGINE = "AP-004";
const BASE_STEP_MS = 360;
const SPEEDS = [
  { value: 1, label: "1×" },
  { value: 2, label: "2×" },
  { value: 4, label: "4×" },
];

const FALLBACK_LIMITS = {
  horizon_cycles: { min: 15, max: 120, default: 60, step: 5 },
  degradation_rate: { min: 0.25, max: 2.5, default: 1.0, step: 0.05 },
  noise_scale: { min: 0.0, max: 2.5, default: 1.0, step: 0.05 },
  injection_severity: { min: 0.25, max: 2.5, default: 1.0, step: 0.05 },
};

const FALLBACK_FAULT = {
  id: "hpc_distress",
  label: "HPC distress shock",
  description:
    "Abrupt upward shift in turbine temperatures and HPC static pressure with a bypass-ratio shift, followed by a short ramp. Approximates the strongest degradation directions seen in the FD001 training data.",
  shock_pct: { s2: 0.25, s3: 0.45, s4: 0.95, s11: 0.65, s12: 0.2, s15: 0.45 },
  ramp_cycles: 3,
};

const EVENT_TONE = {
  start: "healthy",
  injection: "critical",
  status: "warning",
  anomaly: "warning",
};

function buildPayload(config) {
  const horizon = Number(config.horizon_cycles);
  return {
    engine_id: config.engine_id,
    horizon_cycles: horizon,
    degradation_rate: Number(config.degradation_rate),
    noise_scale: Number(config.noise_scale),
    injection: config.inject
      ? {
          fault: config.fault,
          at_cycle: clamp(Math.round(Number(config.at_cycle)), 1, horizon),
          severity: Number(config.severity),
        }
      : null,
  };
}

function configKey(payload) {
  return JSON.stringify({
    engine_id: payload.engine_id,
    horizon_cycles: Number(payload.horizon_cycles),
    degradation_rate: Number(payload.degradation_rate),
    noise_scale: Number(payload.noise_scale),
    injection: payload.injection
      ? {
          fault: payload.injection.fault,
          at_cycle: Number(payload.injection.at_cycle),
          severity: Number(payload.injection.severity),
        }
      : null,
  });
}

function compactTick(value) {
  const magnitude = Math.abs(value);
  if (magnitude >= 1000) return formatNumber(value, 0);
  if (magnitude >= 100) return formatNumber(value, 1);
  if (magnitude >= 10) return formatNumber(value, 1);
  if (magnitude >= 1) return formatNumber(value, 2);
  return formatNumber(value, 3);
}

function eventColor(event) {
  if (event.type === "injection") return CHART_COLORS.red;
  if (event.type === "status") return statusMeta(event.severity).color;
  if (event.type === "anomaly") {
    return event.severity === "warning" ? statusMeta("warning").color : statusMeta("monitor").color;
  }
  return statusMeta("healthy").color;
}

function eventTone(event) {
  if (event.type === "start") return "healthy";
  if (event.type === "injection") return "critical";
  if (event.type === "status") return statusMeta(event.severity).label.toLowerCase();
  if (event.type === "anomaly") return event.severity === "warning" ? "warning" : "neutral";
  return EVENT_TONE[event.type] || "neutral";
}

function plainEvent(event, result) {
  if (event.type === "start") {
    return {
      title: "Simulation started",
      detail: `Starting estimate: ${formatNumber(result.steps[0]?.predicted_rul, 1)} cycles left.`,
    };
  }
  if (event.type === "injection") {
    return {
      title: "Sudden fault test begins",
      detail: `A compressor distress shock was added at step ${event.step}.`,
    };
  }
  if (event.type === "status") {
    const label = statusMeta(event.severity).label;
    return {
      title: `Condition moves to ${label}`,
      detail: `Estimated cycles left dropped into the ${label.toLowerCase()} range.`,
    };
  }
  if (event.type === "anomaly") {
    if (/cleared/i.test(event.title)) {
      return {
        title: "Readings look typical again",
        detail: "The unusualness score stayed below the review line for several cycles.",
      };
    }
    const score = result.steps[event.step - 1]?.anomaly_score;
    return {
      title: "Readings start to look unusual",
      detail:
        score !== undefined
          ? `The unusualness score reached ${formatNumber(score, 1)} / 100, above the review line of 95.`
          : "The readings moved above the unusualness review line of 95.",
    };
  }
  return { title: event.title, detail: event.detail };
}

export default function TwinPage() {
  const { overview, engineIndex } = useAppData();
  const [searchParams, setSearchParams] = useSearchParams();
  const reducedMotion = useReducedMotion();

  const requested = normalizeEngineId(searchParams.get("engine") || "");
  const initialEngineId = engineIndex[requested] ? requested : DEFAULT_ENGINE;
  const engineList = useMemo(
    () => [...overview.engines].sort((a, b) => b.priority_index - a.priority_index),
    [overview.engines],
  );

  const {
    data: options,
    loading: optionsLoading,
    error: optionsError,
    reload: reloadOptions,
  } = useApi(() => api.twinOptions(), []);

  const [config, setConfig] = useState(() => ({
    engine_id: initialEngineId,
    horizon_cycles: 60,
    degradation_rate: 1.0,
    noise_scale: 1.0,
    inject: false,
    fault: "hpc_distress",
    at_cycle: 20,
    severity: 1.0,
  }));
  const configRef = useRef(config);
  configRef.current = config;

  const [result, setResult] = useState(null);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState(null);
  const [visibleCount, setVisibleCount] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [sensor, setSensor] = useState("s4");
  const [selectedComponent, setSelectedComponent] = useState(null);
  const [engineDetail, setEngineDetail] = useState(null);
  const [engineDetailLoading, setEngineDetailLoading] = useState(false);
  const requestRef = useRef(0);

  const runTwin = (payload) => {
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    setRunning(true);
    setRunError(null);
    api
      .twinRun(payload)
      .then((data) => {
        if (requestRef.current !== requestId) return;
        setResult(data);
        setVisibleCount(data.steps.length);
        setPlaying(false);
        setRunning(false);
      })
      .catch((error) => {
        if (requestRef.current !== requestId) return;
        setRunError(error);
        setRunning(false);
      });
  };

  // Auto-run the default configuration once on entry.
  useEffect(() => {
    const initialConfig = {
      engine_id: initialEngineId,
      horizon_cycles: 60,
      degradation_rate: 1.0,
      noise_scale: 1.0,
      inject: false,
      fault: "hpc_distress",
      at_cycle: 20,
      severity: 1.0,
    };
    runTwin(buildPayload(initialConfig));
    return () => {
      requestRef.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Playback ticker.
  useEffect(() => {
    if (!playing || !result) return undefined;
    if (visibleCount >= result.steps.length) {
      setPlaying(false);
      return undefined;
    }
    const timer = window.setTimeout(() => {
      setVisibleCount((value) => Math.min(value + 1, result.steps.length));
    }, BASE_STEP_MS / speed);
    return () => window.clearTimeout(timer);
  }, [playing, visibleCount, speed, result]);

  // Stop playback if the user enables reduced motion mid-session.
  useEffect(() => {
    if (reducedMotion) setPlaying(false);
  }, [reducedMotion]);

  // Load the seed engine's model explanation so the 3D clue can include it.
  const resultEngineId = result?.engine?.engine_id || null;
  useEffect(() => {
    if (!resultEngineId) {
      setEngineDetail(null);
      setEngineDetailLoading(false);
      return undefined;
    }
    let cancelled = false;
    setEngineDetail(null);
    setEngineDetailLoading(true);
    api
      .engine(resultEngineId)
      .then((detail) => {
        if (cancelled) return;
        setEngineDetail(detail);
        setEngineDetailLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setEngineDetail(null);
        setEngineDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [resultEngineId]);

  // A fresh run starts with the strongest clue highlighted rather than a stale pick.
  useEffect(() => {
    setSelectedComponent(null);
  }, [result]);

  const limits = options?.limits || FALLBACK_LIMITS;
  const fault = options?.faults?.[0] || FALLBACK_FAULT;
  const sensorList = options?.sensors || SENSORS;

  const draftPayload = buildPayload(config);
  const dirty = Boolean(result) && configKey(draftPayload) !== configKey({ ...result.config, engine_id: result.engine.engine_id });

  const updateConfig = (patch) => {
    setConfig((previous) => {
      const next = { ...previous, ...patch };
      if (patch.horizon_cycles !== undefined) {
        next.horizon_cycles = patch.horizon_cycles;
        next.at_cycle = clamp(previous.at_cycle, 1, patch.horizon_cycles);
      }
      if (patch.at_cycle !== undefined) {
        next.at_cycle = clamp(patch.at_cycle, 1, next.horizon_cycles);
      }
      return next;
    });
  };

  const handleEngineChange = (nextId) => {
    const normalized = normalizeEngineId(nextId);
    if (!engineIndex[normalized]) return;
    const next = new URLSearchParams(searchParams);
    next.set("engine", normalized);
    setSearchParams(next, { replace: true });
    updateConfig({ engine_id: normalized });
  };

  const resetConfig = () => {
    setConfig((previous) => ({
      engine_id: previous.engine_id,
      horizon_cycles: 60,
      degradation_rate: 1.0,
      noise_scale: 1.0,
      inject: false,
      fault: "hpc_distress",
      at_cycle: 20,
      severity: 1.0,
    }));
  };

  const submit = (event) => {
    event.preventDefault();
    runTwin(draftPayload);
  };

  const steps = result?.steps || [];
  const total = steps.length;
  const safeVisible = total ? clamp(visibleCount || total, 1, total) : 0;
  const current = total ? steps[safeVisible - 1] : null;
  const atEnd = total > 0 && safeVisible >= total;

  const togglePlay = () => {
    if (!result || reducedMotion) return;
    if (playing) {
      setPlaying(false);
      return;
    }
    if (atEnd) setVisibleCount(1);
    setPlaying(true);
  };

  const restart = () => {
    setPlaying(false);
    setVisibleCount(1);
  };

  const jumpToEnd = () => {
    setPlaying(false);
    setVisibleCount(total);
  };

  const scrub = (value) => {
    setPlaying(false);
    setVisibleCount(clamp(value, 1, total));
  };

  const selectComponent = (id) => {
    if (!focus?.components?.some((component) => component.id === id)) return;
    setSelectedComponent((previous) => (previous === id ? null : id));
  };

  const draftEngine = engineIndex[config.engine_id] || overview.engines[0];
  const engineLastCycle = draftEngine?.last_cycle || draftEngine?.observed_cycles || 0;

  // Only use the explanation if it belongs to the engine currently shown.
  const seedDetail =
    engineDetail && result && engineDetail.engine?.engine_id === result.engine.engine_id ? engineDetail : null;

  // Derived views for the rendered result, truncated to the playback position.
  const view = useMemo(() => {
    if (!result || !total) return null;
    const shown = steps.slice(0, safeVisible);
    const cycles = shown.map((step) => step.cycle);
    const now = shown[shown.length - 1];
    const injectionEvent = result.events.find((event) => event.type === "injection");
    const injectionCycle = injectionEvent
      ? steps[injectionEvent.step - 1]?.cycle ?? result.seed.last_cycle + injectionEvent.step
      : null;
    const markerVisible = injectionEvent && injectionEvent.step <= safeVisible;
    const xMarkers = markerVisible
      ? [{ value: injectionCycle, label: "Fault test starts", color: CHART_COLORS.red }]
      : [];
    const visibleEvents = result.events.filter((event) => event.step <= safeVisible);
    const sensorHistoryFull = result.sensor_history[sensor] || [];
    const sensorHistory = sensorHistoryFull.slice(0, safeVisible);
    const sensorSmooth = rollingMean(sensorHistory, 5);
    const sensorBaseline = result.sensor_baseline[sensor];
    return {
      shown,
      cycles,
      now,
      injectionEvent,
      injectionCycle,
      xMarkers,
      visibleEvents,
      sensorHistory,
      sensorSmooth,
      sensorBaseline,
    };
  }, [result, steps, total, safeVisible, sensor]);

  // Live "where are the clues?" focus for the 3D cutaway and critical-point panel.
  const focus = useMemo(
    () =>
      result
        ? focusFromTwin({ result, stepIndex: Math.max(0, safeVisible - 1), engineDetail: seedDetail })
        : null,
    [result, safeVisible, seedDetail],
  );
  const focusView = useMemo(() => getFocusView(focus, selectedComponent), [focus, selectedComponent]);
  const focusIsExplicit = Boolean(selectedComponent) && Boolean(focus);
  const activeFocusId = selectedComponent || focus?.topId || null;

  const faultTags = Object.entries(fault.shock_pct || {}).map(([sensorId, pct]) => ({
    sensor: sensorId,
    tag: SENSOR_BY_ID[sensorId]?.tag || sensorId.toUpperCase(),
    pct,
  }));

  const activeSensorMeta = sensorList.find((item) => item.sensor === sensor) || SENSOR_BY_ID[sensor] || SENSORS[0];

  const resultKpis = useMemo(() => {
    if (!result) return [];
    const { initial, final, seed, events } = result;
    const change = final.predicted_rul - initial.predicted_rul;
    const bandChanges = events.filter((event) => event.type === "status").length;
    const anomalyRaises = events.filter((event) => event.type === "anomaly" && /raised/i.test(event.title)).length;
    return [
      {
        label: "Starting estimate",
        value: formatNumber(seed.predicted_rul, 1),
        unit: "cycles",
        sub: `${seed.engine_id} · cycle ${seed.last_cycle} · ${statusMeta(seed.status).label}`,
      },
      {
        label: "First simulated cycle",
        value: formatNumber(initial.predicted_rul, 1),
        unit: "cycles",
        sub: `Cycle ${initial.cycle} · ${statusMeta(initial.status).label}`,
      },
      {
        label: "Final simulated cycle",
        value: formatNumber(final.predicted_rul, 1),
        unit: "cycles",
        tone: final.status,
        sub: `Cycle ${final.cycle} · likely ${formatNumber(final.rul_lower, 1)}–${formatNumber(final.rul_upper, 1)}`,
      },
      {
        label: "Projected change",
        value: formatSigned(change, 1),
        unit: "cycles",
        tone: change < 0 ? "critical" : "healthy",
        sub: "first simulated cycle → final",
      },
      {
        label: "Condition changes",
        value: bandChanges,
        unit: bandChanges === 1 ? "change" : "changes",
        tone: bandChanges > 0 ? "warning" : "healthy",
        sub: `Ends ${statusMeta(final.status).label.toLowerCase()}`,
      },
      {
        label: "Unusualness notices",
        value: anomalyRaises,
        unit: anomalyRaises === 1 ? "notice" : "notices",
        tone: anomalyRaises > 0 ? "warning" : "healthy",
        sub: `Final score ${formatNumber(final.anomaly_score, 1)} / 100`,
      },
    ];
  }, [result]);

  const header = (
    <header className="page-head">
      <div className="page-head-main">
        <p className="eyebrow">Digital twin</p>
        <h1 className="page-title">Watch the engine run forward — and see where clues build</h1>
        <p className="page-desc">
          Run a simulated engine forward cycle by cycle. The 3D cutaway brings the engine to life and points to the
          area that deserves a closer look first, based on how the readings move.
        </p>
        <div className="page-meta">
          <span>
            <i aria-hidden="true" /> A data-driven simulation test
            <i aria-hidden="true">·</i>
            Not a physics model
            <i aria-hidden="true">·</i>
            Same settings always give the same result
          </span>
        </div>
      </div>
      <div className="page-actions">
        <Link to={`/scenario?engine=${config.engine_id}`} className="btn btn-secondary">
          <Activity size={15} aria-hidden="true" /> Try a what-if
        </Link>
        <Link to={`/engines/${config.engine_id}`} className="btn btn-secondary">
          Open {config.engine_id} <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </div>
    </header>
  );

  const chartMarkers = view?.xMarkers || [];
  const legendBase = [
    { label: "Estimated cycles left", color: CHART_COLORS.navy },
    { label: "Likely range", color: CHART_COLORS.navy, swatch: "band" },
    { label: "Watch ≤ 80", color: CHART_COLORS.blue, dashed: true },
    { label: "Plan soon ≤ 45", color: CHART_COLORS.amber, dashed: true },
    { label: "Act soon ≤ 20", color: CHART_COLORS.red, dashed: true },
  ];
  if (chartMarkers.length) legendBase.push({ label: "Fault test starts", color: CHART_COLORS.red, dashed: true, swatch: "marker" });

  const anomalyLegend = [
    { label: "Unusualness score (0–100)", color: CHART_COLORS.orange },
    { label: "Review line 95", color: CHART_COLORS.red, dashed: true },
  ];
  if (chartMarkers.length) anomalyLegend.push({ label: "Fault test starts", color: CHART_COLORS.red, dashed: true, swatch: "marker" });

  const sensorUnit = activeSensorMeta.unit && activeSensorMeta.unit !== "—" ? activeSensorMeta.unit : "";
  const sensorLatest = view?.sensorHistory[view.sensorHistory.length - 1];
  const sensorBaseline = view?.sensorBaseline;
  const sensorChangePct =
    Number.isFinite(Number(sensorLatest)) && Number(sensorBaseline)
      ? ((Number(sensorLatest) - Number(sensorBaseline)) / Number(sensorBaseline)) * 100
      : null;

  const resultInjectionSummary = (() => {
    if (!result) return "";
    const injection = result.config.injection;
    if (!injection) return "no sudden fault test";
    return `compressor distress shock at step ${injection.at_cycle}, strength ${Number(injection.severity).toFixed(2)}×`;
  })();

  return (
    <div className="page-flow twin-page">
      {header}

      <InfoNote tone="warning" icon={TriangleAlert} className="twin-disclaimer">
        <strong>A data-driven simulation test — not a physics-based twin.</strong> This test learns average wear
        patterns from simulated NASA training data. It does not solve engine physics and cannot certify an engine, a
        maintenance interval or a flight decision. Use it to explore how the checks respond to wear, noise and a
        sudden fault test — and where the 3D clue points.
      </InfoNote>

      <div className="twin-layout">
        {/* ---------------------------------------------------------------- */}
        {/* Configuration                                                    */}
        {/* ---------------------------------------------------------------- */}
        <form className="twin-config" onSubmit={submit} noValidate>
          <Panel
            kicker="Simulation setup"
            title="Shape the test"
            description="Change any setting, then run to update the projection, the 3D view and the event log together."
          >
            <Explain>
              You control how fast the engine wears, how noisy the readings are and whether a sudden fault is added.
              The 3D cutaway colours follow whatever you set.
            </Explain>

            {optionsError && (
              <div className="inline-error twin-options-error">
                <ErrorState
                  compact
                  title="Extra options could not be loaded"
                  message="Built-in defaults are being used for the sliders and fault details."
                  onRetry={reloadOptions}
                />
              </div>
            )}

            <div className="form-section">
              <div className="field">
                <label className="field-label" htmlFor="twin-engine">
                  Engine
                </label>
                <select
                  id="twin-engine"
                  className="select"
                  value={config.engine_id}
                  onChange={(event) => handleEngineChange(event.target.value)}
                >
                  {engineList.map((item) => (
                    <option key={item.engine_id} value={item.engine_id}>
                      {item.engine_id} · {item.registration} · {item.base} · {formatNumber(item.predicted_rul, 1)} cycles left
                    </option>
                  ))}
                </select>
                <div className="engine-mini glass-soft">
                  <div className="engine-mini-main">
                    <span className="engine-id">{draftEngine.engine_id}</span>
                    <StatusBadge status={draftEngine.status} compact />
                  </div>
                  <div className="engine-mini-grid">
                    <span>
                      <small>Tail and side</small>
                      <strong>
                        {draftEngine.registration} · {draftEngine.position}
                      </strong>
                    </span>
                    <span>
                      <small>Last real cycle</small>
                      <strong>{draftEngine.last_cycle}</strong>
                    </span>
                    <span>
                      <small>Cycles left</small>
                      <strong>{formatNumber(draftEngine.predicted_rul, 1)}</strong>
                    </span>
                    <span>
                      <small>Health</small>
                      <strong>{formatNumber(draftEngine.health_index, 1)}</strong>
                    </span>
                  </div>
                </div>
                <p className="field-hint">
                  The simulation starts from this engine&apos;s last 20 real readings. The same engine and settings
                  always produce the same story.
                </p>
              </div>
            </div>

            <div className="form-section twin-control-block">
              <RangeField
                id="twin-horizon"
                label="How far ahead"
                labelSuffix="simulated cycles"
                value={config.horizon_cycles}
                display={`${config.horizon_cycles} cycles`}
                min={limits.horizon_cycles.min}
                max={limits.horizon_cycles.max}
                step={limits.horizon_cycles.step || 5}
                onChange={(value) => updateConfig({ horizon_cycles: value })}
                hint="How many future cycles to generate, from 15 to 120."
              />
              <RangeField
                id="twin-rate"
                label="How fast it wears"
                labelSuffix="×"
                value={config.degradation_rate}
                display={`${Number(config.degradation_rate).toFixed(2)}×`}
                min={limits.degradation_rate.min}
                max={limits.degradation_rate.max}
                step={limits.degradation_rate.step || 0.05}
                origin={limits.degradation_rate.default}
                onChange={(value) => updateConfig({ degradation_rate: value })}
                hint="Wear added each cycle. 1.00× follows the average pace of the training engines."
              />
              <RangeField
                id="twin-noise"
                label="Reading noise"
                labelSuffix="×"
                value={config.noise_scale}
                display={`${Number(config.noise_scale).toFixed(2)}×`}
                min={limits.noise_scale.min}
                max={limits.noise_scale.max}
                step={limits.noise_scale.step || 0.05}
                origin={limits.noise_scale.default}
                onChange={(value) => updateConfig({ noise_scale: value })}
                hint="How much the readings jitter from cycle to cycle. 0.00× gives perfectly smooth readings."
              />
            </div>

            <div className="form-section twin-injection">
              <SwitchField
                id="twin-inject"
                checked={config.inject}
                onChange={(checked) => updateConfig({ inject: checked })}
                label="Add a sudden fault test"
                description="Inject a mid-run shock to see whether the model and the 3D clue respond."
              />
              {config.inject && (
                <div className="twin-injection-body">
                  {!optionsLoading && (options?.faults?.length || 0) > 1 ? (
                    <div className="field">
                      <label className="field-label" htmlFor="twin-fault">
                        Fault type
                      </label>
                      <select
                        id="twin-fault"
                        className="select select-sm"
                        value={config.fault}
                        onChange={(event) => updateConfig({ fault: event.target.value })}
                      >
                        {(options?.faults || []).map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div className="fault-card glass-soft">
                      <div className="fault-card-head">
                        <ShieldAlert size={15} aria-hidden="true" />
                        <strong>Compressor distress shock</strong>
                      </div>
                      <p>
                        A sudden jump in temperatures and pressure around the high-pressure compressor, followed by a
                        short ramp. It mimics the main wear pattern in the training data.
                      </p>
                    </div>
                  )}
                  <div className="fault-tags" aria-label="Shock size on each reading">
                    {faultTags.map((item) => (
                      <span className="fault-tag" key={item.sensor}>
                        <b>{item.tag}</b> +{Number(item.pct).toFixed(2)}%
                      </span>
                    ))}
                    <span className="fault-ramp">then a {fault.ramp_cycles}-cycle ramp</span>
                  </div>
                  <RangeField
                    id="twin-inject-cycle"
                    label="Start the shock at"
                    labelSuffix={`engine cycle ${engineLastCycle + config.at_cycle}`}
                    value={config.at_cycle}
                    display={`Step ${config.at_cycle}`}
                    min={1}
                    max={config.horizon_cycles}
                    step={1}
                    onChange={(value) => updateConfig({ at_cycle: value })}
                    hint={`This is engine cycle ${engineLastCycle + config.at_cycle} on this projection.`}
                  />
                  <RangeField
                    id="twin-inject-severity"
                    label="Shock strength"
                    labelSuffix="×"
                    value={config.severity}
                    display={`${Number(config.severity).toFixed(2)}×`}
                    min={limits.injection_severity.min}
                    max={limits.injection_severity.max}
                    step={limits.injection_severity.step || 0.05}
                    origin={limits.injection_severity.default}
                    onChange={(value) => updateConfig({ severity: value })}
                    hint="Scales every reading jump in the shock. 1.00× is the calibrated default."
                  />
                </div>
              )}
            </div>

            <div className="form-section form-actions">
              <button
                type="submit"
                className={cx("btn btn-primary btn-block", dirty && "has-changes")}
                disabled={running}
              >
                {running ? (
                  <>
                    <span className="spinner spinner-sm" aria-hidden="true" /> Running simulation…
                  </>
                ) : (
                  <>
                    <Play size={15} aria-hidden="true" /> Run simulation
                  </>
                )}
              </button>
              <button type="button" className="btn btn-ghost btn-block" onClick={resetConfig} disabled={running}>
                <RotateCcw size={14} aria-hidden="true" /> Reset parameters
              </button>
              {dirty && (
                <p className="dirty-note" role="status">
                  <CircleAlert size={14} aria-hidden="true" /> Configuration changed — run to update the projection.
                  The screens still show the previous run.
                </p>
              )}
            </div>

            <div className="twin-profile-note">
              <p>
                <Cpu size={14} aria-hidden="true" /> Based on {options?.profile?.train_engines || 100} training engines
                {" · "}
                {sensorList.length} readings{" · "}
                unusualness review line {formatNumber(options?.anomaly_flag_threshold ?? 95, 0)}
              </p>
            </div>
          </Panel>
        </form>

        {/* ---------------------------------------------------------------- */}
        {/* Stage                                                            */}
        {/* ---------------------------------------------------------------- */}
        <div className="twin-stage">
          {!result && running && (
            <Panel kicker="Simulation" title="Running the test">
              <LoadingBlock label="Generating simulated cycles and scoring each one…" minHeight={320} />
            </Panel>
          )}

          {!result && !running && runError && (
            <Panel kicker="Simulation" title="The simulation could not run">
              <ErrorState
                title="We couldn't run the digital twin"
                message={runError.message}
                onRetry={() => runTwin(draftPayload)}
                retryLabel="Run simulation"
              />
            </Panel>
          )}

          {!result && !running && !runError && (
            <Panel kicker="Simulation" title="Nothing to show yet">
              <p className="muted">Choose an engine and run the simulation to see the 3D cutaway and projection.</p>
            </Panel>
          )}

          {result && view && current && focus && focusView && (
            <>
              <KpiStrip items={resultKpis} columns={6} className="twin-kpis" />

              <Panel
                className={cx("twin-projection", running && "is-refreshing")}
                kicker="Live simulation"
                title={`${result.engine.engine_id} · ${total}-cycle projection`}
                description={`${result.engine.registration} · ${result.engine.position} · ${result.engine.base} base. Wear ${Number(
                  result.config.degradation_rate,
                ).toFixed(2)}× · noise ${Number(result.config.noise_scale).toFixed(2)}× · ${resultInjectionSummary}.`}
                actions={
                  running ? (
                    <span className="panel-chip is-busy">
                      <span className="spinner spinner-xs" aria-hidden="true" /> Running
                    </span>
                  ) : dirty ? (
                    <span className="panel-chip is-alert">Showing previous run</span>
                  ) : (
                    <span className="panel-chip">
                      {safeVisible} / {total} steps
                    </span>
                  )
                }
              >
                {runError && (
                  <div className="inline-error">
                    <ErrorState
                      compact
                      title="The latest run failed — showing the previous run"
                      message={runError.message}
                      onRetry={() => runTwin(draftPayload)}
                      retryLabel="Retry"
                    />
                  </div>
                )}

                {/* Playback controls */}
                <div className="playback" role="group" aria-label="Playback controls">
                  <div className="playback-buttons">
                    <button
                      type="button"
                      className="icon-btn icon-btn-bordered"
                      onClick={restart}
                      aria-label="Restart at first step"
                      title="Restart at first step"
                    >
                      <SkipBack size={16} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm playback-main"
                      onClick={togglePlay}
                      disabled={reducedMotion}
                      title={
                        reducedMotion
                          ? "Playback is disabled because reduced motion is enabled"
                          : atEnd && !playing
                            ? "Replay from the first step"
                            : undefined
                      }
                    >
                      {playing ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
                      {playing ? "Pause" : atEnd ? "Replay" : "Play"}
                    </button>
                    <button
                      type="button"
                      className="icon-btn icon-btn-bordered"
                      onClick={jumpToEnd}
                      aria-label="Jump to final step"
                      title="Jump to final step"
                      disabled={atEnd}
                    >
                      <SkipForward size={16} aria-hidden="true" />
                    </button>
                  </div>

                  <div className="playback-scrub">
                    <label htmlFor="twin-scrub" className="sr-only">
                      Move through simulation steps
                    </label>
                    <input
                      id="twin-scrub"
                      className="range-input"
                      type="range"
                      min={1}
                      max={total}
                      step={1}
                      value={safeVisible}
                      onChange={(event) => scrub(Number(event.target.value))}
                      style={{
                        "--range-from": "0%",
                        "--range-to": `${((safeVisible - 1) / Math.max(total - 1, 1)) * 100}%`,
                      }}
                      aria-valuetext={`Step ${safeVisible} of ${total}, engine cycle ${current.cycle}`}
                    />
                    <div className="playback-readout">
                      <span>
                        Step <b>{String(safeVisible).padStart(2, "0")}</b> / {total}
                      </span>
                      <span>
                        Engine cycle <b>{current.cycle}</b>
                      </span>
                    </div>
                  </div>

                  <div className="playback-speed">
                    <span className="playback-speed-label" id="twin-speed-label">
                      Speed
                    </span>
                    <Segmented options={SPEEDS} value={speed} onChange={setSpeed} ariaLabel="Playback speed" />
                  </div>
                </div>
                {reducedMotion && (
                  <p className="playback-reduced-note">
                    Playback is off because reduced motion is enabled on your device. Drag the bar or use the step
                    buttons to move through the projection.
                  </p>
                )}

                {/* 3D component check + live critical point */}
                <div className="twin-3d-lab">
                  <div className="twin-3d-stage">
                    <EngineScene
                      key={focus.model.id}
                      focus={focus}
                      selectedId={selectedComponent}
                      onSelect={selectComponent}
                      playing={playing && !reducedMotion}
                      speed={speed}
                      step={safeVisible}
                    />

                    <div className="component-chips" role="group" aria-label="Choose an engine area to inspect">
                      {focus.components.map((component) => (
                        <button
                          key={component.id}
                          type="button"
                          className={cx(
                            "component-chip",
                            activeFocusId === component.id && "is-active",
                            focus.hasClear && focus.topId === component.id && "is-top",
                          )}
                          aria-pressed={selectedComponent === component.id}
                          onClick={() => selectComponent(component.id)}
                        >
                          {component.short}
                          {focus.hasClear && focus.topId === component.id && <i>Top clue</i>}
                        </button>
                      ))}
                    </div>

                    <div className="twin-3d-caption">
                      <p className="panel-kicker">3D component check</p>
                      <h3>Where are the clues building?</h3>
                      <p className="twin-3d-explain">
                        Colour and glow show which engine area the readings point to at this step. Drag to turn,
                        scroll to zoom, or click a part of the engine. This cutaway is an illustration, not an
                        engineering drawing.
                      </p>
                      <div className="twin-3d-model" style={{ "--model-accent": focus.model.accent }}>
                        <p className="twin-3d-model-line">
                          <span className="twin-3d-model-chip">
                            <i aria-hidden="true" />
                            {focus.model.id} · {focus.model.architecture}
                          </span>
                          <span className="twin-3d-model-summary">{focus.model.summary}</span>
                        </p>
                        <p className="twin-3d-model-note">{ENGINE_MODEL_NOTE}</p>
                      </div>
                    </div>
                  </div>

                  <aside
                    className={cx("critical-panel glass-soft", `level-${focus.level}`)}
                    aria-live="polite"
                    aria-labelledby="critical-title"
                    data-top={focus.topId}
                    data-level={focus.level}
                  >
                    <div className="critical-head">
                      <p className="panel-kicker">
                        <MapPin size={13} aria-hidden="true" /> Likely critical point
                      </p>
                      <span className="critical-step">
                        Step {safeVisible} · cycle {current.cycle}
                      </span>
                    </div>

                    <div className="critical-title-row">
                      <h3 id="critical-title" className="critical-title">
                        {focusView.title}
                      </h3>
                      <span className="focus-badge">{focusView.badge}</span>
                    </div>
                    {(focus.hasClear || focusIsExplicit) && (
                      <p className="critical-role">{focusView.selected.role}</p>
                    )}
                    <p className="critical-body">{focusView.body}</p>

                    <div className="critical-evidence">
                      <div className="focus-evidence-head">
                        <span>Strength of the clues</span>
                        <b className="critical-evidence-value">{Math.round(focus.evidence)} / 100</b>
                      </div>
                      <div className="focus-evidence-track" aria-hidden="true">
                        <span style={{ width: `${Math.min(100, focus.evidence)}%` }} />
                      </div>
                      <div className="critical-evidence-scale" aria-hidden="true">
                        <span>Balanced</span>
                        <span>Worth watching</span>
                        <span>Look here</span>
                      </div>
                    </div>

                    {focus.signals.length > 0 ? (
                      <div className="critical-signals">
                        <p className="critical-subhead">Readings that moved most</p>
                        <ul>
                          {focus.signals.map((signal) => (
                            <li key={signal.sensor}>
                              <b>{signal.tag}</b>
                              <span>{signal.name}</span>
                              <em>{formatSigned(signal.changePct, 2, "%")}</em>
                            </li>
                          ))}
                        </ul>
                        <p className="critical-note">
                          Compared with this engine&apos;s starting level at the current step.
                        </p>
                      </div>
                    ) : (
                      <p className="critical-signals-empty">
                        No reading has moved far enough from its starting level to single out an area yet.
                      </p>
                    )}

                    <div className="component-breakdown">
                      <p className="critical-subhead">Share of the clues by area</p>
                      <ul className="component-list">
                        {[...focus.components]
                          .sort((a, b) => a.rank - b.rank)
                          .map((component) => (
                            <li key={component.id}>
                              <button
                                type="button"
                                className={cx(
                                  "component-row",
                                  activeFocusId === component.id && "is-active",
                                  focus.hasClear && focus.topId === component.id && "is-top",
                                )}
                                aria-pressed={selectedComponent === component.id}
                                data-component={component.id}
                                onClick={() => selectComponent(component.id)}
                              >
                                <span className="component-row-name">
                                  <i>{component.rank}</i>
                                  {component.short}
                                  {focus.hasClear && focus.topId === component.id && <em>Top clue</em>}
                                </span>
                                <span className="component-row-track" aria-hidden="true">
                                  <span style={{ width: `${Math.max(component.share, 2)}%` }} />
                                </span>
                                <b>{Math.round(component.share)}%</b>
                              </button>
                            </li>
                          ))}
                      </ul>
                    </div>

                    <p className="critical-caveat">
                      <Info size={13} aria-hidden="true" />
                      <span>
                        This is a data-driven clue from sensor readings and model sensitivity — an illustration, not
                        a physical diagnosis. The dataset simulates one wear mode, so treat the area as a prompt for
                        inspection, not a finding.
                      </span>
                    </p>
                    {engineDetailLoading && (
                      <p className="critical-loading">Adding this engine&apos;s own model detail…</p>
                    )}
                  </aside>
                </div>

                {/* Current step readout */}
                <div className={cx("twin-now", `tone-${current.status}`)} aria-live={playing ? "off" : "polite"}>
                  <div className="twin-now-head">
                    <div className="twin-now-title">
                      <span className="twin-now-kicker">
                        At step {current.step} · engine cycle {current.cycle}
                      </span>
                      <div className="twin-now-status">
                        <StatusBadge status={current.status} />
                        {current.anomaly_flag && (
                          <span className="twin-now-flag">
                            <TriangleAlert size={13} aria-hidden="true" /> Readings look unusual
                          </span>
                        )}
                        {current.injected && (
                          <span className="twin-now-flag is-injected">
                            <ShieldAlert size={13} aria-hidden="true" /> Fault test active
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="twin-now-rec">
                      <span>Suggested next step</span>
                      <strong>{current.recommendation.title}</strong>
                      <em>{current.recommendation.window}</em>
                    </div>
                  </div>

                  <div className="twin-now-metrics">
                    <div className="twin-metric is-primary">
                      <span>Cycles left</span>
                      <strong>
                        {formatNumber(current.predicted_rul, 1)}
                        <small>cycles</small>
                      </strong>
                      <em>
                        likely {formatNumber(current.rul_lower, 1)}–{formatNumber(current.rul_upper, 1)}
                      </em>
                    </div>
                    <div className="twin-metric">
                      <span>Engine health</span>
                      <strong>
                        {formatNumber(current.health_index, 1)}
                        <small>/ 100</small>
                      </strong>
                      <MicroBar value={current.health_index} tone={current.status === "healthy" ? "healthy" : current.status} />
                    </div>
                    <div className="twin-metric">
                      <span>Unusualness score</span>
                      <strong>
                        {formatNumber(current.anomaly_score, 1)}
                        <small>/ 100</small>
                      </strong>
                      <MicroBar value={current.anomaly_score} tone={current.anomaly_flag ? "critical" : "monitor"} />
                    </div>
                    <div className="twin-metric">
                      <span>Urgency score</span>
                      <strong>
                        {formatNumber(current.priority_index, 1)}
                        <small>/ 100</small>
                      </strong>
                      <MicroBar value={current.priority_index} tone={current.status === "healthy" ? "healthy" : current.status} />
                    </div>
                    <div className="twin-metric">
                      <span>Risk within 30 cycles</span>
                      <strong>{formatPercent(current.failure_probability_30, 1)}</strong>
                      <em>
                        10 cycles {formatPercent(current.failure_probability_10, 1)} · 60 cycles{" "}
                        {formatPercent(current.failure_probability_60, 1)}
                      </em>
                    </div>
                  </div>
                  <p className="twin-now-detail">{current.recommendation.detail}</p>
                </div>
              </Panel>

              <Panel
                className="twin-charts-panel"
                kicker="Projection over time"
                title="How the estimates unfold"
              >
                <Explain>
                  Each point is one simulated cycle scored by the saved model. The shaded band is the likely range
                  eight times out of ten. Play or drag the bar above to move through time.
                </Explain>

                <div className="twin-chart-block">
                  <h3 className="subhead">
                    Cycles left over the projection <span>one point per simulated cycle</span>
                  </h3>
                  <LineChart
                    xValues={view.cycles}
                    series={[
                      {
                        name: "Estimated cycles left",
                        values: view.shown.map((step) => step.predicted_rul),
                        color: CHART_COLORS.navy,
                        strokeWidth: 2.4,
                      },
                    ]}
                    bands={[
                      {
                        lower: view.shown.map((step) => step.rul_lower),
                        upper: view.shown.map((step) => step.rul_upper),
                        color: CHART_COLORS.navy,
                        opacity: 0.1,
                      },
                    ]}
                    thresholds={[
                      { value: 80, label: "Watch ≤ 80", color: CHART_COLORS.blue },
                      { value: 45, label: "Plan soon ≤ 45", color: CHART_COLORS.amber },
                      { value: 20, label: "Act soon ≤ 20", color: CHART_COLORS.red },
                    ]}
                    xMarkers={chartMarkers}
                    legendItems={legendBase}
                    height={300}
                    yDomain={[0, 125]}
                    yTicks={[0, 25, 50, 75, 100, 125]}
                    yTickFormat={(value) => formatNumber(value, 0)}
                    xTickFormat={(value) => `C${value}`}
                    tooltipTitle={(cycle) => `Engine cycle ${cycle}`}
                    valueSuffix=" cycles"
                    ariaLabel={`Estimated cycles left over the projection for ${result.engine.engine_id}`}
                  />
                </div>

                <div className="twin-chart-block">
                  <h3 className="subhead">
                    Unusualness score over the projection <span>how unlike normal operation the readings look</span>
                  </h3>
                  <LineChart
                    xValues={view.cycles}
                    series={[
                      {
                        name: "Unusualness score",
                        values: view.shown.map((step) => step.anomaly_score),
                        color: CHART_COLORS.orange,
                        strokeWidth: 2.2,
                      },
                    ]}
                    thresholds={[{ value: 95, label: "Review line 95", color: CHART_COLORS.red }]}
                    xMarkers={chartMarkers}
                    legendItems={anomalyLegend}
                    height={230}
                    yDomain={[0, 100]}
                    yTicks={[0, 25, 50, 75, 100]}
                    yTickFormat={(value) => formatNumber(value, 0)}
                    xTickFormat={(value) => `C${value}`}
                    tooltipTitle={(cycle) => `Engine cycle ${cycle}`}
                    valueSuffix=" / 100"
                    ariaLabel={`Unusualness score over the projection for ${result.engine.engine_id}`}
                  />
                </div>
              </Panel>

              <div className="grid twin-lower">
                <Panel
                  className="twin-sensor-panel"
                  kicker="Reading trace"
                  title="How one reading changes"
                  actions={
                    <div className="sensor-select-wrap">
                      <label className="sr-only" htmlFor="twin-sensor">
                        Choose a reading
                      </label>
                      <select
                        id="twin-sensor"
                        className="select select-sm"
                        value={sensor}
                        onChange={(event) => setSensor(event.target.value)}
                      >
                        {sensorList.map((item) => (
                          <option key={item.sensor} value={item.sensor}>
                            {item.tag} · {item.short}
                          </option>
                        ))}
                      </select>
                    </div>
                  }
                >
                  <Explain>
                    Pick a reading to see its simulated value up to the current step, compared with this engine&apos;s
                    starting level.
                  </Explain>
                  <div className="sensor-trace-facts">
                    <span>
                      At cycle <b>{current.cycle}</b>{" "}
                      {Number.isFinite(Number(sensorLatest)) ? (
                        <>
                          <b>{formatSensorValue(sensorLatest)}</b> {sensorUnit}
                        </>
                      ) : (
                        "—"
                      )}
                    </span>
                    <span>
                      Starting level <b>{formatSensorValue(sensorBaseline)}</b> {sensorUnit}
                    </span>
                    <span className={cx(sensorChangePct > 0 && "is-up", sensorChangePct < 0 && "is-down")}>
                      Change <b>{formatSigned(sensorChangePct, 2, "%")}</b>
                    </span>
                  </div>
                  <LineChart
                    xValues={view.cycles}
                    series={[
                      {
                        name: "Simulated reading",
                        values: view.sensorHistory,
                        color: CHART_COLORS.navy,
                        strokeWidth: 2,
                      },
                      {
                        name: "5-cycle average",
                        values: view.sensorSmooth,
                        color: CHART_COLORS.orange,
                        strokeWidth: 2,
                        dashed: true,
                      },
                    ]}
                    thresholds={
                      Number.isFinite(Number(sensorBaseline))
                        ? [{ value: Number(sensorBaseline), color: CHART_COLORS.slate }]
                        : []
                    }
                    xMarkers={chartMarkers}
                    legendItems={[
                      { label: "Simulated reading", color: CHART_COLORS.navy },
                      { label: "5-cycle average", color: CHART_COLORS.orange, dashed: true },
                      ...(Number.isFinite(Number(sensorBaseline))
                        ? [{ label: "Starting level", color: CHART_COLORS.slate, dashed: true }]
                        : []),
                      ...(chartMarkers.length
                        ? [{ label: "Fault test starts", color: CHART_COLORS.red, dashed: true, swatch: "marker" }]
                        : []),
                    ]}
                    height={264}
                    yTickFormat={compactTick}
                    xTickFormat={(value) => `C${value}`}
                    tooltipTitle={(cycle) => `${activeSensorMeta.tag} · engine cycle ${cycle}`}
                    valueSuffix={sensorUnit ? ` ${sensorUnit}` : ""}
                    valueDigits={2}
                    ariaLabel={`${activeSensorMeta.name} simulated trace for ${result.engine.engine_id}`}
                  />
                  <p className="panel-footnote">
                    {activeSensorMeta.name} ({activeSensorMeta.tag}). Values are simulated and inherit the noise and
                    wear assumptions of the training data.
                  </p>
                </Panel>

                <Panel
                  className="twin-events-panel"
                  kicker="Event log"
                  title="What the checks raised"
                  description={`${view.visibleEvents.length} of ${result.events.length} events so far, newest first.`}
                >
                  <Explain>
                    Notices appear when the simulation starts, a fault test begins, the condition band changes, or
                    the readings start to look unusual.
                  </Explain>
                  <ol className="event-log">
                    {[...view.visibleEvents].reverse().map((event, index) => {
                      const copy = plainEvent(event, result);
                      return (
                        <li
                          key={`${event.step}-${event.type}-${event.title}-${index}`}
                          className={cx("event-item", `tone-${eventTone(event)}`)}
                        >
                          <span className="event-dot" style={{ background: eventColor(event) }} aria-hidden="true" />
                          <div className="event-main">
                            <div className="event-top">
                              <strong>{copy.title}</strong>
                              <span className="event-when">
                                Step {event.step} · cycle {event.cycle}
                              </span>
                            </div>
                            <p>{copy.detail}</p>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                  {view.visibleEvents.length <= 1 && (
                    <p className="event-empty">
                      Nothing has changed yet at this step. Play or drag the bar forward to watch the checks react.
                    </p>
                  )}
                  <p className="panel-footnote">
                    An unusual-reading notice clears after four calm cycles in a row.
                  </p>
                </Panel>
              </div>

              <InfoNote tone="neutral" icon={Info} className="twin-note">
                <strong>A note on this run:</strong> This is a simulated projection from training patterns, not a
                prediction for a real engine. <strong>A suggestion only</strong> — qualified aviation maintenance
                staff remain responsible for every inspection, repair and flight decision.
              </InfoNote>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
