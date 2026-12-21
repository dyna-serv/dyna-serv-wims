"use client";

import { useId, useState } from "react";
import type { ChangeEvent, InputHTMLAttributes, Key, ReactNode, Ref } from "react";
import {
  Button as AriaButton,
  ComboBox as AriaComboBox,
  Input as AriaInput,
  Label as AriaLabel,
  ListBox as AriaListBox,
  ListBoxItem as AriaListBoxItem,
  Popover as AriaPopover,
} from "react-aria-components";
import { Search, X } from "@/components/ui/icons";

export interface SearchSuggestion {
  id: string;
  label: string;
  description?: string;
}

export interface AutosuggestSearchInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "size"> {
  suggestions?: readonly SearchSuggestion[];
  onSuggestionSelect?: (suggestion: SearchSuggestion) => void;
  suggestionsLoading?: boolean;
  suggestionsUnavailable?: boolean;
  suggestionsOffline?: boolean;
  suggestionsLabel?: string;
  emptySuggestionsText?: string;
  surface?: "office" | "floor";
  searchIcon?: ReactNode;
  clearLabel?: string;
  onSearch?: (value: string) => void;
  onClear?: () => void;
  inputRef?: Ref<HTMLInputElement>;
  inputClassName?: string;
  containerClassName?: string;
  endAdornment?: ReactNode;
}

/**
 * Search field with an optional, context-specific suggestion list. The parent
 * supplies suggestions from its authorized dataset/query; this component does
 * not persist searches or fetch unscoped records.
 */
export function AutosuggestSearchInput({
  suggestions = [],
  onSuggestionSelect,
  suggestionsLoading = false,
  suggestionsUnavailable = false,
  suggestionsOffline = false,
  suggestionsLabel = "Search suggestions",
  emptySuggestionsText = "No matching suggestions.",
  surface = "office",
  searchIcon,
  clearLabel = "Clear search",
  onSearch,
  onClear,
  inputRef,
  inputClassName = "",
  containerClassName = "",
  endAdornment,
  id,
  value,
  defaultValue,
  placeholder = "Search",
  onChange,
  onInput,
  disabled,
  ...inputProps
}: AutosuggestSearchInputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const isControlled = value !== undefined;
  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue ?? "");
  const currentValue = isControlled ? value : uncontrolledValue;
  const searchValue = String(currentValue ?? "");
  const allowsEmptyCollection = suggestionsLoading || suggestionsUnavailable || searchValue.length > 0;

  const handleInputChange = (nextValue: string) => {
    if (!isControlled) setUncontrolledValue(nextValue);
    onSearch?.(nextValue);
  };

  const handleClear = () => {
    if (!isControlled) setUncontrolledValue("");
    if (onClear) onClear();
    else onSearch?.("");
  };

  const handleSelectionChange = (key: Key | null) => {
    if (key === null) return;
    const suggestion = suggestions.find((item) => item.id === String(key));
    if (suggestion) {
      onSuggestionSelect?.(suggestion);
      if (!isControlled) setUncontrolledValue(suggestion.label);
      onSearch?.(suggestion.label);
      if (onChange) {
        const target = { value: suggestion.label } as HTMLInputElement;
        onChange({ target, currentTarget: target } as ChangeEvent<HTMLInputElement>);
      }
    }
  };

  const stateMessage = suggestionsLoading
    ? "Searching…"
    : suggestionsOffline
      ? "Saved suggestions are unavailable offline. You can still search available records."
    : suggestionsUnavailable
      ? "Suggestions are unavailable. You can still search."
      : emptySuggestionsText;
  const resolvedInputClassName = inputClassName
    ? `${inputClassName} min-w-0 text-ellipsis ${searchValue ? (endAdornment ? "!pr-24" : "!pr-12") : ""}`
    : `min-h-11 w-full min-w-0 rounded-xl border border-border bg-surface pl-10 ${searchValue ? (endAdornment ? "pr-24" : "pr-12") : endAdornment ? "pr-20" : "pr-10"} font-body text-base text-ellipsis text-text-primary placeholder:text-text-secondary/70 outline-hidden transition-colors focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:cursor-not-allowed disabled:opacity-60 ${surface === "floor" ? "min-h-14" : ""}`;

  return (
    <AriaComboBox
      className={`relative min-w-0 ${containerClassName}`}
      inputValue={searchValue}
      onInputChange={handleInputChange}
      onSelectionChange={handleSelectionChange}
      items={suggestions}
      allowsCustomValue
      allowsEmptyCollection={allowsEmptyCollection}
      isDisabled={disabled}
    >
      <AriaLabel htmlFor={inputId} className="sr-only">{inputProps["aria-label"] ?? placeholder ?? "Search"}</AriaLabel>
      <div className="relative flex min-w-0 items-center">
        <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-text-secondary" aria-hidden="true">
          {searchIcon ?? <Search className="size-4" />}
        </span>
        <AriaInput
          {...inputProps}
          ref={inputRef}
          id={inputId}
          placeholder={placeholder}
          disabled={disabled}
          onChange={onChange}
          onInput={onInput}
          className={resolvedInputClassName}
        />
        {endAdornment ? <span className="absolute right-11 top-1/2 -translate-y-1/2">{endAdornment}</span> : null}
        {searchValue && !disabled ? (
          <button
            type="button"
            aria-label={clearLabel}
            onClick={handleClear}
            onPointerDown={(event) => event.preventDefault()}
            className={`absolute right-1 top-1/2 inline-flex -translate-y-1/2 items-center justify-center rounded-full text-text-secondary hover:bg-background hover:text-text-primary focus-visible:outline-2 focus-visible:outline-primary ${surface === "floor" ? "size-14" : "size-11"}`}
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>
      <AriaPopover
        placement="bottom start"
        offset={4}
        className="z-(--z-menu) w-(--trigger-width) max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-border bg-surface shadow-elevation-2"
      >
        <AriaListBox
          aria-label={suggestionsLabel}
          className="max-h-64 overflow-y-auto overscroll-contain p-1 outline-hidden"
          renderEmptyState={() => (
            <div role="status" aria-live="polite" className={`px-3 py-3 font-body text-text-secondary ${surface === "floor" ? "text-base" : "text-sm"}`}>
              {stateMessage}
            </div>
          )}
        >
          {(item: SearchSuggestion) => (
            <AriaListBoxItem
              id={item.id}
              key={item.id}
              textValue={item.label}
              className={({ isFocused, isSelected }) =>
                `flex min-h-11 cursor-pointer flex-col justify-center rounded-lg px-3 py-2 text-left font-body text-sm text-text-primary outline-hidden ${surface === "floor" ? "min-h-14 text-base" : ""} ${isFocused ? "bg-background ring-2 ring-inset ring-primary" : ""} ${isSelected ? "bg-primary/10" : ""}`
              }
            >
              <span className="truncate font-semibold">{item.label}</span>
              {item.description ? <span className={`truncate text-text-secondary ${surface === "floor" ? "text-base" : "text-xs"}`}>{item.description}</span> : null}
            </AriaListBoxItem>
          )}
        </AriaListBox>
      </AriaPopover>
    </AriaComboBox>
  );
}
