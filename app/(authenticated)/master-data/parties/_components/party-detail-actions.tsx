"use client";

// Client-side interactive sections on the party detail page:
//   1. Role management (add / remove)
//   2. Contact Party modal composer
//
// Both sections run within the same component to keep related state co-located.
//
// Traceability:
//   specs/06-party-and-item-enrollment/design.md §5 (party_roles), §5a (Contact Party)
//   specs/00-steering/ui-ux-design-plan.md §9 (buttons, modals)

import { useActionState, useState } from "react";
import {
  addPartyRoleAction,
  removePartyRoleAction,
  contactPartyAction,
  deactivatePartyAction,
} from "../_actions";
import type { PartyFormState } from "../_actions";
import type { PartyRoleRow } from "@/lib/db/queries/parties";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { Modal } from "@/components/ui/Modal";
import { MASTER_DATA_DESTRUCTIVE_ACTION, MASTER_DATA_SECONDARY_ACTION } from "../../_components/presentation";
import { Tooltip } from "@/components/ui/Tooltip";

const PARTY_ROLES = [
  { value: "supplier", label: "Supplier" },
  { value: "customer", label: "Customer" },
  { value: "end_customer", label: "End Customer" },
  { value: "internal_supplies", label: "Internal Supplies" },
] as const;

const ROLE_DISPLAY_LABELS: Record<string, string> = {
  vendor: "Vendor",
  supplier: "Supplier",
  customer: "Customer",
  end_customer: "End Customer",
  internal_supplies: "Internal Supplies",
};

// ---------------------------------------------------------------------------
// Role tag with remove button
// ---------------------------------------------------------------------------

function RoleTag({
  partyId,
  role,
  canManage,
}: {
  partyId: string;
  role: PartyRoleRow;
  canManage: boolean;
}) {
  const [state, formAction, isPending] = useActionState(
    removePartyRoleAction,
    {},
  );

  return (
    <span className="inline-flex items-center gap-1 rounded-sm bg-surface-light-grey px-3 py-1">
      <span className="font-label text-label text-on-surface">
        {ROLE_DISPLAY_LABELS[role.role] ?? role.role.replace(/_/g, " ")}
      </span>
      {canManage && (
        <form action={formAction}>
          <input type="hidden" name="partyId" value={partyId} />
          <input type="hidden" name="roleRowId" value={role.id} />
          <button
            type="submit"
            disabled={isPending}
            aria-label={`Remove ${role.role} role`}
            className="ml-1 flex h-11 w-11 items-center justify-center rounded text-text-grey hover:text-status-held focus:outline-hidden focus:ring-2 focus:ring-status-held disabled:opacity-50"
          >
            ×
          </button>
        </form>
      )}
      {state.error && (
        <span className="font-body text-body-sm text-brand-red" role="alert">
          {state.error}
        </span>
      )}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Add Role form
// ---------------------------------------------------------------------------

function AddRoleForm({
  partyId,
  existingRoles,
}: {
  partyId: string;
  existingRoles: string[];
}) {
  const [state, formAction, isPending] = useActionState(addPartyRoleAction, {});
  const availableRoles = PARTY_ROLES.filter(
    (r) => !existingRoles.includes(r.value),
  );

  if (availableRoles.length === 0) return null;

  return (
    <form action={formAction} className="flex items-end gap-2">
      <input type="hidden" name="partyId" value={partyId} />
      <div>
        <label
          htmlFor="role-select"
          className="block font-label text-label text-on-surface"
        >
          Add Role
        </label>
        <SearchableSelect
          id="role-select"
          name="role"
          required
          className="mt-1 h-11 rounded border border-outline-variant/30 bg-surface-white px-3 font-body text-body-md text-on-surface focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
        >
          <option value="">Select role…</option>
          {availableRoles.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SearchableSelect>
      </div>
      <button
        type="submit"
        disabled={isPending}
        className="flex h-11 items-center justify-center rounded bg-brand-navy px-4 font-label text-label text-surface-white hover:opacity-90 active:scale-[0.97] focus:outline-hidden focus:ring-2 focus:ring-brand-red disabled:opacity-50"
      >
        {isPending ? "Adding…" : "Add"}
      </button>
      {state.error && (
        <p role="alert" className="font-body text-body-sm text-brand-red">
          {state.error}
        </p>
      )}
    </form>
  );
}

// ---------------------------------------------------------------------------
// Contact Party Email Composer Modal
// ---------------------------------------------------------------------------

import { useEffect, useRef } from "react";
import {
  EMAIL_TEMPLATES,
  generateBrandedEmailHtml,
} from "@/lib/notifications/email-composer-templates";
import {
  Mail,
  FileText,
  Paperclip,
  Trash2,
  Eye,
  Edit3,
  CheckCircle2,
  X,
  AlertCircle,
  Sparkles,
  Bold,
  Italic,
  Underline,
  List,
  ListOrdered,
  Link2,
  Smile,
  Strikethrough,
} from "@/components/ui/icons";

function ContactPartyModal({
  partyId,
  partyName = "Partner Organization",
  partyEmail,
  contactPerson,
  onClose,
}: {
  partyId: string;
  partyName?: string;
  partyEmail?: string;
  contactPerson?: string;
  onClose: () => void;
}) {
  const { formatTime } = useFormatSettings();
  const [state, formAction, isPending] = useActionState(
    contactPartyAction,
    {},
  );

  const [activeTab, setActiveTab] = useState<"compose" | "preview">("compose");
  const [selectedTemplateId, setSelectedTemplateId] = useState("custom_message");
  const [subject, setSubject] = useState("Message from Dyna-Serv Operations");
  const [cc, setCc] = useState("");
  const [showCc, setShowCc] = useState(false);
  const [message, setMessage] = useState("");
  const [attachedFiles, setAttachedFiles] = useState<File[]>([]);
  const [lastSavedTime, setLastSavedTime] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messageRef = useRef<HTMLTextAreaElement>(null);

  const draftKey = `wims_email_draft_${partyId}`;

  // Load draft on mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem(draftKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.subject) setSubject(parsed.subject);
        if (parsed.cc) {
          setCc(parsed.cc);
          setShowCc(true);
        }
        if (parsed.message) setMessage(parsed.message);
        if (parsed.templateId) setSelectedTemplateId(parsed.templateId);
        if (parsed.savedAt) setLastSavedTime(parsed.savedAt);
      } else {
        // default to custom template
        const customTmpl = EMAIL_TEMPLATES.find((t) => t.id === "custom_message");
        if (customTmpl) {
          setSubject(customTmpl.defaultSubject);
          setMessage(customTmpl.defaultBody);
        }
      }
    } catch {
      // ignore localStorage errors
    }
  }, [draftKey]);

  // Auto-save draft on change
  useEffect(() => {
    if (!message && !subject && !cc) return;
    const timer = setTimeout(() => {
      try {
        const now = formatTime(new Date());
        localStorage.setItem(
          draftKey,
          JSON.stringify({
            subject,
            cc,
            message,
            templateId: selectedTemplateId,
            savedAt: now,
          })
        );
        setLastSavedTime(now);
      } catch {
        // ignore
      }
    }, 800);
    return () => clearTimeout(timer);
  }, [subject, cc, message, selectedTemplateId, draftKey]);

  // Clear draft on successful send
  useEffect(() => {
    if (state.ok) {
      try {
        localStorage.removeItem(draftKey);
      } catch {
        // ignore
      }
    }
  }, [state.ok, draftKey]);

  const handleTemplateChange = (templateId: string) => {
    setSelectedTemplateId(templateId);
    const tmpl = EMAIL_TEMPLATES.find((t) => t.id === templateId);
    if (tmpl) {
      setSubject(tmpl.defaultSubject);
      setMessage(tmpl.defaultBody);
    }
  };

  const handleDiscardDraft = () => {
    try {
      localStorage.removeItem(draftKey);
      const customTmpl = EMAIL_TEMPLATES.find((t) => t.id === "custom_message");
      if (customTmpl) {
        setSelectedTemplateId("custom_message");
        setSubject(customTmpl.defaultSubject);
        setMessage(customTmpl.defaultBody);
      } else {
        setSubject("");
        setMessage("");
      }
      setLastSavedTime(null);
    } catch {
      // ignore
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      const newFiles = Array.from(e.target.files);
      setAttachedFiles((prev) => [...prev, ...newFiles]);
    }
  };

  const handleRemoveFile = (index: number) => {
    setAttachedFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const applyMessageMarkup = (prefix: string, suffix = prefix, fallback = "") => {
    const textarea = messageRef.current;
    const start = textarea?.selectionStart ?? message.length;
    const end = textarea?.selectionEnd ?? message.length;
    const selected = message.slice(start, end);
    const inserted = selected ? `${prefix}${selected}${suffix}` : fallback || `${prefix}${suffix}`;
    setMessage(`${message.slice(0, start)}${inserted}${message.slice(end)}`);
    requestAnimationFrame(() => {
      textarea?.focus();
      textarea?.setSelectionRange(start + prefix.length, start + prefix.length + (selected || fallback).length);
    });
  };

  const prependMessageLines = (prefix: string) => {
    const textarea = messageRef.current;
    const start = textarea?.selectionStart ?? 0;
    const end = textarea?.selectionEnd ?? message.length;
    const selected = message.slice(start, end) || message.slice(start);
    const inserted = selected.split("\n").map((line) => `${prefix}${line}`).join("\n");
    setMessage(`${message.slice(0, start)}${inserted}${message.slice(end)}`);
    requestAnimationFrame(() => textarea?.focus());
  };

  const insertMessageText = (text: string) => {
    const textarea = messageRef.current;
    const start = textarea?.selectionStart ?? message.length;
    const end = textarea?.selectionEnd ?? message.length;
    setMessage(`${message.slice(0, start)}${text}${message.slice(end)}`);
    requestAnimationFrame(() => textarea?.focus());
  };

  const insertLink = () => {
    const url = window.prompt("Enter the link URL");
    if (!url || !/^https?:\/\//i.test(url)) return;
    applyMessageMarkup("[", `](${url})`, "link");
  };

  const selectedTemplate = EMAIL_TEMPLATES.find((t) => t.id === selectedTemplateId);
  const previewHtml = generateBrandedEmailHtml({
    partyName,
    contactPerson,
    subject: subject || "Message from Dyna-Serv Operations",
    templateCategory: selectedTemplate?.category ?? "general",
    messageBody: message || "Type a message in the Compose tab to preview the email formatting...",
    attachmentNames: attachedFiles.map((f) => f.name),
  });

  return (
    <Modal
      isOpen
      onClose={onClose}
      ariaLabel="New Message"
      size="lg"
      showCloseButton={false}
      className="max-h-[88dvh]"
    >
      <div data-email-composer className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-border bg-surface px-4 py-3">
          <div className="flex items-center gap-3">
            <div>
              <h2
                id="contact-party-title"
                className="font-heading text-subgroup-title text-on-surface"
              >
                New Message
              </h2>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 font-body text-body-sm text-text-secondary">
                <span>To <strong className="text-on-surface">{partyName}</strong></span>
                <span className="break-all">{partyEmail || "Email on record"}</span>
                <span aria-hidden="true">·</span>
                <span>From Dyna-Serv Operations</span>
              </div>
            </div>
          </div>

          <div className="flex items-center text-text-grey">
            <Tooltip content="Close composer">
              <button type="button" onClick={onClose} aria-label="Close composer" className="flex h-11 w-11 items-center justify-center rounded-md hover:bg-surface-light-grey hover:text-on-surface transition-colors focus:outline-hidden focus:ring-2 focus:ring-brand-navy"><X size={17} /></button>
            </Tooltip>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto px-4 py-3 sm:px-5 sm:py-4">
          {state.error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-brand-red/30 bg-brand-red/5 p-4 font-body text-body-sm text-brand-red"
            >
              <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
              <div>
                <strong className="block font-semibold">Delivery Warning</strong>
                <span>{state.error}</span>
              </div>
            </div>
          )}

          {state.ok ? (
            <div className="py-8 text-center space-y-4">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-status-available/10 text-status-available">
                <CheckCircle2 className="h-8 w-8" />
              </div>
              <div>
                <h3 className="font-heading text-title-md font-bold text-on-surface">
                  Email accepted for sending to {partyName}
                </h3>
                <p className="mt-1 font-body text-body-sm text-text-grey max-w-md mx-auto">
                  The email service accepted your message for processing.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="mt-4 inline-flex h-11 items-center justify-center rounded-lg bg-brand-navy px-6 font-label text-label font-bold text-surface-white hover:bg-brand-navy/90 transition-colors"
              >
                Done
              </button>
            </div>
          ) : (
            <form action={formAction} id="email-dispatch-form" className="space-y-4">
              <input type="hidden" name="partyId" value={partyId} />
              <input type="hidden" name="templateKey" value={selectedTemplateId} />
              <input type="hidden" name="templateCategory" value={selectedTemplate?.category ?? "general"} />

              {/* Suggested draft selector stays available without taking over
                  the familiar mail-client composition flow. */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                <div className="flex min-w-[220px] flex-1 items-center gap-2">
                  <Sparkles size={14} className="text-brand-navy shrink-0" />
                  <div className="min-w-0">
                    <label htmlFor="template-selector" className="block font-label text-label font-semibold text-text-secondary">
                      Message template
                    </label>
                   <span className="hidden font-body text-body-sm text-text-secondary sm:block">Choose a prepared operational message</span>
                  </div>
                  <SearchableSelect
                    id="template-selector"
                    value={selectedTemplateId}
                    onChange={(e) => handleTemplateChange(e.target.value)}
                     className="email-composer-field h-11 min-w-0 flex-1 rounded-md border border-border bg-surface px-3 font-body text-body-md font-semibold text-on-surface focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
                  >
                    {EMAIL_TEMPLATES.map((tmpl) => (
                      <option key={tmpl.id} value={tmpl.id}>
                        {tmpl.name}
                      </option>
                    ))}
                  </SearchableSelect>
                </div>

                {/* Tab Switcher: Compose vs Live Preview */}
                <div className="flex items-center rounded-md border border-border bg-surface p-0.5">
                  <button
                    type="button"
                    onClick={() => setActiveTab("compose")}
                     className={`flex min-h-11 items-center gap-1 rounded px-3 py-2 font-label text-label font-bold transition-colors ${
                      activeTab === "compose"
                        ? "bg-brand-navy text-white"
                        : "text-text-grey hover:text-on-surface"
                    }`}
                  >
                    <Edit3 size={13} />
                    <span>Compose</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("preview")}
                     className={`flex min-h-11 items-center gap-1 rounded px-3 py-2 font-label text-label font-bold transition-colors ${
                      activeTab === "preview"
                        ? "bg-brand-navy text-white"
                        : "text-text-grey hover:text-on-surface"
                    }`}
                  >
                    <Eye size={13} />
                    <span>Live Preview</span>
                  </button>
                </div>
              </div>

              {activeTab === "compose" ? (
                 <div className="space-y-3">
                  {/* Familiar mail-client recipient, subject, and CC rows. */}
                  <div className="border-b border-border">
                    <div className="flex min-h-12 items-center gap-3">
                      <span className="w-12 shrink-0 font-body text-body-md text-text-secondary">To</span>
                      <span className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full bg-surface-light-grey px-3 py-1.5 font-body text-body-sm text-on-surface">
                        <span className="max-w-[190px] truncate font-semibold">{contactPerson || partyName}</span>
                        <span className="max-w-[220px] truncate text-text-secondary">&lt;{partyEmail || "Email on record"}&gt;</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowCc((visible) => !visible)}
                        aria-expanded={showCc}
                        aria-controls="email-cc-row"
                        className="flex min-h-11 shrink-0 items-center px-2 font-body text-body-sm font-semibold text-text-secondary underline-offset-2 hover:text-brand-navy hover:underline"
                      >
                        Cc
                      </button>
                    </div>

                    {showCc && (
                      <div id="email-cc-row" className="flex min-h-12 items-center gap-3 border-t border-border">
                        <label htmlFor="email-cc" className="w-12 shrink-0 font-body text-body-md text-text-secondary">Cc</label>
                        <input
                          id="email-cc"
                          name="cc"
                          type="text"
                          inputMode="email"
                          autoComplete="email"
                          value={cc}
                          onChange={(e) => setCc(e.target.value)}
                          placeholder="Add email addresses, separated by commas"
                          className="email-composer-field h-11 min-w-0 flex-1 rounded-none border-0 bg-transparent px-0 font-body text-body-md text-on-surface placeholder:text-text-secondary focus:outline-hidden focus:ring-0"
                        />
                      </div>
                    )}
                  </div>
                  <div className="flex min-h-12 items-center gap-3 border-b border-border">
                      <label htmlFor="email-subject" className="w-12 shrink-0 font-body text-body-md text-text-secondary">
                        Subject
                      </label>
                      <input
                        id="email-subject"
                        name="subject"
                        type="text"
                        required
                        value={subject}
                        onChange={(e) => setSubject(e.target.value)}
                        placeholder="Add a subject"
                         className="email-composer-field h-11 min-w-0 flex-1 rounded-none border-0 bg-transparent px-0 font-body text-body-md text-on-surface placeholder:text-text-secondary focus:outline-hidden focus:ring-0"
                      />
                  </div>

                  {/* Message Body */}
                  <div>
                    <div className="flex items-center justify-between">
                      <label htmlFor="email-message" className="font-body text-body-md font-medium text-text-secondary">
                        Message <span className="text-brand-red">*</span>
                      </label>
                      {lastSavedTime && <span className="font-body text-body-sm text-text-secondary">Draft saved at {lastSavedTime}</span>}
                    </div>
                    <textarea
                      ref={messageRef}
                      id="email-message"
                      name="message"
                      rows={7}
                      required
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      placeholder="Write your operational message to the organization here…"
                       className="email-composer-field mt-2 block min-h-[220px] w-full resize-y rounded-none border-0 bg-transparent p-0 font-body text-body-md text-on-surface placeholder:text-text-secondary focus:outline-hidden focus:ring-0 leading-6"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-1 border-t border-border pt-2 text-text-grey">
                    <Tooltip content="Bold"><button type="button" aria-label="Bold" onClick={() => applyMessageMarkup("**")} className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-surface-light-grey hover:text-on-surface"><Bold size={17} /></button></Tooltip>
                    <Tooltip content="Italic"><button type="button" aria-label="Italic" onClick={() => applyMessageMarkup("*")} className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-surface-light-grey hover:text-on-surface"><Italic size={17} /></button></Tooltip>
                    <Tooltip content="Underline"><button type="button" aria-label="Underline" onClick={() => applyMessageMarkup("__")} className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-surface-light-grey hover:text-on-surface"><Underline size={17} /></button></Tooltip>
                    <Tooltip content="Strikethrough"><button type="button" aria-label="Strikethrough" onClick={() => applyMessageMarkup("~~")} className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-surface-light-grey hover:text-on-surface"><Strikethrough size={17} /></button></Tooltip>
                    <Tooltip content="Bulleted list"><button type="button" aria-label="Bulleted list" onClick={() => prependMessageLines("• ")} className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-surface-light-grey hover:text-on-surface"><List size={17} /></button></Tooltip>
                    <Tooltip content="Numbered list"><button type="button" aria-label="Numbered list" onClick={() => prependMessageLines("1. ")} className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-surface-light-grey hover:text-on-surface"><ListOrdered size={17} /></button></Tooltip>
                    <Tooltip content="Insert link"><button type="button" aria-label="Insert link" onClick={insertLink} className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-surface-light-grey hover:text-on-surface"><Link2 size={17} /></button></Tooltip>
                    <Tooltip content="Insert emoji"><button type="button" aria-label="Insert emoji" onClick={() => insertMessageText("🙂")} className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-surface-light-grey hover:text-on-surface"><Smile size={17} /></button></Tooltip>
                    <Tooltip content="Add attachment"><button type="button" aria-label="Add attachment" onClick={() => fileInputRef.current?.click()} className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-surface-light-grey hover:text-on-surface"><Paperclip size={17} /></button></Tooltip>
                  </div>

                  {/* File Upload / Attachments Area */}
                  <div>
                    <label className="sr-only">
                      Attachments (PDF, Images, Excel up to 10MB)
                    </label>

                    <input
                      ref={fileInputRef}
                      type="file"
                      name="files"
                      multiple
                      onChange={handleFileSelect}
                      className="hidden"
                    />

                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        aria-label="Add attachment"
                        className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-transparent px-2.5 font-label text-label-xs font-bold text-brand-navy hover:border-brand-navy hover:bg-brand-navy/5 transition-all"
                      >
                        <Paperclip size={14} />
                        <span className="hidden sm:inline">Add Attachment</span>
                      </button>

                      {attachedFiles.map((file, idx) => (
                        <div
                          key={idx}
                          className="flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1 font-body text-body-xs"
                        >
                          <FileText size={13} className="text-brand-navy" />
                          <span className="max-w-[150px] truncate font-medium text-on-surface">
                            {file.name}
                          </span>
                          <span className="text-[10px] text-text-grey">
                            ({(file.size / 1024).toFixed(0)} KB)
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveFile(idx)}
                            className="ml-1 text-text-grey hover:text-brand-red transition-colors"
                          >
                            <X size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                /* Live HTML Preview Container */
                 <div className="border-t border-border pt-3">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-2 text-text-grey text-[11px] font-label uppercase font-semibold">
                    <span>Live inbox preview</span>
                    <span className="text-emerald-700 font-bold">● Brand Compliant</span>
                  </div>
                   <div className="max-h-[380px] overflow-y-auto overflow-hidden rounded-md border border-border bg-white">
                    <iframe
                      srcDoc={previewHtml}
                      title="Email Preview"
                      className="w-full min-h-[380px] border-0"
                    />
                  </div>
                </div>
              )}
            </form>
          )}
        </div>

        {/* Modal Footer */}
        {!state.ok && (
           <div className="flex flex-row-reverse flex-wrap items-center justify-between gap-3 border-t border-border bg-surface-light-grey/40 px-4 py-3 sm:px-5">
            <button
              type="button"
              onClick={handleDiscardDraft}
              className="flex min-h-11 items-center gap-1.5 px-2 text-text-secondary hover:text-brand-red font-label text-label font-semibold transition-colors"
            >
              <Trash2 size={13} />
              <span>Discard Draft</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                 className="flex h-11 items-center justify-center rounded-md border border-border bg-surface px-4 font-label text-label font-bold text-on-surface hover:bg-surface-light-grey transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="email-dispatch-form"
                disabled={isPending}
                 className="flex h-11 items-center justify-center gap-2 rounded-full bg-primary px-6 font-label text-label font-bold text-surface-white hover:bg-primary-hover active:scale-[0.98] shadow-xs transition-all disabled:opacity-50"
              >
                <Mail size={14} />
                <span>{isPending ? "Sending…" : "Send email"}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// PartyDetailActions — exported composite component
// ---------------------------------------------------------------------------

export interface PartyDetailActionsProps {
  partyId: string;
  partyName?: string;
  partyEmail?: string;
  contactPerson?: string;
  roles: PartyRoleRow[];
  canManage: boolean;
  hasEmail: boolean;
}

export function PartyDetailActions({
  partyId,
  partyName,
  partyEmail,
  contactPerson,
  roles,
  canManage,
  hasEmail,
}: PartyDetailActionsProps) {
  const [showContactModal, setShowContactModal] = useState(false);

  return (
    <>
      {/* Business Roles section */}
      <section aria-labelledby="roles-heading">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h3
            id="roles-heading"
            className="font-heading font-semibold text-data-display text-on-surface"
          >
            Business Roles
          </h3>
          {canManage && hasEmail && (
            <button
              type="button"
              onClick={() => setShowContactModal(true)}
              className="flex h-11 items-center gap-2 rounded-lg bg-brand-navy px-4 font-label text-label font-bold text-surface-white hover:bg-brand-royal-blue active:scale-[0.97] focus:outline-hidden focus:ring-2 focus:ring-brand-red transition-all"
            >
              <Mail size={16} />
              <span>Contact Organization</span>
            </button>
          )}
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          {roles.length === 0 ? (
            <p className="font-body text-body-md text-text-grey">
              No business roles assigned.
            </p>
          ) : (
            roles.map((role) => (
              <RoleTag
                key={role.id}
                partyId={partyId}
                role={role}
                canManage={canManage}
              />
            ))
          )}
        </div>

        {canManage && roles.length === 0 && (
          <p className="mt-3 font-body text-body-sm text-text-grey">
            Assign business roles from Edit Organization.
          </p>
        )}
      </section>

      {/* Contact Party modal */}
      {showContactModal && (
        <ContactPartyModal
          partyId={partyId}
          partyName={partyName}
          partyEmail={partyEmail}
          contactPerson={contactPerson}
          onClose={() => setShowContactModal(false)}
        />
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// DeactivatePartySection — self-contained client component, importable from
// server component pages.
// ---------------------------------------------------------------------------

export function DeactivatePartySection({ partyId }: { partyId: string }) {
  const [state, formAction, isPending] = useActionState<PartyFormState, FormData>(
    deactivatePartyAction,
    {},
  );
  const [confirmed, setConfirmed] = useState(false);

  if (state.ok) {
    return (
      <p role="status" className="font-body text-body-md text-status-available">
        Organization deactivated. Refresh this page to see the updated status.
      </p>
    );
  }

  return (
    <div>
      {!confirmed ? (
        <button
          type="button"
          onClick={() => setConfirmed(true)}
          className="inline-flex min-h-11 items-center justify-center rounded-lg border border-status-held px-4 text-sm font-semibold text-status-held transition-colors hover:bg-status-held/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-status-held"
        >
          Deactivate Organization
        </button>
      ) : (
        <form action={formAction} className="flex flex-wrap items-center gap-3 rounded-xl border border-status-held/30 bg-status-held/5 p-4">
          <input type="hidden" name="id" value={partyId} />
          <p className="font-body text-body-md text-on-surface">
            Deactivate this organization? This cannot be undone through this form.
          </p>
          <button
            type="button"
            onClick={() => setConfirmed(false)}
            className={MASTER_DATA_SECONDARY_ACTION}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isPending}
            className={MASTER_DATA_DESTRUCTIVE_ACTION}
          >
            {isPending ? "Deactivating…" : "Confirm Deactivate"}
          </button>
        </form>
      )}
      {state.error && (
        <p role="alert" className="mt-2 font-body text-body-sm text-brand-red">
          {state.error}
        </p>
      )}
    </div>
  );
}
