"use client";

import { EnrollmentErrorState } from "@/components/ui/EnrollmentErrorState";

export default function MasterDataError({ reset }: { error: Error; reset: () => void }) {
  return <EnrollmentErrorState reset={reset} />;
}
