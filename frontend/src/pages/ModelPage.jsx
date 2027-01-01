import { Link } from "react-router-dom";
import {
  ArrowRight,
  BookOpen,
  Database,
  ExternalLink,
  Gauge,
  Info,
  Layers,
  ListChecks,
  Scale,
  ShieldAlert,
  Target,
  TriangleAlert,
} from "lucide-react";
import { ScatterPlot } from "../components/charts";
import {
  ErrorState,
  Explain,
  InfoNote,
  KpiStrip,
  PageHeader,
  PageSkeleton,
  Panel,
  Tag,
  cx,
} from "../components/ui";
import { api } from "../lib/api";
import { useAppData } from "../lib/appData";
import { formatDate, formatInteger, formatNumber, titleCase } from "../lib/format";
import { SENSOR_BY_ID } from "../lib/sensors";
import { useApi } from "../lib/useApi";

const SIGNAL_LABELS = {
  mean5: "Average of the last 5 cycles",
  mean15: "Average of the last 15 cycles",
  raw: "Latest single reading",
  diff10: "Change over 10 cycles",
  std10: "Ups and downs over 10 cycles",
};

const HYPERPARAMETER_LABELS = {
  n_estimators: "Trees",
  learning_rate: "Learning rate",
  max_depth: "Max depth",
  subsample: "Row subsample",
  colsample_bytree: "Column subsample",
  min_child_weight: "Min child weight",
  reg_lambda: "L2 lambda",
  tree_method: "Tree method",
  random_state: "Random state",
};

function formatHyperValue(key, value) {
  if (typeof value === "number") {
    if (key === "learning_rate") return value.toFixed(3);
    if (key === "subsample" || key === "colsample_bytree" || key === "reg_lambda") return value.toFixed(2);
    return formatInteger(value);
  }
  return String(value);
}

function MetricCell({ label, value, unit, sub, tone }) {
  return (
    <div className={cx("metric-cell", tone && `tone-${tone}`)}>
      <span className="metric-cell-label">{label}</span>
      <strong className="metric-cell-value">
        {value}
        {unit && <small>{unit}</small>}
      </strong>
      {sub && <span className="metric-cell-sub">{sub}</span>}
    </div>
  );
}

export default function ModelPage() {
  const { overview } = useAppData();
  const { data: model, loading, error, reload } = useApi(() => api.model(), []);

  const header = (
    <PageHeader
      eyebrow="How it works"
      title="How AeroPredict reads an engine"
      description="In plain terms: we compare each engine's sensor readings with patterns from 100 simulated engines that ran until they needed maintenance. That gives an estimate of cycles left, a check for unusual readings and a suggested next step for someone to review."
      meta={
        model ? (
          <span>
            <i aria-hidden="true" /> {model.dataset.name} (simulated)
            <i aria-hidden="true">·</i>
            Last checked {formatDate(model.generated_at, true)}
          </span>
        ) : (
          <span>Loading the explanation…</span>
        )
      }
      actions={
        <>
          <Link to="/engines" className="btn btn-secondary">
            See engines <ArrowRight size={15} aria-hidden="true" />
          </Link>
          <Link to="/maintenance" className="btn btn-primary">
            Open maintenance plan <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </>
      }
    />
  );

  if (loading && !model) {
    return (
      <div className="page-flow">
        {header}
        <PageSkeleton />
      </div>
    );
  }

  if (error && !model) {
    return (
      <div className="page-flow">
        {header}
        <Panel>
          <ErrorState title="We couldn't load the explanation page" message={error.message} onRetry={reload} />
        </Panel>
      </div>
    );
  }

  const { metrics, dataset, candidates, feature_importance: importance, importance_by_signal: signalShares } = model;
  const uncapped = metrics.test_uncapped;
  const capped = metrics.test_capped;
  const calibration = metrics.calibration;
  const anomaly = model.anomaly_detection;
  const flaggedCount = overview.summary.anomaly_flagged_count;
  const totalEngines = overview.summary.total_engines || 1;
  const maxImportance = Math.max(...importance.map((item) => item.importance), 0.01);
  const topImportance = importance.slice(0, 8);
  const restImportance = importance.slice(8);

  const trustMetrics = [
    {
      label: "Engines held back for testing",
      value: formatInteger(dataset.test_engines),
      unit: "engines",
      sub: "Never seen during training",
      icon: Database,
    },
    {
      label: "Typical miss",
      value: formatNumber(capped.mae, 1),
      unit: "cycles",
      sub: `Average gap from the true value (${formatNumber(uncapped.mae, 1)} without the cap)`,
      icon: Target,
    },
    {
      label: "Likely range worked",
      value: formatNumber(metrics.interval_coverage_capped, 0),
      unit: "% of the time",
      sub: "Against capped true values",
      icon: Gauge,
    },
    {
      label: "Overall accuracy",
      value: formatNumber(capped.r2, 2),
      unit: "of 1.00",
      sub: "1.00 would be perfect",
      icon: Layers,
    },
  ];

  const kpis = [
    {
      label: "Typical miss · test",
      value: formatNumber(uncapped.mae, 2),
      unit: "cycles",
      sub: `RMSE ${formatNumber(uncapped.rmse, 2)} cycles`,
    },
    {
      label: "Overall accuracy · test",
      value: formatNumber(uncapped.r2, 3),
      sub: `R² with capped labels ${formatNumber(capped.r2, 3)}`,
    },
    {
      label: "NASA asymmetric score",
      value: formatNumber(uncapped.nasa, 1),
      sub: "Lower is better · late predictions penalised more",
    },
    {
      label: "Likely range coverage",
      value: formatNumber(metrics.interval_coverage_capped, 1),
      unit: "%",
      sub: `Capped labels · ${formatNumber(metrics.interval_coverage_uncapped, 1)}% uncapped`,
    },
    {
      label: "Range half-width",
      value: `±${formatNumber(metrics.interval_half_width, 2)}`,
      unit: "cycles",
      sub: `Width ${formatNumber(metrics.average_interval_width, 2)} cycles`,
    },
    {
      label: "Calibration RMSE",
      value: formatNumber(calibration.oof_rmse, 2),
      unit: "cycles",
      sub: `${calibration.oof_folds}-fold check on training engines`,
    },
  ];

  return (
    <div className="page-flow model-page">
      {header}

      <KpiStrip items={trustMetrics} columns={4} className="trust-kpis" />

      <section className="how-panel glass" aria-labelledby="how-title">
        <div className="how-head">
          <p className="panel-kicker">The short version</p>
          <h2 id="how-title">From readings to a clear next step</h2>
        </div>
        <ol className="how-steps">
          <li>
            <span className="how-step-num">1</span>
            <div>
              <h3>Listen to the engine</h3>
              <p>
                We use 14 useful readings from each engine and look at both the latest value and how it has moved
                over recent cycles — because slow trends are more telling than one noisy moment.
              </p>
            </div>
          </li>
          <li>
            <span className="how-step-num">2</span>
            <div>
              <h3>Compare with experience</h3>
              <p>
                A model trained on 100 simulated engines that ran until maintenance estimates how many cycles each
                test engine has left. A separate check looks for sensor patterns that seem unusual.
              </p>
            </div>
          </li>
          <li>
            <span className="how-step-num">3</span>
            <div>
              <h3>Turn it into a plan</h3>
              <p>
                Time left, near-term risk and unusualness become a simple urgency score and one suggested next step.
                A person always makes the final call.
              </p>
            </div>
          </li>
        </ol>
      </section>

      <Panel
        className="eval-panel"
        kicker="Checked on engines it never saw"
        title="How close are the estimates?"
        actions={<span className="panel-chip">{model.evaluation.length} held-back engines</span>}
      >
        <Explain>
          Each dot is one test engine at its last recorded cycle. The further right a dot sits, the more cycles it
          truly had left. Dots near the diagonal line mean the estimate matched reality.
        </Explain>
        <div className="eval-layout">
          <div className="eval-scatter">
            <ScatterPlot points={model.evaluation} height={350} />
          </div>
          <div className="eval-side">
            <div className="eval-metrics">
              <MetricCell
                label="Typical miss"
                value={formatNumber(capped.mae, 1)}
                unit="cycles"
                sub={`${formatNumber(uncapped.mae, 1)} cycles without the 125-cycle cap`}
              />
              <MetricCell
                label="Large misses count more"
                value={formatNumber(capped.rmse, 1)}
                unit="cycles"
                sub={`${formatNumber(uncapped.rmse, 1)} cycles without the cap`}
              />
              <MetricCell
                label="Likely range worked"
                value={formatNumber(metrics.interval_coverage_capped, 1)}
                unit="%"
                sub={`${formatNumber(metrics.interval_coverage_uncapped, 1)}% without the cap`}
                tone="attention"
              />
              <MetricCell
                label="Average direction"
                value={`+${formatNumber(capped.bias, 1)}`}
                unit="cycles"
                sub="On average, slightly overestimates life left"
              />
            </div>
            <ul className="eval-takeaways">
              <li>
                <strong>Most dots sit close to the line.</strong> The model is useful for sorting engines by urgency,
                not for pinpointing an exact replacement cycle.
              </li>
              <li>
                <strong>The likely range is honest about its limits.</strong> It covered {formatNumber(metrics.interval_coverage_capped, 1)}% of
                capped true values, but only {formatNumber(metrics.interval_coverage_uncapped, 1)}% of uncapped values. It can be
                too narrow when an engine still has a lot of life left.
              </li>
              <li>
                <strong>It leans slightly optimistic.</strong> On average it overestimates remaining life, so long
                estimates deserve extra care.
              </li>
            </ul>
          </div>
        </div>
      </Panel>

      <Panel
        kicker="What the model watches"
        title="Which readings matter most"
      >
        <Explain>
          Longer bars mean the model leaned on that reading more when making its estimates. It pays most attention to
          averages over the last 5 and 15 cycles, not to any single moment.
        </Explain>
        <div className="importance-layout">
          <div className="importance-list">
            <div className="importance-head" aria-hidden="true">
              <span>#</span>
              <span>Reading and signal</span>
              <span>How much the model relies on it</span>
              <span />
            </div>
            {topImportance.map((item, index) => (
              <div className="importance-row" key={item.feature}>
                <span className="importance-rank mono">{String(index + 1).padStart(2, "0")}</span>
                <span className="importance-label">
                  <strong>{item.label}</strong>
                  <small>
                    {item.tag} · {SENSOR_BY_ID[item.sensor]?.short || item.sensor_name}
                  </small>
                </span>
                <span className="importance-track" aria-hidden="true">
                  <span style={{ width: `${Math.max((item.importance / maxImportance) * 100, 2)}%` }} />
                </span>
                <span className="importance-value mono">{formatNumber(item.importance, 1)}%</span>
              </div>
            ))}
            {restImportance.length > 0 && (
              <details className="plain-details more-importance">
                <summary>See the other {restImportance.length} inputs</summary>
                <div className="more-importance-list">
                  {restImportance.map((item, index) => (
                    <div className="importance-row" key={item.feature}>
                      <span className="importance-rank mono">{String(index + 9).padStart(2, "0")}</span>
                      <span className="importance-label">
                        <strong>{item.label}</strong>
                        <small>
                          {item.tag} · {SENSOR_BY_ID[item.sensor]?.short || item.sensor_name}
                        </small>
                      </span>
                      <span className="importance-track" aria-hidden="true">
                        <span style={{ width: `${Math.max((item.importance / maxImportance) * 100, 2)}%` }} />
                      </span>
                      <span className="importance-value mono">{formatNumber(item.importance, 1)}%</span>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>

          <div className="importance-side">
            <h3 className="subhead">
              <Layers size={15} aria-hidden="true" /> Where the information comes from
            </h3>
            <div className="signal-share-list">
              {signalShares.map((item, index) => (
                <div className="signal-share" key={item.signal}>
                  <div className="signal-share-head">
                    <span>{SIGNAL_LABELS[item.signal] || item.signal}</span>
                    <strong>{formatNumber(item.share, 1)}%</strong>
                  </div>
                  <span className="signal-share-track" aria-hidden="true">
                    <span style={{ width: `${item.share}%`, opacity: 1 - index * 0.13 }} />
                  </span>
                </div>
              ))}
            </div>
            <p className="importance-side-note">
              Smoothing each reading over recent cycles gives the model a steady wear trend and softens
              cycle-to-cycle noise. The latest single reading, short-term change and volatility add only a small
              share.
            </p>
            <p className="panel-footnote">
              This shows what the model uses to make estimates, not what physically causes wear. Some readings move
              together, so credit between them can shift when the model is retrained.
            </p>
          </div>
        </div>
      </Panel>

      <Panel
        kicker="Pattern check"
        title="Spotting readings that look unusual"
        actions={<span className="panel-chip">Flag at score {formatNumber(anomaly.flag_threshold, 0)} or higher</span>}
      >
        <Explain>
          A separate check learns what healthy readings look like, then gives each new pattern an unusualness score
          from 0 to 100. It answers &ldquo;does this look odd?&rdquo; — not &ldquo;how long until it fails?&rdquo;
        </Explain>
        <div className="anomaly-layout">
          <div className="anomaly-main">
            <div className="flag-summary">
              <div className="flag-summary-number">
                <strong>{flaggedCount}</strong>
                <span>engines have an unusual pattern</span>
                <em>
                  {formatNumber((flaggedCount / totalEngines) * 100, 0)}% of the fleet · score {formatNumber(anomaly.flag_threshold, 0)} or higher
                </em>
              </div>
              <div className="flag-summary-rest">
                <strong>{totalEngines - flaggedCount}</strong>
                <span>look typical</span>
              </div>
            </div>
            <div
              className="flag-split"
              role="img"
              aria-label={`${flaggedCount} engines with an unusual pattern, ${totalEngines - flaggedCount} looking typical`}
            >
              <span className="is-flagged" style={{ width: `${(flaggedCount / totalEngines) * 100}%` }} />
              <span className="is-clear" style={{ width: `${((totalEngines - flaggedCount) / totalEngines) * 100}%` }} />
            </div>
            <div className="flag-split-legend">
              <span>
                <i className="is-flagged" aria-hidden="true" /> Unusual <b>{flaggedCount}</b>
              </span>
              <span>
                <i className="is-clear" aria-hidden="true" /> Typical <b>{totalEngines - flaggedCount}</b>
              </span>
            </div>
            <Link to="/engines?sort=anomaly" className="text-link anomaly-link">
              Sort the engine list by unusualness <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>

          <div className="anomaly-side">
            <div className="score-scale glass-soft">
              <div className="score-scale-head">
                <span>How to read the score</span>
                <strong>0 → 100</strong>
              </div>
              <div className="score-scale-track" aria-hidden="true">
                <span className="score-scale-fill" />
                <i style={{ left: "95%" }} />
              </div>
              <div className="score-scale-labels">
                <span>Looks typical</span>
                <span>Review at 95</span>
              </div>
              <p>
                About 5 in 100 healthy readings cross the review line by design, so a flag is a prompt to look — not
                proof of a fault. It adds 10% to the urgency score and never sets the condition band.
              </p>
            </div>
            <ul className="anomaly-points">
              <li>
                <ShieldAlert size={15} aria-hidden="true" />
                <span>
                  <b>Pattern, not prognosis.</b> Cycles left comes from the main model; the pattern check only says
                  how far today&apos;s readings sit from normal.
                </span>
              </li>
              <li>
                <ListChecks size={15} aria-hidden="true" />
                <span>
                  <b>A flag and a healthy engine can go together.</b> Most engines with an unusual pattern still
                  have plenty of cycles left.
                </span>
              </li>
            </ul>
          </div>
        </div>
      </Panel>

      <details className="tech-details glass">
        <summary>
          <span className="tech-summary-icon" aria-hidden="true">
            <Scale size={17} />
          </span>
          <span className="tech-summary-text">
            <strong>Behind the numbers</strong>
            <small>For technical readers: model card, full metrics, alternatives tried, calibration and limits</small>
          </span>
          <span className="tech-summary-hint">Open</span>
        </summary>
        <div className="tech-body">
          <KpiStrip items={kpis} columns={6} className="tech-kpis" />

          <div className="grid grid-2 model-card-grid">
            <Panel kicker="Model card" title={model.chosen_model} description={model.model_type} actions={<span className="panel-chip">{model.model_version}</span>}>
              <p className="tech-lead">
                Chosen from {candidates.length} candidates on validation RMSE and the asymmetric NASA score.{" "}
                {model.selection_reason}
              </p>
              <h3 className="subhead">
                Settings <span>fixed before testing · seed 42</span>
              </h3>
              <dl className="hyper-grid">
                {Object.entries(model.hyperparameters).map(([key, value]) => (
                  <div key={key}>
                    <dt>{HYPERPARAMETER_LABELS[key] || titleCase(key.replace(/_/g, " "))}</dt>
                    <dd>{formatHyperValue(key, value)}</dd>
                  </div>
                ))}
              </dl>
              <InfoNote tone="neutral" icon={Scale} className="model-card-note">
                Test labels were used for reporting only. Model choice, settings and range calibration came from
                training data and validation splits.
              </InfoNote>
            </Panel>

            <Panel
              kicker="Evidence base"
              title="Dataset and inputs"
              description={`${model.dataset.name} — simulated turbofan run-to-failure data with one fault mode and one operating regime.`}
            >
              <dl className="fact-grid">
                <div>
                  <dt>Training set</dt>
                  <dd>
                    {dataset.train_engines} engines <small>· {formatInteger(dataset.train_rows)} rows</small>
                  </dd>
                </div>
                <div>
                  <dt>Held-out test set</dt>
                  <dd>
                    {dataset.test_engines} engines <small>· {formatInteger(dataset.test_rows)} rows</small>
                  </dd>
                </div>
                <div>
                  <dt>Fault mode</dt>
                  <dd>{dataset.fault_mode}</dd>
                </div>
                <div>
                  <dt>Operating regime</dt>
                  <dd>{dataset.operating_regime}</dd>
                </div>
                <div>
                  <dt>Target</dt>
                  <dd>{dataset.target}</dd>
                </div>
                <div>
                  <dt>Inputs</dt>
                  <dd>
                    {dataset.engineered_features} <small>· {dataset.sensors_used.length} readings × {dataset.signals_per_sensor.length} signals</small>
                  </dd>
                </div>
              </dl>

              <div className="sensor-tags-block">
                <p className="field-label">Readings used ({dataset.sensors_used.length} of 21)</p>
                <div className="tag-cloud">
                  {dataset.sensors_used.map((sensor) => (
                    <span className="sensor-pill" key={sensor}>
                      <b>{SENSOR_BY_ID[sensor]?.tag || sensor}</b>
                      {SENSOR_BY_ID[sensor]?.short || sensor}
                    </span>
                  ))}
                </div>
              </div>
              <div className="sensor-tags-block">
                <p className="field-label">Readings dropped ({dataset.sensors_dropped.length})</p>
                <div className="tag-cloud">
                  {dataset.sensors_dropped.map((sensor) => (
                    <span className="sensor-pill is-dropped" key={sensor}>
                      <b>{sensor}</b> almost constant
                    </span>
                  ))}
                </div>
              </div>
              <div className="sensor-tags-block">
                <p className="field-label">Signals built per reading</p>
                <div className="tag-cloud">
                  {dataset.signals_per_sensor.map((signal) => (
                    <Tag key={signal} tone="neutral">
                      {signal}
                    </Tag>
                  ))}
                </div>
              </div>
            </Panel>
          </div>

          <Panel kicker="Held-out evaluation" title="Full test metrics" className="tech-section">
            <div className="metric-table-wrap">
              <table className="data-table metric-table">
                <thead>
                  <tr>
                    <th scope="col">Metric</th>
                    <th className="is-num" scope="col">Uncapped labels</th>
                    <th className="is-num" scope="col">Capped at 125</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th scope="row">RMSE (cycles)</th>
                    <td className="is-num mono">{formatNumber(uncapped.rmse, 2)}</td>
                    <td className="is-num mono">{formatNumber(capped.rmse, 2)}</td>
                  </tr>
                  <tr>
                    <th scope="row">MAE (cycles)</th>
                    <td className="is-num mono">{formatNumber(uncapped.mae, 2)}</td>
                    <td className="is-num mono">{formatNumber(capped.mae, 2)}</td>
                  </tr>
                  <tr>
                    <th scope="row">R²</th>
                    <td className="is-num mono">{formatNumber(uncapped.r2, 4)}</td>
                    <td className="is-num mono">{formatNumber(capped.r2, 4)}</td>
                  </tr>
                  <tr>
                    <th scope="row">NASA asymmetric score</th>
                    <td className="is-num mono">{formatNumber(uncapped.nasa, 1)}</td>
                    <td className="is-num mono">{formatNumber(capped.nasa, 1)}</td>
                  </tr>
                  <tr>
                    <th scope="row">Mean bias (cycles)</th>
                    <td className="is-num mono">+{formatNumber(uncapped.bias, 2)}</td>
                    <td className="is-num mono">+{formatNumber(capped.bias, 2)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="eval-note">
              <strong>Intervals:</strong> constant-width 80% bands (±{formatNumber(metrics.interval_half_width, 2)} cycles)
              calibrated from {calibration.oof_folds}-fold out-of-fold training residuals, not from test data. Coverage
              is {formatNumber(metrics.interval_coverage_capped, 1)}% against capped test labels and{" "}
              {formatNumber(metrics.interval_coverage_uncapped, 1)}% against uncapped labels.
            </p>

            <div className="calibration-strip">
              <div className="calibration-head">
                <span className="panel-kicker">Calibration check</span>
                <span>
                  Out-of-fold predictions on training engines, grouped by engine so no engine appears in both fit
                  and calibration folds.
                </span>
              </div>
              <dl className="calibration-grid">
                <div>
                  <dt>Folds</dt>
                  <dd>{calibration.oof_folds}</dd>
                </div>
                <div>
                  <dt>OOF rows</dt>
                  <dd>{formatInteger(calibration.calibration_rows)}</dd>
                </div>
                <div>
                  <dt>OOF RMSE</dt>
                  <dd>
                    {formatNumber(calibration.oof_rmse, 3)}
                    <small>cyc</small>
                  </dd>
                </div>
                <div>
                  <dt>OOF MAE</dt>
                  <dd>
                    {formatNumber(calibration.oof_mae, 2)}
                    <small>cyc</small>
                  </dd>
                </div>
                <div>
                  <dt>OOF R²</dt>
                  <dd>{formatNumber(calibration.oof_r2, 4)}</dd>
                </div>
                <div>
                  <dt>OOF coverage</dt>
                  <dd>
                    {formatNumber(calibration.oof_coverage * 100, 2)}
                    <small>%</small>
                  </dd>
                </div>
                <div>
                  <dt>Half-width</dt>
                  <dd>
                    ±{formatNumber(calibration.interval_half_width, 3)}
                    <small>cyc</small>
                  </dd>
                </div>
              </dl>
            </div>
          </Panel>

          <Panel
            className="panel-flush tech-section"
            kicker="Model selection"
            title="Alternatives tried"
            description="Four model families were trained on the same inputs and splits. Selection used validation RMSE and the asymmetric NASA score; test columns are shown for transparency, not for tuning."
          >
            <div className="table-scroll">
              <table className="data-table candidate-table">
                <thead>
                  <tr>
                    <th scope="col">Candidate</th>
                    <th scope="col">Status</th>
                    <th className="is-num" scope="col">Validation RMSE</th>
                    <th className="is-num" scope="col">Test RMSE</th>
                    <th className="is-num col-md" scope="col">Test MAE</th>
                    <th className="is-num" scope="col">Test NASA score</th>
                    <th className="is-num col-lg" scope="col">Test R²</th>
                    <th className="is-num col-md" scope="col">Fit time</th>
                  </tr>
                </thead>
                <tbody>
                  {candidates.map((candidate) => (
                    <tr key={candidate.model} className={cx(candidate.selected && "is-selected")}>
                      <th scope="row">
                        <span className="candidate-name">
                          <strong>{candidate.model}</strong>
                          {candidate.selected && <span className="candidate-star" aria-hidden="true" />}
                        </span>
                      </th>
                      <td>{candidate.selected ? <Tag tone="healthy">Selected</Tag> : <Tag tone="neutral">Not selected</Tag>}</td>
                      <td className="is-num mono">{formatNumber(candidate.validation.rmse, 2)}</td>
                      <td className="is-num mono">{formatNumber(candidate.test.rmse, 2)}</td>
                      <td className="is-num mono col-md">{formatNumber(candidate.test.mae, 2)}</td>
                      <td className="is-num mono">{formatNumber(candidate.test.nasa, 1)}</td>
                      <td className="is-num mono col-lg">{formatNumber(candidate.test.r2, 4)}</td>
                      <td className="is-num mono col-md">{formatNumber(candidate.fit_seconds, 1)} s</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="candidate-foot">
              <InfoNote tone="neutral" icon={Info}>
                ExtraTrees had a slightly lower test RMSE ({formatNumber(candidates.find((item) => item.model === "ExtraTrees")?.test.rmse, 2)} vs{" "}
                {formatNumber(candidates.find((item) => item.model === "XGBoost")?.test.rmse, 2)}), but XGBoost had the best
                validation RMSE and test NASA score. Choosing on validation performance avoids tuning to the test set.
              </InfoNote>
            </div>
          </Panel>

          <Panel
            kicker="Limitations"
            title="What this model does not establish"
            description="Read these before acting on any output. They are part of the model card."
            actions={<Tag tone="warning" icon={TriangleAlert}>Interpretation limits</Tag>}
            className="tech-section"
          >
            <ol className="limitations-list">
              {model.limitations.map((item, index) => (
                <li key={item}>
                  <span className="limitation-index mono">{String(index + 1).padStart(2, "0")}</span>
                  <p>{item}</p>
                </li>
              ))}
            </ol>
            <InfoNote tone="warning" icon={BookOpen} className="limitations-note">
              <strong>Decision support only.</strong> {model.disclaimer}
            </InfoNote>
          </Panel>

          <div className="tech-foot">
            <a href="/api/docs" target="_blank" rel="noreferrer" className="btn btn-secondary btn-sm">
              API documentation <ExternalLink size={14} aria-hidden="true" />
            </a>
          </div>
        </div>
      </details>
    </div>
  );
}
