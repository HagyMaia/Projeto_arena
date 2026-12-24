import { bookingState, formatCurrency, paymentMethodLabel, translateSportType, wallDate, wallRange } from "@/lib/utils";
import { Badge } from "@/components/ui";
import { ArenaGoLogo } from "@/components/ArenaGoLogo";

export interface VoucherData {
  id: string;
  venue: string;
  court: string;
  address?: string;
  sport?: string | null;
  start: string;
  end: string;
  amount: number;
  method?: string | null;
  status: string;
  paymentStatus: string;
}

/** Voucher e recibo da reserva. Só deve ser exibido depois da confirmação pelo servidor. */
export function Voucher({ data }: { data: VoucherData }) {
  const state = bookingState(data.status, data.paymentStatus);
  const rows: [string, string][] = [
    ["Arena", data.venue],
    ["Quadra", data.court],
    ["Modalidade", data.sport ? translateSportType(data.sport) : ""],
    ["Data", wallDate(data.start)],
    ["Horário", wallRange(data.start, data.end)],
    ["Endereço", data.address || ""],
    ["Pagamento", paymentMethodLabel(data.method)],
    ["Valor", formatCurrency(data.amount)],
  ];
  return (
    <div className="print-area overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700">
      <div className="flex items-center justify-between gap-3 bg-slate-50 p-4 dark:bg-slate-850">
        <ArenaGoLogo size="xs" />
        <Badge tone={state.tone}>{state.label}</Badge>
      </div>
      <div className="border-b border-dashed border-slate-300 p-5 text-center dark:border-slate-700">
        <p className="muted text-sm">Código da reserva</p>
        <p className="mt-1 text-2xl font-extrabold tracking-wide tabular-nums">AG-{data.id.slice(0, 8).toUpperCase()}</p>
      </div>
      <dl className="space-y-2.5 p-5 text-sm">
        {rows.filter(([, v]) => v).map(([k, v]) => (
          <div key={k} className="flex justify-between gap-6">
            <dt className="muted shrink-0">{k}</dt>
            <dd className="text-right font-medium">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
