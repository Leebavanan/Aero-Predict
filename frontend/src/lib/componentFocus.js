import { SENSOR_BY_ID, SENSORS } from "./sensors.js";
import { clamp } from "./format.js";
import { engineModelFor } from "./engineModels.js";

/**
 * Transparent "where is the strain?" model for the 3D engine view.
 *
 * This is deliberately simple and explainable:
 *  1. Each sensor is loosely associated with the engine areas it sits in or
 *     immediately informs (sensor -> component weights below).
 *  2. The sensor signal strength comes from either the model's negative SHAP
 *     contributions (engine view) or how far a 5-cycle average has drifted from
 *     the seed engine's baseline, scaled by how much that reading normally
 *     moves over a full FD001 life (twin view).
 *  3. The weighted signals are normalised into a share of "signal strain".
 *
 * It is a data-driven clue for where to look first, not a physical diagnosis.
 * NASA C-MAPSS FD001 contains one simulated wear mode (HPC degradation) and one
 * operating regime, so the 3D cutaway is illustrative rather than a physics model.
 */

// How strongly each sensor reading points to each engine area is defined per
// model in engineModels.js (component.weights), because each fictional engine
// architecture has its own set of components. Weights are a transparent
// heuristic based on where the measurement sits in the engine gas path.

// Relative overall reliance on each sensor, condensed from the model's gain-based
// feature importance. Used as a floor so a healthy engine's twin still responds
// to growing sensor drift before the model is worried.
const GLOBAL_SENSOR_WEIGHTS = {
  s4: 0.378, s15: 0.154, s3: 0.115, s11: 0.112, s9: 0.063, s7: 0.03, s13: 0.022,
  s8: 0.02, s2: 0.018, s20: 0.014, s21: 0.013, s17: 0.012, s12: 0.011, s14: 0.008,
};

// Typical percentage drift from an engine's early baseline to end of life in the
// FD001 training trajectories. A drift of 1.0 means "about a full-life movement".
const FULL_LIFE_DRIFT_PCT = {
  s2: 0.16, s3: 0.76, s4: 1.45, s7: 0.35, s8: 0.006, s9: 0.36, s11: 1.31,
  s12: 0.32, s13: 0.006, s14: 0.29, s15: 0.97, s17: 0.81, s20: 0.98, s21: 1.0,
};

const LEVEL_CLEAR_AT = 30;
const LEVEL_STRONG_AT = 52;

function smoothstep(edge0, edge1, value) {
  const t = clamp((value - edge0) / (edge1 - edge0 || 1), 0, 1);
  return t * t * (3 - 2 * t);
}

function levelFor(evidence) {
  if (evidence >= LEVEL_STRONG_AT) return "strong";
  if (evidence >= LEVEL_CLEAR_AT) return "moderate";
  return "low";
}

function componentScores(model, sensorWeights) {
  const raw = {};
  model.components.forEach((component) => {
    const weights = component.weights || {};
    raw[component.id] = Object.entries(weights).reduce(
      (sum, [sensor, weight]) => sum + (sensorWeights[sensor] || 0) * weight,
      0,
    );
  });
  const total = Object.values(raw).reduce((sum, value) => sum + value, 0) || 1;
  const maxRaw = Math.max(...Object.values(raw), 0.00001);
  return { raw, total, maxRaw };
}

function buildComponents(model, raw, total, maxRaw, evidence) {
  const factor = 0.16 + 0.84 * smoothstep(20, 58, evidence);
  const ordered = [...model.components]
    .map((component) => ({
      ...component,
      score: raw[component.id],
      share: Number(((raw[component.id] / total) * 100).toFixed(1)),
      heat: clamp((raw[component.id] / maxRaw) * factor, 0, 1),
    }))
    .sort((a, b) => b.share - a.share);
  const rankById = Object.fromEntries(ordered.map((component, index) => [component.id, index + 1]));
  // Return in the model's gas-path order for consistent lists, pins and legends.
  return model.components.map((component) => {
    const scored = ordered.find((item) => item.id === component.id);
    return { ...scored, rank: rankById[component.id] };
  });
}

function signalName(sensor) {
  return SENSOR_BY_ID[sensor]?.plain || SENSOR_BY_ID[sensor]?.short || sensor;
}

function snapshotChangeMap(engine) {
  const map = {};
  (engine?.sensor_snapshot || []).forEach((row) => {
    map[row.sensor] = {
      changePct: Number.isFinite(Number(row.change_pct)) ? Number(row.change_pct) : null,
      current: row.current,
      baseline: row.baseline,
    };
  });
  return map;
}

function adverseFromExplanation(detail) {
  const adverse = {};
  Object.keys(FULL_LIFE_DRIFT_PCT).forEach((sensor) => {
    adverse[sensor] = 0;
  });
  (detail?.explanation?.sensor_contributions || []).forEach((item) => {
    adverse[item.sensor] = Math.max(0, -Number(item.shap || 0));
  });
  const total = Object.values(adverse).reduce((sum, value) => sum + value, 0);
  return { adverse, total };
}

/**
 * Focus for a real engine snapshot, using the model explanation (negative SHAP)
 * for the latest observed cycle.
 */
export function focusFromEngine(detail, engineSummary = null) {
  if (!detail?.explanation?.sensor_contributions) return null;
  const engine = engineSummary || detail.engine || {};
  const model = engineModelFor(engine);
  const { adverse, total } = adverseFromExplanation(detail);
  const evidence = clamp(total, 0, 100);
  const { raw, total: rawTotal, maxRaw } = componentScores(model, adverse);
  const components = buildComponents(model, raw, rawTotal, maxRaw, evidence);
  const top = [...components].sort((a, b) => a.rank - b.rank)[0];
  const changes = snapshotChangeMap(detail);
  const signals = Object.entries(adverse)
    .filter(([, value]) => value > 0.01)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([sensor, value]) => ({
      sensor,
      name: signalName(sensor),
      tag: SENSOR_BY_ID[sensor]?.tag || sensor,
      changePct: changes[sensor]?.changePct ?? null,
      strength: value,
    }));
  return {
    mode: "engine",
    model,
    evidence,
    level: levelFor(evidence),
    hasClear: evidence >= LEVEL_CLEAR_AT,
    topId: top.id,
    top,
    components,
    signals,
    engine,
  };
}

/**
 * Focus for the digital twin at one playback step.
 *
 * `stepIndex` is zero-based into result.steps / result.sensor_history.
 * The engine detail supplies the model's seed-cycle explanation; when it is not
 * available yet, the global sensor weights keep the view responsive.
 */
export function focusFromTwin({ result, stepIndex = 0, engineDetail = null } = {}) {
  if (!result?.steps?.length) return null;
  const model = engineModelFor(result.engine);
  const index = clamp(Math.round(stepIndex), 0, result.steps.length - 1);
  const step = result.steps[index];
  const history = result.sensor_history || {};
  const baseline = result.sensor_baseline || {};
  const { adverse, total: seedAdverseTotal } = adverseFromExplanation(engineDetail);
  const seedShare = {};
  if (seedAdverseTotal > 0) {
    Object.entries(adverse).forEach(([sensor, value]) => {
      seedShare[sensor] = value / seedAdverseTotal;
    });
  }

  const sensorStrength = {};
  const changePct = {};
  SENSORS.forEach(({ sensor }) => {
    const series = history[sensor] || [];
    const recent = series.slice(Math.max(0, index - 4), index + 1).filter((value) => Number.isFinite(Number(value)));
    const current = recent.length ? recent.reduce((sum, value) => sum + Number(value), 0) / recent.length : null;
    const base = Number(baseline[sensor]);
    if (current === null || !Number.isFinite(base) || base === 0) {
      changePct[sensor] = 0;
      sensorStrength[sensor] = 0;
      return;
    }
    const pct = ((current - base) / Math.abs(base)) * 100;
    changePct[sensor] = pct;
    sensorStrength[sensor] = clamp(Math.abs(pct) / FULL_LIFE_DRIFT_PCT[sensor], 0, 2.2);
  });

  const combinedSensorWeights = {};
  SENSORS.forEach(({ sensor }) => {
    const global = GLOBAL_SENSOR_WEIGHTS[sensor] || 0.005;
    const seeded = seedAdverseTotal > 0 ? 0.62 * global + 0.38 * (seedShare[sensor] || 0) : global;
    combinedSensorWeights[sensor] = seeded * (0.25 + (sensorStrength[sensor] || 0));
  });

  const { raw, total: rawTotal, maxRaw } = componentScores(model, combinedSensorWeights);
  const health = Number.isFinite(Number(step.health_index)) ? Number(step.health_index) : 100;
  const evidence = clamp(Math.max(100 - health, seedAdverseTotal), 0, 100);
  const components = buildComponents(model, raw, rawTotal, maxRaw, evidence);
  const top = [...components].sort((a, b) => a.rank - b.rank)[0];

  const topWeights = top.weights || {};
  const signals = Object.keys(FULL_LIFE_DRIFT_PCT)
    .map((sensor) => ({
      sensor,
      name: signalName(sensor),
      tag: SENSOR_BY_ID[sensor]?.tag || sensor,
      changePct: changePct[sensor],
      relevance: (sensorStrength[sensor] || 0) * (topWeights[sensor] ?? 0.08),
    }))
    .filter((item) => item.relevance > 0.02 && Math.abs(item.changePct || 0) > 0.01)
    .sort((a, b) => b.relevance - a.relevance)
    .slice(0, 3)
    .map(({ relevance, ...item }) => item);

  return {
    mode: "twin",
    model,
    step: index + 1,
    cycle: step.cycle,
    evidence,
    level: levelFor(evidence),
    hasClear: evidence >= LEVEL_CLEAR_AT,
    topId: top.id,
    top,
    components,
    signals,
    engine: result.engine,
  };
}

function lowerFirst(text) {
  if (!text) return "";
  return text.charAt(0).toLowerCase() + text.slice(1);
}

function joinNames(names) {
  if (!names.length) return "The sensor readings";
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names[0]}, ${names[1]} and ${names[2]}`;
}

/**
 * Plain-language narrative for a focus result and an optional selected component.
 */
export function getFocusView(focus, selectedId = null) {
  if (!focus) return null;
  const selected = focus.components.find((item) => item.id === selectedId) || focus.top;
  const isTop = selected.id === focus.topId && focus.hasClear;
  const signalNames = joinNames(focus.signals.slice(0, 3).map((item) => lowerFirst(item.name)));
  const plural = focus.signals.length !== 1;

  const explicitSelected = Boolean(selectedId) && focus.components.some((item) => item.id === selectedId);
  const beVerb = plural ? "are" : "is";
  const haveVerb = plural ? "have" : "has";
  const leader = focus.components.find((item) => item.id === focus.topId) || focus.top;
  const leaderPhrase = `the ${lowerFirst(leader.name)} (${leader.share}%)`;

  if (focus.level === "low" && !explicitSelected) {
    return {
      selected: focus.top,
      isTop: false,
      title: "No clear weak spot yet",
      badge: "Readings look balanced",
      body:
        focus.mode === "twin"
          ? "The readings are still close to where this engine started, so no single area stands out. Scrub forward or add a sudden fault test to watch where the clues build."
          : "The readings look balanced and the estimate is not being pulled down strongly by any one area. That can change as the engine wears.",
      summary: "No single area stands out at this point.",
      signals: focus.signals,
    };
  }

  if (focus.level === "low") {
    return {
      selected,
      isTop: false,
      title: selected.name,
      badge: "Early clue only",
      body: `About ${selected.share}% of the small amount of signal points here, behind ${leaderPhrase}. With readings this balanced, treat it as a very early clue, not a finding.`,
      summary: "The readings are close to a balanced state.",
      signals: focus.signals,
    };
  }

  const badge = isTop ? (focus.level === "strong" ? "Look here first" : "Worth watching") : "Selected area";
  let body;
  if (isTop) {
    body =
      focus.mode === "twin"
        ? `${signalNames} ${haveVerb} moved furthest from where this engine started. Together they account for ${selected.share}% of the clues pointing to this area.`
        : `${signalNames} ${beVerb} pulling the estimate down the most. Together they account for ${selected.share}% of the clues pointing to this area.`;
  } else {
    body = `About ${selected.share}% of the clues point here. The strongest area is ${leaderPhrase}.`;
  }

  return {
    selected,
    isTop,
    title: selected.name,
    badge,
    body,
    summary: `${signalNames} ${beVerb} moving most.`,
    signals: focus.signals,
  };
}
