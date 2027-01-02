"use client";

import React, { useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

export interface TireStorageItem {
  id: string;
  plate: string;
  customer_name: string;
  phone: string;
  tire_size: string;
  season: "lato" | "zima" | "caloroczne";
  rim_type: "alu" | "stal";
  location: string;
  tread_mm: string;
  notes: string;
  status: "stored" | "returned";
  stored_at: string;
}

interface Props {
  supabase: SupabaseClient;
  userId: string;
  items: TireStorageItem[];
  onChange: React.Dispatch<React.SetStateAction<TireStorageItem[]>>;
}

const INPUT_CLASS =
  "w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 outline-none transition focus:border-amber-500/80 focus:ring-2 focus:ring-amber-500/20";

export function TireStorageTab({ supabase, userId, items, onChange }: Props) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"stored" | "returned" | "all">("stored");
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    plate: "",
    customer_name: "",
    phone: "",
    tire_size: "",
    season: "zima" as "lato" | "zima" | "caloroczne",
    rim_type: "alu" as "alu" | "stal",
    location: "",
    tread_mm: "",
    notes: "",
  });

  const filtered = useMemo(() => {
    return items
      .filter((i) => (statusFilter === "all" ? true : i.status === statusFilter))
      .filter((i) => {
        if (!search.trim()) return true;
        const q = search.toLowerCase();
        return (
          i.plate.toLowerCase().includes(q) ||
          i.customer_name.toLowerCase().includes(q) ||
          i.phone.toLowerCase().includes(q) ||
          i.tire_size.toLowerCase().includes(q) ||
          i.location.toLowerCase().includes(q)
        );
      });
  }, [items, search, statusFilter]);

  async function addSet(e: React.FormEvent) {
    e.preventDefault();
    if (!form.plate.trim() && !form.customer_name.trim()) return;
    setSaving(true);
    try {
      const { data, error } = await supabase
        .from("tire_storage")
        .insert({
          owner_id: userId,
          plate: form.plate.toUpperCase().trim(),
          customer_name: form.customer_name.trim(),
          phone: form.phone.trim(),
          tire_size: form.tire_size.trim(),
          season: form.season,
          rim_type: form.rim_type,
          location: form.location.trim(),
          tread_mm: form.tread_mm.trim(),
          notes: form.notes.trim(),
          status: "stored",
        })
        .select("*")
        .single();

      if (!error && data) {
        onChange((prev) => [data as TireStorageItem, ...prev]);
        setForm({
          plate: "",
          customer_name: "",
          phone: "",
          tire_size: "",
          season: "zima",
          rim_type: "alu",
          location: "",
          tread_mm: "",
          notes: "",
        });
      }
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(item: TireStorageItem) {
    const nextStatus = item.status === "stored" ? "returned" : "stored";
    const { error } = await supabase
      .from("tire_storage")
      .update({ status: nextStatus })
      .eq("id", item.id)
      .eq("owner_id", userId);
    if (!error) {
      onChange((prev) => prev.map((x) => (x.id === item.id ? { ...x, status: nextStatus } : x)));
    }
  }

  async function removeItem(id: string) {
    const { error } = await supabase
      .from("tire_storage")
      .delete()
      .eq("id", id)
      .eq("owner_id", userId);
    if (!error) {
      onChange((prev) => prev.filter((x) => x.id !== id));
    }
  }

  return (
    <div className="space-y-6">
      <form
        onSubmit={addSet}
        className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/75 p-5"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-white">Przyjmij komplet do przechowalni</h2>
          <span className="text-xs text-zinc-400">
            Na stanie: <span className="font-semibold text-amber-300">{items.filter((i) => i.status === "stored").length}</span> kompletów
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <input
            type="text"
            placeholder="Nr rej. (np. GD 1234A)"
            value={form.plate}
            onChange={(e) => setForm((f) => ({ ...f, plate: e.target.value }))}
            className={`${INPUT_CLASS} uppercase`}
          />
          <input
            type="text"
            placeholder="Klient"
            value={form.customer_name}
            onChange={(e) => setForm((f) => ({ ...f, customer_name: e.target.value }))}
            className={INPUT_CLASS}
          />
          <input
            type="text"
            placeholder="Telefon"
            value={form.phone}
            onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
            className={INPUT_CLASS}
          />
          <input
            type="text"
            placeholder="Rozmiar (np. 205/55 R16)"
            value={form.tire_size}
            onChange={(e) => setForm((f) => ({ ...f, tire_size: e.target.value }))}
            className={INPUT_CLASS}
          />
          <select
            value={form.season}
            onChange={(e) =>
              setForm((f) => ({ ...f, season: e.target.value as "lato" | "zima" | "caloroczne" }))
            }
            className={INPUT_CLASS}
          >
            <option value="zima">Sezon: Zima</option>
            <option value="lato">Sezon: Lato</option>
            <option value="caloroczne">Sezon: Całoroczne</option>
          </select>
          <select
            value={form.rim_type}
            onChange={(e) => setForm((f) => ({ ...f, rim_type: e.target.value as "alu" | "stal" }))}
            className={INPUT_CLASS}
          >
            <option value="alu">Felgi: Alu</option>
            <option value="stal">Felgi: Stal</option>
          </select>
          <input
            type="text"
            placeholder="Regał / miejsce (np. A3)"
            value={form.location}
            onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
            className={INPUT_CLASS}
          />
          <input
            type="text"
            placeholder="Bieżnik (np. 6.5 mm)"
            value={form.tread_mm}
            onChange={(e) => setForm((f) => ({ ...f, tread_mm: e.target.value }))}
            className={INPUT_CLASS}
          />
        </div>

        <div className="flex flex-wrap gap-3">
          <input
            type="text"
            placeholder="Uwagi (np. jedna opona łatana, brak dekielków)"
            value={form.notes}
            onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
            className={`flex-1 ${INPUT_CLASS}`}
          />
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-amber-400 active:scale-[0.97] disabled:opacity-50"
          >
            {saving ? "Zapisywanie..." : "+ Przyjmij komplet"}
          </button>
        </div>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Szukaj po rej., kliencie, rozmiarze lub regale..."
          className={`max-w-md flex-1 ${INPUT_CLASS}`}
        />
        <div className="flex gap-1 rounded-xl border border-zinc-800 bg-zinc-900 p-1 text-xs">
          {(
            [
              ["stored", "W magazynie"],
              ["returned", "Wydane"],
              ["all", "Wszystkie"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`rounded-lg px-3 py-1.5 font-medium transition ${
                statusFilter === key ? "bg-zinc-800 text-white" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-zinc-800 bg-zinc-900/70">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-zinc-800 bg-zinc-950/90 text-xs uppercase text-zinc-400">
            <tr>
              <th className="px-4 py-3">Regał</th>
              <th className="px-4 py-3">Rejestracja / Klient</th>
              <th className="px-4 py-3">Opony</th>
              <th className="px-4 py-3">Bieżnik / Przyjęcie</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Akcje</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/70">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-zinc-400">
                  Brak kompletów w przechowalni.
                </td>
              </tr>
            ) : (
              filtered.map((item) => (
                <tr key={item.id} className="hover:bg-zinc-800/40">
                  <td className="px-4 py-3 font-mono font-bold text-amber-300">
                    {item.location || "—"}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-white">{item.plate || "—"}</div>
                    <div className="text-xs text-zinc-400">
                      {item.customer_name || "—"} {item.phone ? `• ${item.phone}` : ""}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-zinc-200">
                    <div>{item.tire_size || "—"}</div>
                    <div className="text-xs capitalize text-zinc-400">
                      {item.season} • {item.rim_type === "stal" ? "stalówki" : "alu"}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-zinc-400">
                    <div>{item.tread_mm || "—"}</div>
                    <div>{item.stored_at}</div>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-xs ${
                        item.status === "stored"
                          ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                          : "border-zinc-700 bg-zinc-800 text-zinc-400"
                      }`}
                    >
                      {item.status === "stored" ? "W magazynie" : "Wydane"}
                    </span>
                  </td>
                  <td className="space-x-2 whitespace-nowrap px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => toggleStatus(item)}
                      className="rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-xs text-zinc-200 hover:bg-zinc-700"
                    >
                      {item.status === "stored" ? "Wydaj" : "Przywróć"}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeItem(item.id)}
                      className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1 text-xs text-rose-300 hover:bg-rose-500/20"
                    >
                      Usuń
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}