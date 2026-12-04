"use client";

import { useState, type ReactNode } from "react";

interface SafeImageProps {
  src: string | null | undefined;
  alt: string;
  className?: string;
  fallback: ReactNode;
}

/**
 * Renderiza imágenes (ej. Signed URLs de Storage) con fallback automático
 * si la URL está vacía, vence o falla al cargar, evitando íconos rotos.
 */
export function SafeImage({ src, alt, className, fallback }: SafeImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (!src || failedSrc === src) {
    return <>{fallback}</>;
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => setFailedSrc(src)}
      className={className}
    />
  );
}
