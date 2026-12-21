"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  createPersonalReminder,
  deletePersonalReminder,
  listPersonalReminders,
  setPersonalReminderCompletion,
  updatePersonalReminder,
} from "@/lib/actions/dashboard-reminders";
import type { PersonalReminder } from "@/lib/dashboard/personal-reminders";
import { FilterDateInput } from "@/components/ui/FilterDateInput";
import { useConnectivityStatus } from "@/lib/shell/use-connectivity";

type ListState = "loading" | "ready" | "empty" | "unavailable" | "forbidden" | "offline" | "checking";
type Input = { title: string; dueDate: string; priority: "low" | "normal" | "high" | "" };
const emptyInput: Input = { title: "", dueDate: "", priority: "" };

function reminderError(error: string): string {
  if (error === "forbidden") return "Your session is no longer available. Refresh the dashboard to try again.";
  if (error === "invalid") return "Check the reminder details and try again.";
  if (error === "not_found") return "That reminder is no longer available. Refresh the list and try again.";
  return "Reminders are unavailable right now. Reconnect if needed, then try again.";
}

function reminderMutationError(action: "add" | "update" | "complete" | "delete", error: string): string {
  if (error === "forbidden") return "Your session is no longer available. Refresh the dashboard, then try again.";
  if (error === "invalid") return "Check the reminder details and try again.";
  if (error === "not_found") return "That reminder is no longer available. Refresh the list and try again.";
  const labels = { add: "added", update: "updated", complete: "updated", delete: "deleted" };
  return `The reminder was not ${labels[action]}. Try again.`;
}

function dueLabel(dueDate: string | null): string {
  if (!dueDate) return "No due date";
  const [year, month, day] = dueDate.split("-").map(Number);
  return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" })
    .format(new Date(Date.UTC(year!, month! - 1, day!)));
}

function ordered(items: PersonalReminder[]): PersonalReminder[] {
  return items.map((item, index) => ({ item, index }))
    .sort((a, b) => (a.item.dueDate ?? "9999-12-31").localeCompare(b.item.dueDate ?? "9999-12-31") || a.index - b.index)
    .map(({ item }) => item);
}

export function PersonalRemindersWidget({ title = "My Reminders" }: { title?: string }) {
  const id = useId();
  const connectivity = useConnectivityStatus();
  const [items, setItems] = useState<PersonalReminder[]>([]);
  const [state, setState] = useState<ListState>("loading");
  const [entered, setEntered] = useState(false);
  const [retry, setRetry] = useState(0);
  const [form, setForm] = useState<Input>(emptyInput);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const containerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const element = containerRef.current;
    if (!element || !("IntersectionObserver" in window)) { setEntered(true); return; }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) { setEntered(true); observer.disconnect(); }
    }, { rootMargin: "200px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!entered) return;
    if (connectivity === "checking") { setState("checking"); return; }
    if (connectivity === "offline") { setItems([]); setState("offline"); return; }
    let active = true;
    setState("loading"); setItems([]); setError("");
    void listPersonalReminders().then((result) => {
      if (!active) return;
      if (!result.ok) { setState(result.error === "forbidden" ? "forbidden" : "unavailable"); setError(reminderError(result.error)); return; }
      const next = ordered(result.data);
      setItems(next); setState(next.length ? "ready" : "empty");
    }).catch(() => { if (active) { setState("unavailable"); setError(reminderError("unavailable")); } });
    return () => { active = false; };
  }, [connectivity, entered, retry]);

  const updateForm = (key: keyof Input, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const beginEdit = (item: PersonalReminder) => {
    setEditingId(item.id); setDeleteId(null);
    setForm({ title: item.title, dueDate: item.dueDate ?? "", priority: item.priority ?? "" });
    setNotice(""); setError("");
  };
  const cancelForm = () => { setEditingId(null); setForm(emptyInput); setError(""); };

  const saveForm = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (connectivity !== "online" || busy) { setError("Reconnect to save a reminder. Reminders are not saved offline."); return; }
    const input = { title: form.title.trim(), dueDate: form.dueDate || null, priority: form.priority || null };
    if (!input.title) { setError("Enter a reminder title."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const result = editingId
        ? await updatePersonalReminder(editingId, input)
        : await createPersonalReminder(input);
      if (!result.ok) { setError(reminderMutationError(editingId ? "update" : "add", result.error)); return; }
      setItems((current) => ordered(editingId
        ? current.map((item) => item.id === result.data.id ? result.data : item)
        : [...current, result.data]));
      setState("ready"); setEditingId(null); setForm(emptyInput);
      setNotice(editingId ? "Reminder updated." : "Reminder added.");
    } catch {
      setError(reminderMutationError(editingId ? "update" : "add", "unavailable"));
    } finally { setBusy(false); }
  };

  const complete = async (item: PersonalReminder, isComplete: boolean) => {
    if (connectivity !== "online" || busyId) { setError("Reconnect to update a reminder. Changes are not saved offline."); return; }
    setBusyId(item.id); setError(""); setNotice("");
    try {
      const result = await setPersonalReminderCompletion(item.id, isComplete);
      if (!result.ok) { setError(reminderMutationError("complete", result.error)); return; }
      setItems((current) => ordered(current.map((entry) => entry.id === item.id ? result.data : entry)));
      setNotice(result.data.isComplete ? "Personal reminder marked complete." : "Personal reminder marked incomplete.");
    } catch { setError(reminderMutationError("complete", "unavailable")); }
    finally { setBusyId(null); }
  };

  const remove = async (id: string) => {
    if (connectivity !== "online" || busyId) { setError("Reconnect to delete a reminder. Changes are not saved offline."); return; }
    setBusyId(id); setError(""); setNotice("");
    try {
      const result = await deletePersonalReminder(id);
      if (!result.ok) { setError(reminderMutationError("delete", result.error)); return; }
      setItems((current) => current.filter((item) => item.id !== result.data.id));
      setState((current) => items.length <= 1 ? "empty" : current);
      setDeleteId(null); setNotice("Reminder deleted.");
    } catch { setError(reminderMutationError("delete", "unavailable")); }
    finally { setBusyId(null); }
  };

  const statusText: Record<ListState, string> = {
    loading: "Loading your reminders…", checking: "Checking your connection…",
    offline: "You're offline. Your reminders are unavailable until you reconnect.",
    empty: "No reminders yet. Add one for yourself.",
    unavailable: "Your reminders are unavailable right now. Try again.",
    forbidden: "Your session is no longer available. Refresh the dashboard to try again.",
    ready: "",
  };

  return <section ref={containerRef} aria-labelledby={`${id}-title`} className="min-w-0 rounded-xl border border-border bg-surface-white p-3 shadow-elevation-1">
    <div className="flex min-h-8 items-center justify-between gap-3 border-b border-border pb-2">
      <h2 id={`${id}-title`} className="font-body text-[15px] font-semibold leading-5 text-on-surface">{title}</h2>
      <span className="shrink-0 rounded-full bg-surface-light-grey px-2.5 py-1 font-body text-[12px] font-semibold leading-4 tabular-nums text-text-grey">{state === "ready" ? `${items.length} / 50` : "Personal"}</span>
    </div>
    {(notice || error) && <p className="mt-3 font-body text-[14px] leading-5 text-text-grey" role={error ? "alert" : "status"}>{error || notice}</p>}
    {state !== "ready" && <div className="mt-2 rounded-lg bg-surface-light-grey px-3 py-2" role={state === "unavailable" || state === "forbidden" || state === "offline" ? "alert" : "status"}>
      <p className="font-body text-[13px] leading-5 text-text-grey">{statusText[state]}</p>
      {state === "unavailable" && <button type="button" onClick={() => setRetry((value) => value + 1)} className="mt-2 min-h-11 rounded-lg border border-border bg-surface-white px-3 font-body text-[14px] font-semibold text-brand-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy">Retry</button>}
    </div>}
    {state === "ready" && <ul className="mt-2 divide-y divide-border" aria-label="Personal reminders">
      {items.map((item) => <li key={item.id} className="py-3 first:pt-2 last:pb-2">
        {editingId === item.id ? <form onSubmit={saveForm} className="space-y-3 rounded-lg bg-surface-light-grey p-3" aria-label={`Edit ${item.title}`}>
          <ReminderFields form={form} update={updateForm} disabled={busy} />
          <div className="flex flex-wrap gap-2"><button disabled={busy} className="min-h-11 rounded-lg bg-brand-navy px-3 font-body text-[14px] font-semibold text-white disabled:opacity-60">Save</button><button type="button" onClick={cancelForm} disabled={busy} className="min-h-11 rounded-lg border border-border bg-surface-white px-3 font-body text-[14px] font-semibold text-on-surface">Cancel</button></div>
        </form> : <div className="flex min-w-0 items-start gap-3">
          <input type="checkbox" checked={item.isComplete} disabled={connectivity !== "online" || busyId === item.id} onChange={(event) => void complete(item, event.currentTarget.checked)} aria-label={`Mark ${item.title} ${item.isComplete ? "incomplete" : "complete"}`} className="mt-1 h-5 w-5 shrink-0 accent-brand-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy" />
          <div className="min-w-0 flex-1">
            <p className={`break-words font-body text-[14px] font-semibold leading-5 text-on-surface ${item.isComplete ? "line-through opacity-70" : ""}`}>{item.title}</p>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 font-body text-[12px] leading-4 text-text-grey">
              <span>{dueLabel(item.dueDate)}</span>{item.priority && <span className="rounded-full bg-surface-light-grey px-2 py-0.5 capitalize">{item.priority} priority</span>}
            </div>
            {deleteId === item.id && <p className="mt-2 font-body text-[14px] leading-5 text-text-grey">Delete this personal reminder? <button type="button" disabled={busyId === item.id} onClick={() => void remove(item.id)} className="min-h-11 px-2 font-semibold text-status-held underline">Delete</button><button type="button" onClick={() => setDeleteId(null)} className="min-h-11 px-2 font-semibold text-brand-navy underline">Keep</button></p>}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button type="button" onClick={() => beginEdit(item)} disabled={connectivity !== "online" || Boolean(busyId)} aria-label={`Edit ${item.title}`} className="min-h-11 min-w-11 rounded-lg border border-border font-body text-[12px] font-semibold text-brand-navy hover:bg-surface-light-grey focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy disabled:opacity-50">Edit</button>
            <button type="button" onClick={() => setDeleteId((current) => current === item.id ? null : item.id)} disabled={connectivity !== "online" || Boolean(busyId)} aria-label={`Delete ${item.title}`} className="min-h-11 min-w-11 rounded-lg border border-border font-body text-[12px] font-semibold text-status-held hover:bg-surface-light-grey focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy disabled:opacity-50">Delete</button>
          </div>
        </div>}
      </li>)}
    </ul>}
    {(state === "empty" || state === "ready") && !editingId && connectivity === "online" && <form onSubmit={saveForm} className="mt-2 space-y-2 border-t border-border pt-2" aria-label="Add a personal reminder">
      <ReminderFields form={form} update={updateForm} disabled={busy} />
      <button type="submit" disabled={busy} className="min-h-11 rounded-lg bg-brand-navy px-4 font-body text-[14px] font-semibold text-white hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy disabled:opacity-60">{busy ? "Saving…" : "Add reminder"}</button>
    </form>}
  </section>;
}

function ReminderFields({ form, update, disabled }: { form: Input; update: (key: keyof Input, value: string) => void; disabled: boolean }) {
  const fieldClass = "mt-1 min-h-11 w-full min-w-0 rounded-lg border border-border bg-surface-white px-3 font-body text-[13px] leading-5 text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy disabled:opacity-60";
  return <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
    <label className="min-w-0 font-body text-[11px] font-semibold leading-4 text-text-grey sm:col-span-2">Reminder title
      <input required maxLength={160} value={form.title} onChange={(event) => update("title", event.currentTarget.value)} disabled={disabled} placeholder="What do you need to remember?" className={fieldClass} />
    </label>
    <FilterDateInput label="Due date" value={form.dueDate} onChange={(event) => update("dueDate", event.currentTarget.value)} disabled={disabled} compact className="min-w-0 font-body text-[11px] font-semibold leading-4 text-text-grey" />
    <label className="min-w-0 font-body text-[11px] font-semibold leading-4 text-text-grey">Priority
      <select value={form.priority} onChange={(event) => update("priority", event.currentTarget.value)} disabled={disabled} className={fieldClass}>
        <option value="">No priority</option><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option>
      </select>
    </label>
  </div>;
}
