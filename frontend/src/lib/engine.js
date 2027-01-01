/** Normalise loose engine identifiers ("34", "ap-34", "AP-034") to "AP-034". */
export function normalizeEngineId(value) {
  const raw = String(value || "").trim().toUpperCase();
  if (!raw) return "";
  if (/^\d+$/.test(raw)) return `AP-${String(Number.parseInt(raw, 10)).padStart(3, "0")}`;
  const match = raw.match(/^AP-?(\d{1,3})$/);
  if (match) return `AP-${String(Number.parseInt(match[1], 10)).padStart(3, "0")}`;
  return raw;
}

export function buildEngineIndex(engines = []) {
  return Object.fromEntries(engines.map((engine) => [engine.engine_id, engine]));
}
