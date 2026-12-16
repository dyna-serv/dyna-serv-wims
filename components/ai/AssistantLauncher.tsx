"use client";

import { useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Bot, Send, Sparkles } from "@/components/ui/icons";
import { Button } from "@/components/ui/Button";
import { Modal, ModalBody } from "@/components/ui/Modal";
import { useConnectivityStatus } from "@/lib/shell/use-connectivity";
import { useOfflineStatus } from "@/lib/offline/provider";
import { assistantPageContextFromPath } from "@/lib/ai/auth/assistant-page-context";
import { usePathname } from "next/navigation";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";

type AnswerSource = { title: string; href: string; sourceType: "help" | "report" | "record"; asOf?: string };
type ChatTurn = { role: "user" | "assistant"; content: string; sources?: AnswerSource[] };
const ERROR_COPY = "The assistant is temporarily unavailable. Continue with the page’s normal workflow or try again later.";
const launcherStyle = { right: "max(1rem, env(safe-area-inset-right))", bottom: "max(1rem, env(safe-area-inset-bottom))" };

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

export function AssistantLauncher(_props: { floor: boolean; scanFlow: boolean; desktopSidebarOpen: boolean }) {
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
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || busy || !isOnline) return;
    setError(null);
    setBusy(true);
    setTurns((current) => [...current, { role: "user", content: trimmed }]);
    setQuestion("");
    try {
      const response = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: trimmed, pageContext }),
      });
      const result = await response.json() as { answer?: string; sources?: AnswerSource[]; code?: string };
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

  return (
    <>
      {mounted && createPortal(
        <div className="print:hidden fixed z-[45]" style={launcherStyle}>
          <button
            type="button"
            aria-label="Open WIMS assistant"
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-describedby="assistant-launcher-help"
            title="Open WIMS assistant"
            onClick={() => setOpen(true)}
            className="flex h-14 w-14 items-center justify-center rounded-full border border-primary/20 bg-primary text-surface shadow-elevation-3 transition-colors hover:bg-primary/90 active:bg-primary/80 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
          >
            <Sparkles size={23} aria-hidden="true" />
          </button>
          <span id="assistant-launcher-help" className="sr-only">Open the WIMS assistant.</span>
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
                        <li key={`${source.href}-${source.title}`}>
                          <a className="font-body text-body-md text-primary underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary" href={source.href}>
                            {source.title}{source.asOf ? ` · as of ${formatDateTime(source.asOf)}` : ""}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </article>
            ))}
            {busy && <p role="status" className="text-body-md text-text-secondary">Checking authorized sources…</p>}
            {error && <p role="alert" className="rounded-lg border border-status-held/40 bg-status-held/5 p-3 text-body-md text-text-primary">{error}</p>}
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
    </>
  );
}
