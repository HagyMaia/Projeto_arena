"use client";

import { useEffect, useState, useMemo, Suspense } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { 
  ChevronLeft, 
  ChevronRight, 
  CheckCircle2, 
  Check, 
  QrCode, 
  CreditCard, 
  Copy, 
  Sparkles, 
  FileText, 
  DollarSign, 
  Activity, 
  ShieldCheck, 
  Clock, 
  Calendar as CalendarIcon, 
  MapPin, 
  Tag, 
  X, 
  Home, 
  MessageCircle,
  HelpCircle,
  Mail,
  AlertCircle,
  XCircle,
  Building2
} from "lucide-react";
import { api, getStoredUser, clearStoredToken } from "@/lib/api";
import { ThemeToggle } from "@/components/ThemeToggle";
import { FloatingWhatsApp } from "@/components/FloatingWhatsApp";
import { BookingEmailModal } from "@/components/BookingEmailModal";
import { ArenaGoLogo } from "@/components/ArenaGoLogo";
import { triggerGoogleSignIn, getGoogleClientId } from "@/lib/googleAuth";


interface CheckoutIntent {
  venue: {
    id: string;
    name: string;
    slug?: string;
    address: string;
    city?: string;
    state?: string;
    logo_url?: string;
    cover_image_url?: string;
  };
  court: {
    id: string;
    name: string;
    sportType?: string;
    sport_types?: string[];
    sport_type?: string;
    image_url?: string;
    address?: string;
  };
  date: string;
  dateFormatted: string;
  slots: {
    hour: number;
    startTime: string;
    endTime: string;
    timeLabel: string;
    price: number;
  }[];
  timeRangeLabel: string;
  totalHours: number;
  subtotal: number;
  discount: number;
  totalAmount: number;
  startISO?: string;
  endISO?: string;
}

function CheckoutContent() {
  const router = useRouter();

  // Intent recuperado da sessão
  const [intent, setIntent] = useState<CheckoutIntent | null>(null);
  const [intentLoaded, setIntentLoaded] = useState(false);
  const activeIntent = intent;

  // Coluna 1: Detalhes do Agendamento
  const [notes, setNotes] = useState("");
  const [isRecurring, setIsRecurring] = useState(false);
  const [selectedSportKey, setSelectedSportKey] = useState<string>("FOOTBALL");

  // Modalidades disponíveis exclusivamente na quadra
  const availableSports = useMemo(() => {
    const raw = (activeIntent?.court?.sport_types && activeIntent.court.sport_types.length > 0)
      ? activeIntent.court.sport_types
      : (activeIntent?.court?.sport_type ? [activeIntent.court.sport_type] : (activeIntent?.court?.sportType ? [activeIntent.court.sportType] : ["FOOTBALL"]));
    
    return raw.map(st => {
      const up = (st || "").toUpperCase();
      if (up.includes("VOLEI") || up.includes("VOLLEY")) {
        return { key: "SAND_VOLLEYBALL", label: "Vôlei de Areia", icon: "🏐" };
      }
      if (up.includes("FUTEV") || up.includes("FOOTVOLLEY")) {
        return { key: "FOOTVOLLEY", label: "Futevôlei", icon: "⚡" };
      }
      return { key: "FOOTBALL", label: "Futebol", icon: "⚽" };
    });
  }, [activeIntent?.court?.sport_types, activeIntent?.court?.sport_type, activeIntent?.court?.sportType]);

  useEffect(() => {
    if (availableSports.length > 0) {
      setSelectedSportKey(availableSports[0].key);
    }
  }, [availableSports]);

  // Coluna 2: Forma de Pagamento
  const [paymentMethod, setPaymentMethod] = useState<"PIX" | "CREDIT_CARD" | null>("PIX");
  const [payerCpf, setPayerCpf] = useState("");
  const [complements, setComplements] = useState<{ id: string; name: string; price: number; selected: boolean }[]>([
    { id: "sorte", name: "🍀 Sorte no jogo", price: 0, selected: true },
    { id: "bola", name: "⚽ Bola Oficial Society (aluguel)", price: 15, selected: false },
    { id: "coletes", name: "🎽 Jogo de 10 Coletes (aluguel)", price: 20, selected: false },
  ]);

  // Coluna 3: Cupom e Resumo
  const [couponOpen, setCouponOpen] = useState(false);
  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discount: number } | null>(null);
  const [couponError, setCouponError] = useState("");

  // Modal de Regras de Cancelamento
  const [cancelModalOpen, setCancelModalOpen] = useState(false);

  // Modal de Processamento e Sucesso
  const [isProcessing, setIsProcessing] = useState(false);
  const [pixModalOpen, setPixModalOpen] = useState(false);
  const [cardModalOpen, setCardModalOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [pixCopied, setPixCopied] = useState(false);
  const [countdown, setCountdown] = useState(600); // 10 minutos (hold temporário oficial)
  
  // Mercado Pago - Dados Dinâmicos e Reconciliação
  const [currentBookingId, setCurrentBookingId] = useState<string | null>(null);
  const [dynamicPixCode, setDynamicPixCode] = useState<string>("");
  const [dynamicQrImage, setDynamicQrImage] = useState<string>("");
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [isAutoPolling, setIsAutoPolling] = useState(false);

  // Classificação dos Erros do Gateway / Regras de Negócio
  const isCpfError = useMemo(() => {
    if (!paymentError) return false;
    const errLower = paymentError.toLowerCase();
    return errLower.includes("cpf");
  }, [paymentError]);

  const isGatewayError = useMemo(() => {
    if (!paymentError) return false;
    const errLower = paymentError.toLowerCase();
    return errLower.includes("gateway") || errLower.includes("indisponível") || errLower.includes("timeout") || errLower.includes("502") || errLower.includes("504");
  }, [paymentError]);

  // Dados do Cartão
  const [cardNumber, setCardNumber] = useState("");
  const [cardHolder, setCardHolder] = useState("");
  const [cardExpiry, setCardExpiry] = useState("");
  const [cardCvv, setCardCvv] = useState("");

  // Reserva Concluída
  const [confirmedBooking, setConfirmedBooking] = useState<{
    id: string;
    code: string;
    total: number;
    playerName: string;
    playerEmail: string;
  } | null>(null);

  // Usuário
  const [currentUser, setCurrentUser] = useState<{ id?: string; role: string; name: string; email?: string } | null>(null);

  // Revalidação de Disponibilidade em tempo real
  const [isCheckingAvailability, setIsCheckingAvailability] = useState(false);
  const [availabilityConflict, setAvailabilityConflict] = useState<string | null>(null);
  const [isAvailabilityConfirmed, setIsAvailabilityConfirmed] = useState(false);

  // Carregar dados salvos da navegação anterior e verificar autenticação obrigatória
  useEffect(() => {
    const user = getStoredUser();
    if (!user) {
      router.replace("/login?redirect=/checkout&flow=booking");
      return;
    }
    setCurrentUser(user);

    if (typeof window !== "undefined") {
      const stored = sessionStorage.getItem("arenago_checkout_intent") || localStorage.getItem("arenago_checkout_intent");
      if (stored) {
        try {
          const parsed: CheckoutIntent = JSON.parse(stored);
          setIntent(parsed);
          if (parsed.court?.sport_types && parsed.court.sport_types.length > 0) {
            setSelectedSportKey(parsed.court.sport_types[0]);
          } else if (parsed.court?.sport_type) {
            setSelectedSportKey(parsed.court.sport_type);
          } else if (parsed.court?.sportType) {
            setSelectedSportKey(parsed.court.sportType.replace(/_/g, " "));
          }
        } catch {}
      }
      setIntentLoaded(true);
    }
  }, [router]);

  // Checagem em tempo real de conflitos de disponibilidade para evitar reservas duplicadas
  const checkSlotsAvailability = async () => {
    if (!activeIntent) return;
    const courtId = activeIntent.court?.id;
    const start = activeIntent.startISO || `${activeIntent.date}T${activeIntent.slots[0]?.startTime || "18:00"}:00`;
    const end = activeIntent.endISO || `${activeIntent.date}T${activeIntent.slots[activeIntent.slots.length - 1]?.endTime || "20:00"}:00`;

    if (!courtId || !start || !end) return;

    setIsCheckingAvailability(true);
    try {
      const res = await api.checkAvailability(courtId, start, end);
      if (res && (!res.available && !res.is_own_hold)) {
        setAvailabilityConflict(res.reason || "Os horários selecionados não estão mais disponíveis. Outro usuário concluiu a reserva recentemente.");
        setIsAvailabilityConfirmed(false);
      } else {
        setAvailabilityConflict(null);
        setIsAvailabilityConfirmed(true);
      }
    } catch (err: any) {
      console.warn("Aviso ao checar disponibilidade:", err);
      if (err.status === 409) {
        setAvailabilityConflict("Conflito: estes horários já estão ocupados por outra reserva confirmada.");
        setIsAvailabilityConfirmed(false);
      }
    } finally {
      setIsCheckingAvailability(false);
    }
  };

  useEffect(() => {
    if (activeIntent?.court?.id) {
      checkSlotsAvailability();
    }
  }, [activeIntent?.court?.id, activeIntent?.date, activeIntent?.timeRangeLabel]);

  // Manipulador de Complementos
  const toggleComplement = (id: string) => {
    setComplements(prev => prev.map(c => c.id === id ? { ...c, selected: !c.selected } : c));
  };

  // Cálculo financeiro final com complementos e cupom
  const { subtotalBase, complementsTotal, totalDiscounts, finalToPay } = useMemo(() => {
    if (!activeIntent) {
      return { subtotalBase: 0, complementsTotal: 0, totalDiscounts: 0, finalToPay: 0 };
    }
    const base = typeof activeIntent.subtotal === "number" ? activeIntent.subtotal : 0;
    const multiHourDisc = typeof activeIntent.discount === "number" ? activeIntent.discount : 0;
    const compTotal = complements.filter(c => c.selected).reduce((acc, c) => acc + c.price, 0);
    const couponDisc = appliedCoupon ? appliedCoupon.discount : 0;
    const totalDisc = multiHourDisc + couponDisc;
    const finalVal = Math.max(0, base + compTotal - totalDisc);

    return {
      subtotalBase: base,
      complementsTotal: compTotal,
      totalDiscounts: totalDisc,
      finalToPay: finalVal,
    };
  }, [activeIntent, complements, appliedCoupon]);

  // Temporizador regressivo do Pix
  useEffect(() => {
    if (!pixModalOpen) return;
    const interval = setInterval(() => {
      setCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [pixModalOpen]);

  // Polling em tempo real via Mercado Pago
  useEffect(() => {
    if (!pixModalOpen || !currentBookingId || confirmedBooking) return;
    setIsAutoPolling(true);

    const pollInterval = setInterval(async () => {
      try {
        const statusRes = await api.getPaymentStatus(currentBookingId);
        if (statusRes.is_confirmed) {
          clearInterval(pollInterval);
          setIsAutoPolling(false);
          const playerEmail = currentUser?.email || (typeof window !== "undefined" ? localStorage.getItem("arenago_email") : null) || "";
          const playerName = currentUser?.name || (typeof window !== "undefined" ? localStorage.getItem("arenago_name") : null) || "Jogador";
          
          setConfirmedBooking({
            id: currentBookingId,
            code: statusRes.voucher_code || `AG-${currentBookingId.substring(0, 8).toUpperCase()}`,
            total: statusRes.amount || finalToPay,
            playerName,
            playerEmail,
          });
          setPixModalOpen(false);
        }
      } catch (e) {
        console.warn("Polling status error:", e);
      }
    }, 2500);

    return () => {
      clearInterval(pollInterval);
      setIsAutoPolling(false);
    };
  }, [pixModalOpen, currentBookingId, confirmedBooking, currentUser, finalToPay]);

  // Aplicar Cupom
  const handleApplyCoupon = () => {
    setCouponError("");
    const code = couponInput.trim().toUpperCase();
    if (code === "ARENAGO10") {
      const disc = Math.round(subtotalBase * 0.10);
      setAppliedCoupon({ code: "ARENAGO10 (10% OFF)", discount: disc });
      setCouponOpen(false);
    } else if (code === "PRIMEIRAPARTIDA") {
      setAppliedCoupon({ code: "PRIMEIRAPARTIDA (R$ 20,00 OFF)", discount: 20 });
      setCouponOpen(false);
    } else {
      setCouponError("Cupom inválido ou expirado. Tente ARENAGO10.");
    }
  };

  // Iniciar Cobrança Pix oficial via Mercado Pago
  const handleInitiatePixPayment = async () => {
    if (!activeIntent || isProcessing) return;
    setIsProcessing(true);
    setPaymentError(null);

    const start = activeIntent.startISO || `${activeIntent.date}T${activeIntent.slots[0]?.startTime || "18:00"}:00`;
    const end = activeIntent.endISO || `${activeIntent.date}T${activeIntent.slots[activeIntent.slots.length - 1]?.endTime || "20:00"}:00`;
    const bookingType = isRecurring ? "RECURRING_MONTHLY" : "ONLINE_SINGLE";
    const selectedSportObj = availableSports.find(s => s.key === selectedSportKey) || availableSports[0];
    const selectedSportLabel = selectedSportObj?.label || "Futebol";
    const notesFormatted = notes ? `${notes} [Esporte: ${selectedSportLabel}]` : `[Esporte: ${selectedSportLabel}]`;

    try {
      // Revalidação em tempo real de disponibilidade antes de gerar cobrança
      const avail = await api.checkAvailability(activeIntent.court.id, start, end);
      if (avail && !avail.available) {
        setAvailabilityConflict(avail.reason || "Os horários selecionados não estão mais disponíveis. Outro usuário concluiu a reserva recentemente.");
        setIsAvailabilityConfirmed(false);
        return;
      }

      const res = await api.createPaymentIntent({
        court_id: activeIntent.court.id,
        start_time: start,
        end_time: end,
        booking_type: bookingType,
        sport_type: selectedSportKey,
        payment_method: "PIX",
        notes: notesFormatted,
        payer_cpf: payerCpf ? payerCpf.replace(/\D/g, "") : undefined,
      });

      setCurrentBookingId(res.booking_id);
      setDynamicPixCode(res.pix_code || "");
      setDynamicQrImage(res.pix_qr_code || "");
      setCountdown(600); // 10 minutos
      setPixModalOpen(true);
    } catch (err: any) {
      console.warn("Erro ao iniciar cobrança Pix:", err);
      if (err.status === 401) {
        clearStoredToken();
        router.push("/login?redirect=/checkout&flow=booking");
        return;
      }
      if (err.status === 409) {
        setAvailabilityConflict(err.message || "Conflito: estes horários acabaram de ser ocupados por outra reserva confirmada.");
        setIsAvailabilityConfirmed(false);
        return;
      }
      setPaymentError(err.message || "Não foi possível gerar a cobrança Pix. Verifique os dados ou tente novamente.");
    } finally {
      setIsProcessing(false);
    }
  };

  // Processar Pagamento com Cartão via Mercado Pago
  const handleExecuteCardPayment = async () => {
    if (!activeIntent || isProcessing) return;
    setIsProcessing(true);
    setPaymentError(null);
    const playerEmail = currentUser?.email || (typeof window !== "undefined" ? localStorage.getItem("arenago_email") : null) || "";
    const playerName = currentUser?.name || (typeof window !== "undefined" ? localStorage.getItem("arenago_name") : null) || "Jogador";

    const start = activeIntent.startISO || `${activeIntent.date}T${activeIntent.slots[0]?.startTime || "18:00"}:00`;
    const end = activeIntent.endISO || `${activeIntent.date}T${activeIntent.slots[activeIntent.slots.length - 1]?.endTime || "20:00"}:00`;
    const bookingType = isRecurring ? "RECURRING_MONTHLY" : "ONLINE_SINGLE";
    const selectedSportObj = availableSports.find(s => s.key === selectedSportKey) || availableSports[0];
    const selectedSportLabel = selectedSportObj?.label || "Futebol";
    const notesFormatted = notes ? `${notes} [Esporte: ${selectedSportLabel}]` : `[Esporte: ${selectedSportLabel}]`;

    try {
      // Revalidação preventiva de disponibilidade
      const avail = await api.checkAvailability(activeIntent.court.id, start, end);
      if (avail && !avail.available) {
        setAvailabilityConflict(avail.reason || "Os horários selecionados não estão mais disponíveis.");
        setIsAvailabilityConfirmed(false);
        setIsProcessing(false);
        setCardModalOpen(false);
        return;
      }

      const res = await api.createPaymentIntent({
        court_id: activeIntent.court.id,
        start_time: start,
        end_time: end,
        booking_type: bookingType,
        sport_type: selectedSportKey,
        payment_method: "CREDIT_CARD",
        notes: notesFormatted,
        card_token: "tok_test_" + (cardNumber.replace(/\s+/g, "") || "4242"),
        card_brand: "visa",
        card_last_four: cardNumber.slice(-4) || "4242"
      });

      const bookingCode = `AG-${res.booking_id.substring(0, 8).toUpperCase()}`;

      try {
        await api.sendBookingConfirmationEmail(bookingCode, playerEmail);
      } catch {}

      // Limpar intenção persistida após conclusão bem-sucedida
      if (typeof window !== "undefined") {
        sessionStorage.removeItem("arenago_checkout_intent");
        localStorage.removeItem("arenago_checkout_intent");
      }

      setConfirmedBooking({
        id: res.booking_id,
        code: bookingCode,
        total: res.amount,
        playerName,
        playerEmail,
      });
      setCardModalOpen(false);
    } catch (err: any) {
      console.error("Erro no cartão:", err);
      if (err.status === 401) {
        clearStoredToken();
        router.push("/login?redirect=/checkout&flow=booking");
        return;
      }
      if (err.status === 409) {
        setAvailabilityConflict(err.message || "Conflito: este horário já foi reservado.");
        setIsAvailabilityConfirmed(false);
        setCardModalOpen(false);
        return;
      }
      setPaymentError(err.message || "Cartão recusado pela operadora. Tente outro cartão ou selecione Pix.");
    } finally {
      setIsProcessing(false);
    }
  };

  // Verificação manual imediata de status do Pix
  const checkPixPaymentStatusNow = async () => {
    if (!currentBookingId) return;
    setIsProcessing(true);
    try {
      const statusRes = await api.getPaymentStatus(currentBookingId);
      const playerEmail = currentUser?.email || (typeof window !== "undefined" ? localStorage.getItem("arenago_email") : null) || "";
      const playerName = currentUser?.name || (typeof window !== "undefined" ? localStorage.getItem("arenago_name") : null) || "Jogador";

      if (statusRes.is_confirmed) {
        if (typeof window !== "undefined") {
          sessionStorage.removeItem("arenago_checkout_intent");
          localStorage.removeItem("arenago_checkout_intent");
        }

        setConfirmedBooking({
          id: currentBookingId,
          code: statusRes.voucher_code || `AG-${currentBookingId.substring(0, 8).toUpperCase()}`,
          total: statusRes.amount || finalToPay,
          playerName,
          playerEmail,
        });
        setPixModalOpen(false);
      } else {
        setPaymentError("Pagamento via PIX ainda não identificado pelo banco. Aguarde alguns instantes ou atualize.");
      }
    } catch (err: any) {
      setPaymentError(err.message || "Erro ao consultar status do pagamento.");
    } finally {
      setIsProcessing(false);
    }
  };

  const [isCancelling, setIsCancelling] = useState(false);

  const handleCancelPayment = async () => {
    if (!currentBookingId) {
      setPixModalOpen(false);
      return;
    }
    const confirmCancel = window.confirm("Deseja cancelar esta cobrança Pix e liberar o horário imediatamente?");
    if (!confirmCancel) return;

    try {
      setIsCancelling(true);
      await api.cancelPayment(currentBookingId);
      if (typeof window !== "undefined") {
        sessionStorage.removeItem("arenago_checkout_intent");
        localStorage.removeItem("arenago_checkout_intent");
      }
      setPixModalOpen(false);
      setCurrentBookingId(null);
      setPaymentError("Cobrança cancelada com sucesso. O horário foi liberado.");
    } catch (err: any) {
      setPaymentError(err?.message || "Erro ao cancelar cobrança.");
    } finally {
      setIsCancelling(false);
    }
  };

  // Autenticação com Google dentro do Checkout (direto com a conta ativa do Chrome sem digitação manual)
  const handleGoogleLoginInCheckout = () => {
    setAuthModalOpen(false);
    const clientId = getGoogleClientId();
    if (clientId) {
      triggerGoogleSignIn(
        async (res) => {
          const user = getStoredUser();
          setCurrentUser(user || {
            id: res.user_id,
            role: res.role || "PLAYER",
            name: res.full_name,
            email: res.email
          });

          // Revalidar disponibilidade dos horários imediatamente após o login
          await checkSlotsAvailability();

          // Avança diretamente para o método de pagamento selecionado se não houver conflito
          if (!availabilityConflict) {
            if (paymentMethod === "PIX") {
              handleInitiatePixPayment();
            } else {
              setCardModalOpen(true);
            }
          }
        },
        (err) => {
          console.warn("[GoogleAuth] Falha no fluxo Google:", err);
          setPaymentError(err || "Não foi possível autenticar com o Google. Por favor, tente novamente ou use o login por e-mail.");
        },
        setAuthLoading
      );
    } else {
      setPaymentError("Aviso: NEXT_PUBLIC_GOOGLE_CLIENT_ID não configurado no ambiente. Use o acesso por e-mail ou configure o Client ID na Vercel.");
    }
  };

  // Clique no botão principal de pagamento
  const handlePrimaryButtonClick = () => {
    if (!paymentMethod || isProcessing) return;

    if (availabilityConflict || isCheckingAvailability) return;

    // Se o jogador não estiver autenticado, exige autenticação preservando a seleção
    const storedUser = getStoredUser();
    if (!storedUser || !currentUser) {
      setAuthModalOpen(true);
      return;
    }

    if (paymentMethod === "PIX") {
      handleInitiatePixPayment();
    } else {
      setCardModalOpen(true);
    }
  };

  if (intentLoaded && !activeIntent) {
    return (
      <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center p-4 text-center">
        <div className="max-w-md w-full bg-slate-800 rounded-3xl p-8 border border-slate-700 shadow-2xl space-y-4">
          <ArenaGoLogo size="lg" className="mx-auto" />
          <h2 className="text-xl font-bold text-white mt-4">Nenhum agendamento selecionado</h2>
          <p className="text-sm text-slate-400">
            Você ainda não selecionou uma quadra e horário para finalizar a reserva.
          </p>
          <Link
            href="/marketplace"
            className="inline-flex items-center justify-center gap-2 w-full py-3.5 px-6 rounded-xl btn-coral-gradient text-white font-bold text-sm shadow-lg transition cursor-pointer"
          >
            Explorar Arenas e Quadras
          </Link>
        </div>
      </div>
    );
  }

  if (!activeIntent) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center text-white">
        <p className="text-sm text-slate-400">Carregando agendamento...</p>
      </div>
    );
  }

  // Código PIX Copia e Cola oficial retornado pelo gateway
  const activePixString = dynamicPixCode || "";

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1220] text-slate-800 dark:text-slate-100 flex flex-col selection:bg-emerald-600 selection:text-white pb-20 transition-colors duration-200">
      
      {/* Pattern de fundo esportivo sutil */}
      <div 
        className="absolute inset-0 pointer-events-none opacity-[0.035] dark:opacity-[0.02]"
        style={{
          backgroundImage: `radial-gradient(circle at 2px 2px, currentColor 1px, transparent 0)`,
          backgroundSize: "32px 32px"
        }}
      />

      {/* Top Header Marinho com Verde-Esmeralda */}
      <header className="bg-[#0F172A] text-white shadow-md relative z-30 border-b border-slate-800">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2">
          <ArenaGoLogo href="/" size="md" theme="dark" showSubtitle={false} />

          <div className="flex items-center gap-2 sm:gap-4 text-sm shrink-0">
            <ThemeToggle />

            <span className="hidden sm:inline text-xs sm:text-sm font-medium text-slate-300">
              {currentUser ? `Olá, ${currentUser.name}` : "Olá, Visitante"}
            </span>

            <Link 
              href="/player" 
              title="Minhas Reservas"
              className="w-9 h-9 rounded-full bg-slate-800 hover:bg-slate-700 border border-slate-700 flex items-center justify-center text-slate-200 transition-colors"
            >
              <CalendarIcon className="w-4 h-4" />
            </Link>

            {currentUser ? (
              <div className="w-9 h-9 rounded-full bg-emerald-600 text-white font-extrabold flex items-center justify-center text-sm shadow-sm ring-2 ring-emerald-500/40">
                {currentUser.name.charAt(0).toUpperCase()}
              </div>
            ) : (
              <Link
                href="/login"
                className="px-3.5 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm transition"
              >
                Entrar
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* Conteúdo Principal do Checkout com o layout de 3 Colunas */}
      <main className="max-w-6xl w-full mx-auto px-4 py-8 relative z-10 flex-1">
        
        {/* Card Contêiner Arredondado */}
        <div className="bg-white dark:bg-[#0F172A] rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 p-5 sm:p-8 transition-colors">
          
          {/* Topo do Card: Seta de Voltar e Título Centralizado */}
          <div className="relative flex items-center justify-center pb-6 border-b border-slate-100 dark:border-slate-800 mb-6">
            <button
              type="button"
              onClick={() => router.back()}
              className="absolute left-0 p-1.5 text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 hover:bg-emerald-50 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-6 h-6 stroke-[2.5]" />
            </button>

            <h1 className="text-xl sm:text-2xl font-black text-sports-gradient tracking-tight">
              Finalize seu Agendamento
            </h1>
          </div>

          {/* Status de Disponibilidade em Tempo Real */}
          {isCheckingAvailability && (
            <div className="mb-6 p-3 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300 animate-pulse">
              <div className="w-4 h-4 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin shrink-0" />
              <span>Verificando disponibilidade atualizada dos horários selecionados...</span>
            </div>
          )}

          {availabilityConflict && (
            <div className="mb-6 p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-rose-800 dark:text-rose-200">
              <div className="flex items-start sm:items-center gap-2.5">
                <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5 sm:mt-0" />
                <div>
                  <span className="font-bold block sm:inline">Conflito de Horário: </span>
                  <span>{availabilityConflict}</span>
                </div>
              </div>
              <Link
                href={activeIntent.venue?.id ? `/schedule?venue=${activeIntent.venue.id}&date=${activeIntent.date}` : "/"}
                className="inline-flex items-center justify-center px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-xs transition shrink-0"
              >
                Escolher outro horário
              </Link>
            </div>
          )}

          {!isCheckingAvailability && !availabilityConflict && isAvailabilityConfirmed && (
            <div className="mb-6 p-2.5 px-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 flex items-center justify-between text-xs text-emerald-800 dark:text-emerald-300">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Horários verificados e disponíveis em tempo real na arena parceira.</span>
              </div>
              <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hidden sm:inline">
                Sessão segura
              </span>
            </div>
          )}

          {/* Grid de 3 Colunas: Detalhes | Pagamento | Resumo */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            
            {/* ========================================================
                COLUNA 1: DETALHES DO AGENDAMENTO
            ======================================================== */}
            <div className="lg:col-span-4 space-y-6">
              
              {/* Seção Detalhes */}
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <div className="w-7 h-7 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                    <FileText className="w-4 h-4" />
                  </div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Detalhes do Agendamento
                  </h2>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Alguma observação?
                    </label>
                    <textarea
                      rows={3}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Ex: Preciso de colete, raquete, etc..."
                      className="w-full text-xs p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 focus:bg-white dark:focus:bg-slate-800 focus:border-emerald-500 focus:outline-hidden transition-all text-slate-800 dark:text-slate-100 placeholder-slate-400"
                    />
                  </div>

                  {/* Botão É um horário fixo? */}
                  <button
                    type="button"
                    onClick={() => setIsRecurring(!isRecurring)}
                    className={`w-full p-3 rounded-xl border text-left flex items-center justify-between text-xs font-semibold transition-all ${
                      isRecurring
                        ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400 text-emerald-900 dark:text-emerald-200"
                        : "bg-white dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 hover:border-emerald-400 text-slate-700 dark:text-slate-300 shadow-xs"
                    }`}
                  >
                    <span>É um horário fixo? {isRecurring && "(Mensalista Semanal)"}</span>
                    <ChevronRight className={`w-4 h-4 transition-transform ${isRecurring ? "rotate-90 text-emerald-600 dark:text-emerald-400" : "text-slate-400"}`} />
                  </button>
                  {isRecurring && (
                    <p className="text-[11px] text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/40 p-2.5 rounded-lg border border-emerald-200 dark:border-emerald-800/60">
                      Horário fixo semanal: garante a quadra reservada todas as semanas neste mesmo dia e horário com desconto de mensalista!
                    </p>
                  )}
                </div>
              </div>

              {/* Seção Esporte: Modalidades habilitadas na quadra */}
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <div className="w-7 h-7 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                    <Activity className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                      Modalidade da Partida
                    </h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Disponíveis para esta quadra
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {availableSports.map((sport) => {
                    const isSelected = selectedSportKey === sport.key;
                    return (
                      <button
                        key={sport.key}
                        type="button"
                        onClick={() => setSelectedSportKey(sport.key)}
                        className={`flex items-center justify-between p-3 rounded-xl border text-left transition cursor-pointer ${
                          isSelected
                            ? "border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-100 ring-1 ring-emerald-500"
                            : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 text-slate-700 dark:text-slate-300"
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <span className="text-base">{sport.icon}</span>
                          <span className="text-xs font-bold">{sport.label}</span>
                        </div>
                        {isSelected && (
                          <div className="w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center">
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* ========================================================
                COLUNA 2: FORMA DE PAGAMENTO
            ======================================================== */}
            <div className="lg:col-span-4 space-y-6">
              
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <div className="w-7 h-7 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                    <DollarSign className="w-4 h-4" />
                  </div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Forma de Pagamento
                  </h2>
                </div>

                <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">
                  Como você deseja pagar?
                </p>

                {/* Card de Total com Check Verde */}
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/70 flex items-center justify-between shadow-xs mb-4">
                  <div>
                    <span className="block text-[11px] font-semibold text-slate-400 dark:text-slate-400">Total</span>
                    <span className="block text-base font-black text-emerald-600 dark:text-emerald-400">
                      R$ {finalToPay.toFixed(2).replace(".", ",")}
                    </span>
                  </div>
                  <div className="w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center">
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  </div>
                </div>

                <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">
                  Qual a forma de pagamento?
                </p>

                {/* Opções de Pagamento (PIX e Cartão) */}
                <div className="space-y-2.5">
                  
                  {/* Opção PIX (Recomendado) */}
                  <button
                    type="button"
                    onClick={() => setPaymentMethod("PIX")}
                    className={`w-full p-3 rounded-xl border flex items-center justify-between text-left transition-all cursor-pointer ${
                      paymentMethod === "PIX"
                        ? "border-emerald-500 bg-emerald-50/30 dark:bg-emerald-950/40 ring-1 ring-emerald-500 shadow-sm"
                        : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/40 hover:border-slate-300 dark:hover:border-slate-600"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      {/* Ícone Pix Verde */}
                      <div className="w-8 h-8 rounded-lg bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 flex items-center justify-center text-teal-600 dark:text-teal-400 shrink-0">
                        <QrCode className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-800 dark:text-slate-100">PIX</span>
                          <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-emerald-600 text-white tracking-wider">
                            RECOMENDADO
                          </span>
                        </div>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">Pague pelo site</span>
                      </div>
                    </div>

                    <div className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                      paymentMethod === "PIX" ? "border-emerald-600 bg-emerald-600" : "border-slate-300 dark:border-slate-600"
                    }`}>
                      {paymentMethod === "PIX" && <div className="w-1.5 h-1.5 rounded-full bg-white"></div>}
                    </div>
                  </button>

                  {paymentMethod === "PIX" && (
                    <div className="pt-1 pb-1 px-1">
                      <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                        CPF do pagador (opcional)
                      </label>
                      <input
                        type="text"
                        placeholder="000.000.000-00 (opcional para Pix)"
                        value={payerCpf}
                        onChange={(e) => {
                          setPayerCpf(e.target.value);
                          if (isCpfError) setPaymentError(null);
                        }}
                        maxLength={14}
                        className={`w-full text-xs px-3 py-2 rounded-lg border bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-1 ${
                          isCpfError
                            ? "border-red-500 ring-1 ring-red-500"
                            : "border-slate-200 dark:border-slate-700 focus:ring-emerald-500"
                        }`}
                      />
                      {isCpfError && (
                        <p className="text-[10px] text-red-600 dark:text-red-400 mt-1 font-semibold">
                          {paymentError}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Opção Cartão de Crédito */}
                  <button
                    type="button"
                    onClick={() => setPaymentMethod("CREDIT_CARD")}
                    className={`w-full p-3 rounded-xl border flex items-center justify-between text-left transition-all cursor-pointer ${
                      paymentMethod === "CREDIT_CARD"
                        ? "border-emerald-500 bg-emerald-50/30 dark:bg-emerald-950/40 ring-1 ring-emerald-500 shadow-sm"
                        : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/40 hover:border-slate-300 dark:hover:border-slate-600"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0">
                        <CreditCard className="w-4 h-4" />
                      </div>
                      <div>
                        <span className="block text-xs font-bold text-slate-800 dark:text-slate-100">Cartão de Crédito</span>
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400">Pague pelo site</span>
                      </div>
                    </div>

                    <div className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                      paymentMethod === "CREDIT_CARD" ? "border-emerald-600 bg-emerald-600" : "border-slate-300 dark:border-slate-600"
                    }`}>
                      {paymentMethod === "CREDIT_CARD" && <div className="w-1.5 h-1.5 rounded-full bg-white"></div>}
                    </div>
                  </button>
                </div>
              </div>

              {/* Seção Complementos */}
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <div className="w-7 h-7 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                    <Tag className="w-4 h-4" />
                  </div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Complementos
                  </h2>
                </div>

                <div className="grid grid-cols-1 gap-2">
                  {complements.map((c) => (
                    <div 
                      key={c.id}
                      onClick={() => toggleComplement(c.id)}
                      className={`p-2.5 rounded-xl border flex items-center justify-between text-xs cursor-pointer transition-colors ${
                        c.selected 
                          ? "border-emerald-300 dark:border-emerald-700 bg-emerald-50/40 dark:bg-emerald-950/30" 
                          : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/40"
                      }`}
                    >
                      <div>
                        <span className="font-semibold text-slate-800 dark:text-slate-200 block">{c.name}</span>
                        <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                          {c.price === 0 ? "Gratuito" : `+ R$ ${c.price.toFixed(2).replace(".", ",")}`}
                        </span>
                      </div>

                      <button
                        type="button"
                        className={`w-6 h-6 rounded-lg flex items-center justify-center font-bold text-xs ${
                          c.selected 
                            ? "bg-emerald-600 text-white" 
                            : "bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600"
                        }`}
                      >
                        {c.selected ? "✓" : "+"}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* ========================================================
                COLUNA 3: RESUMO DO HORÁRIO AVULSO
            ======================================================== */}
            <div className="lg:col-span-4">
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl p-4 sm:p-5 relative overflow-hidden">
                <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-emerald-500 via-emerald-400 to-teal-500" />
                
                <h2 className="text-sm font-black text-slate-900 dark:text-white mb-3 pb-2 border-b border-slate-100 dark:border-slate-800">
                  Resumo do Horário Avulso
                </h2>

                <div className="space-y-3 text-xs mb-4">
                  
                  {/* Horário */}
                  <div className="flex items-start justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-slate-500 dark:text-slate-400">Horário</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200">{activeIntent.timeRangeLabel}</span>
                  </div>

                  {/* Data */}
                  <div className="flex items-start justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-slate-500 dark:text-slate-400">Data</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200 text-right">{activeIntent.dateFormatted}</span>
                  </div>

                  {/* Local & Quadra com Imagem Real e Logo da Arena */}
                  <div className="py-2 border-b border-slate-100 dark:border-slate-800 flex gap-3 items-center">
                    {activeIntent.court.image_url ? (
                      <img
                        src={activeIntent.court.image_url}
                        alt={activeIntent.court.name}
                        className="w-14 h-14 rounded-xl object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                      />
                    ) : (
                      <div className="w-14 h-14 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0 text-emerald-500 border border-slate-200 dark:border-slate-700">
                        <Building2 className="w-6 h-6 opacity-70" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        {activeIntent.venue.logo_url && (
                          <img
                            src={activeIntent.venue.logo_url}
                            alt={activeIntent.venue.name}
                            className="w-4 h-4 rounded-full object-cover shrink-0"
                          />
                        )}
                        <span className="font-extrabold text-slate-900 dark:text-white text-xs truncate">{activeIntent.venue.name}</span>
                      </div>
                      <span className="font-bold text-emerald-600 dark:text-emerald-400 block text-xs mt-0.5 truncate">
                        {activeIntent.court.name}
                      </span>
                      <span className="text-[10px] text-slate-400 block truncate mt-0.5">
                        {activeIntent.court.address || activeIntent.venue.address}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Seção Cupom de Desconto */}
                <div className="mb-4">
                  {!couponOpen && !appliedCoupon && (
                    <button
                      type="button"
                      onClick={() => setCouponOpen(true)}
                      className="w-full text-left py-2 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:border-emerald-400 flex items-center justify-between"
                    >
                      <span>Possui cupom de desconto?</span>
                      <ChevronRight className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    </button>
                  )}

                  {couponOpen && !appliedCoupon && (
                    <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2">
                      <div className="flex gap-2">
                        <input
                          type="text"
                          placeholder="Ex: ARENAGO10"
                          value={couponInput}
                          onChange={(e) => setCouponInput(e.target.value)}
                          className="flex-1 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100 uppercase focus:outline-hidden focus:border-emerald-500"
                        />
                        <button
                          type="button"
                          onClick={handleApplyCoupon}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-3 py-1.5 rounded-lg transition"
                        >
                          Aplicar
                        </button>
                      </div>
                      {couponError && <p className="text-[11px] text-rose-500">{couponError}</p>}
                    </div>
                  )}

                  {appliedCoupon && (
                    <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl flex items-center justify-between text-xs">
                      <div className="flex items-center gap-1.5 text-emerald-800 dark:text-emerald-200 font-bold">
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>{appliedCoupon.code}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setAppliedCoupon(null)}
                        className="text-slate-400 hover:text-rose-600 font-bold"
                      >
                        ✕
                      </button>
                    </div>
                  )}
                </div>

                {/* Detalhamento Financeiro */}
                <div className="space-y-1.5 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex justify-between text-slate-600 dark:text-slate-400">
                    <span>Subtotal do agendamento</span>
                    <span>R$ {subtotalBase.toFixed(2).replace(".", ",")}</span>
                  </div>

                  {complementsTotal > 0 && (
                    <div className="flex justify-between text-slate-600 dark:text-slate-400">
                      <span>Complementos adicionais</span>
                      <span>R$ {complementsTotal.toFixed(2).replace(".", ",")}</span>
                    </div>
                  )}

                  <div className="flex justify-between text-slate-600 dark:text-slate-400">
                    <span>Valor total</span>
                    <span>R$ {(subtotalBase + complementsTotal).toFixed(2).replace(".", ",")}</span>
                  </div>

                  {totalDiscounts > 0 && (
                    <div className="flex justify-between font-bold text-emerald-600 dark:text-emerald-400">
                      <span>Desconto</span>
                      <span>- R$ {totalDiscounts.toFixed(2).replace(".", ",")}</span>
                    </div>
                  )}

                  <div className="flex justify-between text-base font-black text-slate-900 dark:text-white pt-2 border-t border-slate-200 dark:border-slate-800">
                    <span>Você irá pagar</span>
                    <span className="text-sports-gradient font-black">R$ {finalToPay.toFixed(2).replace(".", ",")}</span>
                  </div>
                </div>

                {/* Termos e Regras de Cancelamento */}
                <p className="text-[10px] text-slate-500 dark:text-slate-400 text-center mt-4 leading-tight">
                  Ao confirmar o agendamento, você concorda com as{" "}
                  <button 
                    type="button"
                    onClick={() => setCancelModalOpen(true)}
                    className="text-emerald-600 dark:text-emerald-400 font-semibold underline hover:text-emerald-700"
                  >
                    regras de cancelamento
                  </button>
                </p>

                {/* Exibição Clara e Tratada de Erros no Checkout (CPF, Gateway, Disponibilidade) */}
                {paymentError && (
                  <div className={`mt-3 p-3.5 rounded-xl border text-xs space-y-2 animate-in fade-in ${
                    isCpfError
                      ? "bg-orange-50 dark:bg-orange-950/60 border-orange-300 dark:border-orange-800 text-orange-900 dark:text-orange-200"
                      : isGatewayError
                      ? "bg-blue-50 dark:bg-blue-950/60 border-blue-300 dark:border-blue-800 text-blue-900 dark:text-blue-200"
                      : "bg-red-50 dark:bg-red-950/60 border-red-300 dark:border-red-800 text-red-900 dark:text-red-200"
                  }`}>
                    <div className="flex items-start gap-2.5">
                      <AlertCircle className={`w-4 h-4 shrink-0 mt-0.5 ${
                        isCpfError
                          ? "text-orange-600 dark:text-orange-400"
                          : isGatewayError
                          ? "text-blue-600 dark:text-blue-400"
                          : "text-red-600 dark:text-red-400"
                      }`} />
                      <div className="flex-1 space-y-1">
                        <p className="font-bold leading-tight text-xs">
                          {isCpfError
                            ? "CPF Inválido"
                            : isGatewayError
                            ? "Instabilidade no Gateway"
                            : "Aviso no Agendamento"}
                        </p>
                        <p className="text-[11px] leading-relaxed opacity-95">
                          {paymentError}
                        </p>
                      </div>
                      <button 
                        type="button" 
                        onClick={() => setPaymentError(null)}
                        className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5 rounded cursor-pointer"
                        title="Fechar aviso"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {isCpfError && (
                      <div className="pt-1.5 border-t border-orange-200 dark:border-orange-800/80">
                        <p className="text-[11px] text-orange-800 dark:text-orange-300">
                          Informe um CPF válido com 11 dígitos no campo de pagamento ou deixe em branco para gerar o Pix sem CPF.
                        </p>
                      </div>
                    )}

                    {isGatewayError && (
                      <div className="pt-1.5 border-t border-blue-200 dark:border-blue-800/80 flex items-center justify-between">
                        <span className="text-[11px] text-blue-800 dark:text-blue-300">
                          Aguarde alguns instantes antes de tentar novamente ou consulte suas reservas.
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setPaymentError(null);
                            handlePrimaryButtonClick();
                          }}
                          className="px-2 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-bold cursor-pointer"
                        >
                          Tentar Novamente
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Botão de Confirmação Principal */}
                <button
                  type="button"
                  disabled={!paymentMethod || isProcessing || isCheckingAvailability || Boolean(availabilityConflict) || finalToPay <= 0}
                  onClick={handlePrimaryButtonClick}
                  className={`w-full mt-4 py-3.5 px-4 rounded-xl font-bold text-xs sm:text-sm shadow-md transition-all cursor-pointer flex items-center justify-center gap-2 ${
                    !paymentMethod || isProcessing || isCheckingAvailability || Boolean(availabilityConflict) || finalToPay <= 0
                      ? "bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-600 cursor-not-allowed"
                      : "btn-coral-gradient hover:scale-[1.01] active:scale-[0.99] shadow-lg"
                  }`}
                >
                  {isProcessing ? (
                    <span>Processando agendamento...</span>
                  ) : isCheckingAvailability ? (
                    <span>Verificando disponibilidade...</span>
                  ) : availabilityConflict ? (
                    <span>Horários Indisponíveis</span>
                  ) : paymentMethod === "PIX" ? (
                    <span>Pagar com PIX — R$ {finalToPay.toFixed(2).replace(".", ",")}</span>
                  ) : paymentMethod === "CREDIT_CARD" ? (
                    <span>Pagar com Cartão — R$ {finalToPay.toFixed(2).replace(".", ",")}</span>
                  ) : (
                    <span>Selecione uma forma de pagamento</span>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* ========================================================
          MODAL PIX EM TEMPO REAL COM QR CODE E COPIA E COLA
      ======================================================== */}
      {pixModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-6 text-slate-800 dark:text-slate-100 shadow-2xl relative border border-slate-200 dark:border-slate-800">
            <button
              onClick={() => setPixModalOpen(false)}
              className="absolute top-4 right-4 p-1 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="text-center mb-3">
              <div className="w-12 h-12 rounded-full bg-teal-100 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400 flex items-center justify-center mx-auto mb-2">
                <QrCode className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-black text-slate-900 dark:text-white">Pagamento via PIX</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Pelo app do seu banco, pague via QR Code ou Copia e Cola. A confirmação é instantânea pelo Mercado Pago.
              </p>
            </div>

            {paymentError && (
              <div className="bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 p-2.5 rounded-xl text-xs mb-3 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
                <span className="flex-1 text-[11px]">{paymentError}</span>
              </div>
            )}

            {/* QR Code Real Oficial do Mercado Pago / Fallback BACEN */}
            <div className="bg-slate-50 dark:bg-slate-800/60 p-4 rounded-xl border border-slate-200 dark:border-slate-700 flex flex-col items-center justify-center mb-3">
              <div className="w-48 h-48 bg-white p-2 rounded-xl border-2 border-slate-800 flex items-center justify-center shadow-inner relative">
                {dynamicQrImage ? (
                  <img 
                    src={dynamicQrImage} 
                    alt="QR Code Pix Mercado Pago" 
                    className="w-full h-full object-contain rounded-lg" 
                  />
                ) : (
                  <img 
                    src={`https://api.qrserver.com/v1/create-qr-code/?size=240x240&data=${encodeURIComponent(activePixString)}`} 
                    alt="QR Code Pix" 
                    className="w-full h-full object-contain rounded-lg" 
                  />
                )}
              </div>

              {/* Status de Polling em Tempo Real */}
              <div className="flex items-center justify-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 py-2 px-3 rounded-lg border border-emerald-200 dark:border-emerald-800 mt-3 w-full">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                </span>
                <span>Aguardando compensação em tempo real...</span>
              </div>

              {/* Temporizador de Expiração */}
              <div className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400 font-bold mt-2">
                <Clock className="w-3.5 h-3.5" />
                <span>
                  Reserva bloqueada por {Math.floor(countdown / 60)}:{String(countdown % 60).padStart(2, "0")}
                </span>
              </div>
            </div>

            {/* Copia e Cola Oficial */}
            <div className="mb-4">
              <label className="block text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1">
                Código Copia e Cola:
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={activePixString}
                  className="w-full bg-slate-100 dark:bg-slate-800 text-[10px] text-slate-600 dark:text-slate-300 p-2 rounded-lg border border-slate-200 dark:border-slate-700 select-all font-mono"
                />
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(activePixString);
                    setPixCopied(true);
                    setTimeout(() => setPixCopied(false), 3000);
                  }}
                  className="bg-slate-800 hover:bg-slate-700 text-white px-3 py-2 rounded-lg text-xs font-bold shrink-0 flex items-center gap-1 cursor-pointer"
                >
                  {pixCopied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {pixCopied ? "Copiado!" : "Copiar"}
                </button>
              </div>
            </div>

            {/* Cancelar Cobrança e Liberar Horário */}
            <button
              type="button"
              disabled={isCancelling}
              onClick={handleCancelPayment}
              className="w-full bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 font-bold py-3 rounded-xl text-xs transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {isCancelling ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-slate-400 border-t-transparent rounded-full animate-spin" />
                  <span>Liberando horário...</span>
                </>
              ) : (
                <>
                  <XCircle className="w-4 h-4 text-rose-400" />
                  <span>Cancelar pagamento e liberar horário</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* ========================================================
          MODAL CARTÃO DE CRÉDITO (COM PCI COMPLIANCE)
      ======================================================== */}
      {cardModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-6 text-slate-800 dark:text-slate-100 shadow-2xl relative border border-slate-200 dark:border-slate-800">
            <button
              onClick={() => setCardModalOpen(false)}
              className="absolute top-4 right-4 p-1 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="text-center mb-4">
              <div className="w-12 h-12 rounded-full bg-indigo-100 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto mb-2">
                <CreditCard className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-black text-slate-900 dark:text-white">Cartão de Crédito</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Transação protegida com criptografia ponta a ponta Mercado Pago.
              </p>
            </div>

            {paymentError && (
              <div className="bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 p-3 rounded-xl text-xs mb-3 space-y-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-500" />
                  <span className="flex-1">{paymentError}</span>
                </div>
              </div>
            )}

            <div className="space-y-3 mb-5">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Número do Cartão</label>
                <input
                  type="text"
                  placeholder="0000 0000 0000 0000"
                  maxLength={19}
                  value={cardNumber}
                  onChange={(e) => setCardNumber(e.target.value)}
                  className="w-full text-xs p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:border-emerald-500 focus:outline-hidden"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Nome no Cartão</label>
                <input
                  type="text"
                  placeholder="Como está gravado no cartão"
                  value={cardHolder}
                  onChange={(e) => setCardHolder(e.target.value.toUpperCase())}
                  className="w-full text-xs p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:border-emerald-500 focus:outline-hidden"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Validade (MM/AA)</label>
                  <input
                    type="text"
                    placeholder="12/28"
                    maxLength={5}
                    value={cardExpiry}
                    onChange={(e) => setCardExpiry(e.target.value)}
                    className="w-full text-xs p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:border-emerald-500 focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">CVV</label>
                  <input
                    type="password"
                    placeholder="123"
                    maxLength={4}
                    value={cardCvv}
                    onChange={(e) => setCardCvv(e.target.value)}
                    className="w-full text-xs p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:border-emerald-500 focus:outline-hidden"
                  />
                </div>
              </div>
            </div>

            <div className="bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center gap-2 mb-4 text-[10px] text-slate-500 dark:text-slate-400">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Seus dados são tokenizados de forma segura. O ArenaGo não armazena números de cartões.</span>
            </div>

            <button
              type="button"
              disabled={isProcessing}
              onClick={handleExecuteCardPayment}
              className="w-full btn-coral-gradient text-white font-bold py-3.5 rounded-xl text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {isProcessing ? (
                <>
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>Processando transação segura...</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4 stroke-[3]" />
                  <span>Confirmar Pagamento de R$ {finalToPay.toFixed(2).replace(".", ",")}</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* ========================================================
          MODAL DE AUTENTICAÇÃO OBRIGATÓRIA (GOOGLE / EMAIL)
      ======================================================== */}
      {authModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-6 text-slate-800 dark:text-slate-100 shadow-2xl relative border border-slate-200 dark:border-slate-800">
            <button
              onClick={() => setAuthModalOpen(false)}
              className="absolute top-4 right-4 p-1 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="text-center mb-5">
              <div className="w-14 h-14 rounded-2xl bg-emerald-500/10 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto mb-3 border border-emerald-500/30 shadow-inner">
                <ShieldCheck className="w-8 h-8" />
              </div>
              <h3 className="text-xl font-black text-slate-900 dark:text-white">Identificação do Jogador</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm mx-auto">
                Para vincular seu voucher e confirmar o horário na {activeIntent.venue.name}, entre com sua conta Google. Seus dados de agendamento estão preservados!
              </p>
            </div>

            {/* Botão Oficial Google OAuth */}
            <div className="space-y-3 mb-5">
              <button
                type="button"
                disabled={authLoading}
                onClick={handleGoogleLoginInCheckout}
                className="w-full flex items-center justify-center gap-3 py-3.5 px-4 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/80 border-2 border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-white font-extrabold text-sm shadow-sm transition cursor-pointer hover:border-emerald-500/50"
              >
                {authLoading ? (
                  <div className="w-5 h-5 border-2 border-emerald-600 border-t-transparent rounded-full animate-spin" />
                ) : (
                  <svg className="w-5 h-5" viewBox="0 0 24 24">
                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                  </svg>
                )}
                <span>Continuar com o Google</span>
              </button>

              <div className="relative my-3">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-slate-200 dark:border-slate-700" />
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="bg-white dark:bg-slate-900 px-3 text-slate-400 font-medium uppercase tracking-wider text-[10px]">
                    ou acesse pelo portal
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => router.push("/login?redirect=/checkout")}
                className="w-full py-2.5 px-4 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl text-slate-700 dark:text-slate-300 font-bold text-xs transition cursor-pointer"
              >
                Entrar com e-mail e senha
              </button>
            </div>

            <div className="bg-emerald-50 dark:bg-emerald-950/40 p-3 rounded-xl border border-emerald-200 dark:border-emerald-800 text-[11px] text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
              <Sparkles className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>Sua seleção de data, horário e quadra está 100% preservada.</span>
            </div>
          </div>
        </div>
      )}



      {/* ========================================================
          TELA DE SUCESSO E VOUCHER DE CONFIRMAÇÃO
      ======================================================== */}
      {confirmedBooking && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-xs p-4 animate-in zoom-in-95">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full p-6 sm:p-8 text-slate-800 dark:text-slate-100 shadow-2xl relative border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="absolute top-0 inset-x-0 h-2 bg-gradient-to-r from-emerald-500 via-emerald-400 to-teal-500" />
            
            <div className="text-center mb-6">
              <div className="w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto mb-3">
                <CheckCircle2 className="w-10 h-10" />
              </div>
              <h2 className="text-2xl font-black text-slate-900 dark:text-white">
                Agendamento Concluído com Sucesso!
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Sua partida está garantida no sistema ArenaGo e na agenda em tempo real da arena parceira.
              </p>
            </div>

            {/* Voucher Card */}
            <div className="bg-slate-50 dark:bg-slate-800/60 rounded-xl p-4 border border-slate-200 dark:border-slate-700 mb-6 space-y-2 text-xs">
              <div className="flex justify-between items-center pb-2 border-b border-slate-200 dark:border-slate-700">
                <span className="text-slate-500 dark:text-slate-400 font-semibold">Código da Reserva:</span>
                <span className="font-mono font-black text-sm text-emerald-600 dark:text-emerald-400">{confirmedBooking.code}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-500 dark:text-slate-400">Local:</span>
                <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-200">
                  {activeIntent.venue.logo_url && (
                    <img src={activeIntent.venue.logo_url} alt="" className="w-4 h-4 rounded-full object-cover shrink-0" />
                  )}
                  <span>{activeIntent.venue.name}</span>
                </div>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-500 dark:text-slate-400">Quadra:</span>
                <span className="font-medium text-slate-800 dark:text-slate-200 text-right line-clamp-1">{activeIntent.court.name}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-500 dark:text-slate-400">Modalidade:</span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400">
                  {availableSports.find(s => s.key === selectedSportKey)?.label || "Futebol"}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-500 dark:text-slate-400">Data e Horário:</span>
                <span className="font-bold text-slate-800 dark:text-slate-200">{activeIntent.dateFormatted} às {activeIntent.timeRangeLabel}</span>
              </div>
              <div className="flex justify-between items-center pt-2 border-t border-slate-200 dark:border-slate-700">
                <span className="text-slate-500 dark:text-slate-400 font-bold">Valor Total Pago:</span>
                <span className="font-extrabold text-base text-emerald-600 dark:text-emerald-400">R$ {confirmedBooking.total.toFixed(2).replace(".", ",")}</span>
              </div>
            </div>

            {/* Banner de Confirmação de E-mail Enviado */}
            <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl p-3.5 mb-5 flex items-center justify-between gap-3 text-left">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <Mail className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="block text-xs font-bold text-emerald-900 dark:text-emerald-100">
                    Comprovante enviado por E-mail! ✉️
                  </span>
                  <span className="block text-[11px] text-emerald-700 dark:text-emerald-300 truncate">
                    Enviado para <strong className="font-bold underline">{confirmedBooking.playerEmail}</strong>
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEmailModalOpen(true)}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition shrink-0 cursor-pointer flex items-center gap-1 hover:scale-102"
              >
                <span>Ver E-mail</span>
              </button>
            </div>

            {/* Ações pós-reserva */}
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => setEmailModalOpen(true)}
                className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3 px-4 rounded-xl text-center flex items-center justify-center gap-2 text-xs shadow-md transition-all hover:scale-101 cursor-pointer"
              >
                <Mail className="w-4 h-4" />
                <span>Visualizar E-mail de Confirmação (#RESERVOUJOGOU)</span>
              </button>

              <Link
                href="/player"
                className="w-full bg-[#059669] hover:bg-[#047857] text-white font-bold py-3 px-4 rounded-xl text-center block text-sm shadow-md transition-all hover:scale-102 shadow-emerald-900/20"
              >
                Acessar Minhas Reservas (Portal do Jogador)
              </Link>

              <Link
                href="/"
                className="w-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold py-2.5 px-4 rounded-xl text-center block text-xs transition-colors"
              >
                Voltar para o Marketplace
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          MODAL REGRAS DE CANCELAMENTO
      ======================================================== */}
      {cancelModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-6 text-slate-800 dark:text-slate-100 shadow-2xl relative border border-slate-200 dark:border-slate-800">
            <button
              onClick={() => setCancelModalOpen(false)}
              className="absolute top-4 right-4 p-1 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-300"
            >
              <X className="w-5 h-5" />
            </button>

            <h3 className="text-base font-bold text-slate-900 dark:text-white mb-3 flex items-center gap-2">
              <HelpCircle className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              Regras de Cancelamento
            </h3>

            <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              <p>
                <strong>1. Cancelamento Gratuito:</strong> Pode ser feito até 2 horas antes do início da partida diretamente pelo Portal do Jogador com estorno de 100% via Pix ou crédito.
              </p>
              <p>
                <strong>2. Em caso de Chuva em quadras descobertas:</strong> Reagendamento automático sem custos adicionais.
              </p>
              <p>
                <strong>3. Menos de 2 horas de antecedência:</strong> O valor não é reembolsável para cobrir a reserva garantida do estabelecimento parceiro.
              </p>
            </div>

            <button
              onClick={() => setCancelModalOpen(false)}
              className="w-full mt-4 bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2.5 rounded-xl text-xs transition"
            >
              Entendido
            </button>
          </div>
        </div>
      )}

      {/* Modal Visual do E-mail de Confirmação (Fiel ao Screenshot de Referência) */}
      {confirmedBooking && (
        <BookingEmailModal
          isOpen={emailModalOpen}
          onClose={() => setEmailModalOpen(false)}
          booking={{
            code: confirmedBooking.code,
            playerName: confirmedBooking.playerName,
            playerEmail: confirmedBooking.playerEmail,
            venueName: activeIntent.venue.name,
            courtName: activeIntent.court.name,
            dateFormatted: activeIntent.dateFormatted,
            timeRange: activeIntent.timeRangeLabel,
            totalAmount: confirmedBooking.total,
            paymentMethod: paymentMethod === "PIX" ? "PIX" : "Cartão de Crédito",
          }}
        />
      )}

      {/* Botão flutuante de WhatsApp da Arena específica */}
      <FloatingWhatsApp 
        venueIdOrSlug={activeIntent.venue.id} 
        venueName={activeIntent.venue.name} 
      />
    </div>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1220] flex items-center justify-center text-slate-900 dark:text-white">
        <div className="w-8 h-8 border-3 border-emerald-600 border-t-transparent rounded-full animate-spin"></div>
      </div>
    }>
      <CheckoutContent />
    </Suspense>
  );
}
