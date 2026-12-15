"use client";

import { EnrollmentErrorState } from "@/components/ui/EnrollmentErrorState";

export default function EnrollmentError({ reset }: { error: Error; reset: () => void }) {
  return <EnrollmentErrorState reset={reset} />;
}
