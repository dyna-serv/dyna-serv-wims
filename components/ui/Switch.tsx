import React, { forwardRef } from "react";
import styles from "./Switch.module.css";

export interface SwitchProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> {
  label?: React.ReactNode;
  description?: string;
  sizeVariant?: "sm" | "md";
  /** Place the track after the text, at the end of a full-width row. */
  align?: "start" | "end";
}

export const Switch = forwardRef<HTMLInputElement, SwitchProps>(
  (
    {
      label,
      description,
      sizeVariant = "md",
      align = "start",
      className = "",
      id,
      checked,
      disabled,
      "aria-label": ariaLabel,
      "aria-labelledby": labelledBy,
      "aria-describedby": describedBy,
      ...props
    },
    ref
  ) => {
    const generatedId = React.useId();
    const switchId = id || generatedId;
    const labelId = `${switchId}-label`;
    const descriptionId = `${switchId}-description`;

    return (
      <label
        htmlFor={switchId}
        className={`inline-flex ${styles.row} ${align === "end" ? styles.end : ""} ${className}`}
      >
        {(label || description) && (
          <span className={styles.copy}>
            {label && <span id={labelId} className="font-body text-body-md font-semibold text-text-primary leading-tight">{label}</span>}
            {description && <span id={descriptionId} className="font-body text-body-sm font-normal text-text-secondary mt-0.5">{description}</span>}
          </span>
        )}
        <span className={`${styles.control} ${sizeVariant === "sm" ? styles.small : ""}`}>
          <input
            type="checkbox"
            role="switch"
            id={switchId}
            ref={ref}
            checked={checked}
            disabled={disabled}
            aria-label={ariaLabel}
            aria-labelledby={labelledBy || (!ariaLabel && label ? labelId : undefined)}
            aria-describedby={[describedBy, description ? descriptionId : undefined].filter(Boolean).join(" ") || undefined}
            className={styles.input}
            {...props}
          />
          <span className={styles.track} aria-hidden="true" />
        </span>
      </label>
    );
  }
);

Switch.displayName = "Switch";
