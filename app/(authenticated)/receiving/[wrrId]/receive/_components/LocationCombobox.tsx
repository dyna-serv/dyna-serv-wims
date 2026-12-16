"use client";

import { useEffect, useMemo, useRef, useState } from "react";

export type LocationOption = {
  id: string;
  label: string;
  detail?: string;
  capacity?: { occupied: number; maximum: number; remaining?: number };
  disabled?: boolean;
};

export function LocationCombobox({
  id,
  name,
  options = [],
  value,
  defaultValue = "",
  onChange,
  placeholder = "Search locations...",
  required = false,
  autoFocus = false,
  ariaDescribedBy,
  ariaLabel,
}: {
  id: string;
  name?: string;
  options: LocationOption[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  autoFocus?: boolean;
  ariaDescribedBy?: string;
  ariaLabel?: string;
}) {
  const [internalValue, setInternalValue] = useState(value ?? defaultValue);
  const selectedValue = value !== undefined ? value : internalValue;
  const selected = options.find((option) => option.id === selectedValue);
  const [query, setQuery] = useState(selected?.label ?? "");
  const [open, setOpen] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [scanMessage, setScanMessage] = useState("");
  const [openAbove, setOpenAbove] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Synchronize query when controlled value or options change
  useEffect(() => {
    if (!isFocused) {
      setQuery(selected?.label ?? "");
    }
  }, [selectedValue, selected?.label, isFocused]);

  const sortedOptions = useMemo(
    () => [...options].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: "base" })),
    [options],
  );

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    // If the input text matches the current selection exactly, show all options on focus
    if (!normalized || (selected && normalized === selected.label.trim().toLowerCase())) {
      return sortedOptions.slice(0, 12);
    }
    return sortedOptions.filter((option) => [option.id, option.label, option.detail].filter(Boolean).join(" ").toLowerCase().includes(normalized));
  }, [sortedOptions, query, selected]);

  useEffect(() => {
    if (!open || !containerRef.current) return;
    const updatePlacement = () => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const estimatedHeight = Math.min(288, Math.max(112, filtered.length * 64));
      setOpenAbove(rect.bottom + estimatedHeight > window.innerHeight - 12 && rect.top > estimatedHeight + 12);
    };
    updatePlacement();
    window.addEventListener("resize", updatePlacement);
    window.addEventListener("scroll", updatePlacement, true);
    return () => {
      window.removeEventListener("resize", updatePlacement);
      window.removeEventListener("scroll", updatePlacement, true);
    };
  }, [filtered.length, open]);
  const selectedLabelPattern = selected
    ? `^(?:${Array.from(selected.label, (character) =>
        "\\^$.*+?()[]{}|".includes(character) ? `\\${character}` : character,
      ).join("")})$`
    : "(?!)";

  function choose(option: LocationOption) {
    if (option.disabled) return;
    if (value === undefined) setInternalValue(option.id);
    onChange?.(option.id);
    setQuery(option.label);
    setOpen(false);
    setActiveIndex(-1);
    setScanMessage("");
  }

  const listVisible = open && filtered.length > 0;

  function moveActive(direction: 1 | -1) {
    const enabled = filtered.flatMap((option, index) => option.disabled ? [] : [index]);
    if (!enabled.length) return;
    const current = enabled.indexOf(activeIndex);
    const next = current < 0
      ? enabled[direction === 1 ? 0 : enabled.length - 1]
      : enabled[(current + direction + enabled.length) % enabled.length];
    setActiveIndex(next);
    document.getElementById(`${id}-option-${next}`)?.scrollIntoView?.({ block: "nearest" });
  }

  return (
    <div ref={containerRef} className="relative">
      <input type="hidden" name={name} value={selectedValue} />
      <input
        id={id}
        type="search"
        role="combobox"
        value={query}
        required={required}
        pattern={name ? selectedLabelPattern : undefined}
        title={name ? "Scan or choose a location from the suggestions." : undefined}
        autoFocus={autoFocus}
        aria-describedby={ariaDescribedBy}
        aria-label={ariaLabel}
        aria-expanded={listVisible}
        aria-controls={listVisible ? `${id}-suggestions` : undefined}
        aria-activedescendant={listVisible && activeIndex >= 0 ? `${id}-option-${activeIndex}` : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        placeholder={placeholder}
        onFocus={() => {
          setIsFocused(true);
          setOpen(true);
          setActiveIndex(-1);
          setScanMessage("");
        }}
        onChange={(event) => {
          const nextQuery = event.target.value;
          setQuery(nextQuery);
          setActiveIndex(-1);
          setScanMessage("");
          const stillMatchesSelection =
            Boolean(selected) &&
            nextQuery.trim().toLocaleLowerCase() ===
              selected!.label.trim().toLocaleLowerCase();
          if (!stillMatchesSelection) {
            if (value === undefined) setInternalValue("");
            onChange?.("");
          }
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
            moveActive(event.key === "ArrowDown" ? 1 : -1);
            return;
          }
          if (event.key === "Escape" && open) {
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
            setActiveIndex(-1);
            setScanMessage("");
            return;
          }
          if (event.key !== "Enter" || !open) return;
          const scannedLabel = query.trim().toLocaleLowerCase();
          const exactMatch = options.find(
            (option) =>
              !option.disabled &&
              option.label.trim().toLocaleLowerCase() === scannedLabel,
          );
          const activeOption = activeIndex >= 0 ? filtered[activeIndex] : undefined;
          if (exactMatch || activeOption) {
            event.preventDefault();
            event.stopPropagation();
            choose(exactMatch ?? activeOption!);
          } else {
            // Barcode scanners commonly append Enter. Keep it from submitting
            // the form when a scanned label does not match a destination.
            event.preventDefault();
            setScanMessage("Location not found. Scan an active location or choose a suggestion.");
          }
        }}
        onBlur={() => {
          setIsFocused(false);
          setOpen(false);
          setActiveIndex(-1);
          setScanMessage("");
          setQuery(selected?.label ?? "");
        }}
        className="h-14 w-full rounded-lg border-2 border-outline-variant bg-surface-white px-3 font-body text-body-md text-on-surface placeholder:text-text-grey focus:outline-hidden focus:ring-4 focus:ring-brand-navy"
      />
      {open && filtered.length > 0 && (
        <ul id={`${id}-suggestions`} role="listbox" aria-label="Location suggestions" className={`absolute z-30 max-h-64 w-full overflow-auto rounded-lg border border-outline-variant bg-surface-white py-1 shadow-elevation-3 ${openAbove ? "bottom-full mb-1" : "mt-1"}`}>
          {filtered.map((option, index) => {
            const occupied = Number(option.capacity?.occupied) || 0;
            const maximum = Number(option.capacity?.maximum) || 0;
            const remaining = Math.max(
              0,
              Number.isFinite(Number(option.capacity?.remaining))
                ? Number(option.capacity?.remaining)
                : maximum - occupied,
            );
            const hasValidCap = maximum > 0;
            const ratio = hasValidCap ? occupied / maximum : 0;
            const pct = Math.min(100, Math.max(0, ratio * 100));

            return (
              <li
                  key={option.id || "empty"}
                  id={`${id}-option-${index}`}
                  role="option"
                  aria-selected={activeIndex >= 0 ? activeIndex === index : option.id === selectedValue}
                  aria-disabled={option.disabled || undefined}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(option)}
                  className={`min-h-14 w-full cursor-pointer px-3 py-3 text-left ${activeIndex === index ? "bg-primary/10 ring-2 ring-inset ring-primary" : ""} ${option.id === selectedValue ? "font-bold" : ""} ${option.disabled ? "cursor-not-allowed bg-surface-light-grey text-text-grey opacity-60" : "active:bg-surface-light-grey"}`}
                >
                  <span className="block font-mono text-body-md text-on-surface">{option.label}</span>
                  {option.detail && <span className="block font-body text-body-md text-text-grey">{option.detail}</span>}
                  {option.capacity && (
                    <span className="mt-2 block">
                      <span className="mb-1 flex flex-wrap justify-between gap-x-2 font-label text-body-md text-on-surface">
                        <span>Remaining</span>
                        <span>{remaining.toFixed(2)} / {maximum.toFixed(2)} CBM</span>
                      </span>
                      <span className="sr-only">{occupied.toFixed(2)} CBM occupied</span>
                      {hasValidCap && (
                        <span aria-hidden="true" className="block h-2 overflow-hidden rounded-full bg-outline-variant/30">
                          <span
                            className={`block h-full rounded-full ${ratio >= 0.9 ? "bg-status-held" : ratio >= 0.75 ? "bg-status-pending" : "bg-status-available"}`}
                            style={{ width: `${pct}%` }}
                          />
                        </span>
                      )}
                    </span>
                  )}
              </li>
            );
          })}
        </ul>
      )}
      {open && query.trim() && filtered.length === 0 && (
        <p role="status" className={`absolute z-30 w-full rounded-lg border border-outline-variant bg-surface-white px-3 py-3 font-body text-body-md text-on-surface shadow-elevation-3 ${openAbove ? "bottom-full mb-1" : "mt-1"}`}>No matching locations. Check the label or search again.</p>
      )}
      {scanMessage && <p role="status" className="mt-2 font-body text-body-md text-on-surface">{scanMessage}</p>}
    </div>
  );
}
