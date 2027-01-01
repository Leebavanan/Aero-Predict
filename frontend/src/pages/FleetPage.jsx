import { useEffect, useMemo } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Radar, Search, Wrench, X } from "lucide-react";
import {
  EmptyState,
  ErrorState,
  Explain,
  MicroBar,
  PageHeader,
  PageSkeleton,
  Panel,
  StatusBadge,
  cx,
} from "../components/ui";
import { api } from "../lib/api";
import { useAppData } from "../lib/appData";
import { formatInteger, formatNumber, statusMeta } from "../lib/format";
import { useApi, useDebouncedValue } from "../lib/useApi";

const STATUS_VALUES = ["critical", "warning", "monitor", "healthy"];
const PAGE_SIZE = 20;
const SORT_OPTIONS = [
  { value: "priority", label: "Most urgent first" },
  { value: "rul", label: "Fewest cycles left" },
  { value: "health", label: "Lowest engine health" },
  { value: "anomaly", label: "Most unusual readings" },
  { value: "cycles", label: "Most cycles seen" },
  { value: "engine", label: "Engine ID (A–Z)" },
];

function priorityTone(value) {
  if (value >= 80) return "critical";
  if (value >= 60) return "warning";
  if (value >= 30) return "monitor";
  return "healthy";
}

export default function FleetPage() {
  const { overview } = useAppData();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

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
  const statusParam = statuses.join(",");
  const sort = SORT_OPTIONS.some((option) => option.value === searchParams.get("sort"))
    ? searchParams.get("sort")
    : "priority";
  const order = searchParams.get("order") === "asc" ? "asc" : "desc";
  const parsedPage = Number.parseInt(searchParams.get("page") || "1", 10);
  const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  const debouncedQ = useDebouncedValue(q, 220);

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

  const { data, loading, error, reload } = useApi(
    () =>
      api.engines({
        search: debouncedQ,
        status: statusParam,
        sort,
        order,
        page,
        page_size: PAGE_SIZE,
      }),
    [debouncedQ, statusParam, sort, order, page],
    { keepPreviousData: true },
  );

  useEffect(() => {
    if (data && data.pages > 0 && page > data.pages) {
      updateParams({ page: data.pages });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, page]);

  const toggleStatus = (status) => {
    const next = statuses.includes(status) ? statuses.filter((item) => item !== status) : [...statuses, status];
    updateParams({ status: next, page: "" });
  };

  const clearFilters = () => updateParams({ q: "", status: "", page: "" });
  const hasFilters = Boolean(q.trim()) || statuses.length > 0;

  const items = data?.items || [];
  const total = data?.total ?? 0;
  const pages = data?.pages ?? 0;
  const start = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const end = Math.min(page * PAGE_SIZE, total);

  const header = (
    <PageHeader
      eyebrow="Engines"
      title="Every engine, one clear list"
      description="Search, filter and sort all 100 engines. Each row shows how much flying time our model thinks is left and how soon someone should take a look."
      meta={
        <span>
          <i aria-hidden="true" /> 100 simulated engines
          <i aria-hidden="true">·</i>
          {formatInteger(overview.summary.engines_need_attention)} need attention
          <i aria-hidden="true">·</i>
          {formatInteger(overview.summary.anomaly_flagged_count)} unusual reading patterns
        </span>
      }
      actions={
        <Link to="/maintenance" className="btn btn-primary">
          <Wrench size={15} aria-hidden="true" /> See maintenance plan
        </Link>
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
          <ErrorState title="We couldn't load the engine list" message={error.message} onRetry={reload} />
        </Panel>
      </div>
    );
  }

  return (
    <div className="page-flow fleet-page">
      {header}

      <Panel className="panel-flush registry-panel">
        <div className="registry-intro">
          <Explain>
            Every engine is placed in one of four condition groups using its estimated cycles left. Open any row to
            see the full story: trends, likely causes and the suggested next step.
          </Explain>
        </div>

        <div className="registry-toolbar">
          <div className="registry-search">
            <Search size={15} className="registry-search-icon" aria-hidden="true" />
            <label className="sr-only" htmlFor="registry-search-input">
              Search engines
            </label>
            <input
              id="registry-search-input"
              type="search"
              placeholder="Search by engine, tail or base…"
              value={q}
              onChange={(event) => updateParams({ q: event.target.value, page: "" })}
            />
            {q && (
              <button
                type="button"
                className="search-clear"
                aria-label="Clear registry filter"
                onClick={() => updateParams({ q: "", page: "" })}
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
              onClick={() => updateParams({ status: "", page: "" })}
            >
              All <b>{overview.summary.total_engines}</b>
            </button>
            {STATUS_VALUES.map((status) => {
              const meta = statusMeta(status);
              const active = statuses.includes(status);
              return (
                <button
                  key={status}
                  type="button"
                  className={cx("filter-chip", active && "is-active")}
                  style={{ "--chip-color": meta.color }}
                  aria-pressed={active}
                  onClick={() => toggleStatus(status)}
                >
                  <i style={{ background: meta.color }} aria-hidden="true" />
                  {meta.label} <b>{overview.status_counts[status]}</b>
                </button>
              );
            })}
          </div>

          <div className="registry-sort">
            <label className="sr-only" htmlFor="registry-sort">
              Sort engines
            </label>
            <select
              id="registry-sort"
              className="select select-sm"
              value={sort}
              onChange={(event) => updateParams({ sort: event.target.value, page: "" })}
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="icon-btn icon-btn-bordered"
              onClick={() => updateParams({ order: order === "desc" ? "asc" : "desc", page: "" })}
              aria-label={order === "desc" ? "Sorted high to low. Switch to low to high" : "Sorted low to high. Switch to high to low"}
              title={order === "desc" ? "High to low — click to flip" : "Low to high — click to flip"}
            >
              {order === "desc" ? <ArrowDown size={16} aria-hidden="true" /> : <ArrowUp size={16} aria-hidden="true" />}
            </button>
          </div>
        </div>

        {error && (
          <div className="inline-error">
            <ErrorState compact title="We couldn't refresh the list" message={error.message} onRetry={reload} />
          </div>
        )}

        {items.length === 0 ? (
          <div className="panel-pad">
            <EmptyState
              icon={Radar}
              title="No engines match these filters"
              message={
                hasFilters
                  ? "Try another engine, tail, base or condition — or clear the filters to see all 100 engines."
                  : "The list is empty in this snapshot."
              }
            >
              {hasFilters && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={clearFilters}>
                  Clear filters <X size={14} aria-hidden="true" />
                </button>
              )}
            </EmptyState>
          </div>
        ) : (
          <div className={cx("table-scroll registry-table-wrap", loading && "is-refreshing")} aria-busy={loading}>
            <table className="data-table registry-table">
              <thead>
                <tr>
                  <th scope="col">Engine</th>
                  <th scope="col">Condition</th>
                  <th scope="col" className="is-num">Cycles left</th>
                  <th scope="col" className="is-num col-md">Engine health</th>
                  <th scope="col" className="is-num col-lg">Pattern check</th>
                  <th scope="col" className="is-num">Urgency</th>
                  <th scope="col" aria-label="Open details" />
                </tr>
              </thead>
              <tbody>
                {items.map((engine) => (
                  <tr
                    key={engine.engine_id}
                    className="is-clickable"
                    onClick={() => navigate(`/engines/${engine.engine_id}`)}
                  >
                    <td>
                      <Link
                        to={`/engines/${engine.engine_id}`}
                        className="engine-cell-link"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <span className="engine-id">{engine.engine_id}</span>
                        <span className="engine-sub">
                          {engine.registration} · {engine.position} · {engine.base} · {formatInteger(engine.observed_cycles)} cycles seen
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
                    <td className="is-num col-md">
                      <span className="num-stack">
                        <strong>{formatNumber(engine.health_index, 1)}</strong>
                        <MicroBar
                          value={engine.health_index}
                          tone={engine.status === "healthy" ? "healthy" : engine.status}
                        />
                      </span>
                    </td>
                    <td className="is-num col-lg">
                      <span className="num-stack">
                        <strong>{formatNumber(engine.anomaly_score, 1)}</strong>
                        <small className={engine.anomaly_flag ? "flag-text" : undefined}>
                          {engine.anomaly_flag ? "Unusual pattern" : "Looks typical"}
                        </small>
                      </span>
                    </td>
                    <td className="is-num">
                      <span className="num-stack">
                        <strong>{formatNumber(engine.priority_index, 1)}</strong>
                        <MicroBar value={engine.priority_index} tone={priorityTone(engine.priority_index)} />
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
          <p className="registry-count" role="status">
            {total === 0 ? "No engines" : `Showing ${formatInteger(start)}–${formatInteger(end)} of ${formatInteger(total)} engines`}
            {loading && data ? <span className="refresh-note"> · updating…</span> : null}
          </p>
          {pages > 1 && (
            <nav className="pagination" aria-label="Engine list pages">
              <button
                type="button"
                className="page-btn"
                disabled={page <= 1}
                onClick={() => updateParams({ page: page - 1 <= 1 ? "" : page - 1 })}
                aria-label="Previous page"
              >
                <ChevronLeft size={15} aria-hidden="true" /> Prev
              </button>
              {Array.from({ length: pages }, (_, index) => index + 1).map((number) => (
                <button
                  key={number}
                  type="button"
                  className={cx("page-btn", "page-number", number === page && "is-active")}
                  aria-current={number === page ? "page" : undefined}
                  onClick={() => updateParams({ page: number === 1 ? "" : number })}
                >
                  {number}
                </button>
              ))}
              <button
                type="button"
                className="page-btn"
                disabled={page >= pages}
                onClick={() => updateParams({ page: page + 1 })}
                aria-label="Next page"
              >
                Next <ChevronRight size={15} aria-hidden="true" />
              </button>
            </nav>
          )}
        </div>
      </Panel>
    </div>
  );
}
