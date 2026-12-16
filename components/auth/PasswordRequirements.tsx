type PasswordRules = { minLength: number; requireSpecialChars: boolean };

export function PasswordRequirements({
  rules,
  password,
  checked = false,
}: {
  rules: PasswordRules | null;
  password: string;
  checked?: boolean;
}) {
  if (!rules) {
    return <p className="font-body text-sm text-text-secondary">{checked ? "Your password will be checked against your organization’s current security requirements when saved." : "Checking your organization’s password requirements…"}</p>;
  }

  const requirements = [
    { label: `At least ${rules.minLength} characters`, met: password.length >= rules.minLength },
    ...(rules.requireSpecialChars ? [{ label: "At least one special character", met: /[\W_]/.test(password) }] : []),
  ];

  return (
    <div>
      <p className="font-body text-sm text-text-secondary">Password requirements</p>
      <ul className="mt-1 space-y-1 font-body text-sm text-text-secondary">
        {requirements.map((requirement) => (
          <li key={requirement.label} className="flex items-start gap-2">
            <span aria-hidden="true" className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center">
              {requirement.met
                ? <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-status-success-strong"><path d="m3.5 8.3 2.7 2.6 6.3-6" /></svg>
                : <span className="h-2 w-2 rounded-full border border-text-secondary" />}
            </span>
            <span>{requirement.label}{password ? requirement.met ? " — met" : " — not met" : ""}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
