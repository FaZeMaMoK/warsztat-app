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
    <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5">
      <div className="grid grid-cols-2 gap-2 rounded-xl bg-zinc-900 p-1">
        <button
          type="button"
          onClick={() => switchCategory("mechanika")}
          className={`rounded-lg py-2 text-sm font-semibold transition ${
            category === "mechanika"
              ? "bg-blue-600 text-white"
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
              ? "bg-amber-500 text-zinc-950"
              : "text-zinc-400 hover:text-white"
          }`}
        >
          Wulkanizacja
        </button>
      </div>

      {category === "mechanika" ? (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-zinc-300">
              Lista czynności po kolei ({tasks.filter((t) => t.done).length}/{tasks.length})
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
              className="flex-1 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm outline-none focus:border-blue-500"
            />
            <button
              type="button"
              onClick={addTask}
              className="rounded-xl bg-zinc-800 px-4 py-2 text-sm font-semibold text-white hover:bg-zinc-700"
            >
              Dodaj
            </button>
          </div>

          {tasks.length > 0 && (
            <ul className="space-y-1.5">
              {tasks.map((task, idx) => (
                <li
                  key={task.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm"
                >
                  <label className="flex flex-1 cursor-pointer items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={task.done}
                      onChange={() => toggleTask(task.id)}
                      className="h-4 w-4 accent-blue-500"
                    />
                    <span className="text-xs text-zinc-500">{idx + 1}.</span>
                    <span className={task.done ? "text-zinc-500 line-through" : "text-zinc-100"}>
                      {task.text}
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() => removeTask(task.id)}
                    className="text-xs text-rose-400 hover:underline"
                  >
                    Usuń
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="text-xs text-zinc-400">Rozmiar kół / opon</label>
              <input
                type="text"
                value={tire.tire_size}
                onChange={(e) => updateTire({ tire_size: e.target.value })}
                placeholder="np. 205/55 R16"
                className="mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm outline-none focus:border-amber-500"
              />
            </div>

            <div>
              <label className="text-xs text-zinc-400">Felgi</label>
              <select
                value={tire.rim_type}
                onChange={(e) =>
                  updateTire({ rim_type: e.target.value === "stal" ? "stal" : "alu" })
                }
                className="mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm outline-none focus:border-amber-500"
              >
                <option value="alu">Aluminiowe (alu)</option>
                <option value="stal">Stalowe (stalówki)</option>
              </select>
            </div>

            <div>
              <label className="text-xs text-zinc-400">Zakres usługi</label>
              <select
                value={tire.service_type}
                onChange={(e) =>
                  updateTire({
                    service_type: e.target.value as TireDetails["service_type"],
                  })
                }
                className="mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm outline-none focus:border-amber-500"
              >
                <option value="przekladka_opon">Przekładka opon</option>
                <option value="przekladka_kol">Przekładka całych kół</option>
                <option value="wywazanie">Samo wyważanie opon</option>
                <option value="naprawa">Naprawa / łatanie</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-4 pt-1 text-sm">
            <label className="flex cursor-pointer items-center gap-2 text-zinc-200">
              <input
                type="checkbox"
                checked={tire.has_tpms}
                onChange={(e) => updateTire({ has_tpms: e.target.checked })}
                className="h-4 w-4 accent-amber-500"
              />
              Czujniki TPMS
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-zinc-200">
              <input
                type="checkbox"
                checked={tire.storage}
                onChange={(e) => updateTire({ storage: e.target.checked })}
                className="h-4 w-4 accent-amber-500"
              />
              Przechowalnia kół
            </label>
          </div>
        </div>
      )}
    </div>
  );
}