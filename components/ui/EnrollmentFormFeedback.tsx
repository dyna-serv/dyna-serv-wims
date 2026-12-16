"use client";

import { Alert } from "@/components/ui/Alert";
import { Skeleton } from "@/components/ui/Skeleton";

export function EnrollmentFormFeedback({ error, fieldErrors, pending }: {
  error?: string;
  fieldErrors?: Record<string, string>;
  pending: boolean;
}) {
  return (
    <>
      {error && <Alert variant="error" title="Changes could not be saved" description={error} className="mb-6" />}
      {fieldErrors && Object.keys(fieldErrors).length > 0 && (
        <Alert variant="error" title="Review the highlighted fields" className="mb-6">
          <ul className="list-disc pl-5">
            {Object.entries(fieldErrors).map(([field, message]) => (
              <li key={field}><a className="underline focus-visible:outline-2" href={`#${field}`}>{message}</a></li>
            ))}
          </ul>
        </Alert>
      )}
      {pending && (
        <div aria-busy="true" className="mb-6 space-y-2" role="status">
          <span className="sr-only">Saving changes</span>
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-4 w-64 max-w-full" />
        </div>
      )}
    </>
  );
}
