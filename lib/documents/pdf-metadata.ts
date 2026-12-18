import type { PDFDocument } from "pdf-lib";

/** Shared searchable metadata for official PDF renderers; visible content and layout stay renderer-owned. */
export function applyOfficialPdfMetadata(
  pdf: PDFDocument,
  metadata: { title: string; subject: string; author: string },
) {
  const generatedAt = new Date();
  pdf.setTitle(metadata.title);
  pdf.setSubject(metadata.subject);
  pdf.setAuthor(metadata.author);
  pdf.setCreator("Dyna-Serv WIMS");
  pdf.setProducer("Dyna-Serv WIMS");
  pdf.setCreationDate(generatedAt);
  pdf.setModificationDate(generatedAt);
}
