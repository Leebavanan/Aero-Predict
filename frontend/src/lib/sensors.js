export const SENSORS = [
  {
    sensor: "s2",
    tag: "T24",
    name: "LPC outlet temperature",
    short: "LPC outlet temp",
    plain: "Low-pressure compressor temperature",
    unit: "°R",
  },
  {
    sensor: "s3",
    tag: "T30",
    name: "HPC outlet temperature",
    short: "HPC outlet temp",
    plain: "Compressor outlet temperature",
    unit: "°R",
  },
  {
    sensor: "s4",
    tag: "T50",
    name: "LPT outlet temperature",
    short: "LPT outlet temp",
    plain: "Exhaust gas temperature",
    unit: "°R",
  },
  {
    sensor: "s7",
    tag: "P30",
    name: "HPC outlet pressure",
    short: "HPC outlet pressure",
    plain: "Compressor outlet pressure",
    unit: "psia",
  },
  {
    sensor: "s8",
    tag: "Nf",
    name: "Physical fan speed",
    short: "Fan speed",
    plain: "Fan speed",
    unit: "rpm",
  },
  {
    sensor: "s9",
    tag: "Nc",
    name: "Physical core speed",
    short: "Core speed",
    plain: "Core speed",
    unit: "rpm",
  },
  {
    sensor: "s11",
    tag: "Ps30",
    name: "HPC outlet static pressure",
    short: "HPC static pressure",
    plain: "Compressor static pressure",
    unit: "psia",
  },
  {
    sensor: "s12",
    tag: "phi",
    name: "Fuel flow to Ps30 ratio",
    short: "Fuel flow ratio",
    plain: "Fuel-flow ratio",
    unit: "pps/psi",
  },
  {
    sensor: "s13",
    tag: "NRf",
    name: "Corrected fan speed",
    short: "Corrected fan speed",
    plain: "Fan speed, adjusted",
    unit: "rpm",
  },
  {
    sensor: "s14",
    tag: "NRc",
    name: "Corrected core speed",
    short: "Corrected core speed",
    plain: "Core speed, adjusted",
    unit: "rpm",
  },
  {
    sensor: "s15",
    tag: "BPR",
    name: "Bypass ratio",
    short: "Bypass ratio",
    plain: "Bypass ratio",
    unit: "ratio",
  },
  {
    sensor: "s17",
    tag: "htBleed",
    name: "Bleed enthalpy",
    short: "Bleed enthalpy",
    plain: "Bleed-air energy",
    unit: "—",
  },
  {
    sensor: "s20",
    tag: "W31",
    name: "HPT coolant bleed",
    short: "HPT coolant bleed",
    plain: "High-pressure turbine cooling flow",
    unit: "lbm/s",
  },
  {
    sensor: "s21",
    tag: "W32",
    name: "LPT coolant bleed",
    short: "LPT coolant bleed",
    plain: "Low-pressure turbine cooling flow",
    unit: "lbm/s",
  },
];

export const SENSOR_BY_ID = Object.fromEntries(SENSORS.map((item) => [item.sensor, item]));

// Ordered by how much each reading influences the estimate overall.
export const SENSOR_PRIORITY = [
  "s4",
  "s15",
  "s11",
  "s12",
  "s3",
  "s2",
  "s21",
  "s9",
  "s7",
  "s20",
  "s17",
  "s14",
  "s13",
  "s8",
];

export function sensorLabel(sensor) {
  const meta = SENSOR_BY_ID[sensor];
  if (!meta) return String(sensor || "").toUpperCase();
  return meta.plain || meta.short;
}

export function sensorValueDigits(value) {
  const magnitude = Math.abs(Number(value) || 0);
  if (magnitude >= 1000) return 1;
  if (magnitude >= 100) return 2;
  if (magnitude >= 10) return 2;
  return 3;
}

export function formatSensorValue(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return "—";
  return Number(value).toLocaleString("en-US", {
    minimumFractionDigits: sensorValueDigits(value),
    maximumFractionDigits: sensorValueDigits(value),
  });
}
