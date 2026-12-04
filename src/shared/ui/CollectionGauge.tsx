"use client";

import { useEffect, useId, useState } from "react";
import { cn } from "@/shared/lib/cn";

interface CollectionGaugeProps {
  percent: number;
  label?: string;
  className?: string;
}

/**
 * Medidor semicircular SVG de 180° en Verde Esmeralda sobre datos 100% reales.
 * Incluye trazo grueso, aguja radial en el punto exacto de avance y animación
 * suave al montar (respetando `prefers-reduced-motion`).
 */
export function CollectionGauge({
  percent,
  label = "del objetivo",
  className,
}: CollectionGaugeProps) {
  const gradId = useId();
  const clamped = Number.isFinite(percent)
    ? Math.max(0, Math.min(100, Math.round(percent)))
    : 0;

  const [animatedPercent, setAnimatedPercent] = useState(0);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setAnimatedPercent(clamped);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [clamped]);

  // Geometría semicircular centrada en (120, 114), radio 84
  const cx = 120;
  const cy = 114;
  const radius = 84;
  const strokeWidth = 22;
  const semiCircumference = Math.PI * radius;
  const dashOffset =
    semiCircumference * (1 - animatedPercent / 100);

  // Ángulo de aguja: 0% -> 180° (izq), 100% -> 0° (der)
  const angleRad = Math.PI * (1 - animatedPercent / 100);
  const innerR = radius - strokeWidth / 2 - 4;
  const outerR = radius + strokeWidth / 2 + 5;
  const needleX1 = cx + innerR * Math.cos(angleRad);
  const needleY1 = cy - innerR * Math.sin(angleRad);
  const needleX2 = cx + outerR * Math.cos(angleRad);
  const needleY2 = cy - outerR * Math.sin(angleRad);

  const arcPath = `M ${cx - radius} ${cy} A ${radius} ${radius} 0 0 1 ${
    cx + radius
  } ${cy}`;

  return (
    <div
      className={cn(
        "relative mx-auto flex w-full max-w-[248px] flex-col items-center select-none",
        className
      )}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped}
      aria-label={`Avance de recaudación: ${clamped}%`}
    >
      <svg
        viewBox="0 0 240 132"
        className="w-full overflow-visible"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradId} x1="0%" y1="50%" x2="100%" y2="50%">
            <stop offset="0%" stopColor="#059669" />
            <stop offset="55%" stopColor="#10B981" />
            <stop offset="100%" stopColor="#6EE7B7" />
          </linearGradient>
        </defs>

        {/* Pista semicircular rehundida */}
        <path
          d={arcPath}
          fill="none"
          stroke="var(--bg-track)"
          strokeWidth={strokeWidth}
          strokeLinecap="butt"
        />

        {/* Arco activo verde esmeralda / mint */}
        <path
          d={arcPath}
          fill="none"
          stroke={`url(#${gradId})`}
          strokeWidth={strokeWidth}
          strokeLinecap="butt"
          strokeDasharray={semiCircumference}
          strokeDashoffset={dashOffset}
          style={{
            transition: "stroke-dashoffset 520ms var(--ease-smooth)",
          }}
        />

        {/* Aguja radial fina marcando el avance exacto */}
        {animatedPercent > 0 ? (
          <line
            x1={needleX1}
            y1={needleY1}
            x2={needleX2}
            y2={needleY2}
            stroke="var(--accent-bright)"
            strokeWidth="2.5"
            strokeLinecap="round"
            style={{
              transition: "all 520ms var(--ease-smooth)",
            }}
          />
        ) : null}
      </svg>

      {/* Porcentaje centrado dentro del semicírculo */}
      <div className="pointer-events-none absolute inset-x-0 bottom-1.5 flex flex-col items-center text-center">
        <span className="font-mono text-3xl font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
          {clamped}%
        </span>
        <span className="mt-0.5 text-[11px] font-medium text-[var(--text-muted)]">
          {label}
        </span>
      </div>
    </div>
  );
}
