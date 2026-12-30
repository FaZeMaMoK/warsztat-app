"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { LicenseRedeemBox } from "@/components/LicenseRedeemBox";
import {
  JobCategorySection,
  normalizeJobDetails,
  type JobCategory,
  type JobDetails,
} from "@/components/JobCategorySection";

type Status = "scheduled" | "in_progress" | "ready" | "completed" | "cancelled";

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

const STATUS_META: Record<Status, { label: string; badge: string }> = {
  scheduled: { label: "Umówione", badge: "bg-sky-500/15 text-sky-300 border-sky-500/30" },
  in_progress: { label: "W trakcie", badge: "bg-amber-500/15 text-amber-300 border-amber-500/30" },
  ready: { label: "Do odbioru", badge: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" },
  completed: { label: "Wydane", badge: "bg-zinc-500/15 text-zinc-300 border-zinc-500/30" },
  cancelled: { label: "Anulowane", badge: "bg-rose-500/15 text-rose-300 border-rose-500/30" },
};

const TIRE_SERVICE_LABEL: Record<string, string> = {
  przekladka_opon: "Przekładka opon",
  przekladka_kol: "Przekładka całych kół",
  wywazanie: "Samo wyważanie",
  naprawa: "Naprawa opony",
};

function getLocalTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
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
  if (!billing) return true;
  const statusOk =
    billing.plan === "pro" ||
    billing.subscription_status === "active" ||
    billing.subscription_status === "trialing";
  if (statusOk) return true;

  if (billing.trial_ends_at) {
    const end = new Date(billing.trial_ends_at).getTime();
    if (!Number.isNaN(end) && end > Date.now()) return true;
  }
  return false;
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

  const [bays, setBays] = useState<Bay[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [selectedDate, setSelectedDate] = useState<string>("");
  const [selectedBayFilter, setSelectedBayFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<"all" | JobCategory>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [activeTab, setActiveTab] = useState<"calendar" | "history" | "settings">("calendar");

  const [editingId, setEditingId] = useState<string | null>(null);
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

  useEffect(() => {
    setSelectedDate(getLocalTodayISO());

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

  const loadUserData = useCallback(async (u: User) => {
    setDataLoading(true);
    try {
      const { data: ws } = await supabase
        .from("workshops")
        .select("id, name, plan, subscription_status, trial_ends_at, current_period_end")
        .eq("owner_id", u.id)
        .maybeSingle();

      if (!ws) {
        const trialEnd = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
        await supabase.from("workshops").insert({
          owner_id: u.id,
          name: "Mój Warsztat",
          plan: "free",
          subscription_status: "inactive",
          trial_ends_at: trialEnd,
        });
        setWorkshopName("Mój Warsztat");
        setBilling({
          plan: "free",
          subscription_status: "inactive",
          trial_ends_at: trialEnd,
          current_period_end: null,
        });
      } else {
        setWorkshopName(ws.name || "Mój Warsztat");
        setBilling({
          plan: ws.plan || "free",
          subscription_status: ws.subscription_status || "inactive",
          trial_ends_at: ws.trial_ends_at ?? null,
          current_period_end: ws.current_period_end ?? null,
        });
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

      const { data: loadedAppts } = await supabase
        .from("appointments")
        .select("*")
        .eq("owner_id", u.id)
        .order("date", { ascending: false });

      setAppointments(
        (loadedAppts || []).map((a) => {
          const category: JobCategory = a.category === "wulkanizacja" ? "wulkanizacja" : "mechanika";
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
  }, []);

  useEffect(() => {
    if (user) {
      loadUserData(user);
    } else {
      setBilling(null);
      setBays([]);
      setAppointments([]);
    }
  }, [user, loadUserData]);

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
        alert(data?.error || "Nie udało się otworzyć płatności Stripe.");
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
    await supabase
      .from("workshops")
      .update({ name: workshopName.trim() || "Mój Warsztat" })
      .eq("owner_id", user.id);
  }

  async function addBay(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !newBayName.trim()) return;
    const { data } = await supabase
      .from("bays")
      .insert({ owner_id: user.id, name: newBayName.trim(), color: newBayColor })
      .select("id, name, color")
      .single();
    if (data) {
      setBays((prev) => [...prev, data]);
      setNewBayName("");
    }
  }

  async function removeBay(id: string) {
    if (bays.length <= 1) return;
    await supabase.from("bays").delete().eq("id", id);
    setBays((prev) => prev.filter((b) => b.id !== id));
    if (selectedBayFilter === id) setSelectedBayFilter("all");
  }

  function openNewModal(defaultCategory: JobCategory = "mechanika", defaultBayId?: string) {
    setEditingId(null);
    setForm({
      date: selectedDate || getLocalTodayISO(),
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
    const { id: _id, ...rest } = item;
    setForm({
      ...rest,
      details: normalizeJobDetails(rest.category, rest.details),
    });
    setModalOpen(true);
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
      const payload = {
        owner_id: user.id,
        date: form.date || getLocalTodayISO(),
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
        if (!error && data) {
          const normalized: Appointment = {
            ...data,
            category: data.category === "wulkanizacja" ? "wulkanizacja" : "mechanika",
            details: normalizeJobDetails(
              data.category === "wulkanizacja" ? "wulkanizacja" : "mechanika",
              data.details
            ),
          };
          setAppointments((prev) => prev.map((x) => (x.id === editingId ? normalized : x)));
        }
      } else {
        const { data, error } = await supabase
          .from("appointments")
          .insert(payload)
          .select("*")
          .single();
        if (!error && data) {
          const normalized: Appointment = {
            ...data,
            category: data.category === "wulkanizacja" ? "wulkanizacja" : "mechanika",
            details: normalizeJobDetails(
              data.category === "wulkanizacja" ? "wulkanizacja" : "mechanika",
              data.details
            ),
          };
          setAppointments((prev) => [normalized, ...prev]);
        }
      }
      setSelectedDate(payload.date);
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  }

  async function deleteAppointment(id: string) {
    await supabase.from("appointments").delete().eq("id", id);
    setAppointments((prev) => prev.filter((x) => x.id !== id));
    setModalOpen(false);
  }

  const dayAppointments = useMemo(() => {
    return appointments
      .filter((a) => (selectedDate ? a.date === selectedDate : true))
      .filter((a) => (selectedBayFilter === "all" ? true : a.bay_id === selectedBayFilter))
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
      .sort((a, b) => a.time.localeCompare(b.time));
  }, [appointments, selectedDate, selectedBayFilter, categoryFilter, searchQuery]);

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

  const daySummary = useMemo(() => {
    const active = dayAppointments.filter((a) => a.status !== "cancelled");
    const revenue = active.reduce((acc, a) => acc + calcTotal(a), 0);
    return { count: active.length, revenue };
  }, [dayAppointments]);

  function getBay(id: string | null) {
    return bays.find((b) => b.id === id) || { id: "", name: "Stanowisko", color: "#64748b" };
  }

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-950 text-zinc-400">
        Ładowanie aplikacji...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-950 px-4 text-zinc-100">
        <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-6">
          <h1 className="text-xl font-bold">WarsztatApp</h1>
          <p className="mt-1 text-xs text-zinc-400">
            Kalendarz dla mechaników i wulkanizatorów. Każdy warsztat ma własne, prywatne konto.
          </p>

          <div className="mt-5 grid grid-cols-2 gap-2 rounded-xl bg-zinc-950 p-1">
            <button
              type="button"
              onClick={() => {
                setAuthMode("login");
                setAuthMsg("");
              }}
              className={`rounded-lg py-2 text-sm font-medium ${
                authMode === "login" ? "bg-zinc-800 text-white" : "text-zinc-400"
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
              className={`rounded-lg py-2 text-sm font-medium ${
                authMode === "register" ? "bg-zinc-800 text-white" : "text-zinc-400"
              }`}
            >
              Rejestracja
            </button>
          </div>

          <form onSubmit={handleAuth} className="mt-4 space-y-3">
            <div>
              <label className="text-xs text-zinc-400">E-mail</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="warsztat@example.com"
                className="mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="text-xs text-zinc-400">Hasło (min. 6 znaków)</label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm outline-none focus:border-blue-500"
              />
            </div>

            {authMsg && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                {authMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full rounded-xl bg-blue-600 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              {authSubmitting
                ? "Przetwarzanie..."
                : authMode === "login"
                ? "Zaloguj się"
                : "Załóż konto (14 dni trial)"}
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (!dataLoading && !hasActiveLicense(billing)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-950 px-4 text-zinc-100">
        <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-6 text-center space-y-4">
          <div className="inline-flex rounded-full border border-amber-500/30 bg-amber-500/15 px-3 py-1 text-xs font-medium text-amber-300">
            Licencja nieaktywna
          </div>
          <h1 className="text-2xl font-bold">Twój okres próbny wygasł</h1>
          <p className="text-sm text-zinc-400">
            Aby dalej korzystać z kalendarza wizyt, historii aut i stanowisk dla{" "}
            <span className="text-zinc-200">{workshopName}</span>, aktywuj plan PRO.
          </p>
          <p className="text-xs text-zinc-500">Konto: {user.email}</p>

          <button
            type="button"
            disabled={checkoutLoading}
            onClick={handleSubscribe}
            className="w-full rounded-xl bg-blue-600 py-3 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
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
          <button
            type="button"
            onClick={handleLogout}
            className="w-full rounded-xl border border-zinc-700 bg-zinc-950 py-2 text-xs text-zinc-400 hover:text-zinc-200"
          >
            Wyloguj się
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="sticky top-0 z-20 border-b border-zinc-800 bg-zinc-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-bold tracking-tight">{workshopName}</h1>
              {billing?.plan === "pro" || billing?.subscription_status === "active" ? (
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                  PRO
                </span>
              ) : (
                <span className="rounded-full border border-sky-500/30 bg-sky-500/15 px-2 py-0.5 text-[11px] font-medium text-sky-300">
                  Trial
                </span>
              )}
            </div>
            <p className="text-xs text-zinc-400">
              {user.email} • Synchronizacja w chmurze Supabase
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("calendar")}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                activeTab === "calendar"
                  ? "bg-zinc-100 text-zinc-950"
                  : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
              }`}
            >
              Kalendarz
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("history")}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                activeTab === "history"
                  ? "bg-zinc-100 text-zinc-950"
                  : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
              }`}
            >
              Historia / Auta ({appointments.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("settings")}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                activeTab === "settings"
                  ? "bg-zinc-100 text-zinc-950"
                  : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
              }`}
            >
              Stanowiska i firma
            </button>
            {billing?.plan !== "pro" && billing?.subscription_status !== "active" && (
              <button
                type="button"
                disabled={checkoutLoading}
                onClick={handleSubscribe}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                {checkoutLoading ? "..." : "Aktywuj PRO"}
              </button>
            )}
            <button
              type="button"
              onClick={() => openNewModal("mechanika")}
              className="rounded-lg bg-blue-600 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-blue-500"
            >
              + Mechanika
            </button>
            <button
              type="button"
              onClick={() => openNewModal("wulkanizacja")}
              className="rounded-lg bg-amber-500 px-3.5 py-1.5 text-sm font-semibold text-zinc-950 hover:bg-amber-400"
            >
              + Wulkanizacja
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm text-zinc-300 hover:bg-zinc-800"
            >
              Wyloguj
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6">
        {paymentBanner === "success" && (
          <div className="mb-4 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-3 text-sm text-emerald-200">
            Płatność przyjęta! Subskrypcja PRO jest aktywna (jeśli odznaka jeszcze nie zmieniła się na PRO, odśwież stronę za chwilę).
          </div>
        )}
        {paymentBanner === "cancel" && (
          <div className="mb-4 rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 py-3 text-sm text-amber-200">
            Płatność została anulowana. Możesz wrócić do aktywacji PRO w dowolnym momencie.
          </div>
        )}

        <div className="mb-5 flex flex-wrap items-center gap-3">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Szukaj po nr rej., kliencie, telefonie, aucie lub usłudze..."
            className="w-full flex-1 rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-2.5 text-sm outline-none focus:border-blue-500"
          />
          <div className="flex rounded-xl border border-zinc-800 bg-zinc-900 p-1 text-xs">
            {(["all", "mechanika", "wulkanizacja"] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`rounded-lg px-3 py-1.5 font-medium capitalize ${
                  categoryFilter === cat ? "bg-zinc-800 text-white" : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {cat === "all" ? "Wszystkie" : cat}
              </button>
            ))}
          </div>
          {activeTab === "calendar" && (
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2.5 text-sm outline-none focus:border-blue-500"
            />
          )}
        </div>

        {dataLoading ? (
          <div className="py-12 text-center text-sm text-zinc-400">Pobieranie danych z chmury...</div>
        ) : (
          <>
            {activeTab === "calendar" && (
              <>
                <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4">
                    <div className="text-xs text-zinc-400">Wizyty w dniu {selectedDate || "..."}</div>
                    <div className="mt-1 text-2xl font-bold">{daySummary.count}</div>
                  </div>
                  <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4">
                    <div className="text-xs text-zinc-400">Suma kosztów (bez anulowanych)</div>
                    <div className="mt-1 text-2xl font-bold">{daySummary.revenue.toFixed(2)} zł</div>
                  </div>
                  <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4">
                    <div className="text-xs text-zinc-400">Aktywne stanowiska</div>
                    <div className="mt-1 text-2xl font-bold">{bays.length}</div>
                  </div>
                </div>

                <div className="mb-4 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedBayFilter("all")}
                    className={`rounded-full border px-3 py-1 text-xs font-medium ${
                      selectedBayFilter === "all"
                        ? "border-blue-500 bg-blue-500/20 text-blue-200"
                        : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    Wszystkie stanowiska
                  </button>
                  {bays.map((bay) => (
                    <button
                      type="button"
                      key={bay.id}
                      onClick={() => setSelectedBayFilter(bay.id)}
                      className={`flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${
                        selectedBayFilter === bay.id
                          ? "border-zinc-200 bg-zinc-800 text-white"
                          : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: bay.color }} />
                      {bay.name}
                    </button>
                  ))}
                </div>

                {dayAppointments.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-10 text-center">
                    <p className="text-sm text-zinc-400">Brak zapisanych wizyt na ten dzień.</p>
                    <div className="mt-4 flex justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => openNewModal("mechanika")}
                        className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500"
                      >
                        + Mechanika
                      </button>
                      <button
                        type="button"
                        onClick={() => openNewModal("wulkanizacja")}
                        className="rounded-xl bg-amber-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-amber-400"
                      >
                        + Wulkanizacja
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                    {dayAppointments.map((item) => {
                      const bay = getBay(item.bay_id);
                      const st = STATUS_META[item.status] || STATUS_META.scheduled;
                      const total = calcTotal(item);
                      const tasks = item.details?.tasks ?? [];
                      const doneCount = tasks.filter((t) => t.done).length;

                      return (
                        <div
                          key={item.id}
                          onClick={() => openEditModal(item)}
                          className="cursor-pointer rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4 transition hover:border-zinc-600"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="h-3 w-3 rounded-full" style={{ backgroundColor: bay.color }} />
                              <span className="text-sm font-semibold">
                                {item.time} ({item.duration_min} min)
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                                  item.category === "wulkanizacja"
                                    ? "border-amber-500/30 bg-amber-500/15 text-amber-300"
                                    : "border-blue-500/30 bg-blue-500/15 text-blue-300"
                                }`}
                              >
                                {item.category === "wulkanizacja" ? "Wulkanizacja" : "Mechanika"}
                              </span>
                              <span className={`rounded-full border px-2 py-0.5 text-[11px] ${st.badge}`}>
                                {st.label}
                              </span>
                            </div>
                          </div>

                          <div className="mt-2 text-base font-bold text-white">
                            {item.plate || "BRAK REJ."} • {item.vehicle || "Pojazd"}
                          </div>
                          <div className="text-sm text-zinc-300">{item.service_name || "Usługa"}</div>

                          {(item.customer_name || item.phone) && (
                            <div className="mt-1.5 text-xs text-zinc-400">
                              {item.customer_name} {item.phone ? `• ${item.phone}` : ""}
                            </div>
                          )}

                          {item.category === "mechanika" && tasks.length > 0 && (
                            <div className="mt-2 rounded-lg bg-zinc-950/70 px-2.5 py-1.5 text-xs text-zinc-300">
                              Zadania: {doneCount}/{tasks.length} zrobione
                            </div>
                          )}

                          {item.category === "wulkanizacja" && (
                            <div className="mt-2 rounded-lg bg-zinc-950/70 px-2.5 py-1.5 text-xs text-amber-300">
                              {formatTireSummary(item) || "Dane kół do uzupełnienia"}
                            </div>
                          )}

                          <div className="mt-3 flex items-center justify-between border-t border-zinc-800 pt-2.5 text-xs">
                            <span className="text-zinc-400">{bay.name}</span>
                            <span className="text-sm font-bold text-emerald-400">{total.toFixed(2)} zł</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}

            {activeTab === "history" && (
              <div className="overflow-x-auto rounded-2xl border border-zinc-800 bg-zinc-900/70">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-zinc-800 text-xs text-zinc-400">
                    <tr>
                      <th className="px-4 py-3">Data / Godz.</th>
                      <th className="px-4 py-3">Kategoria</th>
                      <th className="px-4 py-3">Rejestracja / Auto</th>
                      <th className="px-4 py-3">Klient</th>
                      <th className="px-4 py-3">Usługa / Szczegóły</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Koszt</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {historyAppointments.map((item) => (
                      <tr
                        key={item.id}
                        onClick={() => openEditModal(item)}
                        className="cursor-pointer hover:bg-zinc-800/50"
                      >
                        <td className="px-4 py-3 whitespace-nowrap">
                          {item.date} {item.time}
                        </td>
                        <td className="px-4 py-3 capitalize text-zinc-300">{item.category}</td>
                        <td className="px-4 py-3 font-semibold">
                          {item.plate || "-"}{" "}
                          <span className="font-normal text-zinc-400">{item.vehicle}</span>
                        </td>
                        <td className="px-4 py-3 text-zinc-300">
                          {item.customer_name || "-"} {item.phone ? `(${item.phone})` : ""}
                        </td>
                        <td className="px-4 py-3">
                          <div>{item.service_name}</div>
                          {item.category === "wulkanizacja" && (
                            <div className="text-xs text-amber-300">{formatTireSummary(item)}</div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-xs ${
                              (STATUS_META[item.status] || STATUS_META.scheduled).badge
                            }`}
                          >
                            {(STATUS_META[item.status] || STATUS_META.scheduled).label}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-emerald-400">
                          {calcTotal(item).toFixed(2)} zł
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {activeTab === "settings" && (
              <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5 space-y-4">
                  <h2 className="text-base font-bold">Dane firmy i subskrypcja</h2>
                  <div>
                    <label className="text-xs text-zinc-400">Nazwa warsztatu</label>
                    <div className="mt-1 flex gap-2">
                      <input
                        type="text"
                        value={workshopName}
                        onChange={(e) => setWorkshopName(e.target.value)}
                        className="flex-1 rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm outline-none focus:border-blue-500"
                      />
                      <button
                        type="button"
                        onClick={saveWorkshopName}
                        className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500"
                      >
                        Zapisz
                      </button>
                    </div>
                  </div>
                  <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-xs text-zinc-400 space-y-1">
                    <div>
                      Plan: <span className="text-zinc-200">{billing?.plan || "free"}</span>
                    </div>
                    <div>
                      Status:{" "}
                      <span className="text-zinc-200">
                        {billing?.subscription_status || "inactive"}
                      </span>
                    </div>
                    {billing?.trial_ends_at && (
                      <div>
                        Koniec triala:{" "}
                        <span className="text-zinc-200">
                          {new Date(billing.trial_ends_at).toLocaleDateString("pl-PL")}
                        </span>
                      </div>
                    )}
                  </div>
                  {billing?.plan !== "pro" && billing?.subscription_status !== "active" && (
                    <button
                      type="button"
                      disabled={checkoutLoading}
                      onClick={handleSubscribe}
                      className="w-full rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                    >
                      {checkoutLoading ? "Przekierowuję..." : "Aktywuj PRO"}
                    </button>
                  )}
                </div>

                <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5 space-y-4">
                  <h2 className="text-base font-bold">Stanowiska</h2>
                  <form onSubmit={addBay} className="flex gap-2">
                    <input
                      type="text"
                      value={newBayName}
                      onChange={(e) => setNewBayName(e.target.value)}
                      placeholder="np. Podnośnik 3"
                      className="flex-1 rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm outline-none focus:border-blue-500"
                    />
                    <input
                      type="color"
                      value={newBayColor}
                      onChange={(e) => setNewBayColor(e.target.value)}
                      className="h-10 w-12 cursor-pointer rounded-xl border border-zinc-700 bg-zinc-950 p-1"
                    />
                    <button
                      type="submit"
                      className="rounded-xl bg-zinc-100 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-white"
                    >
                      Dodaj
                    </button>
                  </form>

                  <div className="space-y-2">
                    {bays.map((bay) => (
                      <div
                        key={bay.id}
                        className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className="h-3 w-3 rounded-full"
                            style={{ backgroundColor: bay.color }}
                          />
                          <span>{bay.name}</span>
                        </div>
                        {bays.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeBay(bay.id)}
                            className="text-xs text-rose-400 hover:text-rose-300"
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
          </>
        )}
      </main>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl border border-zinc-800 bg-zinc-900 p-6 my-8">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <h2 className="text-lg font-bold">{editingId ? "Edytuj wizytę" : "Nowa wizyta"}</h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-sm text-zinc-400 hover:text-white"
              >
                Zamknij
              </button>
            </div>

            <form onSubmit={saveAppointment} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div>
                  <label className="text-xs text-zinc-400">Data</label>
                  <input
                    type="date"
                    required
                    value={form.date}
                    onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs text-zinc-400">Godzina</label>
                  <input
                    type="time"
                    required
                    value={form.time}
                    onChange={(e) => setForm((f) => ({ ...f, time: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs text-zinc-400">Czas (min)</label>
                  <input
                    type="number"
                    min={15}
                    step={15}
                    value={form.duration_min}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, duration_min: Number(e.target.value) || 60 }))
                    }
                    className="mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs text-zinc-400">Status</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as Status }))}
                    className="mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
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
                  <label className="text-xs text-zinc-400">Stanowisko</label>
                  <select
                    value={form.bay_id || ""}
                    onChange={(e) => setForm((f) => ({ ...f, bay_id: e.target.value || null }))}
                    className="mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                  >
                    {bays.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-zinc-400">Kategoria</label>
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
                    className="mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                  >
                    <option value="mechanika">Mechanika</option>
                    <option value="wulkanizacja">Wulkanizacja</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs text-zinc-400">Nr rejestracyjny</label>
                  <input
                    type="text"
                    value={form.plate}
                    onChange={(e) => setForm((f) => ({ ...f, plate: e.target.value }))}
                    placeholder="np. DOA 1234A"
                    className="mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm uppercase"
                  />
                </div>
                <div>
                  <label className="text-xs text-zinc-400">Pojazd</label>
                  <input
                    type="text"
                    value={form.vehicle}
                    onChange={(e) => setForm((f) => ({ ...f, vehicle: e.target.value }))}
                    placeholder="np. VW Golf 7"
                    className="mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs text-zinc-400">Klient</label>
                  <input
                    type="text"
                    value={form.customer_name}
                    onChange={(e) => setForm((f) => ({ ...f, customer_name: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs text-zinc-400">Telefon</label>
                  <input
                    type="text"
                    value={form.phone}
                    onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs text-zinc-400">Usługa</label>
                <input
                  type="text"
                  value={form.service_name}
                  onChange={(e) => setForm((f) => ({ ...f, service_name: e.target.value }))}
                  placeholder="np. Wymiana klocków hamulcowych"
                  className="mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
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
                  <label className="text-xs text-zinc-400">Robocizna (zł)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={form.labor_cost}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, labor_cost: Number(e.target.value) || 0 }))
                    }
                    className="mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs text-zinc-400">Części (zł)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={form.parts_cost}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, parts_cost: Number(e.target.value) || 0 }))
                    }
                    className="mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs text-zinc-400">Rabat (zł)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={form.discount}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, discount: Number(e.target.value) || 0 }))
                    }
                    className="mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs text-zinc-400">Notatki</label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex items-center justify-between border-t border-zinc-800 pt-4">
                {editingId ? (
                  <button
                    type="button"
                    onClick={() => deleteAppointment(editingId)}
                    className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-sm text-rose-300 hover:bg-rose-500/20"
                  >
                    Usuń wizytę
                  </button>
                ) : (
                  <div className="text-sm font-semibold text-emerald-400">
                    Razem: {calcTotal(form).toFixed(2)} zł
                  </div>
                )}

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="rounded-xl border border-zinc-700 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-800"
                  >
                    Anuluj
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="rounded-xl bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                  >
                    {saving ? "Zapisywanie..." : "Zapisz"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}