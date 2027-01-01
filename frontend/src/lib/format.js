export const STATUS_ORDER = ["critical", "warning", "monitor", "healthy"];

export const STATUS_META = {
  critical: {
    label: "Critical",
    color: "#e24b52",
    soft: "#fdeceb",
    text: "#b22830",
    description: "20 cycles left or fewer. Inspect before the next flight.",
  },
  warning: {
    label: "Warning",
    color: "#e5951c",
    soft: "#fff2dd",
    text: "#955b00",
    description: "21 to 45 cycles left. Plan maintenance soon.",
  },
  monitor: {
    label: "Monitor",
    color: "#2d7cf6",
    soft: "#e8f2ff",
    text: "#135ec5",
    description: "46 to 80 cycles left. Keep a close eye on trends.",
  },
  healthy: {
    label: "Healthy",
    color: "#159a75",
    soft: "#e2f6ef",
    text: "#0b7255",
    description: "More than 80 cycles left. Routine checks are enough.",
  },
};

export const CHART_COLORS = {
  ink: "#182235",
  navy: "#182235",
  blue: "#1f78f0",
  sky: "#5aa7ff",
  teal: "#149a77",
  orange: "#ef7d45",
  amber: "#e39a16",
  red: "#e24b52",
  violet: "#7a63f6",
  slate: "#93a0b5",
  grid: "#e4ebf5",
  axis: "#738096",
};

export function statusMeta(status) {
  return (
    STATUS_META[status] || {
      label: status || "Unknown",
      color: CHART_COLORS.slate,
      soft: "#eef2f7",
      text: "#4c5a70",
      description: "",
    }
  );
}

export function statusLabel(status) {
  return statusMeta(status).label;
}

export function formatNumber(value, digits = 1) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return "—";
  return Number(value).toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function formatInteger(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return "—";
  return Number(value).toLocaleString("en-US", { maximumFractionDigits: 0 });
}

export function formatPercent(fraction, digits = 0) {
  if (fraction === null || fraction === undefined || Number.isNaN(Number(fraction))) return "—";
  return `${(Number(fraction) * 100).toFixed(digits)}%`;
}

export function formatSigned(value, digits = 2, suffix = "") {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return "—";
  const number = Number(value);
  const sign = number > 0 ? "+" : number < 0 ? "−" : "";
  return `${sign}${Math.abs(number).toFixed(digits)}${suffix}`;
}

export function formatSignedPercentPoints(value, digits = 1) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return "—";
  const number = Number(value) * 100;
  const sign = number > 0 ? "+" : number < 0 ? "−" : "";
  return `${sign}${Math.abs(number).toFixed(digits)} pp`;
}

export function formatDate(iso, withTime = false) {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit", timeZone: "UTC", timeZoneName: "short" } : {}),
  });
}

export function riskBandLabel(band) {
  const labels = { low: "Low risk", moderate: "Moderate risk", elevated: "Elevated risk", high: "High risk" };
  return labels[band] || band || "—";
}

export function riskBandTone(band) {
  return { high: "critical", elevated: "warning", moderate: "monitor", low: "healthy" }[band] || "neutral";
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function sensorDisplay(sensor) {
  return sensor ? sensor.toUpperCase().replace("S", "s") : "";
}

export function rollingMean(values, window = 5) {
  if (!Array.isArray(values) || values.length === 0) return [];
  const result = [];
  let runningSum = 0;
  for (let index = 0; index < values.length; index += 1) {
    runningSum += Number(values[index]);
    if (index >= window) runningSum -= Number(values[index - window]);
    result.push(runningSum / Math.min(window, index + 1));
  }
  return result;
}

export function downloadCsv(filename, rows, columns) {
  const escapeCell = (cell) => {
    if (cell === null || cell === undefined) return "";
    const text = String(cell);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const lines = [columns.map((column) => escapeCell(column.label)).join(",")];
  for (const row of rows) {
    lines.push(columns.map((column) => escapeCell(column.value(row))).join(","));
  }
  const blob = new Blob([`\uFEFF${lines.join("\n")}`], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function titleCase(text) {
  if (!text) return "";
  return String(text).replace(/(^|\s)\S/g, (letter) => letter.toUpperCase());
}

export function pluralize(count, singular, plural = `${singular}s`) {
  return `${formatInteger(count)} ${Number(count) === 1 ? singular : plural}`;
}
