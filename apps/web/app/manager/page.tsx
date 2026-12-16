"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { 
  Calendar as CalendarIcon, 
  ChevronLeft, 
  ChevronRight, 
  Plus, 
  Filter, 
  RefreshCw, 
  Users, 
  DollarSign, 
  Percent, 
  Layers, 
  CheckCircle, 
  Clock, 
  X,
  Phone,
  Mail,
  UserCheck,
  MessageCircle,
  ExternalLink,
  ShieldCheck,
  Building,
  Check,
  Trash2,
  Edit2,
  AlertCircle,
  CreditCard,
  QrCode,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  RotateCcw,
  AlertTriangle,
  Copy,
  TrendingUp
} from "lucide-react";
import { 
  api, 
  ManagerTimelineResponse, 
  ManagerStats, 
  ManagerVenue,
  WhatsAppContact,
  CreateWhatsAppContactPayload,
  UpdateWhatsAppContactPayload,
  ManagerFinancialOverview,
  ManagerPaymentAccount,
  getStoredUser 
} from "@/lib/api";
import { formatWhatsAppUrl, formatCurrency, translateSportType, translateSurface, translateStatus } from "@/lib/utils";
import { ThemeToggle } from "@/components/ThemeToggle";
import MinhaArenaSettings from "@/components/MinhaArenaSettings";
import ManagerAnalyticsDashboard from "@/components/ManagerAnalyticsDashboard";

const SECTORS_LIST = [
  "Reservas",
  "Atendimento ao Cliente",
  "Financeiro & Mensalistas",
  "Aulas & Treinos",
  "Torneios & Eventos",
  "Bar & Restaurante",
  "Suporte Geral"
];

function formatSlotTimeRange(startTime?: string, endTime?: string): string {
  if (!startTime) return "—";
  try {
    const s = new Date(startTime);
    const sHours = String(s.getUTCHours()).padStart(2, "0");
    const sMins = String(s.getUTCMinutes()).padStart(2, "0");
    const sDate = `${String(s.getUTCDate()).padStart(2, "0")}/${String(s.getUTCMonth() + 1).padStart(2, "0")}/${s.getUTCFullYear()}`;
    if (!endTime) return `${sDate} às ${sHours}:${sMins}`;
    const e = new Date(endTime);
    const eHours = String(e.getUTCHours()).padStart(2, "0");
    const eMins = String(e.getUTCMinutes()).padStart(2, "0");
    return `${sDate} • ${sHours}:${sMins} às ${eHours}:${eMins}`;
  } catch {
    return `${startTime} - ${endTime || ""}`;
  }
}

export default function ManagerDashboardPage() {
  const router = useRouter();
  const [userRole, setUserRole] = useState<string | null>(null);
  const [userName, setUserName] = useState<string>("");
  const [activeTab, setActiveTab] = useState<"timeline" | "analytics" | "whatsapp" | "financial" | "settings">("timeline");

  // Financial & Mercado Pago State
  const [financialOverview, setFinancialOverview] = useState<ManagerFinancialOverview | null>(null);
  const [paymentAccount, setPaymentAccount] = useState<ManagerPaymentAccount | null>(null);
  const [financialLoading, setFinancialLoading] = useState(false);
  const [financialFilter, setFinancialFilter] = useState<string>("ALL");
  const [financialError, setFinancialError] = useState<string | null>(null);
  const [refundLoadingId, setRefundLoadingId] = useState<string | null>(null);

  const [currentDate, setCurrentDate] = useState<string>(() => {
    return new Date().toISOString().split("T")[0];
  });
  const [timelineData, setTimelineData] = useState<ManagerTimelineResponse | null>(null);
  const [stats, setStats] = useState<ManagerStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedCourtFilter, setSelectedCourtFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "AVAILABLE" | "BOOKED">("ALL");
  const [selectedSlotDetails, setSelectedSlotDetails] = useState<any | null>(null);
  const [quickBookingSlot, setQuickBookingSlot] = useState<any | null>(null);
  const [customerNameInput, setCustomerNameInput] = useState("");
  const [actionLoading, setActionLoading] = useState(false);

  // WhatsApp Management State
  const [managerVenues, setManagerVenues] = useState<ManagerVenue[]>([]);
  const [selectedVenueId, setSelectedVenueId] = useState<string>("");
  const [whatsappContacts, setWhatsappContacts] = useState<WhatsAppContact[]>([]);
  const [whatsappLoading, setWhatsappLoading] = useState(false);
  const [isContactModalOpen, setIsContactModalOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<WhatsAppContact | null>(null);
  const [contactFeedback, setContactFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);
  
  const showNotification = (type: "success" | "error", text: string) => {
    setContactFeedback({ type, text });
    setTimeout(() => setContactFeedback(null), 4000);
  };

  // URL Parameter Detection for Mercado Pago OAuth callback and tab selection
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get("tab");
    const connectedParam = params.get("connected");
    const codeParam = params.get("code");
    const venueIdParam = params.get("venue_id");
    const errorParam = params.get("error");
    const errorDesc = params.get("error_description");

    if (errorParam) {
      showNotification("error", `Erro de autorização Mercado Pago: ${errorDesc || errorParam}`);
    }

    if (tabParam === "financial") {
      setActiveTab("financial");
    } else if (tabParam === "analytics" || tabParam === "dashboard") {
      setActiveTab("analytics");
    } else if (tabParam === "settings" || tabParam === "minha-arena") {
      setActiveTab("settings");
    }

    if (venueIdParam) {
      setSelectedVenueId(venueIdParam);
    }

    if (connectedParam === "true") {
      setActiveTab("financial");
      showNotification("success", "Conta Mercado Pago conectada com sucesso!");
      loadFinancialData(venueIdParam || undefined);
    } else if (codeParam) {
      setActiveTab("financial");
      const targetV = venueIdParam || selectedVenueId;
      if (targetV) {
        api.connectManagerPaymentAccount(targetV, codeParam)
          .then((res) => {
            showNotification("success", res.message || "Conta Mercado Pago vinculada com sucesso!");
            loadFinancialData(targetV);
          })
          .catch((err: any) => {
            showNotification("error", err.message || "Erro ao conectar conta com código OAuth.");
          });
      }
    }

    if (connectedParam || codeParam || tabParam || errorParam) {
      const cleanUrl = window.location.pathname;
      window.history.replaceState({}, document.title, cleanUrl);
    }
  }, []);
  
  // Contact Form
  const [contactForm, setContactForm] = useState<CreateWhatsAppContactPayload>({
    department: "Reservas",
    label: "WhatsApp Recepção",
    phone_number: "",
    custom_message: "Olá! Gostaria de informações sobre reservas de quadra.",
    is_primary: false,
    is_active: true
  });

  // Timeline vazia por padrão
  const emptyTimeline: ManagerTimelineResponse = {
    date: currentDate,
    timeline: []
  };

  const defaultStats = {
    today: currentDate,
    total_bookings_today: 0,
    revenue_today: 0,
    occupancy_rate_percentage: 0,
    active_courts_count: 0,
  };

  const loadData = async () => {
    // RBAC check: Only MANAGER and SUPERADMIN can access
    const user = getStoredUser();
    if (!user) {
      router.push("/login?redirect=/manager");
      return;
    }
    if (user.role === "PLAYER") {
      router.push("/player");
      return;
    }

    setUserRole(user.role);
    setUserName(user.name);
    setLoading(true);

    try {
      const vData = await api.getManagerVenues().catch(() => []);
      const validVenues = Array.isArray(vData) ? vData : [];
      setManagerVenues(validVenues);

      let targetVenueId = selectedVenueId;
      if (typeof window !== "undefined") {
        const saved = localStorage.getItem("arenago_selected_venue_id");
        if (saved && validVenues.some((v: any) => v.id === saved)) {
          targetVenueId = saved;
        }
      }

      if (!targetVenueId && validVenues.length > 0) {
        targetVenueId = validVenues[0].id;
      }

      if (targetVenueId) {
        setSelectedVenueId(targetVenueId);
        if (typeof window !== "undefined") {
          localStorage.setItem("arenago_selected_venue_id", targetVenueId);
        }
      }

      const [tData, sData] = await Promise.all([
        api.getManagerTimeline(currentDate, targetVenueId || undefined).catch(() => null),
        api.getManagerStats(targetVenueId || undefined).catch(() => null)
      ]);

      if (tData) {
        setTimelineData(tData);
      } else {
        setTimelineData(emptyTimeline);
      }

      if (sData) {
        setStats(sData);
      } else {
        setStats(defaultStats);
      }

      if (targetVenueId) {
        const currentV = validVenues.find((v: any) => v.id === targetVenueId) || validVenues[0];
        setWhatsappContacts(currentV?.whatsapp_contacts || []);
      }
    } catch {
      setTimelineData(emptyTimeline);
      setStats(defaultStats);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [currentDate]);

  // Load WhatsApp contacts when selected venue changes
  const loadVenueWhatsApp = async (venueId: string) => {
    if (!venueId) return;
    setWhatsappLoading(true);
    try {
      const contacts = await api.getVenueWhatsAppContacts(venueId);
      setWhatsappContacts(contacts);
    } catch {
      const v = managerVenues.find(item => item.id === venueId);
      if (v) setWhatsappContacts(v.whatsapp_contacts || []);
    } finally {
      setWhatsappLoading(false);
    }
  };

  const handleVenueChange = (newVenueId: string) => {
    setSelectedVenueId(newVenueId);
    if (typeof window !== "undefined") {
      localStorage.setItem("arenago_selected_venue_id", newVenueId);
    }
    loadVenueWhatsApp(newVenueId);
    loadFinancialData(newVenueId);
    api.getManagerTimeline(currentDate, newVenueId).then((t) => t && setTimelineData(t)).catch(() => {});
    api.getManagerStats(newVenueId).then((s) => s && setStats(s)).catch(() => {});
  };

  const loadFinancialData = async (venueId?: string) => {
    const targetVenueId = venueId || selectedVenueId || (managerVenues[0]?.id);
    setFinancialLoading(true);
    try {
      const [overviewRes, accountRes] = await Promise.allSettled([
        api.getManagerFinancialOverview(targetVenueId, financialFilter !== "ALL" ? financialFilter : undefined),
        api.getManagerPaymentAccount(targetVenueId)
      ]);

      if (overviewRes.status === "fulfilled") {
        setFinancialOverview(overviewRes.value);
        setFinancialError(null);
      } else {
        const errorMsg = overviewRes.reason?.message || "Não foi possível carregar os dados financeiros do servidor.";
        console.error("Falha ao obter overview financeiro:", overviewRes.reason);
        setFinancialError(errorMsg);
        // Não sobrescreve com faturamento zerado falso se o servidor falhar
      }

      if (accountRes.status === "fulfilled") {
        setPaymentAccount(accountRes.value);
      } else {
        console.warn("Falha ao obter conta Mercado Pago:", accountRes.reason);
      }
    } catch (e: any) {
      console.error("Falha inesperada ao carregar dados financeiros:", e);
      setFinancialError(e?.message || "Falha inesperada de comunicação.");
    } finally {
      setFinancialLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === "financial") {
      loadFinancialData();
    }
  }, [activeTab, financialFilter]);

  const [copiedLink, setCopiedLink] = useState(false);

  const handleCopyAuthUrl = async () => {
    let url = paymentAccount?.auth_url;
    if (!url) {
      const targetVenueId = selectedVenueId || (managerVenues[0]?.id);
      if (targetVenueId) {
        try {
          const acc = await api.getManagerPaymentAccount(targetVenueId);
          url = acc?.auth_url;
        } catch (e) {}
      }
    }
    if (url) {
      navigator.clipboard.writeText(url);
      setCopiedLink(true);
      showNotification("success", "Link copiado! Abra em uma janela anônima para autorizar com a conta de teste.");
      setTimeout(() => setCopiedLink(false), 4000);
    } else {
      showNotification("error", "URL de autorização do Mercado Pago não disponível.");
    }
  };

  const handleConnectPaymentAccount = async () => {
    const targetVenueId = selectedVenueId || (managerVenues[0]?.id);
    if (!targetVenueId) {
      showNotification("error", "Selecione uma arena antes de configurar.");
      return;
    }

    if (paymentAccount?.auth_url) {
      window.location.href = paymentAccount.auth_url;
      return;
    }

    setActionLoading(true);
    try {
      const acc = await api.getManagerPaymentAccount(targetVenueId);
      if (acc?.auth_url) {
        window.location.href = acc.auth_url;
      } else {
        showNotification("error", "URL de autorização do Mercado Pago não disponível.");
      }
    } catch (err: any) {
      showNotification("error", err.message || "Erro ao iniciar OAuth do Mercado Pago.");
    } finally {
      setActionLoading(false);
    }
  };

  const handleReconnectPaymentAccount = async () => {
    const targetVenueId = selectedVenueId || (managerVenues[0]?.id);
    if (!targetVenueId) {
      showNotification("error", "Selecione uma arena antes de configurar.");
      return;
    }
    setActionLoading(true);
    try {
      const res = await api.reconnectManagerPaymentAccount(targetVenueId);
      showNotification("success", res.message || "Conexão Mercado Pago revalidada com sucesso!");
      loadFinancialData(targetVenueId);
    } catch (err: any) {
      showNotification("error", err.message || "Erro ao revalidar Mercado Pago.");
    } finally {
      setActionLoading(false);
    }
  };

  const handleDisconnectPaymentAccount = async () => {
    const targetVenueId = selectedVenueId || (managerVenues[0]?.id);
    if (!targetVenueId) return;
    if (!confirm("Tem certeza que deseja desconectar a conta do Mercado Pago? Cobranças online para esta arena serão bloqueadas até a reconexão.")) {
      return;
    }
    setActionLoading(true);
    try {
      const res = await api.disconnectManagerPaymentAccount(targetVenueId);
      showNotification("success", res.message || "Conta Mercado Pago desconectada.");
      loadFinancialData(targetVenueId);
    } catch (err: any) {
      showNotification("error", err.message || "Erro ao desconectar conta.");
    } finally {
      setActionLoading(false);
    }
  };

  const handleRefundBookingPayment = async (bookingId: string) => {
    if (!confirm(`Confirmar estorno integral para a reserva #${bookingId}? O valor será devolvido diretamente ao jogador pelo Mercado Pago e o horário será cancelado/liberado.`)) {
      return;
    }
    setRefundLoadingId(bookingId);
    try {
      const res = await api.refundPayment(bookingId);
      showNotification("success", res.message || "Estorno processado com sucesso!");
      loadFinancialData(selectedVenueId);
    } catch (err: any) {
      showNotification("error", err.message || "Falha ao processar estorno.");
    } finally {
      setRefundLoadingId(null);
    }
  };

  const changeDay = (offset: number) => {
    const d = new Date(currentDate);
    d.setDate(d.getDate() + offset);
    setCurrentDate(d.toISOString().split("T")[0]);
  };

  // Quick Counter Booking (Reserva Balcão)
  const handleQuickBookingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickBookingSlot || !customerNameInput) return;
    setActionLoading(true);
    try {
      const startTime = `${currentDate}T${quickBookingSlot.hour}:00Z`;
      const endTime = `${currentDate}T${quickBookingSlot.end_hour}:00Z`;
      await api.createBooking(quickBookingSlot.courtId, startTime, endTime, "OFFLINE_MANUAL");
      alert("Reserva de balcão registrada com sucesso!");
      setQuickBookingSlot(null);
      setCustomerNameInput("");
      loadData();
    } catch (err: any) {
      alert(`Falha: ${err.message}`);
    } finally {
      setActionLoading(false);
    }
  };

  // WhatsApp Actions

  const handleOpenAddContact = () => {
    setEditingContact(null);
    setContactForm({
      department: "Reservas",
      label: "WhatsApp Recepção",
      phone_number: "",
      custom_message: "Olá! Gostaria de informações sobre reservas de quadra.",
      is_primary: whatsappContacts.length === 0,
      is_active: true
    });
    setIsContactModalOpen(true);
  };

  const handleOpenEditContact = (c: WhatsAppContact) => {
    setEditingContact(c);
    setContactForm({
      department: c.department,
      label: c.label || "",
      phone_number: c.phone_number,
      custom_message: c.custom_message || "",
      is_primary: c.is_primary,
      is_active: c.is_active
    });
    setIsContactModalOpen(true);
  };

  const handleSaveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPhone = contactForm.phone_number.replace(/\D/g, "");
    if (cleanPhone.length < 10) {
      showNotification("error", "Número de WhatsApp inválido. Digite DDD + número (ex: 11988887777).");
      return;
    }

    if (!selectedVenueId && managerVenues.length > 0) {
      setSelectedVenueId(managerVenues[0].id);
    }
    const targetVenueId = selectedVenueId || (managerVenues[0]?.id);

    if (!targetVenueId) {
      showNotification("error", "Nenhuma arena vinculada encontrada para associar o contato.");
      return;
    }

    setActionLoading(true);
    try {
      if (editingContact) {
        await api.updateManagerWhatsAppContact(editingContact.id, {
          department: contactForm.department,
          label: contactForm.label,
          phone_number: contactForm.phone_number,
          custom_message: contactForm.custom_message,
          is_primary: contactForm.is_primary,
          is_active: contactForm.is_active
        });
        showNotification("success", "Contato WhatsApp atualizado com sucesso!");
      } else {
        await api.createManagerWhatsAppContact(targetVenueId, {
          venue_id: targetVenueId,
          department: contactForm.department,
          label: contactForm.label,
          phone_number: contactForm.phone_number,
          custom_message: contactForm.custom_message,
          is_primary: contactForm.is_primary,
          is_active: contactForm.is_active
        });
        showNotification("success", "Novo contato de WhatsApp cadastrado!");
      }
      setIsContactModalOpen(false);
      await loadVenueWhatsApp(targetVenueId);
    } catch (err: any) {
      showNotification("error", `Erro: ${err.message || "Não foi possível salvar o contato."}`);
    } finally {
      setActionLoading(false);
    }
  };

  const handleToggleContactActive = async (contact: WhatsAppContact) => {
    try {
      await api.updateManagerWhatsAppContact(contact.id, {
        is_active: !contact.is_active
      });
      showNotification("success", `Contato ${!contact.is_active ? "ativado" : "pausado"} com sucesso.`);
      if (selectedVenueId) loadVenueWhatsApp(selectedVenueId);
    } catch (err: any) {
      showNotification("error", "Erro ao atualizar status do contato.");
    }
  };

  const handleSetPrimaryContact = async (contact: WhatsAppContact) => {
    try {
      await api.updateManagerWhatsAppContact(contact.id, {
        is_primary: true
      });
      showNotification("success", `Contato definido como principal para ${contact.department}.`);
      if (selectedVenueId) loadVenueWhatsApp(selectedVenueId);
    } catch (err: any) {
      showNotification("error", "Erro ao definir contato principal.");
    }
  };

  const handleDeleteContact = async (contactId: string) => {
    if (!confirm("Tem certeza que deseja excluir este número de WhatsApp?")) return;
    try {
      await api.deleteManagerWhatsAppContact(contactId);
      showNotification("success", "Contato WhatsApp excluído.");
      if (selectedVenueId) loadVenueWhatsApp(selectedVenueId);
    } catch (err: any) {
      showNotification("error", "Erro ao excluir contato.");
    }
  };

  const currentVenue = managerVenues.find(v => v.id === selectedVenueId) || managerVenues[0];
  const activeTimeline = timelineData?.timeline?.find(t => t.venue_id === selectedVenueId) || timelineData?.timeline?.[0];
  const currentVenueName = currentVenue?.name || activeTimeline?.venue_name || "Arena Selecionada";

  const courtsList = activeTimeline?.courts || [];
  const filteredCourts = courtsList.filter(c => selectedCourtFilter === "ALL" || c.court_id === selectedCourtFilter);
  const totalSlotsCount = courtsList.reduce((acc, c) => acc + c.slots.length, 0);
  const bookedSlotsCount = courtsList.reduce((acc, c) => acc + c.slots.filter(s => s.status === "BOOKED").length, 0);
  const calculatedRevenue = courtsList.reduce((acc, c) => acc + c.slots.filter(s => (s.is_paid === true || s.payment_status === "PAID")).reduce((sum, s) => sum + Number(s.total_amount || 0), 0), 0);
  const realOccupancy = totalSlotsCount > 0 ? Math.round((bookedSlotsCount / totalSlotsCount) * 100) : 0;

  return (
    <div className="min-h-screen bg-slate-100/60 dark:bg-[#0B1220] text-slate-900 dark:text-slate-100 pb-16 transition-colors">
      {/* Top Banner with Arena info & KPI Cards */}
      <section className="bg-slate-900 dark:bg-slate-950 text-white border-b border-slate-800 pt-8 pb-12 px-4 sm:px-6 lg:px-8 shadow-md relative overflow-hidden">
        {/* Ambient glowing orbs */}
        <div className="absolute top-0 right-0 -mr-20 -mt-20 w-80 h-80 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 -ml-20 -mb-20 w-80 h-80 bg-emerald-600/10 rounded-full blur-3xl pointer-events-none" />

        <div className="max-w-7xl mx-auto relative z-10">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
            <div className="flex items-center gap-4">
              {currentVenue?.logo_url ? (
                <div className="relative shrink-0">
                  <img
                    src={currentVenue.logo_url}
                    alt={currentVenueName}
                    className="w-14 h-14 rounded-2xl object-cover bg-white/10 p-1 border-2 border-emerald-500/40 shadow-lg shadow-emerald-500/10"
                  />
                  <div className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-emerald-500 border-2 border-slate-900" title="Identidade Visual Ativa" />
                </div>
              ) : (
                <div className="w-14 h-14 rounded-2xl bg-emerald-500/10 border-2 border-dashed border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                  <Building className="w-7 h-7" />
                </div>
              )}
              <div>
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-xs font-bold uppercase tracking-wider border border-emerald-500/30">
                    ArenaGo • Painel do Gestor
                  </span>
                  <span className="text-xs text-slate-400">Quadra Fácil Style</span>
                </div>
                <div className="flex flex-wrap items-center gap-3 mt-1">
                  <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
                    <span>{currentVenueName}</span>
                  </h1>
                  {managerVenues.length > 1 && (
                    <select
                      value={selectedVenueId}
                      onChange={(e) => handleVenueChange(e.target.value)}
                      className="text-xs font-bold px-3 py-1.5 rounded-xl border border-slate-700 bg-slate-800 text-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer shadow-sm"
                      title="Alternar arena gerenciada"
                    >
                      {managerVenues.map((v) => (
                        <option key={v.id} value={v.id} className="bg-slate-900 text-white">
                          {v.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  Grade operacional diária, métricas analíticas e gestão integrada de canais e recebimentos.
                </p>
              </div>
            </div>

            {/* Top Right: Actions & Theme Toggle & Date Controls */}
            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/"
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold transition flex items-center gap-1.5 shadow-sm"
                title="Visualizar a plataforma pública como atleta/cliente"
              >
                <ExternalLink className="w-3.5 h-3.5 text-emerald-400" />
                <span>Ver Visão do Cliente</span>
              </Link>

              {userRole === "SUPERADMIN" && (
                <Link
                  href="/admin"
                  className="px-3.5 py-2 rounded-xl bg-purple-900/40 hover:bg-purple-900/70 text-purple-200 border border-purple-700/60 text-xs font-bold transition flex items-center gap-1.5 shadow-sm"
                  title="Acessar o Painel SuperAdmin SaaS"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-purple-400" />
                  <span>SaaS Master</span>
                </Link>
              )}

              <ThemeToggle />

              {/* Date Navigation Bar (Only for Timeline tab) */}
              {activeTab === "timeline" && (
                <div className="flex items-center gap-2 bg-slate-800/90 p-1.5 rounded-2xl border border-slate-700">
                  <button
                    onClick={() => changeDay(-1)}
                    className="p-2 rounded-xl hover:bg-slate-700 text-slate-300 transition"
                    title="Dia anterior"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>

                  <div className="flex items-center gap-2 px-3 py-1">
                    <CalendarIcon className="w-4 h-4 text-emerald-400" />
                    <input
                      type="date"
                      value={currentDate}
                      onChange={(e) => setCurrentDate(e.target.value)}
                      className="bg-transparent text-sm font-bold text-white focus:outline-none cursor-pointer"
                    />
                  </div>

                  <button
                    onClick={() => changeDay(1)}
                    className="p-2 rounded-xl hover:bg-slate-700 text-slate-300 transition"
                    title="Próximo dia"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>

                  <button
                    onClick={loadData}
                    className="p-2 rounded-xl hover:bg-slate-700 text-emerald-400 transition ml-1"
                    title="Atualizar dados"
                  >
                    <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Navigation Tabs */}
          <div className="flex items-center gap-2 border-b border-slate-800 mb-6 overflow-x-auto">
            <button
              onClick={() => setActiveTab("timeline")}
              className={`flex items-center gap-2 pb-3 px-3 text-sm font-bold border-b-2 transition whitespace-nowrap ${
                activeTab === "timeline"
                  ? "border-emerald-500 text-emerald-400"
                  : "border-transparent text-slate-400 hover:text-slate-200"
              }`}
            >
              <Layers className="w-4 h-4" />
              Grade Operacional (Timeline)
            </button>
            <button
              onClick={() => setActiveTab("analytics")}
              className={`flex items-center gap-2 pb-3 px-3 text-sm font-bold border-b-2 transition whitespace-nowrap ${
                activeTab === "analytics"
                  ? "border-emerald-500 text-emerald-400"
                  : "border-transparent text-slate-400 hover:text-slate-200"
              }`}
            >
              <TrendingUp className="w-4 h-4" />
              Dashboard & Indicadores
            </button>
            <button
              onClick={() => setActiveTab("financial")}
              className={`flex items-center gap-2 pb-3 px-3 text-sm font-bold border-b-2 transition whitespace-nowrap ${
                activeTab === "financial"
                  ? "border-emerald-500 text-emerald-400"
                  : "border-transparent text-slate-400 hover:text-slate-200"
              }`}
            >
              <DollarSign className="w-4 h-4" />
              Financeiro & Recebimentos
              <span 
                className={`w-2 h-2 rounded-full ${paymentAccount?.connected ? "bg-emerald-500" : "bg-amber-400"}`} 
                title={paymentAccount?.connected ? "Mercado Pago Conectado" : "Configuração Pendente"} 
              />
            </button>
            <button
              onClick={() => setActiveTab("whatsapp")}
              className={`flex items-center gap-2 pb-3 px-3 text-sm font-bold border-b-2 transition whitespace-nowrap ${
                activeTab === "whatsapp"
                  ? "border-emerald-500 text-emerald-400"
                  : "border-transparent text-slate-400 hover:text-slate-200"
              }`}
            >
              <MessageCircle className="w-4 h-4" />
              WhatsApp Setorizado ({whatsappContacts.length})
            </button>
            <button
              onClick={() => setActiveTab("settings")}
              className={`flex items-center gap-2 pb-3 px-3 text-sm font-bold border-b-2 transition whitespace-nowrap ${
                activeTab === "settings"
                  ? "border-emerald-500 text-emerald-400"
                  : "border-transparent text-slate-400 hover:text-slate-200"
              }`}
            >
              <Building className="w-4 h-4" />
              Minha Arena (Configurações)
            </button>
          </div>

          {/* KPI Mini-Cards (Real Operational Metrics without fake mocks) */}
          {activeTab === "timeline" && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="bg-slate-800/80 dark:bg-slate-900/80 backdrop-blur-md rounded-2xl p-4 border border-slate-700/80 shadow-xs">
                <div className="flex items-center justify-between text-slate-400 mb-1">
                  <span className="text-xs font-semibold">Reservas Hoje</span>
                  <Users className="w-4 h-4 text-emerald-400" />
                </div>
                <p className="text-2xl font-black text-white">{stats?.total_bookings_today ?? bookedSlotsCount}</p>
                <span className="text-[10px] text-slate-400 font-medium">{bookedSlotsCount > 0 ? `${bookedSlotsCount} reserva(s) no dia` : "Nenhuma reserva"}</span>
              </div>

              <div className="bg-slate-800/80 dark:bg-slate-900/80 backdrop-blur-md rounded-2xl p-4 border border-slate-700/80 shadow-xs">
                <div className="flex items-center justify-between text-slate-400 mb-1">
                  <span className="text-xs font-semibold">Faturamento Dia</span>
                  <DollarSign className="w-4 h-4 text-emerald-400" />
                </div>
                <p className="text-2xl font-black text-emerald-400">
                  {formatCurrency(stats?.revenue_today !== undefined && stats?.revenue_today !== null ? Number(stats.revenue_today) : calculatedRevenue)}
                </p>
                <span className="text-[10px] text-emerald-400 font-medium">Total apurado no dia</span>
              </div>

              <div className="bg-slate-800/80 dark:bg-slate-900/80 backdrop-blur-md rounded-2xl p-4 border border-slate-700/80 shadow-xs">
                <div className="flex items-center justify-between text-slate-400 mb-1">
                  <span className="text-xs font-semibold">Taxa de Ocupação</span>
                  <Percent className="w-4 h-4 text-emerald-400" />
                </div>
                <p className="text-2xl font-black text-white">{stats?.occupancy_rate_percentage ?? realOccupancy}%</p>
                <span className="text-[10px] text-slate-400 font-medium">{totalSlotsCount} horários totais</span>
              </div>

              <div className="bg-slate-800/80 dark:bg-slate-900/80 backdrop-blur-md rounded-2xl p-4 border border-slate-700/80 shadow-xs">
                <div className="flex items-center justify-between text-slate-400 mb-1">
                  <span className="text-xs font-semibold">Quadras Ativas</span>
                  <Layers className="w-4 h-4 text-emerald-400" />
                </div>
                <p className="text-2xl font-black text-white">{courtsList.length}</p>
                <span className="text-[10px] text-slate-400 font-medium">Quadras operacionais</span>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* FEEDBACK NOTIFICATION */}
      {contactFeedback && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-4">
          <div className={`p-4 rounded-2xl text-xs font-bold flex items-center justify-between ${
            contactFeedback.type === "success" 
              ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-800"
              : "bg-rose-100 dark:bg-rose-950/60 text-rose-900 dark:text-rose-200 border border-rose-300 dark:border-rose-800"
          }`}>
            <div className="flex items-center gap-2">
              {contactFeedback.type === "success" ? <CheckCircle className="w-4 h-4 text-emerald-600" /> : <AlertCircle className="w-4 h-4 text-rose-600" />}
              <span>{contactFeedback.text}</span>
            </div>
            <button onClick={() => setContactFeedback(null)} className="p-1 hover:opacity-70">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* TAB 1: GRADE OPERACIONAL */}
      {activeTab === "timeline" && (
        <>
          {/* Timeline Controls & Filters - Fully visible without overlap */}
          <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-6 relative z-10">
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-md flex flex-wrap items-center justify-between gap-4">
              {/* Court Filter Tabs */}
              <div className="flex items-center gap-2 overflow-x-auto pb-1 max-w-full">
                <button
                  onClick={() => setSelectedCourtFilter("ALL")}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold transition whitespace-nowrap shrink-0 ${
                    selectedCourtFilter === "ALL"
                      ? "bg-emerald-600 text-white shadow-xs shadow-emerald-600/30"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200/80 dark:border-slate-700"
                  }`}
                >
                  Todas as Quadras ({courtsList.length})
                </button>
                {courtsList.map(c => (
                  <button
                    key={c.court_id}
                    onClick={() => setSelectedCourtFilter(c.court_id)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold transition whitespace-nowrap shrink-0 ${
                      selectedCourtFilter === c.court_id
                        ? "bg-emerald-600 text-white shadow-xs shadow-emerald-600/30"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200/80 dark:border-slate-700"
                    }`}
                  >
                    {c.court_name}
                  </button>
                ))}
              </div>

              {/* Status Legend & Filter */}
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => setStatusFilter("ALL")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                    statusFilter === "ALL" 
                      ? "bg-slate-900 dark:bg-slate-800 text-white" 
                      : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
                >
                  Todos
                </button>
                <button
                  onClick={() => setStatusFilter("AVAILABLE")}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                    statusFilter === "AVAILABLE" 
                      ? "bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700" 
                      : "text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                  }`}
                >
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
                  Livres
                </button>
                <button
                  onClick={() => setStatusFilter("BOOKED")}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                    statusFilter === "BOOKED" 
                      ? "bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700" 
                      : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
                >
                  <span className="w-2.5 h-2.5 rounded-full bg-slate-700 dark:bg-slate-400"></span>
                  Reservados
                </button>
              </div>
            </div>
          </section>

          {/* Timeline Visual Cards Grid (Quadra Fácil Style) */}
          <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-6">
            {loading ? (
              <div className="py-20 text-center text-slate-500 dark:text-slate-400 font-medium">
                Carregando timeline operacional da arena...
              </div>
            ) : filteredCourts.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-12 text-center text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-800">
                Nenhuma quadra encontrada para os filtros selecionados.
              </div>
            ) : (
              <div className="space-y-8">
                {filteredCourts.map((court) => {
                  const visibleSlots = court.slots.filter(s => {
                    if (statusFilter === "AVAILABLE") return s.status === "AVAILABLE";
                    if (statusFilter === "BOOKED") return s.status === "BOOKED";
                    return true;
                  });

                  return (
                    <div
                      key={court.court_id}
                      className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/90 dark:border-slate-800 shadow-sm overflow-hidden"
                    >
                      {/* Court Header - WCAG 2.2 AA Dark Mode Compliant */}
                      <div className="bg-slate-100/90 dark:bg-slate-800/95 px-6 py-4 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-4">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white tracking-tight">
                              {court.court_name}
                            </h3>
                            <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700/70 text-[11px] font-bold">
                              {translateSportType(court.sport_type)}
                            </span>
                            <span className="px-2.5 py-0.5 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 text-[10px] font-medium">
                              {court.is_indoor ? "Coberta" : "Ao Ar Livre"}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300 font-medium flex items-center gap-1.5">
                            <span>Piso: <strong className="text-slate-800 dark:text-slate-200 font-semibold">{translateSurface(court.surface)}</strong></span>
                            <span>•</span>
                            <span>Disponíveis: <strong className="text-emerald-700 dark:text-emerald-400 font-bold">{court.slots.filter(s => s.status === "AVAILABLE").length}</strong> de {court.slots.length}</span>
                          </p>
                        </div>

                        {/* Court Action Buttons */}
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setActiveTab("settings")}
                            className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 text-xs font-bold transition flex items-center gap-1.5 shadow-xs"
                            title="Editar especificações e configurações da quadra"
                          >
                            <Edit2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            <span>Editar Quadra</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setActiveTab("settings")}
                            className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 text-xs font-bold transition flex items-center gap-1.5 shadow-xs"
                            title="Configurar horários semanais e tabelas de preços"
                          >
                            <Clock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            <span>Horários & Preços</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              const firstFree = court.slots.find(s => s.status === "AVAILABLE");
                              if (firstFree) {
                                setQuickBookingSlot({ ...firstFree, courtId: court.court_id, courtName: court.court_name });
                              } else {
                                alert("Todos os horários desta quadra já estão reservados ou indisponíveis para a data selecionada.");
                              }
                            }}
                            className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-xs shadow-emerald-600/20"
                            title="Bloquear ou reservar horário avulso de balcão"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Bloquear Horário</span>
                          </button>
                        </div>
                      </div>

                      {/* Quadra Fácil Style Card Slots */}
                      <div className="p-6">
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                          {visibleSlots.map((slot, sIdx) => {
                            const isBooked = slot.status === "BOOKED";

                            return (
                              <div
                                key={sIdx}
                                onClick={() => {
                                  if (isBooked) {
                                    setSelectedSlotDetails({ ...slot, courtName: court.court_name });
                                  } else {
                                    setQuickBookingSlot({ ...slot, courtId: court.court_id, courtName: court.court_name });
                                  }
                                }}
                                className={`p-4 rounded-2xl border transition-all cursor-pointer select-none group relative overflow-hidden ${
                                  isBooked
                                    ? "bg-slate-100/90 dark:bg-slate-800/90 border-slate-300 dark:border-slate-700 hover:border-slate-500 dark:hover:border-slate-500 hover:shadow-md"
                                    : "bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-800 hover:border-emerald-500 hover:shadow-md"
                                }`}
                              >
                                {/* Accent vertical pill */}
                                <div className={`absolute top-0 left-0 bottom-0 w-1.5 ${isBooked ? "bg-slate-800 dark:bg-slate-400" : "bg-emerald-500"}`} />

                                <div className="flex items-start justify-between">
                                  <div className="flex items-center gap-2">
                                    <span className={`text-sm font-black font-mono ${isBooked ? "text-slate-900 dark:text-slate-100" : "text-emerald-950 dark:text-emerald-300"}`}>
                                      {slot.hour} - {slot.end_hour}
                                    </span>
                                  </div>

                                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                                    isBooked 
                                      ? "bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200" 
                                      : "bg-emerald-200 dark:bg-emerald-900/60 text-emerald-900 dark:text-emerald-200"
                                  }`}>
                                    {isBooked ? "Reservado" : "Livre"}
                                  </span>
                                </div>

                                <div className="mt-2 text-xs">
                                  {isBooked ? (
                                    <div>
                                      <p className="font-bold text-slate-900 dark:text-slate-100 line-clamp-1">{slot.customer_name || "Cliente Balcão"}</p>
                                      <p className="text-[11px] text-slate-600 dark:text-slate-400 font-medium mt-0.5">
                                        {slot.booking_type === "ONLINE_SINGLE" ? "Reserva Online (App)" : "Mensalista / Balcão"} • {formatCurrency(slot.total_amount)}
                                      </p>
                                    </div>
                                  ) : (
                                    <div>
                                      <p className="font-medium text-emerald-900 dark:text-emerald-200">Horário Aberto para Aluguel</p>
                                      <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold mt-0.5">
                                        Tarifa: {formatCurrency(slot.hourly_rate)}/h • Clique p/ Bloquear
                                      </p>
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {/* TAB 2: WHATSAPP SETORIZADO */}
      {activeTab === "whatsapp" && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-6">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-6 mb-6">
              <div>
                <div className="flex items-center gap-2">
                  <span className="p-2 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400">
                    <MessageCircle className="w-5 h-5" />
                  </span>
                  <div>
                    <h2 className="text-xl font-black text-slate-900 dark:text-white">Canais Oficiais de WhatsApp da Arena</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Configure números dedicados por setor (Reservas, Atendimento, Financeiro) com direcionamento direto via wa.me.
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {/* Arena switcher if manager has more than one */}
                {managerVenues.length > 1 && (
                  <select
                    value={selectedVenueId}
                    onChange={(e) => handleVenueChange(e.target.value)}
                    className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-white focus:outline-none"
                  >
                    {managerVenues.map(v => (
                      <option key={v.id} value={v.id}>{v.name}</option>
                    ))}
                  </select>
                )}

                <button
                  onClick={handleOpenAddContact}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-md shadow-emerald-600/20 transition"
                >
                  <Plus className="w-4 h-4" />
                  Novo Número de WhatsApp
                </button>
              </div>
            </div>

            {/* List of WhatsApp Contacts */}
            {whatsappLoading ? (
              <div className="py-16 text-center text-slate-500 dark:text-slate-400">
                Carregando contatos de WhatsApp...
              </div>
            ) : whatsappContacts.length === 0 ? (
              <div className="text-center py-12 px-4 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700">
                <MessageCircle className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
                <h3 className="text-sm font-bold text-slate-800 dark:text-white">Nenhum número de WhatsApp cadastrado</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto mt-1 mb-4">
                  Cadastre o WhatsApp de reservas ou atendimento da arena para que os atletas possam entrar em contato com um clique.
                </p>
                <button
                  onClick={handleOpenAddContact}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Cadastrar Primeiro Número
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {whatsappContacts.map((contact) => {
                  const waUrl = formatWhatsAppUrl(contact.phone_number, contact.custom_message || "Olá! Gostaria de falar com o atendimento da arena.");

                  return (
                    <div
                      key={contact.id}
                      className={`p-5 rounded-2xl border transition relative overflow-hidden flex flex-col justify-between ${
                        contact.is_active
                          ? "bg-white dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 shadow-xs"
                          : "bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 opacity-60"
                      }`}
                    >
                      {/* Top badge row */}
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[10px] font-black uppercase tracking-wider">
                            {contact.department}
                          </span>

                          <div className="flex items-center gap-1.5">
                            {contact.is_primary && (
                              <span className="px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 text-[9px] font-black uppercase">
                                Principal
                              </span>
                            )}
                            <span className={`w-2 h-2 rounded-full ${contact.is_active ? "bg-emerald-500" : "bg-slate-400"}`} />
                          </div>
                        </div>

                        <h4 className="text-sm font-black text-slate-900 dark:text-white">
                          {contact.label || contact.department}
                        </h4>
                        <p className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                          {contact.phone_number}
                        </p>

                        {contact.custom_message && (
                          <div className="mt-3 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 text-[11px] text-slate-600 dark:text-slate-300 italic line-clamp-2">
                            "{contact.custom_message}"
                          </div>
                        )}
                      </div>

                      {/* Action buttons footer */}
                      <div className="mt-5 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 text-xs font-bold transition"
                          title="Abrir no WhatsApp"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Testar wa.me</span>
                        </a>

                        <div className="flex items-center gap-1">
                          {!contact.is_primary && (
                            <button
                              onClick={() => handleSetPrimaryContact(contact)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                              title="Tornar número principal"
                            >
                              <ShieldCheck className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            onClick={() => handleToggleContactActive(contact)}
                            className={`p-1.5 rounded-lg transition ${
                              contact.is_active 
                                ? "text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/30" 
                                : "text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                            }`}
                            title={contact.is_active ? "Pausar canal" : "Ativar canal"}
                          >
                            <Check className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleOpenEditContact(contact)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                            title="Editar contato"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleDeleteContact(contact.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition"
                            title="Excluir número"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {/* TAB 3: FINANCEIRO & RECEBIMENTOS MERCADO PAGO */}
      {activeTab === "financial" && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-6 pb-12 space-y-6">
          {/* Header & Arena Selector */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="p-2 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                  <DollarSign className="w-5 h-5" />
                </span>
                <h2 className="text-xl font-black text-slate-900 dark:text-white">
                  Financeiro & Configuração de Recebimentos
                </h2>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Gestão de faturamento, conciliação Pix/Cartão e conexão oficial Mercado Pago OAuth 2.0 por arena.
              </p>
            </div>

            <div className="flex items-center gap-3">
              {managerVenues.length > 1 && (
                <div className="flex items-center gap-2">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300">Arena:</label>
                  <select
                    value={selectedVenueId}
                    onChange={(e) => handleVenueChange(e.target.value)}
                    className="text-xs font-bold px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none"
                  >
                    {managerVenues.map((v) => (
                      <option key={v.id} value={v.id}>{v.name}</option>
                    ))}
                  </select>
                </div>
              )}

              <button
                type="button"
                onClick={() => loadFinancialData()}
                disabled={financialLoading}
                className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                title="Recarregar dados financeiros"
              >
                <RefreshCw className={`w-4 h-4 text-emerald-600 dark:text-emerald-400 ${financialLoading ? "animate-spin" : ""}`} />
                <span>Atualizar</span>
              </button>
            </div>
          </div>

          {/* Alerta de erro na sincronização financeira */}
          {financialError && (
            <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-rose-900 dark:text-rose-200">
              <div className="flex items-center gap-3">
                <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
                <div>
                  <p className="text-xs font-bold">Falha ao sincronizar dados com o servidor financeiro</p>
                  <p className="text-[11px] text-rose-600 dark:text-rose-300">{financialError} (O faturamento real foi preservado e não foi zerado).</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => loadFinancialData()}
                className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Tentar Novamente</span>
              </button>
            </div>
          )}

          {/* CARD 1: CONFIGURAÇÃO DE RECEBIMENTOS (MERCADO PAGO CONNECT OAUTH) */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm relative overflow-hidden">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div className="space-y-3 max-w-2xl">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-black uppercase tracking-wider text-slate-400">
                    Provedor de Pagamentos Oficial
                  </span>
                  {paymentAccount?.connected ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      Conta Mercado Pago Conectada
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                      Mercado Pago — Não conectado
                    </span>
                  )}
                  {paymentAccount?.connected && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                      {paymentAccount.live_mode ? "Produção (Live)" : "Ambiente de Teste / Sandbox"}
                    </span>
                  )}
                </div>

                <h3 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <span>Mercado Pago — {paymentAccount?.connected ? "Conectado" : "Não conectado"}</span>
                </h3>

                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {paymentAccount?.connected
                    ? "Cada gestor conecta sua própria conta do Mercado Pago para receber repasses diretamente via Pix e Cartão com conciliação automática. As credenciais e tokens de acesso são mantidos isolados por arena e protegidos com criptografia bancária AES-128/Fernet."
                    : "Conecte sua conta Mercado Pago para receber os pagamentos das reservas diretamente em sua conta."}
                </p>

                {paymentAccount?.connected ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 text-xs">
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                        <span className="text-[10px] font-bold text-slate-400 uppercase block">Conta Recebedora</span>
                        <strong className="text-slate-800 dark:text-slate-100 truncate block mt-0.5 font-mono">
                          {paymentAccount.account_email || "Conta conectada"}
                        </strong>
                      </div>
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                        <span className="text-[10px] font-bold text-slate-400 uppercase block">Titular da Conta</span>
                        <strong className="text-slate-800 dark:text-slate-100 truncate block mt-0.5">
                          {paymentAccount.account_name || "Arena Parceira"}
                        </strong>
                      </div>
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                        <span className="text-[10px] font-bold text-slate-400 uppercase block">Status da Criptografia</span>
                        <span className="text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-1 mt-0.5">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          AES Fernet Ativo
                        </span>
                      </div>
                    </div>

                    {paymentAccount.live_mode && paymentAccount.sandbox_mode && (
                      <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800/80 rounded-xl p-3.5 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        <div className="space-y-1">
                          <strong>Aviso de Ambiente (Conta Live em Sistema Sandbox):</strong>
                          <p className="text-[11px] leading-relaxed text-amber-800/90 dark:text-amber-300/90">
                            Esta arena foi conectada com uma conta em modo <strong>PRODUÇÃO (LIVE)</strong>, porém o ArenaGo está operando em <strong>MERCADOPAGO_SANDBOX=true</strong>. Cobranças financeiras reais estão bloqueadas por segurança. Para homologar com cartões de teste e simular transações, desconecte esta conta e autorize uma <strong>conta Vendedor de teste</strong> criada no Mercado Pago Developers através de uma janela anônima.
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-xl p-3 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2.5">
                      <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <strong>Atenção:</strong> Cobranças online estão indisponíveis para esta arena. Os atletas que tentarem reservar no marketplace serão informados que o estabelecimento ainda não configurou a conta recebedora.
                      </div>
                    </div>

                    {paymentAccount?.sandbox_mode && (
                      <div className="bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/60 rounded-xl p-3.5 text-xs text-sky-950 dark:text-sky-200 space-y-1.5">
                        <div className="flex items-center gap-2 font-bold text-sky-800 dark:text-sky-300">
                          <ShieldCheck className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                          <span>Dica de Homologação Sandbox Oficial:</span>
                        </div>
                        <p className="text-[11px] leading-relaxed text-sky-800/90 dark:text-sky-300/90">
                          O Mercado Pago vincula automaticamente a conta logada no seu navegador. Para conectar sua <strong>Conta de Teste (Vendedor)</strong> criada no Mercado Pago Developers, utilize o botão <strong>Copiar Link (Aba Anônima)</strong> e cole em uma janela anônima.
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Botões de Ação Mercado Pago */}
              <div className="flex flex-col gap-2 shrink-0 sm:min-w-[220px]">
                {paymentAccount?.connected ? (
                  <>
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={handleReconnectPaymentAccount}
                      className="w-full py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold border border-slate-200 dark:border-slate-700 transition flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-emerald-500" />
                      <span>Revalidar Conexão</span>
                    </button>
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={handleDisconnectPaymentAccount}
                      className="w-full py-2.5 px-4 rounded-xl bg-red-50 hover:bg-red-100 dark:bg-red-950/40 dark:hover:bg-red-900/40 text-red-700 dark:text-red-300 text-xs font-bold border border-red-200 dark:border-red-800/60 transition flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Desconectar Conta</span>
                    </button>
                  </>
                ) : (
                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={handleConnectPaymentAccount}
                      className="w-full py-3 px-5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold shadow-md shadow-sky-600/30 transition flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <ExternalLink className="w-4 h-4" />
                      <span>Conectar Mercado Pago</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyAuthUrl}
                      className="w-full py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold border border-slate-200 dark:border-slate-700 transition flex items-center justify-center gap-2 cursor-pointer"
                      title="Copie o link e cole em uma aba anônima para fazer login com a conta de teste do Mercado Pago"
                    >
                      {copiedLink ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                          <span className="text-emerald-600 dark:text-emerald-400">Link Copiado!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 text-slate-500" />
                          <span>Copiar Link (Aba Anônima)</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* CARD 2: MÉTRICAS CONSOLIDADAS */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-xs">
              <div className="flex items-center justify-between text-slate-400 mb-2">
                <span className="text-xs font-semibold">Faturamento Bruto</span>
                <span className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-600">
                  <ArrowDownLeft className="w-4 h-4" />
                </span>
              </div>
              <p className="text-2xl font-black text-slate-900 dark:text-white">
                {formatCurrency(financialOverview?.metrics.gross_revenue)}
              </p>
              <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold">
                {financialOverview?.metrics.count_paid || 0} reservas aprovadas
              </span>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-xs">
              <div className="flex items-center justify-between text-slate-400 mb-2">
                <span className="text-xs font-semibold">Faturamento Líquido</span>
                <span className="p-1.5 rounded-lg bg-teal-500/10 text-teal-600">
                  <DollarSign className="w-4 h-4" />
                </span>
              </div>
              <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
                {formatCurrency(financialOverview?.metrics.net_revenue)}
              </p>
              <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">
                Após dedução das tarifas do gateway
              </span>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-xs">
              <div className="flex items-center justify-between text-slate-400 mb-2">
                <span className="text-xs font-semibold">Taxas Mercado Pago</span>
                <span className="p-1.5 rounded-lg bg-amber-500/10 text-amber-600">
                  <ArrowUpRight className="w-4 h-4" />
                </span>
              </div>
              <p className="text-2xl font-black text-slate-900 dark:text-white">
                {formatCurrency(financialOverview?.metrics.platform_fees)}
              </p>
              <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">
                Custos de processamento Pix/Cartão
              </span>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-xs">
              <div className="flex items-center justify-between text-slate-400 mb-2">
                <span className="text-xs font-semibold">Status de Transações</span>
                <span className="p-1.5 rounded-lg bg-indigo-500/10 text-indigo-600">
                  <CreditCard className="w-4 h-4" />
                </span>
              </div>
              <div className="flex items-center gap-2 mt-1">
                <span className="text-xs font-bold text-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded">
                  {financialOverview?.metrics.count_paid || 0} pagas
                </span>
                <span className="text-xs font-bold text-amber-600 bg-amber-50 dark:bg-amber-950/60 px-2 py-0.5 rounded">
                  {financialOverview?.metrics.count_pending || 0} pendentes
                </span>
                <span className="text-xs font-bold text-purple-600 bg-purple-50 dark:bg-purple-950/60 px-2 py-0.5 rounded">
                  {financialOverview?.metrics.count_refunded || 0} estornadas
                </span>
              </div>
              <span className="text-[10px] text-slate-400 mt-2 block">
                Total: {financialOverview?.metrics.total_transactions || 0} transações geradas
              </span>
            </div>
          </div>

          {/* CARD 3: TABELA / EXTRATO DE TRANSAÇÕES FINANCEIRAS */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
            {/* Table Filters Header */}
            <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-black text-slate-900 dark:text-white">
                  Extrato de Transações e Pagamentos
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Auditoria em tempo real de cobranças, identificadores gateway e conciliação bancária.
                </p>
              </div>

              {/* Status Filter Buttons */}
              <div className="flex items-center gap-1.5">
                {[
                  { id: "ALL", label: "Todas" },
                  { id: "PAID", label: "Aprovadas" },
                  { id: "PENDING", label: "Pendentes" },
                  { id: "REFUNDED", label: "Estornadas" },
                ].map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setFinancialFilter(f.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                      financialFilter === f.id
                        ? "bg-slate-900 dark:bg-emerald-600 text-white shadow-xs"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Table Content */}
            {financialLoading ? (
              <div className="p-12 text-center text-xs text-slate-500 dark:text-slate-300">
                <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-emerald-500" />
                Carregando movimentações financeiras...
              </div>
            ) : (!financialOverview?.transactions || financialOverview.transactions.length === 0) ? (
              <div className="p-12 text-center text-xs text-slate-500 dark:text-slate-300">
                Nenhuma transação encontrada para os filtros selecionados.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 uppercase text-[10px] font-bold tracking-wider border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-4 py-3">Código / MP ID</th>
                      <th className="px-4 py-3">Jogador</th>
                      <th className="px-4 py-3">Quadra & Horário</th>
                      <th className="px-4 py-3">Método</th>
                      <th className="px-4 py-3 text-right">Bruto</th>
                      <th className="px-4 py-3 text-right">Taxa MP</th>
                      <th className="px-4 py-3 text-right">Líquido</th>
                      <th className="px-4 py-3 text-center">Status</th>
                      <th className="px-4 py-3 text-right">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {financialOverview.transactions.map((t) => {
                      const isPaid = t.status === "PAID" || t.status === "CONFIRMED";
                      const isPending = t.status === "PENDING" || t.status === "PENDING_PAYMENT";
                      const isRefunded = t.status === "REFUNDED";

                      return (
                        <tr key={t.payment_id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition">
                          <td className="px-4 py-3.5">
                            <strong className="font-mono text-slate-900 dark:text-white block font-black">
                              {t.booking_code}
                            </strong>
                            <span className="text-[10px] text-slate-400 font-mono">
                              {t.mp_payment_id || `ID: ${t.payment_id.substring(0, 8)}`}
                            </span>
                          </td>
                          <td className="px-4 py-3.5">
                            <span className="font-bold text-slate-800 dark:text-slate-200 block">
                              {t.payer_name}
                            </span>
                            <span className="text-[10px] text-slate-500 dark:text-slate-400 block truncate max-w-[160px]">
                              {t.payer_email}
                            </span>
                          </td>
                          <td className="px-4 py-3.5">
                            <span className="text-slate-800 dark:text-slate-200 font-semibold block">
                              {t.court_name}
                            </span>
                            <span className="text-[10px] text-slate-400">
                              {formatSlotTimeRange(t.start_time, t.end_time)}
                            </span>
                          </td>
                          <td className="px-4 py-3.5">
                            <span className="inline-flex items-center gap-1 font-bold text-[11px] text-slate-700 dark:text-slate-300">
                              {t.payment_method === "PIX" ? (
                                <>
                                  <QrCode className="w-3.5 h-3.5 text-teal-500" />
                                  <span>Pix</span>
                                </>
                              ) : (
                                <>
                                  <CreditCard className="w-3.5 h-3.5 text-indigo-500" />
                                  <span>Cartão</span>
                                </>
                              )}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 text-right font-bold text-slate-900 dark:text-white">
                            {formatCurrency(t.amount)}
                          </td>
                          <td className="px-4 py-3.5 text-right text-slate-500 text-xs">
                            {isPaid ? (
                              <span>-{formatCurrency((t.gateway_fee ?? 0) + (t.platform_fee ?? 0))}</span>
                            ) : (
                              <span className="text-slate-400 italic" title="Estimativa de taxa antes da liquidação bancária">
                                ~{formatCurrency((t.gateway_fee ?? 0) + (t.platform_fee ?? 0))} (est.)
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-right font-extrabold text-xs">
                            {isPaid ? (
                              <span className="text-emerald-600 dark:text-emerald-400">
                                {formatCurrency(t.net_amount)}
                              </span>
                            ) : isPending ? (
                              <span className="text-amber-600 dark:text-amber-400 text-[11px] font-semibold">
                                Aguardando liquidação
                              </span>
                            ) : (
                              <span className="text-slate-400">
                                R$ 0,00
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-center">
                            {isPaid ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300">
                                <Check className="w-3 h-3 text-emerald-600" />
                                Pago
                              </span>
                            ) : isPending ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300">
                                <Clock className="w-3 h-3 text-amber-600" />
                                Aguardando
                              </span>
                            ) : isRefunded ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 dark:bg-purple-950/60 text-purple-800 dark:text-purple-300">
                                <RotateCcw className="w-3 h-3 text-purple-600" />
                                Reembolsado
                              </span>
                            ) : t.status === "PENDING_RECONCILIATION" ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300">
                                <Clock className="w-3 h-3 text-blue-600" />
                                Em Conciliação
                              </span>
                            ) : t.status === "EXPIRED" ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                                Expirado
                              </span>
                            ) : t.status === "CANCELLED" ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300">
                                Cancelado
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                                {t.status || "Pendente"}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-right">
                            {isPaid ? (
                              <button
                                type="button"
                                disabled={refundLoadingId === t.booking_id}
                                onClick={() => handleRefundBookingPayment(t.booking_id)}
                                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-rose-50 dark:bg-slate-800 dark:hover:bg-rose-950/40 text-slate-700 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 border border-slate-200 dark:border-slate-700 hover:border-rose-300 text-[11px] font-bold transition flex items-center gap-1 ml-auto cursor-pointer"
                                title="Estornar pagamento via Mercado Pago"
                              >
                                {refundLoadingId === t.booking_id ? (
                                  <div className="w-3 h-3 border-2 border-rose-600 border-t-transparent rounded-full animate-spin" />
                                ) : (
                                  <RotateCcw className="w-3 h-3" />
                                )}
                                <span>Estornar</span>
                              </button>
                            ) : (
                              <span className="text-[10px] text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ABA ANALYTICS: DASHBOARD & INDICADORES GERENCIAIS */}
      {activeTab === "analytics" && (
        <ManagerAnalyticsDashboard venueId={selectedVenueId || currentVenue?.id || ""} />
      )}

      {/* ABA MINHA ARENA & CONFIGURAÇÕES (10 Abas Organizadas V5) */}
      {activeTab === "settings" && (
        <MinhaArenaSettings />
      )}

      {/* MODAL: ADICIONAR / EDITAR CONTATO DE WHATSAPP */}
      {isContactModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveContact}
            className="bg-white dark:bg-slate-900 rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-800 animate-in fade-in zoom-in-95"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3 mb-4">
              <div className="flex items-center gap-2">
                <span className="p-1.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
                  <MessageCircle className="w-4 h-4" />
                </span>
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  {editingContact ? "Editar Contato WhatsApp" : "Novo Contato WhatsApp"}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsContactModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Setor / Departamento *
                </label>
                <select
                  value={contactForm.department}
                  onChange={(e) => setContactForm({ ...contactForm, department: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                >
                  {SECTORS_LIST.map((sec) => (
                    <option key={sec} value={sec}>{sec}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Rótulo / Nome de Identificação
                </label>
                <input
                  type="text"
                  placeholder="Ex: WhatsApp Recepção Central, Plantão Noturno"
                  value={contactForm.label || ""}
                  onChange={(e) => setContactForm({ ...contactForm, label: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Número de WhatsApp (DDD + Número) *
                </label>
                <input
                  type="tel"
                  required
                  placeholder="(11) 98888-7777"
                  value={contactForm.phone_number}
                  onChange={(e) => setContactForm({ ...contactForm, phone_number: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs font-mono focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                />
                <span className="text-[10px] text-slate-500 mt-0.5 block">
                  Validação direta: será formatado e integrado com link seguro wa.me.
                </span>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Mensagem Automática Inicial
                </label>
                <textarea
                  rows={2}
                  placeholder="Ex: Olá, gostaria de informações sobre agendamento de horários."
                  value={contactForm.custom_message || ""}
                  onChange={(e) => setContactForm({ ...contactForm, custom_message: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-6 pt-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={contactForm.is_primary}
                    onChange={(e) => setContactForm({ ...contactForm, is_primary: e.target.checked })}
                    className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                  />
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Número Principal</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={contactForm.is_active}
                    onChange={(e) => setContactForm({ ...contactForm, is_active: e.target.checked })}
                    className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                  />
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Ativo</span>
                </label>
              </div>
            </div>

            <div className="mt-6 flex gap-2">
              <button
                type="button"
                onClick={() => setIsContactModalOpen(false)}
                className="w-1/2 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs hover:bg-slate-50 dark:hover:bg-slate-800 transition"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={actionLoading}
                className="w-1/2 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-md shadow-emerald-600/20 disabled:opacity-50 transition"
              >
                {actionLoading ? "Salvando..." : "Salvar Contato"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: DETALHES DA RESERVA (Zero Orange, Marinho & Esmeralda) */}
      {selectedSlotDetails && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-800 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3 mb-4">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full bg-slate-800 dark:bg-slate-300"></span>
                <h3 className="text-base font-black text-slate-900 dark:text-white">Detalhes da Reserva</h3>
              </div>
              <button
                onClick={() => setSelectedSlotDetails(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white">
                <span className="text-[10px] uppercase font-bold text-slate-600 dark:text-slate-300 block">Horário e Quadra</span>
                <p className="text-sm font-black">{selectedSlotDetails.hour} - {selectedSlotDetails.end_hour} • {selectedSlotDetails.courtName}</p>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">Data: {currentDate}</p>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Cliente Titular:</span>
                  <strong className="text-slate-900 dark:text-white font-bold">{selectedSlotDetails.customer_name}</strong>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Tipo de Reserva:</span>
                  <span className="font-semibold text-slate-700 dark:text-slate-300">{translateStatus(selectedSlotDetails.booking_type)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Valor Cobrado:</span>
                  <strong className="text-emerald-700 dark:text-emerald-400 font-bold">{formatCurrency(selectedSlotDetails.total_amount)}</strong>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Status do Pagamento:</span>
                  {selectedSlotDetails.is_paid || selectedSlotDetails.payment_status === "PAID" ? (
                    <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-bold text-[10px]">PAGO (CONFIRMADO)</span>
                  ) : selectedSlotDetails.payment_status === "PENDING" || selectedSlotDetails.status === "HOLD" ? (
                    <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-bold text-[10px]">AGUARDANDO PAGAMENTO (HOLD)</span>
                  ) : (
                    <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-[10px]">{selectedSlotDetails.payment_status || "PENDENTE"}</span>
                  )}
                </div>
              </div>
            </div>

            <div className="mt-6 flex gap-2">
              <button
                onClick={() => setSelectedSlotDetails(null)}
                className="w-full py-2.5 rounded-xl bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-500 text-white font-bold text-xs transition"
              >
                Fechar Detalhes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: RESERVA RÁPIDA DE BALCÃO (Esmeralda) */}
      {quickBookingSlot && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleQuickBookingSubmit}
            className="bg-white dark:bg-slate-900 rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-800 animate-in fade-in zoom-in-95"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3 mb-4">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full bg-emerald-500"></span>
                <h3 className="text-base font-black text-slate-900 dark:text-white">Reserva de Balcão / Bloqueio</h3>
              </div>
              <button
                type="button"
                onClick={() => setQuickBookingSlot(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-950 dark:text-emerald-200">
                <span className="text-[10px] uppercase font-bold text-emerald-700 dark:text-emerald-400 block">Horário Disponível</span>
                <p className="text-sm font-black">{quickBookingSlot.hour} às {quickBookingSlot.end_hour}</p>
                <p className="text-xs text-emerald-800 dark:text-emerald-300 mt-0.5">{quickBookingSlot.courtName} • {currentDate}</p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Nome do Cliente / Time Balcão *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Turma do Zé, Rogério Santos..."
                  value={customerNameInput}
                  onChange={(e) => setCustomerNameInput(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-6 flex gap-2">
              <button
                type="button"
                onClick={() => setQuickBookingSlot(null)}
                className="w-1/2 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs hover:bg-slate-50 dark:hover:bg-slate-800 transition"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={actionLoading}
                className="w-1/2 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-md shadow-emerald-600/20 disabled:opacity-50 transition"
              >
                {actionLoading ? "Bloqueando..." : "Confirmar Bloqueio"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
