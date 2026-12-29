import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

function getAdminSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error("Brak konfiguracji Supabase");
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function getAnonSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error("Brak konfiguracji Supabase anon");
  }
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const code = typeof body?.code === "string" ? body.code.trim() : "";

    if (!code || code.length < 6) {
      return NextResponse.json(
        { error: "Podaj poprawny klucz licencyjny." },
        { status: 400 }
      );
    }

    const authHeader = req.headers.get("authorization") ?? "";
    const token = authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : "";

    if (!token) {
      return NextResponse.json({ error: "Brak autoryzacji." }, { status: 401 });
    }

    const anonSupabase = getAnonSupabase();
    const {
      data: { user },
      error: authError,
    } = await anonSupabase.auth.getUser(token);

    if (authError || !user) {
      return NextResponse.json({ error: "Brak autoryzacji." }, { status: 401 });
    }

    const admin = getAdminSupabase();

    // Dopasuj kolumnę właściciela do swojego schematu (np. owner_id lub user_id)
    const { data: workshop, error: wsError } = await admin
      .from("workshops")
      .select("id")
      .eq("owner_id", user.id)
      .maybeSingle();

    if (wsError || !workshop) {
      return NextResponse.json(
        { error: "Nie znaleziono warsztatu przypisanego do konta." },
        { status: 404 }
      );
    }

    const { data, error } = await admin.rpc("redeem_license_key", {
      p_code: code,
      p_workshop_id: workshop.id,
    });

    if (error) {
      return NextResponse.json(
        { error: "Błąd podczas aktywacji klucza." },
        { status: 500 }
      );
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row?.ok) {
      const messages: Record<string, string> = {
        INVALID_KEY: "Nieprawidłowy klucz licencyjny.",
        KEY_EXPIRED: "Ten klucz wygasł.",
        KEY_EXHAUSTED: "Ten klucz został już wykorzystany.",
        ALREADY_REDEEMED_BY_WORKSHOP: "Ten warsztat użył już tego klucza.",
        WORKSHOP_NOT_FOUND: "Nie znaleziono warsztatu.",
      };
      return NextResponse.json(
        { error: messages[row?.error_code] ?? "Nie udało się aktywować klucza." },
        { status: 400 }
      );
    }

    return NextResponse.json({
      ok: true,
      pro_expires_at: row.pro_expires_at,
    });
  } catch {
    return NextResponse.json({ error: "Błąd serwera." }, { status: 500 });
  }
}