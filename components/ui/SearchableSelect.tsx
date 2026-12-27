"use client";

import React, { forwardRef, useEffect, useRef, useState } from "react";
import type { ChangeEvent, FocusEvent, InputHTMLAttributes, ReactNode } from "react";
import {
  Button as AriaButton,
  ComboBox as AriaComboBox,
  Input as AriaInput,
  Label as AriaLabel,
  ListBox as AriaListBox,
  ListBoxItem as AriaListBoxItem,
  Popover as AriaPopover,
} from "react-aria-components";
import type { Key } from "react-aria-components";
import { ChevronDown, Search, X } from "@/components/ui/icons";

export interface SearchableSelectOption {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
  group?: string;
}

export interface SearchableSelectProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size" | "onChange" | "onBlur" | "value" | "defaultValue"> {
  label?: string;
  helperText?: string;
  error?: string;
  options?: readonly SearchableSelectOption[];
  children?: ReactNode;
  value?: string | number;
  defaultValue?: string | number;
  sizeVariant?: "sm" | "md" | "lg";
  surface?: "office" | "floor";
  placeholder?: string;
  emptyText?: string;
  wrapperClassName?: string;
  inputClassName?: string;
  onChange?: (event: ChangeEvent<HTMLSelectElement>) => void;
  onBlur?: (event: FocusEvent<HTMLSelectElement>) => void;
  onValueChange?: (value: string) => void;
}

interface KeyedOption extends SearchableSelectOption {
  key: string;
}

function textFromNode(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textFromNode).join("");
  if (React.isValidElement<{ children?: ReactNode }>(node)) return textFromNode(node.props.children);
  return "";
}

function readOptionChildren(children: ReactNode): SearchableSelectOption[] {
  const result: SearchableSelectOption[] = [];
  const visit = (nodes: ReactNode, group?: string) => {
    React.Children.forEach(nodes, (node) => {
      if (!React.isValidElement<{ value?: string | number; label?: string; disabled?: boolean; children?: ReactNode }>(node)) return;
      if (node.type === "optgroup") {
        const groupProps = node.props as { label?: string; children?: ReactNode };
        visit(groupProps.children, groupProps.label);
        return;
      }
      if (node.type !== "option") return;
      const optionProps = node.props;
      const label = optionProps.label ?? textFromNode(optionProps.children).trim();
      const value = String(optionProps.value ?? label);
      result.push({ value, label, disabled: optionProps.disabled, group });
    });
  };
  visit(children);
  return result;
}

function makeChangeEvent(onChange: SearchableSelectProps["onChange"], value: string) {
  if (!onChange) return;
  const target = { value } as unknown as HTMLSelectElement;
  onChange({ target, currentTarget: target } as unknown as ChangeEvent<HTMLSelectElement>);
}

/** Searchable single-select adapter that preserves native option values in forms. */
export const SearchableSelect = forwardRef<HTMLInputElement, SearchableSelectProps>(
  function SearchableSelect({
    label,
    helperText,
    error,
    options,
    children,
    value,
    defaultValue,
    sizeVariant = "md",
    surface = "office",
    placeholder = "Search or select an option",
    emptyText = "No matching options.",
    id,
    name,
    form,
    disabled,
    required,
    className = "",
    wrapperClassName = "",
    inputClassName = "",
    onChange,
    onValueChange,
    onBlur,
    "aria-label": ariaLabel,
    "aria-describedby": ariaDescribedBy,
    ...inputProps
  }, ref) {
    const generatedId = React.useId();
    const inputId = id ?? generatedId;
    const errorId = `${inputId}-error`;
    const helperId = `${inputId}-helper`;
    const rawOptions = options ?? readOptionChildren(children);
    const keyedOptions: KeyedOption[] = rawOptions.map((option, index) => ({
      ...option,
      key: `option-${index}-${option.value}`,
    }));
    const isControlled = value !== undefined;
    const initialValue = String(defaultValue ?? rawOptions[0]?.value ?? "");
    const [internalValue, setInternalValue] = useState(initialValue);
    const selectedValue = isControlled ? String(value ?? "") : internalValue;
    const selectedOption = keyedOptions.find((option) => option.value === selectedValue);
    const hasCommittedSelection = Boolean(selectedOption);
    const formValue = selectedOption?.value ?? "";
    const selectionInvalid = Boolean(required && !hasCommittedSelection);
    const selectedKey = selectedOption?.key ?? null;
    const nativeInputRef = useRef<HTMLInputElement | null>(null);
    const [queryState, setQueryState] = useState<{ forValue: string; text: string | null } | null>(null);
    const canClear = Boolean(
      selectedValue ||
      (queryState?.forValue === selectedValue && queryState.text),
    );
    const inputValue = queryState?.forValue === selectedValue && queryState.text !== null
      ? queryState.text
      : selectedOption?.label ?? "";
    const searchText = queryState?.forValue === selectedValue && queryState.text !== null
      ? queryState.text.trim().toLocaleLowerCase()
      : "";
    const visibleOptions = searchText
      ? keyedOptions.filter((option) =>
          [option.label, option.value, option.description, option.group]
            .some((text) => text?.toLocaleLowerCase().includes(searchText) ?? false),
        )
      : keyedOptions;
    const floor = surface === "floor";
    const sizeClass = sizeVariant === "sm" ? "min-h-11 text-sm" : sizeVariant === "lg" ? "min-h-12 text-base" : "min-h-11 text-base";
    const fieldClass = inputClassName
      ? `${inputClassName} min-w-0 text-ellipsis ${hasCommittedSelection ? "!pl-3" : "!pl-10"} ${canClear ? (floor ? "!pr-28" : "!pr-24") : "!pr-14"}`
      : `w-full min-w-0 rounded-xl border font-body text-ellipsis text-text-primary outline-hidden transition-colors focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:cursor-not-allowed disabled:opacity-60 ${floor ? "border-outline-variant bg-surface-white text-on-surface placeholder:text-text-secondary min-h-14" : "border-border bg-surface"} ${sizeClass} ${hasCommittedSelection ? "!pl-3" : "!pl-10"} ${canClear ? (floor ? "pr-28" : "pr-24") : "pr-14"} ${className}`;
    const describedBy = [ariaDescribedBy, error ? errorId : helperText ? helperId : undefined].filter(Boolean).join(" ") || undefined;
    const accessibleLabel = label ?? ariaLabel ?? placeholder;

    useEffect(() => {
      nativeInputRef.current?.setCustomValidity(
        required && !hasCommittedSelection ? "Choose an option from the list." : "",
      );
    }, [required, hasCommittedSelection]);

    const commitValue = (nextValue: string) => {
      if (!isControlled) setInternalValue(nextValue);
      setQueryState({ forValue: nextValue, text: null });
      nativeInputRef.current?.setCustomValidity(
        required && !nextValue ? "Choose an option from the list." : "",
      );
      onValueChange?.(nextValue);
      makeChangeEvent(onChange, nextValue);
    };

    const handleSelectionChange = (key: Key | null) => {
      if (key === null) return;
      const option = keyedOptions.find((candidate) => candidate.key === String(key));
      if (option) commitValue(option.value);
    };

    const handleClear = () => {
      setQueryState({ forValue: "", text: "" });
      commitValue("");
    };

    return (
      <div className={`w-full min-w-0 ${wrapperClassName}`}>
        {label ? (
          <AriaLabel htmlFor={inputId} className={`mb-1.5 block font-label font-bold uppercase tracking-wider ${floor ? "text-base text-white/80" : "text-xs text-slate-700"}`}>
            {label}
          </AriaLabel>
        ) : null}
        <AriaComboBox
          className="relative min-w-0"
          aria-label={ariaLabel ?? label ?? placeholder}
          aria-describedby={describedBy}
          aria-invalid={Boolean(error) || selectionInvalid}
          value={selectedKey}
          onChange={handleSelectionChange}
          inputValue={inputValue}
          onInputChange={(text) => {
            setQueryState({ forValue: selectedValue, text });
            if (selectedValue && text !== (selectedOption?.label ?? "")) {
              nativeInputRef.current?.setCustomValidity(required ? "Choose an option from the list." : "");
              if (!isControlled) setInternalValue("");
              setQueryState({ forValue: "", text });
              onValueChange?.("");
              makeChangeEvent(onChange, "");
            }
          }}
          selectionMode="single"
          isDisabled={disabled}
          isRequired={false}
          isInvalid={Boolean(error)}
          allowsCustomValue={false}
          items={visibleOptions}
        >
          <div className="relative flex min-w-0 items-center">
            {!hasCommittedSelection ? <Search className={`pointer-events-none absolute left-3.5 size-4 ${floor ? "text-white/70" : "text-text-secondary"}`} aria-hidden="true" /> : null}
            <AriaInput
              {...inputProps}
              ref={(node) => {
                nativeInputRef.current = node;
                if (typeof ref === "function") ref(node);
                else if (ref) (ref as React.MutableRefObject<HTMLInputElement | null>).current = node;
                node?.setCustomValidity(required && !hasCommittedSelection ? "Choose an option from the list." : "");
              }}
              id={inputId}
              placeholder={placeholder}
              title={inputValue || placeholder}
              disabled={disabled}
              aria-required={required || undefined}
              aria-label={ariaLabel ?? (!label ? accessibleLabel : undefined)}
              aria-describedby={describedBy}
              aria-invalid={Boolean(error) || selectionInvalid}
              onInvalid={(event) => {
                if (required && !hasCommittedSelection) event.currentTarget.setCustomValidity("Choose an option from the list.");
                inputProps.onInvalid?.(event);
              }}
              onBlur={(event) => {
                setQueryState({ forValue: selectedValue, text: null });
                onBlur?.(event as unknown as FocusEvent<HTMLSelectElement>);
              }}
              className={fieldClass}
            />
            {canClear && !disabled ? (
              <button
                type="button"
                aria-label="Clear selection"
                onPointerDown={(event) => event.preventDefault()}
                onClick={handleClear}
              className={`absolute ${floor ? "right-14" : "right-11"} top-1/2 inline-flex -translate-y-1/2 items-center justify-center rounded-full text-text-secondary hover:bg-background hover:text-text-primary focus-visible:outline-2 focus-visible:outline-primary ${floor ? "min-h-14 min-w-14" : "min-h-11 min-w-11"}`}
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            ) : null}
            <AriaButton
              type="button"
              aria-label="Show options"
              className={`absolute right-0.5 top-1/2 inline-flex -translate-y-1/2 items-center justify-center rounded-lg ${floor ? "min-h-14 min-w-14 text-text-primary" : "min-h-11 min-w-11 text-text-secondary"} focus-visible:outline-2 focus-visible:outline-primary`}
            >
              <ChevronDown className="size-4" aria-hidden="true" />
            </AriaButton>
          </div>
          <AriaPopover
            placement="bottom start"
            offset={4}
            className="z-(--z-menu) w-(--trigger-width) max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-border bg-surface shadow-elevation-2"
          >
            <AriaListBox
              items={visibleOptions}
              aria-label={`${accessibleLabel} options`}
              className="max-h-64 overflow-y-auto overscroll-contain p-1 outline-hidden"
              renderEmptyState={() => <div role="status" aria-live="polite" className={`px-3 py-3 font-body text-text-secondary ${floor ? "text-base" : "text-sm"}`}>{emptyText}</div>}
            >
              {(option: KeyedOption) => (
                <AriaListBoxItem
                  id={option.key}
                  key={option.key}
                  textValue={option.label}
                  isDisabled={option.disabled}
                  className={({ isFocused, isSelected, isDisabled }) => `flex min-h-11 cursor-pointer flex-col justify-center rounded-lg px-3 py-2 font-body text-sm text-text-primary outline-hidden ${floor ? "min-h-14 text-base" : ""} ${isFocused ? "bg-background ring-2 ring-inset ring-primary" : ""} ${isSelected ? "bg-primary/10" : ""} ${isDisabled ? "cursor-not-allowed opacity-50" : ""}`}
                >
                  <span className="truncate">{option.label}</span>
                  {option.description || option.group ? (
                    <span className={`truncate text-text-secondary ${floor ? "text-base" : "text-xs"}`}>{option.description ?? option.group}</span>
                  ) : null}
                </AriaListBoxItem>
              )}
            </AriaListBox>
          </AriaPopover>
        </AriaComboBox>
        {name ? <input type="hidden" name={name} value={formValue} disabled={disabled} form={form} /> : null}
        {error ? <p id={errorId} role="alert" className={`mt-1 flex items-center gap-1 font-body font-semibold ${floor ? "text-base text-red-300" : "text-xs text-error"}`}>{error}</p> : helperText ? <p id={helperId} className={`mt-1 font-body ${floor ? "text-base text-white/70" : "text-xs text-text-secondary"}`}>{helperText}</p> : null}
      </div>
    );
  },
);

SearchableSelect.displayName = "SearchableSelect";
