"use client";

import { useEffect, useRef } from "react";
import { toast } from "@/components/ui/boardui/Toast";

export function EnrollmentSavedNotice({ notice, record }: {
  notice?: string;
  record: "Organization" | "Material" | "Location";
}) {
  const lastNotice = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!notice || !["created", "updated", "deactivated", "role-added", "role-removed"].includes(notice)) return;
    if (lastNotice.current === notice) return;
    lastNotice.current = notice;
    const message = notice === "role-added" ? "Organization business role added."
      : notice === "role-removed" ? "Organization business role removed."
      : record + " " + notice + ".";
    toast.success(message);
    const url = new URL(window.location.href);
    if (url.searchParams.get("notice") === notice) {
      url.searchParams.delete("notice");
      window.history.replaceState(window.history.state, "", url);
    }
  }, [notice, record]);
  return null;
}
