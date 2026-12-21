// `/portal/documents` — Party Portal: My Documents (read-only).
//
// Traceability:
//   specs/22-parties-portal/design.md §7 (documents view: pick lists +
//     acknowledgement receipts), §4 (authorization: documents.read, assigned_party
//     scope), §8 (no offline, every load is a fresh authoritative read).
//   specs/22-parties-portal/requirements.md R4 (pick list + AR list and
//     open flow), R4.7 (VMI billing statements: PDF artifact only — no
//     structured line-item breakdown — that sub-task is blocked on Task 1's
//     vmi_statements.read gate and is NOT rendered here).
//   specs/22-parties-portal/tasks.md Task 5 (documents view — pick list /
//     AR sub-tasks; VMI statements sub-task remains blocked).
//   specs/00-steering/ui-ux-design-plan.md §6 (office Level 1 elevation),
//     §2 (typography), §9 (office table pattern), CLAUDE.md ("VMI prices shown
//     on any document are a per-release reference only").
//
// Surface: Party (office-style glassmorphism per design.md §3.3).
// Capability gate: documents.read, scoped to the caller's own party. This
//   view spans both VMI and Trading flows (both use pick_list/
//   acknowledgement_receipt documents), so no single flowType is required —
//   the party scope itself is enough once matched against the caller's own
//   partyId.
// Offline: no offline caching (Task 8, requirements.md R8).
// VMI disclaimer: acknowledgement receipt artifact rendered unmodified with
//   disclaimer text present — requirements.md R4.3.
//
// generated_documents scoping is resolved via lib/db/queries/documents.ts's
// source-chain join (the table itself carries no party_id column — see that
// file's header comment). Party scope is resolved from lib/rbac/session.ts's
// AuthorizationContext.partyScopes via lib/portal/resolve-party-scope.ts —
// never from a client-supplied party_id.
//
// Download button: no signed-URL request infrastructure exists yet in this
// codebase for generated_documents artifacts. Wiring "Download PDF" to a
// real ≤60-minute signed URL remains a follow-up (tasks.md Task 5), same
// category of deliberate, named, out-of-scope limitation as the VMI
// billing-statement gate below — not something silently faked here.

import Link from "next/link";
import { tabListClassName, tabTriggerClassName } from "@/components/ui/tabStyles";
import { FileText } from "@/components/ui/icons";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { resolveActivePartyScope } from "@/lib/portal/resolve-party-scope";
import { db } from "@/lib/db/client";
import {
  listPartyPickListDocuments,
  listPartyAcknowledgementReceiptDocuments,
  type PartyDocumentRow,
} from "@/lib/db/queries/documents";
import {
  PickListsTab,
  AcknowledgementReceiptsTab,
  type DocRow,
  type DocStatus,
} from "./_components/PortalDocumentsTables";

function toDocRow(row: PartyDocumentRow): DocRow {
  return {
    id: row.id,
    docNumber: row.documentNumber,
    date: (row.generatedAt ?? row.createdAt).toISOString().slice(0, 10),
    status: (row.status as DocStatus) ?? "pending",
  };
}

// ─── Page ─────────────────────────────────────────────────────────────────────

interface PageProps {
  searchParams: Promise<{ tab?: string; ref?: string }>;
}

export default async function PortalDocumentsPage({
  searchParams,
}: PageProps) {
  const { tab: tabParam } = await searchParams;

  const resolver = await createPageResolver();
  const resolution = await resolver.getContext();

  if (resolution.kind !== "authorized") {
    return <PermissionDenied />;
  }

  const partyScope = resolveActivePartyScope(resolution.context);
  if (!partyScope) {
    return <NoPartyScope />;
  }

  // Documents span both VMI and Trading flows for the same party; a null
  // scope flowType matches either (session.ts partyScopeMatchesFlow), and a
  // narrowed scope's own flowType is passed straight through so a
  // VMI-only or Trading-only assignment is still validated correctly.
  const permResult = await requirePermission(resolver, "documents.read", {
    partyId: partyScope.partyId,
    flowType: partyScope.flowType ?? "vmi",
  });

  if (permResult.kind !== "authorized") {
    return <PermissionDenied />;
  }

  const activeTab = tabParam === "acknowledgement-receipts" ? "ar" : "pick-lists";

  const [pickListDocs, arDocs] = await Promise.all([
    listPartyPickListDocuments(db, partyScope.partyId),
    listPartyAcknowledgementReceiptDocuments(db, partyScope.partyId),
  ]);

  return (
    <div className="mx-auto max-w-container">
      {/* Page header */}
      <div>
        <h1 className="font-heading font-extrabold text-headline-xl text-on-surface">
          My Documents
        </h1>
        <p className="mt-1 font-body text-body-md text-text-grey">
          Your pick lists and acknowledgement receipts.
        </p>
      </div>

      {/* ── Tab navigation ─────────────────────────────────────────────────── */}
      <div role="tablist" aria-label="Documents sections" className={`mt-6 w-full ${tabListClassName}`}>
        <Link
          href="/portal/documents?tab=pick-lists"
          role="tab"
          aria-selected={activeTab === "pick-lists"}
          className={tabTriggerClassName(activeTab === "pick-lists", "min-w-0 flex-1 justify-center overflow-hidden px-2 text-[11px] leading-none sm:text-label")}
        >
          <span className="truncate">Pick Lists</span>
        </Link>
        <Link
          href="/portal/documents?tab=acknowledgement-receipts"
          role="tab"
          aria-selected={activeTab === "ar"}
          className={tabTriggerClassName(activeTab === "ar", "min-w-0 flex-1 justify-center overflow-hidden px-2 text-[11px] leading-none sm:text-label")}
        >
          <span className="truncate sm:hidden">Receipts</span>
          <span className="hidden truncate sm:inline">Acknowledgement Receipts</span>
        </Link>
      </div>

      {/* ── Tab content ────────────────────────────────────────────────────── */}
      <div className="mt-4">
        {activeTab === "pick-lists" ? (
          <PickListsTab docs={pickListDocs.map(toDocRow)} />
        ) : (
          <AcknowledgementReceiptsTab docs={arDocs.map(toDocRow)} />
        )}
      </div>
    </div>
  );
}

// ─── Denial states ──────────────────────────────────────────────────────────

function PermissionDenied() {
  return (
    <div className="mx-auto max-w-container px-8 py-12 text-center">
      <FileText
        size={40}
        className="mx-auto mb-3 text-text-grey"
        aria-hidden="true"
      />
      <p className="font-body text-body-md text-text-grey">
        You do not have permission to view documents.
      </p>
      <p className="mt-2 font-body text-body-sm text-text-grey">
        This page requires the{" "}
        <span className="font-mono text-mono-md">documents.read</span>{" "}
        capability.
      </p>
    </div>
  );
}

// Fail-safe empty state: no active party scope resolved for this session —
// never falls through to an unscoped query (see resolve-party-scope.ts).
function NoPartyScope() {
  return (
    <div className="mx-auto max-w-container px-8 py-12 text-center">
      <FileText
        size={40}
        className="mx-auto mb-3 text-text-grey"
        aria-hidden="true"
      />
      <p className="font-body text-body-md text-text-grey">
        No organization assignment is linked to your account.
      </p>
      <p className="mt-2 font-body text-body-sm text-text-grey">
        Contact your administrator to request portal access.
      </p>
    </div>
  );
}
