import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatCurrency(amount: number | string | null | undefined): string {
  if (amount === null || amount === undefined || amount === "") return "R$ 0,00";
  const num = typeof amount === "string" ? parseFloat(amount) : amount;
  if (isNaN(num)) return "R$ 0,00";
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(num);
}

export const STANDARD_SPORT_OPTIONS = [
  { value: "FOOTBALL", label: "Futebol", icon: "⚽" },
  { value: "SAND_VOLLEYBALL", label: "Vôlei de Areia", icon: "🏐" },
  { value: "FOOTVOLLEY", label: "Futevôlei", icon: "🏖️" },
] as const;

export type StandardSportType = (typeof STANDARD_SPORT_OPTIONS)[number]["value"];

/**
 * Tradução padronizada e amigável para modalidades esportivas (Enum -> Label).
 */
export function translateSportType(sport?: string | null): string {
  if (!sport) return "Multiesporte";
  const normalized = sport.trim().toUpperCase().replace(/\s+/g, "_");
  const map: Record<string, string> = {
    FOOTBALL: "Futebol",
    FOOTBALL_SOCIETY: "Futebol Society",
    SOCIETY: "Futebol Society",
    FUTSAL: "Futsal",
    SAND_VOLLEYBALL: "Vôlei de Areia",
    BEACH_VOLLEY: "Vôlei de Areia",
    VOLLEYBALL: "Vôlei de Areia",
    VOLEI: "Vôlei",
    VOLEI_DE_AREIA: "Vôlei de Areia",
    FOOTVOLLEY: "Futevôlei",
    FUTEVOLEI: "Futevôlei",
    FUTEBOLEI: "Futevôlei",
    BEACH_TENNIS: "Beach Tennis",
    BEACH_TENNIS_E_VOLEI: "Beach Tennis e Vôlei",
    PADEL: "Padel",
    TENNIS: "Tênis",
    TENIS: "Tênis",
    PICKLEBALL: "Pickleball",
    BASQUETE: "Basquete",
    BASKETBALL: "Basquete",
    HANDBALL: "Handebol",
    AREIA: "Esportes de Areia",
  };
  return (
    map[normalized] ||
    sport
      .replace(/_/g, " ")
      .replace(/(^|\s)([a-zA-ZÀ-ÿ])/g, (_, sep, ch) => `${sep}${ch.toUpperCase()}`)
  );
}

/**
 * Tradução padronizada para tipos de piso/superfície da quadra.
 */
export function translateSurface(surface?: string | null): string {
  if (!surface) return "Convencional";
  const normalized = surface.trim().toUpperCase().replace(/\s+/g, "_");
  const map: Record<string, string> = {
    SAND: "Areia",
    GRASS: "Grama Natural",
    SYNTHETIC: "Grama Sintética",
    SYNTHETIC_GRASS: "Grama Sintética",
    HARD: "Piso Rápido / Acrílico",
    ACRYLIC: "Piso Acrílico",
    WOOD: "Madeira / Parquet",
    PARQUET: "Madeira / Parquet",
    PARQUET_WOOD: "Madeira / Parquet",
    CLAY: "Saibro",
    CONCRETE: "Concreto",
    VINYL: "Piso Asfáltico / Resina",
  };
  return map[normalized] || surface.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Tradução padronizada para status operacionais e de reserva.
 */
export function translateStatus(status?: string | null): string {
  if (!status) return "Indefinido";
  const normalized = status.trim().toUpperCase();
  const map: Record<string, string> = {
    AVAILABLE: "Livre",
    BOOKED: "Reservado",
    BLOCKED: "Bloqueado",
    MAINTENANCE: "Manutenção",
    PENDING_APPROVAL: "Aguardando Aprovação",
    DRAFT: "Rascunho",
    ACTIVE: "Ativa",
    SUSPENDED: "Suspensa",
    ARCHIVED: "Arquivada",
    APPROVED: "Aprovada",
    REJECTED: "Rejeitada",
    ONLINE_SINGLE: "Reserva Online (App)",
    OFFLINE_MANUAL: "Balcão / Offline",
    RECURRING_MONTHLY: "Mensalista",
  };
  return map[normalized] || status;
}

export function formatDate(dateStr: string): string {
  try {
    const d = new Date(dateStr);
    return d.toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return dateStr;
  }
}

export const OFFICIAL_SUPPORT_PHONE_RAW = "+55 92 98492-3316";
export const OFFICIAL_SUPPORT_PHONE_CLEAN = "5592984923316";
export const OFFICIAL_SUPPORT_MESSAGE = "Olá, preciso de ajuda com o ArenaGo.";

/**
 * Normaliza um número de telefone para o padrão do WhatsApp (wa.me):
 * Remove caracteres não numéricos e garante o DDI 55 sem duplicidades (ex: 5555...).
 */
export function cleanPhoneForWhatsApp(phone?: string): string {
  if (!phone) return OFFICIAL_SUPPORT_PHONE_CLEAN;
  let cleaned = phone.replace(/\D/g, "");
  if (!cleaned) return OFFICIAL_SUPPORT_PHONE_CLEAN;

  // Se o número tiver 10 ou 11 dígitos (DDD + número brasileiro), adiciona DDI 55
  if (cleaned.length === 10 || cleaned.length === 11) {
    cleaned = `55${cleaned}`;
  }

  // Previne duplicação acidental de 55 (ex.: 555592984923316)
  if (cleaned.startsWith("5555") && cleaned.length > 13) {
    cleaned = cleaned.slice(2);
  }

  return cleaned;
}

/**
 * Gera o link direto wa.me com número higienizado e mensagem codificada.
 */
export function formatWhatsAppUrl(phone?: string, message?: string): string {
  const number = cleanPhoneForWhatsApp(phone || OFFICIAL_SUPPORT_PHONE_CLEAN);
  const text = message !== undefined ? message : OFFICIAL_SUPPORT_MESSAGE;
  if (!text) {
    return `https://wa.me/${number}`;
  }
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}

/**
 * Retorna o link oficial da Central de Atendimento da plataforma ArenaGo.
 * wa.me/5592984923316?text=Ol%C3%A1%2C%20preciso%20de%20ajuda%20com%20o%20ArenaGo.
 */
export function getOfficialSupportWhatsAppUrl(customMessage?: string): string {
  return formatWhatsAppUrl(OFFICIAL_SUPPORT_PHONE_CLEAN, customMessage !== undefined ? customMessage : OFFICIAL_SUPPORT_MESSAGE);
}


