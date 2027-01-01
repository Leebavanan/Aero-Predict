# AeroPredict AI

**Aircraft engine health intelligence — decision support for predictive maintenance.**

> ### ▶ Live demo: [aero-predict-rosy.vercel.app](https://aero-predict-rosy.vercel.app)
> Frontend and API are deployed together on Vercel — open the link and try every screen, including the 3D digital twin. Hosted API docs: [aero-predict-rosy.vercel.app/api/docs](https://aero-predict-rosy.vercel.app/api/docs).

AeroPredict AI is an end-to-end predictive-maintenance workbench built on the **NASA C-MAPSS FD001** turbofan degradation dataset. It estimates Remaining Useful Life (RUL), flags abnormal sensor patterns, explains what moved each prediction, ranks a maintenance queue, and lets you probe "what-if" sensor shifts and cycle-by-cycle degradation in a data-driven digital-twin simulator.

The interface uses an Apple-inspired **liquid-glass** design: a cool light canvas, frosted translucent panels, large radii, airy spacing and plain-language labels (for example "cycles left", "unusual readings" and "what this shows" explainers) so non-specialists can read every screen without knowing model jargon. Technical depth stays available in expandable details and the "How it works" page.

> **Decision support only.** AeroPredict AI does not approve, defer, or direct maintenance or airworthiness actions. Qualified aviation maintenance personnel remain responsible for all inspections, repairs, and dispatch decisions.

> **About the 3D view.** The digital twin's 3D engine cutaway is an illustrative, data-driven view built in Three.js. It colours areas and drops a pin on the component that contributes most to the current model clue, so you can explore the engine and run "what-if" simulations. Each engine is shown with one of four **fictional, illustrative** turbofan models assigned on the frontend (C-MAPSS has no engine make or model, and the fleet is fictional). It is **not** a physics model, an engineering drawing, a defect localization or an airworthiness finding.

---

## Screenshots

![AeroPredict AI overview — fleet pulse, KPI cards and the engines that need attention first](docs/screenshot-overview.jpg)

| Digital twin — 3D cutaway with the critical-point pin | What-if lab — original vs adjusted prediction |
| :---: | :---: |
| ![Digital twin — 3D engine cutaway with the critical-point pin](docs/screenshot-digital-twin.jpg) | ![What-if lab — baseline vs adjusted comparison for AP-034](docs/screenshot-what-if.jpg) |

Captured from the live deployment at [aero-predict-rosy.vercel.app](https://aero-predict-rosy.vercel.app). The engine shown in the 3D view (AP-520) is a fictional, illustrative architecture assigned on the frontend; see the caveat above.

---

## What it does

| Capability | How it works |
| --- | --- |
| **RUL estimation** | XGBoost regressor over 14 informative FD001 sensors with causal rolling features (70 features total); RUL target capped at 125 cycles. |
| **Uncertainty intervals** | Split-conformal-style residual interval (±21.34 cycles, α = 0.2) calibrated with 4-fold engine-grouped out-of-fold predictions. |
| **Anomaly detection** | Isolation Forest (200 trees, 28 features) trained on healthy training rows (RUL > 80, cycle ≥ 5); scores are 0–100 percentiles against that baselines, flagged at the 95th percentile. |
| **Explainability** | Per-engine TreeSHAP contributions rolled up from the 70 features to the 14 sensors, plus a what-if SHAP breakdown for every Scenario Lab run. |
| **Maintenance prioritisation** | Transparent heuristic priority index (55% urgency, 35% 30-cycle failure risk, 10% anomaly) and a 5-code recommendation playbook. |
| **Scenario Lab** | Shift one or more sensors by −25%…+25% over the latest 1–20 cycles and see the effect on predicted RUL, health index, anomaly score and failure probability. |
| **Digital Twin Simulator** | Data-driven surrogate that continues an engine's sensor history with a learned degradation curve, scores each synthetic cycle with the saved models, supports fault-injection shocks, and drives an illustrative 3D engine cutaway with a critical-point pin. |
| **Model Insights** | Candidate benchmark, uncapped and capped test metrics, calibration diagnostics, permutation/feature importance, limitations and disclaimers. |

### Screens

Navigation labels are plain-language; every major section includes a short "What this shows" explanation.

| Route | Screen | Highlights |
| --- | --- | --- |
| `/` | Overview | "Know which engine needs attention next": fleet pulse, engines needing attention, next checks, alert feed. |
| `/engines` | Engines | "Every engine, one clear list": search, status chips, sorting, pagination, URL-synced filters, row click-through. |
| `/engines/:engineId` | Engine detail | Cycles left gauge with likely range, health signals, suggested next step, "what moved the estimate", sensor table with sparklines. |
| `/maintenance` | Maintenance | "What to do next, in order": action-filterable queue, fast filter ("15 cycles or fewer"), CSV export, playbook reference. |
| `/scenario` | What-if lab | "See what changes the estimate": quick presets, sensor sliders, dirty-state handling, original-vs-what-if comparison. |
| `/twin` | Digital twin | "Watch the engine run forward — and see where clues build": 60-step projection, playback with scrubber and speed, 3D component check with critical-point panel, estimate/unusualness/sensor-trace charts, event log, fault injection. |
| `/model` | How it works | Plain-language explanation with expandable technical details: metrics, predicted-vs-actual scatter, candidates, calibration, importance, anomaly split, limitations. |
| `*` | Not found | Friendly 404 with links back to key screens. |

Global engine search (press `/`) and an alerts popover ("Needs action" / "All alerts") are available from every screen.

### 3D component check (Digital twin)

- A fully procedural, photoreal-styled Three.js turbofan cutaway sits beside the cycle-by-cycle projection. All geometry and textures are generated at runtime (no binary 3D assets): PBR metals and painted cowls lit by a procedural studio-softbox environment, brushed/turned metal, carbon-fibre weave or titanium fan blades, spinner swirl, twisted airfoil blade stages with stator rows, cutaway casings, lining panels, a glowing annular combustor, heat-tinted turbine/exhaust parts, accessory pipes, a turntable stand with contact shadow, and an engraved model plaque. You can drag to orbit, scroll to zoom, click a part on the engine, or use the component chips and breakdown rows; "Reset view" returns the camera to the starting pose.
- **Fictional engine models.** To make each engine recognisable, `frontend/src/lib/engineModels.js` deterministically assigns one of four illustrative architectures (`AP-001 → AP-210`, `AP-002 → AP-320`, `AP-003 → AP-410`, `AP-004 → AP-520`, repeating mod 4). The model name, architecture and summary appear on the stage, in the caption and on the engine detail page, alongside the note that the model is fictional and C-MAPSS does not include engine make or model.
  - **AP-210 Two-spool** — 20-blade titanium fan, 3-stage booster, 9-stage HPC, annular combustor, 2-stage HPT, 4-stage LPT.
  - **AP-320 Three-spool** — 22-blade titanium fan, separate 8-stage IP compressor, 6-stage HPC, annular combustor, 2-stage HPT, 2-stage IP turbine, 5-stage LPT (7 selectable areas).
  - **AP-410 Geared** — larger 16-blade carbon-fibre fan with a cutaway planetary reduction gearbox, 3-stage LP and 8-stage HP compressors, annular combustor, 2-stage HPT, 5-stage LPT and a 14-petal chevron core nozzle.
  - **AP-520 High-flow** — 18-blade carbon-fibre fan, 3-stage booster, 10-stage HPC, annular combustor, 2-stage HPT, 7-stage LPT and a longer exhaust.
- Switching engines and rerunning the simulation remounts the scene for that model; the component chips, pins, selection rings, pick targets and clue weights all come from the active model's component list.
- The "where are the clues building" model (`frontend/src/lib/componentFocus.js`) is pure frontend logic over data the API already returns. For a static engine it rolls up the engine's SHAP contributions by component. For a simulation step it combines the 5-cycle deviation from the baseline (scaled by typical full-life drift) with global feature importance and seed SHAP, weighted 62% / 38%, and tracks the most-changed sensors. Component weights are defined per model in `engineModels.js` (e.g. an IP compressor is more sensitive to different readings than the HPC) and stay a transparent heuristic.
- Evidence levels gate at 30 and 52: below 30 the panel says "No clear weak spot yet" rather than forcing a pick; 30–51 is "moderate" and 52+ is "strong".
- Fault injection (for example a compressor distress shock) changes the simulated readings and can change the highlighted component, pin, evidence score and ranking, so the test is a way to see how the model reacts to changed readings.
- **Caveat shown in the UI and repeated here:** the cutaway colours and pin show where the model's clues point in this simulation. They are an illustration, not a physical diagnosis, defect location, or airworthiness evidence.

---

## Architecture

![AeroPredict AI architecture — offline training pipeline, precomputed artifacts, Vercel Services for the Vite frontend and FastAPI backend, and the local development path](docs/architecture.svg)

- **Build and train (offline):** the NASA C-MAPSS FD001 files in `backend/data/raw/` feed `backend/scripts/train.py` (`app/pipeline.py`), which writes the model bundle and JSON artifacts into `backend/artifacts/`. The artifacts are committed to the repository, so runtime never trains a model.
- **Runtime on Vercel:** one project exposes two [Vercel Services](https://vercel.com/docs/services) defined in [`vercel.json`](vercel.json):
  - **`frontend`** (`frontend/`): Vite + React single-page app, including the Three.js cutaway, served as static assets with an SPA rewrite to `index.html`.
  - **`backend`** (`backend/`): FastAPI (`app.main:app`) running as a Python Function on Python 3.14 with `xgboost-cpu`; the committed `backend/artifacts/` are bundled read-only into the function and loaded lazily on cold start.
  - Top-level rewrites send `/api` and `/api/*` to the backend (original paths preserved) and every other path to the frontend. The browser calls the API on the same origin.
- **Local development:** `start.ps1` / `start.bat` starts `uvicorn` on `127.0.0.1:8000`, with FastAPI serving both `/api/*` and the built UI from `frontend/dist/`. For UI work, the Vite dev server on `127.0.0.1:5173` proxies `/api` to port 8000.
- See [Live deployment (Vercel)](#live-deployment-vercel) for hosted URLs, cold-start behavior and redeploy steps.

---

## Quick start

### Windows one-step launch

Double-click **`start.bat`** (or run `.\start.ps1` in PowerShell). The script:

1. Finds a Python 3 interpreter with the backend dependencies installed.
2. Trains the pipeline automatically if `backend/artifacts/` is missing (requires the raw FD001 files in `backend/data/raw/`).
3. Builds the frontend into `frontend/dist/` if it is missing (requires Node.js).
4. Starts FastAPI on `http://127.0.0.1:8000` serving both the API and the built UI, then opens your browser.

Options: `.\start.ps1 -Port 8010`, `.\start.ps1 -NoBrowser`, `.\start.ps1 -Reload`.

### Manual start

**Backend** (from `backend/`):

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

If `backend/artifacts/` is absent, regenerate it first with `python scripts/train.py` (about 45 seconds).

**Frontend**

Production (served by the backend from `frontend/dist/`):

```powershell
cd frontend
npm ci
npm run build
```

Development (Vite dev server on `http://127.0.0.1:5173`, proxying `/api` to port 8000):

```powershell
cd frontend
npm run dev
```

### URLs

| URL | Purpose |
| --- | --- |
| `http://127.0.0.1:8000/` | Web console (built frontend) |
| `http://127.0.0.1:8000/api/docs` | Interactive OpenAPI documentation |
| `http://127.0.0.1:8000/api/health` | Service and artifact readiness |
| `http://127.0.0.1:5173/` | Frontend dev server (when running `npm run dev`) |

> **Requirements:** Python 3.11+ (developed on 3.14) with the packages in `backend/requirements.txt`, and Node.js 20+ for building the frontend. The pinned versions in `requirements.txt` were resolved on Python 3.14. `requirements.txt` installs `xgboost-cpu`, the CPU-only distribution that provides the same `xgboost` module (used so the serverless bundle stays compact); it was verified to produce identical API payloads to the CUDA-enabled wheel.

### Live deployment (Vercel)

The public deployment runs both tiers from one Vercel project using [Vercel Services](https://vercel.com/docs/services), configured in the root [`vercel.json`](vercel.json):

| Service | Root | Runtime | Notes |
| --- | --- | --- | --- |
| `frontend` | `frontend/` | Vite static build | SPA rewrite so deep links such as `/engines/AP-034` and `/twin?engine=AP-004` resolve to `index.html`. |
| `backend` | `backend/` | FastAPI Python Function (`app.main:app`) | Python 3.14 (`backend/.python-version`) with the pinned `requirements.txt`. The precomputed `backend/artifacts/` are bundled into the function; no training runs on Vercel. |

- **Routing:** top-level rewrites send `/api` and `/api/*` to the `backend` service (the original path is preserved, so FastAPI's `/api/...` routes work unchanged), and every other path to `frontend`. The browser calls the API with same-origin relative URLs, so production needs no CORS configuration (local development keeps CORS restricted to `localhost`/`127.0.0.1`).
- **Requests:** cold requests wait for the Python runtime and model bundle to load (roughly 1–8 seconds observed after idle time); warm API requests are typically around a second. Long-running simulations and what-if runs are bounded by the request timeout and complete well within it.
- **Redeploying:** the Vercel project is connected to this GitHub repository, so pushing to `main` triggers a production deployment. With the Vercel CLI logged in, `npx vercel@latest --prod` from the repository root does the same.

| Hosted URL | Purpose |
| --- | --- |
| `https://aero-predict-rosy.vercel.app/` | Live web console (frontend + API) |
| `https://aero-predict-rosy.vercel.app/api/docs` | Interactive OpenAPI documentation |
| `https://aero-predict-rosy.vercel.app/api/health` | Service and artifact readiness |
| `https://aero-predict-rosy.vercel.app/api/overview` | Fleet snapshot JSON |

---

## Project structure

```
aero predict/
├── start.ps1 / start.bat          One-step launcher
├── vercel.json                    Vercel Services config (frontend + backend + rewrites)
├── backend/
│   ├── .python-version            Python 3.14 for the Vercel Function
│   ├── app/
│   │   ├── main.py                FastAPI app, routes, SPA fallback
│   │   ├── service.py             Loads artifacts, builds API payloads
│   │   ├── pipeline.py            Reproducible training + artifact generation
│   │   ├── models.py              Candidates, metrics, conformal calibration, SHAP
│   │   ├── features.py            Causal rolling feature engineering
│   │   ├── scoring.py             Health, priority, risk and recommendation rules
│   │   ├── twin.py                Data-driven digital-twin simulator
│   │   ├── data.py / schemas.py / config.py
│   ├── scripts/train.py           CLI entry point for the pipeline
│   ├── tests/                     pytest suite (87 tests)
│   ├── data/raw/                  FD001 train/test/RUL files
│   └── artifacts/                 Precomputed model bundle + JSON artifacts
└── frontend/
    ├── src/
    │   ├── pages/                 Overview, Engines, Engine detail, Maintenance,
    │   │                          What-if lab, Digital twin, How it works, 404
    │   ├── components/            UI primitives, custom SVG charts, app shell,
    │   │                          EngineScene.jsx (Three.js cutaway), charts.jsx
    │   │   └── engine/            engineKit.js (procedural textures, studio
    │   │                          environment, airfoil/shell builders),
    │   │                          buildEngine.js (assembles a model from its spec)
    │   ├── lib/                   API client, formatters, hooks, sensor metadata,
    │   │                          componentFocus.js (data-driven critical-point model),
    │   │                          engineModels.js (four fictional engine architectures)
    │   └── styles/                tokens.css, shell.css, components.css,
    │                              pages.css + styles/pages/*.css (liquid-glass system)
    ├── dist/                      Production build served by FastAPI
    └── vite.config.js
```

Precomputed artifacts and the raw FD001 files are kept in the repository so the app runs immediately after `npm run build`; `frontend/dist/` and `node_modules/` are ignored and rebuilt locally.

---

## Dataset and methodology

### Dataset

- **Source:** NASA C-MAPSS FD001 (simulated turbofan engine degradation), files `train_FD001.txt`, `test_FD001.txt`, `RUL_FD001.txt`.
- **Scope:** one operating regime, one fault mode (HPC degradation).
  - Train: 100 engines, 20,631 rows (run-to-failure).
  - Test: 100 engines, 13,096 rows, scored at each engine's final observed cycle against the official RUL labels.
- **Fleet mapping:** the 100 anonymised FD001 test units are presented as a **fictional** fleet `AP-001…AP-100` (two engines per tail `N201AP…N250AP`, bases ATL, DFW, ORD, DEN, LAX, SEA, MIA, BOS, aircraft type "Narrowbody twinjet"). `AP-00N` corresponds to FD001 test unit `N`. Fleet names, tails, bases, alerts and recommendations are synthetic presentation layers, not real operators or aircraft.

### Features and target

- **Dropped sensors (7):** `s1, s5, s6, s10, s16, s18, s19` — constant or near-constant in FD001.
- **Modelled sensors (14):** `s2, s3, s4, s7, s8, s9, s11, s12, s13, s14, s15, s17, s20, s21`.
- **Signals per sensor (5) × 14 sensors = 70 features:** current reading, 5-cycle mean, 15-cycle mean, 10-cycle standard deviation, 10-cycle change. Rolling windows are causal and work from the start of each trajectory.
- **Target:** Remaining Useful Life in cycles, capped at 125 during training (the usual C-MAPSS convention to reduce early-life label noise). Predictions are clipped to 0–125.

### Model selection

Four candidates were compared on a fixed 80/20 engine-level validation split (80 train engines for validation, then refit on all 100 train engines for the held-out test set). XGBoost was selected on **validation** performance and asymmetric risk, not by tuning on the test set.

| Candidate | Val RMSE | Test RMSE (uncapped) | Test MAE | Test R² | Test NASA score | Selected |
| --- | ---: | ---: | ---: | ---: | ---: | :---: |
| Ridge | 19.81 | 20.04 | 16.24 | 0.767 | 834.0 | |
| ExtraTrees | 17.22 | 18.74 | 13.37 | 0.797 | 1043.4 | |
| HistGradientBoosting | 17.25 | 19.32 | 14.50 | 0.784 | 934.3 | |
| **XGBoost** | **17.02** | **18.84** | **13.77** | **0.794** | **916.3** | ✓ |

ExtraTrees was marginally lower on test RMSE (18.74 vs 18.84), but XGBoost had the best validation RMSE and the best test NASA asymmetric score, which penalises over-predicted RUL (optimistic estimates) more heavily.

**Final XGBoost hyperparameters:** `n_estimators=420`, `learning_rate=0.035`, `max_depth=4`, `subsample=0.85`, `colsample_bytree=0.8`, `min_child_weight=3`, `reg_lambda=1.5`, `tree_method="hist"`, `random_state=42`.

### Test metrics (100 held-out engines)

| Metric | Uncapped labels | Capped-at-125 labels |
| --- | ---: | ---: |
| RMSE (cycles) | 18.84 | 17.81 |
| MAE (cycles) | 13.77 | 12.70 |
| R² | 0.794 | 0.803 |
| NASA asymmetric score | 916.3 | 879.6 |
| Mean bias (cycles) | +3.19 | +4.26 |

**Intervals:** α = 0.2 target, half-width 21.34 cycles from engine-grouped out-of-fold residuals. The interval covers 81.0% of test engines against capped labels and 71.0% against uncapped official labels — the latter is below the nominal 80% because long-lived engines are under-covered by the capped target, and this is reported rather than hidden.

**Out-of-fold calibration (4-fold GroupKFold by engine):** OOF RMSE 17.55, MAE 12.70, R² 0.823, empirical coverage 80.0% across 20,631 rows.

**Feature importance (SHAP share by signal type):** 5-cycle mean 71.9%, 15-cycle mean 20.9%, current reading 3.0%, 10-cycle change 2.3%, 10-cycle volatility 1.9% — the model relies mostly on smoothed recent history, with `s4` (LPT outlet temperature), `s11`/`s12` and `s15` among the leading sensors.

### Anomaly detection

- Isolation Forest with 200 trees over 28 features (14 current sensors + their 5-cycle means).
- Baseline: 12,131 training rows with RUL > 80 and cycle ≥ 5.
- Score: 0–100 percentile relative to the healthy baseline; flagged at the 95th percentile, so roughly 5% of healthy rows are expected to be flagged by design.
- Fleet result: 43 of 100 test engines flagged; 57 not flagged. Anomaly scores also feed the priority index (10% weight) and the digital twin.

### Scoring heuristics (transparent, rule-based)

- **Health index (0–100):** `100 × (RUL / 125)^0.65` — steeper near failure so small remaining-life changes close to the limit are more visible.
- **Status bands:** Critical ≤ 20 cycles, Warning 21–45, Monitor 46–80, Healthy > 80.
- **Failure probability:** empirical CDF of out-of-fold residuals, `P(actual RUL ≤ horizon)` with a small Laplace correction; horizons 10/30/60 cycles.
- **Priority index (0–100):** `100 × (0.55 × urgency + 0.35 × P(failure within 30 cycles) + 0.10 × anomaly/100)`, where `urgency = 1 − min(RUL,125)/125`.
- **Recommendation codes:**
  - `immediate_review` — RUL ≤ 10 ("Before next dispatch")
  - `priority_inspection` — RUL ≤ 20 ("Within 5 cycles")
  - `schedule_maintenance` — RUL ≤ 45 ("Within 15 cycles")
  - `plan_inspection` — RUL ≤ 80 ("Within 30 cycles")
  - `routine_monitoring` — RUL > 80 ("Next scheduled check")
- **Alerts:** every critical engine (RUL ≤ 20) and warning engine (RUL ≤ 45) raises a `critical` or `warning` alert; other engines with an anomaly flag raise a `monitor` alert (if their status is monitor) or an `info` alert. "Actionable" alerts are the `critical` and `warning` ones — 24 of 43 in the shipped snapshot.

### Fleet snapshot (from the shipped artifacts)

- 100 engines: **15 critical · 9 warning · 19 monitor · 57 healthy**; 24 need attention; 20 high priority (priority ≥ 60).
- Average health index **71.2**; average predicted RUL **78.7** cycles, median **96.3** cycles.
- 43 anomaly flags; 43 alerts (15 critical, 9 warning, 16 monitor, 3 info), 24 actionable; 8 engines with RUL ≤ 15 cycles.
- Top priority: **AP-034** (predicted RUL 3.55 cycles, health 9.9, priority 96.7).
- Recommendation counts: immediate review 4 · priority inspection 11 · schedule maintenance 9 · plan inspection 19 · routine monitoring 57.

### Scenario Lab

- For a chosen engine, the latest *window* cycles (1–20, default 10) of every adjusted sensor are multiplied by `1 + shift%`, then the full causal feature set is recomputed and scored by the saved RUL model and anomaly detector. Baseline uses the same window with no shifts.
- Presets: **Turbine temp drift** (T50 +2%, phi −1.5%), **Pressure & temp** (Ps30 −2%, T30 +1.5%, T50 +1%), **Flow & bypass** (BPR +1.5%, phi +1%, T50 +1%).
- Slider shifts are percentage adjustments of the sensor's own recent readings, not physically validated fault modes.

### Digital Twin Simulator (data-driven, not physics-based)

- A per-RUL degradation profile (normalised deviation curves and noise levels per sensor) is learned from the 100 run-to-failure training engines in `backend/artifacts/twin_profiles.json`.
- A simulation starts from the selected engine's last 20 raw cycles, projects forward `horizon_cycles` (15–120, default 60) using the learned curve scaled by `degradation_rate` and `noise_scale`, and scores every synthetic cycle sequentially with causal features through the saved RUL model and anomaly detector.
- **Fault injection:** `hpc_distress` applies a temporary percentage shock (T24, T30, T50, Ps30, phi, BPR) at a chosen cycle, optionally scaled by severity, to observe how the RUL estimate and anomaly score react.
- **3D component test:** the cutaway and critical-point panel are layered on top in the frontend only (no backend or ML changes). The highlight is derived from the same model clue data and updates with playback scrubbing, engine choice and fault injection. See "3D component check" above for the scoring and the illustration caveat.
- The twin is an explicitly **data-driven surrogate** — not a thermodynamic or physics-based engine model — and must not be used for certification, dispatch or airworthiness decisions. Likewise, the 3D cutaway is illustrative and is not a physical diagnosis or airworthiness evidence.

---

## API reference

Base URL: `http://127.0.0.1:8000/api` locally · `https://aero-predict-rosy.vercel.app/api` live · Interactive docs at `/api/docs`.

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | `/health` | Service status, artifact readiness and model version. |
| GET | `/overview` | Fleet KPIs, status distribution, RUL buckets, priority queue, alerts and engine summaries. |
| GET | `/engines` | Query: `search`, `status`, `sort` (`priority, rul, health, anomaly, cycles, engine, registration`), `order`, `page`, `page_size`. |
| GET | `/engines/{engine_id}` | Engine detail: trajectories, sensor snapshot, SHAP explanation and recommendation. `AP-001…AP-100`. |
| GET | `/maintenance` | Ranked queue. Query: `status`, `max_rul`, `min_priority`, `limit`. |
| GET | `/model` | Model card, dataset summary, metrics, candidates, importance, calibration, anomaly stats, limitations. |
| POST | `/scenario` | Body `{ engine_id, adjustments: { sensor: percent }, window_cycles }`. |
| GET | `/twin/options` | Twin limits, fault library, thresholds and profile metadata. |
| POST | `/twin/run` | Body `{ engine_id, horizon_cycles, degradation_rate, noise_scale, injection: { fault, at_cycle, severity } \| null }`. |

Errors: `404` for unknown engines/routes, `422` for invalid query/body values, `503` when artifacts are unavailable. Local development allows only `localhost`/`127.0.0.1` origins; on Vercel the console and API share one origin through the rewrites in `vercel.json`.

---

## Testing and verification

**Backend tests** (from `backend/`):

```powershell
python -m pytest -q
```

The suite covers data loading, feature engineering, scoring rules, model metrics and intervals, the artifact contract, and every API endpoint including the twin simulator — **87 tests pass** (one third-party `StarletteDeprecationWarning` from httpx).

**Pipeline reproducibility:**

```powershell
cd backend
python scripts/train.py
```

The pipeline rebuilds `backend/artifacts/` (model bundle, fleet snapshot, per-engine details, insights, twin profiles, raw windows, manifest) deterministically with `random_state=42`.

**Frontend build:**

```powershell
cd frontend
npm run build
```

On memory-constrained Windows machines use `$env:NODE_OPTIONS='--max-old-space-size=1024'; npm run build`. The build succeeds with a single Vite chunk-size advisory (the bundle is ~934 kB, ~259 kB gzipped, mostly Three.js and React); code-splitting is an optional follow-up.

**Frontend verification performed (headless Chrome against the running backend):**

- **Responsive capture:** all 8 routes at desktop (1440×960), laptop (1280×860), tablet (834×1000) and mobile (390×844) — zero horizontal overflow, one `h1` per page, no console errors, exceptions or failed network requests.
- **Interaction checks (21/21 passed, 0 page errors, 0 console errors, 0 failed requests):** global search navigation, alerts popover tabs, fleet filter/search/pagination, engine detail focus and sensor table, maintenance "15 cycles or fewer" filter, what-if slider dirty state and rerun, digital twin load, playback, scrubbing across evidence levels, component chips, breakdown rows, clicking the 3D engine, reset view, unsaved-change state and reset, fault-injection run, engine switch, reduced-motion behavior, and "How it works" technical details.
- **Per-model checks (5/5 passed):** default AP-004 loads the AP-520 scene with 5 chips; rerunning as AP-002 remounts a single WebGL canvas for AP-320 with 7 chips (including IP compressor and IP turbine); picking "IP turbine" drives the critical panel, pin and ring; rerunning as AP-001 remounts AP-210 with 5 chips; the engine detail page names the illustrative model with the fictional-model note and diagnosis caveat. All four models (AP-210, AP-320, AP-410, AP-520) were also reviewed visually from the default, orbited front and rear/three-quarter views, including the AP-410 chevron nozzle.
- **3D interaction and fallback checks (4/4 passed):** clicking the geared AP-410 engine picks its fan/reduction-gearbox area (pin, critical panel and chip follow; clicking the chip again restores the top clue); paused rotors are pixel-identical across frames 0.75 s apart, while playback measurably spins the fan/rotors in the engine region and Pause stops it; with WebGL unavailable the panel shows the readable "3D view is not available" fallback with the top clue, six component chips and model caption intact, no canvas and no script errors.
- **3D and navigation checks:** WebGL canvas verified rendering with the critical-point pin visible in a scrolled viewport capture; orbit drag moves the camera/pin and Reset view restores it; the camera re-frames for portrait/phone stages so the model and stand fit, with chips and model pill checked for overlap at 390 px; mobile navigation drawer opens, fits, closes via scrim and navigates.
- **Visual review:** desktop and mobile screenshots reviewed for all routes, the 3D stage and the what-if comparison on a phone; the live captures in `docs/live-engine-view.png` and `docs/live-engine-stage.png` show the default AP-004 twin (AP-520).

Note: a known WebGL/OrbitControls pitfall was fixed during verification — the controls' `change` event must paint directly rather than call `controls.update()` again, which otherwise recursed until the stack overflowed.

**Live Vercel deployment verification (against `https://aero-predict-rosy.vercel.app`):**

- **HTTP smoke:** `/`, deep links `/engines/AP-034` and `/twin?engine=AP-004` (SPA fallback), `/api/health`, `/api/overview`, `/api/engines/AP-034`, `/api/maintenance`, `/api/model`, `/api/twin/options`, `/api/docs` and `/api/openapi.json` all return `200`. `POST /api/scenario` and `POST /api/twin/run` return live predictions, unknown `/api/...` paths return a JSON `404`, and an invalid scenario body returns `422`.
- **Headless-Chrome pass — 17/17 checks, 0 console errors, 0 exceptions, 0 failed requests or HTTP ≥ 400 responses:** home, alerts popover and global search to AP-034; hard reload of a deep link; fleet Critical filter (15 engines); maintenance queue; what-if slider rerun (live `POST /api/scenario`); How-it-works technical details; digital twin 60-step run with the WebGL 3D cutaway (AP-520, `WebGL 2.0` context, critical-point pin, five component chips, playback/pause, chip select and restore, Reset view); fault-injection rerun (live `POST /api/twin/run`, shock at step 20 at 2.00× strength); in-app 404; and zero horizontal overflow at 390 px on all eight routes. The 3D stage was also captured in a viewport screenshot to confirm the cutaway paints on the live site.

---

## Limitations

1. Trained and evaluated on **simulated** NASA C-MAPSS FD001 data with one fault mode (HPC degradation) and one operating regime; not validated on real engines or other engine models.
2. RUL target is capped at 125 cycles. Predictions above the cap are shown as 125, and interval coverage against uncapped official labels (71.0%) is lower than against capped labels (81.0%).
3. Test metrics come from 100 held-out engines; small differences between models may be within sampling variation.
4. Anomaly scores are percentiles of a healthy training baseline; the 95th-percentile threshold flags some healthy readings by design.
5. SHAP values describe how features moved this model's output — they are not physical causal explanations or a substitute for engineering diagnosis.
6. Recommendations, priority scores and failure probabilities are transparent planning heuristics derived from model outputs, not approved maintenance instructions or airworthiness determinations.
7. Scenario Lab and Digital Twin simulations are data-driven surrogates, not physics-based thermodynamic models.
8. The 3D engine models are fictional, illustrative architectures assigned on the frontend; the cutaway and its critical-point pin are a data-driven illustration of where the model's clues concentrate. They do not represent real fleet equipment, locate a physical defect, diagnose a component, or constitute airworthiness evidence.

## Disclaimer

AeroPredict AI is a decision-support tool built on a public research dataset with a fictional fleet layer. It does not approve, defer, or direct maintenance or airworthiness actions. Qualified aviation maintenance personnel remain responsible for all inspections, repairs, and dispatch decisions.
