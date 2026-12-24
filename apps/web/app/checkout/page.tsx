"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, ChevronLeft, Copy, MessageCircle, Printer, QrCode, TimerOff } from "lucide-react";
import { Voucher } from "@/components/Voucher";
import { EmptyState, Notice, Spinner } from "@/components/ui";
import { api, CourtScheduleSlot, getStoredUser, PaymentIntentResponse, PaymentStatusResponse, Venue } from "@/lib/api";
import { formatCurrency, formatWhatsAppUrl, translateSportType, wallDateLong, wallRange } from "@/lib/utils";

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
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<Stage>("review");
  const [intent, setIntent] = useState<PaymentIntentResponse | null>(null);
  const [status, setStatus] = useState<PaymentStatusResponse | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(true);
  const checking = useRef(false);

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
    setError("");
    if (!accepted) return setError("Confirme que leu as regras de cancelamento.");
    if (cpf && cpf.replace(/\D/g, "").length !== 11) return setError("CPF incompleto.");
    setBusy(true);
    try {
      const availability = await api.checkAvailability(courtId, start, end);
      if (!availability.available && !availability.is_own_hold) throw new Error(availability.message || "Este horário acabou de ser reservado. Escolha outro.");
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
      setError(e.message);
    } finally {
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
  if (!valid || !venue || !court || (!slots.length && stage === "review"))
    return (
      <div className="container-page py-16">
        <div className="card"><EmptyState icon={TimerOff} title={error || "Escolha um horário para continuar"} text={error ? undefined : "Não encontramos um horário válido para esta reserva."} action={<Link href={slug ? backUrl : "/"} className="btn-primary">Ver horários</Link>} /></div>
      </div>
    );

  const summary = (
    <aside className="card p-5 sm:p-6 lg:sticky lg:top-24">
      <h2 className="font-bold">Resumo</h2>
      <p className="mt-3 font-semibold">{venue.name}</p>
      <p className="muted text-sm">{court.name}</p>
      <p className="mt-3 text-sm"><span className="capitalize">{wallDateLong(start)}</span><br />{wallRange(start, end)}</p>
      <dl className="mt-4 space-y-2 border-t border-slate-200 pt-4 text-sm dark:border-slate-800">
        {slots.map((s) => (
          <div key={s.start_time} className="flex justify-between"><dt className="muted">{wallRange(s.start_time, s.end_time)}</dt><dd className="tabular-nums">{formatCurrency(s.original_rate || s.hourly_rate)}</dd></div>
        ))}
        {original > total && <div className="flex justify-between text-emerald-700 dark:text-emerald-400"><dt>Desconto da arena</dt><dd className="tabular-nums">-{formatCurrency(original - total)}</dd></div>}
        <div className="flex justify-between border-t border-slate-200 pt-3 text-base font-bold dark:border-slate-800"><dt>Total</dt><dd className="tabular-nums">{formatCurrency(intent?.amount ?? total)}</dd></div>
      </dl>
    </aside>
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
    <div className="container-page py-6 sm:py-8">
      <Link href={backUrl} className="muted inline-flex items-center gap-1 text-sm font-medium hover:text-emerald-700"><ChevronLeft className="h-4 w-4" /> Horários</Link>
      <h1 className="mt-3 text-2xl font-extrabold tracking-tight">{stage === "paying" ? "Pague com Pix" : "Finalizar reserva"}</h1>
      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-5">
          {error && <Notice tone="danger" onClose={() => setError("")}>{error}</Notice>}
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
            <section className="card space-y-5 p-5 sm:p-6">
              <p className="text-sm">Reserva em nome de <strong>{user.name}</strong>{user.email && <span className="muted"> ({user.email})</span>}</p>
              {sports.length > 1 && (
                <label className="block"><span className="label">Modalidade</span>
                  <select className="field" value={sport} onChange={(e) => setSport(e.target.value)}>{sports.map((s) => <option key={s} value={s}>{translateSportType(s)}</option>)}</select>
                </label>
              )}
              <label className="block"><span className="label">CPF do pagador (opcional)</span>
                <input className="field" inputMode="numeric" autoComplete="off" placeholder="000.000.000-00" value={cpf} onChange={(e) => setCpf(maskCpf(e.target.value))} />
              </label>
              <label className="block"><span className="label">Observação para a arena (opcional)</span>
                <textarea className="field" rows={2} maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} />
              </label>
              <div>
                <h2 className="font-bold">Regras de cancelamento</h2>
                <p className="muted mt-1.5 whitespace-pre-line text-sm">{venue.cancellation_rules?.trim() || "A arena ainda não publicou suas regras de cancelamento. Consulte a arena antes de pagar."}</p>
                <label className="mt-3 flex cursor-pointer items-start gap-3 text-sm"><input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-0.5 h-5 w-5 accent-emerald-700" /> Li as regras de cancelamento desta arena.</label>
              </div>
              <button className="btn-primary w-full" disabled={busy} onClick={pay}>{busy ? "Gerando Pix" : `Pagar ${formatCurrency(total)} com Pix`}</button>
            </section>
          )}
        </div>
        {summary}
      </div>
    </div>
  );
}

export default function CheckoutPage() {
  return <Suspense fallback={<Spinner />}><Checkout /></Suspense>;
}
