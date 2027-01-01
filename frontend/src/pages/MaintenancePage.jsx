import { useMemo } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ChevronRight, Download, ListFilter, ShieldCheck, Wrench, X } from "lucide-react";
import {
  EmptyState,
  ErrorState,
  Explain,
  InfoNote,
  KpiStrip,
  MicroBar,
  PageHeader,
  PageSkeleton,
  Panel,
  StatusBadge,
  cx,
} from "../components/ui";
import { api } from "../lib/api";
import { useAppData } from "../lib/appData";
import {
  downloadCsv,
  formatDate,
  formatInteger,
  formatNumber,
  formatPercent,
  statusLabel,
  statusMeta,
} from "../lib/format";
import { useApi } from "../lib/useApi";

const STATUS_VALUES = ["critical", "warning", "monitor", "healthy"];
const CODE_ORDER = [
  "immediate_review",
  "priority_inspection",
  "schedule_maintenance",
  "plan_inspection",
  "routine_monitoring",
];
const SHORT_LABELS = {
  immediate_review: "Review now",
  priority_inspection: "Inspect first",
  schedule_maintenance: "Plan maintenance",
  plan_inspection: "Plan an inspection",
  routine_monitoring: "Routine checks",
};
const FAST_CYCLES = 15;

function priorityTone(value) {
  if (value >= 80) return "critical";
  if (value >= 60) return "warning";
  if (value >= 30) return "monitor";
  return "healthy";
}

function matchesQuery(item, needle) {
  if (!needle) return true;
  const haystack = [
    item.engine_id,
    item.registration,
    item.base,
    item.position,
    item.status,
    item.recommendation_title,
    item.recommendation?.window,
    ...(item.top_drivers || []).flatMap((driver) => [driver.label, driver.tag]),
  ]
    .join(" ")
    .toLowerCase();
  return needle.split(/\s+/).every((token) => haystack.includes(token));
}

export default function MaintenancePage() {
  const { overview } = useAppData();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data, loading, error, reload } = useApi(() => api.maintenance(), []);

  const q = searchParams.get("q") || "";
  const statusParamRaw = searchParams.get("status") || "";
  const statuses = useMemo(
    () =>
      statusParamRaw
        .split(",")
        .map((value) => value.trim().toLowerCase())
        .filter((value) => STATUS_VALUES.includes(value)),
    [statusParamRaw],
  );
  const actionParam = searchParams.get("action") || "";
  const action = CODE_ORDER.includes(actionParam) ? actionParam : "";
  const fastOnly = searchParams.get("fast") === "1";

  const updateParams = (patch) => {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        Object.entries(patch).forEach(([key, value]) => {
          if (value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0)) {
            next.delete(key);
          } else {
            next.set(key, Array.isArray(value) ? value.join(",") : String(value));
          }
        });
        return next;
      },
      { replace: true },
    );
  };

  const items = data?.items || [];

  const codeInfo = useMemo(() => {
    const info = {};
    CODE_ORDER.forEach((code) => {
      const sample = items.find((item) => item.recommendation_code === code)?.recommendation;
      if (sample) info[code] = sample;
    });
    return info;
  }, [items]);

  const fastCount = useMemo(() => items.filter((item) => item.predicted_rul <= FAST_CYCLES).length, [items]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return items.filter((item) => {
      if (statuses.length && !statuses.includes(item.status)) return false;
      if (action && item.recommendation_code !== action) return false;
      if (fastOnly && item.predicted_rul > FAST_CYCLES) return false;
      if (!matchesQuery(item, needle)) return false;
      return true;
    });
  }, [items, q, statuses, action, fastOnly]);

  const hasFilters = Boolean(q.trim()) || statuses.length > 0 || Boolean(action) || fastOnly;
  const clearFilters = () => setSearchParams({}, { replace: true });
  const toggleStatus = (status) => {
    const next = statuses.includes(status) ? statuses.filter((item) => item !== status) : [...statuses, status];
    updateParams({ status: next });
  };

  const handleExport = () => {
    downloadCsv(`aeropredict-maintenance-plan-${new Date().toISOString().slice(0, 10)}.csv`, filtered, [
      { label: "Rank", value: (row) => row.rank },
      { label: "Engine", value: (row) => row.engine_id },
      { label: "Registration", value: (row) => row.registration },
      { label: "Position", value: (row) => row.position },
      { label: "Base", value: (row) => row.base },
      { label: "Status", value: (row) => statusLabel(row.status) },
      { label: "Estimated cycles left", value: (row) => row.predicted_rul },
      { label: "Likely range lower (80%)", value: (row) => row.rul_lower },
      { label: "Likely range upper (80%)", value: (row) => row.rul_upper },
      { label: "Health index", value: (row) => row.health_index },
      { label: "Unusualness score", value: (row) => row.anomaly_score },
      { label: "Unusual pattern", value: (row) => (row.anomaly_flag ? "yes" : "no") },
      { label: "Urgency score", value: (row) => row.priority_index },
      { label: "Risk within 30 cycles", value: (row) => row.failure_probability_30 },
      { label: "Suggested action", value: (row) => row.recommendation_title },
      { label: "Suggested window", value: (row) => row.recommendation_window },
      { label: "Main influences", value: (row) => (row.top_drivers || []).map((driver) => `${driver.tag} ${driver.shap}`).join("; ") },
    ]);
  };

  const header = (
    <PageHeader
      eyebrow="Maintenance"
      title="What to do next, in order"
      description="A simple work plan for all 100 engines. We rank each engine by how soon it may need attention and suggest a sensible next step for a maintenance controller to review."
      meta={
        <span>
          <i aria-hidden="true" /> Snapshot {formatDate(overview.generated_at)}
          <i aria-hidden="true">·</i>
          {formatInteger(overview.summary.high_priority_count)} high priority
          <i aria-hidden="true">·</i>
          Suggestions are planning aids, not approved work orders
        </span>
      }
      actions={
        <>
          <Link to="/model" className="btn btn-secondary">
            <ShieldCheck size={15} aria-hidden="true" /> How estimates are made
          </Link>
          <button type="button" className="btn btn-primary" onClick={handleExport} disabled={!data || filtered.length === 0}>
            <Download size={15} aria-hidden="true" /> Export CSV
          </button>
        </>
      }
    />
  );

  if (loading && !data) {
    return (
      <div className="page-flow">
        {header}
        <PageSkeleton variant="table" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="page-flow">
        {header}
        <Panel>
          <ErrorState title="We couldn't load the work plan" message={error.message} onRetry={reload} />
        </Panel>
      </div>
    );
  }

  const codeCounts = data.code_counts || {};
  const kpis = CODE_ORDER.map((code) => {
    const info = codeInfo[code];
    return {
      label: SHORT_LABELS[code],
      value: formatInteger(codeCounts[code] ?? 0),
      unit: codeCounts[code] === 1 ? "engine" : "engines",
      tone: info?.tone || "healthy",
      sub: info?.window || "—",
    };
  });

  return (
    <div className="page-flow maintenance-page">
      {header}

      <KpiStrip items={kpis} columns={5} className="plan-strip" />

      <Panel
        className="panel-flush queue-panel"
        kicker="Work plan"
        title="Engines in order of urgency"
        actions={
          <span className="panel-head-note" role="status">
            {filtered.length === items.length
              ? `${formatInteger(items.length)} engines`
              : `${formatInteger(filtered.length)} of ${formatInteger(items.length)} engines`}
          </span>
        }
      >
        <div className="registry-intro">
          <Explain>
            Rank 1 needs attention soonest. The score blends time left, the chance of needing attention within 30
            cycles and how unusual the readings look. Open a row to see the full story.
          </Explain>
        </div>

        <div className="registry-toolbar queue-toolbar">
          <div className="registry-search">
            <ListFilter size={15} className="registry-search-icon" aria-hidden="true" />
            <label className="sr-only" htmlFor="queue-search-input">
              Search the work plan
            </label>
            <input
              id="queue-search-input"
              type="search"
              placeholder="Search by engine, tail, base or step…"
              value={q}
              onChange={(event) => updateParams({ q: event.target.value })}
            />
            {q && (
              <button
                type="button"
                className="search-clear"
                aria-label="Clear queue search"
                onClick={() => updateParams({ q: "" })}
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="chip-row" role="group" aria-label="Filter by condition">
            <button
              type="button"
              className={cx("filter-chip", statuses.length === 0 && "is-active")}
              aria-pressed={statuses.length === 0}
              onClick={() => updateParams({ status: "" })}
            >
              All conditions
            </button>
            {STATUS_VALUES.map((status) => {
              const meta = statusMeta(status);
              return (
                <button
                  key={status}
                  type="button"
                  className={cx("filter-chip", statuses.includes(status) && "is-active")}
                  aria-pressed={statuses.includes(status)}
                  onClick={() => toggleStatus(status)}
                >
                  <i style={{ background: meta.color }} aria-hidden="true" />
                  {meta.label} <b>{overview.status_counts[status]}</b>
                </button>
              );
            })}
            <button
              type="button"
              className={cx("filter-chip", fastOnly && "is-active")}
              aria-pressed={fastOnly}
              onClick={() => updateParams({ fast: fastOnly ? "" : "1" })}
            >
              {FAST_CYCLES} cycles or fewer <b>{fastCount}</b>
            </button>
          </div>

          <div className="registry-sort">
            <label className="sr-only" htmlFor="queue-action-filter">
              Filter by suggested step
            </label>
            <select
              id="queue-action-filter"
              className="select select-sm"
              value={action}
              onChange={(event) => updateParams({ action: event.target.value })}
            >
              <option value="">All suggested steps</option>
              {CODE_ORDER.map((code) => (
                <option key={code} value={code}>
                  {SHORT_LABELS[code]} ({codeCounts[code] ?? 0})
                </option>
              ))}
            </select>
            {hasFilters && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={clearFilters}>
                Clear <X size={14} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="inline-error">
            <ErrorState compact title="We couldn't refresh the work plan" message={error.message} onRetry={reload} />
          </div>
        )}

        {filtered.length === 0 ? (
          <div className="panel-pad">
            <EmptyState
              icon={Wrench}
              title="No engines match these filters"
              message="Nothing in this snapshot fits this combination of search, condition, suggested step and time-left filters."
            >
              <button type="button" className="btn btn-secondary btn-sm" onClick={clearFilters}>
                Clear filters <X size={14} aria-hidden="true" />
              </button>
            </EmptyState>
          </div>
        ) : (
          <div className="table-scroll">
            <table className="data-table queue-table">
              <thead>
                <tr>
                  <th className="is-num" scope="col">#</th>
                  <th scope="col">Engine</th>
                  <th scope="col">Condition</th>
                  <th className="is-num" scope="col">Cycles left</th>
                  <th className="is-num col-md" scope="col">Risk in 30 cycles</th>
                  <th className="is-num" scope="col">Urgency</th>
                  <th scope="col">Suggested next step</th>
                  <th className="col-xl" scope="col">What pulls it down</th>
                  <th scope="col" aria-label="Open details" />
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => (
                  <tr
                    key={item.engine_id}
                    className="is-clickable"
                    onClick={() => navigate(`/engines/${item.engine_id}`)}
                  >
                    <td className="is-num mono rank-cell">{String(item.rank).padStart(2, "0")}</td>
                    <td>
                      <Link
                        to={`/engines/${item.engine_id}`}
                        className="engine-cell-link"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <span className="engine-id">{item.engine_id}</span>
                        <span className="engine-sub">
                          {item.registration} · {item.position} · {item.base}
                        </span>
                      </Link>
                    </td>
                    <td>
                      <span className="badge-stack">
                        <StatusBadge status={item.status} />
                        {item.anomaly_flag && (
                          <span className="flag-text" title={`Unusualness score ${formatNumber(item.anomaly_score, 1)} / 100`}>
                            Unusual pattern
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="is-num">
                      <span className="num-stack">
                        <strong>{formatNumber(item.predicted_rul, 1)}</strong>
                        <small>
                          likely {formatNumber(item.rul_lower, 1)}–{formatNumber(item.rul_upper, 1)}
                        </small>
                      </span>
                    </td>
                    <td className="is-num col-md mono">{formatPercent(item.failure_probability_30, 1)}</td>
                    <td className="is-num">
                      <span className="num-stack">
                        <strong>{formatNumber(item.priority_index, 1)}</strong>
                        <MicroBar value={item.priority_index} tone={priorityTone(item.priority_index)} />
                      </span>
                    </td>
                    <td>
                      <span className="cell-stack">
                        <strong>{item.recommendation_title}</strong>
                        <small>{item.recommendation_window}</small>
                      </span>
                    </td>
                    <td className="col-xl">
                      <span className="driver-tags" title="Cycle effect of each sensor on the estimate">
                        {(item.top_drivers || []).map((driver) => (
                          <span className="driver-tag" key={`${item.engine_id}-${driver.sensor}`}>
                            <b>{driver.tag}</b>
                            <i>{driver.shap > 0 ? "+" : driver.shap < 0 ? "−" : ""}{Math.abs(driver.shap).toFixed(1)}</i>
                          </span>
                        ))}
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
        )}

        <div className="registry-foot">
          <p className="registry-count">
            {hasFilters
              ? `Showing ${formatInteger(filtered.length)} of ${formatInteger(items.length)} engines`
              : `Showing all ${formatInteger(items.length)} engines, most urgent first`}
          </p>
          <p className="registry-foot-note">
            Numbers in &ldquo;What pulls it down&rdquo; show how many cycles each reading lowers the estimate by.
          </p>
        </div>
      </Panel>

      <Panel
        kicker="How suggestions are chosen"
        title="The five suggested steps"
        description="Each engine gets one suggestion from the same simple rule, based on its estimated cycles left."
      >
        <Explain label="Good to know">
          An unusual reading pattern can add a note to an inspection suggestion, but it never overrides the time-left
          rule. A maintenance controller should always review the suggestion.
        </Explain>
        <ol className="playbook-list">
          {CODE_ORDER.map((code) => {
            const info = codeInfo[code];
            if (!info) return null;
            return (
              <li key={code} className={cx("playbook-item glass-soft", `tone-${info.tone}`)}>
                <div className="playbook-head">
                  <span className="playbook-count">{codeCounts[code] ?? 0}</span>
                  <div>
                    <h3>{info.title}</h3>
                    <p>{info.window}</p>
                  </div>
                </div>
                <p className="playbook-detail">{info.detail}</p>
              </li>
            );
          })}
        </ol>
        <InfoNote tone="neutral" icon={ShieldCheck} className="playbook-note">
          <strong>A suggestion, not a decision.</strong> Urgency scores, risks and suggested steps are planning aids
          worked out from the model&apos;s estimates. They do not approve, delay or direct any maintenance or flight
          decision — qualified maintenance staff make those calls.
        </InfoNote>
      </Panel>
    </div>
  );
}
