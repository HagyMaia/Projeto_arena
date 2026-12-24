import type { Metadata } from "next";
import { getOfficialSupportWhatsAppUrl } from "@/lib/utils";

export const metadata: Metadata = { title: "Termos de uso", robots: { index: false } };

// Minuta em docs/juridico. Só publicar o texto depois da aprovação do proprietário.
export default function Page() {
  return (
    <div className="container-page max-w-3xl py-14">
      <h1 className="text-3xl font-extrabold tracking-tight">Termos de uso</h1>
      <p className="muted mt-4">Os termos de uso do ArenaGo estão em revisão jurídica e serão publicados aqui após a aprovação.</p>
      <a href={getOfficialSupportWhatsAppUrl("Olá, tenho uma dúvida sobre: Termos de uso.")} target="_blank" rel="noopener noreferrer" className="btn-secondary mt-6">Tirar dúvidas com o suporte</a>
    </div>
  );
}
