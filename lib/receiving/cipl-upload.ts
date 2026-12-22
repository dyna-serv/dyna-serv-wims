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

function detectCiplContentType(bytes: Uint8Array): string | null {
  const starts = (...signature: number[]) => signature.every((byte, index) => bytes[index] === byte);
  if (starts(0x25, 0x50, 0x44, 0x46, 0x2d)) return "application/pdf";
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1)) return "application/vnd.ms-excel";
  // XLSX is a ZIP package; the spreadsheet parser performs the structural
  // validation after this signature check.
  if (starts(0x50, 0x4b, 0x03, 0x04) || starts(0x50, 0x4b, 0x05, 0x06)) {
    return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  }
  // CSV has no magic signature. Accept only valid UTF-8 text without binary
  // NUL/control bytes; the extension and parser provide the format context.
  if (bytes.length > 0 && !bytes.includes(0)) {
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      return "text/csv";
    } catch {
      return null;
    }
  }
  return null;
}

export function getCiplContentTypeFromFilename(name: string): string {
  const extension = name.trim().split(".").pop()?.toLowerCase();
  if (extension === "pdf") return "application/pdf";
  if (extension === "png") return "image/png";
  if (extension === "jpg" || extension === "jpeg") return "image/jpeg";
  if (extension === "xls") return "application/vnd.ms-excel";
  if (extension === "xlsx") return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  return "text/csv";
}

/** Checks file bytes as well as the filename; browser-provided MIME is not trusted. */
export function validateCiplFileContent(file: { name: string; size: number; declaredType?: string }, bytes: Uint8Array, use: CiplFileUse = "parse"): CiplFileValidation {
  const metadata = validateCiplFile(file, use);
  if (!metadata.ok) return metadata;
  const extension = file.name.trim().split(".").pop()?.toLowerCase();
  const detected = detectCiplContentType(bytes);
  const expectedByExtension: Record<string, string[]> = {
    pdf: ["application/pdf"],
    png: ["image/png"],
    jpg: ["image/jpeg"],
    jpeg: ["image/jpeg"],
    xls: ["application/vnd.ms-excel"],
    xlsx: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
    csv: ["text/csv"],
  };
  if (!detected || !expectedByExtension[extension ?? ""]?.includes(detected)) {
    return { ok: false, error: "The file contents do not match the selected file format. Choose the original CIPL file and try again." };
  }
  return { ok: true };
}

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
