const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || (typeof window !== "undefined" ? "/api/v1" : "http://localhost:8001/api/v1");

export interface User {
  id: string;
  email: string;
  full_name: string;
  phone?: string;
  role: "SUPERADMIN" | "MANAGER" | "EMPLOYEE" | "PLAYER";
}

export interface VenueClosure {
  start_date: string;
  end_date: string;
  reason: string;
  courts: number;
}

export interface CourtImageItem {
  id: string;
  court_id: string;
  image_url: string;
  is_primary: boolean;
  display_order: number;
  created_at?: string;
}

export interface CourtImage {
  id: string;
  image_url: string;
  is_cover: boolean;
  is_primary?: boolean;
}

export interface Court {
  id: string;
  venue_id: string;
  name: string;
  sport_type: string;
  sport_types?: string[];
  surface: string;
  is_indoor: boolean;
  default_hourly_rate: number;
  discount_percentage?: number;
  promo_badge?: string | null;
  promo_subtext?: string | null;
  images?: Array<string | CourtImage>;
  primary_image_url?: string | null;
  court_images?: CourtImageItem[];
  image_url?: string;
}

export interface Venue {
  id: string;
  name: string;
  slug: string;
  description?: string;
  address?: string;
  address_street?: string;
  address_number?: string;
  neighborhood?: string;
  city: string;
  state: string;
  latitude?: number;
  longitude?: number;
  cover_image_url?: string;
  logo_url?: string;
  timezone?: string;
  phone?: string;
  postal_code?: string;
  amenities?: string | null;
  cancellation_rules?: string | null;
  rating_average?: number;
  rating_count?: number;
  courts: Court[];
}

export interface SlotAvailability {
  start_time: string;
  end_time: string;
  is_available: boolean;
  hourly_rate: number;
}

export interface Booking {
  id: string;
  court_id: string;
  user_id: string;
  start_time: string;
  end_time: string;
  status: "PENDING" | "CONFIRMED" | "CANCELLED" | "COMPLETED" | "EXPIRED";
  payment_status: "UNPAID" | "PAID" | "REFUNDED" | "PENDING" | "EXPIRED";
  booking_type: "ONLINE_SINGLE" | "RECURRING_MONTHLY" | "OFFLINE_MANUAL";
  total_amount: number;
  court_name?: string;
  venue_name?: string;
  venue_address?: string;
  sport_type?: string;
  notes?: string;
  payment_method?: string;
  date_label?: string;
  time_label?: string;
  days_away_label?: string;
}


export interface ManagerSlot {
  hour: string;
  end_hour: string;
  status: "AVAILABLE" | "BOOKED" | "BLOCKED" | "HOLD";
  color: string;
  booking_id?: string | null;
  customer_name?: string | null;
  customer_email?: string | null;
  customer_phone?: string | null;
  recurrence_id?: string | null;
  slot_start?: string;
  slot_finish?: string;
  start_time?: string;
  end_time?: string;
  booking_type?: string | null;
  payment_status?: string | null;
  is_paid?: boolean;
  label: string;
  total_amount?: number;
  hourly_rate?: number;
  block_id?: string | null;
  reason?: string | null;
}

export interface ManagerCourtTimeline {
  court_id: string;
  court_name: string;
  sport_type: string;
  surface: string;
  is_indoor: boolean;
  slots: ManagerSlot[];
}

export interface ManagerVenueTimeline {
  venue_id: string;
  venue_name: string;
  courts: ManagerCourtTimeline[];
}

export interface ManagerTimelineResponse {
  date: string;
  timeline: ManagerVenueTimeline[];
}

export interface ManagerStats {
  today: string;
  total_bookings_today: number;
  revenue_today: number;
  occupancy_rate_percentage: number;
  active_courts_count: number;
}

export interface AdminMetrics {
  total_subscriptions: number;
  active_subscriptions: number;
  monthly_recurring_revenue: number;
  churn_rate_percentage: number;
  mrr_growth_percentage: number | null;
}

export interface SubscriptionContract {
  id: string;
  status: "PENDING" | "ACTIVE" | "ENDED" | "DECLINED" | "SUPERSEDED";
  plan_tier: string;
  plan_name: string;
  monthly_price: number;
  commission_percentage: number;
  max_courts: number;
  commitment_months: number;
  terms_version: string | null;
  terms_text: string | null;
  terms_sha256: string | null;
  accepted_by_name: string | null;
  accepted_at: string | null;
  commitment_start: string | null;
  commitment_end: string | null;
  committed: boolean;
  created_at: string;
  ended_at: string | null;
  end_reason: string | null;
  termination_estimate: number | null;
}

export interface TerminationEstimate {
  remaining_months: number;
  remaining_balance: number;
  estimated_amount: number;
  exempt: boolean;
  charge_enabled: false;
}

export interface SubscriptionInvoice {
  id: string;
  number: string;
  plan_name: string;
  amount: number;
  status: "OPEN" | "PAID" | "REFUNDED" | "WAIVED" | "CANCELLED";
  period_start: string;
  period_end: string;
  due_date: string;
  overdue: boolean;
  paid_at: string | null;
  payment_method: string | null;
  pix_code: string | null;
  pix_qr_code: string | null;
  pix_expires_at: string | null;
}

export interface ManagerInvoices {
  active: boolean;
  suspended: boolean;
  grace_days: number;
  due_day: number | null;
  recurring: { available: boolean; status: "PENDING" | "AUTHORIZED" | "PAUSED" | null };
  invoices: SubscriptionInvoice[];
  commission: { online: number; counter: number; charged: false };
}

export interface AdminInvoice extends SubscriptionInvoice {
  organization_name: string;
  note: string | null;
}

export interface ContractHistory {
  contracts: SubscriptionContract[];
  termination: Record<"CUSTOMER_REQUEST" | "PLATFORM_FAULT", TerminationEstimate> | null;
}

export interface AdminPlan {
  id: string;
  tier: string;
  name: string;
  description?: string | null;
  commercial_modality: "FIXED" | "COMMISSION" | "HYBRID" | "CUSTOM";
  monthly_price: number;
  max_courts: number;
  commission_percentage: number;
  setup_fee: number;
  trial_days: number;
  promo_months: number;
  commitment_months: number;
  sale_starts_on?: string | null;
  sale_ends_on?: string | null;
  features?: string | null;
  is_active: boolean;
}

export interface AdminSubscription {
  id: string;
  organization_id?: string;
  organization_name: string;
  document_number?: string;
  plan_id?: string;
  plan_name: string;
  plan_tier: string;
  status: "ACTIVE" | "TRIAL" | "CANCELLED" | "PAST_DUE";
  billing_cycle: "MONTHLY" | "QUARTERLY" | "ANNUAL";
  current_period_end: string;
  mrr_amount: number;
  is_custom_contract?: boolean;
  custom_monthly_price?: number | null;
  custom_commission_percentage?: number | null;
  custom_max_courts?: number | null;
  setup_fee?: number;
  trial_end_date?: string | null;
  due_day?: number;
  effective_commission_percentage?: number;
  effective_monthly_price?: number;
  effective_max_courts?: number;
  contract?: SubscriptionContract | null;
  offer?: SubscriptionContract | null;
}

export interface CreateAdminPlanPayload {
  tier: string;
  name: string;
  description?: string;
  commercial_modality: "FIXED" | "COMMISSION" | "HYBRID" | "CUSTOM";
  monthly_price: number;
  max_courts: number;
  commission_percentage: number;
  setup_fee?: number;
  trial_days?: number;
  promo_months?: number;
  features?: string;
  is_active?: boolean;
}

export interface UpdateAdminPlanPayload {
  name?: string;
  description?: string;
  commercial_modality?: "FIXED" | "COMMISSION" | "HYBRID" | "CUSTOM";
  monthly_price?: number;
  max_courts?: number;
  commission_percentage?: number;
  setup_fee?: number;
  trial_days?: number;
  promo_months?: number;
  features?: string;
  is_active?: boolean;
}

export interface UpdateSubscriptionContractPayload {
  is_custom_contract: boolean;
  custom_monthly_price?: number | null;
  custom_commission_percentage?: number | null;
  custom_max_courts?: number | null;
  setup_fee?: number;
  trial_end_date?: string | null;
  due_day?: number;
  status?: string;
  end_reason?: "CUSTOMER_REQUEST" | "PLATFORM_FAULT";
}

export interface AdminCourt {
  id: string;
  venue_id: string;
  name: string;
  sport_type: string;
  surface: string;
  is_indoor: boolean;
  default_hourly_rate: number;
  discount_percentage: number;
  final_rate: number;
  promo_badge?: string | null;
  promo_subtext?: string | null;
  is_active: boolean;
  image_url?: string | null;
}

export interface AdminVenue {
  id: string;
  organization_id: string;
  name: string;
  slug: string;
  description?: string;
  phone?: string;
  address_street: string;
  address_number: string;
  address_complement?: string;
  neighborhood: string;
  city: string;
  state: string;
  postal_code: string;
  latitude?: number;
  longitude?: number;
  cover_image_url?: string;
  rating_average: number;
  rating_count: number;
  is_active: boolean;
  is_published?: boolean;
  is_deleted?: boolean;
  payment_connected?: boolean;
  owner_name?: string;
  owner_email?: string;
  owner_phone?: string;
  organization_name?: string;
  subscription_plan?: string;
  subscription_status?: string;
  courts: AdminCourt[];
}

export interface ArenaRequestItem {
  requested_plan_tier?: string | null;
  id: string;
  request_number: string;
  arena_name: string;
  responsible_name: string;
  whatsapp: string;
  email: string;
  document_type: "CPF" | "CNPJ";
  document_number: string;
  address_street: string;
  address_number: string;
  address_complement?: string | null;
  neighborhood: string;
  city: string;
  state: string;
  postal_code: string;
  sports_modalities?: string[] | null;
  court_count: number;
  operating_hours_description?: string | null;
  description?: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED";
  admin_notes?: string | null;
  created_venue_id?: string | null;
  approved_at?: string | null;
  rejected_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ArenaRequestCreatePayload {
  arena_name: string;
  responsible_name: string;
  whatsapp: string;
  email: string;
  document_type?: "CPF" | "CNPJ";
  document_number?: string;
  address_street: string;
  address_number: string;
  address_complement?: string;
  neighborhood: string;
  city: string;
  state: string;
  postal_code: string;
  sports_modalities?: string[];
  court_count?: number;
  operating_hours_description?: string;
  operating_hours_info?: string;
  description?: string;
  additional_notes?: string;
  requested_plan_tier?: string;
}

export interface ArenaRequestSubmitResponse extends ArenaRequestItem {
  whatsapp_message: string;
  whatsapp_url: string;
}


export interface CreateVenueWithOwnerPayload {
  name: string;
  slug?: string;
  description?: string;
  phone?: string;
  address_street: string;
  address_number: string;
  address_complement?: string;
  neighborhood: string;
  city: string;
  state: string;
  postal_code: string;
  cover_image_url?: string;
  owner_name: string;
  owner_email: string;
  owner_password?: string;
  owner_phone?: string;
  courts?: {
    name: string;
    sport_type: string;
    surface: string;
    is_indoor?: boolean;
    default_hourly_rate: number;
    discount_percentage?: number;
    promo_badge?: string;
    promo_subtext?: string;
    image_url?: string;
  }[];
}

export interface WhatsAppContact {
  id: string;
  venue_id?: string | null;
  department: string;
  label?: string | null;
  phone_number: string;
  custom_message?: string | null;
  is_primary: boolean;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface CreateWhatsAppContactPayload {
  venue_id?: string | null;
  department: string;
  label?: string;
  phone_number: string;
  custom_message?: string;
  is_primary?: boolean;
  is_active?: boolean;
}

export interface UpdateWhatsAppContactPayload {
  department?: string;
  label?: string;
  phone_number?: string;
  custom_message?: string;
  is_primary?: boolean;
  is_active?: boolean;
}

export interface ManagerVenue {
  suspended?: boolean;
  id: string;
  name: string;
  slug: string;
  description?: string;
  phone?: string;
  logo_url?: string;
  cover_image_url?: string;
  address_street: string;
  address_number: string;
  neighborhood?: string;
  city: string;
  state: string;
  courts: {
    id: string;
    name: string;
    sport_type: string;
    surface: string;
    default_hourly_rate: number;
    discount_percentage: number;
    promo_badge?: string | null;
    promo_subtext?: string | null;
    is_active: boolean;
  }[];
  whatsapp_contacts: WhatsAppContact[];
}

export interface UpdateCourtPricingPayload {
  default_hourly_rate: number;
  discount_percentage?: number;
  promo_badge?: string;
  promo_subtext?: string;
  image_url?: string;
}

export interface UpdateVenuePayload {
  name?: string;
  description?: string;
  phone?: string;
  address_street?: string;
  address_number?: string;
  address_complement?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
  postal_code?: string;
  cover_image_url?: string;
  logo_url?: string;
  amenities?: string;
  cancellation_rules?: string;
}

export interface CurrentManagerVenue {
  id: string;
  organization_id: string;
  name: string;
  slug: string;
  description?: string;
  phone?: string;
  whatsapp?: string;
  timezone?: string;
  address_street: string;
  address_number: string;
  address_complement?: string;
  neighborhood: string;
  city: string;
  state: string;
  postal_code: string;
  latitude?: number;
  longitude?: number;
  cover_image_url?: string;
  logo_url?: string;
  amenities?: string;
  cancellation_rules?: string;
  rating_average?: number;
  rating_count?: number;
  is_active: boolean;
  is_published: boolean;
  active_courts_count: number;
  subscription_plan?: string;
  created_at?: string;
  updated_at?: string;
}

export interface OperatingHourItem {
  day_of_week: number;
  open_time: string;
  close_time: string;
  is_closed: boolean;
}

export interface CourtDetail {
  id: string;
  venue_id: string;
  name: string;
  sport_type: string;
  sport_types?: string[];
  surface: string;
  is_indoor: boolean;
  description?: string;
  dimensions?: string;
  capacity?: number;
  rules?: string;
  default_hourly_rate: number;
  discount_percentage?: number;
  promo_badge?: string;
  promo_subtext?: string;
  is_active: boolean;
  images: string[];
  primary_image_url?: string | null;
  court_images?: CourtImageItem[];
  image_url?: string;
}

export interface ManagerSubscription {
  id: string | null;
  tier: string | null;
  name: string;
  commercial_modality: string | null;
  monthly_price: number;
  commission_percentage: number;
  max_courts: number;
  unlimited_courts: boolean;
  active_courts: number;
  can_add_court: boolean;
  status: string | null;
  current_period_end: string | null;
  trial_end_date: string | null;
  is_custom_contract: boolean;
  contract: SubscriptionContract | null;
  offer: SubscriptionContract | null;
}

export interface ManagerEmployee {
  id: string;
  user_id: string;
  email: string;
  full_name: string;
  phone?: string;
  role: string;
  is_active: boolean;
  created_at?: string;
}

export interface ChecklistItem {
  id: string;
  title: string;
  description: string;
  completed: boolean;
  action_tab: string;
}

export interface PublicationChecklist {
  is_ready: boolean;
  is_published: boolean;
  items: ChecklistItem[];
}

export interface MediaAssetResponse {
  id: string;
  url: string;
  asset_type: string;
  filename: string;
  file_size: number;
  content_type: string;
  created_at?: string;
}

export interface ManagerProfile {
  id: string;
  full_name: string;
  email: string;
  phone?: string;
  avatar_url?: string;
  role: string;
}

/** Papéis com acesso ao painel operacional. */
export function isStaffRole(role?: string | null): boolean {
  return role === "SUPERADMIN" || role === "MANAGER" || role === "EMPLOYEE";
}

export function homeForRole(role?: string | null): string {
  if (role === "SUPERADMIN") return "/admin";
  return isStaffRole(role) ? "/manager" : "/player";
}

// Token helper
export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("arenago_token");
}

export function setStoredToken(token: string, role?: string, fullName?: string, email?: string, userId?: string, avatarUrl?: string) {
  if (typeof window === "undefined") return;
  localStorage.setItem("arenago_token", token);
  if (role) localStorage.setItem("arenago_role", role);
  if (fullName) localStorage.setItem("arenago_name", fullName);
  if (email) localStorage.setItem("arenago_email", email);
  if (userId) localStorage.setItem("arenago_user_id", userId);
  if (avatarUrl) localStorage.setItem("arenago_avatar", avatarUrl);
  window.dispatchEvent(new Event("arenago-auth-change"));
}

export function clearStoredToken() {
  if (typeof window === "undefined") return;
  localStorage.removeItem("arenago_token");
  localStorage.removeItem("arenago_role");
  localStorage.removeItem("arenago_name");
  localStorage.removeItem("arenago_email");
  localStorage.removeItem("arenago_user_id");
  localStorage.removeItem("arenago_avatar");
  window.dispatchEvent(new Event("arenago-auth-change"));
}

export function getStoredUser(): { id?: string; role: string; name: string; email?: string; avatarUrl?: string } | null {
  if (typeof window === "undefined") return null;
  const token = localStorage.getItem("arenago_token");
  let role = localStorage.getItem("arenago_role");
  let name = localStorage.getItem("arenago_name");
  let email = localStorage.getItem("arenago_email");
  const avatarUrl = localStorage.getItem("arenago_avatar") || undefined;
  let id = localStorage.getItem("arenago_user_id") || undefined;

  if (token && !role) {
    try {
      const payloadBase64 = token.split(".")[1];
      if (payloadBase64) {
        const decoded = JSON.parse(atob(payloadBase64.replace(/-/g, "+").replace(/_/g, "/")));
        role = decoded.role || "PLAYER";
        if (!email) email = decoded.email;
        if (!name) name = decoded.name;
        if (!id) id = decoded.sub;
        if (role) localStorage.setItem("arenago_role", role);
        if (email) localStorage.setItem("arenago_email", email);
        if (name) localStorage.setItem("arenago_name", name);
        if (id) localStorage.setItem("arenago_user_id", id);
      }
    } catch {}
  }

  if (!token || !role) return null;
  return { id, role, name: name || "Usuário", email: email || undefined, avatarUrl };
}


async function download(path: string, filename: string): Promise<void> {
  const token = getStoredToken();
  const res = await fetch(`${API_BASE_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) throw new Error("Não foi possível baixar o arquivo. Tente novamente em instantes.");
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
const forVenue = (venueId?: string) => (venueId ? `?venue_id=${venueId}` : "");

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
  const headers: Record<string, string> = {
    ...(!isFormData ? { "Content-Type": "application/json" } : {}),
    ...(options.headers as Record<string, string>),
  };

  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let errorDetail = res.status >= 500 ? "Não foi possível concluir agora. Tente novamente em instantes." : "Não foi possível concluir a solicitação.";
    try {
      const errorJson = await res.json();
      if (typeof errorJson.detail === "string") {
        errorDetail = errorJson.detail;
      } else if (Array.isArray(errorJson.detail)) {
        const own = errorJson.detail.map((i: any) => String(i.msg || "")).filter((m: string) => m.startsWith("Value error, ")).map((m: string) => m.slice(13));
        errorDetail = own.join(" ") || "Confira os dados informados e tente novamente.";
      } else if (typeof errorJson.message === "string") {
        errorDetail = errorJson.message;
      } else if (typeof errorJson.error === "string") {
        errorDetail = errorJson.error;
      }
    } catch {}
    // Sessão expirada ou revogada: remove o token para que a tela peça novo login
    if (res.status === 401 && token) clearStoredToken();
    const err: any = new Error(errorDetail);
    err.status = res.status;
    err.detail = errorDetail;
    throw err;
  }

  return res.json() as Promise<T>;
}

export interface CourtScheduleSlot {
  hour: number;
  start_time: string;
  end_time: string;
  time_label: string;
  is_available: boolean;
  is_booked: boolean;
  hourly_rate: number;
  original_rate: number;
  badge?: string | null;
  has_discount: boolean;
  is_past?: boolean;
  is_blocked?: boolean;
}

export interface CourtSchedule {
  court_id: string;
  court_name: string;
  sport_type: string;
  surface: string;
  is_indoor: boolean;
  default_hourly_rate: number;
  image_url?: string;
  address: string;
  promo_badge?: string;
  promo_subtext?: string;
  slots: CourtScheduleSlot[];
}

export interface VenueScheduleResponse {
  venue_id: string;
  venue_name: string;
  venue_slug: string;
  address_full: string;
  city: string;
  state: string;
  rating_average: number;
  rating_count: number;
  target_date: string;
  courts: CourtSchedule[];
}

export interface PublicPlan {
  tier: string;
  name: string;
  description?: string | null;
  monthly_price: number;
  commission_percentage: number;
  max_courts: number;
  trial_days: number;
  setup_fee: number;
  commitment_months: number;
  sale_ends_on: string | null;
}

export interface VenueBooking {
  id: string;
  code: string;
  court_id: string;
  court_name: string;
  customer_name: string | null;
  customer_contact: string | null;
  start_time: string;
  end_time: string;
  sport_type: string | null;
  booking_type: string;
  recurrence_id: string | null;
  status: string;
  payment_status: string;
  payment_method: string | null;
  total_amount: number;
  notes: string | null;
}

export interface VenueCustomer {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  origin: "COUNTER" | "ONLINE";
  bookings_count: number;
  paid_total: number;
  last_booking: string;
}

// API Methods
export const api = {
  // Auth
  async login(username: string, password: string) {
    const formData = new URLSearchParams();
    formData.append("username", username);
    formData.append("password", password);

    const res = await fetch(`${API_BASE_URL}/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: formData.toString(),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.detail || "Falha no login. Verifique seu e-mail e senha.");
    }

    const data = await res.json();
    setStoredToken(data.access_token, data.role, data.full_name, data.email, data.user_id);
    return data;
  },

  async updateMe(payload: { full_name: string; phone: string }): Promise<User> {
    return request<User>("/auth/me", { method: "PUT", body: JSON.stringify(payload) });
  },

  async changePassword(current_password: string, new_password: string): Promise<void> {
    const { access_token } = await request<{ access_token: string }>("/auth/change-password", { method: "POST", body: JSON.stringify({ current_password, new_password }) });
    setStoredToken(access_token);
  },

  async getMe(): Promise<User> {
    return request<User>("/auth/me");
  },

  // Venues
  async getVenues(params?: { sport?: string; city?: string; max_price?: number }): Promise<Venue[]> {
    const query = new URLSearchParams();
    if (params?.sport) query.append("sport", params.sport);
    if (params?.city) query.append("city", params.city);
    if (params?.max_price) query.append("max_price", params.max_price.toString());

    const qs = query.toString() ? `?${query.toString()}` : "";
    return request<Venue[]>(`/venues${qs}`);
  },

  async getVenue(idOrSlug: string): Promise<Venue> {
    return request<Venue>(`/venues/${encodeURIComponent(idOrSlug)}`);
  },

  async getVenueSchedule(idOrSlug: string, dateStr?: string): Promise<VenueScheduleResponse> {
    const qs = dateStr ? `?target_date=${dateStr}` : "";
    return request<VenueScheduleResponse>(`/venues/${encodeURIComponent(idOrSlug)}/schedule${qs}`);
  },

  async getPublicVenueGallery(idOrSlug: string): Promise<Array<{ id: string; url: string; asset_type: string }>> {
    return request<Array<{ id: string; url: string; asset_type: string }>>(`/venues/${encodeURIComponent(idOrSlug)}/gallery`);
  },

  async googleLogin(credential: string) {
    if (!credential || typeof credential !== "string") {
      throw new Error("Credencial oficial do Google inválida ou ausente.");
    }
    const res = await request<any>("/auth/google", {
      method: "POST",
      body: JSON.stringify({ credential }),
    });
    setStoredToken(res.access_token, res.role, res.full_name, res.email, res.user_id, res.avatar_url);
    return res;
  },

  async loginWithGoogle(credential: string) {
    return this.googleLogin(credential);
  },

  async sendBookingConfirmationEmail(bookingId: string, recipientEmail?: string) {
    return request<{ success: boolean; message: string; recipient: string }>(`/bookings/${bookingId}/send-confirmation-email`, {
      method: "POST",
      body: JSON.stringify({ recipient_email: recipientEmail }),
    });
  },

  async getBookingEmailPreview(bookingId: string): Promise<string> {
    const token = getStoredToken();
    const res = await fetch(`${API_BASE_URL}/bookings/${bookingId}/email-preview`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new Error("Falha ao carregar preview do e-mail");
    return res.text();
  },


  async forgotPassword(email: string) {
    return request<{ message: string }>("/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email }),
    });
  },

  async resetPassword(token: string, password: string) {
    return request<{ message: string }>("/auth/reset-password", { method: "POST", body: JSON.stringify({ token, password }) });
  },

  async register(payload: { email: string; password: string; full_name: string; phone?: string }) {
    return request<User>("/auth/register", { method: "POST", body: JSON.stringify({ ...payload, role: "PLAYER" }) });
  },

  async getPublicPlans(): Promise<PublicPlan[]> {
    return request<PublicPlan[]>("/venues/platform/plans");
  },

  async getVenuePaymentOptions(venueId: string): Promise<{ pix: boolean; card: boolean; public_key: string | null }> {
    return request(`/payments/venues/${venueId}/options`);
  },

  // Operação da arena
  async getVenueBookings(params: { venue_id?: string; start_date?: string; end_date?: string; status?: string; q?: string; recurring?: boolean; limit?: number; offset?: number }): Promise<{ total: number; items: VenueBooking[] }> {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v !== undefined && v !== "" && qs.set(k, String(v)));
    return request(`/manager/bookings?${qs}`);
  },

  async getVenueCustomers(venueId?: string): Promise<VenueCustomer[]> {
    return request(`/manager/customers${venueId ? `?venue_id=${venueId}` : ""}`);
  },

  async createCounterBooking(payload: { court_id: string; start_time: string; end_time: string; customer_name: string; customer_phone?: string; payment_method: string; is_paid: boolean; notes?: string }): Promise<Booking> {
    return request("/bookings", { method: "POST", body: JSON.stringify({ ...payload, booking_type: "BALCAO_SINGLE" }) });
  },

  async createCourtBlock(venueId: string, courtId: string, payload: { start_time: string; end_time: string; reason?: string }): Promise<{ id: string }> {
    return request(`/manager/venues/${venueId}/courts/${courtId}/blocks`, { method: "POST", body: JSON.stringify(payload) });
  },

  async getClosures(venueId: string): Promise<VenueClosure[]> {
    return request(`/manager/venues/${venueId}/closures`);
  },

  async createClosure(venueId: string, payload: Omit<VenueClosure, "courts">): Promise<{ courts: number }> {
    return request(`/manager/venues/${venueId}/closures`, { method: "POST", body: JSON.stringify(payload) });
  },

  async deleteClosure(venueId: string, c: VenueClosure): Promise<unknown> {
    return request(`/manager/venues/${venueId}/closures?start_date=${c.start_date}&end_date=${c.end_date}`, { method: "DELETE" });
  },

  async deleteCourtBlock(venueId: string, courtId: string, blockId: string): Promise<unknown> {
    return request(`/manager/venues/${venueId}/courts/${courtId}/blocks/${blockId}`, { method: "DELETE" });
  },

  async recordBookingPayment(bookingId: string, method: string): Promise<unknown> {
    return request(`/manager/bookings/${bookingId}/record-payment`, { method: "POST", body: JSON.stringify({ payment_method: method }) });
  },

  async createRecurringBookings(payload: { court_id: string; start_time: string; end_time: string; weeks: number; customer_name: string; customer_phone?: string; notes?: string }): Promise<{ recurrence_id: string; created: number; amount_per_booking: number }> {
    return request("/manager/recurring-bookings", { method: "POST", body: JSON.stringify(payload) });
  },

  async cancelRecurringBookings(recurrenceId: string): Promise<{ success: boolean; cancelled: number }> {
    return request(`/manager/recurring-bookings/${recurrenceId}/cancel`, { method: "POST" });
  },

  async getCourtSlots(courtId: string, dateStr?: string): Promise<SlotAvailability[]> {
    const qs = dateStr ? `?target_date=${dateStr}` : "";
    return request<SlotAvailability[]>(`/venues/courts/${courtId}/slots${qs}`);
  },

  // Bookings
  async checkAvailability(courtId: string, startTime: string, endTime: string): Promise<{
    available: boolean;
    court_id: string;
    start_time: string;
    end_time: string;
    message?: string;
    is_own_hold?: boolean;
  }> {
    return request<{
      available: boolean;
      court_id: string;
      start_time: string;
      end_time: string;
      message?: string;
      is_own_hold?: boolean;
    }>("/bookings/check-availability", {
      method: "POST",
      body: JSON.stringify({
        court_id: courtId,
        start_time: startTime,
        end_time: endTime,
      }),
    });
  },

  async createBooking(courtId: string, startTime: string, endTime: string, bookingType: string = "ONLINE_SINGLE", notes?: string): Promise<Booking> {
    return request<Booking>("/bookings", {
      method: "POST",
      body: JSON.stringify({
        court_id: courtId,
        start_time: startTime,
        end_time: endTime,
        booking_type: bookingType,
        notes: notes,
      }),
    });
  },

  async getMyBookings(): Promise<Booking[]> {
    return request<Booking[]>("/bookings/me");
  },

  async cancelBooking(bookingId: string): Promise<Booking> {
    return request<Booking>(`/bookings/${bookingId}/cancel`, {
      method: "POST",
    });
  },

  // Manager
  async getManagerTimeline(dateStr?: string, venueId?: string): Promise<ManagerTimelineResponse> {
    const params = new URLSearchParams();
    if (dateStr) params.set("target_date", dateStr);
    if (venueId) params.set("venue_id", venueId);
    const qs = params.toString() ? `?${params.toString()}` : "";
    return request<ManagerTimelineResponse>(`/manager/timeline${qs}`);
  },

  async getManagerStats(venueId?: string): Promise<ManagerStats> {
    const qs = venueId ? `?venue_id=${encodeURIComponent(venueId)}` : "";
    return request<ManagerStats>(`/manager/stats${qs}`);
  },

  // Admin SaaS
  async getAdminMetrics(): Promise<AdminMetrics> {
    return request<AdminMetrics>("/admin/metrics");
  },

  async getAdminSubscriptions(status?: string, planTier?: string): Promise<AdminSubscription[]> {
    const query = new URLSearchParams();
    if (status) query.append("status", status);
    if (planTier) query.append("plan_tier", planTier);
    const qs = query.toString() ? `?${query.toString()}` : "";
    return request<AdminSubscription[]>(`/admin/subscriptions${qs}`);
  },

  async getAdminPlans(): Promise<AdminPlan[]> {
    return request<AdminPlan[]>("/admin/plans");
  },

  async createAdminPlan(payload: CreateAdminPlanPayload): Promise<AdminPlan> {
    return request<AdminPlan>("/admin/plans", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async updateAdminPlan(planId: string, payload: UpdateAdminPlanPayload): Promise<AdminPlan> {
    return request<AdminPlan>(`/admin/plans/${planId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  async toggleAdminPlanStatus(planId: string, isActive: boolean): Promise<any> {
    return request(`/admin/plans/${planId}/status?is_active=${isActive}`, {
      method: "PATCH",
    });
  },

  async updateSubscriptionContract(subscriptionId: string, payload: UpdateSubscriptionContractPayload): Promise<any> {
    return request(`/admin/subscriptions/${subscriptionId}/contract`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  async getAdminVenues(): Promise<AdminVenue[]> {
    return request<AdminVenue[]>("/admin/venues");
  },

  async createVenueWithOwner(payload: CreateVenueWithOwnerPayload): Promise<any> {
    return request("/admin/venues", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async updateVenue(venueId: string, payload: UpdateVenuePayload): Promise<any> {
    return request(`/admin/venues/${venueId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  async updateCourtPricing(courtId: string, payload: UpdateCourtPricingPayload): Promise<any> {
    return request(`/admin/courts/${courtId}/pricing`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  async addCourtToVenue(venueId: string, payload: UpdateCourtPricingPayload & { name: string; sport_type: string; surface: string; is_indoor?: boolean }): Promise<any> {
    const qs = new URLSearchParams({
      name: payload.name,
      sport_type: payload.sport_type,
      surface: payload.surface,
      is_indoor: String(payload.is_indoor || false),
    }).toString();
    return request(`/admin/venues/${venueId}/courts?${qs}`, {
      method: "POST",
      body: JSON.stringify({
        default_hourly_rate: payload.default_hourly_rate,
        discount_percentage: payload.discount_percentage,
        promo_badge: payload.promo_badge,
        promo_subtext: payload.promo_subtext,
        image_url: payload.image_url,
      }),
    });
  },

  async updateAdminVenueStatus(venueId: string, payload: { is_active?: boolean; is_published?: boolean }): Promise<any> {
    return request(`/admin/venues/${venueId}/status`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  async getVenueAuditImpact(venueId: string): Promise<VenueAuditImpact> {
    return request<VenueAuditImpact>(`/admin/venues/${venueId}/audit-impact`);
  },

  async suspendVenue(venueId: string): Promise<{ success: boolean; message: string }> {
    return request<{ success: boolean; message: string }>(`/admin/venues/${venueId}/suspend`, {
      method: "POST",
    });
  },

  async reactivateVenue(venueId: string): Promise<{ success: boolean; message: string }> {
    return request<{ success: boolean; message: string }>(`/admin/venues/${venueId}/reactivate`, {
      method: "POST",
    });
  },

  async archiveVenue(venueId: string): Promise<{ success: boolean; message: string }> {
    return request<{ success: boolean; message: string }>(`/admin/venues/${venueId}/archive`, {
      method: "POST",
    });
  },

  async deleteAdminVenue(venueId: string, permanent: boolean = false): Promise<any> {
    const qs = permanent ? "?permanent=true" : "";
    return request(`/admin/venues/${venueId}${qs}`, {
      method: "DELETE",
    });
  },

  async purgeVenueTestBookings(venueId: string): Promise<{ success: boolean; deleted_bookings: number; deleted_payments: number; message: string }> {
    return request<{ success: boolean; deleted_bookings: number; deleted_payments: number; message: string }>(
      `/admin/venues/${venueId}/purge-test-bookings`,
      { method: "POST" }
    );
  },

  async purgeAllTestBookings(): Promise<{ success: boolean; deleted_bookings: number; deleted_payments: number; message: string }> {
    return request<{ success: boolean; deleted_bookings: number; deleted_payments: number; message: string }>(
      `/admin/purge-all-test-bookings`,
      { method: "POST" }
    );
  },

  async resetMemberPassword(venueId: string, email: string): Promise<{ email: string; password: string }> {
    return request<{ email: string; password: string }>(`/admin/venues/${venueId}/member-password`, {
      method: "POST",
      body: JSON.stringify({ email }),
    });
  },

  async updateVenueOwner(venueId: string, newOwnerEmail: string): Promise<{ success: boolean; message: string }> {
    return request<{ success: boolean; message: string }>(`/admin/venues/${venueId}/owner`, {
      method: "PUT",
      body: JSON.stringify({ new_owner_email: newOwnerEmail }),
    });
  },

  async getSubscriptionContracts(subscriptionId: string): Promise<ContractHistory> {
    return request<ContractHistory>(`/admin/subscriptions/${subscriptionId}/contracts`);
  },

  async answerPlanOffer(offerId: string, payload: { accept: boolean; terms_version: string }, venueId?: string): Promise<SubscriptionContract> {
    const qs = venueId ? `?venue_id=${encodeURIComponent(venueId)}` : "";
    return request<SubscriptionContract>(`/manager/venues/current/subscription/offers/${offerId}${qs}`, { method: "POST", body: JSON.stringify(payload) });
  },

  async updateVenueCommercialPlan(
    venueId: string,
    payload: {
      plan_tier: string;
      custom_monthly_price?: number;
      custom_commission_percentage?: number;
      trial_days?: number;
      end_reason?: "CUSTOMER_REQUEST" | "PLATFORM_FAULT";
    }
  ): Promise<{ success: boolean; message: string }> {
    return request<{ success: boolean; message: string }>(`/admin/venues/${venueId}/commercial-plan`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  async getFinancialAudit(limit = 100): Promise<{ id: string; event_type: string; status: string; detail: string | null; booking_id: string | null; created_at: string }[]> {
    return request(`/admin/audit?limit=${limit}`);
  },

  // Arena Requests (Público e Super Admin)
  async createArenaRequest(payload: ArenaRequestCreatePayload): Promise<ArenaRequestSubmitResponse> {
    return request<ArenaRequestSubmitResponse>("/arena-requests", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async getAdminArenaRequests(statusFilter?: string): Promise<ArenaRequestItem[]> {
    const qs = statusFilter && statusFilter !== "ALL" ? `?status_filter=${statusFilter}` : "";
    return request<ArenaRequestItem[]>(`/arena-requests${qs}`);
  },

  async getAdminArenaRequest(requestId: string): Promise<ArenaRequestItem> {
    return request<ArenaRequestItem>(`/arena-requests/${requestId}`);
  },

  async updateArenaRequest(requestId: string, payload: Partial<ArenaRequestCreatePayload>): Promise<ArenaRequestItem> {
    return request<ArenaRequestItem>(`/arena-requests/${requestId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  async approveArenaRequest(requestId: string, payload?: { 
    decision_notes?: string; 
    admin_notes?: string; 
    plan_tier?: string;
    trial_days?: number;
    custom_monthly_price?: number;
    custom_commission_percentage?: number;
    courts_hourly_rate?: number; 
    default_hourly_rate?: number; 
    manager_password?: string;
    temporary_password?: string;
  }): Promise<any> {
    const bodyPayload = {
      decision_notes: payload?.decision_notes || payload?.admin_notes,
      plan_tier: payload?.plan_tier || "PRO",
      trial_days: payload?.trial_days,
      custom_monthly_price: payload?.custom_monthly_price,
      custom_commission_percentage: payload?.custom_commission_percentage,
      courts_hourly_rate: payload?.courts_hourly_rate ?? payload?.default_hourly_rate,
      manager_password: payload?.manager_password || payload?.temporary_password,
    };
    return request(`/arena-requests/${requestId}/approve`, {
      method: "POST",
      body: JSON.stringify(bodyPayload),
    });
  },

  async rejectArenaRequest(requestId: string, payload?: { decision_notes?: string; admin_notes?: string }): Promise<any> {
    const bodyPayload = {
      decision_notes: payload?.decision_notes || payload?.admin_notes,
    };
    return request(`/arena-requests/${requestId}/reject`, {
      method: "POST",
      body: JSON.stringify(bodyPayload),
    });
  },

  // WhatsApp Contacts
  async getPlatformWhatsAppContacts(): Promise<WhatsAppContact[]> {
    return request<WhatsAppContact[]>("/venues/platform/whatsapp-contacts");
  },

  async getVenueWhatsAppContacts(venueIdOrSlug: string): Promise<WhatsAppContact[]> {
    return request<WhatsAppContact[]>(`/venues/${venueIdOrSlug}/whatsapp-contacts`);
  },

  // Manager Venues & WhatsApp
  async getManagerVenues(): Promise<ManagerVenue[]> {
    return request<ManagerVenue[]>("/manager/venues");
  },

  async createManagerWhatsAppContact(venueId: string, payload: CreateWhatsAppContactPayload): Promise<WhatsAppContact> {
    return request<WhatsAppContact>(`/manager/venues/${venueId}/whatsapp-contacts`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async updateManagerWhatsAppContact(contactId: string, payload: UpdateWhatsAppContactPayload): Promise<WhatsAppContact> {
    return request<WhatsAppContact>(`/manager/whatsapp-contacts/${contactId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  async deleteManagerWhatsAppContact(contactId: string): Promise<{ success: boolean; message: string }> {
    return request<{ success: boolean; message: string }>(`/manager/whatsapp-contacts/${contactId}`, {
      method: "DELETE",
    });
  },

  // Admin WhatsApp
  async getAdminWhatsAppContacts(venueId?: string): Promise<WhatsAppContact[]> {
    const qs = venueId ? `?venue_id=${venueId}` : "";
    return request<WhatsAppContact[]>(`/admin/whatsapp-contacts${qs}`);
  },

  async createAdminWhatsAppContact(payload: CreateWhatsAppContactPayload): Promise<WhatsAppContact> {
    return request<WhatsAppContact>("/admin/whatsapp-contacts", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async updateAdminWhatsAppContact(contactId: string, payload: UpdateWhatsAppContactPayload): Promise<WhatsAppContact> {
    return request<WhatsAppContact>(`/admin/whatsapp-contacts/${contactId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  async deleteAdminWhatsAppContact(contactId: string): Promise<{ success: boolean; message: string }> {
    return request<{ success: boolean; message: string }>(`/admin/whatsapp-contacts/${contactId}`, {
      method: "DELETE",
    });
  },

  // Mercado Pago & Sistema de Pagamentos
  async createPaymentIntent(payload: {
    court_id: string;
    start_time: string;
    end_time: string;
    sport_type?: string;
    booking_type?: string;
    payment_method: "PIX" | "CREDIT_CARD";
    notes?: string;
    payer_cpf?: string;
    card_token?: string;
    card_brand?: string;
    card_last_four?: string;
  }): Promise<PaymentIntentResponse> {
    return request<PaymentIntentResponse>("/payments/create-intent", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async getPaymentStatus(bookingId: string): Promise<PaymentStatusResponse> {
    return request<PaymentStatusResponse>(`/payments/status/${bookingId}`);
  },

  async cancelPayment(bookingId: string): Promise<{ success: boolean; message: string }> {
    return request<{ success: boolean; message: string }>(`/payments/${bookingId}/cancel`, {
      method: "POST",
    });
  },

  async refundPayment(bookingId: string): Promise<{ success: boolean; message: string; refunded_amount: number }> {
    return request<{ success: boolean; message: string; refunded_amount: number }>(`/payments/${bookingId}/refund`, {
      method: "POST",
    });
  },

  async getManagerPaymentAccount(venueId?: string): Promise<ManagerPaymentAccount> {
    const qs = venueId ? `?venue_id=${venueId}` : "";
    return request<ManagerPaymentAccount>(`/payments/manager/account${qs}`);
  },

  async connectManagerPaymentAccount(venueId: string, code?: string): Promise<{ success: boolean; message: string; account_email?: string }> {
    return request<{ success: boolean; message: string; account_email?: string }>("/payments/manager/connect", {
      method: "POST",
      body: JSON.stringify({ venue_id: venueId, code, test_mode: true }),
    });
  },

  async disconnectManagerPaymentAccount(venueId: string): Promise<{ success: boolean; message: string }> {
    return request<{ success: boolean; message: string }>(`/payments/manager/disconnect?venue_id=${venueId}`, {
      method: "DELETE",
    });
  },

  async reconnectManagerPaymentAccount(venueId: string): Promise<{ success: boolean; message: string; connected?: boolean; account_email?: string; live_mode?: boolean }> {
    return request<{ success: boolean; message: string; connected?: boolean; account_email?: string; live_mode?: boolean }>("/payments/manager/reconnect", {
      method: "POST",
      body: JSON.stringify({ venue_id: venueId }),
    });
  },

  async testConfirmPayment(bookingId: string): Promise<{ success: boolean; booking_id: string; booking_status: string; payment_status: string; voucher_code: string }> {
    return request<{ success: boolean; booking_id: string; booking_status: string; payment_status: string; voucher_code: string }>(`/payments/test-confirm/${bookingId}`, {
      method: "POST",
    });
  },

  async getManagerFinancialOverview(venueId?: string, statusFilter?: string): Promise<ManagerFinancialOverview> {
    const params = new URLSearchParams();
    if (venueId) params.append("venue_id", venueId);
    if (statusFilter) params.append("status_filter", statusFilter);
    const qs = params.toString() ? `?${params.toString()}` : "";
    return request<ManagerFinancialOverview>(`/payments/manager/financial-overview${qs}`);
  },

  async getAdminFinancialOverview(): Promise<{ gmv_volume: number; platform_fee_revenue: number; total_paid_orders: number; connected_venues_count: number; payment_gateway: string }> {
    return request<{ gmv_volume: number; platform_fee_revenue: number; total_paid_orders: number; connected_venues_count: number; payment_gateway: string }>("/payments/admin/overview");
  },

  // Minha Arena & Manager Autonomy V5
  async getCurrentManagerVenue(venueId?: string): Promise<CurrentManagerVenue> {
    const qs = venueId ? `?venue_id=${encodeURIComponent(venueId)}` : "";
    return request<CurrentManagerVenue>(`/manager/venues/current${qs}`);
  },

  async updateCurrentManagerVenue(payload: Partial<CurrentManagerVenue>, venueId?: string): Promise<{ success: boolean; message: string; venue: any }> {
    const qs = venueId ? `?venue_id=${encodeURIComponent(venueId)}` : "";
    return request<{ success: boolean; message: string; venue: any }>(`/manager/venues/current${qs}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  async getCurrentOperatingHours(venueId?: string): Promise<OperatingHourItem[]> {
    const qs = venueId ? `?venue_id=${encodeURIComponent(venueId)}` : "";
    return request<OperatingHourItem[]>(`/manager/venues/current/operating-hours${qs}`);
  },

  async updateCurrentOperatingHours(hours: OperatingHourItem[], venueId?: string): Promise<{ success: boolean; message: string }> {
    const qs = venueId ? `?venue_id=${encodeURIComponent(venueId)}` : "";
    return request<{ success: boolean; message: string }>(`/manager/venues/current/operating-hours${qs}`, {
      method: "PUT",
      body: JSON.stringify({ hours }),
    });
  },

  async getCurrentCourts(venueId?: string): Promise<CourtDetail[]> {
    const qs = venueId ? `?venue_id=${encodeURIComponent(venueId)}` : "";
    return request<CourtDetail[]>(`/manager/venues/current/courts${qs}`);
  },

  async createCurrentCourt(payload: any, venueId?: string): Promise<{ success: boolean; message: string; court: any }> {
    const qs = venueId ? `?venue_id=${encodeURIComponent(venueId)}` : "";
    return request<{ success: boolean; message: string; court: any }>(`/manager/venues/current/courts${qs}`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async updateCurrentCourt(courtId: string, payload: any, venueId?: string): Promise<{ success: boolean; message: string; court: any }> {
    const qs = venueId ? `?venue_id=${encodeURIComponent(venueId)}` : "";
    return request<{ success: boolean; message: string; court: any }>(`/manager/venues/current/courts/${courtId}${qs}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  async deleteCurrentCourt(courtId: string, venueId?: string): Promise<{ success: boolean; message: string; action: string }> {
    const qs = venueId ? `?venue_id=${encodeURIComponent(venueId)}` : "";
    return request<{ success: boolean; message: string; action: string }>(`/manager/venues/current/courts/${courtId}${qs}`, {
      method: "DELETE",
    });
  },

  async getManagerInvoices(venueId?: string): Promise<ManagerInvoices> {
    return request<ManagerInvoices>(`/manager/venues/current/invoices${forVenue(venueId)}`);
  },
  async payInvoice(id: string, venueId?: string): Promise<SubscriptionInvoice> {
    return request<SubscriptionInvoice>(`/manager/venues/current/invoices/${id}/pix${forVenue(venueId)}`, { method: "POST" });
  },
  async refreshInvoice(id: string, venueId?: string): Promise<SubscriptionInvoice> {
    return request<SubscriptionInvoice>(`/manager/venues/current/invoices/${id}/refresh${forVenue(venueId)}`, { method: "POST" });
  },
  async startRecurring(venueId?: string): Promise<{ url: string }> {
    return request<{ url: string }>(`/manager/venues/current/recurring${forVenue(venueId)}`, { method: "POST" });
  },
  async stopRecurring(venueId?: string): Promise<{ status: string }> {
    return request<{ status: string }>(`/manager/venues/current/recurring${forVenue(venueId)}`, { method: "DELETE" });
  },
  async exportArenaData(venueId?: string): Promise<void> {
    return download(`/manager/venues/current/export${forVenue(venueId)}`, "arenago-dados.zip");
  },
  async downloadContractReceipt(contractId: string, venueId?: string): Promise<void> {
    return download(`/manager/venues/current/contracts/${contractId}/receipt${forVenue(venueId)}`, "comprovante-aceite-arenago.html");
  },
  async getAdminInvoices(): Promise<{ mode: string; invoices: AdminInvoice[] }> {
    return request<{ mode: string; invoices: AdminInvoice[] }>("/admin/invoices");
  },
  async closeInvoice(id: string, payload: { action: "settle" | "waive"; note: string }): Promise<SubscriptionInvoice> {
    return request<SubscriptionInvoice>(`/admin/invoices/${id}/close`, { method: "POST", body: JSON.stringify(payload) });
  },

  async getCurrentSubscription(venueId?: string): Promise<ManagerSubscription> {
    const qs = venueId ? `?venue_id=${encodeURIComponent(venueId)}` : "";
    return request<ManagerSubscription>(`/manager/venues/current/subscription${qs}`);
  },

  async getCurrentEmployees(venueId?: string): Promise<ManagerEmployee[]> {
    const qs = venueId ? `?venue_id=${encodeURIComponent(venueId)}` : "";
    return request<ManagerEmployee[]>(`/manager/venues/current/employees${qs}`);
  },

  async addCurrentEmployee(payload: { email: string; full_name: string; phone?: string; role?: string }, venueId?: string): Promise<any> {
    const qs = venueId ? `?venue_id=${encodeURIComponent(venueId)}` : "";
    return request<any>(`/manager/venues/current/employees${qs}`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async removeCurrentEmployee(userId: string, venueId?: string): Promise<{ success: boolean; message: string }> {
    const qs = venueId ? `?venue_id=${encodeURIComponent(venueId)}` : "";
    return request<{ success: boolean; message: string }>(`/manager/venues/current/employees/${userId}${qs}`, {
      method: "DELETE",
    });
  },

  async getPublicationChecklist(venueId?: string): Promise<PublicationChecklist> {
    const qs = venueId ? `?venue_id=${encodeURIComponent(venueId)}` : "";
    return request<PublicationChecklist>(`/manager/venues/current/checklist${qs}`);
  },

  async togglePublication(venueId?: string): Promise<{ success: boolean; is_published: boolean; message: string }> {
    const qs = venueId ? `?venue_id=${encodeURIComponent(venueId)}` : "";
    return request<{ success: boolean; is_published: boolean; message: string }>(`/manager/venues/current/publish${qs}`, {
      method: "POST",
    });
  },

  async getManagerProfile(): Promise<ManagerProfile> {
    return request<ManagerProfile>("/manager/profile");
  },

  async updateManagerProfile(payload: { full_name?: string; phone?: string }): Promise<any> {
    return request<any>("/manager/profile", {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  // Media upload & management
  async uploadMediaAsset(file: File, assetType: "LOGO" | "COVER" | "GALLERY" | "COURT", venueId: string, courtId?: string): Promise<MediaAssetResponse> {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("asset_type", assetType);
    formData.append("venue_id", venueId);
    if (courtId) formData.append("court_id", courtId);

    return request<MediaAssetResponse>("/media/upload", {
      method: "POST",
      body: formData,
    });
  },

  async deleteMediaAsset(assetId: string): Promise<{ success: boolean; message: string }> {
    return request<{ success: boolean; message: string }>(`/media/${assetId}`, {
      method: "DELETE",
    });
  },

  async listCourtImages(courtId: string): Promise<CourtImageItem[]> {
    return request<CourtImageItem[]>(`/media/courts/${courtId}/images`);
  },

  async setPrimaryCourtImage(courtId: string, imageId: string): Promise<{ success: boolean; message: string }> {
    return request<{ success: boolean; message: string }>(`/media/courts/${courtId}/images/${imageId}/primary`, {
      method: "PUT",
    });
  },

  async reorderCourtImages(courtId: string, imageIds: string[]): Promise<{ success: boolean; message: string }> {
    return request<{ success: boolean; message: string }>(`/media/courts/${courtId}/images/reorder`, {
      method: "PUT",
      body: JSON.stringify({ image_ids: imageIds }),
    });
  },

  async deleteCourtImage(courtId: string, imageId: string): Promise<{ success: boolean; message: string }> {
    return request<{ success: boolean; message: string }>(`/media/courts/${courtId}/images/${imageId}`, {
      method: "DELETE",
    });
  },

  async listVenueGallery(venueId: string): Promise<MediaAssetResponse[]> {
    return request<MediaAssetResponse[]>(`/media/venues/${venueId}/gallery`);
  },

  async getManagerAnalytics(params?: {
    venue_id?: string;
    period?: string;
    start_date?: string;
    end_date?: string;
    court_id?: string;
    sport_type?: string;
    payment_method?: string;
    compare_previous?: boolean;
  }): Promise<ManagerAnalyticsResponse> {
    const query = new URLSearchParams();
    if (params?.venue_id) query.append("venue_id", params.venue_id);
    if (params?.period) query.append("period", params.period);
    if (params?.start_date) query.append("start_date", params.start_date);
    if (params?.end_date) query.append("end_date", params.end_date);
    if (params?.court_id) query.append("court_id", params.court_id);
    if (params?.sport_type) query.append("sport_type", params.sport_type);
    if (params?.payment_method) query.append("payment_method", params.payment_method);
    if (params?.compare_previous !== undefined) query.append("compare_previous", String(params.compare_previous));

    const qs = query.toString() ? `?${query.toString()}` : "";
    return request<ManagerAnalyticsResponse>(`/manager/analytics${qs}`);
  },
};

export interface ManagerAnalyticsKPICard {
  value: number;
  previous_value: number;
  growth_percentage: number;
  formatted_value: string;
}

export interface ManagerAnalyticsKPIs {
  gross_revenue: ManagerAnalyticsKPICard;
  net_revenue: ManagerAnalyticsKPICard;
  mercadopago_fees: ManagerAnalyticsKPICard;
  arenago_commissions: ManagerAnalyticsKPICard;
  refunds_total: ManagerAnalyticsKPICard;
  confirmed_bookings: ManagerAnalyticsKPICard;
  pending_bookings: ManagerAnalyticsKPICard;
  cancelled_bookings: ManagerAnalyticsKPICard;
  occupancy_rate: ManagerAnalyticsKPICard;
  average_ticket: ManagerAnalyticsKPICard;
  new_customers: ManagerAnalyticsKPICard;
  recurring_customers: ManagerAnalyticsKPICard;
}

export interface ManagerAnalyticsCharts {
  revenue_evolution: { date: string; label: string; gross: number; net: number; refunds: number }[];
  bookings_by_period: { date: string; label: string; confirmed: number; cancelled: number; pending: number }[];
  revenue_by_court: { court_id: string; court_name: string; revenue: number; percentage: number }[];
  most_booked_sports: { sport: string; label: string; bookings_count: number; percentage: number }[];
  payment_methods: { method: string; label: string; total_amount: number; count: number; percentage: number }[];
  demand_heatmap: { day_of_week: number; day_name: string; hour: number; hour_label: string; bookings_count: number; intensity: number }[];
  period_comparison: { current_gross: number; previous_gross: number; current_bookings: number; previous_bookings: number; growth_rate: number };
  cancellations_refunds: { cancelled_count: number; refunded_count: number; refunded_amount: number; cancellation_rate: number };
  court_ranking: { court_id: string; court_name: string; bookings_count: number; revenue: number; hours_used: number }[];
}

export interface ManagerAnalyticsResponse {
  period: string;
  start_date: string;
  end_date: string;
  comparison_start_date: string;
  comparison_end_date: string;
  venue_id: string;
  venue_name: string;
  environment: "LIVE" | "SANDBOX" | string;
  includes_test_payments?: boolean;
  timezone: string;
  kpis: ManagerAnalyticsKPIs;
  charts: ManagerAnalyticsCharts;
  filters_applied: {
    court_id?: string | null;
    sport_type?: string | null;
    payment_method?: string | null;
  };
}

export interface PaymentIntentResponse {
  booking_id: string;
  payment_id: string;
  amount: number;
  status: string;
  payment_method: string;
  pix_qr_code?: string;
  pix_code?: string;
  expires_at?: string;
  venue_name: string;
  court_name: string;
  date_formatted: string;
  time_range: string;
}

export interface PaymentStatusResponse {
  booking_id: string;
  booking_status: string;
  payment_status: string;
  is_confirmed: boolean;
  amount: number;
  payment_method?: string;
  pix_code?: string;
  pix_qr_code?: string;
  expires_at?: string;
  paid_at?: string;
  voucher_code?: string;
}

export interface ManagerFinancialOverview {
  metrics: {
    gross_revenue: number;
    net_revenue: number;
    platform_fees: number;
    count_paid: number;
    count_pending: number;
    count_refunded: number;
    total_transactions: number;
  };
  transactions: {
    payment_id: string;
    booking_id: string;
    booking_code: string;
    amount: number;
    platform_fee: number;
    gateway_fee?: number;
    net_amount: number;
    payment_method: string;
    status: string;
    fee_status?: "SETTLED" | "ESTIMATED" | "WAIVED" | string;
    payer_name: string;
    payer_email: string;
    court_name: string;
    start_time: string;
    end_time: string;
    paid_at?: string;
    created_at: string;
    mp_payment_id?: string;
    is_simulated?: boolean;
    is_sandbox?: boolean;
    live_mode?: boolean;
  }[];
}

export interface VenueAuditImpact {
  venue_id: string;
  venue_name: string;
  is_active: boolean;
  is_published: boolean;
  courts_count: number;
  bookings_count: number;
  payments_count: number;
  members_count: number;
  has_financial_history: boolean;
  recommended_action: "ARCHIVE" | "PERMANENT_DELETE_ALLOWED";
  warning: string;
}

export interface ManagerPaymentAccount {
  venue_id?: string;
  venue_name?: string;
  connected: boolean;
  status?: string;
  account_email?: string;
  account_name?: string;
  public_key?: string;
  live_mode?: boolean;
  sandbox_mode?: boolean;
  connected_at?: string;
  auth_url?: string;
}

