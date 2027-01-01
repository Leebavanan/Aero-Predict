import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowRight, Bell, X } from "lucide-react";
import { useAppData } from "../../lib/appData";
import { useClickOutside } from "../../lib/hooks";
import { statusMeta } from "../../lib/format";
import { cx } from "../ui";

const SEVERITY_RANK = { critical: 0, warning: 1, monitor: 2, info: 3 };

function severityLabel(severity) {
  if (severity === "info") return "Info";
  return statusMeta(severity).label;
}

export default function AlertsPopover() {
  const { overview } = useAppData();
  const navigate = useNavigate();
  const location = useLocation();
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("actionable");

  const { alerts } = overview;
  const { alert_count: totalAlerts, actionable_alert_count: actionableCount } = overview.summary;

  const actionable = useMemo(
    () => alerts.filter((alert) => alert.severity === "critical" || alert.severity === "warning"),
    [alerts],
  );

  const visible = useMemo(() => {
    if (filter === "actionable") return actionable;
    return [...alerts].sort(
      (a, b) => (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9) || b.priority_index - a.priority_index,
    );
  }, [actionable, alerts, filter]);

  useClickOutside(rootRef, () => setOpen(false), open);

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return (
    <div className="alerts" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className={cx("icon-btn bell-btn", open && "is-open")}
        aria-label={`Alerts: ${actionableCount} need action of ${totalAlerts} total`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Bell size={18} aria-hidden="true" />
        {actionableCount > 0 && (
          <span className="bell-count" aria-hidden="true">
            {actionableCount}
          </span>
        )}
      </button>

      {open && (
        <div className="alerts-panel" role="dialog" aria-label="Fleet alerts">
          <header className="alerts-head">
            <div>
              <p className="panel-kicker">Notifications</p>
              <h2>What needs a look</h2>
              <p className="alerts-sub">
                {totalAlerts} in total · {actionableCount} need action now
              </p>
            </div>
            <button
              type="button"
              className="icon-btn icon-btn-sm"
              aria-label="Close alerts"
              onClick={() => {
                setOpen(false);
                buttonRef.current?.focus();
              }}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </header>

          <div className="alerts-tabs" role="group" aria-label="Filter alerts">
            <button
              type="button"
              className={cx("alerts-tab", filter === "actionable" && "is-active")}
              aria-pressed={filter === "actionable"}
              onClick={() => setFilter("actionable")}
            >
Needs action <b>{actionable.length}</b>
            </button>
            <button
              type="button"
              className={cx("alerts-tab", filter === "all" && "is-active")}
              aria-pressed={filter === "all"}
              onClick={() => setFilter("all")}
            >
              All alerts <b>{alerts.length}</b>
            </button>
          </div>

          {visible.length === 0 ? (
            <p className="alerts-empty">No alerts in this view.</p>
          ) : (
            <ul className="alerts-list">
              {visible.map((alert) => {
                const meta = statusMeta(alert.severity);
                return (
                  <li key={alert.id}>
                    <button
                      type="button"
                      className="alert-item"
                      style={{ "--tone-color": meta.color }}
                      onClick={() => {
                        setOpen(false);
                        navigate(`/engines/${alert.engine_id}`);
                      }}
                    >
                      <span className="alert-rail" aria-hidden="true" />
                      <span className="alert-main">
                        <span className="alert-top">
                          <span className="alert-sev" style={{ color: meta.text }}>
                            {severityLabel(alert.severity)}
                          </span>
                          <span className="alert-engine">
                            {alert.engine_id} · {alert.registration} · {alert.position}
                          </span>
                        </span>
                        <strong className="alert-title">{alert.title}</strong>
                        <span className="alert-msg">{alert.message}</span>
                        <span className="alert-action">
                          {alert.action} <ArrowRight size={13} aria-hidden="true" />
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          <footer className="alerts-foot">
            <span>Based on cycles left, unusual patterns and simple rules.</span>
            <Link to="/maintenance" onClick={() => setOpen(false)} className="text-link">
              See maintenance plan <ArrowRight size={13} aria-hidden="true" />
            </Link>
          </footer>
        </div>
      )}
    </div>
  );
}
