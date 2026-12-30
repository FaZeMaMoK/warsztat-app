import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const DEFAULT_ADMINS = ["natgab3107@gmail.com"];

function getAdminEmails(): string[] {
  const fromEnv = (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return fromEnv.length > 0 ? fromEnv : DEFAULT_ADMINS;
}

function getServiceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error("Brak NEXT_PUBLIC_SUPABASE_URL lub SUPABASE_SERVICE_ROLE_KEY.");
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function requireAdmin(req: NextRequest) {
  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) {
    return { error: NextResponse.json({ error: "Brak tokena autoryzacji." }, { status: 401 }) };
  }

  const adminClient = getServiceClient();
  const { data, error } = await adminClient.auth.getUser(token);
  const email = data.user?.email?.toLowerCase() || "";

  if (error || !data.user || !getAdminEmails().includes(email)) {
    return { error: NextResponse.json({ error: "Brak uprawnień administratora." }, { status: 403 }) };
  }

  return { adminClient, adminUser: data.user };
}

function makeLicenseCode(): string {
  const part = () => crypto.randomBytes(2).toString("hex").toUpperCase();
  return `WARSZTAT-${part()}-${part()}`;
}

export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req);
  if ("error" in auth) return auth.error;

  const { adminClient } = auth;

  const [workshopsRes, keysRes, usersRes] = await Promise.all([
    adminClient
      .from("workshops")
      .select("id, owner_id, name, plan, subscription_status, current_period_end, trial_ends_at")
      .order("name", { ascending: true }),
    adminClient
      .from("license_keys")
      .select("id, code, plan, duration_days, is_active, used_by, used_at, created_at")
      .order("created_at", { ascending: false })
      .limit(100),
    adminClient.auth.admin.listUsers({ page: 1, perPage: 200 }),
  ]);

  if (workshopsRes.error || keysRes.error) {
    return NextResponse.json(
      { error: workshopsRes.error?.message || keysRes.error?.message || "Błąd odczytu." },
      { status: 500 }
    );
  }

  const emailById = new Map<string, string>();
  for (const u of usersRes.data?.users || []) {
    if (u.id && u.email) emailById.set(u.id, u.email);
  }

  const workshops = (workshopsRes.data || []).map((w) => ({
    ...w,
    owner_email: emailById.get(w.owner_id) || "",
  }));

  const keys = (keysRes.data || []).map((k) => ({
    ...k,
    used_by_email: k.used_by ? emailById.get(k.used_by) || k.used_by : null,
  }));

  return NextResponse.json({ workshops, keys });
}

export async function POST(req: NextRequest) {
  const auth = await requireAdmin(req);
  if ("error" in auth) return auth.error;

  const { adminClient } = auth;
  const body = await req.json().catch(() => ({}));
  const action = String(body.action || "");

  if (action === "generate_codes") {
    const count = Math.max(1, Math.min(25, Number(body.count) || 1));
    const durationDays = Math.max(1, Math.min(3650, Number(body.durationDays) || 30));
    const rows = Array.from({ length: count }, () => ({
      code: makeLicenseCode(),
      plan: "pro",
      duration_days: durationDays,
      is_active: true,
    }));

    const { data, error } = await adminClient
      .from("license_keys")
      .insert(rows)
      .select("id, code, plan, duration_days, is_active, used_by, used_at, created_at");

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ created: data || [] });
  }

  if (action === "grant_license") {
    const days = Math.max(1, Math.min(3650, Number(body.durationDays) || 30));
    const periodEnd = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();

    let ownerId = String(body.ownerId || "").trim();
    const targetEmail = String(body.email || "").trim().toLowerCase();

    if (!ownerId && targetEmail) {
      const { data: listData } = await adminClient.auth.admin.listUsers({ page: 1, perPage: 500 });
      const found = (listData?.users || []).find((u) => u.email?.toLowerCase() === targetEmail);
      if (!found) {
        return NextResponse.json({ error: "Nie znaleziono użytkownika o tym e-mailu." }, { status: 404 });
      }
      ownerId = found.id;
    }

    if (!ownerId) {
      return NextResponse.json({ error: "Podaj ownerId lub e-mail użytkownika." }, { status: 400 });
    }

    const { data: existing } = await adminClient
      .from("workshops")
      .select("id")
      .eq("owner_id", ownerId)
      .maybeSingle();

    if (existing) {
      const { error } = await adminClient
        .from("workshops")
        .update({
          plan: "pro",
          subscription_status: "active",
          current_period_end: periodEnd,
        })
        .eq("owner_id", ownerId);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    } else {
      const { error } = await adminClient.from("workshops").insert({
        owner_id: ownerId,
        name: "Mój Warsztat",
        plan: "pro",
        subscription_status: "active",
        current_period_end: periodEnd,
        trial_ends_at: null,
      });
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  }

  if (action === "revoke_license") {
    const ownerId = String(body.ownerId || "").trim();
    if (!ownerId) {
      return NextResponse.json({ error: "Brak ownerId." }, { status: 400 });
    }

    const { error } = await adminClient
      .from("workshops")
      .update({
        plan: "free",
        subscription_status: "inactive",
        current_period_end: null,
      })
      .eq("owner_id", ownerId);

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  if (action === "toggle_key") {
    const keyId = String(body.keyId || "").trim();
    const isActive = Boolean(body.isActive);
    if (!keyId) {
      return NextResponse.json({ error: "Brak keyId." }, { status: 400 });
    }

    const { error } = await adminClient
      .from("license_keys")
      .update({ is_active: isActive })
      .eq("id", keyId);

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Nieznana akcja." }, { status: 400 });
}