"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, ChevronDown, ChevronLeft, Copy, MessageCircle, Printer, QrCode, Repeat, TimerOff } from "lucide-react";
import { Voucher } from "@/components/Voucher";
import { Badge, EmptyState, Modal, Notice, Spinner } from "@/components/ui";
import { api, CourtScheduleSlot, getStoredUser, PaymentIntentResponse, PaymentStatusResponse, Venue } from "@/lib/api";
import { cn, formatCurrency, formatWhatsAppUrl, translateSportType, wallDateLong, wallRange, wallTime } from "@/lib/utils";

type Stage = "review" | "paying" | "confirmed" | "expired";
const maskCpf = (v: string) => v.replace(/\D/g, "").slice(0, 11).replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})\.(\d{3})(\d)/, "$1.$2.$3").replace(/(\d{3})(\d{1,2})$/, "$1-$2");

function Checkout() {
  const params = useSearchParams();
  const router = useRouter();
  const slug = params.get("venue") || "";
  const courtId = params.get("court") || "";
  const date = params.get("date") || "";
  const start = params.get("start") || "";
  const end = params.get("end") || "";
  const valid = Boolean(slug && courtId && start && end);
  const backUrl = `/schedule?venue=${encodeURIComponent(slug)}${date ? `&date=${date}` : ""}`;

  const [venue, setVenue] = useState<Venue | null>(null);
  const [slots, setSlots] = useState<CourtScheduleSlot[]>([]);
  const [options, setOptions] = useState<{ pix: boolean } | null>(null);
  const [user, setUser] = useState<ReturnType<typeof getStoredUser>>(null);
  const [sport, setSport] = useState(params.get("sport") || "");
  const [cpf, setCpf] = useState("");
  const [notes, setNotes] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [method, setMethod] = useState<"PIX" | "">("");
  const [taken, setTaken] = useState("");
  const [showRules, setShowRules] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<Stage>("review");
  const [intent, setIntent] = useState<PaymentIntentResponse | null>(null);
  const [status, setStatus] = useState<PaymentStatusResponse | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(true);
  const checking = useRef(false);
  const paying = useRef(false); // o estado só muda no próximo render: a ref barra o segundo toque

  useEffect(() => {
    setUser(getStoredUser());
    if (!valid) {
      setLoading(false);
      return;
    }
    (async () => {
      try {
        const v = await api.getVenue(slug);
        setVenue(v);
        const [schedule, opts] = await Promise.all([api.getVenueSchedule(slug, date || start.slice(0, 10)), api.getVenuePaymentOptions(v.id)]);
        setOptions(opts);
        if (opts.pix) setMethod("PIX");
        api.checkAvailability(courtId, start, end)
          .then((a) => setTaken(a.available || a.is_own_hold ? "" : a.message || "Este horário não está mais disponível."))
          .catch(() => {}); // sem resposta agora: a conferência se repete antes de gerar a cobrança
        const court = schedule.courts.find((c) => c.court_id === courtId);
        setSlots((court?.slots || []).filter((s) => s.start_time >= start && s.end_time <= end));
        const registered = v.courts.find((c) => c.id === courtId);
        const list = registered?.sport_types?.length ? registered.sport_types : [registered?.sport_type || ""];
        setSport((cur) => (list.includes(cur) ? cur : list[0]));
      } catch {
        setError("Não foi possível carregar os dados da reserva. Volte e tente de novo.");
      } finally {
        setLoading(false);
      }
    })();
  }, [valid, slug, date, start, end, courtId]);

  const court = venue?.courts.find((c) => c.id === courtId);
  const sports = court?.sport_types?.length ? court.sport_types : court ? [court.sport_type] : [];
  const original = slots.reduce((n, s) => n + Number(s.original_rate || s.hourly_rate), 0);
  const total = slots.reduce((n, s) => n + Number(s.hourly_rate), 0);
  const complete = slots.length > 0 && slots[0].start_time === start && slots[slots.length - 1].end_time === end && slots.every((s, i) => !i || s.start_time === slots[i - 1].end_time);
  const cpfOk = !cpf || cpf.replace(/\D/g, "").length === 11;
  const minutes = Math.round((Date.parse(end) - Date.parse(start)) / 60000);
  const duration = [minutes >= 60 && `${Math.floor(minutes / 60)} ${minutes < 120 ? "hora" : "horas"}`, minutes % 60 && `${minutes % 60} min`].filter(Boolean).join(" e ");
  const missing = taken ? "Este horário não está mais disponível." : !method ? "Escolha a forma de pagamento." : !sport ? "Escolha a modalidade." : !cpfOk ? "Complete o CPF ou deixe em branco." : !accepted ? "Confirme que leu as regras de cancelamento." : "";

  const checkStatus = useCallback(async () => {
    if (!intent || checking.current) return;
    checking.current = true;
    try {
      const s = await api.getPaymentStatus(intent.booking_id);
      setStatus(s);
      if (s.is_confirmed) setStage("confirmed");
      else if (["EXPIRED", "CANCELLED", "REJECTED"].includes(s.payment_status) || ["EXPIRED", "CANCELLED"].includes(s.booking_status)) setStage("expired");
    } catch {
      /* falha de rede momentânea: a próxima consulta tenta de novo */
    } finally {
      checking.current = false;
    }
  }, [intent]);

  useEffect(() => {
    if (stage !== "paying") return;
    const poll = setInterval(checkStatus, 4000);
    return () => clearInterval(poll);
  }, [stage, checkStatus]);

  // O prazo vem do servidor (expires_at), nunca de um relógio iniciado na tela
  useEffect(() => {
    const raw = intent?.expires_at;
    if (stage !== "paying" || !raw) return;
    const deadline = new Date(/Z|[+-]\d\d:\d\d$/.test(raw) ? raw : `${raw}Z`).getTime();
    const tick = () => setLeft(Math.max(0, Math.round((deadline - Date.now()) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [stage, intent]);

  const pay = async () => {
    if (paying.current || missing) return;
    paying.current = true;
    setError("");
    setBusy(true);
    try {
      const availability = await api.checkAvailability(courtId, start, end);
      if (!availability.available && !availability.is_own_hold) return setTaken(availability.message || "Este horário acabou de ser reservado.");
      const res = await api.createPaymentIntent({
        court_id: courtId, start_time: start, end_time: end, sport_type: sport || undefined, payment_method: "PIX",
        notes: notes.trim() || undefined, payer_cpf: cpf.replace(/\D/g, "") || undefined,
      });
      if (!res.pix_code) throw new Error("O Mercado Pago não retornou o código Pix. Tente de novo em instantes.");
      setIntent(res);
      setStage("paying");
      window.scrollTo({ top: 0 });
    } catch (e: any) {
      if (e.status === 401) setUser(null);
      if (e.status === 409) setTaken(e.message);
      else setError(e.message);
    } finally {
      paying.current = false;
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (!intent || !window.confirm("Cancelar esta reserva e liberar o horário?")) return;
    try {
      await api.cancelPayment(intent.booking_id);
      router.push(backUrl);
    } catch (e: any) {
      setError(e.message);
      checkStatus();
    }
  };

  if (loading) return <Spinner label="Carregando reserva" />;
  if (!valid || !venue || !court || (!complete && stage === "review"))
    return (
      <div className="container-page py-16">
        <div className="card"><EmptyState icon={TimerOff} title={error || "Escolha um horário para continuar"} text={error ? undefined : "Não encontramos um horário válido para esta reserva."} action={<Link href={slug ? backUrl : "/"} className="btn-primary">Ver horários</Link>} /></div>
      </div>
    );

  const amount = intent?.amount ?? total;
  const ready = stage === "review" && Boolean(options?.pix && user);
  const cta = busy ? "Gerando Pix" : `Pagar ${formatCurrency(total)} com Pix`;
  const rules = venue.cancellation_rules?.trim() || "A arena ainda não publicou suas regras de cancelamento. Consulte a arena antes de pagar.";
  const lines: [string, string][] = [
    ["Arena", venue.name],
    ["Quadra", court.name],
    ["Data", wallDateLong(start)],
    ["Início e fim", `${wallTime(start)} às ${wallTime(end)}`],
    ["Duração", duration],
  ];
  const summary = (
    <section aria-label="Resumo" className="card p-5 sm:p-6 lg:sticky lg:top-24">
      <h2 className="hidden font-bold lg:block">Resumo</h2>
      <button type="button" aria-expanded={showSummary} aria-controls="resumo" onClick={() => setShowSummary(!showSummary)} className="-my-2 flex min-h-[44px] w-full items-center gap-3 text-left lg:hidden">
        <span className="font-bold">Resumo</span>
        <span className="muted min-w-0 flex-1 truncate text-sm">{wallTime(start)} às {wallTime(end)}, {duration}</span>
        <ChevronDown className={cn("h-5 w-5 shrink-0 transition-transform", showSummary && "rotate-180")} />
      </button>
      <div id="resumo" className={cn("mt-4 text-sm lg:block", !showSummary && "hidden")}>
        <dl className="space-y-2.5">
          {lines.map(([k, v]) => <div key={k} className="flex justify-between gap-6"><dt className="muted shrink-0">{k}</dt><dd className={cn("min-w-0 break-words text-right font-medium", k === "Data" && "first-letter:uppercase")}>{v}</dd></div>)}
        </dl>
        <dl className="mt-4 space-y-2.5 border-t border-slate-200 pt-4 dark:border-slate-800">
          <div className="flex justify-between"><dt className="muted">Subtotal</dt><dd className="tabular-nums">{formatCurrency(original)}</dd></div>
          {original > total && <div className="flex justify-between text-emerald-700 dark:text-emerald-400"><dt>Desconto da arena</dt><dd className="tabular-nums">-{formatCurrency(original - total)}</dd></div>}
        </dl>
      </div>
      <p className="mt-4 flex items-baseline justify-between border-t border-slate-200 pt-4 font-bold dark:border-slate-800"><span>Total</span><span className="text-xl tabular-nums">{formatCurrency(amount)}</span></p>
      {ready && (
        <div className="mt-4 border-t border-slate-200 pt-4 dark:border-slate-800">
          <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm"><input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="h-5 w-5 shrink-0 accent-emerald-700" /> Li as regras de cancelamento desta arena.</label>
          <button type="button" onClick={() => setShowRules(true)} className="min-h-[44px] text-sm font-medium text-emerald-700 underline underline-offset-4 dark:text-emerald-400">Ver regras de cancelamento</button>
          <div className="mt-2 hidden lg:block">
            <button type="button" className="btn-primary w-full" disabled={busy || Boolean(missing)} aria-describedby="falta" onClick={pay}>{cta}</button>
          </div>
          <p id="falta" className="muted mt-2 text-sm" aria-live="polite">{missing}</p>
        </div>
      )}
    </section>
  );

  if (stage === "confirmed" && intent)
    return (
      <div className="mx-auto max-w-lg px-4 py-10">
        <div className="text-center">
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
          <h1 className="mt-3 text-2xl font-bold">Reserva confirmada</h1>
          <p className="muted mt-1 text-sm">Apresente o código na recepção da arena.</p>
        </div>
        <div className="mt-6">
          <Voucher data={{ id: intent.booking_id, venue: venue.name, court: court.name, address: [venue.address_street, venue.address_number, venue.neighborhood, venue.city].filter(Boolean).join(", "), sport, start, end, amount: Number(intent.amount), method: "PIX", status: "CONFIRMED", paymentStatus: "PAID" }} />
        </div>
        <div className="mt-5 grid gap-2 sm:grid-cols-2">
          <button className="btn-secondary" onClick={() => window.print()}><Printer className="h-4 w-4" /> Imprimir ou salvar</button>
          <Link href="/player" className="btn-primary">Minhas reservas</Link>
        </div>
      </div>
    );

  if (stage === "expired")
    return (
      <div className="container-page py-16">
        <div className="card">
          <EmptyState icon={TimerOff} title="Esta cobrança não está mais ativa" text="O prazo terminou ou o pagamento foi cancelado. Se você já pagou, fale com o suporte e informe o código da reserva." action={<Link href={backUrl} className="btn-primary">Escolher outro horário</Link>} />
          {intent && <p className="muted pb-6 text-center text-sm">Código: AG-{intent.booking_id.slice(0, 8).toUpperCase()}</p>}
        </div>
      </div>
    );

  return (
    <div className={cn("container-page py-6 sm:py-8", ready && "pb-32 lg:pb-8")}>
      <Link href={backUrl} className="muted inline-flex items-center gap-1 text-sm font-medium hover:text-emerald-700"><ChevronLeft className="h-4 w-4" /> Horários</Link>
      <h1 className="mt-3 text-2xl font-extrabold tracking-tight">{stage === "paying" ? "Pague com Pix" : "Finalizar reserva"}</h1>
      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-5">
          {error && <Notice tone="danger" onClose={() => setError("")}>{error}</Notice>}
          {taken && stage === "review" && <Notice tone="warning">{taken} <Link href={backUrl} className="underline">Escolher outro horário</Link></Notice>}
          {intent && Math.abs(Number(intent.amount) - total) >= 0.01 && <Notice tone="warning">A arena atualizou o valor desta reserva para {formatCurrency(intent.amount)}. Confira antes de pagar.</Notice>}
          {stage === "paying" && intent ? (
            <section className="card p-5 text-center sm:p-8">
              {intent.pix_qr_code ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={/^(data:|https?:)/.test(intent.pix_qr_code) ? intent.pix_qr_code : `data:image/png;base64,${intent.pix_qr_code}`} alt="QR Code do Pix" className="mx-auto h-56 w-56 rounded-xl bg-white p-2" />
              ) : (
                <div className="muted flex flex-col items-center gap-2 text-sm"><QrCode className="h-10 w-10" /> Use o código abaixo no aplicativo do seu banco.</div>
              )}
              <p className="mt-4 text-sm" role="timer">
                {left === null ? "Aguardando pagamento" : left > 0 ? <>Pague em até <strong className="tabular-nums">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</strong></> : "Prazo encerrado. Conferindo o pagamento."}
              </p>
              <label className="mt-5 block text-left">
                <span className="label">Pix copia e cola</span>
                <textarea readOnly rows={3} value={intent.pix_code} onFocus={(e) => e.target.select()} className="field break-all text-xs" />
              </label>
              <button
                className="btn-primary mt-3 w-full"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(intent.pix_code || "");
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2500);
                  } catch {
                    setError("Não foi possível copiar. Selecione o código e copie manualmente.");
                  }
                }}
              >
                <Copy className="h-4 w-4" /> {copied ? "Código copiado" : "Copiar código Pix"}
              </button>
              <p className="muted mt-4 text-sm" aria-live="polite">{status?.payment_status === "IN_PROCESS" ? "Pagamento em análise." : "A confirmação aparece aqui assim que o pagamento for aprovado."}</p>
              <button className="mt-4 text-sm font-medium text-rose-700 underline-offset-4 hover:underline dark:text-rose-300" onClick={cancel}>Cancelar reserva</button>
            </section>
          ) : !options?.pix ? (
            <section className="card p-5 sm:p-6">
              <h2 className="font-bold">Pagamento online indisponível</h2>
              <p className="muted mt-2 text-sm">Esta arena ainda não recebe pagamentos pelo ArenaGo. Combine a reserva diretamente com ela.</p>
              {venue.phone && (
                <a className="btn-primary mt-4" target="_blank" rel="noopener noreferrer" href={formatWhatsAppUrl(venue.phone, `Olá! Gostaria de reservar a ${court.name} em ${wallDateLong(start)}, das ${wallRange(start, end)}.`)}>
                  <MessageCircle className="h-4 w-4" /> Falar com a arena
                </a>
              )}
            </section>
          ) : !user ? (
            <section className="card p-5 sm:p-6">
              <h2 className="font-bold">Entre para continuar</h2>
              <p className="muted mt-2 text-sm">Seu horário continua selecionado. Depois de entrar, você volta para esta tela.</p>
              <Link href={`/login?redirect=${encodeURIComponent(`/checkout?${params}`)}`} className="btn-primary mt-4">Entrar ou criar conta</Link>
            </section>
          ) : (
            <div className="grid items-start gap-5 md:grid-cols-2 lg:gap-6">
              <section aria-labelledby="detalhes" className="card space-y-5 p-5 sm:p-6">
                <h2 id="detalhes" className="font-bold">Detalhes do agendamento</h2>
                <p className="break-words text-sm">Reserva em nome de <strong>{user.name}</strong>{user.email && <span className="muted"> ({user.email})</span>}</p>
                {sports.length > 1 ? (
                  <label className="block"><span className="label">Modalidade</span>
                    <select className="field" value={sport} onChange={(e) => setSport(e.target.value)}>{sports.map((s) => <option key={s} value={s}>{translateSportType(s)}</option>)}</select>
                  </label>
                ) : (
                  <p className="text-sm"><span className="label">Modalidade</span>{translateSportType(sport)}</p>
                )}
                <label className="block"><span className="label">Observação para a arena (opcional)</span>
                  <textarea className="field" rows={3} maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} />
                </label>
                {venue.phone && (
                  <div className="border-t border-slate-200 pt-4 text-sm dark:border-slate-800">
                    <p className="flex items-center gap-2 font-semibold"><Repeat className="h-4 w-4 text-emerald-600 dark:text-emerald-400" /> Quer este horário toda semana?</p>
                    <p className="muted mt-1">O horário fixo é combinado com a arena. Aqui você reserva só esta data.</p>
                    <a target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex min-h-[44px] items-center font-medium text-emerald-700 underline underline-offset-4 dark:text-emerald-400" href={formatWhatsAppUrl(venue.phone, `Olá! Gostaria de um horário fixo semanal na ${court.name}, das ${wallRange(start, end)}, a partir de ${wallDateLong(start)}.`)}>Pedir horário fixo</a>
                  </div>
                )}
              </section>
              <section aria-labelledby="pagamento" className="card space-y-5 p-5 sm:p-6">
                <div className="flex items-baseline justify-between gap-3">
                  <h2 id="pagamento" className="font-bold">Pagamento</h2>
                  <p className="text-sm"><span className="muted">Valor a pagar</span> <strong className="tabular-nums">{formatCurrency(total)}</strong></p>
                </div>
                {/* Só o Pix está homologado. Cartão, sinal e cupom entram quando o servidor oferecer. */}
                <fieldset>
                  <legend className="label">Forma de pagamento</legend>
                  <label className={cn("flex cursor-pointer items-center gap-3 rounded-xl border p-4 focus-within:ring-2 focus-within:ring-emerald-600", method === "PIX" ? "border-emerald-700 bg-emerald-50 dark:border-emerald-500 dark:bg-emerald-950" : "border-slate-300 dark:border-slate-700")}>
                    <input type="radio" name="metodo" value="PIX" checked={method === "PIX"} onChange={() => setMethod("PIX")} className="h-5 w-5 shrink-0 accent-emerald-700" />
                    <QrCode className="h-6 w-6 shrink-0 text-emerald-700 dark:text-emerald-400" />
                    <span className="min-w-0 flex-1 text-sm"><span className="flex flex-wrap items-center gap-2 font-semibold">Pix <Badge tone="success">Recomendado</Badge></span><span className="muted mt-0.5 block">QR Code ou copia e cola, com confirmação automática.</span></span>
                  </label>
                </fieldset>
                <label className="block"><span className="label">CPF do pagador (opcional)</span>
                  <input className="field" inputMode="numeric" autoComplete="off" placeholder="000.000.000-00" aria-invalid={!cpfOk} value={cpf} onChange={(e) => setCpf(maskCpf(e.target.value))} />
                </label>
                <p className="muted text-sm">O horário fica reservado por 10 minutos depois que o Pix é gerado.</p>
              </section>
            </div>
          )}
        </div>
        {summary}
      </div>
      {ready && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] shadow-overlay dark:border-slate-800 dark:bg-slate-900 lg:hidden">
          <div className="container-page flex items-center gap-4 py-3">
            <p className="shrink-0 text-sm"><span className="muted block">Total</span><strong className="text-lg tabular-nums">{formatCurrency(total)}</strong></p>
            <button type="button" className="btn-primary flex-1" disabled={busy || Boolean(missing)} aria-describedby="falta" onClick={pay}>{busy ? "Gerando Pix" : "Pagar com Pix"}</button>
          </div>
        </div>
      )}
      <Modal open={showRules} onClose={() => setShowRules(false)} title="Regras de cancelamento">
        <p className="whitespace-pre-line text-sm leading-relaxed">{rules}</p>
      </Modal>
    </div>
  );
}

export default function CheckoutPage() {
  return <Suspense fallback={<Spinner />}><Checkout /></Suspense>;
}
