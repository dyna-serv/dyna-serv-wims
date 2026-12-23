"use server";

// Next.js 15 server action wrappers for item enrollment.
//
// Traceability:
//   lib/actions/items.ts — pure action functions
//   specs/06-party-and-item-enrollment/design.md §4, §6

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { enrollmentResultMessage, enrollmentSaveFailure } from "@/lib/ui/user-messages";
import { db as _db } from "@/lib/db/client";
import { createItem, updateItem, deactivateItem } from "@/lib/actions/items";
import { loadWrrCreationDraft } from "../../receiving/new/_actions";
import { requirePermission } from "@/lib/rbac/guard";
import { getActiveSupplierParties, getItemCategories, getNextSuggestedItemCodes, getItemOperationalRecords } from "@/lib/db/queries/items";

// ---------------------------------------------------------------------------
// FormState
// ---------------------------------------------------------------------------

export type ItemFormState = {
  ok?: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function nullableString(value: FormDataEntryValue | null): string | null {
  if (!value || typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function nullableInt(value: FormDataEntryValue | null): number | null {
  if (!value || typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed === "") return null;
  const n = parseInt(trimmed, 10);
  return isNaN(n) ? null : n;
}

function parseItemFormData(formData: FormData) {
  const spqRaw = nullableInt(formData.get("spq"));
  const boxesPerPalletRaw = nullableInt(formData.get("boxesPerPallet"));
  const minReorderLevelRaw = nullableInt(formData.get("minReorderLevel"));

  return {
    code: formData.get("code"),
    name: formData.get("name"),
    barcode: formData.get("barcode"),
    supplierItemCode: nullableString(formData.get("supplierItemCode")),
    customerItemCode: nullableString(formData.get("customerItemCode")),
    dsgcItemNumber: nullableString(formData.get("dsgcItemNumber")),
    description: nullableString(formData.get("description")),
    itemType: nullableString(formData.get("itemType")) ?? "standard",
    categoryId: nullableString(formData.get("categoryId")),
    defaultSupplierPartyId: nullableString(
      formData.get("defaultSupplierPartyId"),
    ),
    uom: formData.get("uom") ?? "piece",
    currency: formData.get("currency") ?? "USD",
    spq: spqRaw ?? 1,
    spqMeter: nullableString(formData.get("spqMeter")),
    lengthCm: nullableString(formData.get("lengthCm")),
    widthCm: nullableString(formData.get("widthCm")),
    heightCm: nullableString(formData.get("heightCm")),
    volumeCbm: formData.get("volumeCbm") ?? "0",
    boxesPerPallet: boxesPerPalletRaw,
    weightKg: nullableString(formData.get("weightKg")),
    minReorderLevel: minReorderLevelRaw ?? 0,
    isPerishable: formData.get("isPerishable") === "true",
    expiryPolicy: formData.get("expiryPolicy") ?? "block_release",
    expiryPolicyReason: nullableString(formData.get("expiryPolicyReason")) ?? undefined,
    isActive: formData.get("isActive") !== "false",
    buyingPrice: nullableString(formData.get("buyingPrice")),
    sellingPrice: nullableString(formData.get("sellingPrice")),
    vmiMovementCategory: nullableString(formData.get("vmiMovementCategory")) as "fg" | "raw_material" | "for_process" | "reject" | "re_inspect" | null,
  };
}

// ---------------------------------------------------------------------------
// createItemAction
// ---------------------------------------------------------------------------

export async function createItemAction(
  _prevState: ItemFormState,
  formData: FormData,
): Promise<ItemFormState> {
  const result = await saveCatalogItem(formData);
  if (!result.itemId) return result;
  redirect(`/master-data/items/${result.itemId}?notice=created`);
}

export async function loadDraEnrollmentOptions(organizationId: string) {
  const resolver = await createPageResolver();
  if ((await requirePermission(resolver, "items.manage")).kind !== "authorized") return null;
  const [categories, parties, codes] = await Promise.all([getItemCategories(_db), getActiveSupplierParties(_db), getNextSuggestedItemCodes(_db)]);
  const supplierParties = parties.filter(party => party.id === organizationId);
  return supplierParties.length ? { categories, supplierParties, ...codes } : null;
}

export async function saveCatalogItem(formData: FormData): Promise<ItemFormState & { itemId?: string }> {
  const resolver = await createPageResolver();
  const input = parseItemFormData(formData);
  let result: Awaited<ReturnType<typeof createItem>>;
  try {
    result = await createItem(resolver, input);
  } catch (error) {
    console.error("Item enrollment failed", error);
    return {
      error: enrollmentSaveFailure("material"),
    };
  }

  if (!result.ok) {
    if ("fieldErrors" in result) {
      return { fieldErrors: result.fieldErrors };
    }
    return { error: enrollmentResultMessage(result.error, "material") };
  }

  revalidatePath("/master-data/items");
  revalidatePath("/enrollment");
  return { ok: true, itemId: result.data.id };
}

/** Create an item through the canonical Master Data command for WRR mapping. */
export async function createWrrItemAction(
  _prevState: ItemFormState,
  formData: FormData,
): Promise<ItemFormState> {
  if (!String(formData.get("spq") ?? "").trim()) {
    return { fieldErrors: { spq: "Enter the verified standard package quantity (SPQ)." } };
  }

  const resolver = await createPageResolver();
  const wrrDraftId = String(formData.get("wrrDraftId") ?? "").trim();
  const wrrLineKey = String(formData.get("wrrLineKey") ?? "").trim();
  if (!wrrDraftId || !/^line-\d+$/.test(wrrLineKey)) {
    return { error: "The WRR line context is invalid. Return to the WRR and open item enrollment again." };
  }
  const input = parseItemFormData(formData);
  const draft = await loadWrrCreationDraft(wrrDraftId);
  if (!draft || draft.targetLineKey !== wrrLineKey || draft.vendorPartyId !== input.defaultSupplierPartyId) {
    return { error: "This WRR draft or source Organization is no longer available. Return to the WRR and open item enrollment again." };
  }
  let result: Awaited<ReturnType<typeof createItem>>;
  try {
    result = await createItem(resolver, input);
  } catch (error) {
    console.error("WRR item enrollment failed", error);
    return { error: enrollmentSaveFailure("material") };
  }

  if (!result.ok) {
    if ("fieldErrors" in result) return { fieldErrors: result.fieldErrors };
    return { error: enrollmentResultMessage(result.error, "material") };
  }

  revalidatePath("/master-data/items");
  revalidatePath("/enrollment");
  redirect(`/receiving/new?resumeDraftId=${encodeURIComponent(wrrDraftId)}&lineKey=${encodeURIComponent(wrrLineKey)}&itemId=${encodeURIComponent(result.data.id)}`);
}

// ---------------------------------------------------------------------------
// updateItemAction
// ---------------------------------------------------------------------------

export async function updateItemAction(
  _prevState: ItemFormState,
  formData: FormData,
): Promise<ItemFormState> {
  const resolver = await createPageResolver();
  const id = formData.get("id") as string;
  const submittedUpdatedAt = formData.get("updatedAt") as string;
  const input = parseItemFormData(formData);

  const result = await updateItem(resolver, id, input, submittedUpdatedAt, {
    getBarcodeCheckData: async (_actionDb, itemId) =>
      getItemOperationalRecords(_db, itemId),
  });

  if (!result.ok) {
    if ("fieldErrors" in result) {
      return { fieldErrors: result.fieldErrors };
    }
    if (result.error === "Conflict") {
      return {
        error:
          "This record was updated by someone else after you opened the form. Please reload to see the latest version before editing.",
      };
    }
    return { error: enrollmentResultMessage(result.error, "material") };
  }

  revalidatePath("/master-data/items");
  revalidatePath("/enrollment");
  revalidatePath(`/master-data/items/${id}`);
  redirect(`/master-data/items/${id}?notice=updated`);
}

// ---------------------------------------------------------------------------
// deactivateItemAction
// ---------------------------------------------------------------------------

export async function deactivateItemAction(
  _prevState: ItemFormState,
  formData: FormData,
): Promise<ItemFormState> {
  const id = formData.get("id") as string;
  if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return { error: "This record is no longer available. Return to Data Management and refresh the list." };

  let result: Awaited<ReturnType<typeof deactivateItem>>;
  try {
    const resolver = await createPageResolver();
    result = await deactivateItem(resolver, id);
  } catch {
    return { error: "The material could not be deactivated. Check your connection and try again." };
  }

  if (!result.ok) {
    return { error: enrollmentResultMessage(result.error, "material") };
  }

  revalidatePath("/master-data/items");
  revalidatePath("/enrollment");
  revalidatePath(`/master-data/items/${id}`);
  redirect(`/master-data/items/${id}?notice=deactivated`);
}
