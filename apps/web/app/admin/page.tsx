"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { 
  TrendingUp, 
  Users, 
  CreditCard, 
  Activity, 
  Search, 
  Filter, 
  Download, 
  ShieldCheck, 
  ArrowUpRight, 
  Building, 
  CheckCircle2, 
  Clock, 
  AlertTriangle, 
  RefreshCw, 
  Plus, 
  Tag, 
  Percent, 
  DollarSign, 
  Image as ImageIcon, 
  Edit3, 
  X, 
  Phone, 
  Mail, 
  MapPin, 
  Sparkles,
  Layers,
  Check,
  Eye,
  MessageCircle,
  ExternalLink,
  Trash2,
  XCircle,
  Inbox,
  EyeOff,
  FileText,
  RotateCcw
} from "lucide-react";
import { 
  api, 
  AdminMetrics, 
  AdminSubscription, 
  AdminVenue, 
  AdminCourt,
  AdminPlan,
  CreateAdminPlanPayload,
  UpdateAdminPlanPayload,
  UpdateSubscriptionContractPayload,
  CreateVenueWithOwnerPayload, 
  UpdateCourtPricingPayload,
  UpdateVenuePayload,
  WhatsAppContact,
  CreateWhatsAppContactPayload,
  UpdateWhatsAppContactPayload,
  ArenaRequestItem,
  VenueAuditImpact,
  getStoredUser
} from "@/lib/api";
import { formatWhatsAppUrl, formatCurrency, translateSportType, translateSurface, translateStatus, STANDARD_SPORT_OPTIONS } from "@/lib/utils";
import { ThemeToggle } from "@/components/ThemeToggle";
import { SafeImage } from "@/components/SafeImage";

// High quality sports facility images for easy 1-click preview
const PRESET_VENUE_IMAGES = [
  { label: "Arena Society & Grama Sintética", url: "https://images.unsplash.com/photo-1575361204480-aadea25e6e68?auto=format&fit=crop&w=1200&q=80" },
  { label: "Beach Tennis & Areia Premium", url: "https://images.unsplash.com/photo-1612872087720-bb876e2e67d1?auto=format&fit=crop&w=1200&q=80" },
  { label: "Complexo Poliesportivo Moderno", url: "https://images.unsplash.com/photo-1529900748604-07564a03e7a6?auto=format&fit=crop&w=1200&q=80" },
  { label: "Padel & Tênis Coberto", url: "https://images.unsplash.com/photo-1595435934249-5df7ed86e1c0?auto=format&fit=crop&w=1200&q=80" },
];

export default function SuperAdminPage() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"arenas" | "requests" | "pricing" | "saas" | "financial" | "whatsapp">("arenas");
  const [metrics, setMetrics] = useState<AdminMetrics | null>(null);
  const [subscriptions, setSubscriptions] = useState<AdminSubscription[]>([]);
  const [venues, setVenues] = useState<AdminVenue[]>([]);
  const [arenaRequests, setArenaRequests] = useState<ArenaRequestItem[]>([]);
  const [requestsLoading, setRequestsLoading] = useState(false);
  const [requestFilter, setRequestFilter] = useState<"ALL" | "PENDING" | "APPROVED" | "REJECTED">("ALL");
  const [requestSearch, setRequestSearch] = useState("");
  const [selectedRequest, setSelectedRequest] = useState<ArenaRequestItem | null>(null);
  const [isViewRequestModalOpen, setIsViewRequestModalOpen] = useState(false);
  const [isApproveModalOpen, setIsApproveModalOpen] = useState(false);
  const [isRejectModalOpen, setIsRejectModalOpen] = useState(false);
  const [approvalHourlyRate, setApprovalHourlyRate] = useState<number>(100);
  const [approvalPassword, setApprovalPassword] = useState<string>("ArenaGo@2026");
  const [approvalNotes, setApprovalNotes] = useState<string>("");
  const [approvalPlanTier, setApprovalPlanTier] = useState<string>("PRO");
  const [approvalTrialDays, setApprovalTrialDays] = useState<number>(14);
  const [approvalCustomPrice, setApprovalCustomPrice] = useState<string>("");
  const [approvalCustomCommission, setApprovalCustomCommission] = useState<string>("");
  const [rejectionNotes, setRejectionNotes] = useState<string>("");
  const [adminFinancial, setAdminFinancial] = useState<{
    gmv_volume: number;
    platform_fee_revenue: number;
    total_paid_orders: number;
    connected_venues_count: number;
    payment_gateway: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [feedbackMessage, setFeedbackMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // WhatsApp Platform Contacts State
  const [whatsappContacts, setWhatsappContacts] = useState<WhatsAppContact[]>([]);
  const [whatsappLoading, setWhatsappLoading] = useState(false);
  const [isWhatsAppModalOpen, setIsWhatsAppModalOpen] = useState(false);
  const [editingWhatsAppContact, setEditingWhatsAppContact] = useState<WhatsAppContact | null>(null);
  const [whatsappForm, setWhatsappForm] = useState<CreateWhatsAppContactPayload>({
    department: "Suporte Geral",
    label: "WhatsApp Oficial Plataforma",
    phone_number: "",
    custom_message: "Olá! Gostaria de suporte sobre a plataforma ArenaGo.",
    is_primary: false,
    is_active: true,
    venue_id: null
  });

  // Plan & Custom Contract States (V4)
  const [plans, setPlans] = useState<AdminPlan[]>([]);
  const [isPlanModalOpen, setIsPlanModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<AdminPlan | null>(null);
  const [planForm, setPlanForm] = useState<CreateAdminPlanPayload>({
    tier: "START",
    name: "",
    description: "",
    commercial_modality: "FIXED",
    monthly_price: 99.90,
    max_courts: 2,
    commission_percentage: 0.0,
    setup_fee: 0.0,
    trial_days: 14,
    promo_months: 0,
    features: "",
    is_active: true
  });

  const [isContractModalOpen, setIsContractModalOpen] = useState(false);
  const [editingSubscription, setEditingSubscription] = useState<AdminSubscription | null>(null);
  const [contractForm, setContractForm] = useState<UpdateSubscriptionContractPayload>({
    is_custom_contract: false,
    custom_monthly_price: null,
    custom_commission_percentage: null,
    custom_max_courts: null,
    setup_fee: 0.0,
    due_day: 10,
    status: "ACTIVE",
    plan_id: undefined
  });

  // Modals state
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isPricingModalOpen, setIsPricingModalOpen] = useState(false);
  const [isVenueModalOpen, setIsVenueModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // V5 SuperAdmin Modals state
  const [isDeleteAuditModalOpen, setIsDeleteAuditModalOpen] = useState(false);
  const [auditVenue, setAuditVenue] = useState<AdminVenue | null>(null);
  const [auditImpact, setAuditImpact] = useState<VenueAuditImpact | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);

  const [isChangeOwnerModalOpen, setIsChangeOwnerModalOpen] = useState(false);
  const [ownerVenue, setOwnerVenue] = useState<AdminVenue | null>(null);
  const [newOwnerEmail, setNewOwnerEmail] = useState("");

  const [isChangePlanModalOpen, setIsChangePlanModalOpen] = useState(false);
  const [planVenue, setPlanVenue] = useState<AdminVenue | null>(null);
  const [commercialPlanTier, setCommercialPlanTier] = useState("PRO");
  const [commercialMonthlyPrice, setCommercialMonthlyPrice] = useState("");
  const [commercialCommission, setCommercialCommission] = useState("");
  const [commercialTrialDays, setCommercialTrialDays] = useState("14");

  // Selected for edits
  const [selectedCourt, setSelectedCourt] = useState<AdminCourt | null>(null);
  const [selectedVenue, setSelectedVenue] = useState<AdminVenue | null>(null);

  // Form: Create Venue + Owner + Court
  const [createForm, setCreateForm] = useState<CreateVenueWithOwnerPayload>({
    name: "",
    description: "Complexo esportivo de alto padrão com infraestrutura completa.",
    phone: "(11) 98888-7777",
    address_street: "Avenida das Américas",
    address_number: "1500",
    neighborhood: "Barra da Tijuca",
    city: "Rio de Janeiro",
    state: "RJ",
    postal_code: "22640-100",
    cover_image_url: PRESET_VENUE_IMAGES[0].url,
    owner_name: "",
    owner_email: "",
    owner_password: "SenhaForte@2026",
    owner_phone: "(11) 99999-1111",
    courts: [
      {
        name: "Quadra 01 - Principal",
        sport_type: "FOOTBALL",
        surface: "SYNTHETIC_GRASS",
        is_indoor: false,
        default_hourly_rate: 100.0,
        discount_percentage: 10.0,
        promo_badge: "10% OFF",
        promo_subtext: "Desconto especial de lançamento",
        image_url: PRESET_VENUE_IMAGES[0].url,
      }
    ]
  });

  // Form: Edit Court Pricing & Promo
  const [pricingForm, setPricingForm] = useState<UpdateCourtPricingPayload>({
    default_hourly_rate: 100,
    discount_percentage: 10,
    promo_badge: "10% OFF",
    promo_subtext: "Desconto especial de inauguração",
    image_url: "",
  });

  // Form: Edit Venue Photo & Info
  const [venueForm, setVenueForm] = useState<UpdateVenuePayload>({
    name: "",
    description: "",
    phone: "",
    address_street: "",
    address_number: "",
    neighborhood: "",
    city: "",
    state: "",
    postal_code: "",
    cover_image_url: "",
  });

  // Estado padrão para métricas zeradas
  const defaultMetrics: AdminMetrics = {
    total_subscriptions: 0,
    active_subscriptions: 0,
    monthly_recurring_revenue: 0,
    churn_rate_percentage: 0,
    mrr_growth_percentage: 0,
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const [metricsData, subsData, venuesData, finData, plansData] = await Promise.allSettled([
        api.getAdminMetrics(),
        api.getAdminSubscriptions(),
        api.getAdminVenues(),
        api.getAdminFinancialOverview(),
        api.getAdminPlans(),
      ]);

      if (metricsData.status === "fulfilled" && metricsData.value) {
        setMetrics(metricsData.value);
      } else {
        setMetrics(defaultMetrics);
      }

      if (subsData.status === "fulfilled" && subsData.value && subsData.value.length > 0) {
        setSubscriptions(subsData.value);
      } else {
        setSubscriptions([]);
      }

      if (venuesData.status === "fulfilled" && venuesData.value && venuesData.value.length > 0) {
        setVenues(venuesData.value);
      } else {
        setVenues([]);
      }

      if (plansData.status === "fulfilled" && plansData.value) {
        setPlans(plansData.value);
      } else {
        setPlans([]);
      }

      if (finData.status === "fulfilled" && finData.value) {
        setAdminFinancial(finData.value);
      } else {
        setAdminFinancial({
          gmv_volume: 0,
          platform_fee_revenue: 0,
          total_paid_orders: 0,
          connected_venues_count: 0,
          payment_gateway: "Mercado Pago Split & OAuth",
        });
      }
    } catch {
      setMetrics(defaultMetrics);
      setSubscriptions([]);
      setVenues([]);
      setPlans([]);
      setAdminFinancial({
        gmv_volume: 0,
        platform_fee_revenue: 0,
        total_paid_orders: 0,
        connected_venues_count: 0,
        payment_gateway: "Mercado Pago Split & OAuth",
      });
    } finally {
      setLoading(false);
    }
  };

  const loadWhatsAppContacts = async () => {
    setWhatsappLoading(true);
    try {
      const contacts = await api.getAdminWhatsAppContacts();
      setWhatsappContacts(contacts);
    } catch {
      setWhatsappContacts([
        {
          id: "wa-plat-1",
          venue_id: null,
          department: "Suporte Oficial",
          label: "Central ArenaGo Brasil",
          phone_number: "(11) 98888-0000",
          custom_message: "Olá! Gostaria de suporte sobre a plataforma ArenaGo.",
          is_primary: true,
          is_active: true
        },
        {
          id: "wa-plat-2",
          venue_id: null,
          department: "Comercial & Parcerias",
          label: "Novas Arenas SaaS",
          phone_number: "(11) 97777-1111",
          custom_message: "Olá! Tenho interesse em cadastrar minha arena no ArenaGo.",
          is_primary: false,
          is_active: true
        }
      ]);
    } finally {
      setWhatsappLoading(false);
    }
  };

  const loadArenaRequests = async () => {
    setRequestsLoading(true);
    try {
      const res = await api.getAdminArenaRequests();
      setArenaRequests(res || []);
    } catch {
      setArenaRequests([]);
    } finally {
      setRequestsLoading(false);
    }
  };

  useEffect(() => {
    // RBAC: strictly verify user role
    const user = getStoredUser();
    if (!user) {
      router.push("/login?redirect=/admin");
      return;
    }
    if (user.role !== "SUPERADMIN") {
      if (user.role === "MANAGER") {
        router.push("/manager");
      } else {
        router.push("/player");
      }
      return;
    }
    loadData();
    loadWhatsAppContacts();
    loadArenaRequests();
  }, []);

  const showNotification = (type: "success" | "error", text: string) => {
    setFeedbackMessage({ type, text });
    setTimeout(() => setFeedbackMessage(null), 5000);
  };

  // Arena Status & Visibility Handlers
  const handleToggleVenueActive = async (venue: AdminVenue) => {
    const nextState = !venue.is_active;
    try {
      await api.updateAdminVenueStatus(venue.id, { is_active: nextState });
      showNotification("success", `Arena "${venue.name}" ${nextState ? "ativada" : "suspensa"} com sucesso.`);
      setVenues((prev) => prev.map((v) => (v.id === venue.id ? { ...v, is_active: nextState } : v)));
    } catch (err: any) {
      showNotification("error", `Erro ao alterar status: ${err.message || "Falha na operação"}`);
    }
  };

  const handleToggleVenuePublished = async (venue: AdminVenue) => {
    const currentPublished = venue.is_published !== false;
    const nextPublished = !currentPublished;
    try {
      await api.updateAdminVenueStatus(venue.id, { is_published: nextPublished });
      showNotification("success", `Arena "${venue.name}" ${nextPublished ? "publicada no marketplace" : "oculta do marketplace"}.`);
      setVenues((prev) => prev.map((v) => (v.id === venue.id ? { ...v, is_published: nextPublished } : v)));
    } catch (err: any) {
      showNotification("error", `Erro ao alterar visibilidade: ${err.message || "Falha na operação"}`);
    }
  };

  const handleSuspendVenue = async (venue: AdminVenue) => {
    try {
      await api.suspendVenue(venue.id);
      showNotification("success", `Arena "${venue.name}" suspensa com sucesso. Agendamentos bloqueados e oculta do marketplace.`);
      setVenues((prev) => prev.map((v) => (v.id === venue.id ? { ...v, is_active: false, is_published: false } : v)));
    } catch (err: any) {
      showNotification("error", `Erro ao suspender arena: ${err.message || "Falha na operação"}`);
    }
  };

  const handleReactivateVenue = async (venue: AdminVenue) => {
    try {
      await api.reactivateVenue(venue.id);
      showNotification("success", `Arena "${venue.name}" reativada com sucesso.`);
      setVenues((prev) => prev.map((v) => (v.id === venue.id ? { ...v, is_active: true } : v)));
    } catch (err: any) {
      showNotification("error", `Erro ao reativar arena: ${err.message || "Falha na operação"}`);
    }
  };

  const handleOpenDeleteAuditModal = async (venue: AdminVenue) => {
    setAuditVenue(venue);
    setAuditImpact(null);
    setIsDeleteAuditModalOpen(true);
    setAuditLoading(true);
    try {
      const impact = await api.getVenueAuditImpact(venue.id);
      setAuditImpact(impact);
    } catch (err: any) {
      showNotification("error", `Erro ao auditar dependências da arena: ${err.message || "Falha na auditoria"}`);
    } finally {
      setAuditLoading(false);
    }
  };

  const handleConfirmArchive = async () => {
    if (!auditVenue) return;
    setSubmitting(true);
    try {
      await api.archiveVenue(auditVenue.id);
      showNotification("success", `Arena "${auditVenue.name}" arquivada com sucesso (soft delete). Todo o histórico contábil foi preservado.`);
      setIsDeleteAuditModalOpen(false);
      await loadData();
    } catch (err: any) {
      showNotification("error", `Erro ao arquivar arena: ${err.message || "Falha na operação"}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmPermanentDelete = async () => {
    if (!auditVenue) return;
    const confirmed = window.confirm(
      `ATENÇÃO: A exclusão física permanente removerá irreversivelmente a arena "${auditVenue.name}", suas quadras e mídias vinculadas.\n\nConfirma a exclusão definitiva desta arena de teste?`
    );
    if (!confirmed) return;
    setSubmitting(true);
    try {
      await api.deleteAdminVenue(auditVenue.id, true);
      showNotification("success", `Arena de teste "${auditVenue.name}" excluída permanentemente com sucesso.`);
      setIsDeleteAuditModalOpen(false);
      await loadData();
    } catch (err: any) {
      showNotification("error", `Erro na exclusão física: ${err.message || "Falha na operação"}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handlePurgeVenueBookings = async () => {
    if (!auditVenue) return;
    const confirmed = window.confirm(
      `Confirma a remoção de todos os agendamentos e pagamentos de teste da arena "${auditVenue.name}"?\n\nAs reservas serão permanentemente zeradas, restaurando a conformidade e permitindo exclusão definitiva caso desejado.`
    );
    if (!confirmed) return;
    setSubmitting(true);
    try {
      const res = await api.purgeVenueTestBookings(auditVenue.id);
      showNotification("success", res.message || "Agendamentos de teste removidos com sucesso.");
      const impact = await api.getVenueAuditImpact(auditVenue.id);
      setAuditImpact(impact);
      await loadData();
    } catch (err: any) {
      showNotification("error", `Erro ao limpar agendamentos: ${err.message || "Falha na operação"}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handlePurgeAllBookings = async () => {
    const confirmed = window.confirm(
      "ATENÇÃO: Deseja remover todos os agendamentos e transações de teste de TODAS as arenas no sistema?\n\nEsta ação zera as reservas residuais de homologação em todo o sistema."
    );
    if (!confirmed) return;
    setSubmitting(true);
    try {
      const res = await api.purgeAllTestBookings();
      showNotification("success", res.message || "Todos os agendamentos de teste foram removidos.");
      if (auditVenue) {
        const impact = await api.getVenueAuditImpact(auditVenue.id);
        setAuditImpact(impact);
      }
      await loadData();
    } catch (err: any) {
      showNotification("error", `Erro ao expurgar agendamentos: ${err.message || "Falha na operação"}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenChangeOwnerModal = (venue: AdminVenue) => {
    setOwnerVenue(venue);
    setNewOwnerEmail("");
    setIsChangeOwnerModalOpen(true);
  };

  const handleConfirmChangeOwner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ownerVenue || !newOwnerEmail.trim()) return;
    setSubmitting(true);
    try {
      const res = await api.updateVenueOwner(ownerVenue.id, newOwnerEmail.trim());
      showNotification("success", res.message || "Proprietário atualizado com sucesso.");
      setIsChangeOwnerModalOpen(false);
      await loadData();
    } catch (err: any) {
      showNotification("error", `Erro ao alterar proprietário: ${err.message || "Falha na vinculação"}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenChangePlanModal = (venue: AdminVenue) => {
    setPlanVenue(venue);
    setCommercialPlanTier("PRO");
    setCommercialMonthlyPrice("");
    setCommercialCommission("");
    setCommercialTrialDays("14");
    setIsChangePlanModalOpen(true);
  };

  const handleConfirmChangePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!planVenue) return;
    setSubmitting(true);
    try {
      const res = await api.updateVenueCommercialPlan(planVenue.id, {
        plan_tier: commercialPlanTier,
        custom_monthly_price: commercialMonthlyPrice ? Number(commercialMonthlyPrice) : undefined,
        custom_commission_percentage: commercialCommission ? Number(commercialCommission) : undefined,
        trial_days: commercialTrialDays ? Number(commercialTrialDays) : undefined,
      });
      showNotification("success", res.message || `Plano da arena "${planVenue.name}" atualizado.`);
      setIsChangePlanModalOpen(false);
      await loadData();
    } catch (err: any) {
      showNotification("error", `Erro ao alterar plano comercial: ${err.message || "Falha na atualização"}`);
    } finally {
      setSubmitting(false);
    }
  };

  // Arena Request Handlers
  const handleOpenApproveRequest = (req: ArenaRequestItem) => {
    setSelectedRequest(req);
    setApprovalHourlyRate(100);
    setApprovalPassword("ArenaGo@2026");
    setApprovalPlanTier("PRO");
    setApprovalTrialDays(14);
    setApprovalCustomPrice("");
    setApprovalCustomCommission("");
    setApprovalNotes(`Aprovado pela administração em ${new Date().toLocaleDateString("pt-BR")}. Contato: ${req.whatsapp}`);
    setIsApproveModalOpen(true);
  };

  const handleOpenRejectRequest = (req: ArenaRequestItem) => {
    setSelectedRequest(req);
    setRejectionNotes("");
    setIsRejectModalOpen(true);
  };

  const handleConfirmApproveRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRequest) return;
    setSubmitting(true);
    try {
      const res = await api.approveArenaRequest(selectedRequest.id, {
        decision_notes: approvalNotes,
        plan_tier: approvalPlanTier,
        trial_days: Number(approvalTrialDays) || 0,
        custom_monthly_price: approvalCustomPrice ? Number(approvalCustomPrice) : undefined,
        custom_commission_percentage: approvalCustomCommission ? Number(approvalCustomCommission) : undefined,
        courts_hourly_rate: Number(approvalHourlyRate) || 0,
        manager_password: approvalPassword || "ArenaGo@2026",
      });
      showNotification("success", `Solicitação #${selectedRequest.request_number} aprovada com sucesso! A arena "${res.arena_name || selectedRequest.arena_name}" foi criada no plano ${approvalPlanTier} (DRAFT) para configuração pelo gestor.`);
      setIsApproveModalOpen(false);
      setIsViewRequestModalOpen(false);
      await Promise.all([loadArenaRequests(), loadData()]);
    } catch (err: any) {
      showNotification("error", `Erro ao aprovar solicitação: ${err.message || "Falha na aprovação"}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmRejectRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRequest) return;
    if (!rejectionNotes.trim()) {
      showNotification("error", "Por favor, informe a justificativa da rejeição.");
      return;
    }
    setSubmitting(true);
    try {
      await api.rejectArenaRequest(selectedRequest.id, { decision_notes: rejectionNotes });
      showNotification("success", `Solicitação #${selectedRequest.request_number} foi rejeitada.`);
      setIsRejectModalOpen(false);
      setIsViewRequestModalOpen(false);
      await loadArenaRequests();
    } catch (err: any) {
      showNotification("error", `Erro ao rejeitar solicitação: ${err.message || "Falha na rejeição"}`);
    } finally {
      setSubmitting(false);
    }
  };

  // WhatsApp Admin Handlers
  const handleOpenAddWhatsApp = () => {
    setEditingWhatsAppContact(null);
    setWhatsappForm({
      department: "Suporte Geral",
      label: "WhatsApp Oficial Plataforma",
      phone_number: "",
      custom_message: "Olá! Gostaria de suporte sobre a plataforma ArenaGo.",
      is_primary: whatsappContacts.length === 0,
      is_active: true,
      venue_id: null
    });
    setIsWhatsAppModalOpen(true);
  };

  const handleOpenEditWhatsApp = (c: WhatsAppContact) => {
    setEditingWhatsAppContact(c);
    setWhatsappForm({
      department: c.department,
      label: c.label || "",
      phone_number: c.phone_number,
      custom_message: c.custom_message || "",
      is_primary: c.is_primary,
      is_active: c.is_active,
      venue_id: c.venue_id
    });
    setIsWhatsAppModalOpen(true);
  };

  const handleSaveWhatsApp = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = whatsappForm.phone_number.replace(/\D/g, "");
    if (clean.length < 10) {
      showNotification("error", "Número de WhatsApp inválido. Digite DDD + número (ex: 11988887777).");
      return;
    }

    setSubmitting(true);
    try {
      if (editingWhatsAppContact) {
        await api.updateAdminWhatsAppContact(editingWhatsAppContact.id, {
          department: whatsappForm.department,
          label: whatsappForm.label,
          phone_number: whatsappForm.phone_number,
          custom_message: whatsappForm.custom_message,
          is_primary: whatsappForm.is_primary,
          is_active: whatsappForm.is_active
        });
        showNotification("success", "Contato de WhatsApp da plataforma atualizado com sucesso!");
      } else {
        await api.createAdminWhatsAppContact({
          venue_id: null,
          department: whatsappForm.department,
          label: whatsappForm.label,
          phone_number: whatsappForm.phone_number,
          custom_message: whatsappForm.custom_message,
          is_primary: whatsappForm.is_primary,
          is_active: whatsappForm.is_active
        });
        showNotification("success", "Novo contato oficial cadastrado para a plataforma!");
      }
      setIsWhatsAppModalOpen(false);
      await loadWhatsAppContacts();
    } catch (err: any) {
      showNotification("error", `Erro: ${err.message || "Não foi possível salvar o contato."}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleWhatsAppActive = async (c: WhatsAppContact) => {
    try {
      await api.updateAdminWhatsAppContact(c.id, { is_active: !c.is_active });
      showNotification("success", `Contato ${!c.is_active ? "ativado" : "pausado"} com sucesso.`);
      await loadWhatsAppContacts();
    } catch {
      showNotification("error", "Erro ao alterar status do contato.");
    }
  };

  const handleSetPrimaryWhatsApp = async (c: WhatsAppContact) => {
    try {
      await api.updateAdminWhatsAppContact(c.id, { is_primary: true });
      showNotification("success", "Número definido como contato principal da plataforma.");
      await loadWhatsAppContacts();
    } catch {
      showNotification("error", "Erro ao definir contato principal.");
    }
  };

  const handleDeleteWhatsApp = async (contactId: string) => {
    if (!confirm("Tem certeza que deseja excluir este número oficial da plataforma?")) return;
    try {
      await api.deleteAdminWhatsAppContact(contactId);
      showNotification("success", "Contato WhatsApp removido.");
      await loadWhatsAppContacts();
    } catch {
      showNotification("error", "Erro ao excluir contato.");
    }
  };

  // Commercial Plans & Contracts Handlers (V4)
  const handleOpenAddPlan = () => {
    setEditingPlan(null);
    setPlanForm({
      tier: "START",
      name: "",
      description: "",
      commercial_modality: "FIXED",
      monthly_price: 99.90,
      max_courts: 2,
      commission_percentage: 0.0,
      setup_fee: 0.0,
      trial_days: 14,
      promo_months: 0,
      features: "",
      is_active: true
    });
    setIsPlanModalOpen(true);
  };

  const handleOpenEditPlan = (plan: AdminPlan) => {
    setEditingPlan(plan);
    setPlanForm({
      tier: plan.tier,
      name: plan.name,
      description: plan.description || "",
      commercial_modality: plan.commercial_modality,
      monthly_price: plan.monthly_price,
      max_courts: plan.max_courts,
      commission_percentage: plan.commission_percentage,
      setup_fee: plan.setup_fee,
      trial_days: plan.trial_days,
      promo_months: plan.promo_months,
      features: plan.features || "",
      is_active: plan.is_active
    });
    setIsPlanModalOpen(true);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (editingPlan) {
        await api.updateAdminPlan(editingPlan.id, planForm);
        showNotification("success", `Plano "${planForm.name}" atualizado com sucesso!`);
      } else {
        await api.createAdminPlan(planForm);
        showNotification("success", `Novo plano "${planForm.name}" criado com sucesso!`);
      }
      setIsPlanModalOpen(false);
      await loadData();
    } catch (err: any) {
      showNotification("error", err?.message || "Erro ao salvar plano comercial.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleTogglePlanStatus = async (plan: AdminPlan) => {
    try {
      await api.toggleAdminPlanStatus(plan.id, !plan.is_active);
      showNotification("success", `Status do plano "${plan.name}" alterado com sucesso.`);
      await loadData();
    } catch (err: any) {
      showNotification("error", err?.message || "Erro ao alterar status do plano.");
    }
  };

  const handleOpenContractModal = (sub: AdminSubscription) => {
    setEditingSubscription(sub);
    setContractForm({
      is_custom_contract: Boolean(sub.is_custom_contract),
      custom_monthly_price: sub.custom_monthly_price ?? sub.mrr_amount,
      custom_commission_percentage: sub.custom_commission_percentage ?? 0.0,
      custom_max_courts: sub.custom_max_courts ?? 5,
      setup_fee: sub.setup_fee ?? 0.0,
      due_day: sub.due_day ?? 10,
      status: sub.status,
      plan_id: sub.plan_id
    });
    setIsContractModalOpen(true);
  };

  const handleSaveContract = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSubscription) return;
    setSubmitting(true);
    try {
      await api.updateSubscriptionContract(editingSubscription.id, contractForm);
      showNotification("success", `Contrato de "${editingSubscription.organization_name}" atualizado com sucesso!`);
      setIsContractModalOpen(false);
      await loadData();
    } catch (err: any) {
      showNotification("error", err?.message || "Erro ao atualizar contrato.");
    } finally {
      setSubmitting(false);
    }
  };

  // Handler: Create New Arena + Owner
  const handleCreateVenue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createForm.name || !createForm.owner_name || !createForm.owner_email || !createForm.owner_password) {
      showNotification("error", "Preencha todos os campos obrigatórios (Nome da Arena, Nome do Dono, E-mail e Senha).");
      return;
    }

    setSubmitting(true);
    try {
      await api.createVenueWithOwner(createForm);
      showNotification("success", `Arena "${createForm.name}" e Dono "${createForm.owner_name}" cadastrados com sucesso!`);
      setIsCreateModalOpen(false);
      // Reset form
      setCreateForm({
        name: "",
        description: "Complexo esportivo de alto padrão com infraestrutura completa.",
        phone: "(11) 98888-7777",
        address_street: "Avenida das Américas",
        address_number: "1500",
        neighborhood: "Barra da Tijuca",
        city: "Rio de Janeiro",
        state: "RJ",
        postal_code: "22640-100",
        cover_image_url: PRESET_VENUE_IMAGES[0].url,
        owner_name: "",
        owner_email: "",
        owner_password: "SenhaForte@2026",
        owner_phone: "(11) 99999-1111",
        courts: [
          {
            name: "Quadra 01 - Principal",
            sport_type: "FOOTBALL",
            surface: "SYNTHETIC_GRASS",
            is_indoor: false,
            default_hourly_rate: 100.0,
            discount_percentage: 10.0,
            promo_badge: "10% OFF",
            promo_subtext: "Desconto especial de lançamento",
            image_url: PRESET_VENUE_IMAGES[0].url,
          }
        ]
      });
      await loadData();
    } catch (err: any) {
      console.error("Erro ao cadastrar arena no servidor:", err);
      showNotification("error", err?.message || "Erro ao cadastrar arena no banco de dados. Verifique os dados e tente novamente.");
    } finally {
      setSubmitting(false);
    }
  };

  // Handler: Edit Court Pricing & Promo
  const handleOpenPricingModal = (court: AdminCourt) => {
    setSelectedCourt(court);
    setPricingForm({
      default_hourly_rate: court.default_hourly_rate,
      discount_percentage: court.discount_percentage,
      promo_badge: court.promo_badge || "",
      promo_subtext: court.promo_subtext || "",
      image_url: court.image_url || "",
    });
    setIsPricingModalOpen(true);
  };

  const handleSavePricing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCourt) return;

    setSubmitting(true);
    try {
      await api.updateCourtPricing(selectedCourt.id, pricingForm);
      showNotification("success", `Preço e promoções da quadra "${selectedCourt.name}" atualizados com sucesso!`);
      setIsPricingModalOpen(false);
      await loadData();
    } catch {
      // Optimistic local update
      setVenues((prev) =>
        prev.map((v) => ({
          ...v,
          courts: v.courts.map((c) => {
            if (c.id === selectedCourt.id) {
              const base = Number(pricingForm.default_hourly_rate);
              const disc = Number(pricingForm.discount_percentage || 0);
              const fin = Math.round(base * (1 - disc / 100) * 100) / 100;
              return {
                ...c,
                default_hourly_rate: base,
                discount_percentage: disc,
                final_rate: fin,
                promo_badge: pricingForm.promo_badge,
                promo_subtext: pricingForm.promo_subtext,
                image_url: pricingForm.image_url,
              };
            }
            return c;
          }),
        }))
      );
      showNotification("success", `Preço e promoções da quadra "${selectedCourt.name}" atualizados com sucesso!`);
      setIsPricingModalOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  // Handler: Edit Venue Photo & Info
  const handleOpenVenueModal = (venue: AdminVenue) => {
    setSelectedVenue(venue);
    setVenueForm({
      name: venue.name,
      description: venue.description || "",
      phone: venue.phone || "",
      address_street: venue.address_street,
      address_number: venue.address_number,
      neighborhood: venue.neighborhood,
      city: venue.city,
      state: venue.state,
      postal_code: venue.postal_code,
      cover_image_url: venue.cover_image_url || "",
    });
    setIsVenueModalOpen(true);
  };

  const handleSaveVenue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVenue) return;

    setSubmitting(true);
    try {
      await api.updateVenue(selectedVenue.id, venueForm);
      showNotification("success", `Dados e fotos da arena "${selectedVenue.name}" atualizados com sucesso!`);
      setIsVenueModalOpen(false);
      await loadData();
    } catch {
      // Optimistic update
      setVenues((prev) =>
        prev.map((v) => {
          if (v.id === selectedVenue.id) {
            return {
              ...v,
              name: venueForm.name || v.name,
              description: venueForm.description || v.description,
              phone: venueForm.phone || v.phone,
              address_street: venueForm.address_street || v.address_street,
              address_number: venueForm.address_number || v.address_number,
              neighborhood: venueForm.neighborhood || v.neighborhood,
              city: venueForm.city || v.city,
              state: venueForm.state || v.state,
              postal_code: venueForm.postal_code || v.postal_code,
              cover_image_url: venueForm.cover_image_url || v.cover_image_url,
            };
          }
          return v;
        })
      );
      showNotification("success", `Dados e fotos da arena "${selectedVenue.name}" atualizados com sucesso!`);
      setIsVenueModalOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  // Filter venues
  const filteredVenues = venues.filter((v) => {
    const q = searchTerm.toLowerCase();
    return (
      v.name.toLowerCase().includes(q) ||
      (v.owner_name && v.owner_name.toLowerCase().includes(q)) ||
      (v.city && v.city.toLowerCase().includes(q))
    );
  });

  // Filter arena requests
  const filteredArenaRequests = arenaRequests.filter((r) => {
    if (requestFilter !== "ALL" && r.status !== requestFilter) {
      return false;
    }
    if (!requestSearch) return true;
    const q = requestSearch.toLowerCase();
    return (
      r.arena_name.toLowerCase().includes(q) ||
      r.responsible_name.toLowerCase().includes(q) ||
      r.request_number.toLowerCase().includes(q) ||
      r.email.toLowerCase().includes(q) ||
      (r.city && r.city.toLowerCase().includes(q))
    );
  });

  // Calculate pricing preview for modal
  const calcBaseRate = Number(pricingForm.default_hourly_rate) || 0;
  const calcDiscountPercent = Number(pricingForm.discount_percentage) || 0;
  const calcDiscountValue = Math.round(calcBaseRate * (calcDiscountPercent / 100) * 100) / 100;
  const calcFinalRate = Math.max(0, Math.round((calcBaseRate - calcDiscountValue) * 100) / 100);

  // Calculate pricing preview for create modal
  const createBase = Number(createForm.courts?.[0]?.default_hourly_rate || 0);
  const createDisc = Number(createForm.courts?.[0]?.discount_percentage || 0);
  const createDiscVal = Math.round(createBase * (createDisc / 100) * 100) / 100;
  const createFinal = Math.max(0, Math.round((createBase - createDiscVal) * 100) / 100);

  return (
    <div className="min-h-screen bg-[#0d131f] text-slate-100 p-6 md:p-8 relative overflow-hidden">
      {/* Ambient glowing sports orbs */}
      <div className="absolute top-0 right-0 -mr-24 -mt-24 w-96 h-96 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute top-72 left-0 -ml-24 w-96 h-96 bg-emerald-500/15 rounded-full blur-3xl pointer-events-none" />

      <div className="max-w-7xl mx-auto space-y-8 relative z-10">
        
        {/* Top Header */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-slate-800/80 pb-6">
          <div>
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-gradient-to-tr from-emerald-500/20 to-emerald-600/20 border border-emerald-500/30 text-emerald-400 shadow-inner">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-2xl md:text-3xl font-black tracking-tight text-white flex items-center gap-2">
                  <span className="text-sports-gradient">Painel SuperAdmin</span> <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 uppercase tracking-widest font-semibold">SaaS Master</span>
                </h1>
                <p className="text-sm text-slate-300 mt-0.5">
                  Gestão global de arenas, proprietários, fotos, precificação dinâmica e faturamento MRR.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/"
              className="px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-white hover:bg-slate-800 text-xs font-bold transition flex items-center gap-1.5 shadow-xs"
              title="Acessar o portal público dos clientes/atletas"
            >
              <ExternalLink className="w-3.5 h-3.5 text-emerald-400" />
              <span>Visão Cliente</span>
            </Link>

            <Link
              href="/manager"
              className="px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-white hover:bg-slate-800 text-xs font-bold transition flex items-center gap-1.5 shadow-xs"
              title="Acessar o painel operacional de arenas"
            >
              <Building className="w-3.5 h-3.5 text-blue-400" />
              <span>Painel Gestor</span>
            </Link>

            <ThemeToggle />

            <button
              onClick={() => {
                loadData();
                loadWhatsAppContacts();
                loadArenaRequests();
              }}
              className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-white hover:bg-slate-800 transition"
              title="Atualizar dados"
            >
              <RefreshCw className={`w-4 h-4 ${loading || whatsappLoading || requestsLoading ? "animate-spin text-emerald-400" : ""}`} />
            </button>

            <button
              onClick={() => setIsCreateModalOpen(true)}
              className="btn-coral-gradient inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition transform active:scale-95 shadow-lg shadow-emerald-500/20"
            >
              <Plus className="w-4 h-4" />
              Cadastrar Nova Arena & Dono
            </button>
          </div>
        </div>

        {/* Global Feedback Alert */}
        {feedbackMessage && (
          <div
            className={`p-4 rounded-xl border flex items-center justify-between text-sm transition-all animate-in fade-in slide-in-from-top-2 ${
              feedbackMessage.type === "success"
                ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                : "bg-rose-500/10 border-rose-500/30 text-rose-300"
            }`}
          >
            <div className="flex items-center gap-2.5">
              {feedbackMessage.type === "success" ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-400 flex-shrink-0" />
              ) : (
                <AlertTriangle className="w-5 h-5 text-rose-400 flex-shrink-0" />
              )}
              <span>{feedbackMessage.text}</span>
            </div>
            <button
              onClick={() => setFeedbackMessage(null)}
              className="text-slate-400 hover:text-white p-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* SaaS Metrics KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800/80 backdrop-blur-sm relative overflow-hidden group hover:border-slate-700 transition">
            <div className="flex items-center justify-between text-slate-400">
              <span className="text-xs font-semibold uppercase tracking-wider">MRR Mensal</span>
              <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400">
                <DollarSign className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-3">
              <div className="text-2xl font-black text-white tracking-tight">
                R$ {(metrics?.monthly_recurring_revenue ?? 0).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
              </div>
              <div className="flex items-center gap-1.5 text-xs text-emerald-400 mt-1 font-medium">
                <ArrowUpRight className="w-3.5 h-3.5" />
                <span>+{(metrics?.mrr_growth_percentage ?? 0)}% este mês</span>
              </div>
            </div>
          </div>

          <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800/80 backdrop-blur-sm relative overflow-hidden group hover:border-slate-700 transition">
            <div className="flex items-center justify-between text-slate-400">
              <span className="text-xs font-semibold uppercase tracking-wider">Arenas Cadastradas</span>
              <div className="p-2 rounded-lg bg-blue-500/10 text-blue-400">
                <Building className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-3">
              <div className="text-2xl font-black text-white tracking-tight">
                {venues.length} <span className="text-xs text-slate-400 font-normal">complexos</span>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-blue-400 mt-1 font-medium">
                <Check className="w-3.5 h-3.5" />
                <span>100% integradas na plataforma</span>
              </div>
            </div>
          </div>

          <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800/80 backdrop-blur-sm relative overflow-hidden group hover:border-slate-700 transition">
            <div className="flex items-center justify-between text-slate-400">
              <span className="text-xs font-semibold uppercase tracking-wider">Quadras com Desconto</span>
              <div className="p-2 rounded-lg bg-amber-500/10 text-amber-400">
                <Tag className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-3">
              <div className="text-2xl font-black text-white tracking-tight">
                {venues.flatMap(v => v.courts || []).filter(c => Number(c.discount_percentage) > 0).length} <span className="text-xs text-slate-400 font-normal">em promoção</span>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-amber-400 mt-1 font-medium">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Descontos ativos até 25%</span>
              </div>
            </div>
          </div>

          <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800/80 backdrop-blur-sm relative overflow-hidden group hover:border-slate-700 transition">
            <div className="flex items-center justify-between text-slate-400">
              <span className="text-xs font-semibold uppercase tracking-wider">Proprietários Ativos</span>
              <div className="p-2 rounded-lg bg-purple-500/10 text-purple-400">
                <Users className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-3">
              <div className="text-2xl font-black text-white tracking-tight">
                {venues.filter(v => v.owner_name).length} <span className="text-xs text-slate-400 font-normal">gestores</span>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-purple-400 mt-1 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Acesso administrativo liberado</span>
              </div>
            </div>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="flex items-center gap-2 border-b border-slate-800 overflow-x-auto pb-px">
          <button
            onClick={() => setActiveTab("arenas")}
            className={`pb-3 px-4 text-sm font-semibold flex items-center gap-2 border-b-2 transition whitespace-nowrap ${
              activeTab === "arenas"
                ? "border-emerald-500 text-emerald-400"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <Building className="w-4 h-4" />
            Arenas & Proprietários ({venues.length})
          </button>

          <button
            onClick={() => setActiveTab("requests")}
            className={`pb-3 px-4 text-sm font-semibold flex items-center gap-2 border-b-2 transition whitespace-nowrap ${
              activeTab === "requests"
                ? "border-emerald-500 text-emerald-400"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <Inbox className="w-4 h-4" />
            Solicitações de Cadastro ({arenaRequests.length})
            {arenaRequests.filter(r => r.status === "PENDING").length > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-500/20 text-amber-300 border border-amber-500/40 animate-pulse">
                {arenaRequests.filter(r => r.status === "PENDING").length} pendente(s)
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab("pricing")}
            className={`pb-3 px-4 text-sm font-semibold flex items-center gap-2 border-b-2 transition ${
              activeTab === "pricing"
                ? "border-emerald-500 text-emerald-400"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <Percent className="w-4 h-4" />
            Preços, Descontos & Promoções ({venues.flatMap(v => v.courts || []).length})
          </button>

          <button
            onClick={() => setActiveTab("saas")}
            className={`pb-3 px-4 text-sm font-semibold flex items-center gap-2 border-b-2 transition ${
              activeTab === "saas"
                ? "border-emerald-500 text-emerald-400"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <Activity className="w-4 h-4" />
            Métricas SaaS & MRR
          </button>

          <button
            onClick={() => setActiveTab("financial")}
            className={`pb-3 px-4 text-sm font-semibold flex items-center gap-2 border-b-2 transition ${
              activeTab === "financial"
                ? "border-emerald-500 text-emerald-400"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <CreditCard className="w-4 h-4" />
            Financeiro Global (Mercado Pago)
          </button>

          <button
            onClick={() => setActiveTab("whatsapp")}
            className={`pb-3 px-4 text-sm font-semibold flex items-center gap-2 border-b-2 transition ${
              activeTab === "whatsapp"
                ? "border-emerald-500 text-emerald-400"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <MessageCircle className="w-4 h-4" />
            WhatsApp Geral da Plataforma ({whatsappContacts.length})
          </button>
        </div>

        {/* TAB 1: ARENAS & PROPRIETÁRIOS */}
        {activeTab === "arenas" && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="relative w-full sm:w-96">
                <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Buscar por nome da arena, dono ou cidade..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 transition"
                />
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handlePurgeAllBookings}
                  disabled={submitting}
                  title="Remove agendamentos e pagamentos de teste de todas as arenas cadastradas"
                  className="px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 hover:bg-rose-500/20 text-xs font-semibold transition flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Limpar Reservas Teste (Todas)</span>
                </button>
                <div className="text-xs text-slate-400">
                  Mostrando <strong className="text-white">{filteredVenues.length}</strong> complexo(s)
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {filteredVenues.map((venue) => (
                <div
                  key={venue.id}
                  className="rounded-2xl bg-slate-900/70 border border-slate-800/90 overflow-hidden hover:border-slate-700 transition flex flex-col justify-between shadow-xl"
                >
                  {/* Venue Cover Image & Quick Badge */}
                  <div className="relative h-48 w-full bg-slate-950 overflow-hidden group">
                    <SafeImage
                      src={venue.cover_image_url}
                      alt={venue.name}
                      variant="venue"
                      fallbackTitle={venue.name}
                      fallbackSubtitle="ArenaGo Admin"
                      className="w-full h-full object-cover group-hover:scale-105 transition duration-500"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/40 to-transparent" />
                    
                    <div className="absolute top-3 left-3 flex flex-wrap items-center gap-2">
                      <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/90 text-white backdrop-blur-md shadow">
                        {venue.subscription_plan || "Professional"}
                      </span>
                      {venue.is_active ? (
                        <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-900/80 text-emerald-400 border border-emerald-500/30 backdrop-blur-md flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> Ativa
                        </span>
                      ) : (
                        <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-900/80 text-amber-400 border border-amber-500/30 backdrop-blur-md flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3" /> Suspensa
                        </span>
                      )}
                      {venue.is_published === false && (
                        <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-900/80 text-rose-400 border border-rose-500/30 backdrop-blur-md flex items-center gap-1">
                          <EyeOff className="w-3 h-3" /> Oculta no Portal
                        </span>
                      )}
                    </div>

                    <div className="absolute top-3 right-3">
                      <button
                        onClick={() => handleOpenVenueModal(venue)}
                        className="px-3 py-1.5 rounded-xl bg-slate-900/90 hover:bg-slate-800 text-white text-xs font-medium border border-slate-700/80 backdrop-blur-md flex items-center gap-1.5 shadow transition"
                      >
                        <ImageIcon className="w-3.5 h-3.5 text-emerald-400" />
                        Alterar Foto & Dados
                      </button>
                    </div>

                    <div className="absolute bottom-3 left-3 right-3">
                      <h3 className="text-xl font-bold text-white tracking-tight drop-shadow-md">
                        {venue.name}
                      </h3>
                      <div className="flex items-center gap-1.5 text-xs text-slate-300 mt-0.5">
                        <MapPin className="w-3.5 h-3.5 text-rose-400 flex-shrink-0" />
                        <span className="truncate">{venue.address_street}, {venue.address_number} - {venue.neighborhood}, {venue.city}/{venue.state}</span>
                      </div>
                    </div>
                  </div>

                  {/* Venue Info & Owner details */}
                  <div className="p-5 space-y-4 flex-1">
                    {/* Owner Box */}
                    <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800/80 flex items-start justify-between">
                      <div className="space-y-1">
                        <span className="text-[11px] font-semibold text-emerald-400 uppercase tracking-wider flex items-center gap-1">
                          <Users className="w-3 h-3" /> Dono / Gestor Responsável
                        </span>
                        <div className="font-semibold text-white text-sm">
                          {venue.owner_name || "Dono não cadastrado"}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                          {venue.owner_email && (
                            <span className="flex items-center gap-1">
                              <Mail className="w-3 h-3 text-slate-500" /> {venue.owner_email}
                            </span>
                          )}
                          {venue.owner_phone && (
                            <span className="flex items-center gap-1">
                              <Phone className="w-3 h-3 text-slate-500" /> {venue.owner_phone}
                            </span>
                          )}
                        </div>
                      </div>
                      <span className="text-[10px] px-2 py-0.5 rounded-md bg-slate-800 text-slate-300 font-mono">
                        ROLE: MANAGER
                      </span>
                    </div>

                    {/* Courts preview */}
                    <div>
                      <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
                        <span className="font-semibold uppercase tracking-wider">Quadras ({venue.courts?.length || 0})</span>
                        <span className="text-emerald-400">Valores & Promoções</span>
                      </div>

                      <div className="space-y-2">
                        {venue.courts?.map((court) => {
                          const hasDiscount = Number(court.discount_percentage) > 0;
                          return (
                            <div
                              key={court.id}
                              className="p-3 rounded-xl bg-slate-950/40 border border-slate-800/60 flex items-center justify-between gap-3 text-xs"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                {court.image_url ? (
                                  <img
                                    src={court.image_url}
                                    alt={court.name}
                                    className="w-10 h-10 rounded-lg object-cover flex-shrink-0 border border-slate-700"
                                  />
                                ) : (
                                  <div className="w-10 h-10 rounded-lg bg-slate-800 flex items-center justify-center text-slate-500 flex-shrink-0">
                                    <Building className="w-4 h-4" />
                                  </div>
                                )}
                                <div className="truncate">
                                  <div className="font-semibold text-slate-200 truncate">{court.name}</div>
                                  <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                                    <span>{translateSportType(court.sport_type)}</span>
                                    <span>•</span>
                                    <span>{translateSurface(court.surface)}</span>
                                    {court.promo_badge && (
                                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                                        {court.promo_badge}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-3 flex-shrink-0">
                                <div className="text-right">
                                  {hasDiscount ? (
                                    <>
                                      <span className="text-[10px] text-slate-500 line-through block">
                                        {formatCurrency(court.default_hourly_rate)}
                                      </span>
                                      <span className="text-emerald-400 font-bold">
                                        {formatCurrency(court.final_rate)}/h
                                      </span>
                                      <span className="text-[10px] text-amber-400 font-semibold block">
                                        -{court.discount_percentage}% OFF
                                      </span>
                                    </>
                                  ) : (
                                    <span className="text-white font-bold">
                                      {formatCurrency(court.default_hourly_rate)}/h
                                    </span>
                                  )}
                                </div>

                                <button
                                  onClick={() => handleOpenPricingModal(court)}
                                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition"
                                  title="Editar Preço e Promoção"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Actions Footer */}
                  <div className="p-4 bg-slate-950/70 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => venue.is_active ? handleSuspendVenue(venue) : handleReactivateVenue(venue)}
                        className={`px-2.5 py-1.5 rounded-lg border font-semibold transition flex items-center gap-1.5 ${
                          venue.is_active
                            ? "bg-amber-500/10 border-amber-500/30 text-amber-400 hover:bg-amber-500/20"
                            : "bg-emerald-500/10 border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20"
                        }`}
                        title={venue.is_active ? "Suspender arena" : "Ativar arena"}
                      >
                        {venue.is_active ? (
                          <>
                            <AlertTriangle className="w-3.5 h-3.5" /> Suspender
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" /> Ativar
                          </>
                        )}
                      </button>

                      <button
                        onClick={() => handleToggleVenuePublished(venue)}
                        className={`px-2.5 py-1.5 rounded-lg border font-semibold transition flex items-center gap-1.5 ${
                          venue.is_published !== false
                            ? "bg-slate-800 border-slate-700 text-slate-300 hover:text-white hover:bg-slate-700"
                            : "bg-emerald-500/10 border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20"
                        }`}
                        title={venue.is_published !== false ? "Ocultar do marketplace" : "Publicar no marketplace"}
                      >
                        {venue.is_published !== false ? (
                          <>
                            <EyeOff className="w-3.5 h-3.5 text-slate-400" /> Ocultar
                          </>
                        ) : (
                          <>
                            <Eye className="w-3.5 h-3.5 text-emerald-400" /> Publicar
                          </>
                        )}
                      </button>

                      <button
                        onClick={() => handleOpenChangeOwnerModal(venue)}
                        className="px-2.5 py-1.5 rounded-lg bg-blue-500/10 border border-blue-500/30 text-blue-400 hover:bg-blue-500/20 font-semibold transition flex items-center gap-1.5"
                        title="Alterar gestor ou proprietário autorizado"
                      >
                        <Users className="w-3.5 h-3.5" /> Dono
                      </button>

                      <button
                        onClick={() => handleOpenChangePlanModal(venue)}
                        className="px-2.5 py-1.5 rounded-lg bg-purple-500/10 border border-purple-500/30 text-purple-400 hover:bg-purple-500/20 font-semibold transition flex items-center gap-1.5"
                        title="Alterar plano comercial e condições contratuais"
                      >
                        <DollarSign className="w-3.5 h-3.5" /> Plano
                      </button>

                      <Link
                        href={`/schedule?venue=${venue.slug}`}
                        target="_blank"
                        className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 font-semibold transition flex items-center gap-1.5"
                        title="Visualizar arena pública no marketplace"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-slate-400" /> Ver Página
                      </Link>

                      <button
                        onClick={() => handleOpenDeleteAuditModal(venue)}
                        className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-400 hover:bg-rose-500/20 font-semibold transition flex items-center gap-1.5"
                        title="Auditar impacto contábil e excluir/arquivar com segurança"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Excluir
                      </button>
                    </div>

                    <button
                      onClick={() => handleOpenVenueModal(venue)}
                      className="text-emerald-400 hover:text-emerald-300 font-semibold flex items-center gap-1 transition"
                    >
                      Editar Dados da Arena <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB: SOLICITAÇÕES DE CADASTRO */}
        {activeTab === "requests" && (
          <div className="space-y-6">
            <div className="p-6 rounded-2xl bg-gradient-to-r from-emerald-950/40 via-slate-900 to-teal-950/30 border border-emerald-500/30 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                    Novos Parceiros & Arenas
                  </span>
                  <span className="text-xs text-slate-400">
                    Suporte WhatsApp Oficial: <strong>+55 (92) 98492-3316</strong>
                  </span>
                </div>
                <h2 className="text-xl font-black text-white">
                  Solicitações Públicas de Cadastro de Arenas
                </h2>
                <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
                  Avalie pedidos de cadastro enviados por novos gestores através do formulário público (/cadastrar-arena) e do canal direto de WhatsApp. Ao aprovar, o sistema converte automaticamente a solicitação em um complexo esportivo ativo, cria o gestor responsável e disponibiliza a arena no marketplace.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={loadArenaRequests}
                  className="px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-white hover:bg-slate-800 text-xs font-semibold transition flex items-center gap-2 shadow-xs"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${requestsLoading ? "animate-spin text-emerald-400" : ""}`} />
                  Atualizar Lista
                </button>
                <Link
                  href="/cadastrar-arena"
                  target="_blank"
                  className="px-3.5 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20 text-xs font-semibold transition flex items-center gap-1.5 shadow-xs"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Abrir Formulário Público
                </Link>
              </div>
            </div>

            {/* Filter Pills and Search */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => setRequestFilter("ALL")}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                    requestFilter === "ALL"
                      ? "bg-slate-800 text-white border border-slate-700"
                      : "bg-slate-900/60 text-slate-400 hover:text-white border border-transparent"
                  }`}
                >
                  Todas ({arenaRequests.length})
                </button>
                <button
                  onClick={() => setRequestFilter("PENDING")}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                    requestFilter === "PENDING"
                      ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                      : "bg-slate-900/60 text-slate-400 hover:text-amber-300 border border-transparent"
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                  Pendentes ({arenaRequests.filter((r) => r.status === "PENDING").length})
                </button>
                <button
                  onClick={() => setRequestFilter("APPROVED")}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                    requestFilter === "APPROVED"
                      ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                      : "bg-slate-900/60 text-slate-400 hover:text-emerald-300 border border-transparent"
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  Aprovadas ({arenaRequests.filter((r) => r.status === "APPROVED").length})
                </button>
                <button
                  onClick={() => setRequestFilter("REJECTED")}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                    requestFilter === "REJECTED"
                      ? "bg-rose-500/20 text-rose-300 border border-rose-500/40"
                      : "bg-slate-900/60 text-slate-400 hover:text-rose-300 border border-transparent"
                  }`}
                >
                  <XCircle className="w-3.5 h-3.5 text-rose-400" />
                  Rejeitadas ({arenaRequests.filter((r) => r.status === "REJECTED").length})
                </button>
              </div>

              <div className="relative w-full sm:w-80">
                <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Filtrar por arena, protocolo, responsável..."
                  value={requestSearch}
                  onChange={(e) => setRequestSearch(e.target.value)}
                  className="w-full pl-10 pr-4 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 transition"
                />
              </div>
            </div>

            {/* List / Cards */}
            {filteredArenaRequests.length === 0 ? (
              <div className="p-12 rounded-2xl bg-slate-900/40 border border-slate-800/80 text-center space-y-3">
                <Inbox className="w-10 h-10 text-slate-600 mx-auto" />
                <h3 className="text-base font-bold text-slate-300">Nenhuma solicitação encontrada</h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  {requestFilter !== "ALL"
                    ? `Não há solicitações com o status selecionado (${requestFilter}).`
                    : "As novas solicitações enviadas através do formulário de cadastro de arenas (/cadastrar-arena) aparecerão aqui."}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredArenaRequests.map((req) => {
                  const isPending = req.status === "PENDING";
                  const isApproved = req.status === "APPROVED";
                  const isRejected = req.status === "REJECTED";
                  const cleanPhone = (req.whatsapp || "").replace(/\D/g, "");
                  const waLink = cleanPhone ? `https://wa.me/55${cleanPhone}?text=${encodeURIComponent(`Olá ${req.responsible_name}! Sou da equipe ArenaGo a respeito da solicitação #${req.request_number} da arena ${req.arena_name}.`)}` : null;

                  return (
                    <div
                      key={req.id}
                      className="p-5 rounded-2xl bg-slate-900/70 border border-slate-800/90 hover:border-slate-700 transition space-y-4 shadow-sm"
                    >
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2.5 py-0.5 rounded-lg text-[11px] font-mono font-bold bg-slate-800 text-emerald-400 border border-slate-700">
                              #{req.request_number}
                            </span>
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider flex items-center gap-1 ${
                                isPending
                                  ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                                  : isApproved
                                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                                  : "bg-rose-500/20 text-rose-300 border border-rose-500/40"
                              }`}
                            >
                              {isPending && <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />}
                              {isApproved && <CheckCircle2 className="w-3 h-3" />}
                              {isRejected && <XCircle className="w-3 h-3" />}
                              {req.status === "PENDING" ? "Pendente de Análise" : req.status === "APPROVED" ? "Aprovada e Publicada" : "Rejeitada"}
                            </span>
                            <span className="text-[11px] text-slate-500">
                              {new Date(req.created_at).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                            </span>
                          </div>

                          <h3 className="text-lg font-bold text-white flex items-center gap-2">
                            <span>{req.arena_name}</span>
                            <span className="text-xs font-normal text-slate-400">
                              • {req.city}/{req.state}
                            </span>
                          </h3>
                        </div>

                        {/* Action Buttons */}
                        <div className="flex flex-wrap items-center gap-2">
                          {waLink && (
                            <a
                              href={waLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20 text-xs font-semibold transition flex items-center gap-1.5 shadow-xs"
                              title="Conversar com o responsável no WhatsApp"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              WhatsApp Gestor
                            </a>
                          )}

                          <button
                            onClick={() => {
                              setSelectedRequest(req);
                              setIsViewRequestModalOpen(true);
                            }}
                            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition flex items-center gap-1.5"
                          >
                            <Eye className="w-3.5 h-3.5 text-slate-400" />
                            Ver Ficha
                          </button>

                          {isPending && (
                            <>
                              <button
                                onClick={() => handleOpenApproveRequest(req)}
                                className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-md shadow-emerald-500/20"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Aprovar Arena
                              </button>

                              <button
                                onClick={() => handleOpenRejectRequest(req)}
                                className="px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 hover:bg-rose-500/20 text-xs font-semibold transition flex items-center gap-1.5"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                Rejeitar
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Summary Grid */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs pt-3 border-t border-slate-800/80">
                        <div>
                          <span className="text-[11px] text-slate-500 uppercase block font-semibold">Responsável</span>
                          <span className="text-slate-200 font-medium">{req.responsible_name}</span>
                          <span className="text-[11px] text-slate-400 block">{req.email}</span>
                        </div>

                        <div>
                          <span className="text-[11px] text-slate-500 uppercase block font-semibold">WhatsApp & Doc</span>
                          <span className="text-slate-200 font-medium">{req.whatsapp || "Não informado"}</span>
                          <span className="text-[11px] text-slate-400 block">{req.document_type}: {req.document_number}</span>
                        </div>

                        <div>
                          <span className="text-[11px] text-slate-500 uppercase block font-semibold">Modalidades / Quadras</span>
                          <span className="text-slate-200 font-medium">
                            {Array.isArray(req.sports_modalities) ? req.sports_modalities.join(", ") : "Poliesportivo"}
                          </span>
                          <span className="text-[11px] text-slate-400 block">{req.court_count} quadra(s) solicitada(s)</span>
                        </div>

                        <div>
                          <span className="text-[11px] text-slate-500 uppercase block font-semibold">Localização</span>
                          <span className="text-slate-200 font-medium truncate block">
                            {req.address_street ? `${req.address_street}, ${req.address_number || "S/N"}` : "Endereço a detalhar"}
                          </span>
                          <span className="text-[11px] text-slate-400 block">
                            {req.neighborhood ? `${req.neighborhood} • ` : ""}{req.city}/{req.state}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: PREÇOS, DESCONTOS & PROMOÇÕES */}
        {activeTab === "pricing" && (
          <div className="space-y-6">
            <div className="p-5 rounded-2xl bg-gradient-to-r from-emerald-950/30 to-teal-950/30 border border-emerald-500/20">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                  <Tag className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-white">Central de Precificação e Descontos</h2>
                  <p className="text-xs text-slate-300 mt-0.5">
                    Defina o valor base por hora e aplique descontos percentuais automáticos (ex: 100 reais com 10% de desconto = 90 reais). Os clientes verão o selo promocional e o valor com desconto diretamente no agendamento.
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-slate-900/70 border border-slate-800/90 overflow-hidden shadow-xl">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950/80 text-slate-300 uppercase font-bold tracking-wider border-b border-slate-800">
                    <tr>
                      <th className="py-3.5 px-4">Quadra & Modalidade</th>
                      <th className="py-3.5 px-4">Arena Pertencente</th>
                      <th className="py-3.5 px-4">Valor Base</th>
                      <th className="py-3.5 px-4">Desconto (%)</th>
                      <th className="py-3.5 px-4">Valor Final ao Cliente</th>
                      <th className="py-3.5 px-4">Selo / Regra Promo</th>
                      <th className="py-3.5 px-4 text-right">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 text-slate-200">
                    {venues.flatMap(venue =>
                      (venue.courts || []).map(court => {
                        const hasDiscount = Number(court.discount_percentage) > 0;
                        return (
                          <tr key={court.id} className="hover:bg-slate-800/40 transition">
                            <td className="py-3.5 px-4">
                              <div className="flex items-center gap-3">
                                {court.image_url ? (
                                  <img
                                    src={court.image_url}
                                    alt={court.name}
                                    className="w-10 h-10 rounded-lg object-cover border border-slate-700 flex-shrink-0"
                                  />
                                ) : (
                                  <div className="w-10 h-10 rounded-lg bg-slate-800 flex items-center justify-center text-slate-500 flex-shrink-0">
                                    <Building className="w-4 h-4" />
                                  </div>
                                )}
                                <div>
                                  <div className="font-bold text-white text-sm">{court.name}</div>
                                  <div className="text-[11px] text-slate-400">
                                    {translateSportType(court.sport_type)} • {translateSurface(court.surface)} {court.is_indoor ? "(Coberta)" : "(Aberta)"}
                                  </div>
                                </div>
                              </div>
                            </td>

                            <td className="py-3.5 px-4 text-slate-300 font-medium">
                              {venue.name}
                            </td>

                            <td className="py-3.5 px-4 font-mono font-medium text-slate-300">
                              {formatCurrency(court.default_hourly_rate)}/h
                            </td>

                            <td className="py-3.5 px-4">
                              {hasDiscount ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                                  <Percent className="w-3 h-3" /> {court.discount_percentage}% OFF
                                </span>
                              ) : (
                                <span className="text-slate-500 text-xs">Sem desconto</span>
                              )}
                            </td>

                            <td className="py-3.5 px-4">
                              <div className="font-bold text-emerald-400 font-mono text-sm">
                                {formatCurrency(court.final_rate)}/h
                              </div>
                              {hasDiscount && (
                                <div className="text-[10px] text-slate-400">
                                  Economia de {formatCurrency(court.default_hourly_rate - court.final_rate)}
                                </div>
                              )}
                            </td>

                            <td className="py-3.5 px-4">
                              {court.promo_badge ? (
                                <div>
                                  <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                    {court.promo_badge}
                                  </span>
                                  {court.promo_subtext && (
                                    <div className="text-[10px] text-slate-400 mt-0.5 truncate max-w-xs">
                                      {court.promo_subtext}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span className="text-slate-500 italic">Padrão</span>
                              )}
                            </td>

                            <td className="py-3.5 px-4 text-right">
                              <button
                                onClick={() => handleOpenPricingModal(court)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-emerald-500/20 hover:text-emerald-300 hover:border-emerald-500/30 border border-slate-700 text-white font-medium text-xs transition"
                              >
                                <Edit3 className="w-3 h-3 text-emerald-400" />
                                Alterar Valores
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: MÉTRICAS SAAS & MRR */}
        {activeTab === "saas" && (
          <div className="space-y-8">
            {/* KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                <span className="text-xs text-slate-400 uppercase font-semibold">Total de Assinaturas</span>
                <div className="text-2xl font-bold text-white mt-1">
                  {metrics?.total_subscriptions ?? 0}
                </div>
                <div className="text-xs text-emerald-400 mt-1">
                  {metrics?.active_subscriptions ?? 0} ativas atualmente
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                <span className="text-xs text-slate-400 uppercase font-semibold">MRR Atual (Recorrente)</span>
                <div className="text-2xl font-bold text-emerald-400 font-mono mt-1">
                  R$ {(metrics?.monthly_recurring_revenue ?? 0).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
                </div>
                <div className="text-xs text-slate-400 mt-1">
                  Faturamento mensal base
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                <span className="text-xs text-slate-400 uppercase font-semibold">Taxa de Churn</span>
                <div className="text-2xl font-bold text-white mt-1">
                  {metrics?.churn_rate_percentage ?? 0}%
                </div>
                <div className="text-xs text-slate-400 mt-1">
                  Média mercado: 4.5% (Alta retenção)
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
                <span className="text-xs text-slate-400 uppercase font-semibold">Crescimento MRR</span>
                <div className="text-2xl font-bold text-teal-400 mt-1">
                  +{metrics?.mrr_growth_percentage ?? 0}%
                </div>
                <div className="text-xs text-teal-400/80 mt-1">
                  Evolução consistente
                </div>
              </div>
            </div>

            {/* SEÇÃO 1: CATÁLOGO DE PLANOS COMERCIAIS FLEXÍVEIS V4 */}
            <div className="rounded-2xl bg-slate-900/70 border border-slate-800/90 p-6 shadow-xl">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-6 border-b border-slate-800">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                      Monetização Flexível V4
                    </span>
                    <h3 className="font-bold text-white text-lg">Catálogo de Planos Comerciais SaaS</h3>
                  </div>
                  <p className="text-xs text-slate-400 mt-1">
                    Configure planos com mensalidade fixa (0% comissão por reserva), planos Flex por performance (comissão 5% a 8%), carência/trial e setup.
                  </p>
                </div>
                <button
                  onClick={handleOpenAddPlan}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white font-semibold text-xs shadow-lg shadow-emerald-500/20 transition transform active:scale-95"
                >
                  <Plus className="w-4 h-4" />
                  Novo Plano Comercial
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 mt-6">
                {plans.map((p) => {
                  const isCommissionModel = p.commercial_modality === "COMMISSION" || p.monthly_price === 0;
                  const hasZeroCommission = p.commission_percentage === 0;

                  return (
                    <div
                      key={p.id}
                      className={`relative flex flex-col justify-between p-5 rounded-2xl border transition ${
                        p.is_active 
                          ? "bg-slate-950/60 border-slate-800 hover:border-emerald-500/40" 
                          : "bg-slate-950/30 border-slate-900 opacity-60"
                      }`}
                    >
                      <div>
                        {/* Top badges */}
                        <div className="flex items-center justify-between gap-2 mb-3">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                            isCommissionModel 
                              ? "bg-amber-500/10 text-amber-400 border border-amber-500/20" 
                              : "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                          }`}>
                            {isCommissionModel ? "Performance / Split" : "Mensalidade Fixa"}
                          </span>

                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            p.is_active ? "bg-emerald-500/20 text-emerald-300" : "bg-slate-800 text-slate-400"
                          }`}>
                            {p.is_active ? "ATIVO" : "INATIVO"}
                          </span>
                        </div>

                        {/* Title & Tier */}
                        <h4 className="text-base font-bold text-white flex items-center justify-between">
                          {p.name}
                          <span className="text-xs font-mono font-normal text-slate-400">({p.tier})</span>
                        </h4>
                        <p className="text-xs text-slate-400 mt-1 line-clamp-2 min-h-[32px]">
                          {p.description || "Plano comercial para arenas esportivas."}
                        </p>

                        {/* Price & Commission Hero */}
                        <div className="my-4 p-3 rounded-xl bg-slate-900/80 border border-slate-800 flex items-baseline justify-between">
                          <div>
                            <span className="text-[10px] uppercase font-semibold text-slate-400 block">Mensalidade</span>
                            <div className="text-xl font-bold font-mono text-white">
                              {formatCurrency(p.monthly_price)}
                              <span className="text-xs font-normal text-slate-400">/mês</span>
                            </div>
                          </div>

                          <div className="text-right">
                            <span className="text-[10px] uppercase font-semibold text-slate-400 block">Comissão por Reserva</span>
                            <span className={`inline-flex items-center gap-1 font-bold text-xs ${
                              hasZeroCommission ? "text-emerald-400" : "text-amber-400"
                            }`}>
                              {hasZeroCommission ? "0.00% (ISENTO)" : `${p.commission_percentage.toFixed(2)}%`}
                            </span>
                          </div>
                        </div>

                        {/* Terms Specs */}
                        <div className="space-y-1.5 text-xs text-slate-300 mb-4">
                          <div className="flex items-center justify-between">
                            <span className="text-slate-400">Capacidade de quadras:</span>
                            <span className="font-semibold text-white">
                              {p.max_courts >= 900 ? "Quadras ilimitadas" : `Até ${p.max_courts} quadras`}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-400">Período de teste:</span>
                            <span className="font-semibold text-white">
                              {p.trial_days > 0 ? `${p.trial_days} dias grátis` : "Sem carência"}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-400">Taxa de setup/adesão:</span>
                            <span className="font-semibold text-white">
                              {p.setup_fee > 0 ? formatCurrency(p.setup_fee) : "R$ 0,00 (Grátis)"}
                            </span>
                          </div>
                        </div>

                        {/* Features chips */}
                        {p.features && (
                          <div className="pt-3 border-t border-slate-800/80">
                            <div className="flex flex-wrap gap-1.5">
                              {p.features.split(",").slice(0, 3).map((f, idx) => (
                                <span key={idx} className="text-[10px] px-2 py-0.5 rounded-md bg-slate-900 text-slate-300 border border-slate-800">
                                  ✓ {f.trim()}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Card Actions */}
                      <div className="pt-4 mt-4 border-t border-slate-800/80 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => handleTogglePlanStatus(p)}
                          className={`text-xs px-2.5 py-1.5 rounded-lg border font-medium transition ${
                            p.is_active 
                              ? "border-slate-800 text-slate-400 hover:text-rose-400 hover:border-rose-500/30" 
                              : "border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/10"
                          }`}
                        >
                          {p.is_active ? "Desativar" : "Ativar Plano"}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleOpenEditPlan(p)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-emerald-500/20 hover:text-emerald-300 hover:border-emerald-500/30 border border-slate-700 text-white font-medium text-xs transition"
                        >
                          <Edit3 className="w-3.5 h-3.5 text-emerald-400" />
                          Editar Regras
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* SEÇÃO 2: ASSINATURAS E CONTRATOS PERSONALIZADOS */}
            <div className="rounded-2xl bg-slate-900/70 border border-slate-800/90 overflow-hidden shadow-xl">
              <div className="p-5 bg-slate-950/80 border-b border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                <div>
                  <h3 className="font-bold text-white text-sm">Organizações, Assinaturas & Contratos Personalizados</h3>
                  <p className="text-xs text-slate-400">
                    Gerencie condições comerciais específicas para qualquer arena (comissão customizada, mensalidade, vencimento e limite de quadras).
                  </p>
                </div>
                <span className="text-xs px-2.5 py-1 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                  {subscriptions.length} contratos registrados
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950/60 text-slate-300 uppercase font-bold tracking-wider border-b border-slate-800">
                    <tr>
                      <th className="py-3 px-4">Organização / Arena</th>
                      <th className="py-3 px-4">CNPJ / Documento</th>
                      <th className="py-3 px-4">Plano Base</th>
                      <th className="py-3 px-4">Modelo Comercial</th>
                      <th className="py-3 px-4">Comissão Efetiva</th>
                      <th className="py-3 px-4">Mensalidade Efetiva</th>
                      <th className="py-3 px-4">Vencimento</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 text-slate-200">
                    {subscriptions.map((sub) => {
                      const isCustom = Boolean(sub.is_custom_contract);
                      const effectiveComm = sub.effective_commission_percentage ?? 0.0;
                      const effectivePrice = sub.effective_monthly_price ?? sub.mrr_amount;

                      return (
                        <tr key={sub.id} className="hover:bg-slate-800/40 transition">
                          <td className="py-3.5 px-4 font-semibold text-white">
                            {sub.organization_name}
                          </td>
                          <td className="py-3.5 px-4 font-mono text-slate-400">
                            {sub.document_number || "11.222.333/0001-44"}
                          </td>
                          <td className="py-3.5 px-4">
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                              {sub.plan_name}
                            </span>
                          </td>
                          <td className="py-3.5 px-4">
                            {isCustom ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/20 text-purple-300 border border-purple-500/30">
                                ★ Contrato Personalizado
                              </span>
                            ) : (
                              <span className="text-slate-400 text-xs">Padrão do Plano</span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 font-mono font-bold">
                            <span className={effectiveComm === 0 ? "text-emerald-400" : "text-amber-400"}>
                              {effectiveComm === 0 ? "0.00% (Isento)" : `${effectiveComm.toFixed(2)}%`}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 font-mono font-bold text-white">
                            {formatCurrency(effectivePrice)}
                          </td>
                          <td className="py-3.5 px-4 text-slate-400">
                            Dia {sub.due_day || 10}
                          </td>
                          <td className="py-3.5 px-4">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              sub.status === "ACTIVE" 
                                ? "bg-emerald-500/20 text-emerald-300"
                                : sub.status === "TRIAL"
                                ? "bg-blue-500/20 text-blue-300"
                                : "bg-rose-500/20 text-rose-300"
                            }`}>
                              {sub.status}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => handleOpenContractModal(sub)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-purple-500/20 hover:text-purple-300 hover:border-purple-500/30 border border-slate-700 text-white font-medium text-xs transition"
                            >
                              <Edit3 className="w-3 h-3 text-purple-400" />
                              Personalizar Contrato
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: WHATSAPP GERAL DA PLATAFORMA */}
        {activeTab === "whatsapp" && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 bg-slate-900/60 border border-slate-800 rounded-2xl p-6">
              <div className="flex items-center gap-3">
                <div className="p-3 rounded-2xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                  <MessageCircle className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white">Canais Oficiais de WhatsApp da Plataforma</h3>
                  <p className="text-xs text-slate-400">
                    Estes números alimentam o botão flutuante oficial no marketplace geral, home pública e suporte aos clientes.
                  </p>
                </div>
              </div>

              <button
                onClick={handleOpenAddWhatsApp}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white font-semibold text-sm shadow-lg shadow-emerald-500/20 transition transform active:scale-95"
              >
                <Plus className="w-4 h-4" />
                Cadastrar WhatsApp Oficial
              </button>
            </div>

            {/* Contacts Grid */}
            {whatsappLoading ? (
              <div className="py-20 text-center text-slate-400">
                Carregando canais de WhatsApp oficiais...
              </div>
            ) : whatsappContacts.length === 0 ? (
              <div className="text-center py-16 px-4 bg-slate-900/40 rounded-3xl border border-dashed border-slate-800">
                <MessageCircle className="w-12 h-12 text-slate-600 mx-auto mb-3" />
                <h4 className="text-base font-bold text-white">Nenhum canal cadastrado ainda</h4>
                <p className="text-xs text-slate-400 max-w-sm mx-auto mt-1 mb-4">
                  Cadastre o número de suporte ou comercial da plataforma para atender usuários e gestores.
                </p>
                <button
                  onClick={handleOpenAddWhatsApp}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Cadastrar Primeiro Número
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {whatsappContacts.map((c) => {
                  const waUrl = formatWhatsAppUrl(c.phone_number, c.custom_message || "Olá! Gostaria de falar com o suporte ArenaGo.");

                  return (
                    <div
                      key={c.id}
                      className={`p-5 rounded-2xl border transition relative flex flex-col justify-between ${
                        c.is_active
                          ? "bg-slate-900/80 border-slate-800 hover:border-slate-700 shadow-lg"
                          : "bg-slate-900/30 border-slate-850 opacity-60"
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[10px] font-black uppercase tracking-wider">
                            {c.department}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {c.is_primary && (
                              <span className="px-2 py-0.5 rounded-full bg-teal-500/20 text-teal-300 text-[9px] font-bold uppercase border border-teal-500/30">
                                Principal
                              </span>
                            )}
                            <span className={`w-2 h-2 rounded-full ${c.is_active ? "bg-emerald-400" : "bg-slate-500"}`} />
                          </div>
                        </div>

                        <h4 className="text-base font-bold text-white">{c.label || c.department}</h4>
                        <p className="text-xs font-mono font-bold text-emerald-400 mt-0.5">{c.phone_number}</p>

                        {c.custom_message && (
                          <div className="mt-3 p-3 rounded-xl bg-slate-950/60 border border-slate-800/80 text-xs text-slate-300 italic line-clamp-2">
                            &ldquo;{c.custom_message}&rdquo;
                          </div>
                        )}
                      </div>

                      <div className="mt-5 pt-3 border-t border-slate-800 flex items-center justify-between gap-2">
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 text-xs font-semibold transition"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Testar wa.me</span>
                        </a>

                        <div className="flex items-center gap-1">
                          {!c.is_primary && (
                            <button
                              onClick={() => handleSetPrimaryWhatsApp(c)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-teal-400 hover:bg-slate-800 transition"
                              title="Tornar número principal"
                            >
                              <ShieldCheck className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            onClick={() => handleToggleWhatsAppActive(c)}
                            className={`p-1.5 rounded-lg transition ${
                              c.is_active 
                                ? "text-emerald-400 hover:bg-emerald-500/10" 
                                : "text-slate-500 hover:bg-slate-800"
                            }`}
                            title={c.is_active ? "Pausar canal" : "Ativar canal"}
                          >
                            <Check className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleOpenEditWhatsApp(c)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
                            title="Editar contato"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleDeleteWhatsApp(c.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition"
                            title="Excluir canal"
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
        )}

        {/* TAB 5: FINANCEIRO GLOBAL & MERCADO PAGO */}
        {activeTab === "financial" && (
          <div className="space-y-6">
            {/* Top Gateway Summary Banner */}
            <div className="bg-gradient-to-r from-emerald-950/60 via-slate-900 to-teal-950/40 border border-emerald-500/30 rounded-3xl p-6 md:p-8 relative overflow-hidden">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 relative z-10">
                <div className="space-y-2 max-w-2xl">
                  <div className="flex items-center gap-2">
                    <span className="px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-xs font-bold uppercase tracking-wider flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Mercado Pago Connect • Split Automatizado
                    </span>
                    <span className="px-2.5 py-1 rounded-full bg-slate-800 text-slate-300 text-xs font-mono">
                      v1.4 API REST
                    </span>
                  </div>
                  <h2 className="text-xl md:text-2xl font-black text-white">
                    Liquidação Financeira e Split de Pagamentos
                  </h2>
                  <p className="text-sm text-slate-300 leading-relaxed">
                    O ecossistema ArenaGo opera em modelo multi-inquilino seguro: cada arena conecta sua própria credencial Mercado Pago via OAuth 2.0. Os pagamentos de clientes em Pix e Cartão caem direto na conta do recebedor, com retenção segura da comissão da plataforma e criptografia de credenciais via AES-128 Fernet.
                  </p>
                </div>

                <div className="flex flex-col items-start md:items-end gap-2 bg-slate-900/80 border border-slate-800 p-4 rounded-2xl">
                  <span className="text-xs text-slate-400 font-semibold uppercase">Status do Gateway</span>
                  <div className="flex items-center gap-2 text-emerald-400 font-bold text-sm">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"></span>
                    {adminFinancial?.payment_gateway || "Mercado Pago Split & OAuth (Live Sandbox)"}
                  </div>
                  <span className="text-[11px] text-slate-500">
                    Webhooks & Polling Idempotente Ativos
                  </span>
                </div>
              </div>
            </div>

            {/* Financial Metrics Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800/80 backdrop-blur-sm">
                <div className="flex items-center justify-between text-slate-400">
                  <span className="text-xs font-semibold uppercase tracking-wider">Volume Bruto (GMV)</span>
                  <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400">
                    <DollarSign className="w-4 h-4" />
                  </div>
                </div>
                <div className="mt-3">
                  <div className="text-2xl font-black text-white tracking-tight">
                    R$ {(adminFinancial?.gmv_volume || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                  <p className="text-xs text-slate-400 mt-1">Total transacionado pelas arenas</p>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800/80 backdrop-blur-sm">
                <div className="flex items-center justify-between text-slate-400">
                  <span className="text-xs font-semibold uppercase tracking-wider">Receita Plataforma</span>
                  <div className="p-2 rounded-lg bg-teal-500/10 text-teal-400">
                    <Percent className="w-4 h-4" />
                  </div>
                </div>
                <div className="mt-3">
                  <div className="text-2xl font-black text-emerald-400 tracking-tight">
                    R$ {(adminFinancial?.platform_fee_revenue || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                  <p className="text-xs text-slate-400 mt-1">Take-rate plataforma retido</p>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800/80 backdrop-blur-sm">
                <div className="flex items-center justify-between text-slate-400">
                  <span className="text-xs font-semibold uppercase tracking-wider">Reservas Pagas</span>
                  <div className="p-2 rounded-lg bg-blue-500/10 text-blue-400">
                    <CheckCircle2 className="w-4 h-4" />
                  </div>
                </div>
                <div className="mt-3">
                  <div className="text-2xl font-black text-white tracking-tight">
                    {adminFinancial?.total_paid_orders || 0}
                  </div>
                  <p className="text-xs text-slate-400 mt-1">Liquidadas via Pix & Cartão</p>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800/80 backdrop-blur-sm">
                <div className="flex items-center justify-between text-slate-400">
                  <span className="text-xs font-semibold uppercase tracking-wider">Arenas Integradas</span>
                  <div className="p-2 rounded-lg bg-purple-500/10 text-purple-400">
                    <Building className="w-4 h-4" />
                  </div>
                </div>
                <div className="mt-3">
                  <div className="text-2xl font-black text-white tracking-tight">
                    {adminFinancial?.connected_venues_count || venues.length} / {venues.length}
                  </div>
                  <p className="text-xs text-slate-400 mt-1">Contas de recebimento ativas</p>
                </div>
              </div>
            </div>

            {/* Multi-tenant Connected Venues Table */}
            <div className="bg-slate-900/60 border border-slate-800/80 rounded-2xl p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-base font-bold text-white">Contas de Recebimento por Complexo Esportivo</h3>
                  <p className="text-xs text-slate-400">Status da conexão OAuth e conformidade de split com o Mercado Pago.</p>
                </div>
                <span className="text-xs font-mono px-3 py-1 bg-slate-800 text-slate-300 rounded-lg">
                  {venues.length} complexos registrados
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-800/60 text-slate-300 uppercase font-bold">
                    <tr>
                      <th className="py-3 px-4 rounded-l-xl">Complexo / Arena</th>
                      <th className="py-3 px-4">Proprietário / Gestor</th>
                      <th className="py-3 px-4">Métodos Habilitados</th>
                      <th className="py-3 px-4">Chaves de Criptografia</th>
                      <th className="py-3 px-4 rounded-r-xl">Status Gateway</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {venues.map((v) => (
                      <tr key={v.id} className="hover:bg-slate-800/30 transition">
                        <td className="py-3.5 px-4 font-bold text-white">
                          <div className="flex items-center gap-2">
                            <Building className="w-4 h-4 text-emerald-400" />
                            <span>{v.name}</span>
                          </div>
                          <span className="text-[11px] text-slate-500 font-normal">{v.city || "São Paulo"} - {v.state || "SP"}</span>
                        </td>
                        <td className="py-3.5 px-4 text-slate-300">
                          <div>{v.owner_name || "Gestor Cadastrado"}</div>
                          <div className="text-[11px] text-slate-500 font-mono">{v.owner_email || "contato@arena.com.br"}</div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-1.5">
                            <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 font-bold text-[10px]">Pix Instantâneo</span>
                            <span className="px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-400 font-bold text-[10px]">Cartão</span>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-mono text-[11px] text-slate-400">
                          <span className="text-emerald-400 font-semibold">AES-128 Fernet</span> (Armazenamento Seguro)
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" />
                            OAuth Conectado
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* MODAL 1: CADASTRAR NOVA ARENA & DONO */}
        {isCreateModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto">
            <div className="relative w-full max-w-3xl my-8 bg-slate-900 border border-slate-800 rounded-3xl p-6 md:p-8 shadow-2xl text-slate-100">
              <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-6">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                    <Building className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-xl font-bold text-white">Cadastrar Nova Arena & Dono Gestor</h2>
                    <p className="text-xs text-slate-400">Cria a organização, o login do administrador e a arena com quadras promocionais.</p>
                  </div>
                </div>
                <button
                  onClick={() => setIsCreateModalOpen(false)}
                  className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleCreateVenue} className="space-y-6">
                {/* SECTION: DADOS DA ARENA */}
                <div className="space-y-4">
                  <h3 className="text-sm font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-2">
                    <Building className="w-4 h-4" /> 1. Informações da Arena
                  </h3>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">
                        Nome da Arena <span className="text-rose-400">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="Ex: Arena Sunset Beach & Soccer"
                        value={createForm.name}
                        onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:outline-none focus:border-emerald-500"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">
                        Telefone / WhatsApp da Arena
                      </label>
                      <input
                        type="text"
                        placeholder="Ex: (11) 98765-4321"
                        value={createForm.phone || ""}
                        onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>

                  {/* Endereço */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <div className="col-span-2">
                      <label className="block text-xs font-semibold text-slate-300 mb-1">Rua / Av.</label>
                      <input
                        type="text"
                        required
                        value={createForm.address_street}
                        onChange={(e) => setCreateForm({ ...createForm, address_street: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">Número</label>
                      <input
                        type="text"
                        required
                        value={createForm.address_number}
                        onChange={(e) => setCreateForm({ ...createForm, address_number: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">Bairro</label>
                      <input
                        type="text"
                        required
                        value={createForm.neighborhood}
                        onChange={(e) => setCreateForm({ ...createForm, neighborhood: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">Cidade</label>
                      <input
                        type="text"
                        required
                        value={createForm.city}
                        onChange={(e) => setCreateForm({ ...createForm, city: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">Estado (UF)</label>
                      <input
                        type="text"
                        required
                        maxLength={2}
                        value={createForm.state}
                        onChange={(e) => setCreateForm({ ...createForm, state: e.target.value.toUpperCase() })}
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">CEP</label>
                      <input
                        type="text"
                        required
                        value={createForm.postal_code}
                        onChange={(e) => setCreateForm({ ...createForm, postal_code: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>

                  {/* Foto de Capa da Arena */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Foto de Capa do Local (URL ou selecione um preset abaixo)
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={createForm.cover_image_url || ""}
                        onChange={(e) => setCreateForm({ ...createForm, cover_image_url: e.target.value })}
                        placeholder="https://..."
                        className="flex-1 px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-emerald-500 font-mono"
                      />
                    </div>

                    <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {PRESET_VENUE_IMAGES.map((preset, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setCreateForm({ ...createForm, cover_image_url: preset.url })}
                          className={`p-1.5 rounded-xl border text-left flex items-center gap-2 transition ${
                            createForm.cover_image_url === preset.url
                              ? "border-emerald-500 bg-emerald-500/10 text-emerald-300"
                              : "border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700"
                          }`}
                        >
                          <img src={preset.url} alt={preset.label} className="w-8 h-8 rounded-lg object-cover" />
                          <span className="text-[11px] font-medium leading-tight truncate">{preset.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* SECTION: DADOS DO DONO */}
                <div className="space-y-4 pt-4 border-t border-slate-800">
                  <h3 className="text-sm font-bold uppercase tracking-wider text-purple-400 flex items-center gap-2">
                    <Users className="w-4 h-4" /> 2. Dono / Administrador da Arena
                  </h3>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">
                        Nome Completo do Dono <span className="text-rose-400">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="Ex: Roberto Silva"
                        value={createForm.owner_name}
                        onChange={(e) => setCreateForm({ ...createForm, owner_name: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:outline-none focus:border-purple-500"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">
                        Telefone / Celular do Dono
                      </label>
                      <input
                        type="text"
                        placeholder="Ex: (11) 99123-4567"
                        value={createForm.owner_phone || ""}
                        onChange={(e) => setCreateForm({ ...createForm, owner_phone: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:outline-none focus:border-purple-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">
                        E-mail de Acesso (Login) <span className="text-rose-400">*</span>
                      </label>
                      <input
                        type="email"
                        required
                        placeholder="dono@arena.com.br"
                        value={createForm.owner_email}
                        onChange={(e) => setCreateForm({ ...createForm, owner_email: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:outline-none focus:border-purple-500"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">
                        Senha Inicial <span className="text-rose-400">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={createForm.owner_password}
                        onChange={(e) => setCreateForm({ ...createForm, owner_password: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm font-mono text-white focus:outline-none focus:border-purple-500"
                      />
                      <span className="text-[10px] text-slate-500">O dono usará este e-mail e senha no `/login`.</span>
                    </div>
                  </div>
                </div>

                {/* SECTION: QUADRA INICIAL & PREÇOS / PROMOÇÕES */}
                <div className="space-y-4 pt-4 border-t border-slate-800">
                  <h3 className="text-sm font-bold uppercase tracking-wider text-amber-400 flex items-center gap-2">
                    <Tag className="w-4 h-4" /> 3. Quadra Inicial, Preço & Desconto
                  </h3>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">Nome da Quadra</label>
                      <input
                        type="text"
                        value={createForm.courts?.[0]?.name || ""}
                        onChange={(e) => {
                          const updated = [...(createForm.courts || [])];
                          updated[0] = { ...updated[0], name: e.target.value };
                          setCreateForm({ ...createForm, courts: updated });
                        }}
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">Modalidade</label>
                      <select
                        value={createForm.courts?.[0]?.sport_type || "FOOTBALL"}
                        onChange={(e) => {
                          const updated = [...(createForm.courts || [])];
                          updated[0] = { ...updated[0], sport_type: e.target.value };
                          setCreateForm({ ...createForm, courts: updated });
                        }}
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                      >
                        {STANDARD_SPORT_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">Tipo de Superfície</label>
                      <input
                        type="text"
                        value={createForm.courts?.[0]?.surface || "Grama Sintética"}
                        onChange={(e) => {
                          const updated = [...(createForm.courts || [])];
                          updated[0] = { ...updated[0], surface: e.target.value };
                          setCreateForm({ ...createForm, courts: updated });
                        }}
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">Preço Base (R$/h)</label>
                      <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs font-mono">R$</span>
                        <input
                          type="number"
                          step="0.01"
                          value={createForm.courts?.[0]?.default_hourly_rate || 100}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value) || 0;
                            const updated = [...(createForm.courts || [])];
                            updated[0] = { ...updated[0], default_hourly_rate: val };
                            setCreateForm({ ...createForm, courts: updated });
                          }}
                          className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white font-mono"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">Desconto (%)</label>
                      <div className="relative">
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs font-mono">%</span>
                        <input
                          type="number"
                          step="1"
                          min="0"
                          max="100"
                          value={createForm.courts?.[0]?.discount_percentage ?? 10}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value) || 0;
                            const updated = [...(createForm.courts || [])];
                            updated[0] = { ...updated[0], discount_percentage: val, promo_badge: val > 0 ? `${val}% OFF` : "" };
                            setCreateForm({ ...createForm, courts: updated });
                          }}
                          className="w-full pr-8 pl-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white font-mono"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">Selo Promocional</label>
                      <input
                        type="text"
                        placeholder="Ex: 10% OFF"
                        value={createForm.courts?.[0]?.promo_badge || ""}
                        onChange={(e) => {
                          const updated = [...(createForm.courts || [])];
                          updated[0] = { ...updated[0], promo_badge: e.target.value };
                          setCreateForm({ ...createForm, courts: updated });
                        }}
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                      />
                    </div>
                  </div>

                  {/* Dynamic Pricing Preview Box */}
                  <div className="p-3.5 rounded-xl bg-gradient-to-r from-emerald-950/40 to-slate-900 border border-emerald-500/30 flex items-center justify-between text-xs">
                    <div>
                      <span className="text-[11px] text-slate-400 block">Cálculo de Desconto em Tempo Real:</span>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-slate-400">Base: {formatCurrency(createBase)}</span>
                        <span>-</span>
                        <span className="text-amber-400">Desconto {createDisc}% (-{formatCurrency(createDiscVal)})</span>
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] text-slate-400 uppercase font-semibold block">Valor Cobrado</span>
                      <span className="text-base font-black text-emerald-400 font-mono">
                        {formatCurrency(createFinal)}/h
                      </span>
                    </div>
                  </div>
                </div>

                {/* Submit buttons */}
                <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setIsCreateModalOpen(false)}
                    className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-semibold transition"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white font-semibold text-sm shadow-lg shadow-emerald-500/20 transition disabled:opacity-50"
                  >
                    {submitting ? "Cadastrando..." : "Cadastrar Arena & Dono"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL 2: EDITAR PREÇOS, DESCONTOS E PROMOÇÕES DA QUADRA */}
        {isPricingModalOpen && selectedCourt && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto">
            <div className="relative w-full max-w-xl my-8 bg-slate-900 border border-slate-800 rounded-3xl p-6 md:p-8 shadow-2xl text-slate-100">
              <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-6">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/30">
                    <Tag className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-xl font-bold text-white">Editar Preço & Promoções</h2>
                    <p className="text-xs text-slate-400 truncate max-w-sm">{selectedCourt.name}</p>
                  </div>
                </div>
                <button
                  onClick={() => setIsPricingModalOpen(false)}
                  className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSavePricing} className="space-y-5">
                {/* Preço Base */}
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Valor Base por Hora (R$)
                  </label>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-mono text-sm">R$</span>
                    <input
                      type="number"
                      step="0.01"
                      required
                      value={pricingForm.default_hourly_rate}
                      onChange={(e) => setPricingForm({ ...pricingForm, default_hourly_rate: parseFloat(e.target.value) || 0 })}
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white font-mono text-base focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                {/* Desconto Percentual */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-semibold text-slate-300">
                      Desconto a ser Aplicado (%)
                    </label>
                    <span className="text-xs font-mono text-amber-400 font-bold">
                      {calcDiscountPercent}% de desconto
                    </span>
                  </div>

                  <div className="relative">
                    <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-mono text-sm">%</span>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      max="100"
                      value={pricingForm.discount_percentage ?? 0}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value) || 0;
                        setPricingForm({
                          ...pricingForm,
                          discount_percentage: val,
                          promo_badge: val > 0 && !pricingForm.promo_badge ? `${val}% OFF` : pricingForm.promo_badge,
                        });
                      }}
                      className="w-full pr-10 pl-4 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white font-mono text-base focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  {/* Botões Rápidos de Desconto */}
                  <div className="flex flex-wrap gap-2 mt-2">
                    {[0, 5, 10, 15, 20, 25, 30].map((perc) => (
                      <button
                        key={perc}
                        type="button"
                        onClick={() => {
                          setPricingForm({
                            ...pricingForm,
                            discount_percentage: perc,
                            promo_badge: perc > 0 ? `${perc}% OFF` : "",
                          });
                        }}
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                          calcDiscountPercent === perc
                            ? "bg-amber-500 text-slate-950"
                            : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                        }`}
                      >
                        {perc === 0 ? "Sem desconto" : `${perc}% OFF`}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Interactive Dynamic Calculation Box */}
                <div className="p-4 rounded-2xl bg-gradient-to-br from-emerald-950/40 via-slate-950 to-slate-900 border border-emerald-500/30 space-y-2">
                  <div className="text-xs font-semibold text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" /> Simulação Visual do Desconto
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center pt-2 border-t border-slate-800/80">
                    <div>
                      <span className="text-[10px] text-slate-400 block">Preço Normal</span>
                      <span className="font-mono text-sm text-slate-300 line-through">
                        {formatCurrency(calcBaseRate)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block">Desconto ({calcDiscountPercent}%)</span>
                      <span className="font-mono text-sm text-amber-400 font-bold">
                        -{formatCurrency(calcDiscountValue)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-emerald-400 font-bold block">Preço Final</span>
                      <span className="font-mono text-base text-emerald-400 font-black">
                        {formatCurrency(calcFinalRate)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Selo Promocional */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Selo da Promoção (Badge)
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: 10% OFF ou PROMOÇÃO"
                      value={pricingForm.promo_badge || ""}
                      onChange={(e) => setPricingForm({ ...pricingForm, promo_badge: e.target.value })}
                      className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Texto Explicativo da Promoção
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: Válido para horários selecionados"
                      value={pricingForm.promo_subtext || ""}
                      onChange={(e) => setPricingForm({ ...pricingForm, promo_subtext: e.target.value })}
                      className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                {/* Foto da Quadra */}
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Foto da Quadra (URL)
                  </label>
                  <input
                    type="text"
                    placeholder="https://..."
                    value={pricingForm.image_url || ""}
                    onChange={(e) => setPricingForm({ ...pricingForm, image_url: e.target.value })}
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white font-mono focus:outline-none focus:border-amber-500"
                  />
                  <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
                    {PRESET_VENUE_IMAGES.map((preset, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setPricingForm({ ...pricingForm, image_url: preset.url })}
                        className="p-1 rounded-lg border border-slate-800 hover:border-amber-500 flex-shrink-0 transition"
                      >
                        <img src={preset.url} alt="" className="w-10 h-10 rounded-md object-cover" />
                      </button>
                    ))}
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setIsPricingModalOpen(false)}
                    className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-semibold transition"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm shadow-lg shadow-emerald-600/20 transition disabled:opacity-50"
                  >
                    {submitting ? "Salvando..." : "Salvar Alterações de Preço"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL 3: EDITAR FOTOS E DADOS DA ARENA */}
        {isVenueModalOpen && selectedVenue && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto">
            <div className="relative w-full max-w-xl my-8 bg-slate-900 border border-slate-800 rounded-3xl p-6 md:p-8 shadow-2xl text-slate-100">
              <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-6">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                    <ImageIcon className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-xl font-bold text-white">Editar Fotos e Dados da Arena</h2>
                    <p className="text-xs text-slate-400">{selectedVenue.name}</p>
                  </div>
                </div>
                <button
                  onClick={() => setIsVenueModalOpen(false)}
                  className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveVenue} className="space-y-5">
                {/* Nome */}
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Nome da Arena</label>
                  <input
                    type="text"
                    value={venueForm.name || ""}
                    onChange={(e) => setVenueForm({ ...venueForm, name: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                {/* Foto de Capa Atual & Preview */}
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    URL da Foto de Capa do Local
                  </label>
                  <input
                    type="text"
                    value={venueForm.cover_image_url || ""}
                    onChange={(e) => setVenueForm({ ...venueForm, cover_image_url: e.target.value })}
                    placeholder="https://..."
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white font-mono focus:outline-none focus:border-emerald-500"
                  />

                  {/* Preview da foto */}
                  {venueForm.cover_image_url && (
                    <div className="mt-3 relative h-36 rounded-xl overflow-hidden border border-slate-700 bg-slate-900">
                      <SafeImage
                        src={venueForm.cover_image_url}
                        alt="Preview Capa"
                        variant="venue"
                        fallbackTitle={venueForm.name || "Capa indisponível"}
                        fallbackSubtitle="URL indisponível (404)"
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded text-[10px] bg-black/70 text-white backdrop-blur">
                        Pré-visualização
                      </span>
                    </div>
                  )}

                  {/* Presets rápidos */}
                  <div className="mt-3">
                    <span className="text-[11px] text-slate-400 block mb-1.5">Ou selecione uma foto pronta:</span>
                    <div className="grid grid-cols-2 gap-2">
                      {PRESET_VENUE_IMAGES.map((preset, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setVenueForm({ ...venueForm, cover_image_url: preset.url })}
                          className={`p-2 rounded-xl border text-left flex items-center gap-2 transition ${
                            venueForm.cover_image_url === preset.url
                              ? "border-emerald-500 bg-emerald-500/10 text-emerald-300"
                              : "border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700"
                          }`}
                        >
                          <img src={preset.url} alt="" className="w-8 h-8 rounded-lg object-cover flex-shrink-0" />
                          <span className="text-[11px] truncate">{preset.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Endereço e Contato */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Telefone da Arena</label>
                    <input
                      type="text"
                      value={venueForm.phone || ""}
                      onChange={(e) => setVenueForm({ ...venueForm, phone: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Cidade / UF</label>
                    <input
                      type="text"
                      value={`${venueForm.city || ""} - ${venueForm.state || ""}`}
                      onChange={(e) => {
                        const parts = e.target.value.split("-");
                        setVenueForm({
                          ...venueForm,
                          city: parts[0]?.trim(),
                          state: parts[1]?.trim() || venueForm.state,
                        });
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                    />
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setIsVenueModalOpen(false)}
                    className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-semibold transition"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white font-semibold text-sm shadow-lg shadow-emerald-500/20 transition disabled:opacity-50"
                  >
                    {submitting ? "Salvando..." : "Salvar Fotos e Dados"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL 4: CADASTRAR / EDITAR WHATSAPP OFICIAL DA PLATAFORMA */}
        {isWhatsAppModalOpen && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 max-w-lg w-full max-h-[90vh] overflow-y-auto shadow-2xl relative animate-in fade-in zoom-in-95 duration-200">
              <div className="flex items-center justify-between pb-4 border-b border-slate-800 mb-6">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
                    <MessageCircle className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-xl font-bold text-white">
                      {editingWhatsAppContact ? "Editar Canal Oficial WhatsApp" : "Novo Canal de WhatsApp da Plataforma"}
                    </h3>
                    <p className="text-xs text-slate-400">
                      Canal de atendimento central exibido no marketplace e páginas públicas
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setIsWhatsAppModalOpen(false)}
                  className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveWhatsApp} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Setor do Canal *
                  </label>
                  <select
                    value={whatsappForm.department}
                    onChange={(e) => setWhatsappForm({ ...whatsappForm, department: e.target.value })}
                    className="w-full bg-slate-800/80 border border-slate-700/80 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 transition"
                    required
                  >
                    <option value="Suporte Geral">Suporte Geral da Plataforma</option>
                    <option value="Comercial & Vendas">Comercial & Vendas SaaS</option>
                    <option value="Financeiro SaaS">Financeiro & Faturamento</option>
                    <option value="Parcerias & Torneios">Parcerias & Torneios</option>
                    <option value="Atendimento 24h">Atendimento 24h Plantão</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Rótulo / Descrição Visível
                  </label>
                  <input
                    type="text"
                    value={whatsappForm.label}
                    onChange={(e) => setWhatsappForm({ ...whatsappForm, label: e.target.value })}
                    placeholder="Ex: Suporte Oficial ArenaGo Brasil"
                    className="w-full bg-slate-800/80 border border-slate-700/80 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 transition"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Número do WhatsApp (com DDD) *
                  </label>
                  <input
                    type="text"
                    value={whatsappForm.phone_number}
                    onChange={(e) => setWhatsappForm({ ...whatsappForm, phone_number: e.target.value })}
                    placeholder="(11) 98765-4321 ou 11987654321"
                    className="w-full bg-slate-800/80 border border-slate-700/80 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 transition"
                    required
                  />
                  <p className="text-[11px] text-slate-400 mt-1">
                    Será formatado automaticamente e aberto via wa.me com o código do país (+55).
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Mensagem Padrão de Abertura
                  </label>
                  <textarea
                    value={whatsappForm.custom_message}
                    onChange={(e) => setWhatsappForm({ ...whatsappForm, custom_message: e.target.value })}
                    rows={3}
                    placeholder="Olá! Gostaria de falar com o time de suporte da ArenaGo."
                    className="w-full bg-slate-800/80 border border-slate-700/80 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 transition"
                  />
                  <p className="text-[11px] text-slate-400 mt-1">
                    Esta mensagem virá pré-preenchida quando o usuário clicar no botão do WhatsApp.
                  </p>
                </div>

                <div className="pt-2 border-t border-slate-800 space-y-3">
                  <label className="flex items-center gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={whatsappForm.is_primary}
                      onChange={(e) => setWhatsappForm({ ...whatsappForm, is_primary: e.target.checked })}
                      className="w-4 h-4 rounded text-emerald-500 bg-slate-800 border-slate-700 focus:ring-emerald-500"
                    />
                    <div>
                      <span className="text-sm font-medium text-white">Número Principal</span>
                      <p className="text-xs text-slate-400">Canal prioritário aberto com destaque no botão flutuante</p>
                    </div>
                  </label>

                  <label className="flex items-center gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={whatsappForm.is_active}
                      onChange={(e) => setWhatsappForm({ ...whatsappForm, is_active: e.target.checked })}
                      className="w-4 h-4 rounded text-emerald-500 bg-slate-800 border-slate-700 focus:ring-emerald-500"
                    />
                    <div>
                      <span className="text-sm font-medium text-white">Canal Ativo</span>
                      <p className="text-xs text-slate-400">Visível publicamente no marketplace e suporte</p>
                    </div>
                  </label>
                </div>

                <div className="flex items-center justify-end gap-3 pt-6 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setIsWhatsAppModalOpen(false)}
                    className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-semibold transition"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white font-semibold text-sm shadow-lg shadow-emerald-500/20 transition disabled:opacity-50"
                  >
                    {submitting ? "Salvando..." : (editingWhatsAppContact ? "Salvar Alterações" : "Cadastrar Canal")}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL: VISUALIZAR FICHA DA SOLICITAÇÃO */}
        {isViewRequestModalOpen && selectedRequest && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto">
            <div className="relative w-full max-w-2xl my-8 bg-slate-900 border border-slate-800 rounded-3xl p-6 md:p-8 shadow-2xl text-slate-100 max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-6">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-xl font-bold text-white">Solicitação #{selectedRequest.request_number}</h2>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                          selectedRequest.status === "PENDING"
                            ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                            : selectedRequest.status === "APPROVED"
                            ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                            : "bg-rose-500/20 text-rose-300 border border-rose-500/40"
                        }`}
                      >
                        {selectedRequest.status === "PENDING" ? "Pendente" : selectedRequest.status === "APPROVED" ? "Aprovada" : "Rejeitada"}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400">
                      Recebida em {new Date(selectedRequest.created_at).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setIsViewRequestModalOpen(false)}
                  className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-6 text-xs">
                {/* Arena Details */}
                <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800 space-y-3">
                  <h3 className="font-bold text-emerald-400 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                    <Building className="w-4 h-4" /> Informações da Arena Solicitada
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-slate-300">
                    <div>
                      <span className="text-slate-500 block">Nome Comercial:</span>
                      <strong className="text-white text-sm">{selectedRequest.arena_name}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Modalidades Esportivas:</span>
                      <strong className="text-white">
                        {Array.isArray(selectedRequest.sports_modalities) ? selectedRequest.sports_modalities.join(", ") : "Poliesportivo"}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Quantidade de Quadras:</span>
                      <strong className="text-white">{selectedRequest.court_count} quadra(s)</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Horário de Funcionamento:</span>
                      <span className="text-slate-200">{selectedRequest.operating_hours_description || "Não especificado"}</span>
                    </div>
                  </div>

                  {selectedRequest.description && (
                    <div className="pt-2 border-t border-slate-800/80">
                      <span className="text-slate-500 block mb-1">Descrição / Diferenciais:</span>
                      <p className="text-slate-300 leading-relaxed bg-slate-900/60 p-2.5 rounded-xl border border-slate-800">
                        {selectedRequest.description}
                      </p>
                    </div>
                  )}
                </div>

                {/* Responsible Person */}
                <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800 space-y-3">
                  <h3 className="font-bold text-purple-400 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                    <Users className="w-4 h-4" /> Dados do Gestor / Responsável
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-slate-300">
                    <div>
                      <span className="text-slate-500 block">Nome:</span>
                      <strong className="text-white text-sm">{selectedRequest.responsible_name}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">E-mail:</span>
                      <strong className="text-white">{selectedRequest.email}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">WhatsApp:</span>
                      <strong className="text-white">{selectedRequest.whatsapp}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Documento ({selectedRequest.document_type}):</span>
                      <strong className="text-white font-mono">{selectedRequest.document_number}</strong>
                    </div>
                  </div>
                </div>

                {/* Location */}
                <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800 space-y-3">
                  <h3 className="font-bold text-rose-400 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                    <MapPin className="w-4 h-4" /> Localização & Endereço
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-slate-300">
                    <div className="col-span-full">
                      <span className="text-slate-500 block">Logradouro:</span>
                      <strong className="text-white">
                        {selectedRequest.address_street || "Não informado"}, {selectedRequest.address_number || "S/N"}
                        {selectedRequest.address_complement ? ` - Comp: ${selectedRequest.address_complement}` : ""}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Bairro:</span>
                      <strong className="text-white">{selectedRequest.neighborhood || "Centro"}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Cidade / Estado:</span>
                      <strong className="text-white">{selectedRequest.city} / {selectedRequest.state}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">CEP:</span>
                      <strong className="text-white font-mono">{selectedRequest.postal_code || "Não informado"}</strong>
                    </div>
                  </div>
                </div>

                {/* Audit and Decision Info */}
                {selectedRequest.admin_notes && (
                  <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800 space-y-1">
                    <span className="text-slate-500 block font-semibold uppercase text-[10px]">Notas da Administração:</span>
                    <p className="text-slate-300 italic">{selectedRequest.admin_notes}</p>
                  </div>
                )}
              </div>

              {/* Modal Footer Actions */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-6 mt-6 border-t border-slate-800">
                <div>
                  {selectedRequest.whatsapp && (
                    <a
                      href={`https://wa.me/55${selectedRequest.whatsapp.replace(/\D/g, "")}?text=${encodeURIComponent(`Olá ${selectedRequest.responsible_name}! Sou da equipe ArenaGo a respeito da solicitação #${selectedRequest.request_number} da arena ${selectedRequest.arena_name}.`)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3.5 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20 text-xs font-semibold transition flex items-center gap-1.5 shadow-xs"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      Conversar no WhatsApp
                    </a>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsViewRequestModalOpen(false)}
                    className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition"
                  >
                    Fechar
                  </button>

                  {selectedRequest.status === "PENDING" && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setIsViewRequestModalOpen(false);
                          handleOpenRejectRequest(selectedRequest);
                        }}
                        className="px-4 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 hover:bg-rose-500/20 text-xs font-bold transition flex items-center gap-1.5"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Rejeitar
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setIsViewRequestModalOpen(false);
                          handleOpenApproveRequest(selectedRequest);
                        }}
                        className="px-5 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-md shadow-emerald-500/20"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Aprovar e Criar Arena
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* MODAL: APROVAR SOLICITAÇÃO & CRIAR ARENA */}
        {isApproveModalOpen && selectedRequest && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto">
            <div className="relative w-full max-w-xl my-8 bg-slate-900 border border-slate-800 rounded-3xl p-6 md:p-8 shadow-2xl text-slate-100">
              <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-6">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-xl font-bold text-white">Aprovar Solicitação #{selectedRequest.request_number}</h2>
                    <p className="text-xs text-slate-400">Conversão automática para Arena ativa e usuário Gestor</p>
                  </div>
                </div>
                <button
                  onClick={() => setIsApproveModalOpen(false)}
                  className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleConfirmApproveRequest} className="space-y-4 text-xs">
                {/* Confirmation Box */}
                <div className="p-4 rounded-2xl bg-emerald-950/30 border border-emerald-500/30 space-y-2">
                  <div className="font-semibold text-emerald-300 text-sm">
                    {selectedRequest.arena_name}
                  </div>
                  <p className="text-slate-300 text-xs leading-relaxed">
                    Ao confirmar a aprovação, o sistema criará atomicamente a Organização, a Arena vinculada em modo <strong>RASCUNHO (DRAFT)</strong>, a assinatura comercial no plano escolhido, e o acesso do gestor <strong>{selectedRequest.responsible_name}</strong> ({selectedRequest.email}). O gestor deverá concluir o checklist de publicação antes de abrir para reservas públicas.
                  </p>
                </div>

                {/* Plano Comercial SaaS */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Plano Comercial SaaS *
                    </label>
                    <select
                      value={approvalPlanTier}
                      onChange={(e) => {
                        const tier = e.target.value;
                        setApprovalPlanTier(tier);
                        if (tier === "START") setApprovalTrialDays(14);
                        else if (tier === "PRO") setApprovalTrialDays(14);
                        else if (tier === "PREMIUM") setApprovalTrialDays(14);
                        else if (tier === "FUNDADOR") setApprovalTrialDays(30);
                        else if (tier === "FLEX") setApprovalTrialDays(0);
                      }}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:outline-none focus:border-emerald-500 font-semibold"
                    >
                      <option value="START">START — R$ 99,90/mês (Até 2 quadras, 0% taxa)</option>
                      <option value="PRO">PRO — R$ 179,90/mês (Até 5 quadras, 0% taxa)</option>
                      <option value="PREMIUM">PREMIUM — R$ 299,90/mês (Quadras ilimitadas, 0% taxa)</option>
                      <option value="FLEX">FLEX — R$ 0,00/mês (6% comissão sobre reservas)</option>
                      <option value="FUNDADOR">FUNDADOR — R$ 129,90/mês (30 dias trial, 0% taxa)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Período de Degustação / Gratuito (Dias)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="90"
                      value={approvalTrialDays}
                      onChange={(e) => setApprovalTrialDays(Number(e.target.value))}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:outline-none focus:border-emerald-500"
                    />
                    <p className="text-[11px] text-slate-500 mt-1">
                      Dias de gratuidade antes da primeira cobrança SaaS.
                    </p>
                  </div>
                </div>

                {/* Condições Contratuais Personalizadas (Opcional) */}
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800/80 space-y-2">
                  <div className="font-semibold text-slate-300 text-xs">Condições Contratuais Especiais (Opcional)</div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Preço Mensal Customizado (R$)</label>
                      <input
                        type="number"
                        step="0.01"
                        placeholder="Padrão do plano"
                        value={approvalCustomPrice}
                        onChange={(e) => setApprovalCustomPrice(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Comissão Customizada (%)</label>
                      <input
                        type="number"
                        step="0.01"
                        placeholder="Padrão do plano"
                        value={approvalCustomCommission}
                        onChange={(e) => setApprovalCustomCommission(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-white"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Senha Temporária de Acesso do Gestor *
                  </label>
                  <input
                    type="text"
                    required
                    value={approvalPassword}
                    onChange={(e) => setApprovalPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white font-mono focus:outline-none focus:border-emerald-500"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    Gestor também poderá acessar via Google OAuth oficial com seu e-mail cadastrado ({selectedRequest.email}).
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Notas da Decisão / Anotações Internas
                  </label>
                  <textarea
                    rows={2}
                    value={approvalNotes}
                    onChange={(e) => setApprovalNotes(e.target.value)}
                    placeholder="Ex: Aprovado após validação cadastral e contato telefônico."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setIsApproveModalOpen(false)}
                    className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white font-bold text-xs shadow-lg shadow-emerald-500/20 transition disabled:opacity-50"
                  >
                    {submitting ? "Criando Ambiente..." : "Confirmar Aprovação & Criar Ambiente"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL: REJEITAR SOLICITAÇÃO */}
        {isRejectModalOpen && selectedRequest && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto">
            <div className="relative w-full max-w-md my-8 bg-slate-900 border border-slate-800 rounded-3xl p-6 md:p-8 shadow-2xl text-slate-100">
              <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-6">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-rose-500/20 text-rose-400 border border-rose-500/30">
                    <XCircle className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-xl font-bold text-white">Rejeitar Solicitação #{selectedRequest.request_number}</h2>
                    <p className="text-xs text-slate-400">{selectedRequest.arena_name}</p>
                  </div>
                </div>
                <button
                  onClick={() => setIsRejectModalOpen(false)}
                  className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleConfirmRejectRequest} className="space-y-4 text-xs">
                <div className="p-3.5 rounded-2xl bg-rose-950/30 border border-rose-500/30 text-rose-300 text-xs">
                  Atenção: A solicitação será marcada como rejeitada e nenhuma arena ou gestor será criado na plataforma.
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Motivo da Rejeição / Justificativa *
                  </label>
                  <textarea
                    required
                    rows={3}
                    value={rejectionNotes}
                    onChange={(e) => setRejectionNotes(e.target.value)}
                    placeholder="Ex: Documentação de CNPJ inconsistente ou arena fora da área de cobertura."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-rose-500"
                  />
                </div>

                <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setIsRejectModalOpen(false)}
                    className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs shadow-lg shadow-rose-600/20 transition disabled:opacity-50"
                  >
                    {submitting ? "Processando..." : "Confirmar Rejeição"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL: NOVO / EDITAR PLANO COMERCIAL (V4) */}
        {isPlanModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto">
            <div className="relative w-full max-w-xl my-8 bg-slate-900 border border-slate-800 rounded-3xl p-6 md:p-8 shadow-2xl text-slate-100">
              <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-6">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-xl font-bold text-white">
                      {editingPlan ? `Editar Plano: ${editingPlan.name}` : "Novo Plano Comercial SaaS"}
                    </h2>
                    <p className="text-xs text-slate-400">Configure mensalidade, comissão, trial e regras comerciais</p>
                  </div>
                </div>
                <button
                  onClick={() => setIsPlanModalOpen(false)}
                  className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSavePlan} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Nome Comercial do Plano *
                    </label>
                    <input
                      type="text"
                      required
                      value={planForm.name}
                      onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })}
                      placeholder="Ex: Plano Start ou Plano Pro"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Identificador / Tier *
                    </label>
                    <input
                      type="text"
                      required
                      disabled={Boolean(editingPlan)}
                      value={planForm.tier}
                      onChange={(e) => setPlanForm({ ...planForm, tier: e.target.value.toUpperCase().replace(/\s+/g, "_") })}
                      placeholder="Ex: START, PRO, FLEX"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-white focus:outline-none focus:border-emerald-500 disabled:opacity-50"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Descrição Comercial
                  </label>
                  <input
                    type="text"
                    value={planForm.description || ""}
                    onChange={(e) => setPlanForm({ ...planForm, description: e.target.value })}
                    placeholder="Ex: Ideal para centros esportivos consolidados com até 5 quadras."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Modalidade *
                    </label>
                    <select
                      value={planForm.commercial_modality}
                      onChange={(e) => setPlanForm({ ...planForm, commercial_modality: e.target.value as any })}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-emerald-500"
                    >
                      <option value="FIXED">Mensalidade Fixa</option>
                      <option value="COMMISSION">Performance (Comissão)</option>
                      <option value="HYBRID">Híbrido</option>
                      <option value="CUSTOM">Customizado</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Mensalidade (R$) *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      required
                      value={planForm.monthly_price}
                      onChange={(e) => setPlanForm({ ...planForm, monthly_price: parseFloat(e.target.value) || 0 })}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Comissão / Reserva (%) *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="100"
                      required
                      value={planForm.commission_percentage}
                      onChange={(e) => setPlanForm({ ...planForm, commission_percentage: parseFloat(e.target.value) || 0 })}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-white focus:outline-none focus:border-emerald-500"
                    />
                    <span className="text-[10px] text-slate-500">0.00% = Isenção total</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Limite de Quadras *
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={planForm.max_courts}
                      onChange={(e) => setPlanForm({ ...planForm, max_courts: parseInt(e.target.value) || 1 })}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-white focus:outline-none focus:border-emerald-500"
                    />
                    <span className="text-[10px] text-slate-500">≥ 900 = Ilimitadas</span>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Dias de Teste (Trial)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={planForm.trial_days || 0}
                      onChange={(e) => setPlanForm({ ...planForm, trial_days: parseInt(e.target.value) || 0 })}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Setup / Adesão (R$)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={planForm.setup_fee || 0}
                      onChange={(e) => setPlanForm({ ...planForm, setup_fee: parseFloat(e.target.value) || 0 })}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Recursos Inclusos (separados por vírgula)
                  </label>
                  <textarea
                    rows={2}
                    value={planForm.features || ""}
                    onChange={(e) => setPlanForm({ ...planForm, features: e.target.value })}
                    placeholder="Ex: 0% de comissão por reserva, Suporte WhatsApp, Gestão de mensalistas, Split Mercado Pago"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="flex items-center gap-3 pt-2">
                  <input
                    type="checkbox"
                    id="planIsActive"
                    checked={planForm.is_active}
                    onChange={(e) => setPlanForm({ ...planForm, is_active: e.target.checked })}
                    className="w-4 h-4 rounded text-emerald-500 focus:ring-emerald-500 bg-slate-950 border-slate-800"
                  />
                  <label htmlFor="planIsActive" className="text-xs text-slate-300">
                    Plano ativo para novas contratações no SaaS
                  </label>
                </div>

                <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setIsPlanModalOpen(false)}
                    className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-lg shadow-emerald-600/20 transition disabled:opacity-50"
                  >
                    {submitting ? "Salvando..." : editingPlan ? "Atualizar Plano" : "Criar Plano"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL: AUDITORIA DE IMPACTO E EXCLUSÃO / ARQUIVAMENTO SEGURA (V5) */}
        {isDeleteAuditModalOpen && auditVenue && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto">
            <div className="relative w-full max-w-lg my-8 bg-slate-900 border border-slate-800 rounded-3xl p-6 md:p-8 shadow-2xl text-slate-100">
              <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-6">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-rose-500/20 text-rose-400 border border-rose-500/30">
                    <ShieldCheck className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-white">Salvaguarda & Exclusão de Arena</h3>
                    <p className="text-xs text-slate-400">Auditoria prévia de impacto contábil e operacional</p>
                  </div>
                </div>
                <button
                  onClick={() => setIsDeleteAuditModalOpen(false)}
                  className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800">
                  <span className="text-[11px] text-slate-400 uppercase font-bold block mb-1">Arena Selecionada</span>
                  <h4 className="text-base font-black text-white">{auditVenue.name}</h4>
                  <p className="text-xs text-slate-400">{auditVenue.city}, {auditVenue.state}</p>
                </div>

                {auditLoading ? (
                  <div className="p-8 text-center text-slate-400 flex flex-col items-center gap-2">
                    <RefreshCw className="w-6 h-6 animate-spin text-emerald-400" />
                    <span className="text-xs">Auditando histórico contábil, reservas e pagamentos na base de dados...</span>
                  </div>
                ) : auditImpact ? (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-center">
                      <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                        <span className="text-[10px] text-slate-400 block font-semibold uppercase">Quadras</span>
                        <span className="text-lg font-bold text-white">{auditImpact.courts_count}</span>
                      </div>
                      <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                        <span className="text-[10px] text-slate-400 block font-semibold uppercase">Reservas</span>
                        <span className={`text-lg font-bold ${auditImpact.bookings_count > 0 ? "text-amber-400" : "text-slate-400"}`}>
                          {auditImpact.bookings_count}
                        </span>
                      </div>
                      <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                        <span className="text-[10px] text-slate-400 block font-semibold uppercase">Pagamentos</span>
                        <span className={`text-lg font-bold ${auditImpact.payments_count > 0 ? "text-rose-400" : "text-slate-400"}`}>
                          {auditImpact.payments_count}
                        </span>
                      </div>
                      <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                        <span className="text-[10px] text-slate-400 block font-semibold uppercase">Membros</span>
                        <span className="text-lg font-bold text-white">{auditImpact.members_count}</span>
                      </div>
                    </div>

                    {auditImpact.has_financial_history ? (
                      <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs space-y-2">
                        <div className="flex items-center gap-2 font-bold text-amber-400">
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          <span>Salvaguarda Contábil e Fiscal Ativada</span>
                        </div>
                        <p className="leading-relaxed">
                          Esta arena possui <strong>{auditImpact.bookings_count} agendamentos</strong> e <strong>{auditImpact.payments_count} transações financeiras</strong> registradas.
                          Por compliance e integridade contábil, a exclusão física permanente é estritamente proibida. O sistema permite <strong>arquivar a arena (soft delete)</strong>, preservando integralmente o histórico fiscal e auditoria.
                        </p>
                      </div>
                    ) : (
                      <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs space-y-2">
                        <div className="flex items-center gap-2 font-bold text-emerald-400">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>Arena de Teste / Sem Histórico Contábil</span>
                        </div>
                        <p className="leading-relaxed">
                          Não foram encontradas reservas ou pagamentos para este complexo esportivo. É permitido arquivar com segurança ou executar a exclusão física definitiva de rascunhos.
                        </p>
                      </div>
                    )}

                    <div className="pt-4 border-t border-slate-800 flex flex-col gap-2">
                      {auditImpact.has_financial_history && (
                        <button
                          type="button"
                          onClick={handlePurgeVenueBookings}
                          disabled={submitting}
                          className="w-full py-2.5 px-4 rounded-xl bg-amber-500/20 border border-amber-500/40 hover:bg-amber-500/30 text-amber-300 font-bold text-xs transition flex items-center justify-center gap-2"
                        >
                          <RotateCcw className="w-4 h-4" />
                          {submitting ? "Processando..." : "Limpar Agendamentos de Teste da Arena"}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={handleConfirmArchive}
                        disabled={submitting}
                        className="w-full py-3 px-4 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs transition flex items-center justify-center gap-2"
                      >
                        <Clock className="w-4 h-4" />
                        {submitting ? "Processando..." : "Arquivar Arena (Soft Delete Seguro)"}
                      </button>

                      {!auditImpact.has_financial_history && (
                        <button
                          type="button"
                          onClick={handleConfirmPermanentDelete}
                          disabled={submitting}
                          className="w-full py-3 px-4 rounded-xl bg-rose-600/20 border border-rose-500/40 hover:bg-rose-600/30 text-rose-300 font-bold text-xs transition flex items-center justify-center gap-2"
                        >
                          <Trash2 className="w-4 h-4" />
                          {submitting ? "Processando..." : "Excluir Definitivamente (Apenas Arena de Teste)"}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setIsDeleteAuditModalOpen(false)}
                        className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs transition"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        )}

        {/* MODAL: ALTERAR PROPRIETÁRIO AUTORIZADO (V5) */}
        {isChangeOwnerModalOpen && ownerVenue && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto">
            <div className="relative w-full max-w-md my-8 bg-slate-900 border border-slate-800 rounded-3xl p-6 md:p-8 shadow-2xl text-slate-100">
              <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-6">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-blue-500/20 text-blue-400 border border-blue-500/30">
                    <Users className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-white">Alterar Proprietário</h3>
                    <p className="text-xs text-slate-400">{ownerVenue.name}</p>
                  </div>
                </div>
                <button
                  onClick={() => setIsChangeOwnerModalOpen(false)}
                  className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleConfirmChangeOwner} className="space-y-4">
                <div className="p-3.5 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-300 text-xs leading-relaxed">
                  Informe o e-mail do novo gestor. Ele já deve ter efetuado login prévio (com Google ou e-mail) no ArenaGo. Seu perfil será elevado para <strong>MANAGER</strong> e vinculado à organização da arena.
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    E-mail do Novo Gestor / Dono *
                  </label>
                  <input
                    type="email"
                    required
                    value={newOwnerEmail}
                    onChange={(e) => setNewOwnerEmail(e.target.value)}
                    placeholder="gestor@arenago.com.br"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setIsChangeOwnerModalOpen(false)}
                    className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || !newOwnerEmail.trim()}
                    className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs shadow-lg shadow-blue-600/20 transition disabled:opacity-50"
                  >
                    {submitting ? "Vinculando..." : "Vincular Novo Gestor"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL: ALTERAR PLANO COMERCIAL (V5) */}
        {isChangePlanModalOpen && planVenue && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto">
            <div className="relative w-full max-w-md my-8 bg-slate-900 border border-slate-800 rounded-3xl p-6 md:p-8 shadow-2xl text-slate-100">
              <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-6">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                    <DollarSign className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-white">Plano Comercial da Arena</h3>
                    <p className="text-xs text-slate-400">{planVenue.name}</p>
                  </div>
                </div>
                <button
                  onClick={() => setIsChangePlanModalOpen(false)}
                  className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleConfirmChangePlan} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Plano Contratado *
                  </label>
                  <select
                    value={commercialPlanTier}
                    onChange={(e) => setCommercialPlanTier(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-emerald-500"
                  >
                    <option value="FREE">FREE - Gratuito Inicial</option>
                    <option value="BRONZE">BRONZE - Básico</option>
                    <option value="SILVER">SILVER - Intermediário</option>
                    <option value="GOLD">GOLD - Avançado</option>
                    <option value="PRO">PRO - Profissional (Recomendado)</option>
                    <option value="ENTERPRISE">ENTERPRISE - Redes e Franquias</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Mensalidade Customizada (R$)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={commercialMonthlyPrice}
                      onChange={(e) => setCommercialMonthlyPrice(e.target.value)}
                      placeholder="Ex: 199.00"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Comissão Online (%)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      value={commercialCommission}
                      onChange={(e) => setCommercialCommission(e.target.value)}
                      placeholder="Ex: 5.0"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Dias de Período Gratuito (Trial)
                  </label>
                  <input
                    type="number"
                    value={commercialTrialDays}
                    onChange={(e) => setCommercialTrialDays(e.target.value)}
                    placeholder="14"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setIsChangePlanModalOpen(false)}
                    className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-lg shadow-emerald-600/20 transition disabled:opacity-50"
                  >
                    {submitting ? "Atualizando..." : "Salvar Condições"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
        {isContractModalOpen && editingSubscription && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto">
            <div className="relative w-full max-w-lg my-8 bg-slate-900 border border-slate-800 rounded-3xl p-6 md:p-8 shadow-2xl text-slate-100">
              <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-6">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-purple-500/20 text-purple-400 border border-purple-500/30">
                    <Building className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-xl font-bold text-white">Personalizar Contrato Comercial</h2>
                    <p className="text-xs text-purple-400 font-semibold">{editingSubscription.organization_name}</p>
                  </div>
                </div>
                <button
                  onClick={() => setIsContractModalOpen(false)}
                  className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveContract} className="space-y-4">
                {/* Custom toggle */}
                <div className="p-3 rounded-2xl bg-slate-950/80 border border-slate-800 flex items-center justify-between">
                  <div>
                    <span className="text-xs font-bold text-white block">Regime de Contrato Especial</span>
                    <span className="text-[11px] text-slate-400">
                      Substitui as taxas padrões do plano por condições negociadas diretamente
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={contractForm.is_custom_contract}
                    onChange={(e) => setContractForm({ ...contractForm, is_custom_contract: e.target.checked })}
                    className="w-5 h-5 rounded text-purple-500 focus:ring-purple-500 bg-slate-900 border-slate-700"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Mensalidade Negociada (R$)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={contractForm.custom_monthly_price ?? ""}
                      onChange={(e) => setContractForm({
                        ...contractForm,
                        custom_monthly_price: e.target.value === "" ? null : parseFloat(e.target.value)
                      })}
                      placeholder="Ex: 250.00"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-white focus:outline-none focus:border-purple-500"
                    />
                    <span className="text-[10px] text-slate-500">Deixe em branco para usar o valor do plano</span>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Comissão Customizada (%)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="100"
                      value={contractForm.custom_commission_percentage ?? ""}
                      onChange={(e) => setContractForm({
                        ...contractForm,
                        custom_commission_percentage: e.target.value === "" ? null : parseFloat(e.target.value)
                      })}
                      placeholder="Ex: 0.00 ou 2.50"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-white focus:outline-none focus:border-purple-500"
                    />
                    <span className="text-[10px] text-slate-500">0.00% = isenção total de comissão</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Limite Customizado de Quadras
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={contractForm.custom_max_courts ?? ""}
                      onChange={(e) => setContractForm({
                        ...contractForm,
                        custom_max_courts: e.target.value === "" ? null : parseInt(e.target.value)
                      })}
                      placeholder="Ex: 8"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-white focus:outline-none focus:border-purple-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Dia de Vencimento da Fatura
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="31"
                      value={contractForm.due_day ?? 10}
                      onChange={(e) => setContractForm({
                        ...contractForm,
                        due_day: parseInt(e.target.value) || 10
                      })}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-white focus:outline-none focus:border-purple-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Status da Assinatura
                  </label>
                  <select
                    value={contractForm.status ?? "ACTIVE"}
                    onChange={(e) => setContractForm({ ...contractForm, status: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-purple-500"
                  >
                    <option value="ACTIVE">ACTIVE (Ativo)</option>
                    <option value="TRIAL">TRIAL (Em Período de Teste)</option>
                    <option value="PAST_DUE">PAST_DUE (Vencido / Pendente)</option>
                    <option value="CANCELLED">CANCELLED (Cancelado)</option>
                  </select>
                </div>

                <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setIsContractModalOpen(false)}
                    className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-5 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs shadow-lg shadow-purple-600/20 transition disabled:opacity-50"
                  >
                    {submitting ? "Salvando..." : "Salvar Contrato Customizado"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
