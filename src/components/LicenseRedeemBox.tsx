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
    <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-2">
      <label className="text-sm font-medium">Masz klucz licencyjny?</label>
      <div className="flex gap-2">
        <input
          type="text"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="PRO-XXXX-XXXX"
          required
          className="flex-1 rounded border px-3 py-2 text-sm uppercase"
        />
        <button
          type="submit"
          disabled={loading}
          className="rounded bg-black px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {loading ? "Aktywuję..." : "Aktywuj klucz"}
        </button>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {message && <p className="text-sm text-green-600">{message}</p>}
    </form>
  );
}