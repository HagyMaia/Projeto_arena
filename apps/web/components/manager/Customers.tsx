"use client";

import { useEffect, useState } from "react";
import { Users } from "lucide-react";
import { EmptyState, Notice, Skeleton } from "@/components/ui";
import { api, VenueCustomer } from "@/lib/api";
import { formatCurrency, wallDate } from "@/lib/utils";

export function Customers({ venueId }: { venueId: string }) {
  const [list, setList] = useState<VenueCustomer[] | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    setList(null);
    api.getVenueCustomers(venueId).then(setList).catch((e) => setError(e.message));
  }, [venueId]);
  if (error) return <Notice tone="danger">{error}</Notice>;
  if (!list) return <Skeleton className="h-72" />;
  const rows = list.filter((c) => [c.name, c.email, c.phone].join(" ").toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="space-y-4">
      <input type="search" aria-label="Buscar cliente" placeholder="Nome, e-mail ou telefone" className="field max-w-md" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="card overflow-hidden">
        {!rows.length ? <EmptyState icon={Users} title="Nenhum cliente encontrado" text="Clientes aparecem aqui depois da primeira reserva confirmada." /> : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead><tr><th>Cliente</th><th>Contato</th><th>Origem</th><th>Última reserva</th><th className="text-right">Reservas</th><th className="text-right">Total pago</th></tr></thead>
              <tbody>{rows.map((c) => <tr key={c.id}><td className="font-semibold">{c.name}</td><td>{c.phone || c.email || "Não informado"}</td><td>{c.origin === "COUNTER" ? "Balcão" : "Online"}</td><td className="tabular-nums">{wallDate(c.last_booking)}</td><td className="text-right tabular-nums">{c.bookings_count}</td><td className="text-right tabular-nums">{formatCurrency(c.paid_total)}</td></tr>)}</tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
