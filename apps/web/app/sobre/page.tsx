import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, BarChart3, CalendarRange, CalendarX, Check, Clock, CreditCard, MessageCircle, ShieldCheck, Users } from "lucide-react";
import { PublicPlans } from "@/components/PublicPlans";
import { getOfficialSupportWhatsAppUrl, OFFICIAL_SUPPORT_PHONE_RAW } from "@/lib/utils";

const description = "Atletas encontram horários livres e reservam online. Arenas administram agenda, clientes, equipe e recebimentos em um só painel.";
export const metadata: Metadata = {
  title: "Reservas e gestão para arenas esportivas",
  description,
  alternates: { canonical: "/sobre" },
  openGraph: { title: "ArenaGo | Reservas e gestão para arenas esportivas", description, url: "/sobre", siteName: "ArenaGo", locale: "pt_BR", type: "website" },
};

const AUDIENCES = [
  {
    title: "Para quem joga",
    items: ["Busca por arena, bairro, cidade ou modalidade", "Horários livres e preços de cada quadra", "Reserva por Pix nas arenas com pagamento online", "Voucher, histórico e cancelamento na sua conta"],
    href: "/",
    cta: "Ver arenas",
  },
  {
    title: "Para quem tem arena",
    items: ["Reservas online e de balcão na mesma agenda", "Valores recebidos na conta Mercado Pago da arena", "Turmas fixas, bloqueios e feriados sob controle", "Acesso separado para gestores e funcionários"],
    href: "/cadastrar-arena",
    cta: "Cadastrar arena",
  },
];

const FEATURES = [
  { icon: Clock, title: "Horários e preços", text: "Funcionamento por dia da semana, valor por hora e desconto em cada quadra." },
  { icon: Users, title: "Clientes e turmas fixas", text: "Histórico por cliente e séries semanais criadas de uma vez." },
  { icon: CalendarX, title: "Feriados e bloqueios", text: "Feche uma quadra por algumas horas ou a arena inteira por vários dias." },
  { icon: CreditCard, title: "Pix pelo Mercado Pago", text: "A reserva online só é confirmada quando o pagamento é aprovado." },
  { icon: BarChart3, title: "Indicadores", text: "Faturamento, ocupação e procura por horário, com exportação em CSV e PDF." },
  { icon: ShieldCheck, title: "Equipe com permissões", text: "Funcionários operam a agenda sem acesso a dados financeiros." },
];

const STEPS = [
  ["Envie os dados", "Informe endereço, modalidades e quantidade de quadras."],
  ["Aguarde a análise", "A equipe ArenaGo confere as informações e libera o painel."],
  ["Configure e publique", "Inclua fotos, horários e preços. Você decide quando aparecer no marketplace."],
];

const QUESTIONS = [
  ["Preciso de conta no Mercado Pago?", "Só para receber reservas online por Pix. Sem ela, a arena usa a agenda, as reservas de balcão e os demais módulos."],
  ["Posso continuar atendendo por telefone e no balcão?", "Sim. Essas reservas entram na mesma agenda e bloqueiam o horário para quem reserva online."],
  ["O atleta paga para usar?", "A conta no ArenaGo é gratuita. O atleta paga o valor da reserva, mostrado antes da confirmação."],
  ["Quem define a regra de cancelamento?", "Cada arena publica a sua, e o atleta precisa confirmar a leitura antes de pagar."],
];

const support = getOfficialSupportWhatsAppUrl("Olá, quero conhecer o ArenaGo para a minha arena.");

export default function SobrePage() {
  return (
    <>
      <section className="relative overflow-hidden bg-emerald-900 text-white">
        <svg aria-hidden viewBox="0 0 800 500" fill="none" stroke="currentColor" strokeWidth="2" className="pointer-events-none absolute -right-24 -top-10 hidden h-[120%] lg:block text-emerald-700/50">
          <rect x="40" y="40" width="720" height="420" /><path d="M400 40v420M40 160h110v180H40M760 160H650v180h110" /><circle cx="400" cy="250" r="70" />
        </svg>
        <div className="container-page relative grid items-center gap-12 pb-16 pt-14 lg:grid-cols-[1fr_1.15fr] lg:py-24">
          <div>
            <h1 className="text-4xl font-extrabold leading-[1.08] tracking-tight sm:text-5xl">O jogo começa com a quadra reservada</h1>
            <p className="mt-5 max-w-xl text-lg text-emerald-100">O ArenaGo conecta atletas aos horários livres e reúne agenda, clientes e recebimentos da arena em um só painel.</p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <Link href="/cadastrar-arena" className="btn bg-white text-emerald-900 hover:bg-emerald-50">Cadastrar arena</Link>
              <Link href="/" className="btn border border-emerald-500 text-white hover:bg-emerald-800">Reservar uma quadra</Link>
              <Link href="/login" className="btn text-white hover:bg-emerald-800">Entrar <ArrowRight className="h-4 w-4" /></Link>
            </div>
          </div>
          <div className="relative sm:pb-6 sm:pr-10">
            <Image src="/produto/agenda.webp" alt="Agenda do painel da arena com reservas por quadra e horário" width={1280} height={800} priority sizes="(min-width: 1024px) 620px, 100vw" className="hidden w-full rounded-xl border border-emerald-700 shadow-2xl sm:block" />
            <Image src="/produto/reserva.webp" alt="Escolha de horários no celular" width={390} height={780} sizes="(min-width: 640px) 180px, 260px" className="mx-auto w-60 rounded-xl border-4 border-emerald-950 shadow-2xl sm:absolute sm:-bottom-2 sm:right-0 sm:w-36 lg:w-40" />
          </div>
        </div>
      </section>
      <p className="muted container-page pt-3 text-xs">Telas reais do sistema, com dados de demonstração.</p>

      <section className="container-page grid gap-10 py-14 md:grid-cols-2 md:gap-0 md:divide-x md:divide-slate-200 md:py-20 dark:md:divide-slate-800">
        {AUDIENCES.map((a, i) => (
          <div key={a.title} className={i ? "md:pl-12" : "md:pr-12"}>
            <h2 className="text-2xl font-bold tracking-tight">{a.title}</h2>
            <ul className="mt-6 space-y-3.5">
              {a.items.map((t) => <li key={t} className="flex gap-3"><Check className="mt-1 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />{t}</li>)}
            </ul>
            <Link href={a.href} className={i ? "btn-primary mt-8" : "btn-secondary mt-8"}>{a.cta}</Link>
          </div>
        ))}
      </section>

      <section className="border-y border-slate-200 bg-white py-14 dark:border-slate-800 dark:bg-slate-900 md:py-20">
        <div className="container-page">
          <div className="grid items-center gap-10 lg:grid-cols-[1.25fr_1fr]">
            <Image src="/produto/indicadores.webp" alt="Indicadores de faturamento e ocupação da arena" width={1280} height={800} sizes="(min-width: 1024px) 640px, 100vw" className="w-full rounded-xl border border-slate-200 dark:border-slate-700" />
            <div>
              <CalendarRange className="h-7 w-7 text-emerald-600 dark:text-emerald-400" />
              <h2 className="mt-4 text-2xl font-bold tracking-tight sm:text-3xl">Da agenda do dia ao resultado do mês</h2>
              <p className="muted mt-4 leading-relaxed">Veja o que está reservado, o que falta receber e quais horários têm mais procura. O painel funciona no computador da recepção e no celular.</p>
            </div>
          </div>
          <dl className="mt-14 grid gap-x-10 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <div key={title} className="flex gap-4">
                <Icon className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <div><dt className="font-semibold">{title}</dt><dd className="muted mt-1 text-sm leading-relaxed">{text}</dd></div>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="container-page py-14 md:py-20">
        <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Como a arena começa</h2>
        <ol className="mt-8 grid gap-8 md:grid-cols-3">
          {STEPS.map(([title, text], i) => (
            <li key={title} className="border-t-2 border-emerald-600 pt-4">
              <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">{i + 1}</p>
              <h3 className="mt-1 font-semibold">{title}</h3>
              <p className="muted mt-1 text-sm leading-relaxed">{text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section id="planos" className="scroll-mt-20 border-y border-slate-200 bg-white py-14 dark:border-slate-800 dark:bg-slate-900 md:py-20">
        <div className="container-page">
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Planos para arenas</h2>
          <PublicPlans />
        </div>
      </section>

      <section className="container-page grid gap-10 py-14 md:py-20 lg:grid-cols-[1fr_1.6fr]">
        <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Perguntas frequentes</h2>
        <div className="divide-y divide-slate-200 border-y border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          {QUESTIONS.map(([q, a]) => (
            <details key={q} className="group py-4">
              <summary className="cursor-pointer font-semibold marker:text-emerald-600">{q}</summary>
              <p className="muted mt-2 pl-4 leading-relaxed">{a}</p>
            </details>
          ))}
        </div>
      </section>

      <section id="contato" className="container-page scroll-mt-20">
        <div className="flex flex-col gap-8 rounded-2xl bg-emerald-900 p-8 text-white sm:p-12 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Fale com a equipe ArenaGo</h2>
            <p className="mt-2 text-emerald-100">Contato comercial e suporte pelo WhatsApp {OFFICIAL_SUPPORT_PHONE_RAW}.</p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row">
            <a href={support} target="_blank" rel="noopener noreferrer" className="btn border border-emerald-500 text-white hover:bg-emerald-800"><MessageCircle className="h-4 w-4" /> Chamar no WhatsApp</a>
            <Link href="/cadastrar-arena" className="btn bg-white text-emerald-900 hover:bg-emerald-50">Cadastrar arena</Link>
          </div>
        </div>
      </section>
    </>
  );
}
