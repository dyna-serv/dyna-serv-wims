"use client";

import { useState, type ChangeEvent } from "react";

export function useFormDraft() {
  const [values, setValues] = useState<Record<string, string>>({});
  return {
    bind(name: string, initial: string | number | null | undefined = "") {
      return {
        value: values[name] ?? String(initial ?? ""),
        onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
          const value = event.currentTarget.value;
          setValues((previous) => ({ ...previous, [name]: value }));
        },
      };
    },
  };
}
