import React from "react";
// A small decorative SVG; no images, timers, click handlers or network requests.
export default function CanaryEffect({ enabled = false, disabled = false }) {
  if (!enabled || disabled) return null;
  return (
    <div
      className="canary-layer"
      aria-hidden="true"
      data-testid="canary-effect"
    >
      <div className="canary-track">
        <svg
          className="canary-bird"
          width="62"
          height="52"
          viewBox="0 0 64 54"
          fill="none"
          focusable="false"
        >
          <ellipse
            cx="32"
            cy="49"
            rx="19"
            ry="2.5"
            fill="#241e1b"
            opacity=".12"
          />
          <g
            className="canary-leg canary-leg-left"
            stroke="#ba7331"
            strokeWidth="1.7"
            strokeLinecap="round"
          >
            <path d="M29 38v9m0 0h6m-6 0-3 2" />
          </g>
          <g
            className="canary-leg canary-leg-right"
            stroke="#ba7331"
            strokeWidth="1.7"
            strokeLinecap="round"
          >
            <path d="M39 37v10m0 0h6m-6 0-3 2" />
          </g>
          <g className="canary-body">
            <path
              d="M17 26 4 14l3 17 13 4"
              fill="#d6a41b"
              stroke="#b98a1d"
              strokeWidth="1"
            />
            <ellipse
              cx="31"
              cy="28"
              rx="19"
              ry="14"
              fill="#f5ce39"
              stroke="#c49a27"
              strokeWidth="1"
            />
            <ellipse cx="37" cy="31" rx="11" ry="10" fill="#ffe978" />
            <circle
              cx="47"
              cy="16"
              r="12"
              fill="#f8d94c"
              stroke="#c49a27"
              strokeWidth="1"
            />
            <path d="m57 15 7 3-7 4" fill="#df8f39" />
            <circle cx="51" cy="13" r="2.2" fill="#30261f" />
            <circle cx="51.6" cy="12.4" r=".7" fill="white" />
            <path
              d="M42 9q3-4 6-2"
              stroke="#ffe987"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <g className="canary-wing">
              <path
                d="M17 25q16-8 21 8-9 7-20-3"
                fill="#dfb52e"
                stroke="#bb9324"
                strokeWidth="1"
              />
              <path
                d="m21 27 10 5m-11-1 8 4"
                stroke="#f8dd68"
                strokeWidth="1.2"
                strokeLinecap="round"
              />
            </g>
          </g>
        </svg>
      </div>
    </div>
  );
}
