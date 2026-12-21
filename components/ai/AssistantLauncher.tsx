"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { Bot, Send, Sparkles } from "@/components/ui/icons";
import { Button } from "@/components/ui/Button";
import { Modal, ModalBody } from "@/components/ui/Modal";
import { useConnectivityStatus } from "@/lib/shell/use-connectivity";
import { useOfflineStatus } from "@/lib/offline/provider";
import { assistantPageContextFromPath } from "@/lib/ai/auth/assistant-page-context";
import { usePathname } from "next/navigation";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";
import { assistantWorkModeDetails, ASSISTANT_WORK_MODES, defaultAssistantWorkMode, type AssistantWorkMode } from "@/lib/ai/work-modes";
import { clampLauncherPosition, dockLauncherToEdge, type LauncherBounds, type LauncherEdge, type LauncherPosition } from "@/lib/ai/launcher-position";

type AnswerSource = { title: string; href?: string; sourceType: "help" | "report" | "record"; asOf?: string };
type AiDisclosure = { id: string; version: string; contentMarkdown: string };
type ChatTurn = { role: "user" | "assistant"; content: string; sources?: AnswerSource[] };
const ERROR_COPY = "The assistant is temporarily unavailable. Continue with the page’s normal workflow or try again later.";
const LAUNCHER_SIZE = 56;
const EDGE_GAP = 24;
const POSITION_STORAGE_KEY = "wims:assistant-launcher-position:v1";

function launcherBounds(safe: { floor: boolean; scanFlow: boolean; desktopSidebarOpen: boolean }): LauncherBounds {
  const desktop = window.innerWidth >= 1024;
  const minLeft = desktop ? (safe.desktopSidebarOpen ? 280 : 80) : EDGE_GAP;
  const maxLeft = Math.max(minLeft, window.innerWidth - LAUNCHER_SIZE - EDGE_GAP);
  const minTop = safe.scanFlow ? EDGE_GAP : desktop ? 84 : 64;
  const bottomClearance = safe.floor && !desktop && !safe.scanFlow ? 128 : EDGE_GAP;
  const maxTop = Math.max(minTop, window.innerHeight - LAUNCHER_SIZE - bottomClearance);
  return { minLeft, maxLeft, minTop, maxTop };
}

function positionAnnouncement(edge: LauncherEdge): string {
  return `Assistant button docked to the ${edge} edge.`;
}

function chatErrorMessage(status: number, code: string | undefined): string {
  if (code === "openrouter_free_quota") {
    return "The OpenRouter free request limit has been reached. Wait for it to reset, then try again. An administrator can review the account’s OpenRouter usage.";
  }
  if (code === "free_provider_capacity") {
    return "The free model provider is temporarily at capacity. Wait a few minutes, then try again.";
  }
  if (code === "provider_rate_limited") {
    return "OpenRouter or its free model provider is rate limiting requests. Wait a few minutes, then try again. If this continues, ask an administrator to review OpenRouter’s usage limits.";
  }
  if (code === "assistant_rate_limited") {
    return "The assistant is receiving requests too quickly. Wait about a minute, then try again.";
  }
  if (code === "assistant_quota_exhausted" || status === 429) {
    return "The assistant has reached its request limit. Try again later.";
  }
  if (code === "assistant_not_configured") {
    return "The assistant is not configured for this environment. Contact your administrator.";
  }
  return ERROR_COPY;
}

export function AssistantLauncher({ floor, scanFlow, desktopSidebarOpen, openRequest = 0 }: { floor: boolean; scanFlow: boolean; desktopSidebarOpen: boolean; openRequest?: number }) {
  const pathname = usePathname() ?? "/";
  const pageContext = assistantPageContextFromPath(pathname);
  const { formatDateTime } = useFormatSettings();
  const connectivity = useConnectivityStatus();
  const offline = useOfflineStatus();
  const isOnline = offline.connectivity === "checking" ? connectivity !== "offline" : offline.connectivity === "online";
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [disclosure, setDisclosure] = useState<AiDisclosure | null>(null);
  const [disclosureOpen, setDisclosureOpen] = useState(false);
  const [disclosureConfirmed, setDisclosureConfirmed] = useState(false);
  const [disclosureBusy, setDisclosureBusy] = useState(false);
  const [disclosureError, setDisclosureError] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const [workMode, setWorkMode] = useState<AssistantWorkMode>(() => defaultAssistantWorkMode(pageContext));
  const [position, setPosition] = useState<LauncherPosition>({ left: 0, top: 0 });
  const [positionReady, setPositionReady] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [moveAnnouncement, setMoveAnnouncement] = useState("");
  const dragStart = useRef<{ pointerId: number; x: number; y: number; left: number; top: number } | null>(null);
  const didDrag = useRef(false);
  const modeChosen = useRef(false);

  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (openRequest > 0) setOpen(true);
  }, [openRequest]);
  useEffect(() => {
    if (!positionReady) {
      let saved: LauncherPosition | null = null;
      try {
        const value = JSON.parse(window.localStorage.getItem(POSITION_STORAGE_KEY) ?? "null") as Partial<LauncherPosition> | null;
        if (value && Number.isFinite(value.left) && Number.isFinite(value.top)) saved = { left: value.left!, top: value.top! };
      } catch { /* Use the default placement when storage is unavailable or malformed. */ }
      const bottomOffset = floor ? 136 : 24;
      const bounds = launcherBounds({ floor, scanFlow, desktopSidebarOpen });
      setPosition(dockLauncherToEdge(saved ?? { left: window.innerWidth - LAUNCHER_SIZE - 24, top: window.innerHeight - LAUNCHER_SIZE - bottomOffset }, bounds).position);
      setPositionReady(true);
    }
  }, [floor, scanFlow, desktopSidebarOpen, positionReady]);

  useEffect(() => {
    const settle = () => setPosition((current) => dockLauncherToEdge(current, launcherBounds({ floor, scanFlow, desktopSidebarOpen })).position);
    if (positionReady) settle();
    const onResize = () => settle();
    window.addEventListener("resize", onResize);
    window.visualViewport?.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.visualViewport?.removeEventListener("resize", onResize);
    };
  }, [floor, scanFlow, desktopSidebarOpen, positionReady]);

  useEffect(() => {
    if (!positionReady) return;
    try { window.localStorage.setItem(POSITION_STORAGE_KEY, JSON.stringify(position)); } catch { /* Dragging still works for this page view. */ }
  }, [position, positionReady]);

  useEffect(() => {
    if (!modeChosen.current && turns.length === 0) setWorkMode(defaultAssistantWorkMode(pageContext));
  }, [pageContext, turns.length]);

  function startDrag(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || !positionReady) return;
    dragStart.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, left: position.left, top: position.top };
    didDrag.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveDrag(event: PointerEvent<HTMLButtonElement>) {
    const start = dragStart.current;
    if (!start || start.pointerId !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) + Math.abs(dy) > 5) didDrag.current = true;
    if (didDrag.current) {
      setIsDragging(true);
      setPosition(clampLauncherPosition({ left: start.left + dx, top: start.top + dy }, launcherBounds({ floor, scanFlow, desktopSidebarOpen })));
    }
  }

  function endDrag(event: PointerEvent<HTMLButtonElement>) {
    const start = dragStart.current;
    if (!start || start.pointerId !== event.pointerId) return;
    dragStart.current = null;
    const moved = Math.abs(event.clientX - start.x) + Math.abs(event.clientY - start.y) > 5;
    if ((didDrag.current || moved) && event.type === "pointerup") {
      const rawPosition = { left: start.left + event.clientX - start.x, top: start.top + event.clientY - start.y };
      const docked = dockLauncherToEdge(rawPosition, launcherBounds({ floor, scanFlow, desktopSidebarOpen }));
      setPosition(docked.position);
      setMoveAnnouncement(positionAnnouncement(docked.edge));
      didDrag.current = true;
    } else if (event.type === "pointercancel") {
      setPosition({ left: start.left, top: start.top });
    }
    setIsDragging(false);
    if (didDrag.current) window.setTimeout(() => { didDrag.current = false; }, 0);
  }

  function moveWithKeyboard(event: KeyboardEvent<HTMLButtonElement>) {
    const delta = event.shiftKey ? 64 : 20;
    const offsets: Record<string, LauncherPosition> = {
      ArrowLeft: { left: -delta, top: 0 }, ArrowRight: { left: delta, top: 0 },
      ArrowUp: { left: 0, top: -delta }, ArrowDown: { left: 0, top: delta },
    };
    if (!offsets[event.key]) return;
    event.preventDefault();
    const bounds = launcherBounds({ floor, scanFlow, desktopSidebarOpen });
    const currentEdge = dockLauncherToEdge(position, bounds).edge;
    let next: { position: LauncherPosition; edge: LauncherEdge };
    if (!event.shiftKey) {
      const edgeByKey: Record<string, LauncherEdge> = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "top", ArrowDown: "bottom" };
      next = dockLauncherToEdge(position, bounds, edgeByKey[event.key]);
    } else if (currentEdge === "left" || currentEdge === "right") {
      const offset = event.key === "ArrowUp" ? -64 : event.key === "ArrowDown" ? 64 : 0;
      next = dockLauncherToEdge({ ...position, top: position.top + offset }, bounds, currentEdge);
    } else {
      const offset = event.key === "ArrowLeft" ? -64 : event.key === "ArrowRight" ? 64 : 0;
      next = dockLauncherToEdge({ ...position, left: position.left + offset }, bounds, currentEdge);
    }
    setPosition(next.position);
    setMoveAnnouncement(positionAnnouncement(next.edge));
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || busy || !isOnline) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    setTurns((current) => [...current, { role: "user", content: trimmed }]);
    setQuestion("");
    try {
      const response = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: trimmed, pageContext, workMode }),
      });
      const result = await response.json() as { answer?: string; sources?: AnswerSource[]; code?: string; needsDisclosure?: boolean };
      if (response.status === 428 && result.needsDisclosure) {
        setTurns((current) => current.slice(0, -1));
        setQuestion(trimmed);
        setDisclosureError(null);
        setDisclosureConfirmed(false);
        try {
          const disclosureResponse = await fetch("/api/ai/disclosure", { cache: "no-store" });
          const disclosureResult = await disclosureResponse.json() as { document?: AiDisclosure; error?: string };
          if (!disclosureResponse.ok || !disclosureResult.document) throw new Error(disclosureResult.error ?? "The AI disclosure is not available yet.");
          setDisclosure(disclosureResult.document);
          setDisclosureOpen(true);
        } catch {
          setError("The AI disclosure is not available yet. Try again later.");
        }
        return;
      }
      if (!response.ok || typeof result.answer !== "string") {
        setError(chatErrorMessage(response.status, result.code));
        return;
      }
      setTurns((current) => [...current, { role: "assistant", content: result.answer!, sources: result.sources ?? [] }]);
    } catch {
      setError(ERROR_COPY);
    } finally {
      setBusy(false);
    }
  }

  async function acknowledgeDisclosure() {
    if (!disclosure || !disclosureConfirmed || disclosureBusy) return;
    setDisclosureBusy(true);
    setDisclosureError(null);
    try {
      const response = await fetch("/api/ai/disclosure", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ versionId: disclosure.id, confirmed: true }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) {
        setDisclosureError(result.error ?? "Your acknowledgment could not be recorded. Try again later.");
        return;
      }
      setDisclosureOpen(false);
      setDisclosure(null);
      setDisclosureConfirmed(false);
      setError(null);
      setNotice("Disclosure acknowledged. Your question is ready to send.");
    } catch {
      setDisclosureError("Your acknowledgment could not be recorded. Try again later.");
    } finally {
      setDisclosureBusy(false);
    }
  }

  return (
    <>
      {mounted && createPortal(
        <div className={`print-hide fixed z-[45] hidden lg:block ${isDragging ? "" : "transition-[left,top] duration-200 ease-out motion-reduce:transition-none"}`} style={{ left: position.left, top: position.top, visibility: positionReady ? "visible" : "hidden" }}>
          <button
            type="button"
            data-icon-tile
            aria-label="Open WIMS assistant. Drag to move and dock to a screen edge. Use arrow keys to dock, or Shift and arrow keys to move along an edge."
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-describedby="assistant-launcher-help"
            title="Drag to move; release to dock to the nearest screen edge"
            onPointerDown={startDrag}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onKeyDown={moveWithKeyboard}
            onClick={(event) => {
              if (didDrag.current) { didDrag.current = false; event.preventDefault(); return; }
              setOpen(true);
            }}
            className="flex h-14 w-14 touch-none items-center justify-center rounded-full border border-primary/20 bg-primary text-surface shadow-elevation-3 transition-colors hover:bg-primary/90 active:bg-primary/80 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
          >
            <Sparkles size={18} aria-hidden="true" />
          </button>
          <span id="assistant-launcher-help" className="sr-only">Open the WIMS assistant. Drag it to a position and release to dock it to the nearest edge. Arrow keys dock it to an edge; hold Shift with an arrow key to move along an edge.</span>
          <span className="sr-only" aria-live="polite">{moveAnnouncement}</span>
        </div>,
        document.body,
      )}

      <Modal
        isOpen={open}
        onClose={() => setOpen(false)}
        title="WIMS assistant"
        description="AI-generated guidance based on information you can access. Review source links before acting."
        ariaLabel="WIMS AI assistant"
        surface="floor"
        size="full"
        className="!inset-0 !left-0 !top-0 !h-dvh !max-h-dvh !w-full !max-w-none !translate-x-0 !translate-y-0 !rounded-none md:!inset-y-6 md:!left-auto md:!right-6 md:!top-6 md:!h-[calc(100dvh-3rem)] md:!max-h-[calc(100dvh-3rem)] md:!w-[min(32rem,calc(100vw-3rem))] md:!translate-x-0 md:!translate-y-0 md:!rounded-2xl"
      >
        <ModalBody className="flex flex-col gap-4 p-4 md:p-6">
          <div className="shrink-0 border-b border-border pb-3">
            <label htmlFor="assistant-work-mode" className="font-label text-body-md font-semibold text-text-primary">Choose an assistant focus</label>
            <select
              id="assistant-work-mode"
              value={workMode}
              onChange={(event) => {
                if (ASSISTANT_WORK_MODES.some((mode) => mode.id === event.target.value)) {
                  modeChosen.current = true;
                  setWorkMode(event.target.value as AssistantWorkMode);
                }
              }}
              aria-describedby="assistant-work-mode-description"
              className="mt-1 min-h-11 w-full rounded-lg border border-border bg-surface px-3 py-2 font-body text-body-md text-text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary"
            >
              {ASSISTANT_WORK_MODES.map((mode) => <option key={mode.id} value={mode.id}>{mode.label}</option>)}
            </select>
            <p id="assistant-work-mode-description" className="mt-1 text-body-sm text-text-secondary">{assistantWorkModeDetails(workMode).description} Your access stays based on your WIMS role.</p>
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto" aria-live="polite" aria-relevant="additions text">
            {turns.length === 0 && (
              <div className="rounded-xl border border-border bg-background p-4 text-body-md text-text-primary">
                <p className="flex items-center gap-2 font-semibold"><Bot size={20} aria-hidden="true" /> Ask about this page or your authorized WIMS data.</p>
                <p className="mt-2 text-text-secondary">The assistant can explain records and guide you to the right screen. It cannot approve or change records.</p>
              </div>
            )}
            {turns.map((turn, index) => (
              <article key={`${turn.role}-${index}`} className={`max-w-[92%] rounded-xl border border-border p-3 text-body-md ${turn.role === "user" ? "ml-auto bg-primary/5" : "mr-auto bg-surface"}`}>
                <p className="mb-1 font-label text-label font-bold text-text-secondary">{turn.role === "user" ? "You" : "WIMS assistant · AI generated"}</p>
                <p className="whitespace-pre-wrap text-text-primary">{turn.content}</p>
                {turn.sources && turn.sources.length > 0 && (
                  <div className="mt-3 border-t border-border pt-2">
                    <p className="font-label text-label font-bold text-text-secondary">Sources</p>
                    <ul className="mt-1 space-y-1">
                      {turn.sources.map((source) => (
                        <li key={`${source.href ?? "no-link"}-${source.title}`}>
                          {source.href ? (
                            <a className="font-body text-body-md text-primary underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary" href={source.href}>
                              {source.title}{source.asOf ? ` · as of ${formatDateTime(source.asOf)}` : ""}
                            </a>
                          ) : (
                            <span className="font-body text-body-md text-text-secondary">
                              {source.title}{source.asOf ? ` · as of ${formatDateTime(source.asOf)}` : ""}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </article>
            ))}
            {busy && <p role="status" className="text-body-md text-text-secondary">Checking authorized sources…</p>}
            {error && <p role="alert" className="rounded-lg border border-status-held/40 bg-status-held/5 p-3 text-body-md text-text-primary">{error}</p>}
            {notice && <p role="status" className="rounded-lg border border-border bg-background p-3 text-body-md text-text-primary">{notice}</p>}
            {!isOnline && <p role="status" className="rounded-lg border border-border bg-background p-3 text-body-md text-text-secondary">The assistant needs an internet connection. No message was sent.</p>}
          </div>
          <form onSubmit={submit} className="flex flex-col gap-2 border-t border-border pt-3">
            <label htmlFor="assistant-question" className="font-label text-body-md font-semibold text-text-primary">Your question</label>
            <textarea
              id="assistant-question"
              value={question}
              maxLength={1600}
              onChange={(event) => setQuestion(event.target.value)}
              rows={3}
              className="min-h-24 w-full resize-y rounded-xl border border-border bg-surface p-3 font-body text-body-md text-text-primary placeholder:text-text-secondary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary"
              placeholder="Ask a question about this page…"
              disabled={!isOnline || busy}
            />
            <div className="flex items-center justify-between gap-3">
              <span className="font-body text-body-sm text-text-secondary">{question.length}/1600</span>
              <Button type="submit" variant="primary" size="floor" surface="floor" disabled={!isOnline || busy || !question.trim()} leftIcon={<Send size={18} aria-hidden="true" />}>
                Send question
              </Button>
            </div>
          </form>
        </ModalBody>
      </Modal>

      <Modal
        isOpen={disclosureOpen}
        onClose={() => setDisclosureOpen(false)}
        title="Before you use the AI assistant"
        description="Review how your question and authorized WIMS information are handled. You can continue using WIMS without the assistant."
        ariaLabel="AI assistant disclosure"
        surface="floor"
        size="lg"
      >
        <ModalBody className="flex flex-col gap-4 p-4 md:p-6">
          <p className="font-label text-label text-text-secondary">Disclosure version {disclosure?.version}</p>
          <article className="max-h-[45dvh] overflow-y-auto rounded-lg border border-border bg-background p-4 font-body text-body-md leading-relaxed text-text-primary whitespace-pre-wrap">
            {disclosure?.contentMarkdown ?? "The AI disclosure is not available yet."}
          </article>
          <label className="flex min-h-11 items-start gap-3 font-body text-body-md text-text-primary">
            <input type="checkbox" checked={disclosureConfirmed} onChange={(event) => setDisclosureConfirmed(event.target.checked)} className="mt-1 h-5 w-5 accent-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary" />
            <span>I have read this disclosure and acknowledge it.</span>
          </label>
          {disclosureError && <p role="alert" className="rounded-lg border border-status-held/40 bg-status-held/5 p-3 font-body text-body-md text-text-primary">{disclosureError}</p>}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" size="lg" surface="floor" onClick={() => setDisclosureOpen(false)}>Continue without assistant</Button>
            <Button type="button" size="floor" surface="floor" disabled={!disclosureConfirmed || disclosureBusy} onClick={acknowledgeDisclosure}>
              {disclosureBusy ? "Recording acknowledgment…" : "Acknowledge"}
            </Button>
          </div>
        </ModalBody>
      </Modal>
    </>
  );
}
