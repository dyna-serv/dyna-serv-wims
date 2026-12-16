"use client";

import { useState, type Ref } from "react";

type PasswordFieldProps = {
  id: string;
  label: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: "current-password" | "new-password";
  required?: boolean;
  disabled?: boolean;
  describedBy?: string;
  error?: string;
  testId?: string;
  inputRef?: Ref<HTMLInputElement>;
  size?: "default" | "large";
};

export function PasswordField({
  id,
  label,
  name,
  value,
  onChange,
  autoComplete,
  required = true,
  disabled = false,
  describedBy,
  error,
  testId,
  inputRef,
  size = "default",
}: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className={`font-label font-semibold text-text-primary ${size === "large" ? "text-[clamp(18px,1.7vh,24px)]" : "text-sm"}`}>
        {label}{required ? <span aria-hidden="true"> *</span> : null}
      </label>
      <div className="relative">
        <input
          ref={inputRef}
          id={id}
          name={name}
          data-testid={testId}
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          required={required}
          disabled={disabled}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={[describedBy, error ? `${id}-error` : undefined].filter(Boolean).join(" ") || undefined}
          className={`${size === "large" ? "h-[clamp(64px,6.4vh,96px)] rounded-xl text-[clamp(18px,1.8vh,24px)]" : "h-12 rounded-lg text-base"} w-full border border-border bg-surface-white px-3.5 pr-14 font-body text-on-surface outline-hidden transition focus:border-primary focus-visible:ring-2 focus-visible:ring-primary/30 disabled:cursor-not-allowed disabled:opacity-60`}
        />
        <button
          type="button"
          aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          aria-pressed={visible}
          onClick={() => setVisible((current) => !current)}
          disabled={disabled}
          className={`absolute inset-y-0 right-0 inline-flex min-h-11 min-w-11 items-center justify-center text-text-secondary transition hover:text-brand-navy focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary disabled:opacity-50 ${size === "large" ? "rounded-r-xl" : "rounded-r-lg"}`}
        >
          {visible ? <EyeOffIcon /> : <EyeIcon />}
        </button>
      </div>
      {error ? <p id={`${id}-error`} className={`font-body text-error ${size === "large" ? "text-base" : "text-sm"}`}>{error}</p> : null}
    </div>
  );
}

function EyeIcon() {
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 12s3.4-6 9.5-6 9.5 6 9.5 6-3.4 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.5"/></svg>;
}

function EyeOffIcon() {
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m3 3 18 18M10.6 6.2A10.7 10.7 0 0 1 12 6c6.1 0 9.5 6 9.5 6a15 15 0 0 1-3 3.6M6.2 6.4C3.8 8 2.5 12 2.5 12s3.4 6 9.5 6c1.4 0 2.7-.3 3.8-.8"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>;
}
