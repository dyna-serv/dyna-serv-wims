import type { ReactNode } from "react";
import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
import styles from "./ReceivingPageLayout.module.css";

/** Shared floor-workspace width and page framing for every receiving stage. */
export function ReceivingPageLayout({
  wrrNumber,
  children,
  printHidden = false,
  className = "",
}: {
  wrrNumber: string;
  children: ReactNode;
  printHidden?: boolean;
  className?: string;
}) {
  return (
    <main className={`mx-auto min-h-screen w-full max-w-[960px] bg-slate-50 px-4 pb-8 pt-4 text-slate-950 sm:px-5 ${styles.workspace} ${className}`}>
      <div className={printHidden ? "print:hidden" : undefined}>
        <PageBreadcrumb backHref="/receiving" backLabel="Receiving Queue" currentLabel={wrrNumber} monoCurrent className="mb-4" />
      </div>
      {children}
    </main>
  );
}
