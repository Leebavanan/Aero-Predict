import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Search, X } from "lucide-react";
import { useAppData } from "../../lib/appData";
import { formatNumber } from "../../lib/format";
import { useClickOutside } from "../../lib/hooks";
import { StatusBadge, cx } from "../ui";

function matchesEngine(engine, needle) {
  const haystack = [
    engine.engine_id,
    engine.registration,
    engine.position,
    engine.base,
    engine.status,
    engine.recommendation_title,
    engine.aircraft_type,
  ]
    .join(" ")
    .toLowerCase();
  return needle.split(/\s+/).every((token) => haystack.includes(token));
}

export default function EngineSearch() {
  const { overview } = useAppData();
  const navigate = useNavigate();
  const location = useLocation();
  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const results = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) {
      return [...overview.engines].sort((a, b) => b.priority_index - a.priority_index).slice(0, 5);
    }
    return overview.engines
      .filter((engine) => matchesEngine(engine, needle))
      .sort((a, b) => {
        const aStarts = a.engine_id.toLowerCase().startsWith(needle) ? 0 : 1;
        const bStarts = b.engine_id.toLowerCase().startsWith(needle) ? 0 : 1;
        if (aStarts !== bStarts) return aStarts - bStarts;
        return b.priority_index - a.priority_index;
      })
      .slice(0, 7);
  }, [overview.engines, query]);

  const hasQuery = query.trim().length > 0;

  useClickOutside(rootRef, () => setOpen(false), open);

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    setActive(0);
  }, [query, open]);

  // Press "/" anywhere outside a form field to jump into engine search.
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const tag = event.target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || event.target?.isContentEditable) return;
      event.preventDefault();
      setOpen(true);
      inputRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const choose = (engineId) => {
    setQuery("");
    setOpen(false);
    inputRef.current?.blur();
    navigate(`/engines/${engineId}`);
  };

  const handleKeyDown = (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActive((index) => (results.length ? (index + 1) % results.length : 0));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      setActive((index) => (results.length ? (index - 1 + results.length) % results.length : 0));
    } else if (event.key === "Enter") {
      if (open && results[active]) {
        event.preventDefault();
        choose(results[active].engine_id);
      }
    } else if (event.key === "Escape") {
      setOpen(false);
      inputRef.current?.blur();
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  };

  const activeId = open && results[active] ? `engine-search-option-${results[active].engine_id}` : undefined;

  return (
    <div className="engine-search" ref={rootRef}>
      <div className={cx("search-field", open && "is-open")}>
        <Search size={16} className="search-icon" aria-hidden="true" />
        <label className="sr-only" htmlFor="engine-search-input">
          Search fleet engines
        </label>
        <input
          id="engine-search-input"
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls="engine-search-listbox"
          aria-autocomplete="list"
          aria-activedescendant={activeId}
          autoComplete="off"
          spellCheck="false"
          placeholder="Find an engine, tail or base…"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={handleKeyDown}
        />
        {hasQuery ? (
          <button
            type="button"
            className="search-clear"
            aria-label="Clear search"
            onClick={() => {
              setQuery("");
              inputRef.current?.focus();
            }}
          >
            <X size={14} aria-hidden="true" />
          </button>
        ) : (
          <kbd className="search-kbd" aria-hidden="true">
            /
          </kbd>
        )}
      </div>

      {open && (
        <div className="search-panel">
          <p className="search-panel-label" id="engine-search-caption">
            {hasQuery
              ? results.length
                ? `${results.length} closest match${results.length === 1 ? "" : "es"}`
                : "No matches"
              : "Closest to needing care"}
          </p>
          <ul id="engine-search-listbox" role="listbox" aria-label="Engine search results" className="search-list">
            {results.map((engine, index) => (
              <li key={engine.engine_id} role="presentation">
                <button
                  type="button"
                  id={`engine-search-option-${engine.engine_id}`}
                  role="option"
                  aria-selected={index === active}
                  className={cx("search-option", index === active && "is-active")}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => choose(engine.engine_id)}
                >
                  <span className="search-opt-main">
                    <span className="search-opt-id">{engine.engine_id}</span>
                    <span className="search-opt-meta">
                      {engine.registration} · {engine.position} · {engine.base}
                    </span>
                  </span>
                  <span className="search-opt-side">
                    <StatusBadge status={engine.status} compact />
                    <span className="search-opt-rul">{formatNumber(engine.predicted_rul, 1)} left</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {hasQuery && results.length === 0 && (
            <div className="search-empty">
              <p>No engines match “{query.trim()}”.</p>
              <span>Try an engine like AP-034, a tail like N217AP or a base like ATL.</span>
            </div>
          )}
          <div className="search-panel-foot" aria-hidden="true">
            <span>
              <kbd>↑</kbd>
              <kbd>↓</kbd> move
            </span>
            <span>
              <kbd>↵</kbd> open
            </span>
            <span>
              <kbd>esc</kbd> close
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
