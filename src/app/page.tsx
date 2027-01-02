"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { LicenseRedeemBox } from "@/components/LicenseRedeemBox";
import { TireStorageTab, type TireStorageItem } from "@/components/TireStorageTab";
import {
  JobCategorySection,
  normalizeJobDetails,
  type JobCategory,
  type JobDetails,
} from "@/components/JobCategorySection";

type Status = "scheduled" | "in_progress" | "ready" | "completed" | "cancelled";

type ToastKind = "success" | "error" | "info";

interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}

const ADMIN_EMAILS = ["natgab3107@gmail.com"];
const SUPPORT_EMAIL = "warsztat.app.support@gmail.com";

interface Bay {
  id: string;
  name: string;
  color: string;
}

interface WorkshopBilling {
  plan: string;
  subscription_status: string;
  trial_ends_at: string | null;
  current_period_end: string | null;
}

interface AdminWorkshopRow {
  id: string;
  owner_id: string;
  owner_email: string;
  name: string;
  plan: string;
  subscription_status: string;
  current_period_end: string | null;
}

interface AdminLicenseKeyRow {
  id: string;
  code: string;
  plan: string;
  duration_days: number;
  is_active: boolean;
  used_by: string | null;
  used_by_email: string | null;
  used_at: string | null;
  created_at: string;
}

interface Appointment {
  id: string;
  date: string;
  time: string;
  duration_min: number;
  bay_id: string | null;
  status: Status;
  category: JobCategory;
  details: JobDetails;
  customer_name: string;
  phone: string;
  plate: string;
  vehicle: string;
  service_name: string;
  tire_info: string;
  notes: string;
  labor_cost: number;
  parts_cost: number;
  discount: number;
}

const DEFAULT_BAYS = [
  { name: "Podnośnik 1", color: "#3b82f6" },
  { name: "Podnośnik 2", color: "#06b6d4" },
  { name: "Wulkanizacja / Wyważarka", color: "#f59e0b" },
];

const STATUS_META: Record<Status, { label: string; hint: string; badge: string }> = {
  scheduled: {
    label: "Umówione",
    hint: "Wizyta zaplanowana w kalendarzu, auto jeszcze nie przyjęte.",
    badge: "bg-sky-500/12 text-sky-300 border-sky-500/30",
  },
  in_progress: {
    label: "W trakcie",
    hint: "Auto jest aktualnie na stanowisku.",
    badge: "bg-amber-500/12 text-amber-300 border-amber-500/30",
  },
  ready: {
    label: "Do odbioru",
    hint: "Prace zakończone — można dzwonić lub wysłać SMS do klienta.",
    badge: "bg-emerald-500/12 text-emerald-300 border-emerald-500/30",
  },
  completed: {
    label: "Wydane",
    hint: "Klient odebrał pojazd i zlecenie jest zamknięte.",
    badge: "bg-zinc-500/15 text-zinc-300 border-zinc-600/40",
  },
  cancelled: {
    label: "Anulowane",
    hint: "Nie wlicza się do sumy kosztów ani kolizji stanowisk.",
    badge: "bg-rose-500/12 text-rose-300 border-rose-500/30",
  },
};

const TIRE_SERVICE_LABEL: Record<string, string> = {
  przekladka_opon: "Przekładka opon",
  przekladka_kol: "Przekładka całych kół",
  wywazanie: "Samo wyważanie",
  naprawa: "Naprawa opony",
};

const QUICK_NOTE_TAGS = [
  "odkręcane śruby",
  "brak osłony",
  "klient czeka",
  "uwaga na TPMS",
];

const WEEKDAY_SHORT = ["Pn", "Wt", "Śr", "Cz", "Pt", "Sb"];

const INPUT_CLASS =
  "w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 outline-none transition duration-150 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20";

const BTN_PRIMARY =
  "rounded-xl bg-blue-600 text-white shadow-md shadow-blue-600/20 transition duration-150 hover:bg-blue-500 active:scale-[0.98] disabled:opacity-50";

const BTN_AMBER =
  "rounded-xl bg-amber-500 text-zinc-950 shadow-md shadow-amber-500/15 transition duration-150 hover:bg-amber-400 active:scale-[0.98] disabled:opacity-50";

const BTN_GHOST =
  "rounded-xl border border-zinc-800 bg-zinc-900/80 text-zinc-300 transition duration-150 hover:border-zinc-600 hover:bg-zinc-800 hover:text-white active:scale-[0.98] disabled:opacity-40";

function formatDateToISO(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function shiftISODate(dateISO: string, days: number, fallbackISO = ""): string {
  const source = dateISO || fallbackISO;
  if (!source) return "";
  const base = new Date(`${source}T12:00:00`);
  base.setDate(base.getDate() + days);
  return formatDateToISO(base);
}

function getWeekDates(baseISO: string, fallbackISO = ""): string[] {
  const source = baseISO || fallbackISO;
  if (!source) return [];
  const d = new Date(`${source}T12:00:00`);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return Array.from({ length: 6 }, (_, i) => {
    const next = new Date(d);
    next.setDate(d.getDate() + i);
    return formatDateToISO(next);
  });
}

function parseTimeToMinutes(timeStr: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec((timeStr || "").trim());
  if (!match) return 0;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

function formatMinutesToTime(totalMin: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 45, totalMin));
  const h = String(Math.floor(clamped / 60)).padStart(2, "0");
  const m = String(clamped % 60).padStart(2, "0");
  return `${h}:${m}`;
}

function normalizePlate(plate: string): string {
  return plate.replace(/\s+/g, "").toUpperCase().trim();
}

function cleanPhoneForHref(phone: string): string {
  return phone.replace(/[^\d+]/g, "");
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

function calcTotal(a: Pick<Appointment, "labor_cost" | "parts_cost" | "discount">) {
  return Math.max(
    0,
    (Number(a.labor_cost) || 0) + (Number(a.parts_cost) || 0) - (Number(a.discount) || 0)
  );
}

function formatTireSummary(item: Appointment): string {
  const tire = item.details?.tire;
  if (!tire) return item.tire_info;
  const parts: string[] = [];
  if (tire.tire_size) parts.push(tire.tire_size);
  parts.push(tire.rim_type === "stal" ? "stalówki" : "alu");
  parts.push(TIRE_SERVICE_LABEL[tire.service_type] ?? tire.service_type);
  if (tire.has_tpms) parts.push("TPMS");
  if (tire.storage) parts.push("przechowalnia");
  return parts.join(" • ");
}

function hasActiveLicense(billing: WorkshopBilling | null): boolean {
  if (!billing) return false;
  return (
    billing.plan === "pro" ||
    billing.subscription_status === "active" ||
    billing.subscription_status === "trialing"
  );
}

function AuthBackgroundPreview() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 overflow-hidden select-none"
    >
      <div
        className="absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            "linear-gradient(to right, rgba(82,82,91,0.35) 1px, transparent 1px), linear-gradient(to bottom, rgba(82,82,91,0.35) 1px, transparent 1px)",
          backgroundSize: "44px 44px",
        }}
      />
      <div className="absolute -top-24 left-1/4 h-96 w-96 rounded-full bg-blue-600/20 blur-3xl" />
      <div className="absolute right-1/5 bottom-0 h-[26rem] w-[26rem] rounded-full bg-amber-500/15 blur-3xl" />
      <div className="absolute inset-0 bg-gradient-to-b from-zinc-950/60 via-zinc-950/80 to-zinc-950" />
    </div>
  );
}

export default function WarsztatCalendarPage() {
  const [authLoading, setAuthLoading] = useState(true);
  const [user, setUser] = useState<User | null>(null);

  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authMsg, setAuthMsg] = useState("");
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [workshopName, setWorkshopName] = useState("Mój Warsztat");
  const [billing, setBilling] = useState<WorkshopBilling | null>(null);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [paymentBanner, setPaymentBanner] = useState<"success" | "cancel" | null>(null);

  const [tireStorageEnabled, setTireStorageEnabled] = useState(false);
  const [tireStorageItems, setTireStorageItems] = useState<TireStorageItem[]>([]);

  const [bays, setBays] = useState<Bay[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastSeq = useRef(1);

  const pushToast = useCallback((kind: ToastKind, message: string) => {
    const id = toastSeq.current++;
    setToasts((prev) => [...prev.slice(-3), { id, kind, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3800);
  }, []);

  const [todayISO, setTodayISO] = useState<string>("");
  const [selectedDate, setSelectedDate] = useState<string>("");
  const [calendarView, setCalendarView] = useState<"day" | "week">("day");
  const [draggedApptId, setDraggedApptId] = useState<string | null>(null);
  const [dragOverDate, setDragOverDate] = useState<string | null>(null);

  const [selectedBayFilter, setSelectedBayFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<"all" | JobCategory>("all");
  const [quickDayFilter, setQuickDayFilter] = useState<"all" | "ready" | "unpaid">("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [activeTab, setActiveTab] = useState<
    "calendar" | "history" | "storage" | "settings" | "admin"
  >("calendar");

  const [adminWorkshops, setAdminWorkshops] = useState<AdminWorkshopRow[]>([]);
  const [adminKeys, setAdminKeys] = useState<AdminLicenseKeyRow[]>([]);
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminMsg, setAdminMsg] = useState("");
  const [genCount, setGenCount] = useState(1);
  const [genDays, setGenDays] = useState(30);
  const [grantEmail, setGrantEmail] = useState("");
  const [grantDays, setGrantDays] = useState(30);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [modalOpen, setModalOpen] = useState<boolean>(false);

  const [form, setForm] = useState<Omit<Appointment, "id">>({
    date: "",
    time: "09:00",
    duration_min: 60,
    bay_id: null,
    status: "scheduled",
    category: "mechanika",
    details: { tasks: [] },
    customer_name: "",
    phone: "",
    plate: "",
    vehicle: "",
    service_name: "",
    tire_info: "",
    notes: "",
    labor_cost: 0,
    parts_cost: 0,
    discount: 0,
  });

  const [newBayName, setNewBayName] = useState("");
  const [newBayColor, setNewBayColor] = useState("#10b981");

  const isAdmin = Boolean(user?.email && ADMIN_EMAILS.includes(user.email.toLowerCase()));

  useEffect(() => {
    const now = new Date();
    const iso = formatDateToISO(now);
    setTodayISO(iso);
    setSelectedDate((prev) => prev || iso);

    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const p = params.get("payment");
      if (p === "success" || p === "cancel") {
        setPaymentBanner(p);
        window.history.replaceState({}, "", window.location.pathname);
      }
    }

    supabase.auth.getSession().then(({ data }) => {
      setUser(data.session?.user ?? null);
      setAuthLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
      setAuthLoading(false);
    });

    return () => {
      listener.subscription.unsubscribe();
    };
  }, []);

  const loadUserData = useCallback(
    async (u: User) => {
      setDataLoading(true);
      try {
        const { data: ws, error: wsError } = await supabase
          .from("workshops")
          .select(
            "id, name, plan, subscription_status, trial_ends_at, current_period_end, tire_storage_enabled"
          )
          .eq("owner_id", u.id)
          .maybeSingle();

        if (wsError) {
          pushToast("error", "Nie udało się pobrać ustawień warsztatu.");
        }

        let storageOn = false;

        if (!ws) {
          const { error: insErr } = await supabase.from("workshops").insert({
            owner_id: u.id,
            name: "Mój Warsztat",
            plan: "free",
            subscription_status: "inactive",
            trial_ends_at: null,
            tire_storage_enabled: false,
          });
          if (insErr) pushToast("error", "Błąd tworzenia profilu warsztatu.");
          setWorkshopName("Mój Warsztat");
          setBilling({
            plan: "free",
            subscription_status: "inactive",
            trial_ends_at: null,
            current_period_end: null,
          });
          setTireStorageEnabled(false);
        } else {
          setWorkshopName(ws.name || "Mój Warsztat");
          setBilling({
            plan: ws.plan || "free",
            subscription_status: ws.subscription_status || "inactive",
            trial_ends_at: ws.trial_ends_at ?? null,
            current_period_end: ws.current_period_end ?? null,
          });
          storageOn = Boolean(ws.tire_storage_enabled);
          setTireStorageEnabled(storageOn);
        }

        if (storageOn) {
          const { data: stored, error: stErr } = await supabase
            .from("tire_storage")
            .select("*")
            .eq("owner_id", u.id)
            .order("created_at", { ascending: false });
          if (stErr) {
            pushToast("error", "Nie udało się pobrać przechowalni opon.");
          } else {
            setTireStorageItems((stored || []) as TireStorageItem[]);
          }
        } else {
          setTireStorageItems([]);
        }

        let { data: loadedBays } = await supabase
          .from("bays")
          .select("id, name, color")
          .eq("owner_id", u.id)
          .order("created_at", { ascending: true });

        if (!loadedBays || loadedBays.length === 0) {
          const { data: created } = await supabase
            .from("bays")
            .insert(DEFAULT_BAYS.map((b) => ({ ...b, owner_id: u.id })))
            .select("id, name, color");
          loadedBays = created || [];
        }
        setBays(loadedBays);

        const { data: loadedAppts, error: apptErr } = await supabase
          .from("appointments")
          .select("*")
          .eq("owner_id", u.id)
          .order("date", { ascending: false });

        if (apptErr) {
          pushToast("error", "Nie udało się pobrać wizyt z chmury.");
        }

        setAppointments(
          (loadedAppts || []).map((a) => {
            const category: JobCategory =
              a.category === "wulkanizacja" ? "wulkanizacja" : "mechanika";
            return {
              id: a.id,
              date: a.date,
              time: a.time,
              duration_min: Number(a.duration_min) || 60,
              bay_id: a.bay_id,
              status: a.status as Status,
              category,
              details: normalizeJobDetails(category, a.details),
              customer_name: a.customer_name || "",
              phone: a.phone || "",
              plate: a.plate || "",
              vehicle: a.vehicle || "",
              service_name: a.service_name || "",
              tire_info: a.tire_info || "",
              notes: a.notes || "",
              labor_cost: Number(a.labor_cost) || 0,
              parts_cost: Number(a.parts_cost) || 0,
              discount: Number(a.discount) || 0,
            };
          })
        );
      } finally {
        setDataLoading(false);
      }
    },
    [pushToast]
  );

  useEffect(() => {
    if (user) {
      loadUserData(user);
    } else {
      setBilling(null);
      setBays([]);
      setAppointments([]);
      setTireStorageItems([]);
      setTireStorageEnabled(false);
      setActiveTab("calendar");
    }
  }, [user, loadUserData]);

  const loadAdminData = useCallback(async () => {
    if (!isAdmin) return;
    setAdminLoading(true);
    setAdminMsg("");
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) return;

      const res = await fetch("/api/admin/licenses", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setAdminMsg(data?.error || "Błąd ładowania panelu admina.");
        return;
      }
      setAdminWorkshops(data.workshops || []);
      setAdminKeys(data.keys || []);
    } finally {
      setAdminLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (isAdmin && activeTab === "admin") {
      loadAdminData();
    }
  }, [isAdmin, activeTab, loadAdminData]);

  async function callAdminAction(payload: Record<string, unknown>, successMsg: string) {
    setAdminMsg("");
    setAdminLoading(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) return;

      const res = await fetch("/api/admin/licenses", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setAdminMsg(data?.error || "Operacja nie powiodła się.");
        return;
      }
      setAdminMsg(successMsg);
      await loadAdminData();
      if (user) await loadUserData(user);
    } finally {
      setAdminLoading(false);
    }
  }

  async function toggleTireStorageModule(enabled: boolean) {
    if (!user) return;
    const prev = tireStorageEnabled;
    setTireStorageEnabled(enabled);

    const { error } = await supabase
      .from("workshops")
      .update({ tire_storage_enabled: enabled })
      .eq("owner_id", user.id);

    if (error) {
      setTireStorageEnabled(prev);
      pushToast("error", "Nie udało się zapisać ustawienia przechowalni w bazie.");
      return;
    }

    pushToast(
      "success",
      enabled ? "Włączono zakładkę Przechowalnia." : "Wyłączono zakładkę Przechowalnia."
    );

    if (!enabled && activeTab === "storage") {
      setActiveTab("calendar");
    }
    if (enabled) {
      const { data: stored } = await supabase
        .from("tire_storage")
        .select("*")
        .eq("owner_id", user.id)
        .order("created_at", { ascending: false });
      setTireStorageItems((stored || []) as TireStorageItem[]);
    }
  }

  async function moveAppointmentToDate(id: string, targetDate: string) {
    if (!user || !targetDate) return;
    const current = appointments.find((a) => a.id === id);
    if (!current || current.date === targetDate) return;

    const prev = appointments;
    setAppointments((list) =>
      list.map((a) => (a.id === id ? { ...a, date: targetDate } : a))
    );

    const { error } = await supabase
      .from("appointments")
      .update({ date: targetDate })
      .eq("id", id)
      .eq("owner_id", user.id);

    if (error) {
      setAppointments(prev);
      pushToast("error", "Nie udało się przenieść wizyty na inny dzień.");
    } else {
      pushToast("success", `Przeniesiono wizytę na ${targetDate}.`);
    }
  }

  async function handleSubscribe() {
    if (!user?.id || !user?.email) return;
    setCheckoutLoading(true);
    try {
      const res = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: user.id, email: user.email }),
      });
      const data = await res.json();
      if (data?.url) {
        window.location.href = data.url;
      } else {
        pushToast("error", data?.error || "Nie udało się otworzyć płatności Stripe.");
      }
    } finally {
      setCheckoutLoading(false);
    }
  }

  async function handleAuth(e: React.FormEvent) {
    e.preventDefault();
    setAuthMsg("");
    setAuthSubmitting(true);
    try {
      if (authMode === "register") {
        const { error } = await supabase.auth.signUp({ email, password });
        if (error) setAuthMsg(error.message);
        else setAuthMsg("Konto utworzone! Jeśli wymaga potwierdzenia e-mail, sprawdź skrzynkę.");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) setAuthMsg(error.message);
      }
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleLogout() {
    await supabase.auth.signOut();
  }

  async function saveWorkshopName() {
    if (!user) return;
    const nextName = workshopName.trim() || "Mój Warsztat";
    const { error } = await supabase
      .from("workshops")
      .update({ name: nextName })
      .eq("owner_id", user.id);
    if (error) {
      pushToast("error", "Nie udało się zapisać nazwy warsztatu.");
    } else {
      setWorkshopName(nextName);
      pushToast("success", "Zapisano nazwę warsztatu.");
    }
  }

  async function addBay(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !newBayName.trim()) return;
    const { data, error } = await supabase
      .from("bays")
      .insert({ owner_id: user.id, name: newBayName.trim(), color: newBayColor })
      .select("id, name, color")
      .single();
    if (error) {
      pushToast("error", "Nie udało się dodać stanowiska.");
      return;
    }
    if (data) {
      setBays((prev) => [...prev, data]);
      setNewBayName("");
      pushToast("success", `Dodano stanowisko: ${data.name}.`);
    }
  }

  async function removeBay(id: string) {
    if (bays.length <= 1) return;
    const { error } = await supabase.from("bays").delete().eq("id", id);
    if (error) {
      pushToast("error", "Nie udało się usunąć stanowiska.");
      return;
    }
    setBays((prev) => prev.filter((b) => b.id !== id));
    if (selectedBayFilter === id) setSelectedBayFilter("all");
    pushToast("info", "Usunięto stanowisko.");
  }

  function openNewModal(
    defaultCategory: JobCategory = "mechanika",
    defaultBayId?: string,
    defaultDate?: string
  ) {
    setEditingId(null);
    setConfirmDelete(false);
    setForm({
      date: defaultDate || selectedDate || todayISO,
      time: "09:00",
      duration_min: 60,
      bay_id: defaultBayId || bays[0]?.id || null,
      status: "scheduled",
      category: defaultCategory,
      details:
        defaultCategory === "wulkanizacja"
          ? {
              tire: {
                tire_size: "",
                rim_type: "alu",
                service_type: "przekladka_opon",
                has_tpms: false,
                storage: false,
              },
            }
          : { tasks: [] },
      customer_name: "",
      phone: "",
      plate: "",
      vehicle: "",
      service_name: "",
      tire_info: "",
      notes: "",
      labor_cost: 0,
      parts_cost: 0,
      discount: 0,
    });
    setModalOpen(true);
  }

  function openEditModal(item: Appointment) {
    setEditingId(item.id);
    setConfirmDelete(false);
    const { id: _id, ...rest } = item;
    setForm({
      ...rest,
      details: normalizeJobDetails(rest.category, rest.details),
    });
    setModalOpen(true);
  }

  function duplicateCurrentForm(dayOffset = 0) {
    setEditingId(null);
    setConfirmDelete(false);
    setForm((f) => ({
      ...f,
      date: dayOffset ? shiftISODate(f.date, dayOffset, todayISO) : f.date,
      status: "scheduled",
      details: normalizeJobDetails(f.category, f.details),
    }));
    pushToast("info", dayOffset ? "Sklonowano wizytę na jutro." : "Zduplikowano formularz.");
  }

  function appendNoteTag(tag: string) {
    setForm((f) => {
      const current = f.notes.trim();
      if (!current) return { ...f, notes: tag };
      const parts = current.split("•").map((p) => p.trim().toLowerCase());
      if (parts.includes(tag.toLowerCase())) return f;
      return { ...f, notes: `${current} • ${tag}` };
    });
  }

  async function saveAppointment(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;

    const computedServiceName =
      form.service_name.trim() ||
      (form.category === "wulkanizacja"
        ? TIRE_SERVICE_LABEL[form.details.tire?.service_type || "przekladka_opon"]
        : form.details.tasks?.[0]?.text || form.plate.trim() || "Zlecenie");

    const computedTireInfo =
      form.category === "wulkanizacja"
        ? formatTireSummary({ ...form, id: editingId || "" })
        : form.tire_info;

    setSaving(true);
    try {
      const effectiveDate = form.date || todayISO || formatDateToISO(new Date());
      const payload = {
        owner_id: user.id,
        date: effectiveDate,
        time: form.time,
        duration_min: Number(form.duration_min) || 60,
        bay_id: form.bay_id || null,
        status: form.status,
        category: form.category,
        details: form.details,
        customer_name: form.customer_name,
        phone: form.phone,
        plate: form.plate.toUpperCase().trim(),
        vehicle: form.vehicle,
        service_name: computedServiceName,
        tire_info: computedTireInfo,
        notes: form.notes,
        labor_cost: Number(form.labor_cost) || 0,
        parts_cost: Number(form.parts_cost) || 0,
        discount: Number(form.discount) || 0,
      };

      if (editingId) {
        const { data, error } = await supabase
          .from("appointments")
          .update(payload)
          .eq("id", editingId)
          .select("*")
          .single();
        if (error) {
          pushToast("error", "Nie udało się zapisać zmian wizyty.");
          return;
        }
        if (data) {
          const normalized: Appointment = {
            ...data,
            category: data.category === "wulkanizacja" ? "wulkanizacja" : "mechanika",
            details: normalizeJobDetails(
              data.category === "wulkanizacja" ? "wulkanizacja" : "mechanika",
              data.details
            ),
          };
          setAppointments((prev) => prev.map((x) => (x.id === editingId ? normalized : x)));
          pushToast("success", "Zaktualizowano wizytę.");
        }
      } else {
        const { data, error } = await supabase
          .from("appointments")
          .insert(payload)
          .select("*")
          .single();
        if (error) {
          pushToast("error", "Nie udało się dodać wizyty.");
          return;
        }
        if (data) {
          const normalized: Appointment = {
            ...data,
            category: data.category === "wulkanizacja" ? "wulkanizacja" : "mechanika",
            details: normalizeJobDetails(
              data.category === "wulkanizacja" ? "wulkanizacja" : "mechanika",
              data.details
            ),
          };
          setAppointments((prev) => [normalized, ...prev]);
          pushToast("success", "Dodano nową wizytę.");
        }
      }
      setSelectedDate(payload.date);
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  }

  async function deleteAppointment(id: string) {
    const { error } = await supabase.from("appointments").delete().eq("id", id);
    if (error) {
      pushToast("error", "Nie udało się usunąć wizyty.");
      return;
    }
    setAppointments((prev) => prev.filter((x) => x.id !== id));
    setModalOpen(false);
    setConfirmDelete(false);
    pushToast("info", "Usunięto wizytę.");
  }

  async function quickUpdateStatus(id: string, nextStatus: Status) {
    if (!user) return;
    const prevAppointments = appointments;
    setAppointments((prev) =>
      prev.map((a) => (a.id === id ? { ...a, status: nextStatus } : a))
    );

    const { error } = await supabase
      .from("appointments")
      .update({ status: nextStatus })
      .eq("id", id)
      .eq("owner_id", user.id);

    if (error) {
      setAppointments(prevAppointments);
      pushToast("error", "Nie udało się zmienić statusu wizyty.");
    } else {
      pushToast("success", `Status: ${STATUS_META[nextStatus].label}.`);
    }
  }

  function copyPlate(plate: string) {
    if (!plate || typeof navigator === "undefined") return;
    navigator.clipboard?.writeText(plate).then(
      () => pushToast("info", `Skopiowano tablicę: ${plate}`),
      () => {}
    );
  }

  function buildSmsHref(item: Appointment): string {
    const phone = cleanPhoneForHref(item.phone);
    const total = calcTotal(item).toFixed(2);
    const text = encodeURIComponent(
      `${workshopName}: pojazd ${item.plate || item.vehicle || ""} jest gotowy do odbioru. Koszt: ${total} zł.`
    );
    return `sms:${phone}?body=${text}`;
  }

  const plateStats = useMemo(() => {
    const map = new Map<string, { count: number; lastDate: string }>();
    for (const a of appointments) {
      const key = normalizePlate(a.plate);
      if (!key) continue;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, { count: 1, lastDate: a.date });
      } else {
        map.set(key, {
          count: existing.count + 1,
          lastDate: a.date > existing.lastDate ? a.date : existing.lastDate,
        });
      }
    }
    return map;
  }, [appointments]);

  const bayBookedMinutes = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of appointments) {
      if (selectedDate && a.date !== selectedDate) continue;
      if (!a.bay_id || a.status === "cancelled") continue;
      map.set(a.bay_id, (map.get(a.bay_id) || 0) + (Number(a.duration_min) || 60));
    }
    return map;
  }, [appointments, selectedDate]);

  const filteredBaseAppointments = useMemo(() => {
    return appointments
      .filter((a) => (selectedBayFilter === "all" ? true : a.bay_id === selectedBayFilter))
      .filter((a) => (categoryFilter === "all" ? true : a.category === categoryFilter))
      .filter((a) => {
        if (quickDayFilter === "ready") return a.status === "ready";
        if (quickDayFilter === "unpaid") return a.status !== "cancelled" && calcTotal(a) <= 0;
        return true;
      })
      .filter((a) => {
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase();
        return (
          a.plate.toLowerCase().includes(q) ||
          a.customer_name.toLowerCase().includes(q) ||
          a.phone.toLowerCase().includes(q) ||
          a.vehicle.toLowerCase().includes(q) ||
          a.service_name.toLowerCase().includes(q)
        );
      });
  }, [appointments, selectedBayFilter, categoryFilter, quickDayFilter, searchQuery]);

  const dayAppointments = useMemo(() => {
    return filteredBaseAppointments
      .filter((a) => (selectedDate ? a.date === selectedDate : true))
      .sort((a, b) => a.time.localeCompare(b.time));
  }, [filteredBaseAppointments, selectedDate]);

  const weekDates = useMemo(() => {
    return getWeekDates(selectedDate, todayISO);
  }, [selectedDate, todayISO]);

  const conflictingAppointments = useMemo(() => {
    if (!form.bay_id || !form.date || !form.time || form.status === "cancelled") return [];
    const startA = parseTimeToMinutes(form.time);
    const endA = startA + Math.max(15, Number(form.duration_min) || 60);

    return appointments.filter((a) => {
      if (a.id === editingId) return false;
      if (a.status === "cancelled") return false;
      if (a.date !== form.date || a.bay_id !== form.bay_id) return false;
      const startB = parseTimeToMinutes(a.time);
      const endB = startB + Math.max(15, Number(a.duration_min) || 60);
      return startA < endB && endA > startB;
    });
  }, [appointments, editingId, form.bay_id, form.date, form.time, form.duration_min, form.status]);

  const historyAppointments = useMemo(() => {
    return appointments
      .filter((a) => (categoryFilter === "all" ? true : a.category === categoryFilter))
      .filter((a) => {
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase();
        return (
          a.plate.toLowerCase().includes(q) ||
          a.customer_name.toLowerCase().includes(q) ||
          a.phone.toLowerCase().includes(q) ||
          a.vehicle.toLowerCase().includes(q) ||
          a.service_name.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));
  }, [appointments, categoryFilter, searchQuery]);

  const monthSummary = useMemo(() => {
    const baseISO = selectedDate || todayISO;
    const prefix = baseISO ? baseISO.slice(0, 7) : "";
    const items = prefix
      ? appointments.filter((a) => a.date.startsWith(prefix) && a.status !== "cancelled")
      : [];
    const revenue = items.reduce((acc, a) => acc + calcTotal(a), 0);
    return { prefix: prefix || "—", count: items.length, revenue };
  }, [appointments, selectedDate, todayISO]);

  function exportHistoryCsv() {
    const headers = [
      "Data",
      "Godzina",
      "Kategoria",
      "Rejestracja",
      "Pojazd",
      "Klient",
      "Telefon",
      "Usluga",
      "Status",
      "Robocizna",
      "Czesci",
      "Rabat",
      "Razem",
    ];
    const rows = historyAppointments.map((a) => [
      a.date,
      a.time,
      a.category,
      a.plate,
      a.vehicle,
      a.customer_name,
      a.phone,
      a.service_name,
      (STATUS_META[a.status] || STATUS_META.scheduled).label,
      Number(a.labor_cost || 0).toFixed(2),
      Number(a.parts_cost || 0).toFixed(2),
      Number(a.discount || 0).toFixed(2),
      calcTotal(a).toFixed(2),
    ]);
    const csv = [headers, ...rows]
      .map((row) => row.map(escapeCsvCell).join(";"))
      .join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const fileDate = todayISO || selectedDate || "export";
    link.href = url;
    link.download = `historia-warsztat-${fileDate}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    pushToast("success", "Wyeksportowano historię do CSV.");
  }

  const daySummary = useMemo(() => {
    const active = dayAppointments.filter((a) => a.status !== "cancelled");
    const revenue = active.reduce((acc, a) => acc + calcTotal(a), 0);
    const inProgress = dayAppointments.filter((a) => a.status === "in_progress").length;
    const ready = dayAppointments.filter((a) => a.status === "ready").length;
    const completed = dayAppointments.filter((a) => a.status === "completed").length;
    const totalBookedMin = active.reduce((acc, a) => acc + (Number(a.duration_min) || 60), 0);
    return { count: active.length, revenue, inProgress, ready, completed, totalBookedMin };
  }, [dayAppointments]);

  function getBay(id: string | null) {
    return bays.find((b) => b.id === id) || { id: "", name: "Stanowisko", color: "#64748b" };
  }

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    categoryFilter !== "all" ||
    selectedBayFilter !== "all" ||
    quickDayFilter !== "all";

  function clearFilters() {
    setSearchQuery("");
    setCategoryFilter("all");
    setSelectedBayFilter("all");
    setQuickDayFilter("all");
  }

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-950 text-zinc-400">
        <div className="flex items-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/80 px-5 py-3.5 text-sm shadow-xl">
          <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-blue-500" />
          Ładowanie aplikacji...
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-zinc-950 px-4 text-zinc-100">
        <AuthBackgroundPreview />

        <div className="relative z-10 w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900/95 p-7 shadow-2xl backdrop-blur-xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-blue-500/30 bg-blue-500/15 px-3 py-1 text-[11px] font-medium text-blue-300">
            <span className="h-1.5 w-1.5 rounded-full bg-blue-400" />
            Kalendarz warsztatowy
          </div>
          <h1 className="mt-3 text-2xl font-bold tracking-tight text-white">WarsztatApp</h1>
          <p className="mt-1 text-xs leading-relaxed text-zinc-400">
            Kalendarz dla mechaników i wulkanizatorów. Każdy warsztat ma własne, prywatne konto i
            niezależną bazę zleceń.
          </p>

          <div className="mt-5 grid grid-cols-2 gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950 p-1">
            <button
              type="button"
              onClick={() => {
                setAuthMode("login");
                setAuthMsg("");
              }}
              className={`rounded-lg py-2 text-sm font-medium transition ${
                authMode === "login"
                  ? "bg-zinc-800 text-white shadow-sm"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              Logowanie
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode("register");
                setAuthMsg("");
              }}
              className={`rounded-lg py-2 text-sm font-medium transition ${
                authMode === "register"
                  ? "bg-zinc-800 text-white shadow-sm"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              Rejestracja
            </button>
          </div>

          <form onSubmit={handleAuth} className="mt-5 space-y-3.5">
            <div>
              <label className="text-xs font-medium text-zinc-300">E-mail</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="demo@warsztat.pl"
                className={`mt-1.5 ${INPUT_CLASS}`}
              />
            </div>
            <div>
              <label className="text-xs font-medium text-zinc-300">Hasło (min. 6 znaków)</label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className={`mt-1.5 ${INPUT_CLASS}`}
              />
            </div>

            {authMsg && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
                {authMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={authSubmitting}
              className={`w-full py-2.5 text-sm font-semibold ${BTN_PRIMARY}`}
            >
              {authSubmitting
                ? "Przetwarzanie..."
                : authMode === "login"
                ? "Zaloguj się"
                : "Załóż konto"}
            </button>
          </form>

          <div className="mt-5 border-t border-zinc-800/80 pt-4 text-center text-xs text-zinc-400">
            Masz problem z kontem lub licencją?{" "}
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="font-medium text-blue-400 underline-offset-2 hover:text-blue-300 hover:underline"
            >
              {SUPPORT_EMAIL}
            </a>
          </div>
        </div>
      </div>
    );
  }

  if (!dataLoading && !hasActiveLicense(billing)) {
    return (
      <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-zinc-950 px-4 text-zinc-100">
        <AuthBackgroundPreview />

        <div className="relative z-10 w-full max-w-md space-y-5 rounded-2xl border border-zinc-800 bg-zinc-900/95 p-7 text-center shadow-2xl backdrop-blur-xl">
          <div className="inline-flex rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-300">
            Licencja nieaktywna
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Konto wymaga aktywacji PRO</h1>
          <p className="text-sm leading-relaxed text-zinc-400">
            Aby korzystać z kalendarza wizyt, historii aut i stanowisk dla{" "}
            <span className="font-medium text-zinc-100">{workshopName}</span>, aktywuj plan PRO lub
            wpisz kod licencyjny.
          </p>
          <p className="text-xs text-zinc-500">Konto: {user.email}</p>

          <button
            type="button"
            disabled={checkoutLoading}
            onClick={handleSubscribe}
            className={`w-full py-3 text-sm font-semibold ${BTN_PRIMARY}`}
          >
            {checkoutLoading ? "Przekierowuję do Stripe..." : "Aktywuj PRO"}
          </button>

          <LicenseRedeemBox
            supabase={supabase}
            onSuccess={() => {
              if (user) {
                loadUserData(user);
              } else {
                window.location.reload();
              }
            }}
          />

          <p className="text-xs text-zinc-400">
            Wsparcie techniczne:{" "}
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="font-medium text-blue-400 hover:underline"
            >
              {SUPPORT_EMAIL}
            </a>
          </p>

          <button
            type="button"
            onClick={handleLogout}
            className={`w-full py-2.5 text-xs font-medium ${BTN_GHOST}`}
          >
            Wyloguj się
          </button>
        </div>
      </div>
    );
  }

  const activePlateStat = plateStats.get(normalizePlate(form.plate));

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <style>{`
        @media print {
          header, footer, .no-print { display: none !important; }
          body, .print-shell { background: #fff !important; color: #111 !important; }
          .print-card { border: 1px solid #d4d4d8 !important; background: #fff !important; color: #111 !important; box-shadow: none !important; }
        }
      `}</style>

      <header className="sticky top-0 z-20 border-b border-zinc-800/90 bg-zinc-950/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <h1 className="truncate text-lg font-bold tracking-tight text-white">
                {workshopName}
              </h1>
              {billing?.plan === "pro" || billing?.subscription_status === "active" ? (
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                  PRO
                </span>
              ) : (
                <span className="rounded-full border border-amber-500/30 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-medium text-amber-300">
                  Brak PRO
                </span>
              )}
            </div>
            <p className="truncate text-xs text-zinc-400">
              {user.email} • Chmura Supabase
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <nav
              aria-label="Sekcje aplikacji"
              className="flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900/90 p-1"
            >
              <button
                type="button"
                onClick={() => setActiveTab("calendar")}
                title="Widok dzienny i tygodniowy wizyt"
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  activeTab === "calendar"
                    ? "bg-zinc-100 text-zinc-950 shadow-sm"
                    : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                }`}
              >
                Kalendarz
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("history")}
                title="Pełna historia wizyt, przychody i eksport CSV"
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  activeTab === "history"
                    ? "bg-zinc-100 text-zinc-950 shadow-sm"
                    : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                }`}
              >
                Historia ({appointments.length})
              </button>
              {tireStorageEnabled && (
                <button
                  type="button"
                  onClick={() => setActiveTab("storage")}
                  title="Magazyn kompletów kół i opon klientów"
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    activeTab === "storage"
                      ? "bg-amber-400 text-zinc-950 shadow-sm"
                      : "text-amber-300 hover:bg-amber-500/15"
                  }`}
                >
                  Przechowalnia
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveTab("settings")}
                title="Nazwa warsztatu, moduł magazynu i stanowiska"
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  activeTab === "settings"
                    ? "bg-zinc-100 text-zinc-950 shadow-sm"
                    : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                }`}
              >
                Stanowiska i firma
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setActiveTab("admin")}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    activeTab === "admin"
                      ? "bg-amber-400 text-zinc-950 shadow-sm"
                      : "text-amber-300 hover:bg-amber-500/15"
                  }`}
                >
                  Admin
                </button>
              )}
            </nav>

            {billing?.plan !== "pro" && billing?.subscription_status !== "active" && (
              <button
                type="button"
                disabled={checkoutLoading}
                onClick={handleSubscribe}
                className="rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/25 disabled:opacity-50"
              >
                {checkoutLoading ? "..." : "Aktywuj PRO"}
              </button>
            )}
            <button
              type="button"
              onClick={() => openNewModal("mechanika")}
              title="Dodaj zlecenie mechaniczne"
              className={`px-3.5 py-2 text-xs font-semibold ${BTN_PRIMARY}`}
            >
              + Mechanika
            </button>
            <button
              type="button"
              onClick={() => openNewModal("wulkanizacja")}
              title="Dodaj zlecenie wulkanizacyjne (rozmiar, TPMS, przechowalnia)"
              className={`px-3.5 py-2 text-xs font-semibold ${BTN_AMBER}`}
            >
              + Wulkanizacja
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className={`px-3 py-2 text-xs font-medium ${BTN_GHOST}`}
            >
              Wyloguj
            </button>
          </div>
        </div>
      </header>

      <main className="print-shell mx-auto max-w-7xl px-4 py-6">
        {paymentBanner === "success" && (
          <div className="mb-5 flex items-center justify-between gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
            <span>
              Płatność przyjęta! Subskrypcja PRO jest aktywna (jeśli odznaka jeszcze nie zmieniła
              się na PRO, odśwież stronę za chwilę).
            </span>
            <button
              type="button"
              onClick={() => setPaymentBanner(null)}
              className="text-xs text-emerald-300 hover:underline"
            >
              Ukryj
            </button>
          </div>
        )}
        {paymentBanner === "cancel" && (
          <div className="mb-5 flex items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
            <span>
              Płatność została anulowana. Możesz wrócić do aktywacji PRO w dowolnym momencie.
            </span>
            <button
              type="button"
              onClick={() => setPaymentBanner(null)}
              className="text-xs text-amber-300 hover:underline"
            >
              Ukryj
            </button>
          </div>
        )}

        {activeTab !== "admin" && activeTab !== "storage" && (
          <div className="no-print mb-6 flex flex-wrap items-center gap-3">
            <div className="relative min-w-[240px] flex-1">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Szukaj po nr rej., kliencie, telefonie, aucie lub usłudze..."
                className={`${INPUT_CLASS} pr-9`}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  title="Wyczyść wyszukiwanie"
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md px-1.5 py-0.5 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-white"
                >
                  ✕
                </button>
              )}
            </div>

            <div
              title="Filtruj po typie zlecenia"
              className="flex rounded-xl border border-zinc-800 bg-zinc-900/85 p-1 text-xs"
            >
              {(["all", "mechanika", "wulkanizacja"] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`rounded-lg px-3 py-1.5 font-medium capitalize transition ${
                    categoryFilter === cat
                      ? "bg-zinc-800 text-white shadow-sm"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {cat === "all" ? "Wszystkie" : cat}
                </button>
              ))}
            </div>

            {activeTab === "calendar" && (
              <div className="flex flex-wrap items-center gap-1.5">
                <div
                  title="Przełącz widok dnia lub siatki tygodnia (drag & drop)"
                  className="mr-1 flex rounded-xl border border-zinc-800 bg-zinc-900/85 p-1 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => setCalendarView("day")}
                    className={`rounded-lg px-2.5 py-1.5 font-medium transition ${
                      calendarView === "day"
                        ? "bg-zinc-100 text-zinc-950"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    Dzień
                  </button>
                  <button
                    type="button"
                    onClick={() => setCalendarView("week")}
                    className={`rounded-lg px-2.5 py-1.5 font-medium transition ${
                      calendarView === "week"
                        ? "bg-zinc-100 text-zinc-950"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    Tydzień
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setSelectedDate(
                      shiftISODate(selectedDate, calendarView === "week" ? -7 : -1, todayISO)
                    )
                  }
                  className={`px-2.5 py-2.5 text-xs font-medium ${BTN_GHOST}`}
                >
                  ← {calendarView === "week" ? "Poprz. tydz." : "Wczoraj"}
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDate(todayISO)}
                  className={`rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
                    selectedDate && selectedDate === todayISO
                      ? "border-blue-500/60 bg-blue-500/15 text-blue-200"
                      : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700 hover:text-white"
                  }`}
                >
                  Dziś
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedDate(
                      shiftISODate(selectedDate, calendarView === "week" ? 7 : 1, todayISO)
                    )
                  }
                  className={`px-2.5 py-2.5 text-xs font-medium ${BTN_GHOST}`}
                >
                  {calendarView === "week" ? "Nast. tydz." : "Jutro"} →
                </button>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-100 outline-none transition focus:border-blue-500"
                />
              </div>
            )}
          </div>
        )}

        {dataLoading ? (
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 py-14 text-center text-sm text-zinc-400">
            Pobieranie danych z chmury...
          </div>
        ) : (
          <>
            {activeTab === "calendar" && (
              <>
                <div className="mb-5 grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                  <div className="rounded-2xl border border-zinc-800 bg-zinc-900/75 p-4">
                    <div className="text-xs font-medium text-zinc-400">
                      Wizyty w dniu {selectedDate || "..."}
                    </div>
                    <div className="mt-1.5 text-2xl font-bold tabular-nums text-white">
                      {daySummary.count}
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px]">
                      <span
                        title={STATUS_META.in_progress.hint}
                        className="rounded-md border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 tabular-nums text-amber-300"
                      >
                        W trakcie: {daySummary.inProgress}
                      </span>
                      <span
                        title={STATUS_META.ready.hint}
                        className="rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 tabular-nums text-emerald-300"
                      >
                        Do odbioru: {daySummary.ready}
                      </span>
                      <span
                        title={STATUS_META.completed.hint}
                        className="rounded-md border border-zinc-700 bg-zinc-800/80 px-2 py-0.5 tabular-nums text-zinc-300"
                      >
                        Wydane: {daySummary.completed}
                      </span>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-zinc-800 bg-zinc-900/75 p-4">
                    <div className="text-xs font-medium text-zinc-400">
                      Suma kosztów (bez anulowanych)
                    </div>
                    <div className="mt-1.5 text-2xl font-bold tabular-nums text-emerald-400">
                      {daySummary.revenue.toFixed(2)} zł
                    </div>
                    <div className="mt-2.5 text-[11px] text-zinc-400">
                      Zabukowane:{" "}
                      <span className="font-semibold tabular-nums text-zinc-200">
                        {(daySummary.totalBookedMin / 60).toFixed(1)}h
                      </span>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-zinc-800 bg-zinc-900/75 p-4">
                    <div className="text-xs font-medium text-zinc-400">Aktywne stanowiska</div>
                    <div className="mt-1.5 text-2xl font-bold tabular-nums text-white">
                      {bays.length}
                    </div>
                    <div className="mt-2.5 text-[11px] text-zinc-400">
                      {calendarView === "week"
                        ? "Przeciągaj karty między dniami tygodnia"
                        : "Kliknij kartę, aby edytować lub wydrukować"}
                    </div>
                  </div>
                </div>

                <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedBayFilter("all")}
                      className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
                        selectedBayFilter === "all"
                          ? "border-blue-500/60 bg-blue-500/15 text-blue-200"
                          : "border-zinc-800 bg-zinc-900/80 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                      }`}
                    >
                      Wszystkie stanowiska
                    </button>
                    {bays.map((bay) => {
                      const bookedMin = bayBookedMinutes.get(bay.id) || 0;
                      return (
                        <button
                          type="button"
                          key={bay.id}
                          onClick={() => setSelectedBayFilter(bay.id)}
                          className={`flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
                            selectedBayFilter === bay.id
                              ? "border-zinc-500 bg-zinc-800 text-white"
                              : "border-zinc-800 bg-zinc-900/80 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                          }`}
                        >
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: bay.color }}
                          />
                          <span>{bay.name}</span>
                          <span className="rounded bg-zinc-950/80 px-1.5 py-0.5 text-[10px] tabular-nums text-zinc-400">
                            {(bookedMin / 60).toFixed(1)}h
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    {(
                      [
                        ["all", "Wszystkie", "Pokaż wszystkie wizyty"],
                        ["ready", "Do odbioru", "Tylko gotowe do wydania klientowi"],
                        ["unpaid", "0 zł / nieopłacone", "Wizyty z sumą 0.00 zł do uzupełnienia"],
                      ] as const
                    ).map(([key, label, hint]) => (
                      <button
                        key={key}
                        type="button"
                        title={hint}
                        onClick={() => setQuickDayFilter(key)}
                        className={`rounded-lg border px-2.5 py-1.5 font-medium transition ${
                          quickDayFilter === key
                            ? "border-zinc-500 bg-zinc-800 text-white"
                            : "border-zinc-800 bg-zinc-900/80 text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={clearFilters}
                        className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-zinc-300 hover:border-zinc-600 hover:text-white"
                      >
                        Reset filtrów
                      </button>
                    )}
                  </div>
                </div>

                {calendarView === "week" ? (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                    {weekDates.map((dayIso, idx) => {
                      const items = filteredBaseAppointments
                        .filter((a) => a.date === dayIso)
                        .sort((a, b) => a.time.localeCompare(b.time));
                      const isToday = dayIso === todayISO;
                      const isDropTarget = dragOverDate === dayIso;

                      return (
                        <div
                          key={dayIso}
                          onDragOver={(e) => {
                            e.preventDefault();
                            if (dragOverDate !== dayIso) setDragOverDate(dayIso);
                          }}
                          onDragLeave={() => {
                            if (dragOverDate === dayIso) setDragOverDate(null);
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            const id = e.dataTransfer.getData("text/plain") || draggedApptId;
                            if (id) moveAppointmentToDate(id, dayIso);
                            setDraggedApptId(null);
                            setDragOverDate(null);
                          }}
                          className={`flex min-h-[260px] flex-col rounded-2xl border p-3 transition ${
                            isDropTarget
                              ? "border-blue-500 bg-blue-500/10"
                              : isToday
                              ? "border-blue-500/40 bg-zinc-900/85"
                              : "border-zinc-800 bg-zinc-900/60"
                          }`}
                        >
                          <div className="mb-2.5 flex items-center justify-between border-b border-zinc-800 pb-2">
                            <div>
                              <div
                                className={`text-xs font-bold ${
                                  isToday ? "text-blue-300" : "text-zinc-200"
                                }`}
                              >
                                {WEEKDAY_SHORT[idx]} • {dayIso.slice(5)}
                              </div>
                              <div className="text-[10px] text-zinc-500">
                                {items.length} wizyt
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => openNewModal("mechanika", undefined, dayIso)}
                              className="rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-xs text-zinc-300 hover:border-zinc-500 hover:text-white"
                              title="Dodaj wizytę w tym dniu"
                            >
                              +
                            </button>
                          </div>

                          <div className="flex-1 space-y-2">
                            {items.map((item) => {
                              const bay = getBay(item.bay_id);
                              const st = STATUS_META[item.status] || STATUS_META.scheduled;
                              return (
                                <div
                                  key={item.id}
                                  draggable
                                  onDragStart={(e) => {
                                    setDraggedApptId(item.id);
                                    e.dataTransfer.setData("text/plain", item.id);
                                  }}
                                  onDragEnd={() => {
                                    setDraggedApptId(null);
                                    setDragOverDate(null);
                                  }}
                                  onClick={() => openEditModal(item)}
                                  className="cursor-grab rounded-xl border border-zinc-800 bg-zinc-950/90 p-2.5 text-xs transition hover:border-zinc-600 active:cursor-grabbing"
                                >
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="font-semibold tabular-nums text-white">
                                      {item.time}
                                    </span>
                                    <span
                                      className="h-2 w-2 rounded-full"
                                      style={{ backgroundColor: bay.color }}
                                      title={bay.name}
                                    />
                                  </div>
                                  <div className="mt-1 truncate font-bold text-zinc-100">
                                    {item.plate || item.vehicle || "Wizyta"}
                                  </div>
                                  <div className="truncate text-[11px] text-zinc-400">
                                    {item.service_name}
                                  </div>
                                  <div className="mt-1.5 flex items-center justify-between">
                                    <span
                                      className={`rounded-full border px-1.5 py-0.5 text-[10px] ${st.badge}`}
                                    >
                                      {st.label}
                                    </span>
                                    <span className="font-semibold tabular-nums text-emerald-400">
                                      {calcTotal(item).toFixed(0)} zł
                                    </span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : dayAppointments.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/40 p-12 text-center">
                    <p className="text-sm text-zinc-300">
                      {hasActiveFilters
                        ? "Brak wizyt spełniających wybrane filtry w tym dniu."
                        : "Brak zapisanych wizyt na ten dzień."}
                    </p>
                    <p className="mt-1 text-xs text-zinc-500">
                      Dodaj nowe zlecenie mechaniczne lub wulkanizacyjne albo wyczyść filtry.
                    </p>
                    <div className="mt-4 flex flex-wrap justify-center gap-2.5">
                      {hasActiveFilters && (
                        <button
                          type="button"
                          onClick={clearFilters}
                          className={`px-4 py-2 text-sm font-medium ${BTN_GHOST}`}
                        >
                          Wyczyść filtry
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openNewModal("mechanika")}
                        className={`px-4 py-2 text-sm font-semibold ${BTN_PRIMARY}`}
                      >
                        + Mechanika
                      </button>
                      <button
                        type="button"
                        onClick={() => openNewModal("wulkanizacja")}
                        className={`px-4 py-2 text-sm font-semibold ${BTN_AMBER}`}
                      >
                        + Wulkanizacja
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-3">
                    {dayAppointments.map((item) => {
                      const bay = getBay(item.bay_id);
                      const st = STATUS_META[item.status] || STATUS_META.scheduled;
                      const total = calcTotal(item);
                      const tasks = item.details?.tasks ?? [];
                      const doneCount = tasks.filter((t) => t.done).length;
                      const cleanPhone = cleanPhoneForHref(item.phone);

                      return (
                        <div
                          key={item.id}
                          onClick={() => openEditModal(item)}
                          className="print-card group relative cursor-pointer overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4 transition hover:-translate-y-0.5 hover:border-zinc-600 hover:bg-zinc-900"
                        >
                          <div
                            className="absolute inset-x-0 top-0 h-1"
                            style={{ backgroundColor: bay.color }}
                          />

                          <div className="flex items-start justify-between gap-2 pt-1">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-semibold tabular-nums text-white">
                                {item.time}
                              </span>
                              <span className="rounded-md bg-zinc-800 px-1.5 py-0.5 text-[11px] tabular-nums text-zinc-400">
                                {item.duration_min} min
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                                  item.category === "wulkanizacja"
                                    ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
                                    : "border-blue-500/30 bg-blue-500/10 text-blue-300"
                                }`}
                              >
                                {item.category === "wulkanizacja" ? "Wulkanizacja" : "Mechanika"}
                              </span>
                              <span
                                title={st.hint}
                                className={`rounded-full border px-2 py-0.5 text-[11px] ${st.badge}`}
                              >
                                {st.label}
                              </span>
                            </div>
                          </div>

                          <div className="mt-3 flex items-center gap-2">
                            <span className="text-base font-bold tracking-tight text-white">
                              {item.plate || "BRAK REJ."}
                            </span>
                            {item.plate && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  copyPlate(item.plate);
                                }}
                                title="Kopiuj numer rejestracyjny"
                                className="no-print rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-400 hover:border-zinc-600 hover:text-white"
                              >
                                Kopiuj
                              </button>
                            )}
                            <span className="truncate text-sm font-medium text-zinc-300">
                              • {item.vehicle || "Pojazd"}
                            </span>
                          </div>
                          <div className="mt-0.5 text-sm text-zinc-300">
                            {item.service_name || "Usługa"}
                          </div>

                          {(item.customer_name || item.phone) && (
                            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-zinc-400">
                              {item.customer_name && <span>{item.customer_name}</span>}
                              {cleanPhone && (
                                <>
                                  <a
                                    href={`tel:${cleanPhone}`}
                                    onClick={(e) => e.stopPropagation()}
                                    className="no-print inline-flex items-center gap-1 rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 font-medium text-emerald-300 hover:bg-emerald-500/20"
                                  >
                                    Zadzwoń
                                  </a>
                                  <a
                                    href={buildSmsHref(item)}
                                    onClick={(e) => e.stopPropagation()}
                                    title="Wyślij SMS z informacją o odbiorze"
                                    className="no-print inline-flex items-center gap-1 rounded-md border border-sky-500/25 bg-sky-500/10 px-2 py-0.5 font-medium text-sky-300 hover:bg-sky-500/20"
                                  >
                                    SMS
                                  </a>
                                </>
                              )}
                            </div>
                          )}

                          {item.category === "mechanika" && tasks.length > 0 && (
                            <div className="mt-2.5 rounded-xl border border-zinc-800 bg-zinc-950/80 px-3 py-1.5 text-xs text-zinc-300">
                              Zadania:{" "}
                              <span className="font-semibold tabular-nums">
                                {doneCount}/{tasks.length}
                              </span>{" "}
                              zrobione
                            </div>
                          )}

                          {item.category === "wulkanizacja" && (
                            <div className="mt-2.5 rounded-xl border border-amber-500/20 bg-zinc-950/80 px-3 py-1.5 text-xs text-amber-300">
                              {formatTireSummary(item) || "Dane kół do uzupełnienia"}
                            </div>
                          )}

                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="no-print mt-3 flex flex-wrap gap-1.5"
                          >
                            {(
                              [
                                ["in_progress", "W trakcie"],
                                ["ready", "Do odbioru"],
                                ["completed", "Wydane"],
                              ] as const
                            ).map(([statusKey, label]) => {
                              const active = item.status === statusKey;
                              return (
                                <button
                                  key={statusKey}
                                  type="button"
                                  disabled={active}
                                  onClick={() => quickUpdateStatus(item.id, statusKey)}
                                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                                    active
                                      ? "cursor-default border-zinc-600 bg-zinc-800 text-white"
                                      : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-600 hover:text-zinc-100"
                                  }`}
                                >
                                  {label}
                                </button>
                              );
                            })}
                          </div>

                          <div className="mt-3.5 flex items-center justify-between border-t border-zinc-800 pt-2.5 text-xs">
                            <span className="flex items-center gap-1.5 text-zinc-400">
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{ backgroundColor: bay.color }}
                              />
                              {bay.name}
                            </span>
                            <span className="text-sm font-bold tabular-nums text-emerald-400">
                              {total.toFixed(2)} zł
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}

            {activeTab === "storage" && tireStorageEnabled && (
              <TireStorageTab
                supabase={supabase}
                userId={user.id}
                items={tireStorageItems}
                onChange={setTireStorageItems}
              />
            )}

            {activeTab === "history" && (
              <div className="space-y-4">
                <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/75 px-4 py-3.5">
                  <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-400">
                    <div>
                      Miesiąc{" "}
                      <span className="font-semibold text-zinc-200">{monthSummary.prefix}</span>:{" "}
                      <span className="font-semibold tabular-nums text-white">
                        {monthSummary.count}
                      </span>{" "}
                      zleceń
                    </div>
                    <div>
                      Przychód m-c:{" "}
                      <span className="text-sm font-bold tabular-nums text-emerald-400">
                        {monthSummary.revenue.toFixed(2)} zł
                      </span>
                    </div>
                    <div>
                      Wyniki filtra:{" "}
                      <span className="font-semibold tabular-nums text-zinc-200">
                        {historyAppointments.length}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className={`px-3.5 py-2 text-xs font-semibold ${BTN_GHOST}`}
                    >
                      Drukuj zestawienie
                    </button>
                    <button
                      type="button"
                      onClick={exportHistoryCsv}
                      disabled={historyAppointments.length === 0}
                      className={`px-3.5 py-2 text-xs font-semibold ${BTN_GHOST}`}
                    >
                      Eksport CSV
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto rounded-2xl border border-zinc-800 bg-zinc-900/75">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-zinc-800 bg-zinc-950/90 text-xs uppercase tracking-wider text-zinc-400">
                      <tr>
                        <th className="px-4 py-3.5">Data / Godz.</th>
                        <th className="px-4 py-3.5">Kategoria</th>
                        <th className="px-4 py-3.5">Rejestracja / Auto</th>
                        <th className="px-4 py-3.5">Klient</th>
                        <th className="px-4 py-3.5">Usługa / Szczegóły</th>
                        <th className="px-4 py-3.5">Status</th>
                        <th className="px-4 py-3.5 text-right">Koszt</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/70">
                      {historyAppointments.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-4 py-10 text-center text-sm text-zinc-400">
                            Brak rekordów w historii dla wybranego filtra.
                          </td>
                        </tr>
                      ) : (
                        historyAppointments.map((item) => {
                          const plateStat = plateStats.get(normalizePlate(item.plate));
                          const cleanPhone = cleanPhoneForHref(item.phone);
                          return (
                            <tr
                              key={item.id}
                              onClick={() => openEditModal(item)}
                              className="cursor-pointer transition hover:bg-zinc-800/50"
                            >
                              <td className="whitespace-nowrap px-4 py-3.5 tabular-nums text-zinc-300">
                                {item.date} {item.time}
                              </td>
                              <td className="px-4 py-3.5 capitalize text-zinc-300">
                                {item.category}
                              </td>
                              <td className="px-4 py-3.5 font-semibold text-white">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span>{item.plate || "-"}</span>
                                  {plateStat && plateStat.count > 1 && (
                                    <span className="rounded-md border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-zinc-300">
                                      {plateStat.count} wizyty
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs font-normal text-zinc-400">
                                  {item.vehicle}
                                </div>
                              </td>
                              <td className="px-4 py-3.5 text-zinc-300">
                                <div>{item.customer_name || "-"}</div>
                                {cleanPhone && (
                                  <a
                                    href={`tel:${cleanPhone}`}
                                    onClick={(e) => e.stopPropagation()}
                                    className="text-xs font-medium text-emerald-400 hover:underline"
                                  >
                                    {item.phone}
                                  </a>
                                )}
                              </td>
                              <td className="px-4 py-3.5">
                                <div className="text-zinc-200">{item.service_name}</div>
                                {item.category === "wulkanizacja" && (
                                  <div className="text-xs text-amber-300">
                                    {formatTireSummary(item)}
                                  </div>
                                )}
                              </td>
                              <td className="px-4 py-3.5">
                                <span
                                  className={`rounded-full border px-2.5 py-0.5 text-xs ${
                                    (STATUS_META[item.status] || STATUS_META.scheduled).badge
                                  }`}
                                >
                                  {(STATUS_META[item.status] || STATUS_META.scheduled).label}
                                </span>
                              </td>
                              <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-emerald-400">
                                {calcTotal(item).toFixed(2)} zł
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {activeTab === "settings" && (
              <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                <div className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/75 p-6">
                  <div>
                    <h2 className="text-base font-bold text-white">Dane firmy i subskrypcja</h2>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Nazwa pojawia się w nagłówku aplikacji oraz w treści SMS-ów do klientów.
                    </p>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-zinc-300">Nazwa warsztatu</label>
                    <div className="mt-1.5 flex gap-2">
                      <input
                        type="text"
                        value={workshopName}
                        onChange={(e) => setWorkshopName(e.target.value)}
                        className={`flex-1 ${INPUT_CLASS}`}
                      />
                      <button
                        type="button"
                        onClick={saveWorkshopName}
                        className={`px-4 py-2.5 text-sm font-semibold ${BTN_PRIMARY}`}
                      >
                        Zapisz
                      </button>
                    </div>
                  </div>

                  <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 py-3 text-sm transition hover:border-zinc-700">
                    <div>
                      <div className="font-medium text-zinc-100">Przechowalnia opon (magazyn)</div>
                      <div className="text-xs text-zinc-400">
                        Włącza zakładkę Przechowalnia w górnym menu do ewidencji kompletów kół.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={tireStorageEnabled}
                      onChange={(e) => toggleTireStorageModule(e.target.checked)}
                      className="h-4 w-4 accent-amber-500"
                    />
                  </label>

                  <div className="space-y-1.5 rounded-xl border border-zinc-800 bg-zinc-950/90 p-3.5 text-xs text-zinc-400">
                    <div>
                      Plan:{" "}
                      <span className="font-medium text-zinc-200">{billing?.plan || "free"}</span>
                    </div>
                    <div>
                      Status:{" "}
                      <span className="font-medium text-zinc-200">
                        {billing?.subscription_status || "inactive"}
                      </span>
                    </div>
                  </div>
                  {billing?.plan !== "pro" && billing?.subscription_status !== "active" && (
                    <button
                      type="button"
                      disabled={checkoutLoading}
                      onClick={handleSubscribe}
                      className="w-full rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
                    >
                      {checkoutLoading ? "Przekierowuję..." : "Aktywuj PRO"}
                    </button>
                  )}
                </div>

                <div className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/75 p-6">
                  <div>
                    <h2 className="text-base font-bold text-white">Stanowiska</h2>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Podnośniki i stanowiska wulkanizacyjne używane do wykrywania kolizji godzin.
                    </p>
                  </div>
                  <form onSubmit={addBay} className="flex gap-2">
                    <input
                      type="text"
                      value={newBayName}
                      onChange={(e) => setNewBayName(e.target.value)}
                      placeholder="np. Podnośnik 3"
                      className={`flex-1 ${INPUT_CLASS}`}
                    />
                    <input
                      type="color"
                      value={newBayColor}
                      onChange={(e) => setNewBayColor(e.target.value)}
                      title="Kolor stanowiska na kalendarzu"
                      className="h-11 w-12 cursor-pointer rounded-xl border border-zinc-800 bg-zinc-950 p-1"
                    />
                    <button
                      type="submit"
                      className="rounded-xl bg-zinc-100 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-white"
                    >
                      Dodaj
                    </button>
                  </form>

                  <div className="space-y-2">
                    {bays.map((bay) => (
                      <div
                        key={bay.id}
                        className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 py-2.5 text-sm"
                      >
                        <div className="flex items-center gap-2.5">
                          <span
                            className="h-3 w-3 rounded-full"
                            style={{ backgroundColor: bay.color }}
                          />
                          <span className="font-medium text-zinc-200">{bay.name}</span>
                        </div>
                        {bays.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeBay(bay.id)}
                            className="text-xs font-medium text-rose-400 hover:text-rose-300"
                          >
                            Usuń
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {activeTab === "admin" && isAdmin && (
              <div className="space-y-6">
                {adminMsg && (
                  <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
                    {adminMsg}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                  <div className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/75 p-6">
                    <h2 className="text-base font-bold text-white">Generator kodów licencyjnych</h2>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="text-xs text-zinc-400">Liczba kodów</label>
                        <input
                          type="number"
                          min={1}
                          max={25}
                          value={genCount}
                          onChange={(e) => setGenCount(Number(e.target.value) || 1)}
                          className={`mt-1 ${INPUT_CLASS}`}
                        />
                      </div>
                      <div>
                        <label className="text-xs text-zinc-400">Ważność (dni)</label>
                        <input
                          type="number"
                          min={1}
                          max={3650}
                          value={genDays}
                          onChange={(e) => setGenDays(Number(e.target.value) || 30)}
                          className={`mt-1 ${INPUT_CLASS}`}
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={adminLoading}
                      onClick={() =>
                        callAdminAction(
                          { action: "generate_codes", count: genCount, durationDays: genDays },
                          `Wygenerowano ${genCount} kod(ów) PRO.`
                        )
                      }
                      className={`w-full py-2.5 text-sm font-semibold ${BTN_PRIMARY}`}
                    >
                      Generuj kody
                    </button>
                  </div>

                  <div className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/75 p-6">
                    <h2 className="text-base font-bold text-white">Nadaj licencję po e-mailu</h2>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="sm:col-span-2">
                        <label className="text-xs text-zinc-400">E-mail użytkownika</label>
                        <input
                          type="email"
                          value={grantEmail}
                          onChange={(e) => setGrantEmail(e.target.value)}
                          placeholder="klient@warsztat.pl"
                          className={`mt-1 ${INPUT_CLASS}`}
                        />
                      </div>
                      <div>
                        <label className="text-xs text-zinc-400">Dni</label>
                        <input
                          type="number"
                          min={1}
                          max={3650}
                          value={grantDays}
                          onChange={(e) => setGrantDays(Number(e.target.value) || 30)}
                          className={`mt-1 ${INPUT_CLASS}`}
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={adminLoading || !grantEmail.trim()}
                      onClick={() =>
                        callAdminAction(
                          {
                            action: "grant_license",
                            email: grantEmail.trim(),
                            durationDays: grantDays,
                          },
                          `Nadano PRO dla ${grantEmail.trim()}.`
                        )
                      }
                      className={`w-full py-2.5 text-sm font-semibold ${BTN_AMBER}`}
                    >
                      Nadaj PRO
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto rounded-2xl border border-zinc-800 bg-zinc-900/75">
                  <div className="border-b border-zinc-800 px-4 py-3 text-sm font-bold text-white">
                    Konta i licencje ({adminWorkshops.length})
                  </div>
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-zinc-800 bg-zinc-950/80 text-xs text-zinc-400">
                      <tr>
                        <th className="px-4 py-3">Warsztat</th>
                        <th className="px-4 py-3">E-mail</th>
                        <th className="px-4 py-3">Plan / Status</th>
                        <th className="px-4 py-3">Ważne do</th>
                        <th className="px-4 py-3 text-right">Akcje</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/70">
                      {adminWorkshops.map((w) => {
                        const active = w.plan === "pro" || w.subscription_status === "active";
                        return (
                          <tr key={w.id}>
                            <td className="px-4 py-3 font-medium text-white">{w.name}</td>
                            <td className="px-4 py-3 text-zinc-300">
                              {w.owner_email || w.owner_id}
                            </td>
                            <td className="px-4 py-3 text-xs">
                              <span
                                className={`rounded-full border px-2 py-0.5 ${
                                  active
                                    ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                                    : "border-zinc-700 bg-zinc-800 text-zinc-400"
                                }`}
                              >
                                {w.plan} / {w.subscription_status}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-xs text-zinc-400">
                              {w.current_period_end ? w.current_period_end.slice(0, 10) : "—"}
                            </td>
                            <td className="space-x-2 px-4 py-3 text-right">
                              <button
                                type="button"
                                disabled={adminLoading}
                                onClick={() =>
                                  callAdminAction(
                                    {
                                      action: "grant_license",
                                      ownerId: w.owner_id,
                                      durationDays: 30,
                                    },
                                    `Przedłużono PRO o 30 dni dla ${w.owner_email || w.name}.`
                                  )
                                }
                                className="rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25"
                              >
                                +30 dni PRO
                              </button>
                              <button
                                type="button"
                                disabled={adminLoading}
                                onClick={() =>
                                  callAdminAction(
                                    { action: "revoke_license", ownerId: w.owner_id },
                                    `Odebrano PRO dla ${w.owner_email || w.name}.`
                                  )
                                }
                                className="rounded-lg border border-rose-500/35 bg-rose-500/15 px-2.5 py-1 text-xs font-medium text-rose-300 hover:bg-rose-500/25"
                              >
                                Zabierz PRO
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="overflow-x-auto rounded-2xl border border-zinc-800 bg-zinc-900/75">
                  <div className="border-b border-zinc-800 px-4 py-3 text-sm font-bold text-white">
                    Kody licencyjne ({adminKeys.length})
                  </div>
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-zinc-800 bg-zinc-950/80 text-xs text-zinc-400">
                      <tr>
                        <th className="px-4 py-3">Kod</th>
                        <th className="px-4 py-3">Dni</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Użyty przez</th>
                        <th className="px-4 py-3 text-right">Akcja</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/70">
                      {adminKeys.map((k) => (
                        <tr key={k.id}>
                          <td className="px-4 py-3 font-mono text-xs text-white">{k.code}</td>
                          <td className="px-4 py-3 text-zinc-300">{k.duration_days}</td>
                          <td className="px-4 py-3 text-xs">
                            {k.used_by ? (
                              <span className="text-amber-300">Wykorzystany</span>
                            ) : k.is_active ? (
                              <span className="text-emerald-300">Aktywny</span>
                            ) : (
                              <span className="text-zinc-500">Wyłączony</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-xs text-zinc-400">
                            {k.used_by_email || "—"}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              disabled={adminLoading}
                              onClick={() =>
                                callAdminAction(
                                  { action: "toggle_key", keyId: k.id, isActive: !k.is_active },
                                  k.is_active ? "Wyłączono kod." : "Włączono kod."
                                )
                              }
                              className="rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-xs text-zinc-200 hover:bg-zinc-700"
                            >
                              {k.is_active ? "Wyłącz" : "Włącz"}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </main>

      <footer className="no-print mx-auto mt-10 max-w-7xl border-t border-zinc-900 px-4 py-5 text-xs text-zinc-500">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>{workshopName} • Kalendarz warsztatowy</span>
          <div className="flex items-center gap-3">
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="text-zinc-300 hover:text-white hover:underline"
            >
              Kontakt: {SUPPORT_EMAIL}
            </a>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(SUPPORT_EMAIL).then(
                  () => pushToast("info", `Skopiowano ${SUPPORT_EMAIL}`),
                  () => {}
                );
              }}
              className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
            >
              Kopiuj e-mail
            </button>
          </div>
        </div>
      </footer>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="my-8 w-full max-w-2xl rounded-2xl border border-zinc-800 bg-zinc-900 p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-white">
                  {editingId ? "Edytuj wizytę" : "Nowa wizyta"}
                </h2>
                {editingId && (
                  <>
                    <button
                      type="button"
                      onClick={() => duplicateCurrentForm(0)}
                      className={`px-2.5 py-1 text-xs font-medium ${BTN_GHOST}`}
                    >
                      Duplikuj
                    </button>
                    <button
                      type="button"
                      onClick={() => duplicateCurrentForm(1)}
                      className="rounded-lg border border-blue-500/35 bg-blue-500/10 px-2.5 py-1 text-xs font-medium text-blue-200 hover:bg-blue-500/20"
                    >
                      Klonuj na jutro
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className={`px-2.5 py-1 text-xs font-medium ${BTN_GHOST}`}
                    >
                      Drukuj kartę
                    </button>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg px-2.5 py-1 text-sm text-zinc-400 hover:bg-zinc-800 hover:text-white"
              >
                Zamknij
              </button>
            </div>

            {conflictingAppointments.length > 0 && (
              <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
                Kolizja na stanowisku: w tym oknie czasowym jest już{" "}
                <span className="font-semibold">
                  {conflictingAppointments
                    .map((c) => `${c.time} (${c.plate || c.vehicle || "wizyta"})`)
                    .join(", ")}
                </span>
                .
              </div>
            )}

            <form onSubmit={saveAppointment} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div>
                  <label className="text-xs font-medium text-zinc-300">Data</label>
                  <input
                    type="date"
                    required
                    value={form.date}
                    onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
                    className={`mt-1 ${INPUT_CLASS}`}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-300">Godzina</label>
                  <input
                    type="time"
                    required
                    value={form.time}
                    onChange={(e) => setForm((f) => ({ ...f, time: e.target.value }))}
                    className={`mt-1 ${INPUT_CLASS}`}
                  />
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {["09:00", "12:00", "15:00"].map((slot) => (
                      <button
                        key={slot}
                        type="button"
                        onClick={() => setForm((f) => ({ ...f, time: slot }))}
                        className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-400 hover:border-zinc-600 hover:text-zinc-200"
                      >
                        {slot}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        setForm((f) => ({
                          ...f,
                          time: formatMinutesToTime(parseTimeToMinutes(f.time) + 30),
                        }))
                      }
                      className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-400 hover:border-zinc-600 hover:text-zinc-200"
                    >
                      +30m
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setForm((f) => ({
                          ...f,
                          time: formatMinutesToTime(parseTimeToMinutes(f.time) + 60),
                        }))
                      }
                      className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-400 hover:border-zinc-600 hover:text-zinc-200"
                    >
                      +1h
                    </button>
                  </div>
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-300">Czas (min)</label>
                  <input
                    type="number"
                    min={15}
                    step={15}
                    value={form.duration_min}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, duration_min: Number(e.target.value) || 60 }))
                    }
                    className={`mt-1 ${INPUT_CLASS}`}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-300">Status</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as Status }))}
                    className={`mt-1 ${INPUT_CLASS}`}
                  >
                    {Object.entries(STATUS_META).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-medium text-zinc-300">Stanowisko</label>
                  <select
                    value={form.bay_id || ""}
                    onChange={(e) => setForm((f) => ({ ...f, bay_id: e.target.value || null }))}
                    className={`mt-1 ${INPUT_CLASS}`}
                  >
                    {bays.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-300">Kategoria</label>
                  <select
                    value={form.category}
                    onChange={(e) => {
                      const nextCat = e.target.value as JobCategory;
                      setForm((f) => ({
                        ...f,
                        category: nextCat,
                        details: normalizeJobDetails(nextCat, f.details),
                      }));
                    }}
                    className={`mt-1 ${INPUT_CLASS}`}
                  >
                    <option value="mechanika">Mechanika</option>
                    <option value="wulkanizacja">Wulkanizacja</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-medium text-zinc-300">Nr rejestracyjny</label>
                    {activePlateStat && (
                      <span className="text-[11px] text-zinc-400">
                        Wizyt:{" "}
                        <span className="font-semibold text-zinc-200">{activePlateStat.count}</span>{" "}
                        (ost. {activePlateStat.lastDate})
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    value={form.plate}
                    onChange={(e) => setForm((f) => ({ ...f, plate: e.target.value }))}
                    placeholder="np. DOA 1234A"
                    className={`mt-1 uppercase ${INPUT_CLASS}`}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-300">Pojazd</label>
                  <input
                    type="text"
                    value={form.vehicle}
                    onChange={(e) => setForm((f) => ({ ...f, vehicle: e.target.value }))}
                    placeholder="np. VW Golf 7"
                    className={`mt-1 ${INPUT_CLASS}`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-medium text-zinc-300">Klient</label>
                  <input
                    type="text"
                    value={form.customer_name}
                    onChange={(e) => setForm((f) => ({ ...f, customer_name: e.target.value }))}
                    className={`mt-1 ${INPUT_CLASS}`}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-300">Telefon</label>
                  <input
                    type="text"
                    value={form.phone}
                    onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                    className={`mt-1 ${INPUT_CLASS}`}
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-zinc-300">Usługa</label>
                <input
                  type="text"
                  value={form.service_name}
                  onChange={(e) => setForm((f) => ({ ...f, service_name: e.target.value }))}
                  placeholder="np. Wymiana klocków hamulcowych"
                  className={`mt-1 ${INPUT_CLASS}`}
                />
              </div>

              <JobCategorySection
                category={form.category}
                details={form.details}
                onChange={(nextCategory, nextDetails) =>
                  setForm((f) => ({
                    ...f,
                    category: nextCategory,
                    details: nextDetails,
                  }))
                }
              />

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="text-xs font-medium text-zinc-300">Robocizna (zł)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={form.labor_cost}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, labor_cost: Number(e.target.value) || 0 }))
                    }
                    className={`mt-1 tabular-nums ${INPUT_CLASS}`}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-300">Części (zł)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={form.parts_cost}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, parts_cost: Number(e.target.value) || 0 }))
                    }
                    className={`mt-1 tabular-nums ${INPUT_CLASS}`}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-zinc-300">Rabat (zł)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={form.discount}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, discount: Number(e.target.value) || 0 }))
                    }
                    className={`mt-1 tabular-nums ${INPUT_CLASS}`}
                  />
                </div>
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-medium text-zinc-300">Notatki</label>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_NOTE_TAGS.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => appendNoteTag(tag)}
                        className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-[11px] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                      >
                        + {tag}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  className={`mt-1.5 ${INPUT_CLASS}`}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800 pt-4">
                {editingId ? (
                  confirmDelete ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => deleteAppointment(editingId)}
                        className="rounded-xl bg-rose-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-rose-500"
                      >
                        Potwierdź usunięcie
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className={`px-3 py-2 text-xs ${BTN_GHOST}`}
                      >
                        Cofnij
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-sm font-medium text-rose-300 hover:bg-rose-500/20"
                    >
                      Usuń wizytę
                    </button>
                  )
                ) : (
                  <div className="text-sm font-semibold tabular-nums text-emerald-400">
                    Razem: {calcTotal(form).toFixed(2)} zł
                  </div>
                )}

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className={`px-4 py-2 text-sm ${BTN_GHOST}`}
                  >
                    Anuluj
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className={`px-5 py-2 text-sm font-semibold ${BTN_PRIMARY}`}
                  >
                    {saving ? "Zapisywanie..." : "Zapisz"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {toasts.length > 0 && (
        <div className="no-print fixed right-4 bottom-4 z-[60] flex max-w-sm flex-col gap-2">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`rounded-xl border px-4 py-2.5 text-xs font-medium shadow-xl backdrop-blur-md ${
                t.kind === "error"
                  ? "border-rose-500/40 bg-rose-950/95 text-rose-200"
                  : t.kind === "success"
                  ? "border-emerald-500/40 bg-emerald-950/95 text-emerald-200"
                  : "border-zinc-700 bg-zinc-900/95 text-zinc-100"
              }`}
            >
              {t.message}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}