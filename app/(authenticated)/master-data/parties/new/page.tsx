import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
import { notFound } from "next/navigation";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { getAllPartyCodes } from "@/lib/db/queries/parties";
import { PartyForm } from "../_components/party-form";
import { createPartyAction } from "../_actions";
import { MASTER_DATA_FORM_PANEL } from "../../_components/presentation";

export default async function NewPartyPage({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const resolver = await createPageResolver();
  const perm = await requirePermission(resolver, "parties.manage");

  if (perm.kind !== "authorized") {
    notFound();
  }

  const existingCodes = await getAllPartyCodes(db);

  return (
    <div className="mx-auto max-w-3xl">
      <PageBreadcrumb backHref="/enrollment?tab=parties" backLabel="Organizations" currentLabel="New Organization" />
      <div className="mb-6">
        <h1 className="font-heading font-extrabold text-headline-md text-on-surface">
          New Organization
        </h1>
        <p className="mt-1 font-body text-body-md text-text-grey">
          Enroll a new Supplier, Customer, End-Customer, or Internal Supplies organization.
        </p>
      </div>

      <div className={MASTER_DATA_FORM_PANEL}>
        <PartyForm
          action={createPartyAction}
          initialCode={(await searchParams).code}
          existingCodes={existingCodes}
          cancelHref="/enrollment?tab=parties"
        />
      </div>
    </div>
  );
}
