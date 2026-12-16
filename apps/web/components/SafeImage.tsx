"use client";

import React, { useEffect, useState } from "react";
import { ArenaGoMark } from "@/components/ArenaGoLogo";

const BROKEN_IMAGE_MARKERS = [
  "photo-1529900248673-982855519db1",
  "photo-1529900241928-1110e54911d9",
];

export function isKnownBrokenImageUrl(url?: string | null): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  return BROKEN_IMAGE_MARKERS.some((marker) => trimmed.includes(marker));
}

export interface SafeImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  placeholderClassName?: string;
  variant?: "venue" | "court" | "logo" | "banner";
  fallback?: React.ReactNode;
  fallbackTitle?: string;
  fallbackSubtitle?: string;
  compact?: boolean;
  onStatusChange?: (broken: boolean) => void;
}

/**
 * Renderiza imagem com tratamento resiliente para URLs ausentes ou indisponíveis (HTTP 404/erro de rede),
 * exibindo `fallback` customizado ou o placeholder institucional ArenaGo quando `variant` for informado.
 */
export function SafeImage({
  src,
  alt,
  className = "w-full h-full object-cover",
  placeholderClassName = "",
  variant,
  fallback,
  fallbackTitle,
  fallbackSubtitle,
  compact = false,
  onStatusChange,
}: SafeImageProps) {
  const cleanSrc = src?.trim() || "";
  const preKnownBroken = isKnownBrokenImageUrl(cleanSrc);
  const [hasError, setHasError] = useState<boolean>(!cleanSrc || preKnownBroken);

  useEffect(() => {
    const broken = !cleanSrc || isKnownBrokenImageUrl(cleanSrc);
    setHasError(broken);
    onStatusChange?.(broken && Boolean(cleanSrc));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cleanSrc]);

  if (variant === "banner") {
    if (!cleanSrc || hasError) {
      return (
        <div
          aria-hidden="true"
          className={`w-full h-full bg-gradient-to-br from-emerald-950/60 via-[#0F172A] to-slate-900 ${placeholderClassName}`}
        />
      );
    }
    return (
      <img
        src={cleanSrc}
        alt={alt}
        className={className}
        onLoad={() => {
          setHasError(false);
          onStatusChange?.(false);
        }}
        onError={() => {
          setHasError(true);
          onStatusChange?.(true);
        }}
      />
    );
  }

  if (!cleanSrc || hasError) {
    if (fallback !== undefined) {
      return <>{fallback}</>;
    }
    if (!variant) {
      return null;
    }
    if (variant === "logo") {
      return (
        <div
          className={`w-full h-full flex items-center justify-center bg-slate-900/95 border border-emerald-500/30 ${placeholderClassName}`}
          title={alt}
        >
          <ArenaGoMark size={compact ? 20 : 32} />
        </div>
      );
    }

    const subtitle =
      fallbackSubtitle ||
      (variant === "court" ? "Quadra Oficial" : "Arena Verificada");

    return (
      <div
        className={`w-full h-full flex flex-col items-center justify-center text-center relative overflow-hidden bg-gradient-to-br from-slate-900 via-emerald-950/75 to-slate-950 p-2 select-none ${placeholderClassName}`}
        role="img"
        aria-label={alt}
      >
        <div
          aria-hidden="true"
          className="absolute inset-0 opacity-15 pointer-events-none"
          style={{
            backgroundImage:
              "radial-gradient(circle at center, rgba(16,185,129,0.35) 1px, transparent 1px)",
            backgroundSize: "14px 14px",
          }}
        />
        <div className="relative z-10 flex flex-col items-center justify-center gap-1 max-w-full px-1">
          <ArenaGoMark size={compact ? 24 : 34} />
          {!compact && fallbackTitle && (
            <span className="text-[10px] font-black uppercase tracking-wider text-white/90 line-clamp-1">
              {fallbackTitle}
            </span>
          )}
          <span className="text-[8px] sm:text-[9px] font-bold uppercase tracking-widest text-emerald-400/90">
            {subtitle}
          </span>
        </div>
      </div>
    );
  }

  return (
    <img
      src={cleanSrc}
      alt={alt}
      className={className}
      onLoad={() => {
        setHasError(false);
        onStatusChange?.(false);
      }}
      onError={() => {
        setHasError(true);
        onStatusChange?.(true);
      }}
    />
  );
}

export default SafeImage;
