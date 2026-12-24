"use client";

import { useEffect, useState } from "react";
import { FileText } from "lucide-react";
import { Badge, EmptyState, Notice, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";

type Item = Awaited<ReturnType<typeof api.getFinancialAudit>>[number];

export function AuditLog() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api.getFinancialAudit().then(setItems).catch((e) => setError(e.message));
  }, []);
  if (error) return <Notice tone="danger">{error}</Notice>;
  if (!items) return <Skeleton className="h-72" />;
  return (
    <div className="card overflow-hidden">
      {!items.length ? <EmptyState icon={FileText} title="Nenhum evento financeiro registrado" /> : (
        <div className="overflow-x-auto">
          <table className="table-base">
            <thead><tr><th>Data</th><th>Evento</th><th>Situação</th><th>Reserva</th><th>Detalhe</th></tr></thead>
            <tbody>
              {items.map((e) => (
                <tr key={e.id}>
                  <td className="whitespace-nowrap tabular-nums">{new Date(/Z|[+-]\d\d:\d\d$/.test(e.created_at) ? e.created_at : `${e.created_at}Z`).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</td>
                  <td className="font-medium">{e.event_type.replace(/_/g, " ").toLowerCase()}</td>
                  <td><Badge tone={e.status === "FAILED" ? "danger" : e.status === "PENDING" ? "warning" : "neutral"}>{({ SUCCESS: "Concluído", FAILED: "Falhou", PENDING: "Pendente", IGNORED: "Ignorado" } as Record<string, string>)[e.status] || e.status}</Badge></td>
                  <td>{e.booking_id ? `AG-${e.booking_id.slice(0, 8).toUpperCase()}` : ""}</td>
                  <td className="muted max-w-md">{e.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
