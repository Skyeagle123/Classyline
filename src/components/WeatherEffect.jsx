import React from "react";
export default function WeatherEffect({ weather = "none", disabled = false }) {
  if (disabled || !["snow", "rain"].includes(weather)) return null;
  return (
    <div
      className={`weather-effect weather-${weather}`}
      aria-hidden="true"
      data-testid="weather-effect"
    >
      {Array.from({ length: weather === "snow" ? 22 : 28 }, (_, i) => (
        <span
          key={i}
          style={{
            "--x": `${(i * 37 + 11) % 100}%`,
            "--delay": `${-(i * 1.7) % 17}s`,
            "--duration": `${weather === "snow" ? 10 + (i % 7) : 0.9 + (i % 5) * 0.15}s`,
            "--size": `${3 + (i % 4) * 2}px`,
          }}
        />
      ))}
    </div>
  );
}
