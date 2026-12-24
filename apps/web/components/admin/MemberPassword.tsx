"use client";

import { useState } from "react";
import { Notice } from "@/components/ui";
import { api } from "@/lib/api";

/** Gera uma senha temporária para o gestor. Ela aparece uma única vez. */
export function MemberPassword({ venueId, email }: { venueId: string; email: string }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const reset = async () => {
    setBusy(true);
    setError("");
    try {
      setPassword((await api.resetMemberPassword(venueId, email)).password);
      setConfirming(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível gerar a senha.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mb-6 space-y-3" aria-label="Senha do gestor atual">
      <p className="text-sm break-words">Gestor atual: <strong>{email}</strong></p>
      {error && <Notice tone="danger">{error}</Notice>}
      {password ? (
        <Notice tone="success">
          Senha temporária: <code className="select-all font-semibold">{password}</code><br />
          Anote agora, ela não aparece de novo. O gestor pode trocá-la no perfil.
        </Notice>
      ) : confirming ? (
        <div className="space-y-2">
          <p className="text-sm">A senha atual deixa de valer e o gestor sai de todos os aparelhos.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={reset}>{busy ? "Gerando..." : "Confirmar nova senha"}</button>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setConfirming(false)}>Cancelar</button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn btn-secondary" onClick={() => setConfirming(true)}>Gerar senha temporária</button>
      )}
    </section>
  );
}
