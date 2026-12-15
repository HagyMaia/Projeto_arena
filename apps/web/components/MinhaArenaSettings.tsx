"use client";

import React, { useEffect, useState, useRef } from "react";
import {
  Building,
  Image as ImageIcon,
  Layers,
  Clock,
  DollarSign,
  ShieldCheck,
  MapPin,
  CreditCard,
  Users,
  Award,
  CheckCircle2,
  AlertCircle,
  Upload,
  Trash2,
  Edit2,
  Plus,
  Save,
  ExternalLink,
  RefreshCw,
  X,
  ChevronDown,
  ChevronUp,
  Check,
  AlertTriangle,
  Info,
  Copy
} from "lucide-react";
import {
  api,
  CurrentManagerVenue,
  OperatingHourItem,
  CourtDetail,
  ManagerSubscription,
  ManagerEmployee,
  PublicationChecklist,
  ManagerPaymentAccount
} from "@/lib/api";
import { formatCurrency, translateSportType, translateSurface, translateStatus } from "@/lib/utils";

const DAYS_OF_WEEK = [
  "Domingo",
  "Segunda-feira",
  "Terça-feira",
  "Quarta-feira",
  "Quinta-feira",
  "Sexta-feira",
  "Sábado"
];

const SPORT_OPTIONS = [
  { value: "BEACH_TENNIS", label: "Beach Tennis" },
  { value: "FOOTBALL", label: "Futebol Society" },
  { value: "FUTSAL", label: "Futsal" },
  { value: "TENNIS", label: "Tênis" },
  { value: "VOLLEYBALL", label: "Vôlei de Praia" },
  { value: "PADEL", label: "Padel" },
  { value: "BASKETBALL", label: "Basquete" },
  { value: "PICKLEBALL", label: "Pickleball" }
];

const SURFACE_OPTIONS = [
  { value: "SAND", label: "Areia" },
  { value: "SYNTHETIC_GRASS", label: "Grama Sintética" },
  { value: "PARQUET_WOOD", label: "Madeira / Taco" },
  { value: "VINYL", label: "Piso Asfáltico / Resina" },
  { value: "CONCRETE", label: "Concreto / Cimento" }
];

const COMMON_AMENITIES = [
  "Estacionamento gratuito",
  "Vestiários com chuveiro",
  "Bar & Restaurante",
  "Churrasqueira",
  "Wi-Fi gratuito",
  "Arquibancada",
  "Iluminação LED noturna",
  "Aluguel de raquetes e bolas",
  "Área kids",
  "Acessibilidade PCD"
];

type SettingsTab =
  | "general"
  | "visual"
  | "courts"
  | "hours"
  | "pricing"
  | "rules"
  | "contact"
  | "payments"
  | "employees"
  | "plan";

export default function MinhaArenaSettings() {
  const [activeTab, setActiveTab] = useState<SettingsTab>("general");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Arena & Checklist State
  const [venue, setVenue] = useState<CurrentManagerVenue | null>(null);
  const [checklist, setChecklist] = useState<PublicationChecklist | null>(null);
  const [checklistExpanded, setChecklistExpanded] = useState(false);
  const [togglingPublish, setTogglingPublish] = useState(false);

  // Tabs Data State
  const [operatingHours, setOperatingHours] = useState<OperatingHourItem[]>([]);
  const [courts, setCourts] = useState<CourtDetail[]>([]);
  const [subscription, setSubscription] = useState<ManagerSubscription | null>(null);
  const [employees, setEmployees] = useState<ManagerEmployee[]>([]);
  const [paymentAccount, setPaymentAccount] = useState<ManagerPaymentAccount | null>(null);

  // Forms State
  const [generalForm, setGeneralForm] = useState({
    name: "",
    description: "",
    phone: "",
    amenities: [] as string[],
    cancellation_rules: ""
  });

  const [contactForm, setContactForm] = useState({
    address_street: "",
    address_number: "",
    address_complement: "",
    neighborhood: "",
    city: "",
    state: "",
    postal_code: "",
    phone: ""
  });

  // Modal State for Court
  const [isCourtModalOpen, setIsCourtModalOpen] = useState(false);
  const [editingCourt, setEditingCourt] = useState<CourtDetail | null>(null);
  const [courtFormData, setCourtFormData] = useState({
    name: "",
    sport_type: "BEACH_TENNIS",
    surface: "SAND",
    is_indoor: false,
    dimensions: "",
    capacity: 4,
    description: "",
    rules: "",
    default_hourly_rate: 80,
    discount_percentage: 0,
    promo_badge: "",
    promo_subtext: "",
    is_active: true
  });

  // Modal State for Employee
  const [isEmployeeModalOpen, setIsEmployeeModalOpen] = useState(false);
  const [employeeFormData, setEmployeeFormData] = useState({
    email: "",
    full_name: "",
    phone: "",
    role: "EMPLOYEE"
  });

  // Upload Refs
  const logoInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const [uploadingImage, setUploadingImage] = useState<string | null>(null);

  const showNotification = (type: "success" | "error", text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 6000);
  };

  const loadAllData = async () => {
    setLoading(true);
    try {
      const [vData, chData, ohData, cData, sData, eData, pData] = await Promise.all([
        api.getCurrentManagerVenue().catch(() => null),
        api.getPublicationChecklist().catch(() => null),
        api.getCurrentOperatingHours().catch(() => []),
        api.getCurrentCourts().catch(() => []),
        api.getCurrentSubscription().catch(() => null),
        api.getCurrentEmployees().catch(() => []),
        api.getManagerPaymentAccount().catch(() => null)
      ]);

      if (vData) {
        setVenue(vData);
        const amenList = vData.amenities ? vData.amenities.split(",").map((s) => s.trim()).filter(Boolean) : [];
        setGeneralForm({
          name: vData.name || "",
          description: vData.description || "",
          phone: vData.phone || "",
          amenities: amenList,
          cancellation_rules: vData.cancellation_rules || ""
        });

        setContactForm({
          address_street: vData.address_street || "",
          address_number: vData.address_number || "",
          address_complement: vData.address_complement || "",
          neighborhood: vData.neighborhood || "",
          city: vData.city || "",
          state: vData.state || "",
          postal_code: vData.postal_code || "",
          phone: vData.phone || ""
        });
      }

      if (chData) setChecklist(chData);
      if (ohData) setOperatingHours(ohData);
      if (cData) setCourts(cData);
      if (sData) setSubscription(sData);
      if (eData) setEmployees(eData);
      if (pData) setPaymentAccount(pData);
    } catch (err: any) {
      showNotification("error", err?.message || "Erro ao carregar dados da arena.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAllData();
  }, []);

  // Save General Info
  const handleSaveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.updateCurrentManagerVenue({
        name: generalForm.name,
        description: generalForm.description,
        amenities: generalForm.amenities.join(", "),
        cancellation_rules: generalForm.cancellation_rules
      });
      showNotification("success", "Dados gerais da arena atualizados com sucesso!");
      loadAllData();
    } catch (err: any) {
      showNotification("error", err?.message || "Falha ao salvar dados gerais.");
    } finally {
      setSaving(false);
    }
  };

  // Save Contact & Location
  const handleSaveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.updateCurrentManagerVenue({
        ...contactForm
      });
      showNotification("success", "Endereço e dados de contato atualizados com sucesso!");
      loadAllData();
    } catch (err: any) {
      showNotification("error", err?.message || "Falha ao salvar endereço e contato.");
    } finally {
      setSaving(false);
    }
  };

  // Save Cancellation Rules
  const handleSaveRules = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.updateCurrentManagerVenue({
        cancellation_rules: generalForm.cancellation_rules
      });
      showNotification("success", "Regras e política de cancelamento salvas com sucesso!");
      loadAllData();
    } catch (err: any) {
      showNotification("error", err?.message || "Falha ao salvar regras.");
    } finally {
      setSaving(false);
    }
  };

  // Save Operating Hours
  const handleSaveHours = async () => {
    setSaving(true);
    try {
      await api.updateCurrentOperatingHours(operatingHours);
      showNotification("success", "Horários de funcionamento semanais atualizados!");
      loadAllData();
    } catch (err: any) {
      showNotification("error", err?.message || "Falha ao salvar horários.");
    } finally {
      setSaving(false);
    }
  };

  const copyHoursToAll = (sourceDayIndex: number) => {
    const source = operatingHours.find((h) => h.day_of_week === sourceDayIndex);
    if (!source) return;
    const updated = operatingHours.map((h) => ({
      ...h,
      open_time: source.open_time,
      close_time: source.close_time,
      is_closed: source.is_closed
    }));
    setOperatingHours(updated);
    showNotification("success", `Horários de ${DAYS_OF_WEEK[sourceDayIndex]} replicados para todos os dias.`);
  };

  // Court Handlers
  const handleOpenCourtModal = (court?: CourtDetail) => {
    if (court) {
      setEditingCourt(court);
      setCourtFormData({
        name: court.name,
        sport_type: court.sport_type,
        surface: court.surface,
        is_indoor: court.is_indoor,
        dimensions: court.dimensions || "",
        capacity: court.capacity || 4,
        description: court.description || "",
        rules: court.rules || "",
        default_hourly_rate: court.default_hourly_rate,
        discount_percentage: court.discount_percentage || 0,
        promo_badge: court.promo_badge || "",
        promo_subtext: court.promo_subtext || "",
        is_active: court.is_active
      });
    } else {
      setEditingCourt(null);
      setCourtFormData({
        name: `Quadra 0${courts.length + 1}`,
        sport_type: "BEACH_TENNIS",
        surface: "SAND",
        is_indoor: false,
        dimensions: "16m x 8m",
        capacity: 4,
        description: "",
        rules: "Uso obrigatório de traje esportivo.",
        default_hourly_rate: 90,
        discount_percentage: 0,
        promo_badge: "",
        promo_subtext: "",
        is_active: true
      });
    }
    setIsCourtModalOpen(true);
  };

  const handleSaveCourt = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingCourt) {
        await api.updateCurrentCourt(editingCourt.id, courtFormData);
        showNotification("success", `Quadra "${courtFormData.name}" atualizada com sucesso!`);
      } else {
        await api.createCurrentCourt(courtFormData);
        showNotification("success", `Nova quadra "${courtFormData.name}" adicionada com sucesso!`);
      }
      setIsCourtModalOpen(false);
      loadAllData();
    } catch (err: any) {
      showNotification("error", err?.message || "Falha ao salvar quadra.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCourt = async (courtId: string, courtName: string) => {
    if (!confirm(`Deseja realmente remover a quadra "${courtName}"? Se houver reservas registradas, ela será desativada para proteger o histórico.`)) {
      return;
    }
    try {
      const res = await api.deleteCurrentCourt(courtId);
      showNotification("success", res.message);
      loadAllData();
    } catch (err: any) {
      showNotification("error", err?.message || "Erro ao remover quadra.");
    }
  };

  // Employee Handlers
  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.addCurrentEmployee(employeeFormData);
      showNotification("success", `Colaborador "${employeeFormData.full_name}" adicionado com sucesso!`);
      setIsEmployeeModalOpen(false);
      setEmployeeFormData({ email: "", full_name: "", phone: "", role: "EMPLOYEE" });
      loadAllData();
    } catch (err: any) {
      showNotification("error", err?.message || "Falha ao adicionar colaborador.");
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveEmployee = async (userId: string, name: string) => {
    if (!confirm(`Remover acesso do colaborador "${name}"?`)) return;
    try {
      const res = await api.removeCurrentEmployee(userId);
      showNotification("success", res.message);
      loadAllData();
    } catch (err: any) {
      showNotification("error", err?.message || "Erro ao remover colaborador.");
    }
  };

  // Image Upload Handlers
  const handleImageUpload = async (file: File, type: "LOGO" | "COVER") => {
    if (!venue) return;
    setUploadingImage(type);
    try {
      const res = await api.uploadMediaAsset(file, type, venue.id);
      showNotification("success", `Upload da imagem realizado com sucesso! Otimizado em WebP.`);
      loadAllData();
    } catch (err: any) {
      showNotification("error", err?.message || "Falha no upload da imagem.");
    } finally {
      setUploadingImage(null);
    }
  };

  // Publish / Unpublish Toggle
  const handleTogglePublish = async () => {
    setTogglingPublish(true);
    try {
      const res = await api.togglePublication();
      showNotification("success", res.message);
      loadAllData();
    } catch (err: any) {
      showNotification("error", err?.message || "Não foi possível alterar status de publicação.");
    } finally {
      setTogglingPublish(false);
    }
  };

  // Payment Account Handlers
  const [copiedAuthUrl, setCopiedAuthUrl] = useState(false);
  const [disconnectingPayment, setDisconnectingPayment] = useState(false);

  const handleCopyAuthUrl = async () => {
    let url = paymentAccount?.auth_url;
    if (!url && venue) {
      try {
        const acc = await api.getManagerPaymentAccount(venue.id);
        url = acc?.auth_url;
      } catch (e) {}
    }
    if (url) {
      navigator.clipboard.writeText(url);
      setCopiedAuthUrl(true);
      showNotification("success", "Link copiado! Abra em uma janela anônima para autorizar com a conta de teste.");
      setTimeout(() => setCopiedAuthUrl(false), 4000);
    } else {
      showNotification("error", "URL de autorização do Mercado Pago não disponível.");
    }
  };

  const handleConnectMercadoPago = async () => {
    if (!venue) return;
    if (paymentAccount?.auth_url) {
      window.location.href = paymentAccount.auth_url;
      return;
    }
    try {
      const acc = await api.getManagerPaymentAccount(venue.id);
      if (acc?.auth_url) {
        window.location.href = acc.auth_url;
      } else {
        showNotification("error", "URL de autorização do Mercado Pago não disponível.");
      }
    } catch (err: any) {
      showNotification("error", err?.message || "Erro ao iniciar OAuth do Mercado Pago.");
    }
  };

  const handleDisconnectMercadoPago = async () => {
    if (!venue) return;
    const confirmed = window.confirm(
      "Tem certeza que deseja desconectar a conta do Mercado Pago? Pagamentos online para novas reservas serão suspensos até que uma conta seja reconectada."
    );
    if (!confirmed) return;

    try {
      setDisconnectingPayment(true);
      const res = await api.disconnectManagerPaymentAccount(venue.id);
      showNotification("success", res.message || "Conta do Mercado Pago desconectada com sucesso.");
      loadAllData();
    } catch (err: any) {
      showNotification("error", err?.message || "Erro ao desconectar conta do Mercado Pago.");
    } finally {
      setDisconnectingPayment(false);
    }
  };

  if (loading && !venue) {
    return (
      <div className="py-20 flex flex-col items-center justify-center text-slate-400 gap-3">
        <RefreshCw className="w-8 h-8 animate-spin text-emerald-500" />
        <p className="text-sm font-bold">Carregando configurações da arena...</p>
      </div>
    );
  }

  const completedChecklistCount = checklist?.items.filter((i) => i.completed).length || 0;
  const totalChecklistCount = checklist?.items.length || 9;
  const checklistPercentage = Math.round((completedChecklistCount / totalChecklistCount) * 100);

  return (
    <div className="space-y-6">
      {/* Feedback Toast */}
      {feedback && (
        <div
          className={`p-4 rounded-2xl flex items-center justify-between text-xs font-bold transition shadow-lg ${
            feedback.type === "success"
              ? "bg-emerald-950/80 text-emerald-200 border border-emerald-800"
              : "bg-rose-950/80 text-rose-200 border border-rose-800"
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-400" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button onClick={() => setFeedback(null)} className="p-1 hover:opacity-75">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Arena Overview Header & Publication Status */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl relative overflow-hidden">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="flex items-center gap-4">
            <div className="relative w-16 h-16 rounded-2xl overflow-hidden bg-slate-800 border border-slate-700 flex items-center justify-center shrink-0">
              {venue?.logo_url ? (
                <img src={venue.logo_url} alt={venue.name} className="w-full h-full object-cover" />
              ) : (
                <Building className="w-8 h-8 text-slate-500" />
              )}
            </div>

            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-xl md:text-2xl font-black text-white">{venue?.name || "Minha Arena"}</h1>
                <span
                  className={`text-[10px] font-black px-2.5 py-1 rounded-full uppercase tracking-wider ${
                    venue?.is_published
                      ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40"
                      : "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                  }`}
                >
                  {venue?.is_published ? "● Publicada no Marketplace" : "● Modo Rascunho (DRAFT)"}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-slate-500" />
                {venue?.city ? `${venue.city}, ${venue.state}` : "Endereço não configurado"} • {courts.length} quadras cadastradas
              </p>
            </div>
          </div>

          {/* Action Buttons: Preview & Publish */}
          <div className="flex flex-wrap items-center gap-3">
            {venue?.slug && (
              <a
                href={`/schedule?venue=${venue.slug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold transition flex items-center gap-2"
                title="Visualizar a página pública da arena no marketplace"
              >
                <ExternalLink className="w-4 h-4 text-emerald-400" />
                <span>Visualizar minha arena</span>
              </a>
            )}

            <button
              onClick={handleTogglePublish}
              disabled={togglingPublish}
              className={`px-5 py-2.5 rounded-xl font-bold text-xs transition flex items-center gap-2 shadow-lg disabled:opacity-50 ${
                venue?.is_published
                  ? "bg-amber-600/90 hover:bg-amber-600 text-white shadow-amber-600/20"
                  : "bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-600/20"
              }`}
            >
              {togglingPublish ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : venue?.is_published ? (
                <AlertTriangle className="w-4 h-4" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              <span>{venue?.is_published ? "Pausar Publicação" : "Publicar Arena"}</span>
            </button>
          </div>
        </div>

        {/* Publication Checklist Banner */}
        <div className="mt-6 pt-5 border-t border-slate-800">
          <div className="flex items-center justify-between cursor-pointer" onClick={() => setChecklistExpanded(!checklistExpanded)}>
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 font-black text-xs">
                {completedChecklistCount}/{totalChecklistCount}
              </div>
              <div>
                <p className="text-xs font-bold text-white flex items-center gap-2">
                  <span>Checklist de Publicação</span>
                  <span className="text-[10px] text-slate-400 font-normal">({checklistPercentage}% concluído)</span>
                </p>
                <p className="text-[11px] text-slate-400">
                  {checklist?.is_ready
                    ? "Sua arena cumpre todos os requisitos operacionais para receber reservas!"
                    : "Complete os requisitos essenciais para disponibilizar reservas online."}
                </p>
              </div>
            </div>

            <button className="text-slate-400 hover:text-white p-1 transition">
              {checklistExpanded ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
            </button>
          </div>

          {/* Progress Bar */}
          <div className="w-full bg-slate-800 h-1.5 rounded-full mt-3 overflow-hidden">
            <div
              className={`h-full transition-all duration-500 ${
                checklist?.is_ready ? "bg-emerald-500" : "bg-gradient-to-r from-amber-500 to-emerald-500"
              }`}
              style={{ width: `${checklistPercentage}%` }}
            />
          </div>

          {/* Checklist Details (Accordion) */}
          {checklistExpanded && checklist && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-4 pt-4 border-t border-slate-800/60 animate-in fade-in">
              {checklist.items.map((item) => (
                <div
                  key={item.id}
                  onClick={() => {
                    setActiveTab(item.action_tab as SettingsTab);
                  }}
                  className={`p-3 rounded-xl border transition cursor-pointer flex items-start gap-2.5 ${
                    item.completed
                      ? "bg-slate-800/40 border-slate-800 hover:border-slate-700"
                      : "bg-amber-950/20 border-amber-800/40 hover:border-amber-600/60"
                  }`}
                >
                  <div className="mt-0.5 shrink-0">
                    {item.completed ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-amber-400" />
                    )}
                  </div>
                  <div>
                    <p className={`text-xs font-bold ${item.completed ? "text-slate-300" : "text-amber-200"}`}>
                      {item.title}
                    </p>
                    <p className="text-[10px] text-slate-500 mt-0.5">{item.description}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 10 Organized Settings Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-2 border-b border-slate-800 text-xs font-bold scrollbar-none">
        <button
          onClick={() => setActiveTab("general")}
          className={`px-3.5 py-2.5 rounded-xl transition flex items-center gap-1.5 shrink-0 ${
            activeTab === "general"
              ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40"
              : "text-slate-400 hover:text-white hover:bg-slate-800/50"
          }`}
        >
          <Building className="w-3.5 h-3.5" />
          <span>1. Dados gerais</span>
        </button>

        <button
          onClick={() => setActiveTab("visual")}
          className={`px-3.5 py-2.5 rounded-xl transition flex items-center gap-1.5 shrink-0 ${
            activeTab === "visual"
              ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40"
              : "text-slate-400 hover:text-white hover:bg-slate-800/50"
          }`}
        >
          <ImageIcon className="w-3.5 h-3.5" />
          <span>2. Identidade visual</span>
        </button>

        <button
          onClick={() => setActiveTab("courts")}
          className={`px-3.5 py-2.5 rounded-xl transition flex items-center gap-1.5 shrink-0 ${
            activeTab === "courts"
              ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40"
              : "text-slate-400 hover:text-white hover:bg-slate-800/50"
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>3. Quadras ({courts.length})</span>
        </button>

        <button
          onClick={() => setActiveTab("hours")}
          className={`px-3.5 py-2.5 rounded-xl transition flex items-center gap-1.5 shrink-0 ${
            activeTab === "hours"
              ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40"
              : "text-slate-400 hover:text-white hover:bg-slate-800/50"
          }`}
        >
          <Clock className="w-3.5 h-3.5" />
          <span>4. Horários</span>
        </button>

        <button
          onClick={() => setActiveTab("pricing")}
          className={`px-3.5 py-2.5 rounded-xl transition flex items-center gap-1.5 shrink-0 ${
            activeTab === "pricing"
              ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40"
              : "text-slate-400 hover:text-white hover:bg-slate-800/50"
          }`}
        >
          <DollarSign className="w-3.5 h-3.5" />
          <span>5. Preços & Promoções</span>
        </button>

        <button
          onClick={() => setActiveTab("rules")}
          className={`px-3.5 py-2.5 rounded-xl transition flex items-center gap-1.5 shrink-0 ${
            activeTab === "rules"
              ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40"
              : "text-slate-400 hover:text-white hover:bg-slate-800/50"
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>6. Regras de agendamento</span>
        </button>

        <button
          onClick={() => setActiveTab("contact")}
          className={`px-3.5 py-2.5 rounded-xl transition flex items-center gap-1.5 shrink-0 ${
            activeTab === "contact"
              ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40"
              : "text-slate-400 hover:text-white hover:bg-slate-800/50"
          }`}
        >
          <MapPin className="w-3.5 h-3.5" />
          <span>7. Contato & Localização</span>
        </button>

        <button
          onClick={() => setActiveTab("payments")}
          className={`px-3.5 py-2.5 rounded-xl transition flex items-center gap-1.5 shrink-0 ${
            activeTab === "payments"
              ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40"
              : "text-slate-400 hover:text-white hover:bg-slate-800/50"
          }`}
        >
          <CreditCard className="w-3.5 h-3.5" />
          <span>8. Pagamentos</span>
        </button>

        <button
          onClick={() => setActiveTab("employees")}
          className={`px-3.5 py-2.5 rounded-xl transition flex items-center gap-1.5 shrink-0 ${
            activeTab === "employees"
              ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40"
              : "text-slate-400 hover:text-white hover:bg-slate-800/50"
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>9. Funcionários ({employees.length})</span>
        </button>

        <button
          onClick={() => setActiveTab("plan")}
          className={`px-3.5 py-2.5 rounded-xl transition flex items-center gap-1.5 shrink-0 ${
            activeTab === "plan"
              ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40"
              : "text-slate-400 hover:text-white hover:bg-slate-800/50"
          }`}
        >
          <Award className="w-3.5 h-3.5" />
          <span>10. Plano Contratado</span>
        </button>
      </div>

      {/* TAB 1: DADOS GERAIS */}
      {activeTab === "general" && (
        <form onSubmit={handleSaveGeneral} className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-6">
          <div className="border-b border-slate-800 pb-4">
            <h2 className="text-base font-bold text-white">Dados Gerais do Estabelecimento</h2>
            <p className="text-xs text-slate-400 mt-1">
              Configure as informações básicas que os clientes verão ao buscar sua arena.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1.5">Nome Comercial da Arena *</label>
              <input
                type="text"
                required
                value={generalForm.name}
                onChange={(e) => setGeneralForm({ ...generalForm, name: e.target.value })}
                className="w-full px-4 py-2.5 rounded-xl bg-slate-850 border border-slate-700 text-white text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1.5">Telefone de Contato</label>
              <input
                type="text"
                value={generalForm.phone}
                onChange={(e) => setGeneralForm({ ...generalForm, phone: e.target.value })}
                placeholder="(11) 99999-9999"
                className="w-full px-4 py-2.5 rounded-xl bg-slate-850 border border-slate-700 text-white text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-300 mb-1.5">Descrição Informativa da Arena *</label>
            <textarea
              rows={4}
              required
              value={generalForm.description}
              onChange={(e) => setGeneralForm({ ...generalForm, description: e.target.value })}
              placeholder="Descreva a estrutura da sua arena, comodidades, ambiente familiar, diferenciais..."
              className="w-full px-4 py-2.5 rounded-xl bg-slate-850 border border-slate-700 text-white text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-none"
            />
          </div>

          {/* Amenities / Comodidades */}
          <div>
            <label className="block text-xs font-bold text-slate-300 mb-2">Comodidades & Estrutura Oferecida</label>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5">
              {COMMON_AMENITIES.map((amenity) => {
                const isSelected = generalForm.amenities.includes(amenity);
                return (
                  <button
                    type="button"
                    key={amenity}
                    onClick={() => {
                      if (isSelected) {
                        setGeneralForm({
                          ...generalForm,
                          amenities: generalForm.amenities.filter((a) => a !== amenity)
                        });
                      } else {
                        setGeneralForm({
                          ...generalForm,
                          amenities: [...generalForm.amenities, amenity]
                        });
                      }
                    }}
                    className={`p-2.5 rounded-xl border text-xs font-medium text-left flex items-center justify-between transition ${
                      isSelected
                        ? "bg-emerald-500/10 border-emerald-500 text-emerald-300"
                        : "bg-slate-850 border-slate-800 text-slate-400 hover:border-slate-700"
                    }`}
                  >
                    <span>{amenity}</span>
                    {isSelected && <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end pt-4 border-t border-slate-800">
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-lg shadow-emerald-600/20 transition flex items-center gap-2 disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? "Salvando..." : "Salvar Alterações"}</span>
            </button>
          </div>
        </form>
      )}

      {/* TAB 2: IDENTIDADE VISUAL & IMAGENS */}
      {activeTab === "visual" && (
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-8">
          <div className="border-b border-slate-800 pb-4">
            <h2 className="text-base font-bold text-white">Identidade Visual & Fotos da Arena</h2>
            <p className="text-xs text-slate-400 mt-1">
              Imagens salvas permanentemente no banco Neon PostgreSQL em formato otimizado WebP.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Logo Upload Card */}
            <div className="p-5 rounded-2xl bg-slate-850 border border-slate-800 flex flex-col justify-between">
              <div>
                <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider mb-2">Logo da Arena</h3>
                <p className="text-[11px] text-slate-400 mb-4">
                  Recomendado: formato quadrado (ex: 500x500px). JPG, PNG ou WebP até 5MB.
                </p>

                <div className="w-28 h-28 rounded-2xl border-2 border-dashed border-slate-700 bg-slate-900 overflow-hidden flex items-center justify-center mb-4">
                  {venue?.logo_url ? (
                    <img src={venue.logo_url} alt="Logo" className="w-full h-full object-cover" />
                  ) : (
                    <Building className="w-10 h-10 text-slate-600" />
                  )}
                </div>
              </div>

              <div>
                <input
                  type="file"
                  ref={logoInputRef}
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleImageUpload(file, "LOGO");
                  }}
                />
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  disabled={uploadingImage === "LOGO"}
                  className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs border border-slate-700 transition flex items-center justify-center gap-2"
                >
                  <Upload className="w-4 h-4 text-emerald-400" />
                  <span>{uploadingImage === "LOGO" ? "Otimizando..." : "Carregar Novo Logo"}</span>
                </button>
              </div>
            </div>

            {/* Cover Photo Upload Card */}
            <div className="p-5 rounded-2xl bg-slate-850 border border-slate-800 flex flex-col justify-between">
              <div>
                <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider mb-2">Foto de Capa Principal</h3>
                <p className="text-[11px] text-slate-400 mb-4">
                  Destaque no cabeçalho público. Recomendado: proporção 16:9 (1920x1080px).
                </p>

                <div className="w-full h-28 rounded-2xl border-2 border-dashed border-slate-700 bg-slate-900 overflow-hidden flex items-center justify-center mb-4">
                  {venue?.cover_image_url ? (
                    <img src={venue.cover_image_url} alt="Capa" className="w-full h-full object-cover" />
                  ) : (
                    <ImageIcon className="w-10 h-10 text-slate-600" />
                  )}
                </div>
              </div>

              <div>
                <input
                  type="file"
                  ref={coverInputRef}
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleImageUpload(file, "COVER");
                  }}
                />
                <button
                  type="button"
                  onClick={() => coverInputRef.current?.click()}
                  disabled={uploadingImage === "COVER"}
                  className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs border border-slate-700 transition flex items-center justify-center gap-2"
                >
                  <Upload className="w-4 h-4 text-emerald-400" />
                  <span>{uploadingImage === "COVER" ? "Otimizando..." : "Carregar Foto de Capa"}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: QUADRAS */}
      {activeTab === "courts" && (
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
            <div>
              <h2 className="text-base font-bold text-white">Gestão de Quadras & Espaços</h2>
              <p className="text-xs text-slate-400 mt-1">
                Limite do plano: {courts.length} de {subscription?.max_courts || 2} quadras ativas.
              </p>
            </div>

            <button
              onClick={() => handleOpenCourtModal()}
              disabled={Boolean(subscription && courts.length >= subscription.max_courts)}
              className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-md shadow-emerald-600/20 transition flex items-center gap-2 disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              <span>Adicionar Quadra</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {courts.map((court) => (
              <div
                key={court.id}
                className="bg-slate-850 border border-slate-800 rounded-2xl p-5 hover:border-slate-700 transition flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-sm font-black text-white">{court.name}</span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        court.is_active ? "bg-emerald-500/20 text-emerald-400" : "bg-slate-800 text-slate-400"
                      }`}
                    >
                      {court.is_active ? "Ativa" : "Inativa"}
                    </span>
                  </div>

                  <div className="space-y-1.5 text-xs text-slate-400 mb-4">
                    <p className="flex justify-between">
                      <span>Modalidade:</span>
                      <span className="text-slate-200 font-semibold">{translateSportType(court.sport_type)}</span>
                    </p>
                    <p className="flex justify-between">
                      <span>Piso / Superfície:</span>
                      <span className="text-slate-200 font-semibold">{translateSurface(court.surface)}</span>
                    </p>
                    <p className="flex justify-between">
                      <span>Cobertura:</span>
                      <span className="text-slate-200 font-semibold">{court.is_indoor ? "Coberta" : "Ao ar livre"}</span>
                    </p>
                    <p className="flex justify-between">
                      <span>Tarifa base:</span>
                      <span className="text-emerald-400 font-black">{formatCurrency(court.default_hourly_rate)} /h</span>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-3 border-t border-slate-800">
                  <button
                    onClick={() => handleOpenCourtModal(court)}
                    className="w-1/2 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition flex items-center justify-center gap-1.5"
                  >
                    <Edit2 className="w-3.5 h-3.5 text-slate-400" />
                    <span>Editar</span>
                  </button>
                  <button
                    onClick={() => handleDeleteCourt(court.id, court.name)}
                    className="w-1/2 py-2 rounded-xl bg-rose-950/30 hover:bg-rose-900/50 text-rose-300 text-xs font-bold border border-rose-800/40 transition flex items-center justify-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                    <span>Excluir</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: HORÁRIOS DE FUNCIONAMENTO */}
      {activeTab === "hours" && (
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
            <div>
              <h2 className="text-base font-bold text-white">Horários Semanais de Funcionamento</h2>
              <p className="text-xs text-slate-400 mt-1">
                Configure os períodos de funcionamento para cada dia da semana.
              </p>
            </div>

            <button
              onClick={handleSaveHours}
              disabled={saving}
              className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-md shadow-emerald-600/20 transition flex items-center gap-2 disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? "Salvando..." : "Salvar Horários"}</span>
            </button>
          </div>

          <div className="space-y-3">
            {DAYS_OF_WEEK.map((dayName, idx) => {
              const item = operatingHours.find((h) => h.day_of_week === idx) || {
                day_of_week: idx,
                open_time: "07:00",
                close_time: "23:00",
                is_closed: false
              };

              return (
                <div
                  key={idx}
                  className={`p-4 rounded-2xl border transition flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                    item.is_closed ? "bg-slate-950/40 border-slate-800/60 opacity-60" : "bg-slate-850 border-slate-800"
                  }`}
                >
                  <div className="w-36 font-bold text-xs text-white flex items-center gap-2">
                    <Clock className="w-4 h-4 text-emerald-400" />
                    <span>{dayName}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-slate-400">Abre às:</span>
                      <input
                        type="time"
                        disabled={item.is_closed}
                        value={item.open_time}
                        onChange={(e) => {
                          const updated = [...operatingHours];
                          const foundIdx = updated.findIndex((h) => h.day_of_week === idx);
                          if (foundIdx >= 0) {
                            updated[foundIdx].open_time = e.target.value;
                          } else {
                            updated.push({ ...item, open_time: e.target.value });
                          }
                          setOperatingHours(updated);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white text-xs focus:ring-1 focus:ring-emerald-500"
                      />
                    </div>

                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-slate-400">Fecha às:</span>
                      <input
                        type="time"
                        disabled={item.is_closed}
                        value={item.close_time}
                        onChange={(e) => {
                          const updated = [...operatingHours];
                          const foundIdx = updated.findIndex((h) => h.day_of_week === idx);
                          if (foundIdx >= 0) {
                            updated[foundIdx].close_time = e.target.value;
                          } else {
                            updated.push({ ...item, close_time: e.target.value });
                          }
                          setOperatingHours(updated);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white text-xs focus:ring-1 focus:ring-emerald-500"
                      />
                    </div>

                    <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer ml-2">
                      <input
                        type="checkbox"
                        checked={item.is_closed}
                        onChange={(e) => {
                          const updated = [...operatingHours];
                          const foundIdx = updated.findIndex((h) => h.day_of_week === idx);
                          if (foundIdx >= 0) {
                            updated[foundIdx].is_closed = e.target.checked;
                          } else {
                            updated.push({ ...item, is_closed: e.target.checked });
                          }
                          setOperatingHours(updated);
                        }}
                        className="rounded border-slate-700 text-emerald-500 focus:ring-0"
                      />
                      <span>Fechado</span>
                    </label>
                  </div>

                  <button
                    type="button"
                    onClick={() => copyHoursToAll(idx)}
                    className="text-[11px] text-slate-400 hover:text-emerald-400 underline font-medium"
                  >
                    Copiar para todos
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 5: PREÇOS & PROMOÇÕES */}
      {activeTab === "pricing" && (
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-6">
          <div className="border-b border-slate-800 pb-4">
            <h2 className="text-base font-bold text-white">Preços, Descontos & Promoções</h2>
            <p className="text-xs text-slate-400 mt-1">
              Configure as tarifas horárias de cada quadra e crie selos promocionais atraentes.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {courts.map((court) => (
              <div key={court.id} className="p-5 rounded-2xl bg-slate-850 border border-slate-800 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-white">{court.name}</h3>
                  <span className="text-xs font-bold text-emerald-400">{formatCurrency(court.default_hourly_rate)}/h</span>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block text-slate-400 mb-1">Tarifa Horária (R$)</label>
                    <input
                      type="number"
                      value={court.default_hourly_rate}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value) || 0;
                        setCourts(courts.map((c) => (c.id === court.id ? { ...c, default_hourly_rate: val } : c)));
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-400 mb-1">Desconto (%)</label>
                    <input
                      type="number"
                      value={court.discount_percentage || 0}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value) || 0;
                        setCourts(courts.map((c) => (c.id === court.id ? { ...c, discount_percentage: val } : c)));
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Selo Promocional (Ex: PROMO DA SEMANA)</label>
                  <input
                    type="text"
                    value={court.promo_badge || ""}
                    placeholder="Ex: -20% OFF HOJE"
                    onChange={(e) => {
                      setCourts(courts.map((c) => (c.id === court.id ? { ...c, promo_badge: e.target.value } : c)));
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs"
                  />
                </div>

                <button
                  onClick={async () => {
                    setSaving(true);
                    try {
                      await api.updateCurrentCourt(court.id, {
                        default_hourly_rate: court.default_hourly_rate,
                        discount_percentage: court.discount_percentage,
                        promo_badge: court.promo_badge
                      });
                      showNotification("success", `Tarifas da quadra "${court.name}" atualizadas!`);
                    } catch (err: any) {
                      showNotification("error", err?.message || "Erro ao salvar tarifas.");
                    } finally {
                      setSaving(false);
                    }
                  }}
                  className="w-full py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-emerald-400 font-bold text-xs border border-slate-700 transition"
                >
                  Salvar Preços desta Quadra
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 6: REGRAS DE AGENDAMENTO */}
      {activeTab === "rules" && (
        <form onSubmit={handleSaveRules} className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-6">
          <div className="border-b border-slate-800 pb-4">
            <h2 className="text-base font-bold text-white">Regras de Agendamento & Cancelamento</h2>
            <p className="text-xs text-slate-400 mt-1">
              Políticas claras protegem a receita da arena e evitam cancelamentos abusivos de última hora.
            </p>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-300 mb-1.5">
              Política de Cancelamento e Reembolso *
            </label>
            <textarea
              rows={5}
              required
              value={generalForm.cancellation_rules}
              onChange={(e) => setGeneralForm({ ...generalForm, cancellation_rules: e.target.value })}
              placeholder="Exemplo: Cancelamento gratuito com até 4 horas de antecedência. Em caso de no-show ou cancelamento em cima da hora, não haverá reembolso."
              className="w-full px-4 py-2.5 rounded-xl bg-slate-850 border border-slate-700 text-white text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-none"
            />
          </div>

          <div className="p-4 rounded-2xl bg-slate-850 border border-slate-800 flex items-start gap-3">
            <Info className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            <div className="text-xs text-slate-400 space-y-1">
              <p className="font-bold text-slate-200">Recomendação ArenaGo para Cancelamentos</p>
              <p>
                Sugerimos permitir remarcações automáticas em até 24 horas antes do início da partida. Para reservas de
                mensalistas, estabeleça cláusulas fixas no início de cada mês.
              </p>
            </div>
          </div>

          <div className="flex justify-end pt-4 border-t border-slate-800">
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-lg shadow-emerald-600/20 transition flex items-center gap-2 disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? "Salvando..." : "Salvar Política de Cancelamento"}</span>
            </button>
          </div>
        </form>
      )}

      {/* TAB 7: CONTATO & LOCALIZAÇÃO */}
      {activeTab === "contact" && (
        <form onSubmit={handleSaveContact} className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-6">
          <div className="border-b border-slate-800 pb-4">
            <h2 className="text-base font-bold text-white">Endereço & Canais de Atendimento</h2>
            <p className="text-xs text-slate-400 mt-1">
              Informações geográficas e contatos essenciais para que os clientes cheguem até o local.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-300 mb-1.5">Logradouro / Rua *</label>
              <input
                type="text"
                required
                value={contactForm.address_street}
                onChange={(e) => setContactForm({ ...contactForm, address_street: e.target.value })}
                placeholder="Rua das Palmeiras"
                className="w-full px-4 py-2.5 rounded-xl bg-slate-850 border border-slate-700 text-white text-xs focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1.5">Número *</label>
              <input
                type="text"
                required
                value={contactForm.address_number}
                onChange={(e) => setContactForm({ ...contactForm, address_number: e.target.value })}
                placeholder="1000"
                className="w-full px-4 py-2.5 rounded-xl bg-slate-850 border border-slate-700 text-white text-xs focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1.5">Complemento</label>
              <input
                type="text"
                value={contactForm.address_complement}
                onChange={(e) => setContactForm({ ...contactForm, address_complement: e.target.value })}
                placeholder="Galpão 2, Bloco B"
                className="w-full px-4 py-2.5 rounded-xl bg-slate-850 border border-slate-700 text-white text-xs focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1.5">Bairro *</label>
              <input
                type="text"
                required
                value={contactForm.neighborhood}
                onChange={(e) => setContactForm({ ...contactForm, neighborhood: e.target.value })}
                placeholder="Jardins"
                className="w-full px-4 py-2.5 rounded-xl bg-slate-850 border border-slate-700 text-white text-xs focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1.5">CEP *</label>
              <input
                type="text"
                required
                value={contactForm.postal_code}
                onChange={(e) => setContactForm({ ...contactForm, postal_code: e.target.value })}
                placeholder="01400-000"
                className="w-full px-4 py-2.5 rounded-xl bg-slate-850 border border-slate-700 text-white text-xs focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1.5">Cidade *</label>
              <input
                type="text"
                required
                value={contactForm.city}
                onChange={(e) => setContactForm({ ...contactForm, city: e.target.value })}
                placeholder="São Paulo"
                className="w-full px-4 py-2.5 rounded-xl bg-slate-850 border border-slate-700 text-white text-xs focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1.5">Estado (UF) *</label>
              <input
                type="text"
                required
                value={contactForm.state}
                onChange={(e) => setContactForm({ ...contactForm, state: e.target.value })}
                placeholder="SP"
                className="w-full px-4 py-2.5 rounded-xl bg-slate-850 border border-slate-700 text-white text-xs focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <div className="flex justify-end pt-4 border-t border-slate-800">
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-lg shadow-emerald-600/20 transition flex items-center gap-2 disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? "Salvando..." : "Salvar Endereço & Contato"}</span>
            </button>
          </div>
        </form>
      )}

      {/* TAB 8: PAGAMENTOS & INTEGRAÇÕES */}
      {activeTab === "payments" && (
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-6">
          <div className="border-b border-slate-800 pb-4">
            <h2 className="text-base font-bold text-white">Pagamentos & Integrações Financeiras</h2>
            <p className="text-xs text-slate-400 mt-1">
              Habilite recebimentos automatizados via PIX e cartão direto na sua conta do Mercado Pago.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Mercado Pago OAuth Status */}
            <div className="p-5 rounded-2xl bg-slate-850 border border-slate-800 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CreditCard className="w-5 h-5 text-sky-400" />
                  <h3 className="text-sm font-bold text-white">Mercado Pago Connect</h3>
                </div>
                <span
                  className={`text-[10px] font-black px-2.5 py-0.5 rounded-full ${
                    paymentAccount?.connected
                      ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40"
                      : "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                  }`}
                >
                  {paymentAccount?.connected ? "● Conectado & Operante" : "● Não Conectado"}
                </span>
              </div>

              <p className="text-xs text-slate-400">
                {paymentAccount?.connected
                  ? `Conta vinculada: ${paymentAccount.account_email || "Mercado Pago"}. Split automático de tarifas ativo.`
                  : "Conecte sua conta do Mercado Pago para receber pagamentos online instantâneos via PIX e Cartão."}
              </p>

              {paymentAccount?.connected ? (
                <div className="space-y-3">
                  <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-300 space-y-1">
                    <p>
                      <span className="text-slate-500">Titular:</span> {paymentAccount.account_name || "Arena Parceira"}
                    </p>
                    <p>
                      <span className="text-slate-500">Modo:</span> {paymentAccount.live_mode ? "Produção (Live)" : "Sandbox"}
                    </p>
                    <p>
                      <span className="text-slate-500">Recebimento Direto:</span> 100% repassado à arena
                    </p>
                  </div>

                  {paymentAccount.live_mode && paymentAccount.sandbox_mode && (
                    <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 text-xs text-amber-300 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <strong className="text-amber-200">Aviso de Modo (Live em Sandbox):</strong>
                        <p className="text-[11px] leading-relaxed text-slate-400">
                          Esta conta está em <strong>PRODUÇÃO (LIVE)</strong>, mas o sistema está operando em modo Sandbox. Cobranças financeiras reais estão bloqueadas. Para simular transações, desconecte e autorize uma conta Vendedor de teste criada no Mercado Pago Developers.
                        </p>
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleDisconnectMercadoPago}
                    disabled={disconnectingPayment}
                    className="w-full py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 font-bold text-xs border border-red-500/20 transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{disconnectingPayment ? "Desconectando..." : "Desconectar Mercado Pago"}</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <button
                      type="button"
                      onClick={handleConnectMercadoPago}
                      className="flex-1 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs shadow-md shadow-sky-600/20 transition flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <CreditCard className="w-4 h-4" />
                      <span>Conectar Mercado Pago</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyAuthUrl}
                      className="py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs border border-slate-700 transition flex items-center justify-center gap-1.5 cursor-pointer"
                      title="Copiar link para abrir em aba anônima (ideal para Contas de Teste)"
                    >
                      <Copy className="w-3.5 h-3.5 text-sky-400" />
                      <span>{copiedAuthUrl ? "Copiado!" : "Copiar Link (Aba Anônima)"}</span>
                    </button>
                  </div>

                  {paymentAccount?.sandbox_mode && (
                    <div className="bg-sky-500/10 border border-sky-500/20 rounded-xl p-3 text-xs text-sky-300 space-y-1">
                      <div className="flex items-center gap-1.5 font-bold text-sky-200">
                        <Info className="w-3.5 h-3.5 text-sky-400" />
                        <span>Ambiente de Testes (Sandbox Ativo)</span>
                      </div>
                      <p className="text-[11px] leading-relaxed text-slate-400">
                        Para vincular a <strong>Conta de Teste (Vendedor)</strong>, copie o link acima e abra-o em uma <strong>janela anônima</strong>. Isso evita que sua conta pessoal do Mercado Pago seja vinculada automaticamente.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* In-Person Payment Status */}
            <div className="p-5 rounded-2xl bg-slate-850 border border-slate-800 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <DollarSign className="w-5 h-5 text-emerald-400" />
                  <h3 className="text-sm font-bold text-white">Recebimento Presencial (Balcão)</h3>
                </div>
                <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/40">
                  ● Habilitado por Padrão
                </span>
              </div>

              <p className="text-xs text-slate-400">
                Sua arena está sempre autorizada a realizar cobranças presenciais (dinheiro, máquina de cartão própria ou
                chave PIX do estabelecimento) diretamente pelo painel operacional de reservas.
              </p>

              <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-300">
                <p className="text-emerald-400 font-bold mb-0.5">Autonomia Completa</p>
                <p className="text-[11px] text-slate-400">
                  A ausência de pagamentos digitais não impede a abertura da arena nem a marcação de horários de mensalistas.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 9: FUNCIONÁRIOS & PERMISSÕES */}
      {activeTab === "employees" && (
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
            <div>
              <h2 className="text-base font-bold text-white">Equipe & Controle de Permissões</h2>
              <p className="text-xs text-slate-400 mt-1">
                Adicione operadores para registrar reservas e pagamentos presenciais.
              </p>
            </div>

            <button
              onClick={() => setIsEmployeeModalOpen(true)}
              className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-md shadow-emerald-600/20 transition flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              <span>Adicionar Colaborador</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {employees.map((emp) => (
              <div
                key={emp.id}
                className="p-4 rounded-2xl bg-slate-850 border border-slate-800 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm font-bold text-white">{emp.full_name}</span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        emp.role === "MANAGER" ? "bg-purple-500/20 text-purple-300" : "bg-emerald-500/20 text-emerald-300"
                      }`}
                    >
                      {emp.role === "MANAGER" ? "Gestor" : "Operador"}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400">{emp.email}</p>
                  {emp.phone && <p className="text-xs text-slate-500 mt-0.5">{emp.phone}</p>}
                </div>

                <div className="pt-3 mt-4 border-t border-slate-800 flex justify-end">
                  <button
                    onClick={() => handleRemoveEmployee(emp.user_id, emp.full_name)}
                    className="text-xs text-rose-400 hover:text-rose-300 flex items-center gap-1 font-semibold"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Desvincular</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 10: PLANO CONTRATADO */}
      {activeTab === "plan" && (
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-6">
          <div className="border-b border-slate-800 pb-4">
            <h2 className="text-base font-bold text-white">Assinatura Comercial & Limites SaaS</h2>
            <p className="text-xs text-slate-400 mt-1">
              Condições contratuais negociadas e autorizadas pelo Admin Master.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="p-5 rounded-2xl bg-emerald-950/20 border border-emerald-800/40 space-y-2">
              <span className="text-[10px] uppercase tracking-wider font-black text-emerald-400">Plano Atual</span>
              <p className="text-2xl font-black text-white">{subscription?.name || "Plano Start"}</p>
              <p className="text-xs text-emerald-300">
                {subscription?.status === "TRIAL" ? "Período Gratuito de Avaliação" : "Assinatura Comercial Ativa"}
              </p>
            </div>

            <div className="p-5 rounded-2xl bg-slate-850 border border-slate-800 space-y-2">
              <span className="text-[10px] uppercase tracking-wider font-black text-slate-400">Capacidade de Quadras</span>
              <p className="text-2xl font-black text-white">
                {courts.length} / {subscription?.max_courts || 2}
              </p>
              <p className="text-xs text-slate-400">
                {subscription && courts.length < subscription.max_courts
                  ? `Você ainda pode cadastrar mais ${subscription.max_courts - courts.length} quadras.`
                  : "Limite máximo de quadras atingido para este plano."}
              </p>
            </div>

            <div className="p-5 rounded-2xl bg-slate-850 border border-slate-800 space-y-2">
              <span className="text-[10px] uppercase tracking-wider font-black text-slate-400">Comissão de Plataforma</span>
              <p className="text-2xl font-black text-white">
                {subscription?.commission_percentage ? `${subscription.commission_percentage}%` : "0% (Isento)"}
              </p>
              <p className="text-xs text-slate-400">Valor mensal: {formatCurrency(subscription?.monthly_price)}</p>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CRIAR OU EDITAR QUADRA */}
      {isCourtModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveCourt}
            className="bg-slate-900 border border-slate-800 rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-bold text-white">
                {editingCourt ? `Editar ${editingCourt.name}` : "Cadastrar Nova Quadra"}
              </h3>
              <button
                type="button"
                onClick={() => setIsCourtModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-300 font-bold mb-1">Nome da Quadra *</label>
                <input
                  type="text"
                  required
                  value={courtFormData.name}
                  onChange={(e) => setCourtFormData({ ...courtFormData, name: e.target.value })}
                  placeholder="Ex: Quadra 01 - Areia Central"
                  className="w-full px-3 py-2 rounded-xl bg-slate-850 border border-slate-700 text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Modalidade Esportiva *</label>
                  <select
                    value={courtFormData.sport_type}
                    onChange={(e) => setCourtFormData({ ...courtFormData, sport_type: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-850 border border-slate-700 text-white"
                  >
                    {SPORT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-300 font-bold mb-1">Tipo de Superfície *</label>
                  <select
                    value={courtFormData.surface}
                    onChange={(e) => setCourtFormData({ ...courtFormData, surface: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-850 border border-slate-700 text-white"
                  >
                    {SURFACE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Dimensões (Opcional)</label>
                  <input
                    type="text"
                    value={courtFormData.dimensions}
                    onChange={(e) => setCourtFormData({ ...courtFormData, dimensions: e.target.value })}
                    placeholder="Ex: 16m x 8m"
                    className="w-full px-3 py-2 rounded-xl bg-slate-850 border border-slate-700 text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 font-bold mb-1">Capacidade de Jogadores</label>
                  <input
                    type="number"
                    value={courtFormData.capacity}
                    onChange={(e) => setCourtFormData({ ...courtFormData, capacity: parseInt(e.target.value) || 4 })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-850 border border-slate-700 text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Tarifa Horária Padrão (R$) *</label>
                  <input
                    type="number"
                    required
                    step="0.01"
                    value={courtFormData.default_hourly_rate}
                    onChange={(e) =>
                      setCourtFormData({ ...courtFormData, default_hourly_rate: parseFloat(e.target.value) || 0 })
                    }
                    className="w-full px-3 py-2 rounded-xl bg-slate-850 border border-slate-700 text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 font-bold mb-1">Desconto (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={courtFormData.discount_percentage}
                    onChange={(e) =>
                      setCourtFormData({ ...courtFormData, discount_percentage: parseFloat(e.target.value) || 0 })
                    }
                    className="w-full px-3 py-2 rounded-xl bg-slate-850 border border-slate-700 text-white"
                  />
                </div>
              </div>

              <div className="flex items-center gap-4 pt-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={courtFormData.is_indoor}
                    onChange={(e) => setCourtFormData({ ...courtFormData, is_indoor: e.target.checked })}
                    className="rounded border-slate-700 text-emerald-500"
                  />
                  <span className="text-slate-300">Quadra Coberta</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={courtFormData.is_active}
                    onChange={(e) => setCourtFormData({ ...courtFormData, is_active: e.target.checked })}
                    className="rounded border-slate-700 text-emerald-500"
                  />
                  <span className="text-slate-300">Quadra Ativa para Reservas</span>
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-4 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setIsCourtModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 font-bold text-xs hover:bg-slate-750"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-md shadow-emerald-600/20 disabled:opacity-50"
              >
                {saving ? "Salvando..." : editingCourt ? "Atualizar Quadra" : "Adicionar Quadra"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: ADICIONAR COLABORADOR */}
      {isEmployeeModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEmployee}
            className="bg-slate-900 border border-slate-800 rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-bold text-white">Adicionar Colaborador à Arena</h3>
              <button
                type="button"
                onClick={() => setIsEmployeeModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-300 font-bold mb-1">Nome Completo *</label>
                <input
                  type="text"
                  required
                  value={employeeFormData.full_name}
                  onChange={(e) => setEmployeeFormData({ ...employeeFormData, full_name: e.target.value })}
                  placeholder="Ex: Carlos Oliveira"
                  className="w-full px-3 py-2 rounded-xl bg-slate-850 border border-slate-700 text-white"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-bold mb-1">E-mail do Colaborador *</label>
                <input
                  type="email"
                  required
                  value={employeeFormData.email}
                  onChange={(e) => setEmployeeFormData({ ...employeeFormData, email: e.target.value })}
                  placeholder="carlos@exemplo.com"
                  className="w-full px-3 py-2 rounded-xl bg-slate-850 border border-slate-700 text-white"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-bold mb-1">Telefone / WhatsApp</label>
                <input
                  type="text"
                  value={employeeFormData.phone}
                  onChange={(e) => setEmployeeFormData({ ...employeeFormData, phone: e.target.value })}
                  placeholder="(11) 98888-7777"
                  className="w-full px-3 py-2 rounded-xl bg-slate-850 border border-slate-700 text-white"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-bold mb-1">Nível de Permissão</label>
                <select
                  value={employeeFormData.role}
                  onChange={(e) => setEmployeeFormData({ ...employeeFormData, role: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-850 border border-slate-700 text-white"
                >
                  <option value="EMPLOYEE">Operador (Acesso a agendamentos e balcão)</option>
                  <option value="MANAGER">Gestor (Acesso a configurações e finanças)</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-4 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setIsEmployeeModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 font-bold text-xs hover:bg-slate-750"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-md shadow-emerald-600/20 disabled:opacity-50"
              >
                {saving ? "Adicionando..." : "Adicionar Colaborador"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
