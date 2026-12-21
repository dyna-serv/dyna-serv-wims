"use client";

import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";

type Props = {
  children: ReactNode;
  pendingLabel: string;
  className: string;
  disabled?: boolean;
  name?: string;
  value?: string;
};

export function ReceivingSubmitButton({ children, pendingLabel, disabled = false, ...props }: Props) {
  const { pending } = useFormStatus();
  return <button type="submit" {...props} disabled={disabled || pending} aria-disabled={disabled || pending} aria-busy={pending || undefined}>{pending ? pendingLabel : children}</button>;
}