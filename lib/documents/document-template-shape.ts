// The document template's shape and built-in defaults, with no database
// imports.
//
// `lib/documents/document-template.ts` pulls in the Drizzle schema and the db
// client because it reads the stored template. Client components need the type
// and the defaults (the Settings > General form renders and resets them), so
// keeping both in that module would drag database code into the browser
// bundle. The loader re-exports from here, so there is still one definition.

export type DocumentTemplate = {
  companyName: string;
  subtitle: string;
  facilityAddress: string;
  contactInfo: string;
  logoUrl?: string;
  taxOrPezaReg?: string;
  isoAccreditation?: string;
  headerAlignment?: "left" | "center";
  titleAlignment?: "left" | "center";
  showSignatures?: boolean;
  showDisclaimer?: boolean;
  previewOrientation: "portrait" | "landscape";
};

export const DEFAULT_DOCUMENT_TEMPLATE: DocumentTemplate = {
  companyName: "DYNA-SERV GLOBAL CORPORATION",
  subtitle: "",
  facilityAddress: "Lot 14 Block 3, Laguna Technopark Special Economic Zone, Biñan, Laguna 4024",
  contactInfo: "",
  logoUrl: "/logo-hd.png",
  taxOrPezaReg: "",
  isoAccreditation: "",
  headerAlignment: "left",
  titleAlignment: "left",
  showSignatures: true,
  showDisclaimer: false,
  previewOrientation: "portrait",
};
