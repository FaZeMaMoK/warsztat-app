"use client";

import { useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

export function LicenseRedeemBox({
  supabase,
  onSuccess,
}: {
  supabase: SupabaseClient;
  onSuccess?: (expiresAt: string | null) => void;
}) {
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session?.access_token) {
        setError("Zaloguj się ponownie, aby aktywować klucz.");
        return;
      }

      const res = await fetch("/api/license/redeem", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ code }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setError(data?.error ?? "Nie udało się aktywować klucza.");
        return;
      }

      setMessage("Licencja PRO została aktywowana.");
      setCode("");
      onSuccess?.(data.pro_expires_at ?? null);
    } catch {
      setError("Błąd połączenia z serwerem.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-2.5 rounded-2xl border border-zinc-800/90 bg-zinc-950/75 p-4 text-left shadow-inner"
    >
      <label className="block text-xs font-medium text-zinc-400">
        Masz klucz licencyjny?
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          type="text"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="PRO-XXXX-XXXX"
          required
          className="flex-1 rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 font-mono text-sm uppercase tracking-widest text-zinc-100 placeholder:text-zinc-500 outline-none transition focus:border-blue-500/80 focus:ring-2 focus:ring-blue-500/20"
        />
        <button
          type="submit"
          disabled={loading}
          className="rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-4 py-2.5 text-sm font-semibold text-emerald-300 transition hover:bg-emerald-500/25 active:scale-[0.99] disabled:opacity-50"
        >
          {loading ? "Aktywuję..." : "Aktywuj klucz"}
        </button>
      </div>
      {error && (
        <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          {error}
        </p>
      )}
      {message && (
        <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
          {message}
        </p>
      )}
    </form>
  );
}