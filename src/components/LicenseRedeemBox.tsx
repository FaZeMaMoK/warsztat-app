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
```[cite: 8]

---

### 2. `src/components/JobCategorySection.tsx`

```tsx
"use client";

import React, { useState } from "react";

export type JobCategory = "mechanika" | "wulkanizacja";

export interface MechanicTask {
  id: string;
  text: string;
  done: boolean;
}

export interface TireDetails {
  tire_size: string;
  rim_type: "alu" | "stal";
  service_type: "przekladka_opon" | "przekladka_kol" | "wywazanie" | "naprawa";
  has_tpms: boolean;
  storage: boolean;
}

export interface JobDetails {
  tasks?: MechanicTask[];
  tire?: TireDetails;
}

const DEFAULT_TIRE: TireDetails = {
  tire_size: "",
  rim_type: "alu",
  service_type: "przekladka_opon",
  has_tpms: false,
  storage: false,
};

const FIELD_CLASS =
  "w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 outline-none transition focus:border-blue-500/80 focus:ring-2 focus:ring-blue-500/20";

export function normalizeJobDetails(category: JobCategory, raw: unknown): JobDetails {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (category === "wulkanizacja") {
    const tireRaw = (obj.tire && typeof obj.tire === "object" ? obj.tire : obj) as Record<string, unknown>;
    return {
      tire: {
        tire_size: String(tireRaw.tire_size ?? ""),
        rim_type: tireRaw.rim_type === "stal" ? "stal" : "alu",
        service_type:
          tireRaw.service_type === "przekladka_kol" ||
          tireRaw.service_type === "wywazanie" ||
          tireRaw.service_type === "naprawa"
            ? tireRaw.service_type
            : "przekladka_opon",
        has_tpms: Boolean(tireRaw.has_tpms),
        storage: Boolean(tireRaw.storage),
      },
    };
  }

  const tasksRaw = Array.isArray(obj.tasks) ? obj.tasks : [];
  return {
    tasks: tasksRaw.map((t, idx) => {
      const item = (t && typeof t === "object" ? t : {}) as Record<string, unknown>;
      return {
        id: String(item.id ?? `task-${idx}`),
        text: String(item.text ?? ""),
        done: Boolean(item.done),
      };
    }),
  };
}

interface Props {
  category: JobCategory;
  details: JobDetails;
  onChange: (nextCategory: JobCategory, nextDetails: JobDetails) => void;
}

export function JobCategorySection({ category, details, onChange }: Props) {
  const [newTaskText, setNewTaskText] = useState("");

  const tasks = details.tasks ?? [];
  const tire: TireDetails = { ...DEFAULT_TIRE, ...(details.tire ?? {}) };

  function switchCategory(next: JobCategory) {
    if (next === category) return;
    if (next === "mechanika") {
      onChange("mechanika", { tasks: tasks.length ? tasks : [] });
    } else {
      onChange("wulkanizacja", { tire });
    }
  }

  function addTask() {
    const trimmed = newTaskText.trim();
    if (!trimmed) return;
    const nextTasks: MechanicTask[] = [
      ...tasks,
      { id: crypto.randomUUID(), text: trimmed, done: false },
    ];
    setNewTaskText("");
    onChange("mechanika", { ...details, tasks: nextTasks });
  }

  function toggleTask(id: string) {
    const nextTasks = tasks.map((t) => (t.id === id ? { ...t, done: !t.done } : t));
    onChange("mechanika", { ...details, tasks: nextTasks });
  }

  function removeTask(id: string) {
    const nextTasks = tasks.filter((t) => t.id !== id);
    onChange("mechanika", { ...details, tasks: nextTasks });
  }

  function updateTire(patch: Partial<TireDetails>) {
    onChange("wulkanizacja", { tire: { ...tire, ...patch } });
  }

  return (
    <div className="space-y-3.5 rounded-2xl border border-zinc-800/90 bg-zinc-950/70 p-4">
      <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-zinc-800/80 bg-zinc-900/90 p-1">
        <button
          type="button"
          onClick={() => switchCategory("mechanika")}
          className={`rounded-lg py-2 text-sm font-semibold transition ${
            category === "mechanika"
              ? "bg-blue-600 text-white shadow-sm shadow-blue-600/25"
              : "text-zinc-400 hover:text-white"
          }`}
        >
          Mechanika
        </button>
        <button
          type="button"
          onClick={() => switchCategory("wulkanizacja")}
          className={`rounded-lg py-2 text-sm font-semibold transition ${
            category === "wulkanizacja"
              ? "bg-amber-500 text-zinc-950 shadow-sm shadow-amber-500/20"
              : "text-zinc-400 hover:text-white"
          }`}
        >
          Wulkanizacja
        </button>
      </div>

      {category === "mechanika" ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-zinc-300">
              Lista czynności po kolei{" "}
              <span className="tabular-nums text-zinc-400">
                ({tasks.filter((t) => t.done).length}/{tasks.length})
              </span>
            </label>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={newTaskText}
              onChange={(e) => setNewTaskText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addTask();
                }
              }}
              placeholder="Np. Olej + filtry, klocki przód, łącznik..."
              className={`flex-1 ${FIELD_CLASS}`}
            />
            <button
              type="button"
              onClick={addTask}
              className="rounded-xl border border-zinc-700/80 bg-zinc-800 px-4 py-2 text-sm font-semibold text-white transition hover:bg-zinc-700"
            >
              Dodaj
            </button>
          </div>

          {tasks.length > 0 && (
            <ul className="space-y-1.5">
              {tasks.map((task, idx) => (
                <li
                  key={task.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-zinc-900/80 px-3.5 py-2.5 text-sm transition hover:border-zinc-700"
                >
                  <label className="flex flex-1 cursor-pointer items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={task.done}
                      onChange={() => toggleTask(task.id)}
                      className="h-4 w-4 rounded accent-blue-500"
                    />
                    <span className="text-xs tabular-nums text-zinc-500">{idx + 1}.</span>
                    <span className={task.done ? "text-zinc-500 line-through" : "text-zinc-100"}>
                      {task.text}
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() => removeTask(task.id)}
                    className="rounded-lg px-2 py-1 text-xs font-medium text-rose-400 transition hover:bg-rose-500/10 hover:text-rose-300"
                  >
                    Usuń
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <div className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="text-xs font-medium text-zinc-400">Rozmiar kół / opon</label>
              <input
                type="text"
                value={tire.tire_size}
                onChange={(e) => updateTire({ tire_size: e.target.value })}
                placeholder="np. 205/55 R16"
                className={`mt-1.5 ${FIELD_CLASS} focus:border-amber-500/80 focus:ring-amber-500/20`}
              />
            </div>

            <div>
              <label className="text-xs font-medium text-zinc-400">Felgi</label>
              <select
                value={tire.rim_type}
                onChange={(e) =>
                  updateTire({ rim_type: e.target.value === "stal" ? "stal" : "alu" })
                }
                className={`mt-1.5 ${FIELD_CLASS} focus:border-amber-500/80 focus:ring-amber-500/20`}
              >
                <option value="alu">Aluminiowe (alu)</option>
                <option value="stal">Stalowe (stalówki)</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-medium text-zinc-400">Zakres usługi</label>
              <select
                value={tire.service_type}
                onChange={(e) =>
                  updateTire({
                    service_type: e.target.value as TireDetails["service_type"],
                  })
                }
                className={`mt-1.5 ${FIELD_CLASS} focus:border-amber-500/80 focus:ring-amber-500/20`}
              >
                <option value="przekladka_opon">Przekładka opon</option>
                <option value="przekladka_kol">Przekładka całych kół</option>
                <option value="wywazanie">Samo wyważanie opon</option>
                <option value="naprawa">Naprawa / łatanie</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 pt-1 text-sm">
            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-zinc-800/80 bg-zinc-900/70 px-3 py-2 text-zinc-200 transition hover:border-zinc-700">
              <input
                type="checkbox"
                checked={tire.has_tpms}
                onChange={(e) => updateTire({ has_tpms: e.target.checked })}
                className="h-4 w-4 rounded accent-amber-500"
              />
              Czujniki TPMS
            </label>
            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-zinc-800/80 bg-zinc-900/70 px-3 py-2 text-zinc-200 transition hover:border-zinc-700">
              <input
                type="checkbox"
                checked={tire.storage}
                onChange={(e) => updateTire({ storage: e.target.checked })}
                className="h-4 w-4 rounded accent-amber-500"
              />
              Przechowalnia kół
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
```[cite: 7]
