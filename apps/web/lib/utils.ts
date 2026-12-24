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
  { value: "FOOTBALL", label: "Futebol" },
  { value: "SAND_VOLLEYBALL", label: "Vôlei de Areia" },
  { value: "FOOTVOLLEY", label: "Futevôlei" },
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
    ONLINE_SINGLE: "Online",
    OFFLINE_MANUAL: "Balcão",
    RECURRING_MONTHLY: "Mensalista",
    MONTHLY_RECURRING: "Recorrente",
    BALCAO_SINGLE: "Balcão",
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

/**
 * Horários de reserva são gravados no relógio da arena com rótulo UTC ("19:00" vira 19:00Z).
 * Estas funções sempre formatam em UTC para exibir a hora local da arena em qualquer aparelho.
 */
const wall = (iso: string, opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", ...opts }).format(new Date(/Z|[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`));

export const wallTime = (iso: string) => wall(iso, { hour: "2-digit", minute: "2-digit" });
export const wallDate = (iso: string) => wall(iso, { day: "2-digit", month: "2-digit", year: "numeric" });
export const wallDateLong = (iso: string) => wall(iso, { weekday: "long", day: "numeric", month: "long" });
export const wallRange = (start: string, end: string) => `${wallTime(start)} às ${wallTime(end)}`;

/** Data de hoje (AAAA-MM-DD) no fuso informado. */
export function todayIn(timeZone?: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  } catch {
    return new Intl.DateTimeFormat("en-CA").format(new Date());
  }
}

export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function paymentMethodLabel(method?: string | null): string {
  const map: Record<string, string> = { PIX: "Pix", CREDIT_CARD: "Cartão de crédito", DEBIT_CARD: "Cartão de débito", CASH_AT_VENUE: "Na arena", PIX_AT_VENUE: "Pix na arena", CARD_AT_VENUE: "Cartão na arena", CASH: "Dinheiro" };
  return map[(method || "").toUpperCase()] || method || "Não informado";
}

/** Situação única para exibição, combinando reserva e pagamento. */
export function bookingState(status: string, payment: string): { label: string; tone: "success" | "warning" | "danger" | "neutral" } {
  if (payment === "REFUNDED") return { label: "Reembolsada", tone: "neutral" };
  if (status === "CANCELLED" && payment === "PAID") return { label: "Cancelada, reembolso em análise", tone: "warning" };
  if (status === "CANCELLED") return { label: "Cancelada", tone: "danger" };
  if (status === "EXPIRED" || payment === "EXPIRED") return { label: "Expirada", tone: "neutral" };
  if (status === "PENDING") return { label: "Aguardando pagamento", tone: "warning" };
  if (status === "COMPLETED") return { label: "Concluída", tone: "neutral" };
  return payment === "PAID" ? { label: "Confirmada e paga", tone: "success" } : { label: "Confirmada, a pagar", tone: "warning" };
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



/** Baixa um CSV compatível com Excel pt-BR. Neutraliza células que seriam lidas como fórmula. */
export function downloadCsv(filename: string, rows: (string | number)[][]) {
  const cell = (v: string | number) => {
    const text = typeof v === "number" ? v.toLocaleString("pt-BR", { useGrouping: false, maximumFractionDigits: 2 }) : /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const url = URL.createObjectURL(new Blob(["\ufeff" + rows.map((r) => r.map(cell).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
