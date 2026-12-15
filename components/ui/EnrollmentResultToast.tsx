"use client";

import { useEffect, useRef } from "react";
import { toast } from "@/components/ui/boardui/Toast";

export function EnrollmentResultToast({ message }: { message?: string }) {
  const previous = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (message && message !== previous.current) toast.success(message);
    previous.current = message;
  }, [message]);
  return null;
}
