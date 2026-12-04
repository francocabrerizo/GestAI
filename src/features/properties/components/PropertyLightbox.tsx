"use client";

import { useEffect } from "react";
import { ChevronLeft, ChevronRight, Star, X } from "lucide-react";
import { cn } from "@/shared/lib/cn";
import { SafeImage } from "@/shared/ui";
import type { PropertyMediaItem } from "../domain";

interface PropertyLightboxProps {
  images: PropertyMediaItem[];
  activeIndex: number | null;
  propertyTitle: string;
  canWrite: boolean;
  onClose: () => void;
  onNavigate: (nextIndex: number) => void;
  onSetCover?: (mediaId: string) => void;
}

export function PropertyLightbox({
  images,
  activeIndex,
  propertyTitle,
  canWrite,
  onClose,
  onNavigate,
  onSetCover,
}: PropertyLightboxProps) {
  const isOpen =
    activeIndex !== null &&
    images.length > 0 &&
    activeIndex >= 0 &&
    activeIndex < images.length;

  useEffect(() => {
    if (!isOpen || activeIndex === null) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        onClose();
        return;
      }

      if (images.length <= 1) return;

      if (event.key === "ArrowRight") {
        event.preventDefault();
        onNavigate((activeIndex! + 1) % images.length);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        onNavigate((activeIndex! - 1 + images.length) % images.length);
      }
    }

    // Fase de captura para cerrar únicamente el Lightbox antes que cualquier modal o panel.
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      document.body.style.overflow = prevOverflow || "";
    };
  }, [isOpen, activeIndex, images.length, onClose, onNavigate]);

  if (!isOpen || activeIndex === null) return null;

  const current = images[activeIndex];
  const hasMultiple = images.length > 1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Galería de fotos de ${propertyTitle}`}
      className="fixed inset-0 z-[70] flex flex-col bg-black/92 backdrop-blur-md"
    >
      {/* Barra superior del lightbox */}
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <span className="rounded-full bg-white/10 px-3 py-1 font-mono text-xs font-semibold tabular-nums text-white">
            {activeIndex + 1} / {images.length}
          </span>
          <p className="truncate text-sm font-medium text-zinc-200">
            {propertyTitle}
          </p>
          {current.isCover ? (
            <span className="hidden items-center gap-1 rounded-full bg-emerald-400/20 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300 sm:inline-flex">
              <Star className="h-3 w-3 fill-current" />
              Portada
            </span>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {canWrite && !current.isCover && onSetCover ? (
            <button
              type="button"
              onClick={() => onSetCover(current.id)}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-400/15 px-3.5 text-xs font-semibold text-emerald-200 transition-all duration-150 hover:bg-emerald-400/25 active:scale-[0.97]"
            >
              <Star className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Usar como portada</span>
              <span className="sm:hidden">Portada</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar galería"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-white/10 text-white transition-all duration-150 hover:bg-white/20 active:scale-[0.95]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Área principal de imagen */}
      <div
        onClick={onClose}
        className="relative flex min-h-0 flex-1 items-center justify-center p-4 sm:p-10"
      >
        {hasMultiple ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onNavigate((activeIndex - 1 + images.length) % images.length);
            }}
            aria-label="Foto anterior"
            className="absolute left-3 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-black/60 text-white backdrop-blur-sm transition-all duration-150 hover:bg-black/80 active:scale-[0.94] sm:left-6"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        ) : null}

        <div
          onClick={(e) => e.stopPropagation()}
          className="relative flex max-h-full max-w-5xl items-center justify-center"
        >
          <SafeImage
            src={current.signedUrl}
            alt={`Foto ${activeIndex + 1} de ${propertyTitle}`}
            className="max-h-[72dvh] w-auto max-w-full rounded-2xl object-contain shadow-2xl"
            fallback={
              <div className="flex h-64 w-80 items-center justify-center rounded-2xl border border-white/10 bg-zinc-900 text-xs text-zinc-400">
                No se pudo cargar la imagen
              </div>
            }
          />
        </div>

        {hasMultiple ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onNavigate((activeIndex + 1) % images.length);
            }}
            aria-label="Foto siguiente"
            className="absolute right-3 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-black/60 text-white backdrop-blur-sm transition-all duration-150 hover:bg-black/80 active:scale-[0.94] sm:right-6"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        ) : null}
      </div>

      {/* Miniaturas inferiores */}
      {hasMultiple ? (
        <div className="flex shrink-0 items-center justify-center gap-2 overflow-x-auto border-t border-white/10 px-4 py-3">
          {images.map((img, idx) => (
            <button
              key={img.id}
              type="button"
              onClick={() => onNavigate(idx)}
              aria-label={`Ver foto ${idx + 1}`}
              className={cn(
                "relative h-12 w-16 shrink-0 overflow-hidden rounded-xl border transition-all duration-150",
                idx === activeIndex
                  ? "scale-105 border-emerald-400 ring-2 ring-emerald-400/40"
                  : "border-white/15 opacity-60 hover:opacity-100"
              )}
            >
              <SafeImage
                src={img.signedUrl}
                alt={`Miniatura ${idx + 1}`}
                className="h-full w-full object-cover"
                fallback={
                  <div className="h-full w-full bg-zinc-800" />
                }
              />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
