import { NextResponse } from "next/server";
import crypto from "crypto";
import { createClient } from "@supabase/supabase-js";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function makeCode(prefix = "PRO") {
  const bytes = crypto.randomBytes(8);
  const part = Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
  return `${prefix}-${part.slice(0, 4)}-${part.slice(4, 8)}`;
}

export async function POST(req: Request) {
  const secret = req.headers.get("x-admin-secret");
  if (!process.env.ADMIN_LICENSE_SECRET || secret !== process.env.ADMIN_LICENSE_SECRET) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const count = Math.min(Math.max(Number(body?.count ?? 1), 1), 100);
  const durationDays = Math.min(Math.max(Number(body?.durationDays ?? 30), 1), 3650);
  const maxUses = Math.min(Math.max(Number(body?.maxUses ?? 1), 1), 1000);
  const expiresAt = typeof body?.expiresAt === "string" ? body.expiresAt : null;
  const notes = typeof body?.notes === "string" ? body.notes : null;

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );

  const rows = Array.from({ length: count }, () => ({
    code: makeCode("PRO"),
    duration_days: durationDays,
    max_uses: maxUses,
    expires_at: expiresAt,
    notes,
  }));

  const { data, error } = await supabase
    .from("license_keys")
    .insert(rows)
    .select("code, duration_days, max_uses, expires_at");

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ keys: data });
}