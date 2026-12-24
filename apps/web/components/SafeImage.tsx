"use client";

import React, { useEffect, useState } from "react";
import { ImageOff } from "lucide-react";
import { ArenaGoMark } from "@/components/ArenaGoLogo";
import { cn } from "@/lib/utils";

const BROKEN_IMAGE_MARKERS = ["photo-1529900248673-982855519db1", "photo-1529900241928-1110e54911d9"];

export function isKnownBrokenImageUrl(url?: string | null): boolean {
  return Boolean(url && BROKEN_IMAGE_MARKERS.some((marker) => url.includes(marker)));
}

export interface SafeImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  placeholderClassName?: string;
  variant?: "venue" | "court" | "logo" | "banner";
  fallback?: React.ReactNode;
  compact?: boolean;
  eager?: boolean;
  onStatusChange?: (broken: boolean) => void;
}

/** Imagem com substituto neutro quando a URL falta ou falha. Nunca simula uma foto que a arena não enviou. */
export function SafeImage({ src, alt, className = "h-full w-full object-cover", placeholderClassName, variant, fallback, compact, eager, onStatusChange }: SafeImageProps) {
  const url = src?.trim() || "";
  const [broken, setBroken] = useState(!url || isKnownBrokenImageUrl(url));

  useEffect(() => {
    const isBroken = !url || isKnownBrokenImageUrl(url);
    setBroken(isBroken);
    onStatusChange?.(isBroken && Boolean(url));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  if (broken) {
    if (fallback !== undefined) return <>{fallback}</>;
    if (!variant) return null;
    return (
      <div
        role="img"
        aria-label={variant === "logo" ? alt : `${alt}: sem foto`}
        className={cn("flex h-full w-full flex-col items-center justify-center gap-2 bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400", placeholderClassName)}
      >
        {variant === "logo" ? <ArenaGoMark size={compact ? 20 : 32} /> : <ImageOff className={compact ? "h-4 w-4" : "h-6 w-6"} />}
        {!compact && variant !== "logo" && variant !== "banner" && <span className="text-xs">Sem foto</span>}
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt={alt}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      className={className}
      onError={() => {
        setBroken(true);
        onStatusChange?.(true);
      }}
    />
  );
}

export default SafeImage;
