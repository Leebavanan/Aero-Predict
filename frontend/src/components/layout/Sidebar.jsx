import { Link, NavLink } from "react-router-dom";
import { ShieldCheck, X } from "lucide-react";
import BrandMark from "../BrandMark";
import { cx } from "../ui";
import { useAppData } from "../../lib/appData";
import { STATUS_ORDER, formatInteger, statusMeta } from "../../lib/format";
import { NAV_GROUPS } from "../navigation";

export default function Sidebar({ open, onClose }) {
  const { overview } = useAppData();
  const { status_counts: counts, summary } = overview;
  const total = summary.total_engines || 1;

  return (
    <aside id="app-sidebar" className={cx("sidebar glass", open && "is-open")} aria-label="Main navigation">
      <div className="side-brand">
        <Link to="/" className="brand-link" onClick={onClose}>
          <BrandMark size={38} />
          <span className="brand-copy">
            <span className="brand-name">AeroPredict</span>
            <span className="brand-tag">Engine health, made clear</span>
          </span>
        </Link>
        <button type="button" className="icon-btn side-close" onClick={onClose} aria-label="Close navigation">
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      <nav className="side-nav" aria-label="Primary">
        {NAV_GROUPS.map((group) => (
          <div className="nav-group" key={group.label}>
            <p className="nav-group-label">{group.label}</p>
            <ul className="nav-list">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      end={item.end}
                      onClick={onClose}
                      className={({ isActive }) => cx("nav-item", isActive && "is-active")}
                    >
                      <span className="nav-icon" aria-hidden="true">
                        <Icon size={17} />
                      </span>
                      <span>{item.label}</span>
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="side-signal">
        <p className="side-signal-kicker">Fleet right now</p>
        <p className="side-signal-title">
          <strong>{formatInteger(summary.engines_need_attention)}</strong> of {formatInteger(total)} need attention
        </p>
        <div className="side-signal-bar" aria-hidden="true">
          {STATUS_ORDER.map((status) => (
            <span
              key={status}
              style={{ width: `${(counts[status] / total) * 100}%`, background: statusMeta(status).color }}
            />
          ))}
        </div>
        <ul className="side-signal-list">
          {STATUS_ORDER.map((status) => {
            const meta = statusMeta(status);
            return (
              <li key={status}>
                <Link to={`/engines?status=${status}`} onClick={onClose}>
                  <i style={{ background: meta.color }} aria-hidden="true" />
                  <span>{meta.label}</span>
                  <b>{counts[status]}</b>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="side-foot">
        <ShieldCheck size={15} aria-hidden="true" />
        <p>
          <strong>A helper, not a decision maker.</strong> Qualified maintenance staff stay in charge of every inspection and repair.
        </p>
      </div>
    </aside>
  );
}
