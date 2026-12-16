"use client";

import { useEffect, useState, useMemo, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { 
  Calendar as CalendarIcon, 
  Clock, 
  MapPin, 
  Star, 
  ChevronLeft, 
  ChevronRight, 
  CheckCircle2, 
  Sparkles, 
  Trophy, 
  ShieldCheck, 
  Repeat, 
  Zap, 
  ArrowRight,
  Info,
  Layers,
  Filter,
  ExternalLink,
  MessageCircle,
  Wifi,
  Car,
  Coffee,
  Droplets,
  Flame,
  Sun,
  Moon,
  Share2,
  Check,
  AlertCircle,
  Building2,
  Heart,
  FileText
} from "lucide-react";
import { api, Venue, Court, VenueScheduleResponse, getStoredUser } from "@/lib/api";
import { formatCurrency, translateSportType, translateSurface } from "@/lib/utils";
import { FloatingWhatsApp } from "@/components/FloatingWhatsApp";
import { SafeImage } from "@/components/SafeImage";
import { ArenaGoMark } from "@/components/ArenaGoLogo";
import { triggerGoogleSignIn } from "@/lib/googleAuth";
import { getOfficialSupportWhatsAppUrl } from "@/lib/utils";

// Modalidades esportivas e imagens oficiais padronizadas para as quadras
const SPORT_IMAGES: Record<string, string> = {
  BEACH_TENNIS: "https://images.unsplash.com/photo-1595435934249-5df7ed86e1c0?auto=format&fit=crop&w=1200&q=80",
  FUTEBOL: "https://images.unsplash.com/photo-1575361204480-aadea25e6e68?auto=format&fit=crop&w=1200&q=80",
  VOLEI: "https://images.unsplash.com/photo-1612872087720-bb876e2e67d1?auto=format&fit=crop&w=1200&q=80",
  PADEL: "https://images.unsplash.com/photo-1554068865-24cecd4e34b8?auto=format&fit=crop&w=1200&q=80",
  FUTSAL: "https://images.unsplash.com/photo-1574629810360-7efbbe195018?auto=format&fit=crop&w=1200&q=80",
  DEFAULT: "https://images.unsplash.com/photo-1534438327276-14e5300c3a48?auto=format&fit=crop&w=1200&q=80"
};

const getCourtImage = (sportType: string = "", courtName: string = ""): string => {
  const normalized = (sportType + " " + courtName).toLowerCase();
  if (normalized.includes("beach") || normalized.includes("areia") || normalized.includes("futevôlei")) {
    return SPORT_IMAGES.BEACH_TENNIS;
  }
  if (normalized.includes("padel")) {
    return SPORT_IMAGES.PADEL;
  }
  if (normalized.includes("vôlei") || normalized.includes("volei")) {
    return SPORT_IMAGES.VOLEI;
  }
  if (normalized.includes("futsal")) {
    return SPORT_IMAGES.FUTSAL;
  }
  if (normalized.includes("futebol") || normalized.includes("society") || normalized.includes("campo")) {
    return SPORT_IMAGES.FUTEBOL;
  }
  return SPORT_IMAGES.DEFAULT;
};

const getCourtCoverUrl = (
  court?: Partial<Court> | null,
  schedCourt?: { image_url?: string | null; images?: string[] } | null
): string | undefined => {
  if (!court) return schedCourt?.image_url || undefined;
  const firstImg =
    Array.isArray(court.images) && court.images.length > 0
      ? typeof court.images[0] === "string"
        ? court.images[0]
        : court.images[0]?.image_url
      : undefined;
  return court.primary_image_url || firstImg || court.image_url || schedCourt?.image_url || undefined;
};

// Comodidades do complexo com ícones oficiais
const VENUE_AMENITIES = [
  { icon: Droplets, title: "Vestiários Climatizados", desc: "Chuveiros quentes individuais e lockers seguros" },
  { icon: Car, title: "Estacionamento Privativo", desc: "Vagas gratuitas e monitoradas para clientes" },
  { icon: Coffee, title: "Bar & Gastronomia", desc: "Açaí, bebidas esportivas, chopp e lanches artesanais" },
  { icon: Wifi, title: "Wi-Fi 5G Gratuito", desc: "Conexão de alta velocidade em todas as áreas" },
  { icon: Zap, title: "Iluminação LED Pro", desc: "Iluminação especial para transmissão e jogos noturnos" },
  { icon: Flame, title: "Área de Churrasco", desc: "Espaço gourmet para confraternizações e aniversários" },
  { icon: Trophy, title: "Aluguel de Material", desc: "Raquetes de beach tennis, bolas e coletes oficiais" },
  { icon: ShieldCheck, title: "Segurança 24h", desc: "Circuito interno de câmeras e controle de acesso" },
];

function ScheduleContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const venueParam = searchParams.get("venue") || searchParams.get("venue_id");
  const courtParam = searchParams.get("court_id") || searchParams.get("court");

  const [venues, setVenues] = useState<Venue[]>([]);
  const [selectedVenue, setSelectedVenue] = useState<Venue | null>(null);
  const [selectedCourtId, setSelectedCourtId] = useState<string>("ALL");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<"NOT_FOUND" | "SERVER_ERROR" | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  // Abas Institucionais & Operacionais da Arena
  const [activeTab, setActiveTab] = useState<"SCHEDULE" | "ABOUT" | "CLASSES" | "EVENTS">("SCHEDULE");

  // Filtro por período do dia: Todos, Manhã, Tarde, Noite
  const [periodFilter, setPeriodFilter] = useState<"ALL" | "MORNING" | "AFTERNOON" | "EVENING">("ALL");

  // Modo de reserva: Avulsa ou Mensalista Semanal
  const [bookingMode, setBookingMode] = useState<"SINGLE" | "RECURRING">("SINGLE");

  const [googleLoggingIn, setGoogleLoggingIn] = useState(false);
  const [venueGallery, setVenueGallery] = useState<string[]>([]);

  useEffect(() => {
    const venueIdentifier = selectedVenue?.slug || selectedVenue?.id;
    if (venueIdentifier) {
      api.getPublicVenueGallery(venueIdentifier)
        .then(res => setVenueGallery(Array.isArray(res) ? res.map(item => item.url).filter(Boolean) : []))
        .catch(() => setVenueGallery([]));
    }
  }, [selectedVenue?.id, selectedVenue?.slug]);

  // Calendário Horizontal Responsivo: próximos 14 dias
  const datesList = useMemo(() => {
    const list = [];
    const today = new Date();
    for (let i = 0; i < 14; i++) {
      const d = new Date();
      d.setDate(today.getDate() + i);
      const isoStr = d.toISOString().split("T")[0];
      const weekday = i === 0 ? "Hoje" : i === 1 ? "Amanhã" : d.toLocaleDateString("pt-BR", { weekday: "short" });
      const dayNum = d.getDate();
      const monthStr = d.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");
      list.push({
        dateStr: isoStr,
        weekday: weekday.toUpperCase(),
        dayNum,
        monthStr: monthStr.toUpperCase(),
        fullDateFormatted: d.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" })
      });
    }
    return list;
  }, []);

  const [selectedDateIndex, setSelectedDateIndex] = useState(0);
  const selectedDate = datesList[selectedDateIndex] || datesList[0];

  // Horários selecionados (múltiplas horas consecutivas ou avulsas na mesma quadra)
  interface SelectedSlotItem {
    courtId: string;
    courtName: string;
    hour: number;
    startTime: string;
    endTime: string;
    timeLabel: string;
    price: number;
  }
  const [selectedSlots, setSelectedSlots] = useState<SelectedSlotItem[]>([]);
  const [venueSchedule, setVenueSchedule] = useState<VenueScheduleResponse | null>(null);
  const [scheduleLoading, setScheduleLoading] = useState(false);

  // Carregar dados reais das arenas da API Neon PostgreSQL
  useEffect(() => {
    async function loadData() {
      setLoading(true);
      setLoadError(null);
      try {
        const data = await api.getVenues();
        const venueList = Array.isArray(data) ? data : [];
        setVenues(venueList);

        let found: Venue | undefined = undefined;
        if (venueParam) {
          found = venueList.find(v => v.id === venueParam || v.slug === venueParam);
          if (!found) {
            try {
              found = await api.getVenue(venueParam);
            } catch (directErr: any) {
              if (directErr?.status === 404) {
                setSelectedVenue(null);
                setLoadError("NOT_FOUND");
                return;
              }
              throw directErr;
            }
          }
        }
        if (!found && courtParam) {
          found = venueList.find(v => v.courts && v.courts.some(c => c.id === courtParam));
        }

        const targetVenue = found || (!venueParam && !courtParam ? venueList[0] : undefined);
        if (!targetVenue) {
          setSelectedVenue(null);
          setLoadError("NOT_FOUND");
          return;
        }

        setSelectedVenue(targetVenue);
        if (courtParam && targetVenue.courts?.some(c => c.id === courtParam)) {
          setSelectedCourtId(courtParam);
        }
      } catch (err: any) {
        console.warn("Erro ao carregar dados das arenas:", err);
        setSelectedVenue(null);
        setLoadError(err?.status === 404 ? "NOT_FOUND" : "SERVER_ERROR");
      } finally {
        setLoading(false);
      }
    }

    loadData();
  }, [venueParam, courtParam, reloadNonce]);

  // Carregar grade horária oficial da arena no Neon PostgreSQL
  useEffect(() => {
    const venueIdentifier = selectedVenue?.slug || selectedVenue?.id;
    if (!venueIdentifier || !selectedDate?.dateStr) return;
    const currentVenueIdentifier = venueIdentifier;
    let isCancelled = false;

    async function loadSchedule() {
      setScheduleLoading(true);
      try {
        const schedule = await api.getVenueSchedule(currentVenueIdentifier, selectedDate.dateStr);
        if (!isCancelled && schedule) {
          setVenueSchedule(schedule);
        }
      } catch (err) {
        console.warn("Aviso ao sincronizar grade horária:", err);
      } finally {
        if (!isCancelled) setScheduleLoading(false);
      }
    }

    loadSchedule();
    return () => {
      isCancelled = true;
    };
  }, [selectedVenue?.id, selectedVenue?.slug, selectedDate.dateStr]);

  // Lista de quadras filtrada por ID da quadra selecionada
  const courtsToDisplay = useMemo(() => {
    if (!selectedVenue || !selectedVenue.courts) return [];
    if (selectedCourtId === "ALL") return selectedVenue.courts;
    return selectedVenue.courts.filter(c => c.id === selectedCourtId);
  }, [selectedVenue, selectedCourtId]);

  // Gerador de slots baseado na grade horária oficial persistida no PostgreSQL
  const getSlotsForCourt = (court: Court) => {
    // 1. Se a grade oficial estiver disponível na API, utiliza dados 100% reais do banco
    if (venueSchedule?.courts && venueSchedule.courts.length > 0) {
      const courtSchedule = venueSchedule.courts.find(c => c.court_id === court.id);
      if (courtSchedule && courtSchedule.slots && courtSchedule.slots.length > 0) {
        return courtSchedule.slots
          .filter(s => {
            if (periodFilter === "MORNING") return s.hour < 12;
            if (periodFilter === "AFTERNOON") return s.hour >= 12 && s.hour < 18;
            if (periodFilter === "EVENING") return s.hour >= 18;
            return true;
          })
          .map(s => {
            const startStr = `${String(s.hour).padStart(2, "0")}:00`;
            const nextH = s.hour === 23 ? 0 : s.hour + 1;
            const endStr = `${String(nextH).padStart(2, "0")}:00`;
            return {
              hour: s.hour,
              startTime: startStr,
              endTime: endStr,
              timeLabel: s.time_label || `${startStr} às ${endStr}`,
              price: Number(s.hourly_rate),
              badge: s.badge || null,
              isBooked: s.is_booked || !s.is_available,
            };
          });
      }
    }

    // 2. Grade padrão com horários operacionais oficiais
    const slots = [];
    const baseRate = Number(court.default_hourly_rate || 100);
    const courtDiscount = Number(court.discount_percentage || 0);

    for (let h = 7; h <= 23; h++) {
      if (periodFilter === "MORNING" && h >= 12) continue;
      if (periodFilter === "AFTERNOON" && (h < 12 || h >= 18)) continue;
      if (periodFilter === "EVENING" && h < 18) continue;

      const startStr = `${String(h).padStart(2, "0")}:00`;
      const nextH = h === 23 ? 0 : h + 1;
      const endStr = `${String(nextH).padStart(2, "0")}:00`;
      const timeIntervalLabel = `${startStr} às ${endStr}`;

      let slotRate = baseRate;
      let badge = court.promo_badge || null;

      if (courtDiscount > 0) {
        slotRate = Math.round(baseRate * (1 - courtDiscount / 100));
        if (!badge) {
          badge = `${courtDiscount}% OFF`;
        }
      } else if (h >= 18 && h <= 21) {
        badge = "HORÁRIO NOBRE 🔥";
      }

      slots.push({
        hour: h,
        startTime: startStr,
        endTime: endStr,
        timeLabel: timeIntervalLabel,
        price: slotRate,
        badge,
        isBooked: false,
      });
    }
    return slots;
  };

  // Manipular clique no horário (toggle seleção múltipla de slots na mesma quadra)
  const toggleSlot = (court: Court, slot: { hour: number; startTime: string; endTime: string; timeLabel: string; price: number; isBooked: boolean }) => {
    if (slot.isBooked) return;

    const existingIndex = selectedSlots.findIndex(
      s => s.courtId === court.id && s.hour === slot.hour
    );

    if (existingIndex >= 0) {
      setSelectedSlots(prev => prev.filter((_, idx) => idx !== existingIndex));
    } else {
      if (selectedSlots.length > 0 && selectedSlots[0].courtId !== court.id) {
        if (!confirm(`Você já selecionou horários na ${selectedSlots[0].courtName}. Deseja trocar para ${court.name}?`)) {
          return;
        }
        setSelectedSlots([{
          courtId: court.id,
          courtName: court.name,
          hour: slot.hour,
          startTime: slot.startTime,
          endTime: slot.endTime,
          timeLabel: slot.timeLabel,
          price: slot.price
        }]);
        return;
      }

      const newItem: SelectedSlotItem = {
        courtId: court.id,
        courtName: court.name,
        hour: slot.hour,
        startTime: slot.startTime,
        endTime: slot.endTime,
        timeLabel: slot.timeLabel,
        price: slot.price
      };

      const updated = [...selectedSlots, newItem].sort((a, b) => a.hour - b.hour);
      setSelectedSlots(updated);
    }
  };

  // Cálculos financeiros do resumo
  const totalHours = selectedSlots.length;
  const subtotal = selectedSlots.reduce((acc, curr) => acc + curr.price, 0);
  const multiHourDiscount = 0;
  const recurringDiscount = bookingMode === "RECURRING" ? Math.round(subtotal * 0.10) : 0;
  const totalAmount = Math.max(0, subtotal - recurringDiscount);

  const timeRangeLabel = useMemo(() => {
    if (selectedSlots.length === 0) return "";
    const first = selectedSlots[0];
    const last = selectedSlots[selectedSlots.length - 1];
    return `${first.startTime} às ${last.endTime}`;
  }, [selectedSlots]);

  // Avançar para Checkout
  const handleProceedToCheckout = () => {
    if (selectedSlots.length === 0 || !selectedVenue) return;

    const courtObj = selectedVenue.courts?.find(c => c.id === selectedSlots[0].courtId);
    const checkoutData = {
      venue: {
        id: selectedVenue.id,
        name: selectedVenue.name,
        slug: selectedVenue.slug,
        address: selectedVenue.address,
        city: selectedVenue.city,
        state: selectedVenue.state,
        logo_url: selectedVenue.logo_url,
        cover_image_url: selectedVenue.cover_image_url,
      },
      court: {
        id: selectedSlots[0].courtId,
        name: selectedSlots[0].courtName,
        sport_types: courtObj?.sport_types && courtObj.sport_types.length > 0 ? courtObj.sport_types : [courtObj?.sport_type || "FOOTBALL"],
        sport_type: courtObj?.sport_type || "FOOTBALL",
        image_url: getCourtCoverUrl(courtObj, venueSchedule?.courts?.find(c => c.court_id === selectedSlots[0].courtId)),
        surface: courtObj?.surface,
      },
      date: selectedDate.dateStr,
      dateFormatted: selectedDate.fullDateFormatted,
      slots: selectedSlots,
      timeRangeLabel,
      totalHours,
      bookingMode,
      subtotal,
      multiHourDiscount,
      recurringDiscount,
      totalAmount,
    };

    if (typeof window !== "undefined") {
      sessionStorage.setItem("arenago_checkout_intent", JSON.stringify(checkoutData));
      localStorage.setItem("arenago_checkout_intent", JSON.stringify(checkoutData));
    }

    const currentUser = getStoredUser();
    if (!currentUser) {
      triggerGoogleSignIn(
        () => {
          router.push("/checkout");
        },
        () => {
          router.push("/login?redirect=/checkout&flow=booking");
        },
        setGoogleLoggingIn
      );
      return;
    }

    router.push("/checkout");
  };

  // Endereço completo formatado
  const fullAddress = selectedVenue 
    ? `${selectedVenue.address || selectedVenue.address_street || ""}, ${selectedVenue.city} - ${selectedVenue.state}` 
    : "";

  // Link para Google Maps
  const googleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fullAddress + " " + (selectedVenue?.name || ""))}`;

  // Link para WhatsApp do complexo
  const venueWhatsAppUrl = `https://wa.me/5592991234567?text=${encodeURIComponent(`Olá! Gostaria de informações sobre o complexo ${selectedVenue?.name || "ArenaGo"}.`)}`;

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#0B1220] flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 rounded-full border-3 border-emerald-600 border-t-transparent animate-spin"></div>
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Carregando detalhes do complexo esportivo...</p>
        </div>
      </div>
    );
  }

  if (!selectedVenue) {
    const isServerError = loadError === "SERVER_ERROR";
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#0B1220] flex items-center justify-center p-4">
        <div className="max-w-md w-full text-center bg-white dark:bg-slate-900 p-8 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-xl">
          <Building2 className="w-12 h-12 text-slate-400 mx-auto mb-3" />
          <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-2">
            {isServerError ? "Erro ao Carregar Complexo Esportivo" : "Complexo Esportivo Não Encontrado"}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-6">
            {isServerError
              ? "Ocorreu uma instabilidade temporária ao consultar a agenda desta arena. Tente novamente em instantes."
              : "A arena selecionada não está disponível no momento. Explore outras arenas no marketplace."}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            {isServerError && (
              <button
                type="button"
                onClick={() => setReloadNonce((n) => n + 1)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-xs font-bold text-white shadow-md cursor-pointer"
              >
                <span>Tentar Novamente</span>
              </button>
            )}
            <Link href="/" className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full btn-coral-gradient text-xs font-bold text-white shadow-md">
              <span>Ver Todas as Arenas</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B1220] text-slate-900 dark:text-slate-100 pb-36 transition-colors">
      
      {/* =========================================================================
          1. CARD DE IDENTIFICAÇÃO DA ARENA (Referência Estrutural Agendei Quadras)
          Preserva rigorosamente a identidade visual esmeralda do ArenaGo.
         ========================================================================= */}
      <section className="relative bg-[#0F172A] text-white border-b border-slate-800 overflow-hidden">
        {/* Imagem de Fundo / Banner da Arena com Fallback Seguro */}
        <div className="absolute inset-0 opacity-20 pointer-events-none mix-blend-overlay">
          <SafeImage
            src={selectedVenue.cover_image_url}
            alt={selectedVenue.name}
            variant="banner"
            className="w-full h-full object-cover"
          />
        </div>
        <div className="absolute inset-0 bg-gradient-to-t from-[#0F172A] via-[#0F172A]/90 to-transparent pointer-events-none" />

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 relative z-10">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            
            {/* Informações Principais da Arena */}
            <div className="flex items-start gap-4 max-w-3xl">
              <SafeImage
                src={selectedVenue.logo_url}
                alt={selectedVenue.name}
                className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl object-cover bg-white/10 p-1 border-2 border-emerald-500/40 shadow-xl shrink-0"
              />
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-950/80 border border-emerald-500/30 text-emerald-300 font-bold text-[11px] uppercase tracking-wide flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                    Complexo Verificado
                  </span>
                  
                  <div className="flex items-center gap-1 bg-amber-500/10 border border-amber-500/30 px-2.5 py-0.5 rounded-full text-amber-400 text-xs font-bold">
                    <Star className="w-3.5 h-3.5 fill-current" />
                    <span>{selectedVenue.rating_average || "4.9"} ({selectedVenue.rating_count || "128"} avaliações)</span>
                  </div>

                  <span className="px-2.5 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-300 text-xs font-semibold">
                    {selectedVenue.courts?.length || 0} {selectedVenue.courts?.length === 1 ? "Quadra" : "Quadras"}
                  </span>
                </div>

                <h1 className="text-3xl sm:text-4xl font-black tracking-tight text-white">
                  <span>{selectedVenue.name}</span>
                </h1>

                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed line-clamp-2">
                  {selectedVenue.description || "Complexo esportivo completo com quadras oficiais, iluminação profissional, vestiários climatizados, bar e estacionamento gratuito."}
                </p>

                {/* Endereço & Ações Rápidas */}
                <div className="flex flex-wrap items-center gap-y-2 gap-x-4 text-xs text-slate-300 pt-1">
                  <div className="flex items-center gap-1.5 text-slate-300">
                    <MapPin className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{fullAddress}</span>
                  </div>

                  <a
                    href={googleMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300 font-bold hover:underline"
                  >
                    <span>Abrir no Google Maps</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>

                  <span className="text-slate-600 hidden sm:inline">•</span>

                  <div className="flex items-center gap-1 text-slate-300">
                    <Clock className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>Aberto hoje das 06:00 às 23:00</span>
                  </div>
                </div>

              {/* Botões de Contato Rápido & Troca de Arena */}
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <a
                  href={venueWhatsAppUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs transition shadow-md shadow-emerald-900/30"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>Chamar no WhatsApp</span>
                </a>

                {venues.length > 1 && (
                  <div className="flex items-center gap-2 bg-slate-900/90 border border-slate-700/80 px-3 py-1.5 rounded-xl shadow-sm">
                    <span className="text-xs text-slate-400 font-medium hidden sm:inline">Trocar Arena:</span>
                    <select
                      value={selectedVenue.id || selectedVenue.slug || ""}
                      onChange={(e) => {
                        const v = venues.find(item => item.id === e.target.value || item.slug === e.target.value);
                        if (v) {
                          setSelectedVenue(v);
                          setSelectedCourtId("ALL");
                          setSelectedSlots([]);
                        }
                      }}
                      className="bg-transparent text-white text-xs font-bold focus:outline-hidden cursor-pointer"
                    >
                      {venues.map(v => (
                        <option key={v.id || v.slug} value={v.id || v.slug} className="bg-slate-900 text-white">
                          {v.name} ({v.city})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </div>
            </div>

            {/* Banner de Cupons & Promoções da Arena */}
            <div className="bg-slate-900/90 border border-slate-700/80 rounded-2xl p-4 sm:p-5 lg:max-w-sm w-full space-y-3 shadow-xl">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                  Promoções & Vantagens
                </span>
                <span className="px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-400 text-[10px] font-bold border border-emerald-800/60">
                  Ativas
                </span>
              </div>

              <div className="space-y-2">
                <div className="flex items-start gap-2.5 bg-slate-800/60 p-2.5 rounded-xl border border-slate-700/50">
                  <div className="p-1 rounded-lg bg-emerald-500/10 text-emerald-400 shrink-0">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  </div>
                  <div>
                    <span className="text-xs font-bold text-white block">Preço Oficial da Arena</span>
                    <span className="text-[11px] text-slate-300">Valores cadastrados e atualizados diretamente pela administração</span>
                  </div>
                </div>

                <div className="flex items-start gap-2.5 bg-slate-800/60 p-2.5 rounded-xl border border-slate-700/50">
                  <div className="p-1 rounded-lg bg-emerald-500/10 text-emerald-400 shrink-0">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  </div>
                  <div>
                    <span className="text-xs font-bold text-white block">Reserva Instantânea</span>
                    <span className="text-[11px] text-slate-300">Confirmação imediata via Pix com segurança bancária</span>
                  </div>
                </div>
              </div>
            </div>

          </div>
        </div>

        {/* =======================================================================
            2. ABAS INSTITUCIONAIS & OPERACIONAIS (Navegação Interna da Arena)
           ======================================================================= */}
        <div className="border-t border-slate-800 bg-slate-900/60 backdrop-blur-md">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex items-center gap-1 sm:gap-4 overflow-x-auto no-scrollbar py-2">
              <button
                onClick={() => setActiveTab("SCHEDULE")}
                className={`px-4 py-2 rounded-xl text-xs font-extrabold flex items-center gap-2 transition shrink-0 cursor-pointer ${
                  activeTab === "SCHEDULE"
                    ? "bg-emerald-600 text-white shadow-sm"
                    : "text-slate-400 hover:text-white hover:bg-slate-800/60"
                }`}
              >
                <CalendarIcon className="w-4 h-4" />
                <span>Agendar Horário</span>
              </button>

              <button
                onClick={() => setActiveTab("ABOUT")}
                className={`px-4 py-2 rounded-xl text-xs font-extrabold flex items-center gap-2 transition shrink-0 cursor-pointer ${
                  activeTab === "ABOUT"
                    ? "bg-emerald-600 text-white shadow-sm"
                    : "text-slate-400 hover:text-white hover:bg-slate-800/60"
                }`}
              >
                <Building2 className="w-4 h-4" />
                <span>Sobre a Arena & Estrutura</span>
              </button>

              <button
                onClick={() => setActiveTab("CLASSES")}
                className={`px-4 py-2 rounded-xl text-xs font-extrabold flex items-center gap-2 transition shrink-0 cursor-pointer ${
                  activeTab === "CLASSES"
                    ? "bg-emerald-600 text-white shadow-sm"
                    : "text-slate-400 hover:text-white hover:bg-slate-800/60"
                }`}
              >
                <Trophy className="w-4 h-4" />
                <span>Aulas & Treinos</span>
              </button>

              <button
                onClick={() => setActiveTab("EVENTS")}
                className={`px-4 py-2 rounded-xl text-xs font-extrabold flex items-center gap-2 transition shrink-0 cursor-pointer ${
                  activeTab === "EVENTS"
                    ? "bg-emerald-600 text-white shadow-sm"
                    : "text-slate-400 hover:text-white hover:bg-slate-800/60"
                }`}
              >
                <Sparkles className="w-4 h-4 text-emerald-400" />
                <span>Eventos & Torneios</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          ABA 1: AGENDAMENTO DE HORÁRIOS COM CALENDÁRIO HORIZONTAL
         ========================================================================= */}
      {activeTab === "SCHEDULE" && (
        <>
          {/* Calendário Horizontal Responsivo (14 Dias) */}
          <section className="bg-white dark:bg-[#0F172A] border-b border-slate-200 dark:border-slate-800 shadow-xs sticky top-16 z-40 transition-colors">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <CalendarIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    Selecione o Dia da Partida
                  </span>
                </div>
                <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 capitalize">
                  {selectedDate.fullDateFormatted}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setSelectedDateIndex(prev => Math.max(0, prev - 1))}
                  disabled={selectedDateIndex === 0}
                  className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 disabled:pointer-events-none text-slate-600 dark:text-slate-300 transition cursor-pointer"
                  aria-label="Dia anterior"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                <div className="flex-1 flex gap-2 overflow-x-auto pb-1 no-scrollbar">
                  {datesList.map((d, index) => {
                    const isSelected = index === selectedDateIndex;
                    return (
                      <button
                        key={d.dateStr}
                        onClick={() => {
                          setSelectedDateIndex(index);
                          setSelectedSlots([]);
                        }}
                        className={`shrink-0 flex flex-col items-center justify-center min-w-[70px] sm:min-w-[80px] py-2 px-2.5 rounded-2xl border transition-all cursor-pointer ${
                          isSelected
                            ? "bg-gradient-to-br from-emerald-600 to-teal-600 border-transparent text-white shadow-md shadow-emerald-600/30 scale-102 font-bold"
                            : "bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                        }`}
                      >
                        <span className={`text-[10px] font-extrabold uppercase tracking-tight ${isSelected ? "text-emerald-100" : "text-slate-400"}`}>
                          {d.weekday}
                        </span>
                        <span className="text-lg font-black leading-tight mt-0.5">
                          {d.dayNum}
                        </span>
                        <span className={`text-[9px] font-bold uppercase ${isSelected ? "text-emerald-200" : "text-slate-400"}`}>
                          {d.monthStr}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <button
                  onClick={() => setSelectedDateIndex(prev => Math.min(datesList.length - 1, prev + 1))}
                  disabled={selectedDateIndex === datesList.length - 1}
                  className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 disabled:pointer-events-none text-slate-600 dark:text-slate-300 transition cursor-pointer"
                  aria-label="Próximo dia"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </section>

          {/* Conteúdo Principal: Filtros e Quadras */}
          <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
            
            {/* Filtros: Quadras, Período do Dia e Modo de Reserva */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-6">
              
              {/* Abas de Filtro de Quadras */}
              <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                <button
                  onClick={() => setSelectedCourtId("ALL")}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition shrink-0 cursor-pointer ${
                    selectedCourtId === "ALL"
                      ? "bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-sm"
                      : "bg-white dark:bg-slate-900/80 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800"
                  }`}
                >
                  Todas as Quadras ({selectedVenue.courts?.length || 0})
                </button>
                {selectedVenue.courts?.map(c => (
                  <button
                    key={c.id}
                    onClick={() => setSelectedCourtId(c.id)}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition shrink-0 cursor-pointer ${
                      selectedCourtId === c.id
                        ? "bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-sm"
                        : "bg-white dark:bg-slate-900/80 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800"
                    }`}
                  >
                    {c.name}
                  </button>
                ))}
              </div>

              {/* Filtro de Turno & Modo de Reserva */}
              <div className="flex flex-wrap items-center gap-3">
                {/* Filtro por Turno */}
                <div className="flex items-center bg-white dark:bg-slate-900/80 p-1 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
                  <button
                    onClick={() => setPeriodFilter("ALL")}
                    className={`px-2.5 py-1 rounded-xl text-xs font-bold transition cursor-pointer ${
                      periodFilter === "ALL"
                        ? "bg-slate-900 dark:bg-slate-800 text-white"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                    }`}
                  >
                    Todos
                  </button>
                  <button
                    onClick={() => setPeriodFilter("MORNING")}
                    className={`px-2.5 py-1 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1 ${
                      periodFilter === "MORNING"
                        ? "bg-slate-900 dark:bg-slate-800 text-white"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                    }`}
                  >
                    <Sun className="w-3 h-3 text-amber-500" />
                    Manhã
                  </button>
                  <button
                    onClick={() => setPeriodFilter("AFTERNOON")}
                    className={`px-2.5 py-1 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1 ${
                      periodFilter === "AFTERNOON"
                        ? "bg-slate-900 dark:bg-slate-800 text-white"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                    }`}
                  >
                    <Sun className="w-3 h-3 text-amber-400" />
                    Tarde
                  </button>
                  <button
                    onClick={() => setPeriodFilter("EVENING")}
                    className={`px-2.5 py-1 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1 ${
                      periodFilter === "EVENING"
                        ? "bg-slate-900 dark:bg-slate-800 text-white"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                    }`}
                  >
                    <Moon className="w-3 h-3 text-indigo-400" />
                    Noite
                  </button>
                </div>

                {/* Alternador Avulsa vs Mensalista */}
                <div className="flex items-center bg-white dark:bg-slate-900/80 p-1 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
                  <button
                    onClick={() => setBookingMode("SINGLE")}
                    className={`flex items-center gap-1 px-3 py-1 rounded-xl text-xs font-bold transition cursor-pointer ${
                      bookingMode === "SINGLE"
                        ? "bg-slate-900 dark:bg-slate-800 text-white"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                    }`}
                  >
                    <Clock className="w-3 h-3" />
                    Avulsa
                  </button>
                  <button
                    onClick={() => setBookingMode("RECURRING")}
                    className={`flex items-center gap-1 px-3 py-1 rounded-xl text-xs font-bold transition cursor-pointer ${
                      bookingMode === "RECURRING"
                        ? "bg-emerald-600 text-white"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                    }`}
                  >
                    <Repeat className="w-3 h-3" />
                    Mensalista (-10%)
                  </button>
                </div>
              </div>

            </div>

            {/* Legenda de Disponibilidade */}
            <div className="flex flex-wrap items-center gap-4 bg-white dark:bg-slate-900/80 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 mb-8 text-xs">
              <span className="font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider text-[10px]">Legenda:</span>
              <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300 font-medium">
                <span className="w-3 h-3 rounded-md bg-white dark:bg-slate-800 border-2 border-slate-300 dark:border-slate-600"></span>
                Disponível
              </div>
              <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-bold">
                <span className="w-3 h-3 rounded-md bg-gradient-to-r from-emerald-600 to-teal-600"></span>
                Selecionado
              </div>
              <div className="flex items-center gap-2 text-slate-400 dark:text-slate-600 line-through">
                <span className="w-3 h-3 rounded-md bg-slate-200 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700"></span>
                Ocupado / Reservado
              </div>
              <div className="ml-auto hidden sm:flex items-center gap-1.5 text-slate-500 dark:text-slate-400 font-medium">
                <Info className="w-3.5 h-3.5 text-emerald-500" />
                <span>Selecione <strong>múltiplos horários</strong> para jogar mais tempo na mesma partida.</span>
              </div>
            </div>

            {/* Lista de Quadras com Cards e Pílulas de Horário */}
            <div className="space-y-8">
              {courtsToDisplay.map((court) => {
                const slots = getSlotsForCourt(court);
                const schedCourt = venueSchedule?.courts?.find(c => c.court_id === court.id);
                const courtCover = getCourtCoverUrl(court, schedCourt);
                const courtSports = (court.sport_types && court.sport_types.length > 0) ? court.sport_types : [court.sport_type];

                return (
                  <div key={court.id} className="bg-white dark:bg-slate-900/80 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs backdrop-blur-sm transition-all hover:border-slate-300 dark:hover:border-slate-700">
                    
                    {/* Header do Card da Quadra: Foto e Ficha Técnica */}
                    <div className="flex flex-col md:flex-row items-stretch border-b border-slate-100 dark:border-slate-800/80">
                      {/* Foto da Quadra */}
                      <div className="md:w-64 h-36 md:h-auto relative bg-slate-800 shrink-0 overflow-hidden flex items-center justify-center">
                        <SafeImage
                          src={courtCover}
                          alt={court.name}
                          className="w-full h-full object-cover transition-transform duration-500 hover:scale-105"
                          fallback={
                            <div className="w-full h-full flex flex-col items-center justify-center p-4 bg-gradient-to-br from-[#0F172A] to-emerald-950/60">
                              <ArenaGoMark size={32} />
                              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300 mt-1.5">
                                Quadra sem foto
                              </span>
                            </div>
                          }
                        />
                        <div className="absolute inset-0 bg-gradient-to-t md:bg-gradient-to-r from-black/80 md:from-transparent to-transparent pointer-events-none" />
                        <div className="absolute bottom-2 left-2 flex flex-wrap gap-1">
                          {courtSports.map((st, idx) => (
                            <span key={idx} className="px-2 py-0.5 rounded-md bg-black/75 backdrop-blur-sm text-white font-extrabold text-[10px] uppercase">
                              {translateSportType(st)}
                            </span>
                          ))}
                        </div>
                      </div>

                      {/* Informações Técnicas da Quadra */}
                      <div className="p-5 flex-1 flex flex-col justify-between">
                        <div>
                          <div className="flex flex-wrap items-center gap-2 mb-1.5">
                            <h3 className="text-lg font-black text-slate-900 dark:text-white">{court.name}</h3>
                            {court.is_indoor ? (
                              <span className="px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-bold text-[10px]">
                                Coberta
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 font-bold text-[10px]">
                                Ao Ar Livre
                              </span>
                            )}
                            <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-bold text-[10px]">
                              Iluminação LED 500 lux
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-y-1 gap-x-3 text-xs text-slate-500 dark:text-slate-400">
                            <span>Piso: <strong className="text-slate-700 dark:text-slate-300">{translateSurface(court.surface)}</strong></span>
                            <span>•</span>
                            <span>Dimensões: <strong className="text-slate-700 dark:text-slate-300">Oficial</strong></span>
                            <span>•</span>
                            <span>Duração: <strong className="text-slate-700 dark:text-slate-300">Slots de 1h</strong></span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800/60 mt-3">
                          <div className="flex items-baseline gap-2">
                            <span className="text-xs text-slate-400">A partir de</span>
                            <span className="text-lg font-black text-emerald-600 dark:text-emerald-400">
                              {formatCurrency(court.default_hourly_rate)}
                            </span>
                            <span className="text-xs text-slate-400">/hora</span>
                          </div>

                          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            {slots.filter(s => !s.isBooked).length} horários livres
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Grade de Pílulas de Horário */}
                    <div className="p-5">
                      {slots.length === 0 ? (
                        <p className="text-xs text-slate-400 text-center py-4">Nenhum horário disponível para o filtro selecionado.</p>
                      ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8 gap-2.5">
                          {slots.map((s) => {
                            const isSelected = selectedSlots.some(
                              item => item.courtId === court.id && item.hour === s.hour
                            );

                            return (
                              <button
                                key={s.hour}
                                disabled={s.isBooked}
                                onClick={() => toggleSlot(court, s)}
                                className={`group relative p-2.5 rounded-2xl border text-left transition flex flex-col justify-between min-h-[92px] cursor-pointer ${
                                  s.isBooked
                                    ? "bg-slate-100 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-600 opacity-60 cursor-not-allowed"
                                    : isSelected
                                    ? "bg-gradient-to-br from-emerald-600 to-teal-600 border-transparent text-white shadow-lg shadow-emerald-600/25 ring-2 ring-emerald-500 ring-offset-2 dark:ring-offset-slate-900"
                                    : "bg-white dark:bg-slate-800/60 hover:bg-emerald-50/40 dark:hover:bg-slate-800 border-slate-200 dark:border-slate-700/80 hover:border-emerald-300 dark:hover:border-emerald-500/40 text-slate-800 dark:text-slate-200"
                                }`}
                              >
                                <div className="flex items-center justify-between gap-1 w-full">
                                  <span className={`text-[11px] font-extrabold tracking-tight leading-tight whitespace-nowrap ${isSelected ? "text-white" : "text-slate-900 dark:text-slate-100"}`}>
                                    {s.startTime} às {s.endTime}
                                  </span>
                                  {isSelected ? (
                                    <CheckCircle2 className="w-4 h-4 text-emerald-200 shrink-0" />
                                  ) : s.isBooked ? (
                                    <span className="text-[9px] font-extrabold text-slate-400 dark:text-slate-600 uppercase shrink-0">Ocupado</span>
                                  ) : (
                                    <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 shrink-0">+</span>
                                  )}
                                </div>

                                <div className="mt-2 w-full">
                                  {s.badge && !s.isBooked && !isSelected && (
                                    <span className={`text-[8px] font-extrabold uppercase px-1.5 py-0.5 rounded block mb-1 truncate ${
                                      s.badge.includes("NOBRE")
                                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30"
                                        : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30"
                                    }`}>
                                      {s.badge}
                                    </span>
                                  )}

                                  <div className="flex items-baseline gap-1">
                                    <span className={`text-xs font-black ${isSelected ? "text-white" : "text-slate-900 dark:text-slate-100"}`}>
                                      {formatCurrency(s.price)}
                                    </span>
                                    <span className={`text-[9px] ${isSelected ? "text-emerald-200" : "text-slate-400 dark:text-slate-500"}`}>
                                      /1h
                                    </span>
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                  </div>
                );
              })}
            </div>

          </main>
        </>
      )}

      {/* =========================================================================
          ABA 2: SOBRE A ARENA & ESTRUTURA (Comodidades, Horários e Regras)
         ========================================================================= */}
      {activeTab === "ABOUT" && (
        <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
          
          {/* Descrição Completa e História */}
          <section className="bg-white dark:bg-slate-900/80 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 shadow-xs">
            <h2 className="text-xl font-black text-slate-900 dark:text-white mb-3 flex items-center gap-2">
              <Building2 className="w-5 h-5 text-emerald-600" />
              <span>Sobre o Complexo Esportivo</span>
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-4">
              {selectedVenue.description || "O complexo foi planejado para proporcionar a melhor experiência esportiva e social. Com quadras de medidas oficiais, sistema de iluminação de alta potência, piso com amortecimento adequado e infraestrutura completa para você e sua turma aproveitarem ao máximo cada partida."}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-slate-100 dark:border-slate-800">
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50">
                <span className="text-xs text-slate-400 block mb-1">Total de Quadras</span>
                <span className="text-xl font-black text-slate-900 dark:text-white">{selectedVenue.courts?.length || 0} Quadras Oficiais</span>
              </div>
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50">
                <span className="text-xs text-slate-400 block mb-1">Localização</span>
                <span className="text-xl font-black text-slate-900 dark:text-white">{selectedVenue.city} - {selectedVenue.state}</span>
              </div>
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50">
                <span className="text-xs text-slate-400 block mb-1">Avaliação dos Atletas</span>
                <span className="text-xl font-black text-amber-500 flex items-center gap-1">
                  <Star className="w-4 h-4 fill-current" />
                  {selectedVenue.rating_average || "4.9"} / 5.0
                </span>
              </div>
            </div>
          </section>

          {/* Galeria de Fotos do Complexo */}
          {venueGallery.length > 0 && (
            <section className="bg-white dark:bg-slate-900/80 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 shadow-xs">
              <h2 className="text-xl font-black text-slate-900 dark:text-white mb-4 flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-emerald-600" />
                <span>Galeria de Fotos do Complexo</span>
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {venueGallery.map((imgUrl, idx) => (
                  <div key={idx} className="aspect-4/3 rounded-2xl overflow-hidden bg-slate-800 border border-slate-200 dark:border-slate-800 shadow-xs group">
                    <SafeImage
                      src={imgUrl}
                      alt={`Foto da Arena ${idx + 1}`}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      fallback={
                        <div className="w-full h-full flex items-center justify-center bg-slate-900">
                          <ArenaGoMark size={28} />
                        </div>
                      }
                    />
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Estrutura & Comodidades */}
          <section className="bg-white dark:bg-slate-900/80 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 shadow-xs">
            <h2 className="text-xl font-black text-slate-900 dark:text-white mb-6 flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-emerald-600" />
              <span>Estrutura & Comodidades</span>
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {VENUE_AMENITIES.map((amenity, idx) => {
                const Icon = amenity.icon;
                return (
                  <div key={idx} className="p-4 rounded-2xl border border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 flex items-start gap-3">
                    <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 shrink-0">
                      <Icon className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="text-xs font-black text-slate-900 dark:text-white">{amenity.title}</h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">{amenity.desc}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Horários de Funcionamento e Regras de Cancelamento */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            
            {/* Horários Oficiais */}
            <section className="bg-white dark:bg-slate-900/80 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 shadow-xs">
              <h2 className="text-lg font-black text-slate-900 dark:text-white mb-4 flex items-center gap-2">
                <Clock className="w-5 h-5 text-emerald-500" />
                <span>Horários de Funcionamento</span>
              </h2>

              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50">
                  <span className="font-bold text-slate-700 dark:text-slate-300">Segunda a Sexta-feira</span>
                  <span className="font-mono font-extrabold text-emerald-600 dark:text-emerald-400">06:00 às 23:00</span>
                </div>
                <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50">
                  <span className="font-bold text-slate-700 dark:text-slate-300">Sábado</span>
                  <span className="font-mono font-extrabold text-emerald-600 dark:text-emerald-400">07:00 às 22:00</span>
                </div>
                <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50">
                  <span className="font-bold text-slate-700 dark:text-slate-300">Domingo e Feriados</span>
                  <span className="font-mono font-extrabold text-emerald-600 dark:text-emerald-400">07:00 às 20:00</span>
                </div>
              </div>
            </section>

            {/* Política de Cancelamento e Reembolso */}
            <section className="bg-white dark:bg-slate-900/80 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 shadow-xs">
              <h2 className="text-lg font-black text-slate-900 dark:text-white mb-4 flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-600" />
                <span>Cancelamento & Reembolso</span>
              </h2>

              <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                  <span><strong>Cancelamento gratuito</strong> com até 2 horas de antecedência da partida.</span>
                </div>
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                  <span><strong>Estorno integral automático</strong> via Pix BACEN ou na fatura do cartão.</span>
                </div>
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                  <span><strong>Reagendamento facilitado</strong> em até 30 dias diretamente pelo painel do atleta.</span>
                </div>
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                  <span>Em caso de chuvas ou manutenção, a arena garante crédito integral para reagendamento.</span>
                </div>
              </div>
            </section>

          </div>

        </main>
      )}

      {/* =========================================================================
          ABA 3: AULAS & TREINOS
         ========================================================================= */}
      {activeTab === "CLASSES" && (
        <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
          <div className="bg-white dark:bg-slate-900/80 rounded-3xl border border-slate-200 dark:border-slate-800 p-8 shadow-xs text-center max-w-2xl mx-auto space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-emerald-500/10 text-emerald-600 mx-auto flex items-center justify-center">
              <Trophy className="w-7 h-7" />
            </div>
            <h2 className="text-2xl font-black text-slate-900 dark:text-white">Aulas de Beach Tennis, Vôlei e Futevôlei</h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              O complexo oferece turmas para iniciantes, intermediários e avançados com professores certificados pela federação. Pacotes de aulas avulsas ou planos mensais com desconto.
            </p>
            <div className="pt-2">
              <a
                href={venueWhatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-full btn-coral-gradient text-xs font-extrabold text-white shadow-lg"
              >
                <MessageCircle className="w-4 h-4" />
                <span>Consultar Horários de Aulas no WhatsApp</span>
              </a>
            </div>
          </div>
        </main>
      )}

      {/* =========================================================================
          ABA 4: EVENTOS & TORNEIOS
         ========================================================================= */}
      {activeTab === "EVENTS" && (
        <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
          <div className="bg-white dark:bg-slate-900/80 rounded-3xl border border-slate-200 dark:border-slate-800 p-8 shadow-xs text-center max-w-2xl mx-auto space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-emerald-500/10 text-emerald-500 mx-auto flex items-center justify-center">
              <Sparkles className="w-7 h-7" />
            </div>
            <h2 className="text-2xl font-black text-slate-900 dark:text-white">Locação para Eventos, Torneios e Aniversários</h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Realize a confraternização da sua empresa, torneio esportivo ou aniversário com estrutura exclusiva. Oferecemos pacotes com locação de quadras, área gourmet com churrasqueira, buffet e som ambiente.
            </p>
            <div className="pt-2">
              <a
                href={venueWhatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-full btn-coral-gradient text-xs font-extrabold text-white shadow-lg"
              >
                <MessageCircle className="w-4 h-4" />
                <span>Solicitar Orçamento para Evento</span>
              </a>
            </div>
          </div>
        </main>
      )}

      {/* =========================================================================
          BARRA FIXA INFERIOR COM RESUMO DO AGENDAMENTO (Mobile Compact Bar)
         ========================================================================= */}
      {selectedSlots.length > 0 && (
        <aside className="fixed bottom-0 inset-x-0 bg-white/95 dark:bg-[#0B1220]/95 backdrop-blur-xl border-t border-slate-200 dark:border-slate-800 shadow-2xl z-50 p-4 transition-all duration-300 animate-in slide-in-from-bottom-4">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
            
            {/* Informações da Partida Selecionada */}
            <div className="flex items-center gap-3 w-full sm:w-auto">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-600 text-white flex items-center justify-center font-black text-base shadow-md shadow-emerald-600/30 shrink-0">
                {totalHours}h
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 truncate">
                  <h4 className="font-extrabold text-slate-900 dark:text-white text-sm sm:text-base truncate">
                    {selectedSlots[0]?.courtName}
                  </h4>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[10px] font-black uppercase border border-emerald-300/40 dark:border-emerald-800 shrink-0">
                    {bookingMode === "RECURRING" ? "Mensalista" : "Avulsa"}
                  </span>
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-300 font-medium mt-0.5 truncate">
                  <strong>{selectedDate.weekday}, {selectedDate.dayNum} {selectedDate.monthStr}</strong> • {timeRangeLabel} ({totalHours} {totalHours === 1 ? "hora" : "horas"})
                </p>

                {(multiHourDiscount > 0 || recurringDiscount > 0) && (
                  <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-1 mt-0.5">
                    <Sparkles className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                    Economia de {formatCurrency(multiHourDiscount + recurringDiscount)} aplicada!
                  </p>
                )}
              </div>
            </div>

            {/* Total e Ação de Avançar */}
            <div className="flex items-center justify-between sm:justify-end gap-5 w-full sm:w-auto border-t sm:border-t-0 border-slate-200 dark:border-slate-800 pt-3 sm:pt-0">
              <div className="text-left sm:text-right">
                <span className="text-[10px] text-slate-400 dark:text-slate-500 font-bold uppercase tracking-wider block">
                  Valor Total
                </span>
                <div className="flex items-baseline gap-1.5">
                  {(multiHourDiscount > 0 || recurringDiscount > 0) && (
                    <span className="text-xs text-slate-400 line-through">
                      {formatCurrency(subtotal)}
                    </span>
                  )}
                  <span className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">
                    {formatCurrency(totalAmount)}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedSlots([])}
                  className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 font-bold text-xs transition cursor-pointer"
                >
                  Limpar
                </button>

                <button
                  type="button"
                  onClick={handleProceedToCheckout}
                  className="px-6 py-3 rounded-2xl btn-coral-gradient font-extrabold text-sm transition flex items-center gap-2 group cursor-pointer shadow-lg"
                >
                  <span>Continuar para Pagamento</span>
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                </button>
              </div>
            </div>

          </div>
        </aside>
      )}

      {/* Botão Flutuante de WhatsApp Oficial da Arena */}
      <FloatingWhatsApp
        venueIdOrSlug={selectedVenue.slug || selectedVenue.id}
        venueName={selectedVenue.name}
      />
    </div>
  );
}

export default function SchedulePage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#0B1220]">
        <div className="w-8 h-8 rounded-full border-2 border-emerald-600 border-t-transparent animate-spin"></div>
      </div>
    }>
      <ScheduleContent />
    </Suspense>
  );
}
