import { eq } from "drizzle-orm";
import { systemSettings } from "@/lib/db/schema";
import { withSettingsTimeout } from "@/lib/user-settings/with-timeout";
import type { VmiDocumentArtifactsDbLike } from "@/lib/billing/vmi-document-artifacts";
// Shape and defaults live in a database-free module so client components can
// import them without pulling Drizzle into the browser bundle.
import { DEFAULT_DOCUMENT_TEMPLATE, type DocumentTemplate } from "./document-template-shape";

export { DEFAULT_DOCUMENT_TEMPLATE };
export type { DocumentTemplate };

type DbLike = Pick<VmiDocumentArtifactsDbLike, "select">;

interface StoredFacility {
  companyName?: string;
  facilityName?: string;
  physicalAddress?: string;
  contactPhone?: string;
  contactEmail?: string;
  tinNumber?: string;
}

/** First non-blank candidate, so an empty saved string never beats a real value. */
function firstFilled(...candidates: Array<string | undefined>): string | undefined {
  return candidates.find((candidate) => typeof candidate === "string" && candidate.trim() !== "");
}

/**
 * Loads the Settings > General document template without requiring
 * settings-page access.
 *
 * Resolution order per field: the explicit print-template value, then the
 * facility identity block, then the built-in default. Before this, the
 * facility block (company name, address, phone, email, TIN) was editable in
 * Settings > General but reached no document — administrators changed their
 * company details and every printed WRR, pick list, and SOA kept the old
 * hardcoded masthead. See specs/00-steering/settings-page-audit-2026-12-11.md
 * findings G5 and G6.
 */
export async function getDocumentTemplate(db: DbLike): Promise<DocumentTemplate> {
  const rows = await withSettingsTimeout(
    db.select({ value: systemSettings.value }).from(systemSettings).where(eq(systemSettings.key, "general")),
    [] as Array<{ value: unknown }>,
  );
  const stored = rows[0];
  const value = stored?.value as
    | { printTemplate?: Partial<DocumentTemplate>; facility?: StoredFacility }
    | undefined;
  const storedTemplate = value?.printTemplate ?? {};
  const facility = value?.facility ?? {};

  return {
    ...DEFAULT_DOCUMENT_TEMPLATE,
    ...storedTemplate,
    // Keep the corporate masthead identical across generated documents.
    companyName: DEFAULT_DOCUMENT_TEMPLATE.companyName,
    subtitle: "",
    contactInfo: "",
    showDisclaimer: false,
    facilityAddress:
      firstFilled(storedTemplate.facilityAddress, facility.physicalAddress) ??
      DEFAULT_DOCUMENT_TEMPLATE.facilityAddress,
    // The facility block's TIN is the registered number; the print template's
    // field is free text that may also carry a PEZA registration. The explicit
    // print value wins when set, otherwise the registered TIN is printed.
    taxOrPezaReg:
      firstFilled(storedTemplate.taxOrPezaReg, facility.tinNumber ? `TIN ${facility.tinNumber}` : undefined) ??
      DEFAULT_DOCUMENT_TEMPLATE.taxOrPezaReg,
  };
}
