// Pure business logic for CIPL file uploads (filename sanitization, MIME/
// size validation, object path construction) — no Storage/DB access, so the
// call site (lib/actions/receiving.ts's uploadCiplFile) stays a thin wrapper.
//
// Traceability:
//   specs/04-services-and-infrastructure/design.md §10.1 (bucket plan —
//     `cipl-documents`), §10.2 (object path convention: "sanitized-filename
//     strips path separators, control characters, and non-ASCII characters
//     and is truncated to 120 characters"; named path
//     `cipl/{wrr_id}/{upload_uuid}/{sanitized-filename}`), §10.3 (upload
//     flow step 2: "Validate declared MIME, extension, and size").
//   lib/db/schema/wrr.ts — ciplFileUrl column comment: "Attached PDF/Image
//     CIPL document in Supabase Storage".
//   supabase/migrations/0030_cipl_documents_storage.sql — bucket's own
//     file_size_limit/allowed_mime_types mirror the constants below.

export const CIPL_MAX_BYTES = 10 * 1024 * 1024; // 10 MB
// Mirrors the bucket's own `allowed_mime_types`
// (0030_cipl_documents_storage.sql), which is the enforcing copy. Kept here as
// the documented set; the application-layer check below is by extension, for
// the reason recorded there.
export const CIPL_ALLOWED_MIME_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  "text/csv",
] as const;

export function sanitizeFilename(name: string): string {
  const stripped = name
    .replace(/[\\/]/g, "_") // path separators
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x1f\x7f]/g, "") // control characters
    // eslint-disable-next-line no-control-regex
    .replace(/[^\x20-\x7e]/g, ""); // non-ASCII
  const trimmed = stripped.trim();
  return (trimmed === "" ? "file" : trimmed).slice(0, 120);
}

// Validation is by extension, not by the browser's declared MIME type. The
// declared type is absent or wrong often enough (a .csv is frequently typed
// "" or "application/vnd.ms-excel") and lib/parsers/cipl-parser.ts dispatches
// on the extension, so checking anything else admits a file the parser then
// hands to the wrong reader — a .pdf declared text/csv used to pass and be
// routed to the PDF branch. Mirrors the DRA action's extension check
// (app/(authenticated)/inventory/_actions.ts).
//
// Two sets, because the two call sites accept different things:
//   `parse`  — what parseCiplDocument can actually read.
//   `attach` — what the bucket itself allows (04 §10.1 / 0030 migration),
//              which includes a photographed CIPL kept only as a reference.
export const CIPL_PARSEABLE_EXTENSIONS = /\.(xlsx|xls|csv|pdf)$/i;
export const CIPL_ATTACHABLE_EXTENSIONS = /\.(xlsx|xls|csv|pdf|png|jpg|jpeg)$/i;

export type CiplFileUse = "parse" | "attach";

export type CiplFileValidation = { ok: true } | { ok: false; error: string };

export function validateCiplFile(
  file: { name: string; size: number },
  use: CiplFileUse = "parse",
): CiplFileValidation {
  const allowed = use === "attach" ? CIPL_ATTACHABLE_EXTENSIONS : CIPL_PARSEABLE_EXTENSIONS;
  if (!allowed.test(file.name.trim())) {
    return {
      ok: false,
      error: use === "attach"
        ? "This file format is not supported. Choose an Excel (.xlsx or .xls), CSV, PDF, PNG, or JPEG file."
        : "This file format is not supported. Choose an Excel (.xlsx or .xls), CSV, or searchable PDF file.",
    };
  }
  if (file.size <= 0) {
    return { ok: false, error: "The selected file is empty." };
  }
  if (file.size > CIPL_MAX_BYTES) {
    return { ok: false, error: "File exceeds the 10MB size limit." };
  }
  return { ok: true };
}

export function buildCiplObjectPath(
  wrrId: string,
  uploadUuid: string,
  filename: string,
): string {
  return `cipl/${wrrId}/${uploadUuid}/${sanitizeFilename(filename)}`;
}
