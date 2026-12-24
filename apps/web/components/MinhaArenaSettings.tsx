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
  Copy,
  Star,
  Eye,
  ArrowUp,
  ArrowDown,
  Sparkles,
  CheckCheck,
  ImagePlus
} from "lucide-react";
import {
  api,
  CurrentManagerVenue,
  OperatingHourItem,
  CourtDetail,
  ManagerSubscription,
  ManagerEmployee,
  PublicationChecklist,
  ManagerPaymentAccount,
  MediaAssetResponse,
  CourtImageItem
} from "@/lib/api";
import { formatCurrency, translateSportType, translateSurface, translateStatus, STANDARD_SPORT_OPTIONS } from "@/lib/utils";
import { SafeImage } from "@/components/SafeImage";
import { ArenaGoMark } from "@/components/ArenaGoLogo";

const DAYS_OF_WEEK = [
  "Domingo",
  "Segunda-feira",
  "Terça-feira",
  "Quarta-feira",
  "Quinta-feira",
  "Sexta-feira",
  "Sábado"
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

export interface MinhaArenaSettingsProps {
  venueId?: string;
  onVenueUpdated?: () => void;
  /** Seções exibidas neste módulo do painel. */
  tabs: SettingsTab[];
  /** Mostra a situação de publicação e o checklist. */
  showStatus?: boolean;
  /** Abre outro módulo do painel (usado pelo checklist). */
  onNavigate?: (module: string) => void;
}

const TAB_LABELS: Record<SettingsTab, string> = {
  general: "Dados gerais",
  visual: "Logo e fotos",
  courts: "Quadras",
  hours: "Horários",
  pricing: "Preços e descontos",
  rules: "Cancelamento",
  contact: "Endereço",
  payments: "Pagamentos",
  employees: "Equipe",
  plan: "Plano",
};
const MODULE_OF: Record<SettingsTab, string> = {
  general: "arena", visual: "arena", rules: "arena", contact: "arena",
  courts: "courts", hours: "courts", pricing: "courts",
  employees: "team", payments: "integrations", plan: "integrations",
};
const TIMEZONES = [
  ["America/Sao_Paulo", "Brasília"], ["America/Manaus", "Amazonas, Roraima e Rondônia"], ["America/Cuiaba", "Mato Grosso"],
  ["America/Campo_Grande", "Mato Grosso do Sul"], ["America/Rio_Branco", "Acre"], ["America/Noronha", "Fernando de Noronha"],
];

export default function MinhaArenaSettings({ venueId, onVenueUpdated, tabs, showStatus, onNavigate }: MinhaArenaSettingsProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(tabs[0]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [coverBroken, setCoverBroken] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Arena & Checklist State
  const [venue, setVenue] = useState<CurrentManagerVenue | null>(null);
  const [checklist, setChecklist] = useState<PublicationChecklist | null>(null);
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
    whatsapp: "",
    timezone: "",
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
    postal_code: ""
  });

  // Modal State for Court
  const [isCourtModalOpen, setIsCourtModalOpen] = useState(false);
  const [editingCourt, setEditingCourt] = useState<CourtDetail | null>(null);
  const [courtFormData, setCourtFormData] = useState({
    name: "",
    sport_type: "FOOTBALL",
    sport_types: ["FOOTBALL"] as string[],
    surface: "SYNTHETIC_GRASS",
    is_indoor: false,
    dimensions: "",
    capacity: 10,
    description: "",
    rules: "",
    default_hourly_rate: 120,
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

  // Upload Refs & Visual State
  const logoInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const courtPhotoInputRef = useRef<HTMLInputElement>(null);

  const [uploadingImage, setUploadingImage] = useState<string | null>(null);
  const [uploadingGallery, setUploadingGallery] = useState(false);
  const [galleryImages, setGalleryImages] = useState<MediaAssetResponse[]>([]);

  // Court Photos Modal State
  const [isCourtPhotosModalOpen, setIsCourtPhotosModalOpen] = useState(false);
  const [selectedCourtForPhotos, setSelectedCourtForPhotos] = useState<CourtDetail | null>(null);
  const [courtPhotos, setCourtPhotos] = useState<CourtImageItem[]>([]);
  const [loadingCourtPhotos, setLoadingCourtPhotos] = useState(false);
  const [uploadingCourtPhotos, setUploadingCourtPhotos] = useState(false);

  const showNotification = (type: "success" | "error", text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 6000);
  };

  const loadAllData = async () => {
    setLoading(true);
    try {
      const targetVenueId = venueId || undefined;
      const [vData, chData, ohData, cData, sData, eData, pData] = await Promise.all([
        api.getCurrentManagerVenue(targetVenueId).catch(() => null),
        api.getPublicationChecklist(targetVenueId).catch(() => null),
        api.getCurrentOperatingHours(targetVenueId).catch(() => []),
        api.getCurrentCourts(targetVenueId).catch(() => []),
        api.getCurrentSubscription(targetVenueId).catch(() => null),
        api.getCurrentEmployees(targetVenueId).catch(() => []),
        api.getManagerPaymentAccount(targetVenueId).catch(() => null)
      ]);

      if (vData) {
        setVenue(vData);
        const amenList = vData.amenities ? vData.amenities.split(",").map((s) => s.trim()).filter(Boolean) : [];
        setGeneralForm({
          name: vData.name || "",
          description: vData.description || "",
          phone: vData.phone || "",
          whatsapp: vData.whatsapp || "",
          timezone: vData.timezone || "",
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
          postal_code: vData.postal_code || ""
        });

        // Load Gallery
        api.listVenueGallery(vData.id)
          .then((gal) => setGalleryImages(gal || []))
          .catch(() => setGalleryImages([]));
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [venueId]);

  // Save General Info
  const handleSaveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.updateCurrentManagerVenue({
        name: generalForm.name.trim(),
        description: generalForm.description,
        phone: generalForm.phone.trim(),
        whatsapp: generalForm.whatsapp.trim(),
        timezone: generalForm.timezone || undefined,
        amenities: generalForm.amenities.join(", "),
        cancellation_rules: generalForm.cancellation_rules
      }, venueId || venue?.id);
      showNotification("success", "Dados gerais da arena atualizados com sucesso!");
      await loadAllData();
      onVenueUpdated?.();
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
      }, venueId || venue?.id);
      showNotification("success", "Endereço e dados de contato atualizados com sucesso!");
      await loadAllData();
      onVenueUpdated?.();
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
      }, venueId || venue?.id);
      showNotification("success", "Regras e política de cancelamento salvas com sucesso!");
      await loadAllData();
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
      await api.updateCurrentOperatingHours(operatingHours, venueId || venue?.id);
      showNotification("success", "Horários de funcionamento semanais atualizados!");
      await loadAllData();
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
      const courtSports = (court.sport_types && court.sport_types.length > 0)
        ? court.sport_types
        : [court.sport_type || "FOOTBALL"];
      setCourtFormData({
        name: court.name,
        sport_type: courtSports[0],
        sport_types: courtSports,
        surface: court.surface || "SYNTHETIC_GRASS",
        is_indoor: court.is_indoor,
        dimensions: court.dimensions || "",
        capacity: court.capacity || 10,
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
        sport_type: "FOOTBALL",
        sport_types: ["FOOTBALL"],
        surface: "SYNTHETIC_GRASS",
        is_indoor: false,
        dimensions: "40m x 20m",
        capacity: 14,
        description: "",
        rules: "Uso obrigatório de chuteira society e traje adequado.",
        default_hourly_rate: 140,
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
    if (!courtFormData.sport_types || courtFormData.sport_types.length === 0) {
      showNotification("error", "Selecione pelo menos uma modalidade esportiva.");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...courtFormData,
        sport_type: courtFormData.sport_types[0]
      };
      if (editingCourt) {
        await api.updateCurrentCourt(editingCourt.id, payload, venueId || venue?.id);
        showNotification("success", `Quadra "${courtFormData.name}" atualizada com sucesso!`);
      } else {
        await api.createCurrentCourt(payload, venueId || venue?.id);
        showNotification("success", `Nova quadra "${courtFormData.name}" adicionada com sucesso!`);
      }
      setIsCourtModalOpen(false);
      await loadAllData();
      onVenueUpdated?.();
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
      const res = await api.deleteCurrentCourt(courtId, venueId || venue?.id);
      showNotification("success", res.message);
      await loadAllData();
      onVenueUpdated?.();
    } catch (err: any) {
      showNotification("error", err?.message || "Erro ao remover quadra.");
    }
  };

  // Employee Handlers
  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.addCurrentEmployee(employeeFormData, venueId || venue?.id);
      showNotification("success", `Colaborador "${employeeFormData.full_name}" adicionado com sucesso!`);
      setIsEmployeeModalOpen(false);
      setEmployeeFormData({ email: "", full_name: "", phone: "", role: "EMPLOYEE" });
      await loadAllData();
    } catch (err: any) {
      showNotification("error", err?.message || "Falha ao adicionar colaborador.");
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveEmployee = async (userId: string, name: string) => {
    if (!confirm(`Remover acesso do colaborador "${name}"?`)) return;
    try {
      const res = await api.removeCurrentEmployee(userId, venueId || venue?.id);
      showNotification("success", res.message);
      await loadAllData();
    } catch (err: any) {
      showNotification("error", err?.message || "Erro ao remover colaborador.");
    }
  };

  // Image Upload Handlers
  const handleImageUpload = async (file: File, type: "LOGO" | "COVER") => {
    if (!venue) return;
    setUploadingImage(type);
    try {
      const uploaded = await api.uploadMediaAsset(file, type, venue.id);
      if (uploaded?.url) {
        if (type === "COVER") setCoverBroken(false);
        setVenue((prev) =>
          prev
            ? {
                ...prev,
                [type === "LOGO" ? "logo_url" : "cover_image_url"]: uploaded.url,
              }
            : prev
        );
      }
      showNotification("success", `Upload da imagem realizado com sucesso!`);
      await loadAllData();
      onVenueUpdated?.();
    } catch (err: any) {
      showNotification("error", err?.message || "Falha no upload da imagem.");
    } finally {
      setUploadingImage(null);
    }
  };

  const handleDeleteLogo = async () => {
    if (!venue || !venue.logo_url) return;
    if (!confirm("Deseja realmente remover a logo da arena?")) return;
    try {
      await api.updateCurrentManagerVenue({ logo_url: "" }, venue.id);
      showNotification("success", "Logo removido com sucesso.");
      await loadAllData();
      onVenueUpdated?.();
    } catch (err: any) {
      showNotification("error", err?.message || "Falha ao remover logo.");
    }
  };

  const handleDeleteCover = async () => {
    if (!venue || !venue.cover_image_url) return;
    if (!confirm("Deseja realmente remover a foto de capa da arena?")) return;
    try {
      await api.updateCurrentManagerVenue({ cover_image_url: "" }, venue.id);
      setCoverBroken(false);
      showNotification("success", "Foto de capa removida com sucesso.");
      await loadAllData();
      onVenueUpdated?.();
    } catch (err: any) {
      showNotification("error", err?.message || "Falha ao remover foto de capa.");
    }
  };

  const handleGalleryUpload = async (files: FileList | null) => {
    if (!venue || !files || files.length === 0) return;
    setUploadingGallery(true);
    try {
      for (let i = 0; i < files.length; i++) {
        await api.uploadMediaAsset(files[i], "GALLERY", venue.id);
      }
      showNotification("success", `${files.length} foto(s) adicionada(s) à galeria com sucesso!`);
      const updatedGallery = await api.listVenueGallery(venue.id);
      setGalleryImages(updatedGallery);
    } catch (err: any) {
      showNotification("error", err?.message || "Falha ao carregar fotos para a galeria.");
    } finally {
      setUploadingGallery(false);
    }
  };

  const handleDeleteGalleryItem = async (assetId: string) => {
    if (!venue) return;
    if (!confirm("Remover esta foto da galeria?")) return;
    try {
      await api.deleteMediaAsset(assetId);
      showNotification("success", "Foto removida da galeria.");
      const updatedGallery = await api.listVenueGallery(venue.id);
      setGalleryImages(updatedGallery);
    } catch (err: any) {
      showNotification("error", err?.message || "Falha ao excluir foto da galeria.");
    }
  };

  // Court Photos Handlers
  const handleOpenCourtPhotosModal = async (court: CourtDetail) => {
    setSelectedCourtForPhotos(court);
    setIsCourtPhotosModalOpen(true);
    setLoadingCourtPhotos(true);
    try {
      const photos = await api.listCourtImages(court.id);
      setCourtPhotos(photos || []);
    } catch (err: any) {
      showNotification("error", err?.message || "Erro ao carregar fotos da quadra.");
    } finally {
      setLoadingCourtPhotos(false);
    }
  };

  const handleCourtPhotosUpload = async (files: FileList | null) => {
    if (!venue || !selectedCourtForPhotos || !files || files.length === 0) return;
    setUploadingCourtPhotos(true);
    try {
      for (let i = 0; i < files.length; i++) {
        await api.uploadMediaAsset(files[i], "COURT", venue.id, selectedCourtForPhotos.id);
      }
      showNotification("success", "Fotos da quadra enviadas.");
      const photos = await api.listCourtImages(selectedCourtForPhotos.id);
      setCourtPhotos(photos || []);
      loadAllData();
    } catch (err: any) {
      showNotification("error", err?.message || "Erro no upload das fotos da quadra.");
    } finally {
      setUploadingCourtPhotos(false);
    }
  };

  const handleSetPrimaryCourtPhoto = async (imageId: string) => {
    if (!selectedCourtForPhotos) return;
    try {
      await api.setPrimaryCourtImage(selectedCourtForPhotos.id, imageId);
      showNotification("success", "Imagem definida como principal da quadra.");
      const photos = await api.listCourtImages(selectedCourtForPhotos.id);
      setCourtPhotos(photos || []);
      loadAllData();
    } catch (err: any) {
      showNotification("error", err?.message || "Erro ao definir imagem principal.");
    }
  };

  const handleDeleteCourtPhoto = async (imageId: string) => {
    if (!selectedCourtForPhotos) return;
    if (!confirm("Excluir esta foto da quadra?")) return;
    try {
      await api.deleteCourtImage(selectedCourtForPhotos.id, imageId);
      showNotification("success", "Foto excluída com sucesso.");
      const photos = await api.listCourtImages(selectedCourtForPhotos.id);
      setCourtPhotos(photos || []);
      loadAllData();
    } catch (err: any) {
      showNotification("error", err?.message || "Erro ao excluir foto.");
    }
  };

  const handleReorderCourtPhoto = async (imageId: string, direction: "up" | "down") => {
    if (!selectedCourtForPhotos || courtPhotos.length <= 1) return;
    const idx = courtPhotos.findIndex((p) => p.id === imageId);
    if (idx < 0) return;
    const targetIdx = direction === "up" ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= courtPhotos.length) return;

    const newPhotos = [...courtPhotos];
    const [moved] = newPhotos.splice(idx, 1);
    newPhotos.splice(targetIdx, 0, moved);

    try {
      const ids = newPhotos.map((p) => p.id);
      await api.reorderCourtImages(selectedCourtForPhotos.id, ids);
      setCourtPhotos(newPhotos);
      showNotification("success", "Ordem das fotos atualizada.");
    } catch (err: any) {
      showNotification("error", err?.message || "Erro ao reordenar fotos.");
    }
  };

  // Publish / Unpublish Toggle
  const handleTogglePublish = async () => {
    setTogglingPublish(true);
    try {
      const res = await api.togglePublication(venueId || venue?.id);
      showNotification("success", res.message);
      await loadAllData();
      onVenueUpdated?.();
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
      <div className="py-20 flex flex-col items-center justify-center text-slate-600 dark:text-slate-400 gap-3">
        <RefreshCw className="w-8 h-8 animate-spin text-emerald-800 dark:text-emerald-500" />
        <p className="text-sm font-bold">Carregando configurações da arena...</p>
      </div>
    );
  }

  const completedChecklistCount = checklist?.items.filter((i) => i.completed).length || 0;
  const totalChecklistCount = checklist?.items.length || 9;

  return (
    <div className="space-y-6">
      {/* Feedback Toast */}
      {feedback && (
        <div
          className={`p-4 rounded-2xl flex items-center justify-between text-xs font-bold transition ${
            feedback.type === "success"
              ? "bg-emerald-50 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800"
              : "bg-rose-50 dark:bg-rose-950/80 text-rose-800 dark:text-rose-200 border border-rose-200 dark:border-rose-800"
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-800 dark:text-emerald-400" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-800 dark:text-rose-400" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button onClick={() => setFeedback(null)} className="p-1 hover:opacity-75">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {showStatus && (
        <section className="card p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-bold">{venue?.is_published ? "Arena publicada" : "Arena não publicada"}</h2>
              <p className="muted text-sm">{completedChecklistCount} de {totalChecklistCount} itens concluídos</p>
            </div>
            <button onClick={handleTogglePublish} disabled={togglingPublish} className={venue?.is_published ? "btn-secondary" : "btn-primary"}>
              {togglingPublish ? "Aguarde" : venue?.is_published ? "Pausar publicação" : "Publicar arena"}
            </button>
          </div>
          {checklist && completedChecklistCount < totalChecklistCount && (
            <ul className="mt-4 grid gap-2 border-t border-slate-200 pt-4 dark:border-slate-800 md:grid-cols-2">
              {checklist.items.filter((i) => !i.completed).map((item) => (
                <li key={item.id}>
                  <button
                    className="flex items-start gap-2.5 text-left text-sm"
                    onClick={() => {
                      const tab = item.action_tab as SettingsTab;
                      if (tabs.includes(tab)) setActiveTab(tab);
                      else if (MODULE_OF[tab]) onNavigate?.(MODULE_OF[tab]);
                    }}
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <span><span className="font-semibold">{item.title}</span><span className="muted block text-xs">{item.description}</span></span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {tabs.length > 1 && (
        <div role="tablist" className="flex gap-2 overflow-x-auto pb-1">
          {tabs.map((t) => (
            <button key={t} role="tab" aria-selected={activeTab === t} onClick={() => setActiveTab(t)} className={`chip ${activeTab === t ? "chip-active" : ""}`}>{TAB_LABELS[t]}</button>
          ))}
        </div>
      )}

      {/* TAB 1: DADOS GERAIS */}
      {activeTab === "general" && (
        <form onSubmit={handleSaveGeneral} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-6">
          <div className="border-b border-slate-200 dark:border-slate-800 pb-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Dados Gerais do Estabelecimento</h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
              Configure as informações básicas que os clientes verão ao buscar sua arena.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="label">Nome Comercial da Arena *</label>
              <input
                type="text"
                required
                value={generalForm.name}
                onChange={(e) => setGeneralForm({ ...generalForm, name: e.target.value })}
                className="field"
              />
            </div>

            <div>
              <label className="label">Telefone de Contato</label>
              <input
                type="text"
                value={generalForm.phone}
                onChange={(e) => setGeneralForm({ ...generalForm, phone: e.target.value })}
placeholder="(00) 0000-0000"
                className="field"
              />
            </div>
            <div>
              <label className="label" htmlFor="arena-whatsapp">WhatsApp de atendimento</label>
              <input id="arena-whatsapp" type="tel" className="field" value={generalForm.whatsapp} onChange={(e) => setGeneralForm({ ...generalForm, whatsapp: e.target.value })} placeholder="(00) 00000-0000" />
            </div>
            <div>
              <label className="label" htmlFor="arena-fuso">Fuso horário</label>
              <select id="arena-fuso" className="field" value={generalForm.timezone} onChange={(e) => setGeneralForm({ ...generalForm, timezone: e.target.value })}>
                {generalForm.timezone && !TIMEZONES.some(([v]) => v === generalForm.timezone) && <option value={generalForm.timezone}>{generalForm.timezone}</option>}
                {TIMEZONES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
          </div>

          <div>
            <label className="label">Descrição Informativa da Arena *</label>
            <textarea
              rows={4}
              required
              value={generalForm.description}
              onChange={(e) => setGeneralForm({ ...generalForm, description: e.target.value })}
              placeholder="Descreva a estrutura da sua arena, comodidades, ambiente familiar, diferenciais..."
              className="field"
            />
          </div>

          {/* Amenities / Comodidades */}
          <div>
            <label className="label">Comodidades & Estrutura Oferecida</label>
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
                        ? "bg-emerald-500/10 border-emerald-500 text-emerald-800 dark:text-emerald-300"
                        : "bg-slate-50 dark:bg-slate-850 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-200 dark:hover:border-slate-700"
                    }`}
                  >
                    <span>{amenity}</span>
                    {isSelected && <Check className="w-3.5 h-3.5 text-emerald-800 dark:text-emerald-400 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end pt-4 border-t border-slate-200 dark:border-slate-800">
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs transition flex items-center gap-2 disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? "Salvando..." : "Salvar Alterações"}</span>
            </button>
          </div>
        </form>
      )}

      {/* TAB 2: IDENTIDADE VISUAL & IMAGENS */}
      {activeTab === "visual" && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-8">
          <div className="border-b border-slate-200 dark:border-slate-800 pb-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Identidade Visual & Fotos da Arena</h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
              Estas imagens aparecem na busca, na página da arena e no painel.
            </p>
          </div>

          {/* Cards de Logo e Capa */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Logo Upload Card */}
            <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-xs font-bold text-slate-700 dark:text-slate-300">Logo da Empresa / Arena</h3>
                  {venue?.logo_url && (
                    <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-800 dark:text-emerald-400 flex items-center gap-1">
                      <Check className="w-3 h-3" /> Configurado
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 mb-4">
                  Exibido no cabeçalho do painel, marketplace, página pública, checkout e comprovantes. Formato quadrado recomendado (500x500px).
                </p>

                <div className="w-28 h-28 rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden flex items-center justify-center mb-4 relative group">
                  <SafeImage
                    src={venue?.logo_url}
                    alt="Logo da Arena"
                    className="w-full h-full object-cover"
                    fallback={
                      <div className="flex flex-col items-center text-slate-600 dark:text-slate-400">
                        <Building className="w-10 h-10 mb-1" />
                        <span className="text-xs">Sem logo</span>
                      </div>
                    }
                  />
                </div>
              </div>

              <div className="space-y-2">
                <input
                  type="file"
                  ref={logoInputRef}
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) handleImageUpload(file, "LOGO");
                  }}
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => logoInputRef.current?.click()}
                    disabled={uploadingImage === "LOGO"}
                    className="flex-1 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-white font-bold text-xs border border-slate-200 dark:border-slate-700 transition flex items-center justify-center gap-2"
                  >
                    <Upload className="w-4 h-4 text-emerald-800 dark:text-emerald-400" />
                    <span>{uploadingImage === "LOGO" ? "Otimizando..." : venue?.logo_url ? "Substituir Logo" : "Carregar Logo"}</span>
                  </button>
                  {venue?.logo_url && (
                    <button
                      type="button"
                      onClick={handleDeleteLogo}
                      className="px-3 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-50 dark:hover:bg-rose-900/60 text-rose-800 dark:text-rose-300 font-bold text-xs border border-rose-200 dark:border-rose-800/40 transition flex items-center gap-1.5"
                      title="Excluir logo"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>Excluir</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Cover Photo Upload Card */}
            <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-xs font-bold text-slate-700 dark:text-slate-300">Foto de Capa Principal</h3>
                  {venue?.cover_image_url && !coverBroken ? (
                    <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-800 dark:text-emerald-400 flex items-center gap-1">
                      <Check className="w-3 h-3" /> Configurada
                    </span>
                  ) : venue?.cover_image_url && coverBroken ? (
                    <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-800 dark:text-amber-300 flex items-center gap-1">
                      <AlertCircle className="w-3 h-3" /> Indisponível
                    </span>
                  ) : null}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 mb-4">
                  Destaque no marketplace e no topo da página pública da arena. Proporção recomendada 16:9 (1920x1080px).
                </p>

                <div className="w-full h-28 rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden flex items-center justify-center mb-4 relative">
                  <SafeImage
                    src={venue?.cover_image_url}
                    alt="Capa da Arena"
                    variant="venue"
                    onStatusChange={setCoverBroken}
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <input
                  type="file"
                  ref={coverInputRef}
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) handleImageUpload(file, "COVER");
                  }}
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => coverInputRef.current?.click()}
                    disabled={uploadingImage === "COVER"}
                    className="flex-1 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-white font-bold text-xs border border-slate-200 dark:border-slate-700 transition flex items-center justify-center gap-2"
                  >
                    <Upload className="w-4 h-4 text-emerald-800 dark:text-emerald-400" />
                    <span>{uploadingImage === "COVER" ? "Otimizando..." : venue?.cover_image_url ? "Substituir Capa" : "Carregar Foto de Capa"}</span>
                  </button>
                  {venue?.cover_image_url && (
                    <button
                      type="button"
                      onClick={handleDeleteCover}
                      className="px-3 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-50 dark:hover:bg-rose-900/60 text-rose-800 dark:text-rose-300 font-bold text-xs border border-rose-200 dark:border-rose-800/40 transition flex items-center gap-1.5"
                      title="Excluir capa"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>Excluir</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Galeria de Fotos da Arena */}
          <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <ImageIcon className="w-4 h-4 text-emerald-800 dark:text-emerald-400" />
                  <span>Galeria de Fotos do Complexo</span>
                  <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                    {galleryImages.length} {galleryImages.length === 1 ? "foto" : "fotos"}
                  </span>
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  Fotos das áreas comuns, vestiários, bar, churrasqueira e estrutura da arena.
                </p>
              </div>

              <div>
                <input
                  type="file"
                  ref={galleryInputRef}
                  multiple
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const files = e.target.files;
                    if (files && files.length > 0) handleGalleryUpload(files);
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  onClick={() => galleryInputRef.current?.click()}
                  disabled={uploadingGallery}
                  className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs transition flex items-center gap-2 disabled:opacity-50"
                >
                  <ImagePlus className="w-4 h-4" />
                  <span>{uploadingGallery ? "Enviando Fotos..." : "Adicionar à Galeria"}</span>
                </button>
              </div>
            </div>

            {galleryImages.length === 0 ? (
              <div className="p-8 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900/50">
                <ImageIcon className="w-8 h-8 text-slate-600 dark:text-slate-400 mx-auto mb-2" />
                <p className="text-xs text-slate-600 dark:text-slate-400 font-medium">Nenhuma foto adicionada à galeria até o momento.</p>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">Carregue fotos para encantar os jogadores na página do seu complexo esportivo.</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
                {galleryImages.map((img) => (
                  <div key={img.id} className="relative group rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 aspect-square">
                    <SafeImage
                      src={img.url}
                      alt="Foto da Galeria"
                      variant="venue"
                      compact
                      className="w-full h-full object-cover transition duration-200 group-hover:scale-105"
                    />
                    <button
                      type="button"
                      onClick={() => handleDeleteGalleryItem(img.id)}
                      className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/70 hover:bg-rose-800 text-white opacity-0 group-hover:opacity-100 transition"
                      title="Excluir da galeria"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

        </div>
      )}

      {/* TAB 3: QUADRAS */}
      {activeTab === "courts" && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Gestão de Quadras & Espaços</h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                Limite do plano: {courts.length} de {subscription?.max_courts || 2} quadras ativas. Cadastre imagens reais, modalidades e tarifas.
              </p>
            </div>

            <button
              onClick={() => handleOpenCourtModal()}
              disabled={Boolean(subscription && courts.length >= subscription.max_courts)}
              className="px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs transition flex items-center gap-2 disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              <span>Adicionar Quadra</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {courts.map((court) => {
              const primaryPhoto = court.primary_image_url || (court.court_images && court.court_images[0]?.image_url);
              const sportsList = court.sport_types && court.sport_types.length > 0 ? court.sport_types : [court.sport_type];
              const photosCount = (court.court_images && court.court_images.length) || 0;

              return (
                <div
                  key={court.id}
                  className="bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden hover:border-slate-200 dark:hover:border-slate-700 transition flex flex-col justify-between group shadow-sm"
                >
                  {/* Court Header & Photo */}
                  <div>
                    {/* Court Image or Neutral Placeholder */}
                    <div className="relative h-40 bg-white dark:bg-slate-900 overflow-hidden border-b border-slate-200 dark:border-slate-800">
                      <SafeImage
                        src={primaryPhoto}
                        alt={court.name}
                        className="w-full h-full object-cover transition duration-300 group-hover:scale-105"
                        fallback={
                          <div className="w-full h-full flex flex-col items-center justify-center p-4 bg-white dark:bg-slate-900 relative">
                            <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-800 dark:text-emerald-400 mb-1.5">
                              <Layers className="w-6 h-6" />
                            </div>
                            <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">Sem foto cadastrada</span>
                            <span className="text-xs text-slate-600 dark:text-slate-400">Adicione fotos para atrair clientes</span>
                          </div>
                        }
                      />

                      {/* Photo Badge */}
                      {primaryPhoto && (
                        <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-emerald-600/90 text-slate-900 dark:text-white text-xs font-bold shadow-xs">
                          Foto Principal
                        </span>
                      )}

                      {/* Status Badge */}
                      <span
                        className={`absolute top-2 right-2 text-xs font-bold px-2 py-0.5 rounded-full backdrop-blur-xs shadow-xs ${
                          court.is_active ? "bg-emerald-500/80 text-slate-900 dark:text-white" : "bg-white dark:bg-slate-900/80 text-slate-700 dark:text-slate-300"
                        }`}
                      >
                        {court.is_active ? "Ativa" : "Inativa"}
                      </span>
                    </div>

                    <div className="p-4 space-y-3">
                      <div>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white">{court.name}</h3>
                        {/* Sports Badges */}
                        <div className="flex flex-wrap gap-1.5 mt-2">
                          {sportsList.map((st) => (
                            <span
                              key={st}
                              className="inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-800 dark:text-emerald-400 border border-emerald-500/25"
                            >
                              {st === "FOOTBALL" ? "Futebol" : st === "SAND_VOLLEYBALL" ? "Vôlei de Areia" : st === "FOOTVOLLEY" ? "Futevôlei" : translateSportType(st)}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1 text-xs text-slate-600 dark:text-slate-400 pt-1 border-t border-slate-200 dark:border-slate-800">
                        <p className="flex justify-between">
                          <span>Superfície:</span>
                          <span className="text-slate-700 dark:text-slate-200 font-semibold">{translateSurface(court.surface)}</span>
                        </p>
                        <p className="flex justify-between">
                          <span>Cobertura:</span>
                          <span className="text-slate-700 dark:text-slate-200 font-semibold">{court.is_indoor ? "Coberta" : "Ao ar livre"}</span>
                        </p>
                        <p className="flex justify-between">
                          <span>Tarifa base:</span>
                          <span className="text-emerald-800 dark:text-emerald-400 font-bold">{formatCurrency(court.default_hourly_rate)} /h</span>
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Actions Bar */}
                  <div className="p-4 pt-0 space-y-2">
                    {/* Court Photos Management Button */}
                    <button
                      type="button"
                      onClick={() => handleOpenCourtPhotosModal(court)}
                      className="w-full py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-750 text-slate-700 dark:text-slate-200 text-xs font-bold border border-slate-200 dark:border-slate-700/80 transition flex items-center justify-center gap-2"
                    >
                      <ImageIcon className="w-3.5 h-3.5 text-emerald-800 dark:text-emerald-400" />
                      <span>Fotos da Quadra ({photosCount})</span>
                    </button>

                    <div className="flex items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <button
                        onClick={() => handleOpenCourtModal(court)}
                        className="w-1/2 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition flex items-center justify-center gap-1.5"
                      >
                        <Edit2 className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
                        <span>Editar</span>
                      </button>
                      <button
                        onClick={() => handleDeleteCourt(court.id, court.name)}
                        className="w-1/2 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-50 dark:hover:bg-rose-900/50 text-rose-800 dark:text-rose-300 text-xs font-bold border border-rose-200 dark:border-rose-800/40 transition flex items-center justify-center gap-1.5"
                      >
                        <Trash2 className="w-3.5 h-3.5 text-rose-800 dark:text-rose-400" />
                        <span>Excluir</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 4: HORÁRIOS DE FUNCIONAMENTO */}
      {activeTab === "hours" && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Horários Semanais de Funcionamento</h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                Configure os períodos de funcionamento para cada dia da semana.
              </p>
            </div>

            <button
              onClick={handleSaveHours}
              disabled={saving}
              className="px-6 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs transition flex items-center gap-2 disabled:opacity-50"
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
                    item.is_closed ? "bg-slate-50 dark:bg-slate-950/40 border-slate-200 dark:border-slate-800/60 opacity-60" : "bg-slate-50 dark:bg-slate-850 border-slate-200 dark:border-slate-800"
                  }`}
                >
                  <div className="w-36 font-bold text-xs text-slate-900 dark:text-white flex items-center gap-2">
                    <Clock className="w-4 h-4 text-emerald-800 dark:text-emerald-400" />
                    <span>{dayName}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-slate-600 dark:text-slate-400">Abre às:</span>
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
                        className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-xs focus:ring-1 focus:ring-emerald-500"
                      />
                    </div>

                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-slate-600 dark:text-slate-400">Fecha às:</span>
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
                        className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-xs focus:ring-1 focus:ring-emerald-500"
                      />
                    </div>

                    <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer ml-2">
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
                        className="rounded border-slate-200 dark:border-slate-700 text-emerald-800 dark:text-emerald-500 focus:ring-0"
                      />
                      <span>Fechado</span>
                    </label>
                  </div>

                  <button
                    type="button"
                    onClick={() => copyHoursToAll(idx)}
                    className="text-xs text-slate-600 dark:text-slate-400 hover:text-emerald-800 dark:hover:text-emerald-400 underline font-medium"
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
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-6">
          <div className="border-b border-slate-200 dark:border-slate-800 pb-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Preços, Descontos & Promoções</h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
              Configure as tarifas horárias de cada quadra e crie selos promocionais atraentes.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {courts.map((court) => (
              <div key={court.id} className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">{court.name}</h3>
                  <span className="text-xs font-bold text-emerald-800 dark:text-emerald-400">{formatCurrency(court.default_hourly_rate)}/h</span>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block text-slate-600 dark:text-slate-400 mb-1">Tarifa Horária (R$)</label>
                    <input
                      type="number"
                      value={court.default_hourly_rate}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value) || 0;
                        setCourts(courts.map((c) => (c.id === court.id ? { ...c, default_hourly_rate: val } : c)));
                      }}
                      className="field"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-400 mb-1">Desconto (%)</label>
                    <input
                      type="number"
                      value={court.discount_percentage || 0}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value) || 0;
                        setCourts(courts.map((c) => (c.id === court.id ? { ...c, discount_percentage: val } : c)));
                      }}
                      className="field"
                    />
                  </div>
                </div>

                <div>
                  <label className="label">Selo Promocional (Ex: PROMO DA SEMANA)</label>
                  <input
                    type="text"
                    value={court.promo_badge || ""}
                    placeholder="Ex: -20% OFF HOJE"
                    onChange={(e) => {
                      setCourts(courts.map((c) => (c.id === court.id ? { ...c, promo_badge: e.target.value } : c)));
                    }}
                    className="field"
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
                  className="w-full py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-emerald-800 dark:text-emerald-400 font-bold text-xs border border-slate-200 dark:border-slate-700 transition"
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
        <form onSubmit={handleSaveRules} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-6">
          <div className="border-b border-slate-200 dark:border-slate-800 pb-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Regras de Agendamento & Cancelamento</h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
              Políticas claras protegem a receita da arena e evitam cancelamentos abusivos de última hora.
            </p>
          </div>

          <div>
            <label className="label">
              Política de Cancelamento e Reembolso *
            </label>
            <textarea
              rows={5}
              required
              value={generalForm.cancellation_rules}
              onChange={(e) => setGeneralForm({ ...generalForm, cancellation_rules: e.target.value })}
              placeholder="Exemplo: Cancelamento gratuito com até 4 horas de antecedência. Em caso de no-show ou cancelamento em cima da hora, não haverá reembolso."
              className="field"
            />
          </div>

          <div className="flex justify-end pt-4 border-t border-slate-200 dark:border-slate-800">
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs transition flex items-center gap-2 disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? "Salvando..." : "Salvar Política de Cancelamento"}</span>
            </button>
          </div>
        </form>
      )}

      {/* TAB 7: CONTATO & LOCALIZAÇÃO */}
      {activeTab === "contact" && (
        <form onSubmit={handleSaveContact} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-6">
          <div className="border-b border-slate-200 dark:border-slate-800 pb-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Endereço & Canais de Atendimento</h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
              Informações geográficas e contatos essenciais para que os clientes cheguem até o local.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label className="label">Logradouro / Rua *</label>
              <input
                type="text"
                required
                value={contactForm.address_street}
                onChange={(e) => setContactForm({ ...contactForm, address_street: e.target.value })}
                placeholder="Rua das Palmeiras"
                className="field"
              />
            </div>

            <div>
              <label className="label">Número *</label>
              <input
                type="text"
                required
                value={contactForm.address_number}
                onChange={(e) => setContactForm({ ...contactForm, address_number: e.target.value })}
                placeholder="1000"
                className="field"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="label">Complemento</label>
              <input
                type="text"
                value={contactForm.address_complement}
                onChange={(e) => setContactForm({ ...contactForm, address_complement: e.target.value })}
                placeholder="Galpão 2, Bloco B"
                className="field"
              />
            </div>

            <div>
              <label className="label">Bairro *</label>
              <input
                type="text"
                required
                value={contactForm.neighborhood}
                onChange={(e) => setContactForm({ ...contactForm, neighborhood: e.target.value })}
                placeholder="Jardins"
                className="field"
              />
            </div>

            <div>
              <label className="label">CEP *</label>
              <input
                type="text"
                required
                value={contactForm.postal_code}
                onChange={(e) => setContactForm({ ...contactForm, postal_code: e.target.value })}
                placeholder="01400-000"
                className="field"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="label">Cidade *</label>
              <input
                type="text"
                required
                value={contactForm.city}
                onChange={(e) => setContactForm({ ...contactForm, city: e.target.value })}
                placeholder="São Paulo"
                className="field"
              />
            </div>

            <div>
              <label className="label">Estado (UF) *</label>
              <input
                type="text"
                required
                value={contactForm.state}
                onChange={(e) => setContactForm({ ...contactForm, state: e.target.value })}
                placeholder="SP"
                className="field"
              />
            </div>
          </div>

          <div className="flex justify-end pt-4 border-t border-slate-200 dark:border-slate-800">
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs transition flex items-center gap-2 disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? "Salvando..." : "Salvar Endereço & Contato"}</span>
            </button>
          </div>
        </form>
      )}

      {/* TAB 8: PAGAMENTOS & INTEGRAÇÕES */}
      {activeTab === "payments" && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-6">
          <div className="border-b border-slate-200 dark:border-slate-800 pb-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Pagamentos & Integrações Financeiras</h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
              Receba os pagamentos das reservas na conta Mercado Pago da arena.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Mercado Pago OAuth Status */}
            <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CreditCard className="w-5 h-5 text-slate-600 dark:text-slate-400" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">Mercado Pago Connect</h3>
                </div>
                <span
                  className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                    paymentAccount?.connected
                      ? "bg-emerald-500/20 text-emerald-800 dark:text-emerald-400 border border-emerald-500/40"
                      : "bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/40"
                  }`}
                >
                  {paymentAccount?.connected ? "● Conectado & Operante" : "● Não Conectado"}
                </span>
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-400">
                {paymentAccount?.connected
                  ? `Conta vinculada: ${paymentAccount.account_email || "Mercado Pago"}. Split automático de tarifas ativo.`
                  : "Conecte sua conta do Mercado Pago para receber pagamentos online via Pix."}
              </p>

              {paymentAccount?.connected ? (
                <div className="space-y-3">
                  <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 space-y-1">
                    <p>
                      <span className="text-slate-600 dark:text-slate-400">Titular:</span> {paymentAccount.account_name || "Arena Parceira"}
                    </p>
                    <p>
                      <span className="text-slate-600 dark:text-slate-400">Modo:</span> {paymentAccount.live_mode ? "Produção (Live)" : "Sandbox"}
                    </p>
                    <p>
                      <span className="text-slate-600 dark:text-slate-400">Recebimento Direto:</span> 100% repassado à arena
                    </p>
                  </div>

                  {paymentAccount.live_mode && paymentAccount.sandbox_mode && (
                    <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-800 dark:text-amber-400 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <strong className="text-amber-800 dark:text-amber-200">Aviso de Modo (Live em Sandbox):</strong>
                        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                          Esta conta está em <strong>PRODUÇÃO (LIVE)</strong>, mas o sistema está operando em modo Sandbox. Cobranças financeiras reais estão bloqueadas. Para simular transações, desconecte e autorize uma conta Vendedor de teste criada no Mercado Pago Developers.
                        </p>
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleDisconnectMercadoPago}
                    disabled={disconnectingPayment}
                    className="w-full py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-800 dark:text-rose-400 font-bold text-xs border border-rose-500/20 transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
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
                      className="btn-primary flex-1"
                    >
                      <CreditCard className="w-4 h-4" />
                      <span>Conectar Mercado Pago</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyAuthUrl}
                      className="py-2.5 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs border border-slate-200 dark:border-slate-700 transition flex items-center justify-center gap-1.5 cursor-pointer"
                      title="Copiar link para abrir em aba anônima (ideal para Contas de Teste)"
                    >
                      <Copy className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
                      <span>{copiedAuthUrl ? "Copiado!" : "Copiar Link (Aba Anônima)"}</span>
                    </button>
                  </div>

                  {paymentAccount?.sandbox_mode && (
                    <div className="bg-slate-100 dark:bg-slate-500/10 border border-slate-500/20 rounded-xl p-3 text-xs text-slate-700 dark:text-slate-300 space-y-1">
                      <div className="flex items-center gap-1.5 font-bold text-slate-700 dark:text-slate-200">
                        <Info className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
                        <span>Ambiente de Testes (Sandbox Ativo)</span>
                      </div>
                      <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                        Para vincular a <strong>Conta de Teste (Vendedor)</strong>, copie o link acima e abra-o em uma <strong>janela anônima</strong>. Isso evita que sua conta pessoal do Mercado Pago seja vinculada automaticamente.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* In-Person Payment Status */}
            <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <DollarSign className="w-5 h-5 text-emerald-800 dark:text-emerald-400" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">Recebimento Presencial (Balcão)</h3>
                </div>
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-800 dark:text-emerald-400 border border-emerald-500/40">
                  ● Habilitado por Padrão
                </span>
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-400">
                Sua arena está sempre autorizada a realizar cobranças presenciais (dinheiro, máquina de cartão própria ou
                chave PIX do estabelecimento) diretamente pelo painel operacional de reservas.
              </p>

              <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300">
                <p className="text-emerald-800 dark:text-emerald-400 font-bold mb-0.5">Autonomia Completa</p>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  A ausência de pagamentos digitais não impede a abertura da arena nem a marcação de horários de mensalistas.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 9: FUNCIONÁRIOS & PERMISSÕES */}
      {activeTab === "employees" && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Equipe & Controle de Permissões</h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                Adicione operadores para registrar reservas e pagamentos presenciais.
              </p>
            </div>

            <button
              onClick={() => setIsEmployeeModalOpen(true)}
              className="px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs transition flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              <span>Adicionar Colaborador</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {employees.map((emp) => (
              <div
                key={emp.id}
                className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm font-bold text-slate-900 dark:text-white">{emp.full_name}</span>
                    <span
                      className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                        emp.role === "MANAGER" ? "bg-slate-100 dark:bg-slate-500/20 text-slate-700 dark:text-slate-300" : "bg-emerald-500/20 text-emerald-800 dark:text-emerald-300"
                      }`}
                    >
                      {emp.role === "MANAGER" ? "Gestor" : "Operador"}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">{emp.email}</p>
                  {emp.phone && <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{emp.phone}</p>}
                </div>

                <div className="pt-3 mt-4 border-t border-slate-200 dark:border-slate-800 flex justify-end">
                  <button
                    onClick={() => handleRemoveEmployee(emp.user_id, emp.full_name)}
                    className="text-xs text-rose-800 dark:text-rose-400 hover:text-rose-800 dark:hover:text-rose-300 flex items-center gap-1 font-semibold"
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
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-6">
          <div className="border-b border-slate-200 dark:border-slate-800 pb-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Assinatura Comercial & Limites SaaS</h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
              Condições contratuais negociadas e autorizadas pelo Admin Master.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="p-5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/40 space-y-2">
              <span className="text-xs font-bold text-emerald-800 dark:text-emerald-400">Plano Atual</span>
              <p className="text-2xl font-bold text-slate-900 dark:text-white">{subscription?.name || "Plano Start"}</p>
              <p className="text-xs text-emerald-800 dark:text-emerald-300">
                {subscription?.status === "TRIAL" ? "Período Gratuito de Avaliação" : "Assinatura Comercial Ativa"}
              </p>
            </div>

            <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 space-y-2">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-400">Capacidade de Quadras</span>
              <p className="text-2xl font-bold text-slate-900 dark:text-white">
                {courts.length} / {subscription?.max_courts || 2}
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {subscription && courts.length < subscription.max_courts
                  ? `Você ainda pode cadastrar mais ${subscription.max_courts - courts.length} quadras.`
                  : "Limite máximo de quadras atingido para este plano."}
              </p>
            </div>

            <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 space-y-2">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-400">Comissão de Plataforma</span>
              <p className="text-2xl font-bold text-slate-900 dark:text-white">
                {subscription?.commission_percentage ? `${subscription.commission_percentage}%` : "0% (Isento)"}
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400">Valor mensal: {formatCurrency(subscription?.monthly_price)}</p>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CRIAR OU EDITAR QUADRA */}
      {isCourtModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveCourt}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 space-y-4 animate-in fade-in zoom-in-95 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {editingCourt ? `Editar ${editingCourt.name}` : "Cadastrar Nova Quadra"}
              </h3>
              <button
                type="button"
                onClick={() => setIsCourtModalOpen(false)}
                className="p-1 rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-700 dark:text-slate-300 font-bold mb-1">Nome da Quadra *</label>
                <input
                  type="text"
                  required
                  value={courtFormData.name}
                  onChange={(e) => setCourtFormData({ ...courtFormData, name: e.target.value })}
                  placeholder="Ex: Quadra 01 - Areia Central"
                  className="field"
                />
              </div>

              {/* Modalidades Exclusivas: Futebol, Vôlei de Areia, Futevôlei */}
              <div>
                <label className="block text-slate-700 dark:text-slate-300 font-bold mb-1.5">
                  Modalidades Esportivas Permitidas nesta Quadra *
                </label>
                <p className="text-xs text-slate-600 dark:text-slate-400 mb-2">
                  Selecione uma ou mais modalidades disponíveis nesta quadra. Os jogadores poderão escolher entre elas no checkout.
                </p>
                {editingCourt &&
                  (courtFormData.sport_types || []).some(
                    (s) => !STANDARD_SPORT_OPTIONS.some((opt) => opt.value === s)
                  ) && (
                    <p className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-lg px-2.5 py-1.5 mb-2">
                      Modalidade histórica preservada:{" "}
                      <strong>
                        {(courtFormData.sport_types || []).map((s) => translateSportType(s)).join(", ")}
                      </strong>
                      . Selecione abaixo caso deseje migrar para o padrão atual.
                    </p>
                  )}
                <div className="grid grid-cols-3 gap-2">
                  {STANDARD_SPORT_OPTIONS.map((opt) => {
                    const isSelected = (courtFormData.sport_types || []).includes(opt.value);
                    return (
                      <button
                        type="button"
                        key={opt.value}
                        onClick={() => {
                          const current = courtFormData.sport_types || [];
                          let updated: string[];
                          if (current.includes(opt.value)) {
                            if (current.length === 1) {
                              showNotification("error", "A quadra precisa de pelo menos uma modalidade ativa.");
                              return;
                            }
                            updated = current.filter((s) => s !== opt.value);
                          } else {
                            updated = [...current, opt.value];
                          }
                          setCourtFormData({
                            ...courtFormData,
                            sport_types: updated,
                            sport_type: updated[0] || opt.value
                          });
                        }}
                        className={`p-3 rounded-xl border text-left transition flex flex-col justify-between gap-1.5 ${
                          isSelected
                            ? "bg-emerald-500/15 border-emerald-500 text-slate-900 dark:text-white ring-1 ring-emerald-500/30"
                            : "bg-slate-50 dark:bg-slate-850 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:border-slate-600"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          
                          {isSelected ? (
                            <span className="w-4 h-4 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center">
                              <Check className="w-3 h-3 stroke-[3]" />
                            </span>
                          ) : (
                            <span className="w-4 h-4 rounded-full border border-slate-600" />
                          )}
                        </div>
                        <span className={`text-xs font-bold ${isSelected ? "text-emerald-800 dark:text-emerald-300" : "text-slate-700 dark:text-slate-300"}`}>
                          {opt.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 dark:text-slate-300 font-bold mb-1">Tipo de Superfície *</label>
                  <select
                    value={courtFormData.surface}
                    onChange={(e) => setCourtFormData({ ...courtFormData, surface: e.target.value })}
                    className="field"
                  >
                    {SURFACE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-700 dark:text-slate-300 font-bold mb-1">Capacidade de Jogadores</label>
                  <input
                    type="number"
                    value={courtFormData.capacity}
                    onChange={(e) => setCourtFormData({ ...courtFormData, capacity: parseInt(e.target.value) || 4 })}
                    className="field"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-700 dark:text-slate-300 font-bold mb-1">Dimensões (Opcional)</label>
                <input
                  type="text"
                  value={courtFormData.dimensions}
                  onChange={(e) => setCourtFormData({ ...courtFormData, dimensions: e.target.value })}
                  placeholder="Ex: 40m x 20m"
                  className="field"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 dark:text-slate-300 font-bold mb-1">Tarifa Horária Padrão (R$) *</label>
                  <input
                    type="number"
                    required
                    step="0.01"
                    value={courtFormData.default_hourly_rate}
                    onChange={(e) =>
                      setCourtFormData({ ...courtFormData, default_hourly_rate: parseFloat(e.target.value) || 0 })
                    }
                    className="field"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 dark:text-slate-300 font-bold mb-1">Desconto (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={courtFormData.discount_percentage}
                    onChange={(e) =>
                      setCourtFormData({ ...courtFormData, discount_percentage: parseFloat(e.target.value) || 0 })
                    }
                    className="field"
                  />
                </div>
              </div>

              <div className="flex items-center gap-4 pt-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={courtFormData.is_indoor}
                    onChange={(e) => setCourtFormData({ ...courtFormData, is_indoor: e.target.checked })}
                    className="rounded border-slate-200 dark:border-slate-700 text-emerald-800 dark:text-emerald-500"
                  />
                  <span className="text-slate-700 dark:text-slate-300">Quadra Coberta</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={courtFormData.is_active}
                    onChange={(e) => setCourtFormData({ ...courtFormData, is_active: e.target.checked })}
                    className="rounded border-slate-200 dark:border-slate-700 text-emerald-800 dark:text-emerald-500"
                  />
                  <span className="text-slate-700 dark:text-slate-300">Quadra Ativa para Reservas</span>
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-4 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setIsCourtModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs hover:bg-slate-200 dark:hover:bg-slate-750"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs disabled:opacity-50"
              >
                {saving ? "Salvando..." : editingCourt ? "Atualizar Quadra" : "Adicionar Quadra"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: GESTÃO DE FOTOS DA QUADRA */}
      {isCourtPhotosModalOpen && selectedCourtForPhotos && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full p-6 space-y-4 animate-in fade-in zoom-in-95 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <ImageIcon className="w-4 h-4 text-emerald-800 dark:text-emerald-400" />
                  <span>Fotos da Quadra: {selectedCourtForPhotos.name}</span>
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  Faça upload de fotos reais, defina a foto principal e ordene a exibição.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsCourtPhotosModalOpen(false)}
                className="p-1 rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Actions: Upload Photos */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800">
              <div>
                <p className="text-xs font-bold text-slate-900 dark:text-white">Adicionar Novas Imagens</p>
                <p className="text-xs text-slate-600 dark:text-slate-400">JPG, PNG ou WebP.</p>
              </div>
              <div>
                <input
                  type="file"
                  ref={courtPhotoInputRef}
                  multiple
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const files = e.target.files;
                    if (files && files.length > 0) handleCourtPhotosUpload(files);
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  onClick={() => courtPhotoInputRef.current?.click()}
                  disabled={uploadingCourtPhotos}
                  className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs transition flex items-center gap-2 disabled:opacity-50"
                >
                  <Upload className="w-4 h-4" />
                  <span>{uploadingCourtPhotos ? "Otimizando..." : "Carregar Fotos"}</span>
                </button>
              </div>
            </div>

            {/* Photos List / Grid */}
            {loadingCourtPhotos ? (
              <div className="py-12 text-center text-xs text-slate-600 dark:text-slate-400">Carregando fotos da quadra...</div>
            ) : courtPhotos.length === 0 ? (
              <div className="p-8 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl bg-slate-50 dark:bg-slate-850/50">
                <ImageIcon className="w-8 h-8 text-slate-600 dark:text-slate-400 mx-auto mb-2" />
                <p className="text-xs text-slate-600 dark:text-slate-400 font-medium">Esta quadra ainda não possui fotos cadastradas.</p>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">Carregue fotos reais para destacar a qualidade do piso, iluminação e espaço.</p>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Fotos Cadastradas ({courtPhotos.length}) — A primeira foto ou a marcada como Principal será o destaque:
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {courtPhotos.map((photo, idx) => (
                    <div
                      key={photo.id}
                      className={`relative p-3 rounded-2xl border transition flex items-center gap-3 ${
                        photo.is_primary
                          ? "bg-emerald-50 dark:bg-emerald-950/20 border-emerald-500/50 shadow-xs"
                          : "bg-slate-50 dark:bg-slate-850 border-slate-200 dark:border-slate-800 hover:border-slate-200 dark:hover:border-slate-700"
                      }`}
                    >
                      {/* Image Thumbnail */}
                      <div className="relative w-20 h-20 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
                        <SafeImage src={photo.image_url} alt="Foto da Quadra" variant="court" compact className="w-full h-full object-cover" />
                        {photo.is_primary && (
                          <span className="absolute bottom-1 left-1 right-1 py-0.5 rounded text-xs font-bold bg-emerald-700 text-white text-center">
                            Principal
                          </span>
                        )}
                      </div>

                      {/* Photo Controls */}
                      <div className="flex-1 min-w-0 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-slate-600 dark:text-slate-400">Posição #{idx + 1}</span>
                          {photo.is_primary ? (
                            <span className="text-xs font-bold text-emerald-800 dark:text-emerald-400 flex items-center gap-1">
                              <Star className="w-3 h-3 fill-emerald-400" /> Principal
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleSetPrimaryCourtPhoto(photo.id)}
                              className="text-xs font-bold text-slate-600 dark:text-slate-400 hover:text-emerald-800 dark:hover:text-emerald-400 transition"
                            >
                              Tornar Principal
                            </button>
                          )}
                        </div>

                        {/* Order & Delete Buttons */}
                        <div className="flex items-center gap-1 pt-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleReorderCourtPhoto(photo.id, "up")}
                            className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-750 text-slate-700 dark:text-slate-300 disabled:opacity-30 disabled:pointer-events-none"
                            title="Mover para cima"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === courtPhotos.length - 1}
                            onClick={() => handleReorderCourtPhoto(photo.id, "down")}
                            className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-750 text-slate-700 dark:text-slate-300 disabled:opacity-30 disabled:pointer-events-none"
                            title="Mover para baixo"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <div className="flex-1" />
                          <button
                            type="button"
                            onClick={() => handleDeleteCourtPhoto(photo.id)}
                            className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-50 dark:hover:bg-rose-900/60 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800/40 transition"
                            title="Excluir foto"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setIsCourtPhotosModalOpen(false)}
                className="px-5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white font-bold text-xs hover:bg-slate-200 dark:hover:bg-slate-750"
              >
                Concluir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: ADICIONAR COLABORADOR */}
      {isEmployeeModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEmployee}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-4 animate-in fade-in zoom-in-95"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Adicionar Colaborador à Arena</h3>
              <button
                type="button"
                onClick={() => setIsEmployeeModalOpen(false)}
                className="p-1 rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-700 dark:text-slate-300 font-bold mb-1">Nome Completo *</label>
                <input
                  type="text"
                  required
                  value={employeeFormData.full_name}
                  onChange={(e) => setEmployeeFormData({ ...employeeFormData, full_name: e.target.value })}
                  placeholder="Ex: Carlos Oliveira"
                  className="field"
                />
              </div>

              <div>
                <label className="block text-slate-700 dark:text-slate-300 font-bold mb-1">E-mail do Colaborador *</label>
                <input
                  type="email"
                  required
                  value={employeeFormData.email}
                  onChange={(e) => setEmployeeFormData({ ...employeeFormData, email: e.target.value })}
                  placeholder="carlos@exemplo.com"
                  className="field"
                />
              </div>

              <div>
                <label className="block text-slate-700 dark:text-slate-300 font-bold mb-1">Telefone / WhatsApp</label>
                <input
                  type="text"
                  value={employeeFormData.phone}
                  onChange={(e) => setEmployeeFormData({ ...employeeFormData, phone: e.target.value })}
                  placeholder="(11) 98888-7777"
                  className="field"
                />
              </div>

              <div>
                <label className="block text-slate-700 dark:text-slate-300 font-bold mb-1">Nível de Permissão</label>
                <select
                  value={employeeFormData.role}
                  onChange={(e) => setEmployeeFormData({ ...employeeFormData, role: e.target.value })}
                  className="field"
                >
                  <option value="EMPLOYEE">Operador (Acesso a agendamentos e balcão)</option>
                  <option value="MANAGER">Gestor (Acesso a configurações e finanças)</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-4 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setIsEmployeeModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs hover:bg-slate-200 dark:hover:bg-slate-750"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs disabled:opacity-50"
              >
                {saving ? "Adicionando..." : "Adicionar Colaborador"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: GESTÃO DE FOTOS DA QUADRA */}
      {isCourtPhotosModalOpen && selectedCourtForPhotos && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full p-6 space-y-4 animate-in fade-in zoom-in-95 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <ImageIcon className="w-4 h-4 text-emerald-800 dark:text-emerald-400" />
                  <span>Fotos da Quadra: {selectedCourtForPhotos.name}</span>
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  Faça upload de fotos reais, defina a foto principal e ordene a exibição.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsCourtPhotosModalOpen(false)}
                className="p-1 rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Actions: Upload Photos */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800">
              <div>
                <p className="text-xs font-bold text-slate-900 dark:text-white">Adicionar Novas Imagens</p>
                <p className="text-xs text-slate-600 dark:text-slate-400">JPG, PNG ou WebP.</p>
              </div>
              <div>
                <input
                  type="file"
                  ref={courtPhotoInputRef}
                  multiple
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const files = e.target.files;
                    if (files && files.length > 0) handleCourtPhotosUpload(files);
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  onClick={() => courtPhotoInputRef.current?.click()}
                  disabled={uploadingCourtPhotos}
                  className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs transition flex items-center gap-2 disabled:opacity-50"
                >
                  <Upload className="w-4 h-4" />
                  <span>{uploadingCourtPhotos ? "Otimizando..." : "Carregar Fotos"}</span>
                </button>
              </div>
            </div>

            {/* Photos List / Grid */}
            {loadingCourtPhotos ? (
              <div className="py-12 text-center text-xs text-slate-600 dark:text-slate-400">Carregando fotos da quadra...</div>
            ) : courtPhotos.length === 0 ? (
              <div className="p-8 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl bg-slate-50 dark:bg-slate-850/50">
                <ImageIcon className="w-8 h-8 text-slate-600 dark:text-slate-400 mx-auto mb-2" />
                <p className="text-xs text-slate-600 dark:text-slate-400 font-medium">Esta quadra ainda não possui fotos cadastradas.</p>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">Carregue fotos reais para destacar a qualidade do piso, iluminação e espaço.</p>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Fotos Cadastradas ({courtPhotos.length}) — A primeira foto ou a marcada como Principal será o destaque:
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {courtPhotos.map((photo, idx) => (
                    <div
                      key={photo.id}
                      className={`relative p-3 rounded-2xl border transition flex items-center gap-3 ${
                        photo.is_primary
                          ? "bg-emerald-50 dark:bg-emerald-950/20 border-emerald-500/50 shadow-xs"
                          : "bg-slate-50 dark:bg-slate-850 border-slate-200 dark:border-slate-800 hover:border-slate-200 dark:hover:border-slate-700"
                      }`}
                    >
                      {/* Image Thumbnail */}
                      <div className="relative w-20 h-20 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
                        <SafeImage src={photo.image_url} alt="Foto da Quadra" variant="court" compact className="w-full h-full object-cover" />
                        {photo.is_primary && (
                          <span className="absolute bottom-1 left-1 right-1 py-0.5 rounded text-xs font-bold bg-emerald-700 text-white text-center">
                            Principal
                          </span>
                        )}
                      </div>

                      {/* Photo Controls */}
                      <div className="flex-1 min-w-0 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-slate-600 dark:text-slate-400">Posição #{idx + 1}</span>
                          {photo.is_primary ? (
                            <span className="text-xs font-bold text-emerald-800 dark:text-emerald-400 flex items-center gap-1">
                              <Star className="w-3 h-3 fill-emerald-400" /> Principal
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleSetPrimaryCourtPhoto(photo.id)}
                              className="text-xs font-bold text-slate-600 dark:text-slate-400 hover:text-emerald-800 dark:hover:text-emerald-400 transition"
                            >
                              Tornar Principal
                            </button>
                          )}
                        </div>

                        {/* Order & Delete Buttons */}
                        <div className="flex items-center gap-1 pt-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleReorderCourtPhoto(photo.id, "up")}
                            className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-750 text-slate-700 dark:text-slate-300 disabled:opacity-30 disabled:pointer-events-none"
                            title="Mover para cima"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === courtPhotos.length - 1}
                            onClick={() => handleReorderCourtPhoto(photo.id, "down")}
                            className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-750 text-slate-700 dark:text-slate-300 disabled:opacity-30 disabled:pointer-events-none"
                            title="Mover para baixo"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <div className="flex-1" />
                          <button
                            type="button"
                            onClick={() => handleDeleteCourtPhoto(photo.id)}
                            className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-50 dark:hover:bg-rose-900/60 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800/40 transition"
                            title="Excluir foto"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setIsCourtPhotosModalOpen(false)}
                className="px-5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white font-bold text-xs hover:bg-slate-200 dark:hover:bg-slate-750"
              >
                Concluir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
