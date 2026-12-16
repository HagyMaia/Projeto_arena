"use client";

import React from "react";
import Link from "next/link";

export interface ArenaGoLogoProps {
  /**
   * Variante de exibição da logo:
   * - "full": Ícone + texto "ArenaGo" + subtítulo/badge opcionais
   * - "mark": Apenas o símbolo gráfico (ícone do estádio/AG)
   * - "wordmark": Apenas a tipografia estilizada "ArenaGo"
   */
  variant?: "full" | "mark" | "wordmark";
  /**
   * Tamanho proporcional do elemento:
   * - "xs": 24px de altura
   * - "sm": 32px de altura
   * - "md": 40px de altura (padrão de headers)
   * - "lg": 48px de altura
   * - "xl": 64px de altura (telas de boas-vindas e login)
   */
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  /**
   * Tema de contraste da superfície onde o logo é renderizado:
   * - "auto": Adapta automaticamente conforme classes dark/light (fundo claro no light, escuro no dark)
   * - "dark": Para fundos escuros (texto branco / esmeralda brilhante)
   * - "light": Para fundos claros (texto azul-marinho #0F172A / esmeralda)
   */
  theme?: "auto" | "light" | "dark";
  /**
   * Tag/badge descritiva complementar (ex: "Admin", "Gestão", "Atleta", "v1.0")
   */
  badge?: string;
  /**
   * Se exibe o slogan institucional abaixo da marca
   */
  subtitle?: boolean | string;
  /**
   * Alias opcional para subtítulo (compatibilidade)
   */
  showSubtitle?: boolean;
  /**
   * Se informado, envolve o logo com tag <Link> para a rota informada
   */
  href?: string;
  /**
   * Classes CSS personalizadas adicionais
   */
  className?: string;
}

const SIZE_CONFIGS = {
  xs: { iconSize: 24, iconClass: "w-6 h-6", fontSize: "text-base", badgeSize: "text-[9px] px-1 py-0.5", subSize: "text-[9px]" },
  sm: { iconSize: 32, iconClass: "w-8 h-8", fontSize: "text-lg", badgeSize: "text-[9px] px-1.5 py-0.5", subSize: "text-[10px]" },
  md: { iconSize: 40, iconClass: "w-8 h-8 sm:w-10 sm:h-10", fontSize: "text-lg sm:text-xl", badgeSize: "text-[9px] sm:text-[10px] px-1.5 sm:px-2 py-0.5", subSize: "text-[11px]" },
  lg: { iconSize: 48, iconClass: "w-10 h-10 sm:w-12 sm:h-12", fontSize: "text-2xl", badgeSize: "text-[11px] px-2 py-0.5", subSize: "text-xs" },
  xl: { iconSize: 60, iconClass: "w-14 h-14 sm:w-[60px] sm:h-[60px]", fontSize: "text-3xl", badgeSize: "text-xs px-2.5 py-1", subSize: "text-xs sm:text-sm" },
};

/**
 * Ícone Vetorial Oficial ArenaGo
 * Simboliza um complexo esportivo / arena arquitetônica integrada
 * com o dinamismo vetorial de "Go" (movimento, linhas de quadra e esportes).
 * Cores oficiais da marca: Verde-esmeralda (#059669 / #10B981), Azul-marinho (#0F172A) e Branco (#FFFFFF).
 */
export function ArenaGoMark({ size = 40, className = "" }: { size?: number; className?: string }) {
  const radius = Math.round(size * 0.28);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 transition-transform ${className}`}
      aria-label="ArenaGo Símbolo"
    >
      <defs>
        {/* Gradiente Oficial: Esmeralda Profundo -> Esmeralda Vibrante */}
        <linearGradient id="arenago-emerald-grad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#059669" />
          <stop offset="100%" stopColor="#10B981" />
        </linearGradient>

        {/* Gradiente Esportivo Esmeralda / Menta */}
        <linearGradient id="arenago-sport-grad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#10B981" />
          <stop offset="100%" stopColor="#34D399" />
        </linearGradient>

        {/* Gradiente de fundo do escudo */}
        <linearGradient id="arenago-base-grad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#0F172A" />
          <stop offset="100%" stopColor="#1E293B" />
        </linearGradient>

        {/* Sombra suave interna do escudo */}
        <filter id="arenago-glow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="2" stdDeviation="2" floodColor="#059669" floodOpacity="0.3" />
        </filter>
      </defs>

      {/* Escudo / Base Esportiva com bordas curvadas de precisão */}
      <rect
        x="2"
        y="2"
        width="44"
        height="44"
        rx={radius}
        fill="url(#arenago-base-grad)"
        stroke="#059669"
        strokeWidth="1.5"
        strokeOpacity="0.6"
      />

      {/* Arco Superior da Arena / Estádio (Curvatura arquitetônica de teto de complexo esportivo) */}
      <path
        d="M10 24C10 16.268 16.268 10 24 10C31.732 10 38 16.268 38 24"
        stroke="url(#arenago-emerald-grad)"
        strokeWidth="2.5"
        strokeLinecap="round"
      />

      {/* Linhas de Quadra Interna e Linha Central Esportiva */}
      <circle cx="24" cy="24" r="5" stroke="#10B981" strokeWidth="1.5" strokeOpacity="0.4" />
      <path d="M12 24H36" stroke="#10B981" strokeWidth="1.2" strokeOpacity="0.3" strokeDasharray="2 2" />

      {/* Monograma 'A' estilizado como arena e pilar esportivo */}
      <path
        d="M17 35L24 17L31 35"
        stroke="#FFFFFF"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M19.5 29.5H28.5"
        stroke="url(#arenago-emerald-grad)"
        strokeWidth="2.5"
        strokeLinecap="round"
      />

      {/* Símbolo dinâmico 'Go': seta / acelerador esportivo em direção ao futuro e ao gol */}
      <path
        d="M26 22L33 22L30 25"
        stroke="#10B981"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="33" cy="22" r="1.5" fill="#10B981" />
    </svg>
  );
}

export function ArenaGoLogo({
  variant = "full",
  size = "md",
  theme = "auto",
  badge,
  subtitle,
  showSubtitle,
  href,
  className = "",
}: ArenaGoLogoProps) {
  const config = SIZE_CONFIGS[size] || SIZE_CONFIGS.md;

  // Determinar cores da tipografia conforme a superfície/tema de contraste
  let arenaTextColor = "text-[#0F172A] dark:text-white";
  let goTextClasses = "text-sports-gradient";
  let subtitleColor = "text-slate-500 dark:text-slate-400";
  let badgeClasses = "bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/80";

  if (theme === "dark") {
    // Superfície escura (#0F172A): texto principal branco e "Go" em verde esmeralda luminoso
    arenaTextColor = "text-white";
    goTextClasses = "bg-gradient-to-br from-emerald-400 via-emerald-300 to-teal-300 bg-clip-text text-transparent inline-block";
    subtitleColor = "text-slate-300";
    badgeClasses = "bg-emerald-950/80 text-emerald-300 border border-emerald-800";
  } else if (theme === "light") {
    // Superfície clara: texto principal azul-marinho e "Go" em esmeralda escuro
    arenaTextColor = "text-[#0F172A]";
    goTextClasses = "bg-gradient-to-br from-emerald-700 via-emerald-600 to-emerald-500 bg-clip-text text-transparent inline-block";
    subtitleColor = "text-slate-600";
    badgeClasses = "bg-emerald-100 text-emerald-800 border border-emerald-200";
  }

  const shouldShowSubtitle = Boolean(subtitle) && showSubtitle !== false;
  const defaultSubtitleText = typeof subtitle === "string" ? subtitle : "Sua próxima partida a um clique.";

  const content = (
    <div className={`inline-flex items-center gap-2 sm:gap-2.5 group select-none shrink-0 min-w-0 ${className}`}>
      {/* Símbolo da Marca */}
      {variant !== "wordmark" && (
        <div className="relative group-hover:scale-105 transition-transform duration-200 shrink-0">
          <ArenaGoMark size={config.iconSize} className={config.iconClass} />
        </div>
      )}

      {/* Wordmark Tipográfico & Metadados */}
      {variant !== "mark" && (
        <div className="flex flex-col justify-center min-w-0">
          <div className="flex items-center gap-1.5 sm:gap-2 leading-none whitespace-nowrap">
            <span className={`font-black ${config.fontSize} tracking-tight ${arenaTextColor} transition-colors whitespace-nowrap`}>
              Arena<span className={`${goTextClasses} ml-[0.5px]`}>Go</span>
            </span>

            {badge && (
              <span
                className={`font-extrabold uppercase tracking-wider rounded-md ${config.badgeSize} ${badgeClasses} shadow-xs shrink-0`}
              >
                {badge}
              </span>
            )}
          </div>

          {shouldShowSubtitle && (
            <p className={`${config.subSize} font-medium ${subtitleColor} mt-1 leading-tight hidden sm:block truncate`}>
              {defaultSubtitleText}
            </p>
          )}
        </div>
      )}
    </div>
  );

  if (href) {
    return (
      <Link href={href} className="inline-flex items-center shrink-0 focus:outline-hidden" title="ArenaGo">
        {content}
      </Link>
    );
  }

  return content;
}

export default ArenaGoLogo;
