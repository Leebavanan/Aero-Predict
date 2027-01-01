import { useId } from "react";

export default function BrandMark({ size = 40, className = "" }) {
  const rawId = useId();
  const id = `brand-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 40 40"
      role="img"
      aria-label="AeroPredict AI"
    >
      <defs>
        <linearGradient id={`${id}-bg`} x1="4" y1="2" x2="36" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#5cb5ff" />
          <stop offset="0.5" stopColor="#1f7df3" />
          <stop offset="1" stopColor="#0a56d6" />
        </linearGradient>
        <radialGradient id={`${id}-shine`} cx="0.25" cy="0.12" r="0.8">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.55" />
          <stop offset="0.55" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-rim`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.9" />
          <stop offset="0.55" stopColor="#ffffff" stopOpacity="0.12" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="38" height="38" rx="12" fill={`url(#${id}-bg)`} />
      <rect x="1" y="1" width="38" height="38" rx="12" fill={`url(#${id}-shine)`} />
      <rect x="1.6" y="1.6" width="36.8" height="36.8" rx="11.4" fill="none" stroke={`url(#${id}-rim)`} strokeWidth="1.2" />
      <circle cx="20" cy="20" r="12.6" fill="none" stroke="#ffffff" strokeOpacity="0.28" strokeWidth="1" />
      <g transform="translate(20 20)">
        {[0, 90, 180, 270].map((angle) => (
          <path
            key={angle}
            d="M 0 -2.9 C 2.2 -5.9 6.4 -8.6 10.6 -6.6 C 9.7 -3.1 5.5 -1.1 1.2 -1.2 Z"
            fill="#ffffff"
            fillOpacity="0.96"
            transform={`rotate(${angle})`}
          />
        ))}
        <circle r="2.5" fill="#ffffff" />
        <circle r="1" fill="#1f7df3" />
      </g>
    </svg>
  );
}
