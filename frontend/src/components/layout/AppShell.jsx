import { useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { ShieldCheck } from "lucide-react";
import Sidebar from "./Sidebar";
import Topbar from "./Topbar";
import { useAppData } from "../../lib/appData";

export default function AppShell() {
  const [navOpen, setNavOpen] = useState(false);
  const location = useLocation();
  const { overview } = useAppData();

  useEffect(() => {
    setNavOpen(false);
    window.scrollTo(0, 0);
  }, [location.pathname]);

  useEffect(() => {
    if (!navOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") setNavOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navOpen]);

  return (
    <div className="app-shell">
      <div className="ambient" aria-hidden="true">
        <span className="ambient-orb orb-a" />
        <span className="ambient-orb orb-b" />
        <span className="ambient-orb orb-c" />
        <span className="ambient-orb orb-d" />
      </div>

      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>
      <Sidebar open={navOpen} onClose={() => setNavOpen(false)} />
      {navOpen && (
        <button
          type="button"
          className="nav-scrim"
          aria-label="Close navigation"
          tabIndex={-1}
          onClick={() => setNavOpen(false)}
        />
      )}

      <div className="app-main">
        <Topbar onOpenNav={() => setNavOpen(true)} navOpen={navOpen} />
        <main id="main-content" className="page" tabIndex={-1}>
          <div className="page-stage" key={location.pathname}>
            <Outlet />
          </div>
        </main>
        <footer className="app-footer">
          <div className="app-footer-inner glass">
            <p className="footer-disclaimer">
              <ShieldCheck size={16} aria-hidden="true" />
              <span>{overview.disclaimer}</span>
            </p>
            <p className="footer-meta">
              <span>Simulated data · {overview.dataset.name}</span>
              <i aria-hidden="true">·</i>
              <span>{overview.model_version}</span>
              <i aria-hidden="true">·</i>
              <a href="/api/docs" target="_blank" rel="noreferrer" className="text-link">
                API docs
              </a>
            </p>
          </div>
        </footer>
      </div>
    </div>
  );
}
