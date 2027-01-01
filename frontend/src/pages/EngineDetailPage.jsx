import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowRight,
  ChevronLeft,
  CircleAlert,
  Cpu,
  Info,
  Radar,
  ShieldCheck,
  SlidersHorizontal,
  Wrench,
} from "lucide-react";
import { DivergingBars, LineChart, RulGauge, Sparkline } from "../components/charts";
import {
  EmptyState,
  ErrorState,
  Explain,
  InfoNote,
  MicroBar,
  PageSkeleton,
  Panel,
  StatusBadge,
  cx,
} from "../components/ui";
import { api } from "../lib/api";
import { focusFromEngine, getFocusView } from "../lib/componentFocus";
import { ENGINE_MODEL_NOTE } from "../lib/engineModels";
import { normalizeEngineId } from "../lib/engine";
import {
  CHART_COLORS,
  formatInteger,
  formatNumber,
  formatPercent,
  formatSigned,
  riskBandLabel,
  riskBandTone,
  statusMeta,
} from "../lib/format";
import { SENSOR_BY_ID, formatSensorValue } from "../lib/sensors";
import { useApi } from "../lib/useApi";

function priorityTone(value) {
  if (value >= 80) return "critical";
  if (value >= 60) return "warning";
  if (value >= 30) return "monitor";
  return "healthy";
}

function riskTone(probability) {
  if (probability >= 0.6) return "critical";
  if (probability >= 0.25) return "warning";
  if (probability >= 0.08) return "monitor";
  return "healthy";
}

function unitSuffix(unit) {
  return unit && unit !== "—" ? ` ${unit}` : "";
}

export default function EngineDetailPage() {
  const { engineId } = useParams();
  const identifier = normalizeEngineId(engineId);
  const [showAllDrivers, setShowAllDrivers] = useState(false);
  const { data, loading, error, reload } = useApi(() => api.engine(engineId), [engineId]);

  const focus = useMemo(() => (data ? focusFromEngine(data, data.engine) : null), [data]);
  const focusView = useMemo(() => getFocusView(focus), [focus]);

  if (loading) return <PageSkeleton variant="detail" />;

  if (error && !data) {
    const notFound = error.status === 404;
    return (
      <div className="page-flow">
        <Link to="/engines" className="back-link">
          <ChevronLeft size={14} aria-hidden="true" /> All engines
        </Link>
        <Panel>
          {notFound ? (
            <EmptyState
              icon={Radar}
              title={`We couldn't find engine ${identifier || "—"}`}
              message="There are 100 engines, AP-001 to AP-100. Check the name, or search by tail, base or condition."
            >
              <Link to="/engines" className="btn btn-primary btn-sm">
                Open engine list <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </EmptyState>
          ) : (
            <ErrorState title="We couldn't load this engine" message={error.message} onRetry={reload} />
          )}
        </Panel>
      </div>
    );
  }

  const { engine, trajectories, sensor_snapshot: snapshot, explanation, recommendation } = data;
  const cycles = trajectories.cycles;
  const rulSeries = trajectories.rul_predicted;
  const anomalySeries = trajectories.anomaly_score;

  const thresholds = [
    { value: 80, label: "Watch ≤ 80", color: CHART_COLORS.blue },
    { value: 45, label: "Plan soon ≤ 45", color: CHART_COLORS.amber },
    { value: 20, label: "Act soon ≤ 20", color: CHART_COLORS.red },
  ];
  const anomalyThreshold = [{ value: 95, label: "Review line 95", color: CHART_COLORS.red }];

  const allContributions = explanation.top_contributions.map((item) => ({
    key: item.feature,
    label: item.label,
    subLabel: `${item.tag} · ${item.signal_label}`,
    value: item.shap,
  }));
  const visibleContributions = showAllDrivers ? allContributions : allContributions.slice(0, 6);
  const sensorContributions = explanation.sensor_contributions;
  const maxSensorShap = Math.max(...sensorContributions.map((item) => Math.abs(item.shap)), 0.01);
  const gaugeMeta = statusMeta(engine.status);
  const topFocus = focusView ? [...focus.components].sort((a, b) => a.rank - b.rank).slice(0, 3) : [];

  return (
    <div className="page-flow engine-page">
      <header className="engine-head">
        <div className="engine-head-main">
          <Link to="/engines" className="back-link">
            <ChevronLeft size={14} aria-hidden="true" /> All engines
          </Link>
          <div className="engine-title-row">
            <h1 className="engine-title">{engine.engine_id}</h1>
            <StatusBadge status={engine.status} />
            <span className={cx("tag", `tone-${riskBandTone(engine.risk_band)}`)}>
              {riskBandLabel(engine.risk_band)} in 30 cycles
            </span>
          </div>
          <p className="engine-sub">
            {engine.registration} · {engine.position} · {engine.base} base · {engine.aircraft_type}
          </p>
          <p className="engine-meta-line">
            <span>{formatInteger(engine.observed_cycles)} cycles seen</span>
            <i aria-hidden="true">·</i>
            <span>A fictional fleet name for simulated test engine {engine.dataset_unit}</span>
          </p>
        </div>
        <div className="page-actions">
          <Link to={`/scenario?engine=${engine.engine_id}`} className="btn btn-secondary">
            <SlidersHorizontal size={15} aria-hidden="true" /> Try a what-if
          </Link>
          <Link to={`/twin?engine=${engine.engine_id}`} className="btn btn-primary">
            <Cpu size={15} aria-hidden="true" /> View in 3D
          </Link>
        </div>
      </header>

      <div className="engine-top-grid">
        <Panel kicker="Flying time left" title="How many cycles remain?" className="engine-gauge-panel">
          <RulGauge
            value={engine.predicted_rul}
            lower={engine.rul_lower}
            upper={engine.rul_upper}
            status={engine.status}
            interval={0.8}
          />
          <div className="gauge-facts">
            <div className="gauge-fact">
              <span>Engine health</span>
              <strong>
                {formatNumber(engine.health_index, 1)}
                <small>/ 100</small>
              </strong>
              <MicroBar value={engine.health_index} tone={engine.status === "healthy" ? "healthy" : engine.status} />
            </div>
            <div className="gauge-fact">
              <span>Outlook for the next 30 cycles</span>
              <strong className="gauge-fact-word" style={{ color: gaugeMeta.text }}>
                {riskBandLabel(engine.risk_band)}
              </strong>
              <small>Urgency score {formatNumber(engine.priority_index, 1)} / 100</small>
            </div>
          </div>
        </Panel>

        <section className="focus-card glass" aria-labelledby="engine-focus-title">
          <p className="panel-kicker">Where to look first</p>
          {focusView && (
            <>
              <div className="focus-card-head">
                <h2 id="engine-focus-title" className="focus-card-title">
                  {focusView.title}
                </h2>
                <span className="focus-badge">{focusView.badge}</span>
              </div>
              <p className="focus-card-role">{focusView.selected.role}</p>
              <p className="focus-card-body">{focusView.body}</p>

              <div className="focus-evidence">
                <div className="focus-evidence-head">
                  <span>Strength of the clues</span>
                  <b>{Math.round(focus.evidence)} / 100</b>
                </div>
                <div className="focus-evidence-track" aria-hidden="true">
                  <span style={{ width: `${Math.min(100, focus.evidence)}%` }} />
                </div>
              </div>

              <ul className="focus-mini-list">
                {topFocus.map((item) => (
                  <li key={item.id}>
                    <span className="focus-mini-name">
                      <i>{item.rank}</i>
                      {item.short}
                    </span>
                    <span className="focus-mini-track" aria-hidden="true">
                      <span style={{ width: `${Math.max(item.share, 3)}%` }} />
                    </span>
                    <b>{Math.round(item.share)}%</b>
                  </li>
                ))}
              </ul>

              {focus.model && (
                <p className="focus-model" style={{ "--model-accent": focus.model.accent }}>
                  <span className="focus-model-chip">
                    <i aria-hidden="true" />
                    {focus.model.id} · {focus.model.architecture}
                  </span>
                  <span className="focus-model-summary">{focus.model.summary}</span>
                  <small>{ENGINE_MODEL_NOTE}</small>
                </p>
              )}

              <p className="focus-caveat">
                A data-driven clue from the model&apos;s readings, not a physical diagnosis.
              </p>
              <Link to={`/twin?engine=${engine.engine_id}`} className="btn btn-primary btn-sm focus-cta">
                Explore this engine in 3D <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </>
          )}
        </section>

        <section className={cx("rec-panel glass", `tone-${recommendation.tone}`)} aria-labelledby="engine-rec-title">
          <p className="panel-kicker">Suggested next step</p>
          <div className="rec-head">
            <span className="rec-icon" aria-hidden="true">
              <Wrench size={18} />
            </span>
            <span className="rec-window">{recommendation.window}</span>
          </div>
          <h2 id="engine-rec-title" className="rec-title">
            {recommendation.title}
          </h2>
          <p className="rec-detail">{recommendation.detail}</p>
          {recommendation.anomaly_flagged && (
            <p className="rec-flag">
              <CircleAlert size={15} aria-hidden="true" /> The latest readings look unusual compared with normal
              engine behaviour.
            </p>
          )}
          <div className="rec-foot">
            <ShieldCheck size={16} aria-hidden="true" />
            <span>
              A suggestion only. A qualified maintenance controller decides whether to inspect, wait or fly.
            </span>
          </div>
        </section>
      </div>

      <div className="grid grid-trend">
        <Panel
          kicker="Trend over time"
          title="How the estimate has changed"
          actions={<span className="panel-chip">Latest {formatNumber(engine.predicted_rul, 1)} cycles</span>}
        >
          <Explain>
            Each point is the model&apos;s estimate after that cycle of readings. The shaded band shows the range we
            expect the true value to fall in eight times out of ten.
          </Explain>
          <LineChart
            xValues={cycles}
            series={[
              {
                name: "Estimated cycles left",
                values: rulSeries,
                color: CHART_COLORS.navy,
                strokeWidth: 2.4,
              },
            ]}
            bands={[{ lower: trajectories.rul_lower, upper: trajectories.rul_upper, color: CHART_COLORS.navy, opacity: 0.1 }]}
            thresholds={thresholds}
            legendItems={[
              { label: "Estimated cycles left", color: CHART_COLORS.navy },
              { label: "Likely range", color: CHART_COLORS.navy, swatch: "band" },
              { label: "Watch ≤ 80", color: CHART_COLORS.blue, dashed: true },
              { label: "Plan soon ≤ 45", color: CHART_COLORS.amber, dashed: true },
              { label: "Act soon ≤ 20", color: CHART_COLORS.red, dashed: true },
            ]}
            height={286}
            yDomain={[0, 125]}
            yTicks={[0, 25, 50, 75, 100, 125]}
            yTickFormat={(value) => formatNumber(value, 0)}
            xTickFormat={(value) => `C${value}`}
            tooltipTitle={(cycle) => `Cycle ${cycle}`}
            valueSuffix=" cycles"
            ariaLabel={`Estimated cycles left over time for ${engine.engine_id}`}
          />
          <p className="chart-caption">
            Latest reading at cycle {engine.last_cycle}:{" "}
            <strong>
              {formatNumber(engine.predicted_rul, 1)} cycles left (likely {formatNumber(engine.rul_lower, 1)}–
              {formatNumber(engine.rul_upper, 1)})
            </strong>
            . Early estimates level off at 125 cycles, which is how the model was trained.
          </p>
        </Panel>

        <Panel
          kicker="Pattern check"
          title="Do the readings look unusual?"
          actions={
            <span className={cx("panel-chip", engine.anomaly_flag ? "is-alert" : "is-ok")}>
              {engine.anomaly_flag ? "Unusual pattern" : "Looks typical"}
            </span>
          }
        >
          <Explain>
            A separate check compares this engine&apos;s sensor pattern with healthy engines it learned from. Higher
            scores mean more unusual readings — not necessarily a fault.
          </Explain>
          <LineChart
            xValues={cycles}
            series={[
              {
                name: "Unusualness score",
                values: anomalySeries,
                color: CHART_COLORS.navy,
                strokeWidth: 2.2,
              },
            ]}
            thresholds={anomalyThreshold}
            legendItems={[
              { label: "Unusualness score (0–100)", color: CHART_COLORS.navy },
              { label: "Review line 95", color: CHART_COLORS.red, dashed: true },
            ]}
            height={268}
            yDomain={[0, 100]}
            yTicks={[0, 25, 50, 75, 100]}
            yTickFormat={(value) => formatNumber(value, 0)}
            xTickFormat={(value) => `C${value}`}
            tooltipTitle={(cycle) => `Cycle ${cycle}`}
            valueSuffix=" / 100"
            ariaLabel={`Unusualness score over time for ${engine.engine_id}`}
          />
          <p className="chart-caption">
            Latest score <strong>{formatNumber(engine.anomaly_score, 1)} / 100</strong>
            {engine.anomaly_flag
              ? " — above the review line of 95."
              : " — below the review line of 95."}{" "}
            About 5 in 100 healthy readings cross that line, so a high score is a prompt to look, not proof of a fault.
          </p>
        </Panel>
      </div>

      <section className="signal-panel glass" aria-labelledby="signal-panel-title">
        <header className="panel-head">
          <div className="panel-head-text">
            <p className="panel-kicker">At a glance</p>
            <h2 className="panel-title" id="signal-panel-title">
              What the numbers say right now
            </h2>
          </div>
        </header>
        <Explain>
          These six numbers summarise the engine&apos;s condition. Risk is the chance the engine has that many cycles
          or fewer left; urgency combines time left, risk and unusual readings.
        </Explain>
        <div className="signal-grid">
          <div className="signal-tile">
            <span>Risk within 10 cycles</span>
            <strong>{formatPercent(engine.failure_probability_10, 1)}</strong>
            <MicroBar value={engine.failure_probability_10 * 100} tone={riskTone(engine.failure_probability_10)} />
          </div>
          <div className="signal-tile">
            <span>Risk within 30 cycles</span>
            <strong>{formatPercent(engine.failure_probability_30, 1)}</strong>
            <MicroBar value={engine.failure_probability_30 * 100} tone={riskTone(engine.failure_probability_30)} />
          </div>
          <div className="signal-tile">
            <span>Risk within 60 cycles</span>
            <strong>{formatPercent(engine.failure_probability_60, 1)}</strong>
            <MicroBar value={engine.failure_probability_60 * 100} tone={riskTone(engine.failure_probability_60)} />
          </div>
          <div className="signal-tile">
            <span>Unusualness score</span>
            <strong>
              {formatNumber(engine.anomaly_score, 1)}
              <small>/ 100</small>
            </strong>
            <MicroBar value={engine.anomaly_score} tone={engine.anomaly_flag ? "critical" : "monitor"} />
          </div>
          <div className="signal-tile">
            <span>Urgency score</span>
            <strong>
              {formatNumber(engine.priority_index, 1)}
              <small>/ 100</small>
            </strong>
            <MicroBar value={engine.priority_index} tone={priorityTone(engine.priority_index)} />
          </div>
          <div className="signal-tile">
            <span>Pattern check</span>
            <strong className={cx("signal-word", engine.anomaly_flag && "is-flagged")}>
              {engine.anomaly_flag ? "Unusual" : "Typical"}
            </strong>
            <small className="signal-note">
              {engine.anomaly_flag ? "score is 95 or higher" : "score is under 95"}
            </small>
          </div>
        </div>
        <p className="panel-footnote">
          Risk estimates come from how far this model was typically off on engines it did not train on. Urgency score =
          55% time-left urgency + 35% 30-cycle risk + 10% unusualness score.
        </p>
      </section>

      <Panel
        kicker="What is shaping the estimate"
        title="What pulls the estimate down — and what pushes it up"
        actions={
          allContributions.length > 6 ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setShowAllDrivers((value) => !value)}
              aria-expanded={showAllDrivers}
            >
              {showAllDrivers ? "Show top 6" : `Show all ${allContributions.length}`}
            </button>
          ) : null
        }
      >
        <Explain>
          The model starts from an average estimate and adjusts it for this engine&apos;s readings. Bars to the left
          pull the estimate down; bars to the right push it up.
        </Explain>
        <div className="drivers-grid">
          <div className="drivers-bars">
            <h3 className="subhead">
              Largest influences <span>in cycles of flying time</span>
            </h3>
            <DivergingBars items={visibleContributions} valueDigits={1} suffix=" cycles" />
          </div>
          <div className="drivers-sensors">
            <h3 className="subhead">
              Grouped by reading <span>total effect per sensor</span>
            </h3>
            <ul className="sensor-shap-list">
              {sensorContributions.map((item) => {
                const positive = item.shap >= 0;
                return (
                  <li key={item.sensor}>
                    <span className="sensor-shap-name">
                      <b>{item.tag}</b>
                      <span>{SENSOR_BY_ID[item.sensor]?.short || item.sensor_name}</span>
                    </span>
                    <span className="sensor-shap-track" aria-hidden="true">
                      <i
                        className={positive ? "is-pos" : "is-neg"}
                        style={{ width: `${Math.max((Math.abs(item.shap) / maxSensorShap) * 100, 1.5)}%` }}
                      />
                    </span>
                    <span className={cx("sensor-shap-val", positive ? "is-pos" : "is-neg")}>
                      {formatSigned(item.shap, 1)}
                    </span>
                  </li>
                );
              })}
            </ul>
            <p className="sensor-shap-legend">
              <span>
                <i className="is-neg" aria-hidden="true" /> pulls the estimate down
              </span>
              <span>
                <i className="is-pos" aria-hidden="true" /> pushes it up
              </span>
            </p>
          </div>
        </div>
        <div className="drivers-foot">
          <InfoNote tone="neutral" icon={Info}>
            These bars show how much each reading moved <em>the model&apos;s estimate</em> from its starting point.
            They show what the model reacts to, not what is physically wrong inside the engine. An engineer should
            confirm any concern.
          </InfoNote>
        </div>
      </Panel>

      <Panel
        className="panel-flush"
        kicker="Latest readings"
        title="What the sensors are saying"
      >
        <div className="sensor-explain">
          <Explain>
            Each reading is compared with this engine&apos;s own early normal. &ldquo;Change vs early&rdquo; shows how
            far it has moved since then; the last column shows the direction over its whole life.
          </Explain>
        </div>
        <div className="table-scroll">
          <table className="data-table sensor-table">
            <thead>
              <tr>
                <th scope="col">Reading</th>
                <th scope="col" className="is-num">Now</th>
                <th scope="col" className="is-num col-md">Early normal</th>
                <th scope="col" className="is-num">Change vs early</th>
                <th scope="col" className="is-num col-lg">Last 10 cycles</th>
                <th scope="col" className="col-lg">Trend</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.map((row) => {
                const meta = SENSOR_BY_ID[row.sensor];
                const history = trajectories.sensor_history[row.sensor] || [];
                return (
                  <tr key={row.sensor}>
                    <td>
                      <span className="sensor-name-cell">
                        <span className="sensor-tag">{row.tag}</span>
                        <span>
                          <strong>{meta?.short || row.name}</strong>
                          <small>
                            {meta?.plain || row.name} · {row.sensor.toUpperCase()}
                            {row.unit && row.unit !== "—" ? ` · ${row.unit}` : ""}
                          </small>
                        </span>
                      </span>
                    </td>
                    <td className="is-num">
                      <strong className="mono">{formatSensorValue(row.current)}</strong>
                      {row.unit && row.unit !== "—" && <small className="unit"> {row.unit}</small>}
                    </td>
                    <td className="is-num col-md mono">{formatSensorValue(row.baseline)}</td>
                    <td className="is-num">
                      <span className="num-stack">
                        <strong>{formatSigned(row.change_pct, 2, "%")}</strong>
                        <small>
                          {formatSigned(row.delta_from_baseline, 2)}
                          {unitSuffix(row.unit)}
                        </small>
                      </span>
                    </td>
                    <td className="is-num col-lg mono">{formatSigned(row.delta_10, 2)}</td>
                    <td className="col-lg">
                      <Sparkline values={history} color={CHART_COLORS.navy} width={132} height={28} fill />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="panel-footnote panel-footnote-pad">
          Units follow the NASA C-MAPSS dataset: °R for temperature, psia for pressure, rpm for speed, lbm/s for bleed
          and pps/psi for the fuel-flow ratio.
        </p>
      </Panel>
    </div>
  );
}
