"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { LocationCombobox, type LocationOption } from "../../../_components/LocationCombobox";

export function RefreshingDestinationPicker({
  id,
  name,
  options,
  defaultValue,
  placeholder,
}: {
  id: string;
  name: string;
  options: LocationOption[];
  defaultValue: string;
  placeholder: string;
}) {
  const router = useRouter();

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const timer = window.setInterval(refresh, 15_000);
    return () => window.clearInterval(timer);
  }, [router]);

  return (
    <LocationCombobox
      id={id}
      name={name}
      options={options}
      defaultValue={defaultValue}
      required
      autoFocus
      ariaDescribedBy="location-help"
      placeholder={placeholder}
    />
  );
}
