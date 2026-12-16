"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

/** Keep the table autosuggest search in sync with the server-backed enrollment query. */
export function useEnrollmentTableSearch(initialValue = "") {
  const pathname = usePathname();
  const router = useRouter();
  const [searchValue, setSearchValue] = useState(initialValue);
  const navigationTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setSearchValue(initialValue);
  }, [initialValue]);

  useEffect(() => () => {
    if (navigationTimer.current) clearTimeout(navigationTimer.current);
  }, []);

  const onSearchValueChange = useCallback((value: string) => {
    setSearchValue(value);
    if (navigationTimer.current) clearTimeout(navigationTimer.current);
    navigationTimer.current = setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      const query = value.trim();
      if (query) params.set("search", query);
      else params.delete("search");
      params.delete("page");
      const suffix = params.toString();
      router.replace(suffix ? `${pathname}?${suffix}` : pathname, { scroll: false });
    }, 250);
  }, [pathname, router]);

  return { searchValue, onSearchValueChange };
}
