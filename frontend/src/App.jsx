import { useMemo } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import BrandMark from "./components/BrandMark";
import AppShell from "./components/layout/AppShell";
import { AppDataContext } from "./lib/appData";
import { api } from "./lib/api";
import { buildEngineIndex } from "./lib/engine";
import { useApi } from "./lib/useApi";
import OverviewPage from "./pages/OverviewPage";
import FleetPage from "./pages/FleetPage";
import EngineDetailPage from "./pages/EngineDetailPage";
import MaintenancePage from "./pages/MaintenancePage";
import ScenarioPage from "./pages/ScenarioPage";
import TwinPage from "./pages/TwinPage";
import ModelPage from "./pages/ModelPage";
import NotFoundPage from "./pages/NotFoundPage";

function BootScreen({ state, onRetry }) {
  return (
    <div className="boot-screen" role={state === "error" ? "alert" : "status"}>
      <div className="boot-card">
        <div className="boot-brand">
          <BrandMark size={48} />
          <div>
            <p className="boot-name">AeroPredict</p>
            <p className="boot-tag">Engine health, made clear</p>
          </div>
        </div>
        {state === "error" ? (
          <>
            <h1 className="boot-title">We couldn&apos;t load your fleet</h1>
            <p className="boot-text">
              The AeroPredict server did not answer. Make sure it is running on port 8000, then try again.
            </p>
            <button type="button" className="btn btn-primary" onClick={onRetry}>
              <RefreshCw size={15} aria-hidden="true" /> Try again
            </button>
          </>
        ) : (
          <>
            <h1 className="boot-title">Getting your fleet ready</h1>
            <p className="boot-text">Loading the latest engine snapshot, alerts and plan.</p>
            <div className="boot-progress" aria-hidden="true">
              <span />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function App() {
  const { data: overview, loading, error, reload } = useApi(() => api.overview(), []);

  const contextValue = useMemo(() => {
    if (!overview) return null;
    return {
      overview,
      engineIndex: buildEngineIndex(overview.engines),
    };
  }, [overview]);

  return (
    <BrowserRouter>
      {loading && !overview ? (
        <BootScreen state="loading" />
      ) : error && !overview ? (
        <BootScreen state="error" onRetry={reload} />
      ) : (
        <AppDataContext.Provider value={contextValue}>
          <Routes>
            <Route element={<AppShell />}>
              <Route index element={<OverviewPage />} />
              <Route path="engines" element={<FleetPage />} />
              <Route path="engines/:engineId" element={<EngineDetailPage />} />
              <Route path="maintenance" element={<MaintenancePage />} />
              <Route path="scenario" element={<ScenarioPage />} />
              <Route path="twin" element={<TwinPage />} />
              <Route path="model" element={<ModelPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Routes>
        </AppDataContext.Provider>
      )}
    </BrowserRouter>
  );
}
