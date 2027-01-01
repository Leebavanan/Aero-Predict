import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  CircleAlert,
  Cpu,
  FlaskConical,
  Info,
  Play,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";
import { DivergingBars } from "../components/charts";
import {
  ErrorState,
  Explain,
  InfoNote,
  LoadingBlock,
  Panel,
  RangeField,
  StatusBadge,
  cx,
} from "../components/ui";
import { api } from "../lib/api";
import { useAppData } from "../lib/appData";
import { normalizeEngineId } from "../lib/engine";
import {
  CHART_COLORS,
  clamp,
  formatNumber,
  formatPercent,
  formatSigned,
  formatSignedPercentPoints,
  statusMeta,
  statusLabel,
} from "../lib/format";
import { SENSOR_BY_ID, SENSOR_PRIORITY, formatSensorValue } from "../lib/sensors";

const WINDOW_MIN = 1;
const WINDOW_MAX = 20;
const WINDOW_DEFAULT = 10;
const ADJUST_MIN = -25;
const ADJUST_MAX = 25;
const ADJUST_STEP = 0.25;
const VISIBLE_SENSOR_COUNT = 6;

const PRESETS = [
  {
    id: "temp-drift",
    label: "Hotter exhaust, lower fuel flow",
    hint: "T50 +2% · phi −1.5%",
    adjustments: { s4: 2, s12: -1.5 },
  },
  {
    id: "pressure-temp",
    label: "Pressure and temperature",
    hint: "Ps30 −2% · T30 +1.5% · T50 +1%",
    adjustments: { s11: -2, s3: 1.5, s4: 1 },
  },
  {
    id: "flow-bypass",
    label: "Flow and bypass",
    hint: "BPR +1.5% · phi +1% · T50 +1%",
    adjustments: { s15: 1.5, s12: 1, s4: 1 },
  },
];

function normalizeAdjustments(adjustments) {
  return Object.fromEntries(
    Object.entries(adjustments)
      .filter(([, value]) => Number.isFinite(Number(value)) && Number(value) !== 0)
      .map(([sensor, value]) => [sensor, Number(Number(value).toFixed(2))])
      .sort(([a], [b]) => a.localeCompare(b)),
  );
}

function payloadKey(payload) {
  return JSON.stringify({
    engine_id: payload.engine_id,
    adjustments: normalizeAdjustments(payload.adjustments),
    window_cycles: payload.window_cycles,
  });
}

function sameAdjustments(a, b) {
  return JSON.stringify(normalizeAdjustments(a)) === JSON.stringify(normalizeAdjustments(b));
}

function adjustmentSummary(adjustments) {
  const entries = Object.entries(normalizeAdjustments(adjustments));
  if (!entries.length) return "no readings shifted";
  return entries
    .map(([sensor, value]) => `${SENSOR_BY_ID[sensor]?.tag || sensor} ${formatSigned(value, 2, "%")}`)
    .join(" · ");
}

function directionTone(delta, higherIsBetter) {
  if (!delta || Math.abs(delta) < 0.0005) return "neutral";
  const good = higherIsBetter ? delta > 0 : delta < 0;
  return good ? "good" : "bad";
}

function intervalWidthPct(value) {
  return `${clamp((Number(value) / 125) * 100, 0, 100)}%`;
}

function IntervalCompare({ baseline, scenario }) {
  const rows = [
    { key: "baseline", label: "Original estimate", data: baseline, color: CHART_COLORS.navy },
    { key: "scenario", label: "With your changes", data: scenario, color: CHART_COLORS.blue },
  ];
  const ticks = [0, 25, 50, 75, 100, 125];
  return (
    <div className="interval-compare">
      <div className="interval-axis" aria-hidden="true">
        {ticks.map((tick) => (
          <span key={tick} style={{ left: intervalWidthPct(tick) }}>
            {tick}
          </span>
        ))}
      </div>
      {rows.map((row) => {
        const meta = statusMeta(row.data.status);
        return (
          <div className="interval-row" key={row.key}>
            <div className="interval-row-head">
              <span className="interval-row-label">
                <i style={{ background: row.color }} aria-hidden="true" />
                {row.label}
              </span>
              <span className="interval-row-value">
                <strong>{formatNumber(row.data.predicted_rul, 2)}</strong> cycles
                <em>
                  likely {formatNumber(row.data.rul_lower, 1)}–{formatNumber(row.data.rul_upper, 1)}
                </em>
                <span className="interval-row-status" style={{ color: meta.text }}>
                  {statusLabel(row.data.status)}
                </span>
              </span>
            </div>
            <div className="interval-track" aria-hidden="true">
              <span className="interval-grid" />
              <span
                className="interval-band"
                style={{
                  left: intervalWidthPct(row.data.rul_lower),
                  width: intervalWidthPct(Math.max(row.data.rul_upper - row.data.rul_lower, 0)),
                  background: row.color,
                }}
              />
              <span className="interval-point" style={{ left: intervalWidthPct(row.data.predicted_rul), background: row.color }} />
            </div>
          </div>
        );
      })}
      <p className="interval-caption">
        On a 0–125 cycle scale. The bar is the likely range (8 times out of 10); the dot is the best estimate.
      </p>
    </div>
  );
}

export default function ScenarioPage() {
  const { overview, engineIndex } = useAppData();
  const [searchParams, setSearchParams] = useSearchParams();
  const defaultEngineId = overview.priority_queue?.[0]?.engine_id || overview.engines[0].engine_id;
  const requestedRaw = searchParams.get("engine") || "";
  const requestedId = normalizeEngineId(requestedRaw);
  const engineId = engineIndex[requestedId] ? requestedId : defaultEngineId;
  const engine = engineIndex[engineId];

  const [adjustments, setAdjustments] = useState(() => ({ ...PRESETS[0].adjustments }));
  const [windowCycles, setWindowCycles] = useState(WINDOW_DEFAULT);
  const [showAllSensors, setShowAllSensors] = useState(false);
  const [result, setResult] = useState(null);
  const [ranKey, setRanKey] = useState(null);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState(null);
  const requestRef = useRef(0);
  const engineIdRef = useRef(engineId);
  engineIdRef.current = engineId;

  const runScenario = (payload) => {
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    setRunning(true);
    setRunError(null);
    api
      .scenario(payload)
      .then((data) => {
        if (requestRef.current !== requestId) return;
        setResult(data);
        setRanKey(payloadKey(payload));
        setRunning(false);
      })
      .catch((error) => {
        if (requestRef.current !== requestId) return;
        setRunError(error);
        setRunning(false);
      });
  };

  // Auto-run the initial probe once for the engine in the URL (or the most urgent engine).
  useEffect(() => {
    const initialEngineId = engineIdRef.current;
    runScenario({
      engine_id: initialEngineId,
      adjustments: { ...PRESETS[0].adjustments },
      window_cycles: WINDOW_DEFAULT,
    });
    return () => {
      requestRef.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the URL in sync with the engine actually shown.
  useEffect(() => {
    if (requestedRaw !== engineId) {
      const next = new URLSearchParams(searchParams);
      next.set("engine", engineId);
      setSearchParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engineId, requestedRaw]);

  const cleanAdjustments = useMemo(() => normalizeAdjustments(adjustments), [adjustments]);
  const hasAdjustments = Object.keys(cleanAdjustments).length > 0;
  const currentPayload = { engine_id: engineId, adjustments: cleanAdjustments, window_cycles: windowCycles };
  const dirty = ranKey !== null && payloadKey(currentPayload) !== ranKey;
  const activePreset = PRESETS.find((preset) => sameAdjustments(preset.adjustments, adjustments));

  const updateEngine = (nextId) => {
    const normalized = normalizeEngineId(nextId);
    const next = new URLSearchParams(searchParams);
    next.set("engine", normalized);
    setSearchParams(next, { replace: true });
    const nextAdjustments = normalizeAdjustments(adjustments);
    if (Object.keys(nextAdjustments).length > 0) {
      runScenario({ engine_id: normalized, adjustments: nextAdjustments, window_cycles: windowCycles });
    } else {
      requestRef.current += 1;
      setResult(null);
      setRanKey(null);
      setRunError(null);
      setRunning(false);
    }
  };

  const applyPreset = (preset) => {
    setAdjustments({ ...preset.adjustments });
    runScenario({ engine_id: engineId, adjustments: { ...preset.adjustments }, window_cycles: windowCycles });
  };

  const setSensorValue = (sensor, value) => {
    setAdjustments((previous) => {
      const next = { ...previous };
      if (value === 0) delete next[sensor];
      else next[sensor] = value;
      return next;
    });
  };

  const resetAdjustments = () => {
    setAdjustments({});
    setWindowCycles(WINDOW_DEFAULT);
  };

  const submit = (event) => {
    event.preventDefault();
    if (!hasAdjustments) return;
    runScenario(currentPayload);
  };

  const visibleSensors = showAllSensors ? SENSOR_PRIORITY : SENSOR_PRIORITY.slice(0, VISIBLE_SENSOR_COUNT);
  const hiddenAdjustedCount = SENSOR_PRIORITY.slice(VISIBLE_SENSOR_COUNT).filter(
    (sensor) => adjustments[sensor] && adjustments[sensor] !== 0,
  ).length;
  const adjustedCount = Object.keys(cleanAdjustments).length;

  const deltaTone = result
    ? {
        rul: directionTone(result.delta.predicted_rul, true),
        health: directionTone(result.delta.health_index, true),
        priority: directionTone(result.delta.priority_index, false),
        risk: directionTone(result.delta.failure_probability_30, false),
        anomaly: directionTone(result.delta.anomaly_score, false),
      }
    : null;

  const scenarioDrivers = result
    ? result.scenario_explanation.top_contributions.map((item) => ({
        key: item.feature,
        label: item.label,
        subLabel: `${item.tag} · ${item.signal_label || item.feature}`,
        value: item.shap,
      }))
    : [];

  return (
    <div className="page-flow scenario-page">
      <header className="page-head">
        <div className="page-head-main">
          <p className="eyebrow">What-if lab</p>
          <h1 className="page-title">See what changes the estimate</h1>
          <p className="page-desc">
            Test how sensitive the estimate is to different readings. Nudge one or more sensor readings up or down
            for the latest few cycles, then compare the new estimate with the untouched one.
          </p>
          <div className="page-meta">
            <span>
              <i aria-hidden="true" /> A sensitivity test only
              <i aria-hidden="true">·</i>
              Not a physics simulation
            </span>
          </div>
        </div>
        <div className="page-actions">
          <Link to={`/engines/${engineId}`} className="btn btn-secondary">
            <SlidersHorizontal size={15} aria-hidden="true" /> Open {engineId}
          </Link>
          <Link to={`/twin?engine=${engineId}`} className="btn btn-primary">
            <Cpu size={15} aria-hidden="true" /> Open 3D twin
          </Link>
        </div>
      </header>

      <InfoNote tone="neutral" icon={FlaskConical} className="method-note">
        <strong>How this works:</strong> a +2% shift simply tells the model that reading was 2% higher for the chosen
        cycles. It does not simulate a repair, a fuel change or how a physical fault would cause that shift.
      </InfoNote>

      <div className="scenario-layout">
        <form className="scenario-controls" onSubmit={submit} noValidate>
          <Panel
            kicker="Set up your what-if"
            title="Choose an engine and shift some readings"
          >
            <Explain>
              Start with an engine, then pick a quick probe or move a slider. A probe is just a starting point — you
              can fine-tune every reading afterwards.
            </Explain>

            <div className="form-section">
              <div className="field">
                <label className="field-label" htmlFor="scenario-engine">
                  Engine
                </label>
                <select
                  id="scenario-engine"
                  className="select"
                  value={engineId}
                  onChange={(event) => updateEngine(event.target.value)}
                >
                  {[...overview.engines]
                    .sort((a, b) => b.priority_index - a.priority_index)
                    .map((item) => (
                      <option key={item.engine_id} value={item.engine_id}>
                        {item.engine_id} · {item.registration} · {item.base} · {formatNumber(item.predicted_rul, 1)} cycles left
                      </option>
                    ))}
                </select>
                <div className="engine-mini glass-soft">
                  <div className="engine-mini-main">
                    <span className="engine-id">{engine.engine_id}</span>
                    <StatusBadge status={engine.status} compact />
                  </div>
                  <div className="engine-mini-grid">
                    <span>
                      <small>Tail and side</small>
                      <strong>
                        {engine.registration} · {engine.position}
                      </strong>
                    </span>
                    <span>
                      <small>Cycles left</small>
                      <strong>{formatNumber(engine.predicted_rul, 1)}</strong>
                    </span>
                    <span>
                      <small>Health</small>
                      <strong>{formatNumber(engine.health_index, 1)}</strong>
                    </span>
                    <span>
                      <small>Cycles seen</small>
                      <strong>{engine.observed_cycles}</strong>
                    </span>
                  </div>
                </div>
              </div>

              <div className="preset-block">
                <p className="field-label" id="preset-label">
                  Quick probes
                </p>
                <div className="preset-list" role="group" aria-labelledby="preset-label">
                  {PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className={cx("preset-btn", activePreset?.id === preset.id && "is-active")}
                      aria-pressed={activePreset?.id === preset.id}
                      onClick={() => applyPreset(preset)}
                      disabled={running}
                    >
                      <span className="preset-btn-main">
                        <strong>{preset.label}</strong>
                        <small>{preset.hint}</small>
                      </span>
                      <Play size={13} aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="form-section sensor-sliders">
              <div className="sensor-sliders-head">
                <div>
                  <p className="field-label">Fine-tune readings</p>
                  <p className="field-hint">
                    {adjustedCount === 0
                      ? "Move a slider or pick a quick probe. Readings left at zero are ignored."
                      : `${adjustedCount} reading${adjustedCount === 1 ? "" : "s"} shifted: ${adjustmentSummary(adjustments)}`}
                  </p>
                </div>
                {adjustedCount > 0 && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={resetAdjustments}>
                    <RotateCcw size={13} aria-hidden="true" /> Reset to zero
                  </button>
                )}
              </div>

              <div className="sensor-slider-list">
                {visibleSensors.map((sensor) => {
                  const meta = SENSOR_BY_ID[sensor];
                  const value = Number(adjustments[sensor] || 0);
                  return (
                    <RangeField
                      key={sensor}
                      id={`scenario-${sensor}`}
                      label={`${meta.tag} · ${meta.short}`}
                      labelSuffix={sensor}
                      value={value}
                      display={formatSigned(value, 2, "%")}
                      min={ADJUST_MIN}
                      max={ADJUST_MAX}
                      step={ADJUST_STEP}
                      origin={0}
                      onChange={(next) => setSensorValue(sensor, next)}
                      className={cx(value !== 0 && "is-changed")}
                    />
                  );
                })}
              </div>

              <button
                type="button"
                className="btn btn-ghost btn-sm expand-btn"
                aria-expanded={showAllSensors}
                onClick={() => setShowAllSensors((value) => !value)}
              >
                {showAllSensors
                  ? `Show top ${VISIBLE_SENSOR_COUNT} readings`
                  : `Show all ${SENSOR_PRIORITY.length} readings${
                      hiddenAdjustedCount ? ` (${hiddenAdjustedCount} shifted hidden)` : ""
                    }`}
              </button>
            </div>

            <div className="form-section">
              <RangeField
                id="scenario-window"
                label="Apply the shift to"
                labelSuffix="latest cycles"
                value={windowCycles}
                display={`${windowCycles} cycles`}
                min={WINDOW_MIN}
                max={WINDOW_MAX}
                step={1}
                onChange={setWindowCycles}
                hint="The shift is applied to the most recent cycles of each chosen reading before the estimate is recalculated."
                className="window-field"
              />

              <div className="form-actions">
                <button
                  type="submit"
                  className={cx("btn btn-primary btn-block", dirty && "has-changes")}
                  disabled={running || !hasAdjustments}
                >
                  {running ? (
                    <>
                      <span className="spinner spinner-sm" aria-hidden="true" /> Running what-if…
                    </>
                  ) : (
                    <>
                      <Play size={15} aria-hidden="true" /> Run what-if
                    </>
                  )}
                </button>
                {!hasAdjustments && (
                  <p className="form-hint">
                    <CircleAlert size={14} aria-hidden="true" /> Shift at least one reading to run.
                  </p>
                )}
                {dirty && hasAdjustments && (
                  <p className="dirty-note" role="status">
                    <CircleAlert size={14} aria-hidden="true" /> Settings changed — run to refresh the result. The
                    output shown still reflects the previous settings.
                  </p>
                )}
              </div>
            </div>
          </Panel>
        </form>

        <div className="scenario-results">
          {!result && running && (
            <Panel kicker="Result" title="Working out the new estimate">
              <LoadingBlock label={`Re-scoring ${engineId} with the shifted readings…`} minHeight={280} />
            </Panel>
          )}

          {!result && !running && runError && (
            <Panel kicker="Result" title="We couldn't score this what-if">
              <ErrorState
                title="The what-if request failed"
                message={runError.message}
                onRetry={() => runScenario(currentPayload)}
                retryLabel="Run what-if"
              />
            </Panel>
          )}

          {!result && !running && !runError && (
            <Panel kicker="Result" title="Nothing to compare yet">
              <p className="muted">
                Shift at least one reading in the setup panel, then choose <strong>Run what-if</strong>.
              </p>
            </Panel>
          )}

          {result && (
            <>
              <Panel
                className={cx("result-panel", running && "is-refreshing")}
                kicker="Result"
                title={`${result.engine_id} · ${formatNumber(result.baseline.predicted_rul, 2)} → ${formatNumber(
                  result.scenario.predicted_rul,
                  2,
                )} cycles left`}
                description={`What changed: ${adjustmentSummary(result.adjustments)} for the latest ${result.window_cycles} cycles. Positive changes mean the new value is higher than the original.`}
                actions={
                  running ? (
                    <span className="panel-chip is-busy">
                      <span className="spinner spinner-xs" aria-hidden="true" /> Recalculating
                    </span>
                  ) : (
                    <span className="panel-chip">
                      {formatSigned(result.delta.predicted_rul, 2, " cycles")}
                    </span>
                  )
                }
              >
                {runError && (
                  <div className="inline-error">
                    <ErrorState
                      compact
                      title="The latest run failed — showing the previous result"
                      message={runError.message}
                      onRetry={() => runScenario(currentPayload)}
                      retryLabel="Retry"
                    />
                  </div>
                )}

                <Explain>
                  The original column is the engine untouched. The what-if column is what the model says after your
                  shifted readings. Green changes are in the helpful direction; red changes are not.
                </Explain>

                <div className={cx("compare-table", running && "is-stale")} role="table" aria-label="Original versus what-if results">
                  <div className="compare-row compare-head" role="row">
                    <span role="columnheader">Measure</span>
                    <span role="columnheader">Original</span>
                    <span role="columnheader">What-if</span>
                    <span role="columnheader">Change</span>
                  </div>
                  <div className="compare-row" role="row">
                    <span className="compare-metric" role="rowheader">
                      Cycles left
                      <small>likely range in brackets</small>
                    </span>
                    <span className="compare-value" role="cell">
                      <strong>{formatNumber(result.baseline.predicted_rul, 2)}</strong>
                      <small>
                        {formatNumber(result.baseline.rul_lower, 1)}–{formatNumber(result.baseline.rul_upper, 1)}
                      </small>
                    </span>
                    <span className="compare-value" role="cell">
                      <strong>{formatNumber(result.scenario.predicted_rul, 2)}</strong>
                      <small>
                        {formatNumber(result.scenario.rul_lower, 1)}–{formatNumber(result.scenario.rul_upper, 1)}
                      </small>
                    </span>
                    <span className={`compare-delta tone-${deltaTone.rul}`} role="cell">
                      {formatSigned(result.delta.predicted_rul, 2, " cycles")}
                    </span>
                  </div>
                  <div className="compare-row" role="row">
                    <span className="compare-metric" role="rowheader">
                      Condition
                      <small>based on cycles left</small>
                    </span>
                    <span className="compare-value" role="cell">
                      <StatusBadge status={result.baseline.status} compact />
                    </span>
                    <span className="compare-value" role="cell">
                      <StatusBadge status={result.scenario.status} compact />
                    </span>
                    <span
                      className={cx(
                        "compare-delta",
                        result.baseline.status === result.scenario.status ? "tone-neutral" : "tone-note",
                      )}
                      role="cell"
                    >
                      {result.baseline.status === result.scenario.status
                        ? "Unchanged"
                        : `${statusLabel(result.baseline.status)} → ${statusLabel(result.scenario.status)}`}
                    </span>
                  </div>
                  <div className="compare-row" role="row">
                    <span className="compare-metric" role="rowheader">
                      Engine health
                      <small>0–100 · higher is healthier</small>
                    </span>
                    <span className="compare-value" role="cell">
                      <strong>{formatNumber(result.baseline.health_index, 1)}</strong>
                    </span>
                    <span className="compare-value" role="cell">
                      <strong>{formatNumber(result.scenario.health_index, 1)}</strong>
                    </span>
                    <span className={`compare-delta tone-${deltaTone.health}`} role="cell">
                      {formatSigned(result.delta.health_index, 1)}
                    </span>
                  </div>
                  <div className="compare-row" role="row">
                    <span className="compare-metric" role="rowheader">
                      Urgency score
                      <small>0–100 · lower is less urgent</small>
                    </span>
                    <span className="compare-value" role="cell">
                      <strong>{formatNumber(result.baseline.priority_index, 1)}</strong>
                    </span>
                    <span className="compare-value" role="cell">
                      <strong>{formatNumber(result.scenario.priority_index, 1)}</strong>
                    </span>
                    <span className={`compare-delta tone-${deltaTone.priority}`} role="cell">
                      {formatSigned(result.delta.priority_index, 1)}
                    </span>
                  </div>
                  <div className="compare-row" role="row">
                    <span className="compare-metric" role="rowheader">
                      Risk within 30 cycles
                    </span>
                    <span className="compare-value" role="cell">
                      <strong>{formatPercent(result.baseline.failure_probability_30, 1)}</strong>
                    </span>
                    <span className="compare-value" role="cell">
                      <strong>{formatPercent(result.scenario.failure_probability_30, 1)}</strong>
                    </span>
                    <span className={`compare-delta tone-${deltaTone.risk}`} role="cell">
                      {formatSignedPercentPoints(result.delta.failure_probability_30, 2)}
                    </span>
                  </div>
                  <div className="compare-row" role="row">
                    <span className="compare-metric" role="rowheader">
                      Unusualness score
                      <small>0–100 · 95 is reviewed</small>
                    </span>
                    <span className="compare-value" role="cell">
                      <strong>{formatNumber(result.baseline.anomaly_score, 1)}</strong>
                    </span>
                    <span className="compare-value" role="cell">
                      <strong>{formatNumber(result.scenario.anomaly_score, 1)}</strong>
                    </span>
                    <span className={`compare-delta tone-${deltaTone.anomaly}`} role="cell">
                      {formatSigned(result.delta.anomaly_score, 1)}
                    </span>
                  </div>
                  <div className="compare-row" role="row">
                    <span className="compare-metric" role="rowheader">
                      Suggested next step
                      <small>simple planning rule</small>
                    </span>
                    <span className="compare-value compare-text" role="cell">
                      <strong>{result.baseline.recommendation.title}</strong>
                      <small>{result.baseline.recommendation.window}</small>
                    </span>
                    <span className="compare-value compare-text" role="cell">
                      <strong>{result.scenario.recommendation.title}</strong>
                      <small>{result.scenario.recommendation.window}</small>
                    </span>
                    <span
                      className={cx(
                        "compare-delta",
                        result.baseline.recommendation.code === result.scenario.recommendation.code
                          ? "tone-neutral"
                          : "tone-note",
                      )}
                      role="cell"
                    >
                      {result.baseline.recommendation.code === result.scenario.recommendation.code
                        ? "Unchanged"
                        : "Changed"}
                    </span>
                  </div>
                </div>

                <div className="scenario-interval">
                  <h3 className="subhead">
                    Cycles left and likely range <span>what-if compared with the original</span>
                  </h3>
                  <IntervalCompare baseline={result.baseline} scenario={result.scenario} />
                </div>
              </Panel>

              <div className="grid grid-2 scenario-detail-grid">
                <Panel kicker="What moved the estimate" title="Readings behind the new number">
                  <Explain>
                    Longer bars moved the estimate more. Bars to the left pulled it down; bars to the right pushed it
                    up, compared with an average engine.
                  </Explain>
                  <DivergingBars items={scenarioDrivers} valueDigits={1} suffix=" cycles" />
                  <p className="panel-footnote">
                    The model started from {formatNumber(result.scenario_explanation.base_value, 1)} cycles and adjusted
                    to {formatNumber(result.scenario_explanation.raw_prediction, 2)} before trimming to the 0–125 range.
                    These bars show model sensitivity, not a physical root cause.
                  </p>
                </Panel>

                <Panel kicker="Putting it in context" title="Is this movement meaningful?">
                  <dl className="result-facts">
                    <div>
                      <dt>Change in estimate</dt>
                      <dd>
                        {formatSigned(result.delta.predicted_rul, 2, " cycles")}
                        <small>original {formatNumber(result.baseline.predicted_rul, 2)} cycles</small>
                      </dd>
                    </div>
                    <div>
                      <dt>Typical margin of error</dt>
                      <dd>
                        ±{formatNumber(21.34, 1)} cycles
                        <small>normal range for 8 out of 10 estimates</small>
                      </dd>
                    </div>
                    <div>
                      <dt>Change in urgency</dt>
                      <dd>
                        {formatSigned(result.delta.priority_index, 1)} points
                        <small>
                          {formatNumber(result.baseline.priority_index, 1)} → {formatNumber(result.scenario.priority_index, 1)}
                        </small>
                      </dd>
                    </div>
                  </dl>
                  <ul className="reading-list">
                    <li>A small model movement does not mean a physical change is harmless. This is a simplified model trained on simulated data.</li>
                    <li>Differences smaller than the ±21.3-cycle margin are best treated as normal model uncertainty.</li>
                    <li>If real sensor trends looked like this, an engineer should review the raw readings and plan any inspection with qualified staff.</li>
                  </ul>
                  <InfoNote tone="neutral" icon={Info} className="scenario-note">
                    <strong>Run note:</strong> {result.note}
                  </InfoNote>
                </Panel>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
