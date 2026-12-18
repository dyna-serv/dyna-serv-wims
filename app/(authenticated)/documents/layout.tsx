import type { ReactNode } from "react";
import { Toaster } from "@/components/ui/boardui/Toast";

export default function DocumentsLayout({ children }: { children: ReactNode }) {
  return <>{children}<Toaster aria-label="Documents notifications" /></>;
}
