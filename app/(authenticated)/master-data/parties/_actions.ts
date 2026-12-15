"use server";

// Next.js 15 server action wrappers for party enrollment.
// These thin wrappers:
//   1. Create the per-request auth resolver from the Supabase SSR session.
//   2. Parse FormData into typed input objects.
//   3. Delegate to the pure action functions in lib/actions/parties.ts.
//   4. Map results to the FormState shape consumed by useActionState().
//
// Traceability:
//   lib/actions/parties.ts — pure action functions
//   specs/06-party-and-item-enrollment/design.md §4, §5, §5a

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { enrollmentResultMessage, enrollmentSaveFailure } from "@/lib/ui/user-messages";

import {
  createParty,
  updateParty,
  deactivateParty,
  addPartyRole,
  removePartyRole,
  contactParty,
} from "@/lib/actions/parties";
import type { ContactPartyEmailPayload } from "@/lib/actions/parties";
import { validateRbeSelection } from "@/lib/enrollment/rbe";

// ---------------------------------------------------------------------------
// FormState — shared across all party forms
// ---------------------------------------------------------------------------

export type PartyFormState = {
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

function readEnrollmentRolesAndRbe(formData: FormData) {
  const roles = formData
    .getAll("roles")
    .filter((value): value is string => typeof value === "string" && value.trim() !== "")
    .map((role) => role.trim().toLowerCase());
  const rbe = validateRbeSelection(formData.getAll("rbe"), roles.includes("customer"));
  if (!rbe.valid) return { error: rbe.reason } as const;
  if (roles.includes("customer") && !rbe.values.length) return { fieldErrors: { rbe: "Select at least one Customer PEZA / RBE classification." } } as const;
  const flowRelationships = formData
    .getAll("flowRelationships")
    .filter((value): value is string => typeof value === "string" && value.trim() !== "")
    .map((relationship) => relationship.trim().toLowerCase());
  if (flowRelationships.some((relationship) =>
    (relationship === "vmi_customer" || relationship === "trading_customer") && !roles.includes("customer") ||
    relationship === "trading_supplier" && !roles.includes("supplier"))) {
    return { error: "Each operational relationship requires its matching business role." } as const;
  }
  return { roles, rbe: rbe.values, flowRelationships } as const;
}

// ---------------------------------------------------------------------------
// createPartyAction
// ---------------------------------------------------------------------------

export async function createPartyAction(
  _prevState: PartyFormState,
  formData: FormData,
): Promise<PartyFormState> {
  const resolver = await createPageResolver();

  const enrollment = readEnrollmentRolesAndRbe(formData);
  if ("error" in enrollment) return { error: enrollment.error };
  if ("fieldErrors" in enrollment) return { fieldErrors: enrollment.fieldErrors };

  const rawNotes = nullableString(formData.get("notes"));
  const formattedNotes = rawNotes;

  const input = {
    code: formData.get("code"),
    name: formData.get("name"),
    contactPerson: nullableString(formData.get("contactPerson")),
    email: nullableString(formData.get("email")),
    phone: nullableString(formData.get("phone")),
    taxId: nullableString(formData.get("taxId")),
    address1: nullableString(formData.get("address1")),
    address2: nullableString(formData.get("address2")),
    paymentTerms: nullableString(formData.get("paymentTerms")),
    notes: formattedNotes,
    isActive: formData.get("isActive") !== "false",
  };

  let result: Awaited<ReturnType<typeof createParty>>;
  try {
    result = await createParty(resolver, input, undefined, enrollment);
  } catch (error) {
    console.error("Organization creation failed", error);
    return { error: enrollmentSaveFailure("organization") };
  }

  if (!result.ok) {
    if ("fieldErrors" in result) {
      return { fieldErrors: result.fieldErrors };
    }
    return { error: enrollmentResultMessage(result.error, "organization") };
  }

  const partyId = result.data.id;

  revalidatePath("/master-data/parties");
  revalidatePath("/enrollment");
  redirect(`/master-data/parties/${partyId}?notice=created`);
}

// ---------------------------------------------------------------------------
// updatePartyAction
// ---------------------------------------------------------------------------

export async function updatePartyAction(
  _prevState: PartyFormState,
  formData: FormData,
): Promise<PartyFormState> {
  const resolver = await createPageResolver();

  const id = formData.get("id") as string;
  const submittedUpdatedAt = formData.get("updatedAt") as string;

  const enrollment = readEnrollmentRolesAndRbe(formData);
  if ("error" in enrollment) return { error: enrollment.error };
  if ("fieldErrors" in enrollment) return { fieldErrors: enrollment.fieldErrors };

  const rawNotes = nullableString(formData.get("notes"));
  const formattedNotes = rawNotes;

  const input = {
    code: formData.get("code"),
    name: formData.get("name"),
    contactPerson: nullableString(formData.get("contactPerson")),
    email: nullableString(formData.get("email")),
    phone: nullableString(formData.get("phone")),
    taxId: nullableString(formData.get("taxId")),
    address1: nullableString(formData.get("address1")),
    address2: nullableString(formData.get("address2")),
    paymentTerms: nullableString(formData.get("paymentTerms")),
    notes: formattedNotes,
    isActive: formData.get("isActive") !== "false",
  };

  let result;
  try {
    result = await updateParty(resolver, id, input, submittedUpdatedAt, undefined, enrollment);
  } catch (error) {
    console.error("Failed to update organization:", error);
    return {
      error: enrollmentSaveFailure("organization"),
    };
  }

  if (!result.ok) {
    if ("fieldErrors" in result) {
      return { fieldErrors: result.fieldErrors };
    }
    if (result.error === "Conflict") {
      return {
        error:
          "This record was updated by someone else after you opened the form. Please reload the page to see the latest version before editing.",
      };
    }
    return { error: enrollmentResultMessage(result.error, "organization") };
  }

  revalidatePath("/master-data/parties");
  revalidatePath("/enrollment");
  revalidatePath(`/master-data/parties/${id}`);
  redirect(`/master-data/parties/${id}?notice=updated`);
}

// ---------------------------------------------------------------------------
// deactivatePartyAction
// ---------------------------------------------------------------------------

export async function deactivatePartyAction(
  _prevState: PartyFormState,
  formData: FormData,
): Promise<PartyFormState> {
  const id = formData.get("id") as string;
  if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return { error: "This record is no longer available. Return to Data Management and refresh the list." };

  let result: Awaited<ReturnType<typeof deactivateParty>>;
  try {
    const resolver = await createPageResolver();
    result = await deactivateParty(resolver, id);
  } catch {
    return { error: "The organization could not be deactivated. Check your connection and try again." };
  }

  if (!result.ok) {
    return { error: enrollmentResultMessage(result.error, "organization") };
  }

  revalidatePath("/master-data/parties");
  revalidatePath("/enrollment");
  revalidatePath(`/master-data/parties/${id}`);
  redirect(`/master-data/parties/${id}?notice=deactivated`);
}

// ---------------------------------------------------------------------------
// addPartyRoleAction
// ---------------------------------------------------------------------------

export async function addPartyRoleAction(
  _prevState: PartyFormState,
  formData: FormData,
): Promise<PartyFormState> {
  const partyId = formData.get("partyId") as string;
  const role = formData.get("role") as string;

  if (!partyId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(partyId)) return { error: "This organization is no longer available. Refresh Data Management." };
  let result: Awaited<ReturnType<typeof addPartyRole>>;
  try {
    const resolver = await createPageResolver();
    result = await addPartyRole(resolver, partyId, role);
  } catch {
    return { error: "The organization role could not be changed. Try again." };
  }

  if (!result.ok) {
    return { error: enrollmentResultMessage(result.error, "organization") };
  }

  revalidatePath(`/master-data/parties/${partyId}`);
  redirect(`/master-data/parties/${partyId}?notice=role-added`);
}

// ---------------------------------------------------------------------------
// removePartyRoleAction
// ---------------------------------------------------------------------------

export async function removePartyRoleAction(
  _prevState: PartyFormState,
  formData: FormData,
): Promise<PartyFormState> {
  const partyId = formData.get("partyId") as string;
  const roleRowId = formData.get("roleRowId") as string;

  if (!partyId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(partyId)) return { error: "This organization is no longer available. Refresh Data Management." };
  let result: Awaited<ReturnType<typeof removePartyRole>>;
  try {
    const resolver = await createPageResolver();
    result = await removePartyRole(resolver, partyId, roleRowId);
  } catch {
    return { error: "The organization role could not be changed. Try again." };
  }

  if (!result.ok) {
    return { error: enrollmentResultMessage(result.error, "organization") };
  }

  revalidatePath(`/master-data/parties/${partyId}`);
  redirect(`/master-data/parties/${partyId}?notice=role-removed`);
}

import { generateBrandedEmailHtml } from "@/lib/notifications/email-composer-templates";

async function sendEmailViaResend(
  payload: ContactPartyEmailPayload,
): Promise<void> {
  // Resend integration using 04-services-and-infrastructure's pipeline.
  // The template_key and resource_type follow the email_deliveries contract.
  const { Resend } = await import("resend");
  const resend = new Resend(process.env.RESEND_API_KEY);
  const from =
    process.env.RESEND_FROM_OPERATIONS ?? "noreply@example.com";

  const emailSubject = payload.subject?.trim() || "Message from Dyna-Serv Operations";
  const attachmentNames = payload.attachments?.map((a) => a.filename) ?? [];

  const html = generateBrandedEmailHtml({
    partyName: payload.partyName ?? "Valued Partner",
    contactPerson: payload.recipientName,
    subject: emailSubject,
    templateCategory: payload.templateCategory ?? "general",
    messageBody: payload.optionalMessage || "You have received an operational notification from Dyna-Serv Warehouse Operations.",
    attachmentNames,
  });

  const resendAttachments = payload.attachments?.map((att) => ({
    filename: att.filename,
    content: Buffer.isBuffer(att.content) ? att.content : Buffer.from(att.content),
  }));

  await resend.emails.send({
    from,
    to: [payload.recipientEmail],
    cc: payload.cc ? (Array.isArray(payload.cc) ? payload.cc : [payload.cc]) : undefined,
    subject: emailSubject,
    html,
    attachments: resendAttachments && resendAttachments.length > 0 ? resendAttachments : undefined,
  });
}

export async function contactPartyAction(
  _prevState: PartyFormState,
  formData: FormData,
): Promise<PartyFormState> {
  const resolver = await createPageResolver();
  const partyId = formData.get("partyId") as string;
  const message = nullableString(formData.get("message"));
  const subject = nullableString(formData.get("subject"));
  const cc = nullableString(formData.get("cc"));
  const ccRecipients = cc ? cc.split(",").map((s) => s.trim()).filter(Boolean) : [];
  if (ccRecipients.some((recipient) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient))) {
    return { error: "Every CC recipient must be a valid email address." };
  }
  const templateKey = (formData.get("templateKey") as string | null) ?? "custom_message";
  const templateCategory = (formData.get("templateCategory") as string | null) ?? "general";

  // Parse attached files
  const fileEntries = formData.getAll("files");
  const attachments: import("@/lib/enrollment/contact-party").ContactPartyEmailAttachment[] = [];

  for (const entry of fileEntries) {
    if (entry instanceof File && entry.size > 0) {
      if (entry.size > 10 * 1024 * 1024) {
        return { error: `File "${entry.name}" exceeds the maximum 10 MB size limit.` };
      }
      const arrayBuffer = await entry.arrayBuffer();
      attachments.push({
        filename: entry.name,
        content: Buffer.from(arrayBuffer),
        contentType: entry.type || "application/octet-stream",
      });
    }
  }

  const result = await contactParty(
    resolver,
    partyId,
    sendEmailViaResend,
    message,
    {
      subject,
      templateKey,
      templateCategory,
      cc: ccRecipients.length > 0 ? ccRecipients : undefined,
      attachments,
    },
  );

  if (!result.ok) {
    return { error: result.error };
  }

  return { ok: true };
}
