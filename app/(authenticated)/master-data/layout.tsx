import type { ReactNode } from "react";
import { Toaster } from "@/components/ui/boardui/Toast";

export default function MasterDataLayout({ children }: { children: ReactNode }) {
  return <>{children}<Toaster aria-label="Data Management notifications" /></>;
}
