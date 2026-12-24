import type { SubscriptionContract, SubscriptionInvoice } from "@/lib/api";
import { formatCurrency } from "@/lib/utils";

export const UNLIMITED_COURTS = 999;
/** Minúscula só na primeira letra, para não alterar o nome ArenaGo. */
export const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
export const courtsLabel = (n: number) => (n >= UNLIMITED_COURTS ? "Quadras ilimitadas" : `Até ${n} quadras`);
export const commissionLabel = (n: number) => (n > 0 ? `${n.toLocaleString("pt-BR")}% de comissão ArenaGo` : "Sem comissão ArenaGo");
export const commitmentLabel = (months: number) => (months > 0 ? `Fidelidade de ${months} meses` : "Sem fidelidade");
export const planOption = (p: { name: string; monthly_price: number; max_courts: number; commission_percentage: number }) =>
  `${p.name}: ${formatCurrency(p.monthly_price)}/mês, ${lower(courtsLabel(p.max_courts))}, ${lower(commissionLabel(p.commission_percentage))}`;
export const SUBSCRIPTION_STATUS: Record<string, string> = { ACTIVE: "Ativa", TRIAL: "Em teste", PAST_DUE: "Em atraso", CANCELLED: "Cancelada" };
export const CONTRACT_STATUS: Record<SubscriptionContract["status"], string> = { PENDING: "Aguardando aceite", ACTIVE: "Em vigor", ENDED: "Encerrado", DECLINED: "Recusado", SUPERSEDED: "Substituído" };
export const INVOICE_STATUS: Record<SubscriptionInvoice["status"], string> = { OPEN: "Em aberto", PAID: "Paga", REFUNDED: "Devolvida", WAIVED: "Dispensada", CANCELLED: "Cancelada" };
export const invoiceTone = (i: SubscriptionInvoice) => (i.overdue ? "danger" : i.status === "PAID" ? "success" : i.status === "OPEN" ? "warning" : "neutral") as "danger" | "success" | "warning" | "neutral";
/** Vencimento é data pura (AAAA-MM-DD): não passa por fuso. */
export const invoiceDate = (d: string) => d.split("-").reverse().join("/");
/** Datas de contrato são UTC real, ao contrário dos horários de reserva. */
export const contractDate = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR") : "");
