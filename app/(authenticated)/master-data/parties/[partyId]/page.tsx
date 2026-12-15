// Party detail page — shows master data, roles, contact action, and
// Transaction Ledger.
//
// Traceability:
//   specs/06-party-and-item-enrollment/design.md §5, §5a, §5b

import Link from "next/link";
import { EnrollmentSavedNotice } from "@/components/ui/EnrollmentSavedNotice";
import { notFound } from "next/navigation";
import { db } from "@/lib/db/client";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { getPartyWithRoles } from "@/lib/db/queries/parties";
import { getPartyTransactionLedger } from "@/lib/db/queries/ledgers";
import {
  PartyDetailActions,
  DeactivatePartySection,
} from "../_components/party-detail-actions";
import { UrlTablePagination } from "@/components/ui/UrlTablePagination";
import { PartyTransactionLedgerTable } from "@/components/tables/MasterDataDetailTables";
import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
import { DetailCard, DetailPageHeader, DetailSectionHeading } from "@/components/global/DetailPage";
import { getFormatPreferences } from "@/lib/user-settings/shell-settings";
import { formatDate, formatDateTime } from "@/lib/user-settings/format";

const LEDGER_PAGE_SIZE = 20;

interface PageProps {
  params: Promise<{ partyId: string }>;
  searchParams: Promise<{ ledgerPage?: string; notice?: string }>;
}

export default async function PartyDetailPage({
  params,
  searchParams,
}: PageProps) {
  const { partyId } = await params;
  const { ledgerPage, notice } = await searchParams;

  const resolver = await createPageResolver();

  // The master-data detail is owned by parties.read. The transaction ledger is
  // an optional inventory.read view and must not make the organization itself
  // look missing to users who can manage parties but cannot read movements.
  const [readPerm, inventoryPerm, financialPerm] = await Promise.all([
    requirePermission(resolver, "parties.read"),
    requirePermission(resolver, "inventory.read"),
    requirePermission(resolver, "reporting.financial_read"),
  ]);
  if (readPerm.kind !== "authorized") {
    notFound();
  }

  const [party, canManage] = await Promise.all([
    getPartyWithRoles(db, partyId, true),
    requirePermission(resolver, "parties.manage").then(
      (r) => r.kind === "authorized",
    ),
  ]);

  const canViewFinancials = financialPerm.kind === "authorized";
  const formatPreferences = await getFormatPreferences();

  if (!party) notFound();

  // Transaction Ledger pagination
  const currentLedgerPage = Math.max(
    1,
    parseInt(ledgerPage ?? "1", 10),
  );
  const ledgerOffset = (currentLedgerPage - 1) * LEDGER_PAGE_SIZE;

  const canViewLedger = inventoryPerm.kind === "authorized";
  let ledgerUnavailable = false;
  let ledger: Awaited<ReturnType<typeof getPartyTransactionLedger>> = { rows: [], total: 0 };
  if (canViewLedger) {
    try {
      ledger = await getPartyTransactionLedger(db, partyId, {
        limit: LEDGER_PAGE_SIZE,
        offset: ledgerOffset,
      });
    } catch (error) {
      ledgerUnavailable = true;
      console.error("Organization detail: transaction ledger unavailable", error);
    }
  }

  const totalLedgerPages = Math.max(
    1,
    Math.ceil(ledger.total / LEDGER_PAGE_SIZE),
  );

  return (
    <div className="mx-auto max-w-container space-y-6">
      <EnrollmentSavedNotice notice={notice} record="Organization" />
      <DetailPageHeader
        breadcrumb={<PageBreadcrumb backHref="/enrollment?tab=parties" backLabel="Organizations" currentLabel={party.name} />}
        title={party.name}
        subtitle={<span className="font-mono">{party.code}</span>}
        actions={canManage ? <Link href={`/master-data/parties/${partyId}/edit`} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-brand-navy px-5 font-body text-sm font-semibold text-surface-white hover:bg-brand-navy/90 focus:outline-hidden focus:ring-2 focus:ring-brand-red">Edit</Link> : undefined}
        badges={party.isActive ? <span className="inline-flex items-center rounded-full bg-status-available/10 px-3 py-1 font-body text-sm text-status-available">Active</span> : <span className="inline-flex items-center rounded-full bg-status-neutral/10 px-3 py-1 font-body text-sm text-status-neutral">Inactive</span>}
      />

      {/* Master data */}
      <DetailCard>
        <DetailSectionHeading title="Organization Information" />
        <dl className="mt-5 grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <dt className="font-label text-label text-text-grey">
              Contact Person
            </dt>
            <dd className="mt-1 font-body text-body-md text-on-surface">
              {party.contactPerson ?? "—"}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">Email</dt>
            <dd className="mt-1 font-body text-body-md text-on-surface">
              {party.email ?? "—"}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">Phone</dt>
            <dd className="mt-1 font-body text-body-md text-on-surface">
              {party.phone ?? "—"}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">Tax ID / TIN</dt>
            <dd className="mt-1 font-mono text-mono-md text-on-surface">
              {party.taxId ?? "—"}
            </dd>
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <dt className="font-label text-label text-text-grey">Address</dt>
            <dd className="mt-1 font-body text-body-md text-on-surface whitespace-pre-line">
              {[party.address1, party.address2].filter(Boolean).join("\n") || "—"}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">
              Payment Terms
            </dt>
            <dd className="mt-1 font-body text-body-md text-on-surface">
              {party.paymentTerms ?? "—"}
            </dd>
          </div>
          {party.roles.some((role) => role.role === "customer") && party.rbeClassifications.length > 0 && (
            <div className="sm:col-span-2 lg:col-span-3">
              <dt className="font-label text-label text-text-grey">
                Customer PEZA / RBE Classification
              </dt>
              <dd className="mt-1 flex flex-wrap gap-2">
                {party.rbeClassifications.map((classification) => (
                  <span
                    key={classification}
                    className="inline-flex items-center rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-mono text-label font-bold text-emerald-800"
                  >
                    {classification}
                  </span>
                ))}
              </dd>
            </div>
          )}
          {(() => {
            const clean = party.notes ? party.notes.replace(/^\[RBE:\s*[^\]]+\]\s*\n?/i, "").trim() : "";
            if (!clean) return null;
            return (
              <div className="sm:col-span-2 lg:col-span-3">
                <dt className="font-label text-label text-text-grey">Notes</dt>
                <dd className="mt-1 font-body text-body-md text-on-surface">
                  {clean}
                </dd>
              </div>
            );
          })()}
          <div>
            <dt className="font-label text-label text-text-grey">Created</dt>
            <dd className="mt-1 font-body text-body-md text-on-surface">
              {formatDate(party.createdAt, formatPreferences)}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">
              Last Updated
            </dt>
            <dd className="mt-1 font-body text-body-md text-on-surface">
              {formatDate(party.updatedAt, formatPreferences)}
            </dd>
          </div>
        </dl>
      </DetailCard>

      {/* Business roles + Contact Party action (interactive, client component) */}
      <DetailCard>
        <PartyDetailActions
          partyId={partyId}
          partyName={party.name}
          partyEmail={party.email ?? undefined}
          contactPerson={party.contactPerson ?? undefined}
          roles={party.roles}
          canManage={canManage}
          hasEmail={!!party.email}
        />
      </DetailCard>

      {/* Billing & Financial Overview Card — Contextual shortcut to Central Billing Hub (Design System Level 1 Elevation) */}
      {canViewFinancials && party.flowRelationships.some((relationship) => relationship.relationship === "vmi_customer") && (() => {
        return (
          <div className="rounded-2xl border border-outline-variant/30 bg-surface-white p-5 shadow-elevation-1 sm:p-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-heading text-xl font-bold text-on-surface">
                    Billing &amp; Statements of Account
                  </h2>
                  <span className="inline-flex items-center rounded-full bg-brand-navy/10 px-2.5 py-0.5 font-mono text-body-xs font-semibold text-brand-navy">
                    Permanent Tiered Retention
                  </span>
                </div>
                <p className="mt-1 font-body text-body-sm text-text-grey">
                  Access daily storage CBM balance ledgers, commercial rate cards, and monthly Statements of Account (SOA) for {party.name}.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Link
                  href={`/billing-pricing?partyId=${partyId}`}
                  className="inline-flex h-10 items-center justify-center rounded-lg border border-outline-variant/30 bg-surface-white px-4 font-label text-label font-bold text-on-surface hover:bg-surface-light-grey transition-colors focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
                >
                  View Billing Ledger
                </Link>
                <Link
                  href={`/billing-pricing/soa?partyId=${partyId}`}
                  className="inline-flex h-10 items-center justify-center rounded-lg bg-brand-navy px-4 font-label text-label font-bold text-surface-white hover:bg-brand-navy/90 transition-colors focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
                >
                  View Statements of Account &rarr;
                </Link>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Deactivation zone — only for active parties that the user can manage */}
      {canManage && party.isActive && (
        <div className="rounded-2xl border border-outline-variant/30 bg-surface-white p-5 shadow-elevation-1 sm:p-6">
          <h2 className="font-heading text-xl font-bold text-on-surface">
            Danger Zone
          </h2>
          <p className="mt-1 font-body text-body-sm text-text-grey">
            Deactivating an organization prevents it from being selected in new
            transactions. Existing linked records are not deleted.
          </p>
          <div className="mt-4">
            <DeactivatePartySection partyId={partyId} />
          </div>
        </div>
      )}

      {/* Transaction Ledger — design.md §5b */}
      <div className="rounded-2xl border border-outline-variant/30 bg-surface-white p-5 shadow-elevation-1 sm:p-6">
        <h2 className="font-heading text-xl font-bold text-on-surface">
          Transaction Ledger
        </h2>
        <p className="mt-1 font-body text-body-sm text-text-grey">
          All inventory transactions where this party is the vendor, customer, or
          VMI owner.
        </p>

        {!canViewLedger ? (
          <p className="py-8 text-center font-body text-body-md text-text-grey">
            Transaction ledger access is not included for this role.
          </p>
        ) : ledgerUnavailable ? (
          <p role="alert" className="py-8 text-center text-body-md text-text-grey">
            The transaction ledger could not be loaded. Refresh the page to try again.
          </p>
        ) : (
          <div className="mt-4">
            <PartyTransactionLedgerTable
              rows={ledger.rows.map((row) => ({ ...row, formattedCreatedAt: formatDateTime(row.createdAt, formatPreferences) }))}
              total={ledger.total}
            />
          </div>
        )}

        {/* Ledger pagination */}
        {!ledgerUnavailable && totalLedgerPages > 1 && (
          <UrlTablePagination
            currentPage={currentLedgerPage}
            totalPages={totalLedgerPages}
            totalItems={ledger.total}
            pageSize={LEDGER_PAGE_SIZE}
            pageParamName="ledgerPage"
            className="mt-4 border-t border-outline-variant/30 pt-4"
          />
          )}
        </div>
      </div>
  );
}
