import { useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  CircleAlert,
  Cpu,
  Gauge,
  Radar,
  ShieldCheck,
  Wrench,
} from "lucide-react";
import { DonutChart } from "../components/charts";
import { Explain, KpiStrip, MicroBar, PageHeader, Panel, StatusBadge, cx } from "../components/ui";
import { useAppData } from "../lib/appData";
import { CHART_COLORS, formatDate, formatInteger, formatNumber, statusMeta } from "../lib/format";

const BUCKET_COLORS = {
  critical: CHART_COLORS.red,
  warning: CHART_COLORS.amber,
  monitor: CHART_COLORS.blue,
  healthy: CHART_COLORS.teal,
};

function bucketTone(bucket) {
  if (bucket.upper <= 25) return "critical";
  if (bucket.upper <= 45) return "warning";
  if (bucket.upper <= 70) return "monitor";
  return "healthy";
}

function severityLabel(severity) {
  if (severity === "info") return "Info";
  return statusMeta(severity).label;
}

function priorityTone(value) {
  if (value >= 80) return "critical";
  if (value >= 60) return "warning";
  if (value >= 30) return "monitor";
  return "healthy";
}

export default function OverviewPage() {
  const { overview } = useAppData();
  const navigate = useNavigate();
  const {
    summary,
    status_distribution: distribution,
    rul_buckets: buckets,
    priority_queue: queue,
    alerts,
    engines,
    model_card: model,
    generated_at: generatedAt,
  } = overview;

  const orderedEngines = useMemo(
    () => [...engines].sort((a, b) => b.priority_index - a.priority_index || a.engine_id.localeCompare(b.engine_id)),
    [engines],
  );
  const featured = queue[0] || orderedEngines[0];
  const donutData = distribution.map((item) => ({
    label: item.label,
    count: item.count,
    share: item.share,
    color: statusMeta(item.status).color,
  }));
  const maxBucket = Math.max(...buckets.map((bucket) => bucket.count), 1);
  const latestRulBucket = buckets[0];
  const ampleCount = buckets.filter((bucket) => bucket.lower >= 70).reduce((sum, bucket) => sum + bucket.count, 0);
  const topAlerts = alerts.slice(0, 5);
  const topQueue = queue.slice(0, 6);

  const kpis = [
    {
      label: "Engines watched",
      value: formatInteger(summary.total_engines),
      unit: "engines",
      sub: `${summary.critical_count} critical · ${summary.warning_count} warning`,
      icon: Radar,
    },
    {
      label: "Need attention",
      value: formatInteger(summary.engines_need_attention),
      unit: "engines",
      tone: "attention",
      sub: "Anything not in the healthy group",
      icon: CircleAlert,
    },
    {
      label: "Average cycles left",
      value: formatNumber(summary.average_predicted_rul, 1),
      unit: "cycles",
      sub: `Midpoint ${formatNumber(summary.median_predicted_rul, 1)} cycles`,
      icon: Gauge,
    },
    {
      label: "Due within 15 cycles",
      value: formatInteger(summary.inspection_due_15),
      unit: "engines",
      tone: "critical",
      sub: "Look at these first",
      icon: Wrench,
    },
  ];

  return (
    <div className="page-flow overview-page">
      <PageHeader
        eyebrow="Overview"
        title="Know which engine needs attention next."
        description="A calm view of all 100 engines. We turn their latest sensor readings into simple priorities, so the right people can look in the right place first."
        meta={
          <span>
            <i aria-hidden="true" /> Snapshot {formatDate(generatedAt)}
            <i aria-hidden="true">·</i>
            100 simulated engines
            <i aria-hidden="true">·</i>
            {formatInteger(summary.alert_count)} alerts raised
          </span>
        }
        actions={
          <>
            <Link to="/engines" className="btn btn-secondary">
              <Radar size={15} aria-hidden="true" /> Browse engines
            </Link>
            <Link to="/maintenance" className="btn btn-primary">
              <Wrench size={15} aria-hidden="true" /> See the work plan
            </Link>
          </>
        }
      />

      {/* Main story: fleet posture + top engine */}
      <section className="hero-panel glass" aria-labelledby="fleet-posture-title">
        <div className="hero-main">
          <p className="panel-kicker">Right now</p>
          <h2 id="fleet-posture-title" className="hero-headline">
            <span className="hero-number">{summary.engines_need_attention}</span>
            <span className="hero-headline-text">
              of {summary.total_engines} engines
              <br />
              deserve a closer look
            </span>
          </h2>
          <p className="hero-sub">
            <strong>{summary.critical_count} are critical</strong> and <strong>{summary.warning_count} are on warning</strong>.
            The rest are either worth watching or healthy for now.
          </p>

          <div
            className="pulse-strip"
            role="group"
            aria-label="One dot per engine, ordered by urgency. Select a dot to open that engine."
          >
            {orderedEngines.map((engine) => (
              <Link
                key={engine.engine_id}
                to={`/engines/${engine.engine_id}`}
                className={cx("pulse-cell", `tone-${engine.status}`)}
                style={{ background: statusMeta(engine.status).color }}
                aria-label={`${engine.engine_id}, ${statusMeta(engine.status).label}, ${formatNumber(engine.predicted_rul, 1)} cycles left`}
                title={`${engine.engine_id} · ${statusMeta(engine.status).label} · ${formatNumber(engine.predicted_rul, 1)} cycles left`}
              />
            ))}
          </div>
          <div className="pulse-legend">
            {distribution.map((item) => (
              <Link key={item.status} to={`/engines?status=${item.status}`} className="pulse-legend-item">
                <i style={{ background: statusMeta(item.status).color }} aria-hidden="true" />
                {item.label} <b>{item.count}</b>
              </Link>
            ))}
            <span className="pulse-strip-note">One dot per engine · most urgent first</span>
          </div>
        </div>

        <div className="hero-feature">
          <div className="hero-feature-glow" aria-hidden="true" />
          <p className="panel-kicker">Look at this one first</p>
          <div className="feature-top">
            <span className="feature-id">{featured.engine_id}</span>
            <StatusBadge status={featured.status} />
          </div>
          <p className="feature-meta">
            {featured.registration} · {featured.position} · {featured.base} base
          </p>

          <div className="feature-metrics">
            <div>
              <span>Cycles left</span>
              <strong>
                {formatNumber(featured.predicted_rul, 1)}
                <small>cycles</small>
              </strong>
              <em>
                Likely between {formatNumber(featured.rul_lower, 1)} and {formatNumber(featured.rul_upper, 1)}
              </em>
            </div>
            <div>
              <span>Urgency</span>
              <strong>
                {formatNumber(featured.priority_index, 1)}
                <small>/ 100</small>
              </strong>
              <em>Engine health {formatNumber(featured.health_index, 1)} / 100</em>
            </div>
          </div>

          <div className="feature-rec">
            <span>Suggested next step</span>
            <strong>{featured.recommendation_title}</strong>
            <em>{featured.recommendation_window}</em>
          </div>

          <div className="feature-actions">
            <Link to={`/engines/${featured.engine_id}`} className="btn btn-primary btn-sm">
              Open {featured.engine_id} <ArrowUpRight size={15} aria-hidden="true" />
            </Link>
            <Link to={`/twin?engine=${featured.engine_id}`} className="btn btn-glass btn-sm">
              <Cpu size={15} aria-hidden="true" /> See it in 3D
            </Link>
          </div>
        </div>
      </section>

      <KpiStrip items={kpis} columns={4} />

      <div className="grid grid-2 overview-insight-grid">
        <Panel
          kicker="Condition mix"
          title="How the fleet is doing"
          actions={
            <Link to="/engines" className="text-link">
              All engines <ArrowRight size={14} aria-hidden="true" />
            </Link>
          }
        >
          <Explain>
            Every engine sits in one of four groups, based on how many flight cycles our model thinks it has left.
          </Explain>
          <DonutChart data={donutData} total={summary.total_engines} caption="engines" size={196} thickness={24} />
          <p className="band-line">
            Critical ≤ 20 cycles · Warning 21–45 · Watch 46–80 · Healthy more than 80
          </p>
        </Panel>

        <Panel kicker="Cycles left" title="How much flying time the fleet has" tone="cool">
          <Explain>
            Each bar counts engines by how many cycles they have left. Longer bars mean more engines in that group.
          </Explain>
          <div className="exposure-chart" role="img" aria-label="Engines grouped by estimated cycles left">
            {buckets.map((bucket) => {
              const tone = bucketTone(bucket);
              const width = Math.max((bucket.count / maxBucket) * 100, 2);
              return (
                <div className="exposure-row" key={bucket.label} title={`${bucket.count} engines with ${bucket.label} cycles left`}>
                  <span className="exposure-label">{bucket.label}</span>
                  <span className="exposure-track">
                    <span
                      className="exposure-bar"
                      style={{ width: `${width}%`, background: BUCKET_COLORS[tone] }}
                    />
                  </span>
                  <span className="exposure-count">{bucket.count}</span>
                </div>
              );
            })}
          </div>
          <div className="exposure-callouts">
            <div className="callout-tile tone-critical">
              <strong>{latestRulBucket.count}</strong>
              <span>engines have {formatInteger(latestRulBucket.upper)} cycles or fewer</span>
            </div>
            <div className="callout-tile tone-healthy">
              <strong>{ampleCount}</strong>
              <span>engines have more than 70 cycles left</span>
            </div>
          </div>
        </Panel>
      </div>

      <div className="grid grid-main-side overview-queue-grid">
        <Panel
          className="panel-flush"
          kicker="Priority list"
          title="Who to look at first"
          description="Sorted by a simple urgency score that blends time left, near-term risk and unusual readings."
          actions={
            <Link to="/maintenance" className="text-link">
              Full plan <ArrowRight size={14} aria-hidden="true" />
            </Link>
          }
        >
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th className="is-num" scope="col">#</th>
                  <th scope="col">Engine</th>
                  <th scope="col">Condition</th>
                  <th className="is-num" scope="col">Cycles left</th>
                  <th className="is-num" scope="col">Urgency</th>
                  <th className="col-optional" scope="col">Suggested next step</th>
                  <th scope="col" aria-label="Open details" />
                </tr>
              </thead>
              <tbody>
                {topQueue.map((engine, index) => (
                  <tr
                    key={engine.engine_id}
                    className="is-clickable"
                    onClick={() => navigate(`/engines/${engine.engine_id}`)}
                  >
                    <td className="is-num rank-cell">{String(index + 1).padStart(2, "0")}</td>
                    <td>
                      <Link
                        to={`/engines/${engine.engine_id}`}
                        className="engine-cell-link"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <span className="engine-id">{engine.engine_id}</span>
                        <span className="engine-sub">
                          {engine.registration} · {engine.position} · {engine.base}
                        </span>
                      </Link>
                    </td>
                    <td>
                      <StatusBadge status={engine.status} />
                    </td>
                    <td className="is-num">
                      <span className="num-stack">
                        <strong>{formatNumber(engine.predicted_rul, 1)}</strong>
                        <small>
                          likely {formatNumber(engine.rul_lower, 1)}–{formatNumber(engine.rul_upper, 1)}
                        </small>
                      </span>
                    </td>
                    <td className="is-num">
                      <span className="num-stack">
                        <strong>{formatNumber(engine.priority_index, 1)}</strong>
                        <MicroBar value={engine.priority_index} tone={priorityTone(engine.priority_index)} />
                      </span>
                    </td>
                    <td className="col-optional">
                      <span className="cell-stack">
                        <strong>{engine.recommendation_title}</strong>
                        <small>{engine.recommendation_window}</small>
                      </span>
                    </td>
                    <td className="cell-arrow" aria-hidden="true">
                      <ChevronRight size={16} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel
          kicker="Notifications"
          title="Latest alerts"
          description={`${summary.alert_count} in total · ${summary.actionable_alert_count} need action`}
          actions={<span className="panel-head-note">Newest first</span>}
        >
          <Explain label="What this is">
            Short notices raised when an engine&apos;s condition changes or its readings look unusual.
          </Explain>
          {topAlerts.length === 0 ? (
            <p className="muted">No alerts in this snapshot.</p>
          ) : (
            <ul className="alert-feed">
              {topAlerts.map((alert) => {
                const meta = statusMeta(alert.severity);
                return (
                  <li key={alert.id}>
                    <Link to={`/engines/${alert.engine_id}`} className="alert-feed-item glass-soft">
                      <span className="alert-feed-dot" style={{ background: meta.color }} aria-hidden="true" />
                      <span className="alert-feed-main">
                        <span className="alert-feed-meta">
                          <span style={{ color: meta.text }}>{severityLabel(alert.severity)}</span>
                          <i aria-hidden="true">·</i>
                          {alert.engine_id} · {alert.registration}
                        </span>
                        <strong>{alert.title}</strong>
                        <span className="alert-feed-action">{alert.action}</span>
                      </span>
                      <ChevronRight size={15} className="alert-feed-arrow" aria-hidden="true" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="panel-footnote">Open the bell at the top for all alerts.</p>
        </Panel>
      </div>

      <section className="trust-strip glass" aria-labelledby="trust-title">
        <div className="trust-copy">
          <span className="trust-icon" aria-hidden="true">
            <ShieldCheck size={20} />
          </span>
          <div>
            <p className="panel-kicker">Can you trust the estimates?</p>
            <h2 id="trust-title">Checked on 100 engines the model had never seen.</h2>
            <p>
              These are real results on simulated test data. They show how close the estimates usually are — and where
              the limits are.
            </p>
          </div>
        </div>
        <dl className="trust-metrics">
          <div>
            <dt>Typical miss</dt>
            <dd>
              {formatNumber(model.test_mae, 1)}
              <small>cycles</small>
            </dd>
          </div>
          <div>
            <dt>Likely range worked</dt>
            <dd>
              {formatNumber(model.interval_coverage_capped, 0)}
              <small>% of the time</small>
            </dd>
          </div>
          <div>
            <dt>Overall accuracy</dt>
            <dd>
              {formatNumber(model.test_r2, 2)}
              <small>1.00 is perfect</small>
            </dd>
          </div>
        </dl>
        <Link to="/model" className="btn btn-glass trust-link">
          How it works <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </section>
    </div>
  );
}
