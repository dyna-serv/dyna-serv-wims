"use server";

// Next.js 15 server action wrappers for location enrollment.
//
// Note: locations has no `updated_at` column in the approved 01 schema.
// The edit token is a snapshot of the editable fields.
//
// Traceability:
//   lib/actions/locations.ts — pure action functions
//   specs/06-party-and-item-enrollment/design.md §6a

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { enrollmentResultMessage, enrollmentSaveFailure } from "@/lib/ui/user-messages";
import { revalidateLocationConsumers } from "@/lib/location-map/revalidate-location-consumers";
import {
  createLocation,
  updateLocation,
  deactivateLocation,
  bulkGenerateLocations,
} from "@/lib/actions/locations";

// ---------------------------------------------------------------------------
// FormState
// ---------------------------------------------------------------------------

export type LocationFormState = {
  ok?: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
  createdLabel?: string;
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function nullableString(value: FormDataEntryValue | null): string | null {
  if (!value || typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

// ---------------------------------------------------------------------------
// createLocationAction
// ---------------------------------------------------------------------------

export async function createLocationAction(
  _prevState: LocationFormState,
  formData: FormData,
): Promise<LocationFormState> {
  const resolver = await createPageResolver();

  const input = {
    zone: formData.get("zone"),
    rack: formData.get("rack"),
    level: formData.get("level"),
    position: formData.get("position"),
    locationType: formData.get("locationType") ?? "storage",
    maxCbmCapacity: nullableString(formData.get("maxCbmCapacity")) ?? "",
    isActive: formData.get("isActive") !== "false",
  };

  let result: Awaited<ReturnType<typeof createLocation>>;
  try {
    result = await createLocation(resolver, input);
  } catch (error) {
    console.error("Location creation failed", error);
    return { error: enrollmentSaveFailure("location") };
  }

  if (!result.ok) {
    if ("fieldErrors" in result) {
      return { fieldErrors: result.fieldErrors };
    }
    return { error: enrollmentResultMessage(result.error, "location") };
  }

  revalidatePath("/master-data/locations");
  revalidatePath("/enrollment");
  revalidateLocationConsumers();
  redirect(`/master-data/locations/${result.data.id}?notice=created`);
}

// ---------------------------------------------------------------------------
// updateLocationAction
// ---------------------------------------------------------------------------

export async function updateLocationAction(
  _prevState: LocationFormState,
  formData: FormData,
): Promise<LocationFormState> {
  const resolver = await createPageResolver();

  const id = formData.get("id") as string;
  // The field carries the editable-field snapshot.
  const submittedUpdatedAt = formData.get("updatedAt") as string;

  const input = {
    zone: formData.get("zone"),
    rack: formData.get("rack"),
    level: formData.get("level"),
    position: formData.get("position"),
    locationType: formData.get("locationType") ?? "storage",
    maxCbmCapacity: nullableString(formData.get("maxCbmCapacity")) ?? "",
    isActive: formData.get("isActive") !== "false",
  };

  let result: Awaited<ReturnType<typeof updateLocation>>;
  try {
    result = await updateLocation(resolver, id, input, submittedUpdatedAt);
  } catch (error) {
    console.error("Location update failed", error);
    return { error: enrollmentSaveFailure("location") };
  }

  if (!result.ok) {
    if ("fieldErrors" in result) {
      return { fieldErrors: result.fieldErrors };
    }
    if (result.error === "Conflict") {
      return {
        error:
          "This record was modified by someone else after you opened the form. Please reload to see the latest version before editing.",
      };
    }
    return { error: enrollmentResultMessage(result.error, "location") };
  }

  revalidatePath("/master-data/locations");
  revalidatePath("/enrollment");
  revalidatePath(`/master-data/locations/${id}`);
  revalidateLocationConsumers();
  redirect(`/master-data/locations/${id}?notice=updated`);
}

// ---------------------------------------------------------------------------
// bulkGenerateLocationsAction
// ---------------------------------------------------------------------------

export type BulkGenerateFormState = {
  error?: string;
  fieldErrors?: Record<string, string>;
  result?: {
    created: { id: string; label: string }[];
    skippedDuplicates: string[];
  };
};

export async function bulkGenerateLocationsAction(
  _prevState: BulkGenerateFormState,
  formData: FormData,
): Promise<BulkGenerateFormState> {
  try {
    const resolver = await createPageResolver();

    const input = {
      zone: formData.get("zone"),
      locationType: formData.get("locationType") ?? "storage",
      maxCbmCapacity: nullableString(formData.get("maxCbmCapacity")) ?? "",
      racks: formData.get("racks"),
      levelStart: formData.get("levelStart"),
      levelEnd: formData.get("levelEnd"),
      positionStart: formData.get("positionStart"),
      positionEnd: formData.get("positionEnd"),
      positionPadding: nullableString(formData.get("positionPadding")) ?? undefined,
    };

    const result = await bulkGenerateLocations(resolver, input);

    if (!result.ok) {
      if ("fieldErrors" in result) {
        return { fieldErrors: result.fieldErrors };
      }
      return { error: result.error };
    }

    revalidatePath("/master-data/locations");
    revalidatePath("/enrollment");
    revalidateLocationConsumers();
    return { result: result.data };
  } catch {
    return { error: "The locations could not be generated. Check your connection and try again." };
  }
}

// ---------------------------------------------------------------------------
// deactivateLocationAction
// ---------------------------------------------------------------------------

export async function deactivateLocationAction(
  _prevState: LocationFormState,
  formData: FormData,
): Promise<LocationFormState> {
  const id = formData.get("id") as string;
  if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return { error: "This record is no longer available. Return to Data Management and refresh the list." };

  let result: Awaited<ReturnType<typeof deactivateLocation>>;
  try {
    const resolver = await createPageResolver();
    result = await deactivateLocation(resolver, id);
  } catch {
    return { error: "The location could not be deactivated. Check your connection and try again." };
  }

  if (!result.ok) {
    return { error: enrollmentResultMessage(result.error, "location") };
  }

  revalidatePath("/master-data/locations");
  revalidatePath("/enrollment");
  revalidatePath(`/master-data/locations/${id}`);
  revalidateLocationConsumers();
  redirect(`/master-data/locations/${id}?notice=deactivated`);
}
