import { CircleAlert, Inbox, Info, RefreshCw, Sparkles } from "lucide-react";
import { statusMeta } from "../lib/format";

export function cx(...parts) {
  return parts.filter(Boolean).join(" ");
}

/* -------------------------------------------------------------------------- */
/* Badges and small pieces                                                    */
/* -------------------------------------------------------------------------- */
export function StatusBadge({ status, label, compact = false }) {
  const meta = statusMeta(status);
  return (
    <span
      className={cx("status-badge", compact && "is-compact")}
      style={{ "--tone-color": meta.color, "--tone-soft": meta.soft, "--tone-text": meta.text }}
    >
      <i aria-hidden="true" />
      {label || meta.label}
    </span>
  );
}

export function Tag({ tone = "neutral", children, className = "", icon: Icon }) {
  return (
    <span className={cx("tag", `tone-${tone}`, className)}>
      {Icon && <Icon size={12} aria-hidden="true" />}
      {children}
    </span>
  );
}

/**
 * Short plain-language explanation placed above or inside a section.
 * Every major block on the site uses one so a non-specialist knows why it matters.
 */
export function Explain({ children, label = "What this shows", icon: Icon = Sparkles, className = "" }) {
  return (
    <div className={cx("explain", className)}>
      <span className="explain-icon" aria-hidden="true">
        <Icon size={14} />
      </span>
      <p>
        <strong>{label}</strong>
        {children}
      </p>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Layout primitives                                                          */
/* -------------------------------------------------------------------------- */
export function PageHeader({ eyebrow, title, description, actions, meta, children }) {
  return (
    <header className="page-head">
      <div className="page-head-main">
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1 className="page-title">{title}</h1>
        {description && <p className="page-desc">{description}</p>}
        {meta && <div className="page-meta">{meta}</div>}
        {children}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}

export function Panel({
  kicker,
  title,
  description,
  actions,
  children,
  className = "",
  bodyClassName = "",
  id,
  as: Element = "section",
  tone,
}) {
  const hasHead = kicker || title || actions;
  return (
    <Element className={cx("panel glass", tone && `tone-${tone}`, className)} id={id}>
      {hasHead && (
        <header className="panel-head">
          <div className="panel-head-text">
            {kicker && <p className="panel-kicker">{kicker}</p>}
            {title && <h2 className="panel-title">{title}</h2>}
            {description && <p className="panel-desc">{description}</p>}
          </div>
          {actions && <div className="panel-actions">{actions}</div>}
        </header>
      )}
      <div className={cx("panel-body", bodyClassName)}>{children}</div>
    </Element>
  );
}

export function KpiStrip({ items, columns = 4, className = "" }) {
  return (
    <div className={cx("kpi-strip", `cols-${columns}`, className)}>
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <div className={cx("kpi-cell glass", item.tone && `tone-${item.tone}`)} key={item.label}>
            <div className="kpi-top">
              {Icon && (
                <span className="kpi-icon" aria-hidden="true">
                  <Icon size={16} />
                </span>
              )}
              <p className="kpi-label">{item.label}</p>
            </div>
            <p className="kpi-value">
              <span>{item.value}</span>
              {item.unit && <small>{item.unit}</small>}
            </p>
            {item.sub && <p className="kpi-sub">{item.sub}</p>}
          </div>
        );
      })}
    </div>
  );
}

export function InfoNote({ children, tone = "info", icon: Icon = Info, className = "" }) {
  return (
    <div className={cx("info-note", `tone-${tone}`, className)}>
      <Icon size={16} aria-hidden="true" />
      <div className="info-note-body">{children}</div>
    </div>
  );
}

export function MicroBar({ value, max = 100, tone = "navy" }) {
  const pct = Math.max(0, Math.min(100, (Number(value) / max) * 100 || 0));
  return (
    <span className={cx("micro-bar", `bar-${tone}`)} aria-hidden="true">
      <span style={{ width: `${pct}%` }} />
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* States                                                                     */
/* -------------------------------------------------------------------------- */
export function LoadingBlock({ label = "Loading…", minHeight = 200 }) {
  return (
    <div className="loading-block" style={{ minHeight }} role="status">
      <span className="spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export function ErrorState({
  title = "Something went wrong",
  message,
  onRetry,
  retryLabel = "Try again",
  compact = false,
  children,
}) {
  return (
    <div className={cx("state-block", "is-error", compact && "is-compact")} role="alert">
      <span className="state-icon" aria-hidden="true">
        <CircleAlert size={22} />
      </span>
      <h3>{title}</h3>
      {message && <p>{message}</p>}
      {(onRetry || children) && (
        <div className="state-actions">
          {onRetry && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>
              <RefreshCw size={14} aria-hidden="true" /> {retryLabel}
            </button>
          )}
          {children}
        </div>
      )}
    </div>
  );
}

export function EmptyState({ icon: Icon = Inbox, title, message, children, compact = false }) {
  return (
    <div className={cx("state-block", compact && "is-compact")}>
      <span className="state-icon" aria-hidden="true">
        <Icon size={22} />
      </span>
      <h3>{title}</h3>
      {message && <p>{message}</p>}
      {children && <div className="state-actions">{children}</div>}
    </div>
  );
}

export function PageSkeleton({ variant = "default" }) {
  const rows = variant === "table" ? 6 : 4;
  return (
    <div className="page-skeleton" aria-busy="true">
      <span className="sr-only" role="status">
        Loading page…
      </span>
      <div className="sk-line sk-kicker" />
      <div className="sk-line sk-title" />
      <div className="sk-line sk-desc" />
      <div className="sk-kpis">
        {Array.from({ length: variant === "detail" ? 4 : 4 }).map((_, index) => (
          <div className="sk-block sk-kpi" key={index} />
        ))}
      </div>
      {variant === "detail" && (
        <div className="sk-row sk-row-hero">
          <div className="sk-block sk-panel" />
          <div className="sk-block sk-panel" />
        </div>
      )}
      <div className={cx("sk-row", variant === "overview" && "sk-row-wide")}>
        <div className="sk-block sk-panel sk-panel-tall">
          {Array.from({ length: rows }).map((_, index) => (
            <div className="sk-line sk-row-line" key={index} />
          ))}
        </div>
        <div className="sk-block sk-panel sk-panel-tall" />
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Form controls                                                              */
/* -------------------------------------------------------------------------- */
export function RangeField({
  id,
  label,
  labelSuffix,
  value,
  display,
  min,
  max,
  step = 1,
  origin,
  onChange,
  hint,
  disabled = false,
  className = "",
}) {
  const span = max - min || 1;
  const pct = (number) => Math.max(0, Math.min(100, ((number - min) / span) * 100));
  const from = origin === undefined ? 0 : Math.min(pct(origin), pct(value));
  const to = origin === undefined ? pct(value) : Math.max(pct(origin), pct(value));
  return (
    <div className={cx("range-field", disabled && "is-disabled", className)}>
      <div className="range-head">
        <label htmlFor={id} className="range-label">
          {label}
          {labelSuffix && <span>{labelSuffix}</span>}
        </label>
        <output htmlFor={id} className="range-value">
          {display}
        </output>
      </div>
      <input
        id={id}
        className="range-input"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
        style={{ "--range-from": `${from}%`, "--range-to": `${to}%` }}
      />
      {hint && <p className="range-hint">{hint}</p>}
    </div>
  );
}

export function SwitchField({ id, checked, onChange, label, description }) {
  return (
    <label className="switch-field" htmlFor={id}>
      <span className="switch-copy">
        <span className="switch-label">{label}</span>
        {description && <span className="switch-desc">{description}</span>}
      </span>
      <span className="switch-control">
        <input
          id={id}
          type="checkbox"
          role="switch"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span className="switch-track" aria-hidden="true">
          <span className="switch-thumb" />
        </span>
      </span>
    </label>
  );
}

export function Segmented({ options, value, onChange, ariaLabel, className = "" }) {
  return (
    <div className={cx("segmented", className)} role="group" aria-label={ariaLabel}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={String(option.value)}
            type="button"
            className={cx("segmented-btn", active && "is-active")}
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            disabled={option.disabled}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
