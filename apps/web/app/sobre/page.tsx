import type { Metadata } from "next";
import Link from "next/link";
import { BarChart3, CalendarRange, Clock, CreditCard, ShieldCheck, Users } from "lucide-react";
import { PublicPlans } from "@/components/PublicPlans";
import { getOfficialSupportWhatsAppUrl } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Gestão e reservas para arenas",
  description: "Agenda, reservas online, mensalistas, equipe e recebimentos para arenas esportivas.",
};

const FEATURES = [
  { icon: CalendarRange, title: "Agenda por quadra", text: "Visão diária e semanal, com reservas online, de balcão e bloqueios na mesma grade." },
  { icon: Clock, title: "Horários e preços", text: "Defina funcionamento por dia da semana, valor por hora e desconto de cada quadra." },
  { icon: Users, title: "Clientes e recorrentes", text: "Registre turmas fixas por várias semanas e consulte o histórico de cada cliente." },
  { icon: CreditCard, title: "Pix pelo Mercado Pago", text: "Conecte a conta da própria arena. A reserva é confirmada quando o pagamento é aprovado." },
  { icon: BarChart3, title: "Indicadores e relatórios", text: "Acompanhe faturamento e ocupação por período e exporte em CSV ou PDF." },
  { icon: ShieldCheck, title: "Equipe com permissões", text: "Gestores administram tudo. Funcionários acessam apenas a operação do dia." },
];

const STEPS = [
  ["Envie os dados da arena", "Preencha o cadastro com endereço, modalidades e quadras."],
  ["Aguarde a análise", "Nossa equipe confere as informações e libera seu acesso ao painel."],
  ["Configure e publique", "Ajuste fotos, horários e preços e publique quando estiver tudo certo."],
];

export default function SobrePage() {
  return (
    <>
      <section className="bg-emerald-900 text-white">
        <div className="container-page py-14 sm:py-20">
          <h1 className="max-w-3xl text-3xl font-extrabold tracking-tight sm:text-5xl">Sua arena organizada, da reserva ao recebimento</h1>
          <p className="mt-4 max-w-2xl text-emerald-100 sm:text-lg">O ArenaGo mostra seus horários livres para atletas e reúne a operação da arena em um único painel.</p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link href="/cadastrar-arena" className="btn bg-white text-emerald-900 hover:bg-emerald-50">Cadastrar arena</Link>
            <a href={getOfficialSupportWhatsAppUrl("Olá, quero conhecer o ArenaGo para a minha arena.")} target="_blank" rel="noopener noreferrer" className="btn border border-emerald-600 text-white hover:bg-emerald-800">Falar com a equipe</a>
          </div>
        </div>
      </section>

      <section className="container-page py-14">
        <h2 className="text-2xl font-bold tracking-tight">O que você administra no painel</h2>
        <div className="mt-8 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <div key={title}>
              <Icon className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
              <h3 className="mt-3 font-semibold">{title}</h3>
              <p className="muted mt-1 text-sm leading-relaxed">{text}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="planos" className="scroll-mt-20 border-y border-slate-200 bg-white py-14 dark:border-slate-800 dark:bg-slate-900">
        <div className="container-page">
          <h2 className="text-2xl font-bold tracking-tight">Planos</h2>
          <PublicPlans />
        </div>
      </section>

      <section className="container-page py-14">
        <h2 className="text-2xl font-bold tracking-tight">Como começar</h2>
        <ol className="mt-8 grid gap-8 md:grid-cols-3">
          {STEPS.map(([title, text], i) => (
            <li key={title} className="border-t-2 border-emerald-600 pt-4">
              <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">{i + 1}</p>
              <h3 className="mt-1 font-semibold">{title}</h3>
              <p className="muted mt-1 text-sm">{text}</p>
            </li>
          ))}
        </ol>
        <Link href="/cadastrar-arena" className="btn-primary mt-10">Cadastrar arena</Link>
      </section>
    </>
  );
}
