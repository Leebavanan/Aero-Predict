/**
 * Fictional engine-model layer for the 3D cutaway.
 *
 * The NASA C-MAPSS FD001 data has no engine make or model, and the fleet
 * (AP-001…AP-100) is itself a fictional presentation layer. So that every
 * engine shows a realistic, recognisable powerplant with its own set of
 * modules, each engine is assigned one of four illustrative turbofan
 * architectures. The assignment is deterministic, purely visual, and must
 * never be read as real fleet equipment data.
 */

export const ENGINE_MODEL_NOTE =
  "Shown model is a fictional, illustrative architecture assigned to this engine for the 3D view. C-MAPSS data does not include engine make or model.";

const ROLES = {
  fanBooster: "Pulls air in and gives it the first pressurised boost.",
  fanWide: "A single-stage wide fan that pushes most of the air through the bypass duct.",
  fanGeared: "A large, slow-turning fan driven through a compact reduction gearbox.",
  lpc: "A short low-pressure booster that begins squeezing the core air.",
  ipc: "A separate intermediate-pressure compressor that adds a second stage of compression.",
  hpc: "Squeezes air tightly before it reaches the combustor.",
  combustor: "Mixes fuel with compressed air and burns it to release energy.",
  hpt: "Turns hot gas into power that drives the high-pressure compressor.",
  hptGeared: "Two stages of high-pressure turbine that drive the compressor and the gearbox side of the core.",
  ipt: "A separate intermediate-pressure turbine that drives the IP compressor on its own shaft.",
  lpt: "Extracts the remaining energy and helps drive the fan.",
};

const WEIGHTS = {
  fan: { s8: 1.0, s13: 1.0, s2: 0.9, s15: 0.45, s4: 0.05 },
  fanWide: { s8: 1.0, s13: 1.0, s15: 0.6, s2: 0.2, s4: 0.05 },
  fanGeared: { s8: 1.0, s13: 1.0, s15: 0.4, s2: 0.35, s4: 0.05, s9: 0.1 },
  lpc: { s2: 0.95, s8: 0.35, s15: 0.15, s9: 0.15, s14: 0.2, s4: 0.05 },
  ipc: { s2: 1.0, s15: 0.35, s9: 0.25, s14: 0.2, s3: 0.12, s4: 0.05 },
  hpc: { s3: 1.0, s7: 1.0, s11: 1.0, s12: 0.7, s14: 0.7, s9: 0.5, s4: 0.65, s17: 0.45, s15: 0.35 },
  hpcWide: { s3: 1.0, s7: 1.0, s11: 1.0, s12: 0.7, s14: 0.7, s9: 0.5, s4: 0.65, s17: 0.4, s15: 0.12 },
  hpcGeared: { s3: 1.0, s7: 1.0, s11: 1.0, s12: 0.7, s14: 0.7, s9: 0.5, s4: 0.65, s17: 0.45, s15: 0.2 },
  combustor: { s12: 0.9, s3: 0.15, s4: 0.15 },
  hpt: { s20: 1.0, s17: 0.85, s9: 0.3, s3: 0.15, s4: 0.15 },
  hptTwoStage: { s20: 1.0, s17: 0.95, s9: 0.35, s3: 0.2, s4: 0.2 },
  ipt: { s17: 0.6, s4: 0.45, s21: 0.4, s9: 0.25, s20: 0.15 },
  lpt: { s4: 0.65, s21: 0.9, s15: 0.25, s2: 0.15 },
  lptThreeSpool: { s4: 0.65, s21: 0.9, s15: 0.15, s2: 0.1 },
};

export const ENGINE_MODELS = {
  "AP-210": {
    id: "AP-210",
    name: "AP-210 two-spool turbofan",
    shortName: "Two-spool",
    architecture: "Two-spool · high-bypass",
    summary: "20-blade titanium fan · 3-stage booster and 9-stage compressor · 4-stage LP turbine",
    accent: "#2f6fe0",
    components: [
      {
        id: "fan",
        name: "Fan & low-pressure compressor",
        short: "Fan",
        role: ROLES.fanBooster,
        weights: WEIGHTS.fan,
        anchor: { x: -2.98, radius: 1.99, pinY: 2.2 },
      },
      {
        id: "hpc",
        name: "High-pressure compressor",
        short: "Compressor",
        role: ROLES.hpc,
        weights: WEIGHTS.hpc,
        anchor: { x: -0.5, radius: 0.97, pinY: 1.2 },
      },
      {
        id: "combustor",
        name: "Combustor",
        short: "Combustor",
        role: ROLES.combustor,
        weights: WEIGHTS.combustor,
        anchor: { x: 0.75, radius: 0.96, pinY: 1.18 },
      },
      {
        id: "hpt",
        name: "High-pressure turbine",
        short: "HP turbine",
        role: ROLES.hpt,
        weights: WEIGHTS.hpt,
        anchor: { x: 1.32, radius: 0.96, pinY: 1.2 },
      },
      {
        id: "lpt",
        name: "Low-pressure turbine",
        short: "LP turbine",
        role: ROLES.lpt,
        weights: WEIGHTS.lpt,
        anchor: { x: 2.25, radius: 1.17, pinY: 1.42 },
      },
    ],
  },

  "AP-320": {
    id: "AP-320",
    name: "AP-320 three-spool turbofan",
    shortName: "Three-spool",
    architecture: "Three-spool · high-bypass",
    summary: "22-blade fan · separate 8-stage IP and 6-stage HP compressors · dedicated IP turbine",
    accent: "#0f9b8e",
    components: [
      {
        id: "fan",
        name: "Fan",
        short: "Fan",
        role: ROLES.fanWide,
        weights: WEIGHTS.fanWide,
        anchor: { x: -3.0, radius: 1.97, pinY: 2.24 },
      },
      {
        id: "lpc",
        name: "Intermediate-pressure compressor",
        short: "IP compressor",
        role: ROLES.ipc,
        weights: WEIGHTS.ipc,
        anchor: { x: -1.88, radius: 0.93, pinY: 1.16 },
      },
      {
        id: "hpc",
        name: "High-pressure compressor",
        short: "Compressor",
        role: ROLES.hpc,
        weights: WEIGHTS.hpcWide,
        anchor: { x: -0.63, radius: 0.85, pinY: 1.04 },
      },
      {
        id: "combustor",
        name: "Combustor",
        short: "Combustor",
        role: ROLES.combustor,
        weights: WEIGHTS.combustor,
        anchor: { x: 0.28, radius: 0.9, pinY: 1.1 },
      },
      {
        id: "hpt",
        name: "High-pressure turbine",
        short: "HP turbine",
        role: ROLES.hpt,
        weights: WEIGHTS.hpt,
        anchor: { x: 0.8, radius: 0.88, pinY: 1.08 },
      },
      {
        id: "ipt",
        name: "Intermediate-pressure turbine",
        short: "IP turbine",
        role: ROLES.ipt,
        weights: WEIGHTS.ipt,
        anchor: { x: 1.34, radius: 0.94, pinY: 1.18 },
      },
      {
        id: "lpt",
        name: "Low-pressure turbine",
        short: "LP turbine",
        role: ROLES.lpt,
        weights: WEIGHTS.lptThreeSpool,
        anchor: { x: 2.25, radius: 1.17, pinY: 1.42 },
      },
    ],
  },

  "AP-410": {
    id: "AP-410",
    name: "AP-410 geared turbofan",
    shortName: "Geared",
    architecture: "Geared · high-bypass",
    summary: "16-blade large carbon fan · reduction gearbox · 3-stage LP and 8-stage HP compressors · chevron nozzle",
    accent: "#c4782f",
    components: [
      {
        id: "fan",
        name: "Fan & reduction gearbox",
        short: "Fan",
        role: ROLES.fanGeared,
        weights: WEIGHTS.fanGeared,
        anchor: { x: -2.98, radius: 2.47, pinY: 2.74 },
      },
      {
        id: "lpc",
        name: "Low-pressure compressor",
        short: "LP compressor",
        role: ROLES.lpc,
        weights: WEIGHTS.lpc,
        anchor: { x: -1.78, radius: 0.91, pinY: 1.14 },
      },
      {
        id: "hpc",
        name: "High-pressure compressor",
        short: "Compressor",
        role: ROLES.hpc,
        weights: WEIGHTS.hpcGeared,
        anchor: { x: -0.57, radius: 0.89, pinY: 1.1 },
      },
      {
        id: "combustor",
        name: "Combustor",
        short: "Combustor",
        role: ROLES.combustor,
        weights: WEIGHTS.combustor,
        anchor: { x: 0.55, radius: 0.95, pinY: 1.14 },
      },
      {
        id: "hpt",
        name: "High-pressure turbine",
        short: "HP turbine",
        role: ROLES.hptGeared,
        weights: WEIGHTS.hptTwoStage,
        anchor: { x: 1.08, radius: 0.95, pinY: 1.18 },
      },
      {
        id: "lpt",
        name: "Low-pressure turbine",
        short: "LP turbine",
        role: ROLES.lpt,
        weights: WEIGHTS.lptThreeSpool,
        anchor: { x: 2.12, radius: 1.17, pinY: 1.42 },
      },
    ],
  },

  "AP-520": {
    id: "AP-520",
    name: "AP-520 high-flow turbofan",
    shortName: "High-flow",
    architecture: "Two-spool · high-flow",
    summary: "18-blade carbon fan · 3-stage booster and 10-stage compressor · 2-stage HP turbine · 7-stage LP turbine",
    accent: "#7157d8",
    components: [
      {
        id: "fan",
        name: "Fan & low-pressure compressor",
        short: "Fan",
        role: ROLES.fanBooster,
        weights: WEIGHTS.fan,
        anchor: { x: -2.98, radius: 2.09, pinY: 2.36 },
      },
      {
        id: "hpc",
        name: "High-pressure compressor",
        short: "Compressor",
        role: ROLES.hpc,
        weights: WEIGHTS.hpc,
        anchor: { x: -0.53, radius: 0.99, pinY: 1.24 },
      },
      {
        id: "combustor",
        name: "Combustor",
        short: "Combustor",
        role: ROLES.combustor,
        weights: WEIGHTS.combustor,
        anchor: { x: 0.77, radius: 0.99, pinY: 1.22 },
      },
      {
        id: "hpt",
        name: "High-pressure turbine",
        short: "HP turbine",
        role: ROLES.hptGeared,
        weights: WEIGHTS.hptTwoStage,
        anchor: { x: 1.3, radius: 0.99, pinY: 1.22 },
      },
      {
        id: "lpt",
        name: "Low-pressure turbine",
        short: "LP turbine",
        role: ROLES.lpt,
        weights: WEIGHTS.lpt,
        anchor: { x: 2.31, radius: 1.21, pinY: 1.47 },
      },
    ],
  },
};

/**
 * Visual/geometry specification for each model. Consumed only by the 3D
 * cutaway (buildEngine.js); it is a stylised, illustrative layout rather
 * than engineering data.
 */
export const ENGINE_VISUALS = {
  "AP-210": {
    key: "two-spool",
    livery: { skin: 0xeef2f8, accent: 0x2f6fe0, accent2: 0xc3d4ee, band: [-3.36, -3.05] },
    camera: { pos: [-4.85, 3.5, 9.95], target: [0.32, 0.08, 0.0], lift: 0.2, baseY: -2.7, baseRadius: 3.55 },
    fan: {
      x: -3.02,
      radius: 1.86,
      blades: 20,
      chord: [0.5, 0.9],
      stagger: [58, 24],
      thickness: 0.085,
      sweep: 0.34,
      lean: 0.06,
      material: "titanium",
      spinner: { length: 0.82, base: 0.42 },
    },
    cowl: { inner: 1.94, thickness: 0.115, nozzleStart: 0.62, nozzleEnd: 1.88, nozzleExit: 1.42, coreScale: 1.0, coreStart: -2.24, coreEnd: 3.02 },
    gearbox: null,
    booster: { component: "fan", x0: -2.26, x1: -1.68, stages: 3, hub: [0.5, 0.54], tip: [0.9, 0.8], blades: 28, chord: [0.16, 0.15], stagger: [36, 46] },
    lpc: null,
    hpc: { component: "hpc", x0: -1.3, x1: 0.3, stages: 9, hub: [0.56, 0.66], tip: [0.9, 0.72], blades: 34, chord: [0.13, 0.108], stagger: [38, 52] },
    combustor: { x0: 0.5, x1: 1.0, outer: 0.98, inner: 0.62, nozzles: 16, flame: 1.0 },
    hpt: { component: "hpt", x0: 1.12, x1: 1.52, stages: 2, hub: [0.58, 0.58], tip: [0.9, 0.98], blades: 34, chord: [0.15, 0.16], stagger: [34, 40] },
    ipt: null,
    lpt: { component: "lpt", x0: 1.8, x1: 2.7, stages: 4, hub: [0.6, 0.58], tip: [0.98, 1.16], blades: 40, chord: [0.17, 0.19], stagger: [32, 40] },
    exhaust: { x0: 2.98, x1: 3.98, radius: 1.12, chevrons: false },
    stand: { posts: [-0.75, 1.35] },
  },

  "AP-320": {
    key: "three-spool",
    livery: { skin: 0xeef4f4, accent: 0x0f9b8e, accent2: 0xbfe3df, band: [-3.38, -3.07] },
    camera: { pos: [-4.85, 3.5, 9.95], target: [0.32, 0.08, 0.0], lift: 0.2, baseY: -2.7, baseRadius: 3.55 },
    fan: {
      x: -3.04,
      radius: 1.84,
      blades: 22,
      chord: [0.44, 0.82],
      stagger: [60, 26],
      thickness: 0.08,
      sweep: 0.36,
      lean: 0.05,
      material: "titanium",
      spinner: { length: 0.84, base: 0.4 },
    },
    cowl: { inner: 1.92, thickness: 0.115, nozzleStart: 0.62, nozzleEnd: 1.88, nozzleExit: 1.42, coreScale: 1.0, coreStart: -2.42, coreEnd: 3.02 },
    gearbox: null,
    booster: null,
    lpc: { component: "lpc", x0: -2.42, x1: -1.34, stages: 8, hub: [0.5, 0.58], tip: [0.9, 0.76], blades: 30, chord: [0.12, 0.112], stagger: [38, 48] },
    hpc: { component: "hpc", x0: -1.06, x1: -0.2, stages: 6, hub: [0.6, 0.66], tip: [0.76, 0.68], blades: 38, chord: [0.11, 0.1], stagger: [40, 52] },
    combustor: { x0: 0.04, x1: 0.52, outer: 0.9, inner: 0.58, nozzles: 16, flame: 0.95 },
    hpt: { component: "hpt", x0: 0.68, x1: 0.92, stages: 2, hub: [0.56, 0.56], tip: [0.86, 0.92], blades: 36, chord: [0.13, 0.14], stagger: [34, 40] },
    ipt: { component: "ipt", x0: 1.2, x1: 1.48, stages: 2, hub: [0.58, 0.58], tip: [0.94, 1.0], blades: 38, chord: [0.14, 0.15], stagger: [34, 40] },
    lpt: { component: "lpt", x0: 1.8, x1: 2.7, stages: 5, hub: [0.6, 0.58], tip: [1.0, 1.16], blades: 42, chord: [0.155, 0.175], stagger: [32, 40] },
    exhaust: { x0: 2.98, x1: 3.96, radius: 1.12, chevrons: false },
    stand: { posts: [-0.7, 1.3] },
  },

  "AP-410": {
    key: "geared",
    livery: { skin: 0xf4f1ec, accent: 0xc4782f, accent2: 0xe2c9a8, band: [-3.38, -3.04] },
    camera: { pos: [-5.05, 3.7, 10.75], target: [0.34, 0.12, 0.0], lift: 0.24, baseY: -3.12, baseRadius: 3.95 },
    fan: {
      x: -3.04,
      radius: 2.16,
      blades: 16,
      chord: [0.58, 1.08],
      stagger: [52, 20],
      thickness: 0.075,
      sweep: 0.46,
      lean: 0.04,
      material: "carbon",
      spinner: { length: 0.9, base: 0.48 },
    },
    cowl: { inner: 2.25, thickness: 0.125, nozzleStart: 0.72, nozzleEnd: 2.0, nozzleExit: 1.58, coreScale: 1.12, coreStart: -2.18, coreEnd: 2.96 },
    gearbox: { x: -2.42, radius: 0.86, length: 0.44, planets: 4 },
    booster: null,
    lpc: { component: "lpc", x0: -2.02, x1: -1.54, stages: 3, hub: [0.5, 0.54], tip: [0.84, 0.76], blades: 28, chord: [0.14, 0.13], stagger: [36, 46] },
    hpc: { component: "hpc", x0: -1.22, x1: 0.08, stages: 8, hub: [0.56, 0.64], tip: [0.82, 0.68], blades: 34, chord: [0.12, 0.105], stagger: [38, 52] },
    combustor: { x0: 0.32, x1: 0.78, outer: 0.92, inner: 0.58, nozzles: 14, flame: 1.0 },
    hpt: { component: "hpt", x0: 0.94, x1: 1.22, stages: 2, hub: [0.56, 0.56], tip: [0.88, 0.94], blades: 32, chord: [0.14, 0.15], stagger: [34, 40] },
    ipt: null,
    lpt: { component: "lpt", x0: 1.58, x1: 2.66, stages: 5, hub: [0.6, 0.58], tip: [0.96, 1.14], blades: 36, chord: [0.17, 0.19], stagger: [32, 40] },
    exhaust: { x0: 2.92, x1: 3.96, radius: 1.1, chevrons: true, chevronCount: 14, chevronDepth: 0.26 },
    stand: { posts: [-0.55, 1.35] },
  },

  "AP-520": {
    key: "high-flow",
    livery: { skin: 0xf0f0f6, accent: 0x7157d8, accent2: 0xd3cbf2, band: [-3.36, -3.05] },
    camera: { pos: [-4.9, 3.55, 10.15], target: [0.34, 0.08, 0.0], lift: 0.2, baseY: -2.76, baseRadius: 3.65 },
    fan: {
      x: -3.02,
      radius: 1.96,
      blades: 18,
      chord: [0.54, 1.0],
      stagger: [54, 22],
      thickness: 0.078,
      sweep: 0.38,
      lean: 0.05,
      material: "carbon",
      spinner: { length: 0.86, base: 0.45 },
    },
    cowl: { inner: 2.05, thickness: 0.12, nozzleStart: 0.66, nozzleEnd: 2.05, nozzleExit: 1.5, coreScale: 1.05, coreStart: -2.3, coreEnd: 3.1 },
    gearbox: null,
    booster: { component: "fan", x0: -2.3, x1: -1.66, stages: 3, hub: [0.5, 0.55], tip: [0.94, 0.82], blades: 30, chord: [0.16, 0.15], stagger: [36, 46] },
    lpc: null,
    hpc: { component: "hpc", x0: -1.34, x1: 0.28, stages: 10, hub: [0.56, 0.66], tip: [0.92, 0.72], blades: 36, chord: [0.125, 0.104], stagger: [38, 52] },
    combustor: { x0: 0.52, x1: 1.02, outer: 1.0, inner: 0.62, nozzles: 18, flame: 1.05 },
    hpt: { component: "hpt", x0: 1.16, x1: 1.44, stages: 2, hub: [0.58, 0.58], tip: [0.92, 1.0], blades: 38, chord: [0.15, 0.16], stagger: [34, 40] },
    ipt: null,
    lpt: { component: "lpt", x0: 1.8, x1: 2.82, stages: 7, hub: [0.6, 0.58], tip: [1.0, 1.2], blades: 44, chord: [0.15, 0.175], stagger: [32, 40] },
    exhaust: { x0: 3.06, x1: 4.04, radius: 1.16, chevrons: false },
    stand: { posts: [-0.7, 1.45] },
  },
};

export const ENGINE_MODEL_ORDER = ["AP-210", "AP-320", "AP-410", "AP-520"];

export const DEFAULT_ENGINE_MODEL = ENGINE_MODELS["AP-210"];

/** Deterministic, clearly fictional model assignment: AP-001 → AP-210, AP-002 → AP-320, … */
export function engineModelFor(engineLike) {
  const raw = typeof engineLike === "string" ? engineLike : engineLike?.engine_id || engineLike?.id || "";
  const digits = String(raw).replace(/[^0-9]/g, "");
  const unit = Number(digits) || 1;
  const index = ((unit - 1) % ENGINE_MODEL_ORDER.length + ENGINE_MODEL_ORDER.length) % ENGINE_MODEL_ORDER.length;
  return ENGINE_MODELS[ENGINE_MODEL_ORDER[index]] || DEFAULT_ENGINE_MODEL;
}

/** Visual/geometry spec for a model (or model id). */
export function engineVisualFor(modelOrId) {
  const id = typeof modelOrId === "string" ? modelOrId : modelOrId?.id || modelOrId?.model?.id || "";
  return ENGINE_VISUALS[id] || ENGINE_VISUALS[DEFAULT_ENGINE_MODEL.id];
}

/** Look up a component inside a model (or by model id). */
export function componentById(modelOrId, id) {
  const model = typeof modelOrId === "string" ? ENGINE_MODELS[modelOrId] : modelOrId;
  return model?.components?.find((item) => item.id === id) || null;
}

/** True when the id is a component of the given model. */
export function modelHasComponent(model, id) {
  return Boolean(model?.components?.some((item) => item.id === id));
}
