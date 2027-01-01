import { Link, useLocation } from "react-router-dom";
import { Menu } from "lucide-react";
import BrandMark from "../BrandMark";
import AlertsPopover from "./AlertsPopover";
import EngineSearch from "./EngineSearch";
import { resolvePageLabel } from "../navigation";
import { useAppData } from "../../lib/appData";

function formatUpdated(iso) {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
}

function formatExact(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  return date.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  });
}

export default function Topbar({ onOpenNav, navOpen }) {
  const { overview } = useAppData();
  const location = useLocation();
  const pageLabel = resolvePageLabel(location.pathname);

  return (
    <div className="topbar-rail">
      <header className="topbar glass">
      <button
        type="button"
        className="icon-btn topbar-menu"
        onClick={onOpenNav}
        aria-label="Open navigation"
        aria-controls="app-sidebar"
        aria-expanded={navOpen}
      >
        <Menu size={20} aria-hidden="true" />
      </button>

      <Link to="/" className="topbar-brand" aria-label="AeroPredict AI — overview">
        <BrandMark size={28} />
        <span>AeroPredict</span>
      </Link>

      <p className="topbar-context">
        <span>Workspace</span>
        <i aria-hidden="true">/</i>
        <strong>{pageLabel}</strong>
      </p>

      <div className="topbar-tools">
        <p className="data-cut" title={`Fleet snapshot generated ${formatExact(overview.generated_at)} UTC from simulated NASA C-MAPSS FD001 data`}>
          <i aria-hidden="true" />
          <span className="data-cut-label">Updated</span>
          <strong>{formatUpdated(overview.generated_at)}</strong>
        </p>
        <EngineSearch />
        <AlertsPopover />
      </div>
      </header>
    </div>
  );
}
