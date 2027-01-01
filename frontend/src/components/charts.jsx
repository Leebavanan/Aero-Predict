import { useEffect, useMemo, useRef, useState } from "react";
import { CHART_COLORS, clamp, formatNumber, statusMeta } from "../lib/format";

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */
function useElementWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    const update = () => setWidth(Math.round(node.getBoundingClientRect().width));
    update();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", update);
      return () => window.removeEventListener("resize", update);
    }
    const observer = new ResizeObserver((entries) => {
      const next = entries[0]?.contentRect?.width;
      if (next) setWidth(Math.round(next));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

function buildLinePath(points, curve = "linear") {
  if (!points.length) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  if (curve !== "smooth") {
    return points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join(" ");
  }
  const tension = 0.28;
  let path = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const p0 = points[index - 1] || points[index];
    const p1 = points[index];
    const p2 = points[index + 1];
    const p3 = points[index + 2] || p2;
    const c1x = p1.x + (p2.x - p0.x) * tension;
    const c1y = p1.y + (p2.y - p0.y) * tension;
    const c2x = p2.x - (p3.x - p1.x) * tension;
    const c2y = p2.y - (p3.y - p1.y) * tension;
    path += ` C ${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return path;
}

function buildBandPath(upperPoints, lowerPoints) {
  if (!upperPoints.length || !lowerPoints.length) return "";
  const upper = upperPoints.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join(" ");
  const lower = [...lowerPoints]
    .reverse()
    .map((point) => `L ${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
    .join(" ");
  return `${upper} ${lower} Z`;
}

function niceStep(range, targetTicks) {
  if (range <= 0) return 1;
  const rough = range / Math.max(targetTicks, 1);
  const power = 10 ** Math.floor(Math.log10(rough));
  const residual = rough / power;
  let multiplier = 10;
  if (residual <= 1) multiplier = 1;
  else if (residual <= 2) multiplier = 2;
  else if (residual <= 2.5) multiplier = 2.5;
  else if (residual <= 5) multiplier = 5;
  return multiplier * power;
}

function autoScale(values, tickCount = 4) {
  const finite = values.filter((value) => Number.isFinite(value));
  if (!finite.length) return { min: 0, max: 1, ticks: [0, 1] };
  let low = Math.min(...finite);
  let high = Math.max(...finite);
  if (low === high) {
    const pad = Math.abs(low) * 0.05 || 1;
    low -= pad;
    high += pad;
  }
  const step = niceStep(high - low, tickCount);
  const min = Math.floor(low / step) * step;
  const max = Math.ceil(high / step) * step;
  const ticks = [];
  const count = Math.max(1, Math.round((max - min) / step));
  for (let index = 0; index <= count; index += 1) {
    const value = min + index * step;
    ticks.push(Number(value.toFixed(10)));
  }
  return { min, max, ticks };
}

/* -------------------------------------------------------------------------- */
/* Sparkline                                                                  */
/* -------------------------------------------------------------------------- */
export function Sparkline({ values = [], color = CHART_COLORS.blue, width = 88, height = 26, strokeWidth = 1.8, fill = false }) {
  const numeric = values.filter((value) => Number.isFinite(Number(value))).map(Number);
  if (numeric.length < 2) return <span className="sparkline-empty">—</span>;
  const min = Math.min(...numeric);
  const max = Math.max(...numeric);
  const span = max - min || 1;
  const pad = 2.5;
  const points = numeric.map((value, index) => ({
    x: pad + (index / (numeric.length - 1)) * (width - pad * 2),
    y: pad + (1 - (value - min) / span) * (height - pad * 2),
  }));
  const line = points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(" ");
  const area = `${line} L ${points[points.length - 1].x.toFixed(1)} ${height - 1} L ${points[0].x.toFixed(1)} ${height - 1} Z`;
  const gradientId = `spark-${color.replace("#", "")}-${width}-${height}`;
  return (
    <svg className="sparkline" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {fill && (
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.24" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
      )}
      {fill && <path d={area} fill={`url(#${gradientId})`} />}
      <path d={line} fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/* -------------------------------------------------------------------------- */
/* Line chart with likely-range band, thresholds, markers and tooltip         */
/* -------------------------------------------------------------------------- */
export function LineChart({
  xValues = [],
  series = [],
  bands = [],
  thresholds = [],
  xMarkers = [],
  height = 260,
  yDomain,
  yTicks,
  autoTicks = 4,
  yTickFormat = (value) => formatNumber(value, 0),
  xTickFormat = (value) => String(value),
  xTicks: xTickIndexes,
  curve = "linear",
  showLegend = true,
  legendItems,
  tooltipTitle,
  valueSuffix = "",
  valueDigits = 1,
  bandLabel = "Likely range",
  ariaLabel = "Line chart",
  overlayClassName = "",
}) {
  const [ref, width] = useElementWidth();
  const [hoverIndex, setHoverIndex] = useState(null);
  const count = xValues.length;
  const margins = { top: 16, right: 18, bottom: 28, left: 46 };
  const plotWidth = Math.max(width - margins.left - margins.right, 10);
  const plotHeight = Math.max(height - margins.top - margins.bottom, 10);

  const scale = useMemo(() => {
    if (Array.isArray(yDomain) && yDomain.length === 2) {
      const [min, max] = yDomain;
      const ticks =
        Array.isArray(yTicks) && yTicks.length
          ? yTicks
          : Array.from({ length: autoTicks + 1 }, (_, index) => min + ((max - min) * index) / autoTicks);
      return { min, max, ticks };
    }
    const values = [];
    series.forEach((item) => item.values.forEach((value) => Number.isFinite(value) && values.push(value)));
    bands.forEach((band) => {
      band.lower?.forEach((value) => Number.isFinite(value) && values.push(value));
      band.upper?.forEach((value) => Number.isFinite(value) && values.push(value));
    });
    return autoScale(values, autoTicks);
  }, [series, bands, yDomain, yTicks, autoTicks]);

  const xMin = count ? Math.min(...xValues) : 0;
  const xMax = count ? Math.max(...xValues) : 1;
  const xSpan = xMax - xMin || 1;
  const xAt = (value) => margins.left + ((value - xMin) / xSpan) * plotWidth;
  const yAt = (value) => margins.top + (1 - (value - scale.min) / (scale.max - scale.min || 1)) * plotHeight;

  const xTickPositions = useMemo(() => {
    if (!count) return [];
    if (Array.isArray(xTickIndexes) && xTickIndexes.length) return xTickIndexes.filter((index) => index >= 0 && index < count);
    if (count <= 5) return Array.from({ length: count }, (_, index) => index);
    const tickTotal = 5;
    return [...new Set(Array.from({ length: tickTotal }, (_, index) => Math.round((index * (count - 1)) / (tickTotal - 1))))];
  }, [count, xTickIndexes]);

  const effectiveLegend = legendItems || series.map((item) => ({ label: item.name, color: item.color, dashed: item.dashed }));

  const handlePointer = (event) => {
    if (!count) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const localX = event.clientX - rect.left;
    const relative = clamp((localX - margins.left) / plotWidth, 0, 1);
    const targetX = xMin + relative * xSpan;
    let nearest = 0;
    let nearestDistance = Infinity;
    xValues.forEach((value, index) => {
      const distance = Math.abs(value - targetX);
      if (distance < nearestDistance) {
        nearest = index;
        nearestDistance = distance;
      }
    });
    setHoverIndex(nearest);
  };

  const handleKeyDown = (event) => {
    if (!count) return;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      setHoverIndex((current) => {
        const base = current === null ? count - 1 : Math.min(current, count - 1);
        return clamp(base + (event.key === "ArrowRight" ? 1 : -1), 0, count - 1);
      });
    } else if (event.key === "Escape") {
      setHoverIndex(null);
    }
  };

  const safeHoverIndex = hoverIndex !== null && count ? Math.min(hoverIndex, count - 1) : null;
  const hoverX = safeHoverIndex !== null ? xAt(xValues[safeHoverIndex]) : null;
  const tooltipLeft = hoverX !== null ? clamp(hoverX, 104, Math.max(width - 104, 104)) : 0;
  const gradientId = `line-area-${ariaLabel.replace(/[^a-z0-9]/gi, "").slice(0, 24) || "chart"}`;

  return (
    <div className={`chart-shell ${overlayClassName}`} ref={ref} style={{ minHeight: height }}>
      {showLegend && effectiveLegend.length > 0 && (
        <div className="chart-legend">
          {effectiveLegend.map((item) => (
            <span className="chart-legend-item" key={item.label}>
              <span
                className={`chart-legend-swatch ${item.dashed ? "is-dashed" : ""} ${
                  item.swatch === "band" ? "is-band" : item.swatch === "marker" ? "is-marker" : ""
                }`}
                style={{ color: item.color, background: item.swatch === "band" ? item.color : undefined }}
              />
              {item.label}
            </span>
          ))}
        </div>
      )}
      {width > 0 && count > 0 && (
        <div className="chart-plot">
          <svg
            width={width}
            height={height}
            role="img"
            aria-label={ariaLabel}
            tabIndex={0}
            onPointerMove={handlePointer}
            onPointerLeave={() => setHoverIndex(null)}
            onFocus={() => setHoverIndex((current) => (current === null ? count - 1 : current))}
            onBlur={() => setHoverIndex(null)}
            onKeyDown={handleKeyDown}
            className="chart-svg"
          >
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={CHART_COLORS.blue} stopOpacity="0.13" />
                <stop offset="100%" stopColor={CHART_COLORS.blue} stopOpacity="0" />
              </linearGradient>
            </defs>

            {scale.ticks.map((tick) => {
              const y = yAt(tick);
              return (
                <g key={`y-${tick}`}>
                  <line x1={margins.left} x2={width - margins.right} y1={y} y2={y} stroke={CHART_COLORS.grid} strokeWidth="1" />
                  <text x={margins.left - 10} y={y + 3.5} textAnchor="end" className="chart-tick">
                    {yTickFormat(tick)}
                  </text>
                </g>
              );
            })}

            {xTickPositions.map((index, position) => {
              const x = xAt(xValues[index]);
              const anchor = position === 0 ? "start" : position === xTickPositions.length - 1 ? "end" : "middle";
              return (
                <text key={`x-${index}`} x={x} y={height - 7} textAnchor={anchor} className="chart-tick">
                  {xTickFormat(xValues[index])}
                </text>
              );
            })}

            {bands.map((band, index) => {
              const upper = band.upper.map((value, i) => ({ x: xAt(xValues[i]), y: yAt(value) }));
              const lower = band.lower.map((value, i) => ({ x: xAt(xValues[i]), y: yAt(value) }));
              return (
                <path
                  key={`band-${index}`}
                  d={buildBandPath(upper, lower)}
                  fill={band.color || CHART_COLORS.blue}
                  opacity={band.opacity ?? 0.13}
                />
              );
            })}

            {thresholds.map((threshold) => {
              const y = yAt(threshold.value);
              if (y < margins.top || y > margins.top + plotHeight) return null;
              return (
                <g key={`threshold-${threshold.value}`}>
                  <line
                    x1={margins.left}
                    x2={width - margins.right}
                    y1={y}
                    y2={y}
                    stroke={threshold.color || CHART_COLORS.slate}
                    strokeWidth="1.2"
                    strokeDasharray="4 6"
                    opacity="0.8"
                  />
                  {threshold.label && (
                    <text
                      x={width - margins.right - 2}
                      y={y - 6}
                      textAnchor="end"
                      className="chart-threshold-label"
                      fill={threshold.color || CHART_COLORS.slate}
                    >
                      {threshold.label}
                    </text>
                  )}
                </g>
              );
            })}

            {xMarkers.map((marker, markerIndex) => {
              const markerX = xAt(marker.value);
              if (!Number.isFinite(markerX) || markerX < margins.left || markerX > width - margins.right) return null;
              const alignEnd = markerX > margins.left + plotWidth * 0.68;
              const color = marker.color || CHART_COLORS.red;
              return (
                <g key={`xmarker-${markerIndex}-${marker.value}`} pointerEvents="none">
                  <line
                    x1={markerX}
                    x2={markerX}
                    y1={margins.top}
                    y2={margins.top + plotHeight}
                    stroke={color}
                    strokeWidth="1.3"
                    strokeDasharray="3 5"
                    opacity="0.8"
                  />
                  {marker.label && (
                    <text
                      x={alignEnd ? markerX - 5 : markerX + 5}
                      y={margins.top + 11}
                      textAnchor={alignEnd ? "end" : "start"}
                      className="chart-marker-label"
                      fill={color}
                    >
                      {marker.label}
                    </text>
                  )}
                </g>
              );
            })}

            {series.map((item) => {
              const points = item.values
                .map((value, index) => (Number.isFinite(value) ? { x: xAt(xValues[index]), y: yAt(value) } : null))
                .filter(Boolean);
              const lastPoint = points[points.length - 1];
              const linePath = buildLinePath(points, item.curve || curve);
              const showArea = item.area && points.length > 1;
              const areaPath = showArea
                ? `${linePath} L ${lastPoint.x.toFixed(2)} ${(margins.top + plotHeight).toFixed(2)} L ${points[0].x.toFixed(2)} ${(margins.top + plotHeight).toFixed(2)} Z`
                : "";
              return (
                <g key={item.name}>
                  {showArea && <path d={areaPath} fill={`url(#${gradientId})`} />}
                  <path
                    d={linePath}
                    fill="none"
                    stroke={item.color}
                    strokeWidth={item.strokeWidth || 2.4}
                    strokeDasharray={item.dashed ? "5 5" : undefined}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {item.showEndDot !== false && lastPoint && !item.dashed && safeHoverIndex === null && (
                    <g>
                      <circle cx={lastPoint.x} cy={lastPoint.y} r="7" fill={item.color} opacity="0.16" />
                      <circle cx={lastPoint.x} cy={lastPoint.y} r="3.6" fill={item.color} stroke="#ffffff" strokeWidth="2" />
                    </g>
                  )}
                </g>
              );
            })}

            {safeHoverIndex !== null && hoverX !== null && (
              <g pointerEvents="none">
                <line
                  x1={hoverX}
                  x2={hoverX}
                  y1={margins.top}
                  y2={margins.top + plotHeight}
                  stroke={CHART_COLORS.ink}
                  strokeWidth="1"
                  strokeDasharray="3 4"
                  opacity="0.4"
                />
                {series.map((item) => {
                  const value = item.values[safeHoverIndex];
                  if (!Number.isFinite(value)) return null;
                  return (
                    <circle
                      key={`dot-${item.name}`}
                      cx={hoverX}
                      cy={yAt(value)}
                      r="5"
                      fill="#ffffff"
                      stroke={item.color}
                      strokeWidth="2.4"
                    />
                  );
                })}
              </g>
            )}
          </svg>

          {safeHoverIndex !== null && (
            <div className="chart-tooltip" style={{ left: tooltipLeft, top: 4 }}>
              <div className="chart-tooltip-title">
                {tooltipTitle ? tooltipTitle(xValues[safeHoverIndex]) : `Cycle ${xValues[safeHoverIndex]}`}
              </div>
              {series.map((item) => (
                <div className="chart-tooltip-row" key={item.name}>
                  <span className="chart-tooltip-name">
                    <i style={{ background: item.color }} />
                    {item.name}
                  </span>
                  <strong>
                    {Number.isFinite(item.values[safeHoverIndex])
                      ? `${formatNumber(item.values[safeHoverIndex], item.digits ?? valueDigits)}${item.suffix ?? valueSuffix}`
                      : "—"}
                  </strong>
                </div>
              ))}
              {bands[0] && Number.isFinite(bands[0].lower?.[safeHoverIndex]) && (
                <div className="chart-tooltip-row chart-tooltip-band">
                  <span className="chart-tooltip-name">{bandLabel}</span>
                  <strong>
                    {formatNumber(bands[0].lower[safeHoverIndex], 1)}–{formatNumber(bands[0].upper[safeHoverIndex], 1)}
                  </strong>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Cycles-left gauge                                                          */
/* -------------------------------------------------------------------------- */
function polarPoint(cx, cy, radius, angleDegrees) {
  const angle = (angleDegrees * Math.PI) / 180;
  return [cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)];
}

function arcPath(cx, cy, radius, startAngle, endAngle) {
  const [startX, startY] = polarPoint(cx, cy, radius, startAngle);
  const [endX, endY] = polarPoint(cx, cy, radius, endAngle);
  const largeArc = endAngle - startAngle > 180 ? 1 : 0;
  return `M ${startX.toFixed(2)} ${startY.toFixed(2)} A ${radius} ${radius} 0 ${largeArc} 1 ${endX.toFixed(2)} ${endY.toFixed(2)}`;
}

export function RulGauge({ value, max = 125, lower, upper, status = "healthy", interval = 0.8 }) {
  const meta = statusMeta(status);
  const startAngle = 150;
  const sweep = 240;
  const safeValue = clamp(Number(value) || 0, 0, max);
  const fraction = safeValue / max;
  const cx = 150;
  const cy = 148;
  const radius = 98;
  const endAngle = startAngle + sweep * fraction;
  const [markerX, markerY] = polarPoint(cx, cy, radius, endAngle);
  const ticks = [20, 45, 80].map((threshold) => {
    const angle = startAngle + sweep * (threshold / max);
    const [x1, y1] = polarPoint(cx, cy, radius - 11, angle);
    const [x2, y2] = polarPoint(cx, cy, radius + 11, angle);
    return { threshold, x1, y1, x2, y2 };
  });

  return (
    <div
      className="rul-gauge"
      role="img"
      aria-label={`Estimated ${formatNumber(value, 1)} cycles left. Likely range ${formatNumber(lower, 1)} to ${formatNumber(upper, 1)} cycles.`}
    >
      <svg viewBox="0 0 300 208" aria-hidden="true">
        <defs>
          <linearGradient id="gauge-track" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#e7eef9" />
            <stop offset="100%" stopColor="#dce7f5" />
          </linearGradient>
        </defs>
        <path d={arcPath(cx, cy, radius, startAngle, startAngle + sweep)} fill="none" stroke="url(#gauge-track)" strokeWidth="14" strokeLinecap="round" />
        {fraction > 0.004 && (
          <path d={arcPath(cx, cy, radius, startAngle, endAngle)} fill="none" stroke={meta.color} strokeWidth="14" strokeLinecap="round" />
        )}
        {ticks.map((tick) => (
          <line
            key={tick.threshold}
            x1={tick.x1}
            y1={tick.y1}
            x2={tick.x2}
            y2={tick.y2}
            stroke="#ffffff"
            strokeWidth="2.4"
            strokeLinecap="round"
            opacity="0.9"
          />
        ))}
        {fraction > 0.004 && <circle cx={markerX} cy={markerY} r="8.5" fill={meta.color} stroke="#ffffff" strokeWidth="3.5" />}
      </svg>
      <div className="rul-gauge-center">
        <span className="rul-gauge-kicker">Estimated cycles left</span>
        <div className="rul-gauge-value">
          {formatNumber(value, 1)}
          <span>cycles</span>
        </div>
        <span className="rul-gauge-interval">
          Likely range {formatNumber(lower, 1)}–{formatNumber(upper, 1)} cycles
        </span>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Donut                                                                      */
/* -------------------------------------------------------------------------- */
export function DonutChart({ data = [], total = 0, caption = "engines", size = 190, thickness = 22 }) {
  const [active, setActive] = useState(null);
  const radius = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radius;
  const safeTotal = total || data.reduce((sum, item) => sum + Number(item.count || 0), 0) || 1;
  const gap = 3;

  let cursor = 0;
  const segments = data.map((item, index) => {
    const fraction = Number(item.count || 0) / safeTotal;
    const length = Math.max(fraction * circumference - gap, 0);
    const segment = { ...item, index, length, offset: -cursor * circumference, fraction };
    cursor += fraction;
    return segment;
  });

  const focused = active !== null ? data[active] : null;

  return (
    <div className="donut-layout">
      <div className="donut-visual" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label="How many engines are in each condition band">
          <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="#e8eff9" strokeWidth={thickness} />
          <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
            {segments.map((segment) =>
              segment.fraction > 0 ? (
                <circle
                  key={segment.label}
                  cx={size / 2}
                  cy={size / 2}
                  r={radius}
                  fill="none"
                  stroke={segment.color}
                  strokeWidth={active === segment.index ? thickness + 5 : thickness}
                  strokeDasharray={`${segment.length} ${circumference - segment.length}`}
                  strokeDashoffset={segment.offset}
                  strokeLinecap="round"
                  className="donut-segment"
                  onMouseEnter={() => setActive(segment.index)}
                  onMouseLeave={() => setActive(null)}
                />
              ) : null,
            )}
          </g>
        </svg>
        <div className="donut-center" aria-live="polite">
          <strong>{focused ? formatNumber(focused.count, 0) : formatNumber(total, 0)}</strong>
          <span>{focused ? focused.label : caption}</span>
          {focused && <em>{formatNumber(focused.share, 1)}%</em>}
        </div>
      </div>
      <div className="donut-legend">
        {data.map((item, index) => (
          <button
            type="button"
            key={item.label}
            className={`donut-legend-row ${active === index ? "is-active" : ""}`}
            onMouseEnter={() => setActive(index)}
            onMouseLeave={() => setActive(null)}
            onFocus={() => setActive(index)}
            onBlur={() => setActive(null)}
          >
            <span className="donut-legend-dot" style={{ background: item.color }} />
            <span className="donut-legend-label">{item.label}</span>
            <span className="donut-legend-count">{formatNumber(item.count, 0)}</span>
            <span className="donut-legend-share">{formatNumber(item.share, 1)}%</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Predicted vs actual scatter                                                */
/* -------------------------------------------------------------------------- */
export function ScatterPlot({
  points = [],
  height = 330,
  xLabel = "Actual cycles left",
  yLabel = "Estimated cycles left",
}) {
  const [ref, width] = useElementWidth();
  const [hoverIndex, setHoverIndex] = useState(null);
  const margins = { top: 16, right: 20, bottom: 40, left: 52 };
  const plotWidth = Math.max(width - margins.left - margins.right, 10);
  const plotHeight = Math.max(height - margins.top - margins.bottom, 10);
  const domainMax = 150;
  const ticks = [0, 25, 50, 75, 100, 125, 150];
  const xAt = (value) => margins.left + (value / domainMax) * plotWidth;
  const yAt = (value) => margins.top + (1 - value / domainMax) * plotHeight;
  const positioned = points.map((point, index) => ({ ...point, index, px: xAt(point.actual_rul), py: yAt(point.predicted_rul) }));

  const handleMove = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const mx = event.clientX - rect.left;
    const my = event.clientY - rect.top;
    let nearest = null;
    let best = 18 * 18;
    positioned.forEach((point) => {
      const distance = (point.px - mx) ** 2 + (point.py - my) ** 2;
      if (distance < best) {
        best = distance;
        nearest = point.index;
      }
    });
    setHoverIndex(nearest);
  };

  const hovered = hoverIndex !== null ? positioned[hoverIndex] : null;

  return (
    <div className="scatter-shell" ref={ref}>
      <div className="scatter-legend">
        <span>
          <i style={{ background: CHART_COLORS.teal }} /> Inside likely range
        </span>
        <span>
          <i style={{ background: CHART_COLORS.orange }} /> Outside likely range
        </span>
        <span className="scatter-legend-ref">
          <i className="is-line" /> Perfect estimate
        </span>
      </div>
      {width > 0 && (
        <div className="chart-plot">
          <svg width={width} height={height} className="chart-svg" role="img" aria-label="Actual versus estimated cycles left for 100 held-out engines">
            {ticks.map((tick) => (
              <g key={tick}>
                <line x1={margins.left} x2={width - margins.right} y1={yAt(tick)} y2={yAt(tick)} stroke={CHART_COLORS.grid} />
                <line x1={xAt(tick)} x2={xAt(tick)} y1={margins.top} y2={margins.top + plotHeight} stroke={CHART_COLORS.grid} />
                <text x={margins.left - 10} y={yAt(tick) + 3.5} textAnchor="end" className="chart-tick">
                  {tick}
                </text>
                <text x={xAt(tick)} y={height - 22} textAnchor="middle" className="chart-tick">
                  {tick}
                </text>
              </g>
            ))}
            <line
              x1={xAt(0)}
              y1={yAt(0)}
              x2={xAt(domainMax)}
              y2={yAt(domainMax)}
              stroke={CHART_COLORS.slate}
              strokeDasharray="5 6"
              strokeWidth="1.4"
            />
            <text x={xAt(116)} y={yAt(122) - 9} className="scatter-ref-label" textAnchor="middle">
              perfect estimate
            </text>
            <rect
              x={margins.left}
              y={margins.top}
              width={plotWidth}
              height={plotHeight}
              fill="transparent"
              onPointerMove={handleMove}
              onPointerLeave={() => setHoverIndex(null)}
            />
            {positioned.map((point) => (
              <circle
                key={point.engine_id}
                cx={point.px}
                cy={point.py}
                r={hoverIndex === point.index ? 7 : 4.6}
                fill={point.covered_capped ? CHART_COLORS.teal : CHART_COLORS.orange}
                fillOpacity={hoverIndex === null || hoverIndex === point.index ? 0.88 : 0.28}
                stroke="#ffffff"
                strokeWidth="1.4"
                pointerEvents="none"
              />
            ))}
            <text x={margins.left + plotWidth / 2} y={height - 4} textAnchor="middle" className="scatter-axis-label">
              {xLabel}
            </text>
            <text
              x={15}
              y={margins.top + plotHeight / 2}
              textAnchor="middle"
              className="scatter-axis-label"
              transform={`rotate(-90 15 ${margins.top + plotHeight / 2})`}
            >
              {yLabel}
            </text>
          </svg>
          {hovered && (
            <div
              className="chart-tooltip scatter-tooltip"
              style={{ left: clamp(hovered.px, 112, Math.max(width - 112, 112)), top: 8 }}
            >
              <div className="chart-tooltip-title">{hovered.engine_id}</div>
              <div className="chart-tooltip-row">
                <span className="chart-tooltip-name">Actually had</span>
                <strong>{formatNumber(hovered.actual_rul, 0)} cycles</strong>
              </div>
              <div className="chart-tooltip-row">
                <span className="chart-tooltip-name">We estimated</span>
                <strong>{formatNumber(hovered.predicted_rul, 1)} cycles</strong>
              </div>
              <div className="chart-tooltip-row">
                <span className="chart-tooltip-name">Likely range</span>
                <strong>
                  {formatNumber(hovered.lower, 1)}–{formatNumber(hovered.upper, 1)}
                </strong>
              </div>
              <div className="chart-tooltip-row chart-tooltip-band">
                <span className="chart-tooltip-name">Difference</span>
                <strong>
                  {hovered.residual > 0 ? "+" : ""}
                  {formatNumber(hovered.residual, 1)} cycles
                </strong>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Diverging influence bars                                                   */
/* -------------------------------------------------------------------------- */
export function DivergingBars({ items = [], valueDigits = 1, suffix = " cycles", emptyLabel = "No influences available." }) {
  if (!items.length) return <p className="muted">{emptyLabel}</p>;
  const maxAbs = Math.max(...items.map((item) => Math.abs(Number(item.value || 0))), 0.01);
  return (
    <div className="diverging-bars">
      <div className="diverging-axis">
        <span>Pulls the estimate down</span>
        <span>Pushes it up</span>
      </div>
      {items.map((item) => {
        const value = Number(item.value || 0);
        const width = Math.max((Math.abs(value) / maxAbs) * 50, 1.2);
        const positive = value >= 0;
        return (
          <div className="diverging-row" key={item.key || item.label}>
            <div className="diverging-label">
              <span>{item.label}</span>
              {item.subLabel && <small>{item.subLabel}</small>}
            </div>
            <div className="diverging-track" aria-hidden="true">
              <span className="diverging-zero" />
              <span
                className={`diverging-bar ${positive ? "is-positive" : "is-negative"}`}
                style={positive ? { left: "50%", width: `${width}%` } : { right: "50%", width: `${width}%` }}
              />
            </div>
            <div className={`diverging-value ${positive ? "is-positive" : "is-negative"}`}>
              {value > 0 ? "+" : value < 0 ? "−" : ""}
              {Math.abs(value).toFixed(valueDigits)}
              {suffix}
            </div>
          </div>
        );
      })}
    </div>
  );
}
