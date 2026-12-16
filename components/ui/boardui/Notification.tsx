"use client";

/**
 * BoardUI — notification card and the region it stacks in.
 *
 * Source: https://www.boardui.com/r/notification.json (file
 *         `components/base/notification/notification.tsx`)
 * Fetched: 2026-12-12 with plain `curl`; the BoardUI CLI was not run.
 * Registry schema: the BoardUI registry publishes no version field — its items
 *         declare `$schema: https://ui.shadcn.com/schema/registry-item.json`
 *         under registry `boardui` (https://www.boardui.com/r/registry.json).
 *         The copy is pinned by the fetch date instead (decision C5).
 * Licence: free registry path only (amendment decision C4 — the component
 *         licence text is still not recorded).
 * Owner:  jaime.t.quidit.jr — BoardUI adoption slice 9.
 *
 * Deviations from the fetched source, all deliberate:
 *
 *   - **No `motion`.** The source animates with `motion@^12` (`AnimatePresence`,
 *     `motion.div`, a layout spring). That is a new runtime dependency for
 *     enter/exit motion we can get from a CSS transition, so the card animates
 *     with `data-state` classes instead. Same call slice 7 made in keeping our
 *     native `<input>` rather than pulling in react-aria's `TextField`.
 *   - **No `@remixicon/react`, `avatar`, `button` or `close-button` registry
 *     items.** This app's icon set is `components/ui/icons`; the avatar variant
 *     is dropped because nothing in WIMS raises a toast about a person.
 *   - §3/§10. Every blur in the source — the enter/exit `blur(4px)` and the
 *     exit `blur(3px)` — is dropped. The guide retires glass outright.
 *   - §3. The close control is a `44×44px` square target
 *     (`--spacing-office-control`), not the source's `xs` close button. The two
 *     hand-rolled toasts this replaces were dismissed by an 11px underlined
 *     text link.
 *   - §13. The source's 14px `text-body-medium` / `text-body-regular` become
 *     `text-body-md` (16px). 14px clears the office minimum, but a toast is
 *     read in passing, next to whatever the user was already doing.
 *
 * **Toasts are office-only** (Product Owner, 2026-12-12). A floor screen
 * confirms work inline, on the screen that did it: a transient overlay that
 * counts itself down is the wrong carrier for something a warehouseman on a
 * handheld must act on, and they may be holding a carton when it leaves.
 * Nothing under `components/floor/` may raise one, and the guard is a source
 * scan in `components/ui/boardui/__tests__/Toast.test.tsx`.
 *   - §12/§13. Every transition carries a `motion-reduce:` stand-down; this
 *     repo has no global prefers-reduced-motion rule.
 *   - BoardUI's own colour token names (`background-primary-default`,
 *     `border-button-default`, `shadow-dropdown`, `notification-*-background`)
 *     are replaced by this app's existing tokens, matching what
 *     `components/ui/Alert.tsx` already paints for each status. Same reasoning
 *     as slice 3's `menu-styles.ts`: a third name for a value we already have
 *     two names for would hide what a call site paints.
 *   - The region's `z-100` becomes `z-(--z-toast)`, the top rung of the slice 9
 *     stacking ladder (see `app/globals.css`, "BoardUI slice 9").
 */

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type HTMLAttributes,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { AlertCircle, CheckCircle2, Info, X } from "@/components/ui/icons";
import { cx } from "@/lib/ui/cx";

export type NotificationStatus = "neutral" | "information" | "success" | "error";

export type NotificationPosition =
  | "top-center"
  | "top-end"
  | "bottom-center"
  | "bottom-end";

export type NotificationAction = {
  label: ReactNode;
  onClick?: () => void;
};

/** How long the exit transition runs, in milliseconds. Keep in step with the
 *  `duration-200` on the card below: the card is removed when this elapses. */
export const NOTIFICATION_EXIT_MS = 200;

export interface NotificationProps
  extends Omit<HTMLAttributes<HTMLDivElement>, "title"> {
  title: ReactNode;
  description?: ReactNode;
  status?: NotificationStatus;
  /** Small buttons under the message. Pressing one also dismisses the toast. */
  actions?: NotificationAction[];
  dismissible?: boolean;
  closeLabel?: string;
  /** Called once the card has left the screen. */
  onDismiss?: () => void;
  /** Dismiss after this many milliseconds. Omitted, the card stays until it is
   *  closed — which is what a card carrying an action always does. */
  autoDismissDuration?: number;
  /** Hold the countdown, e.g. while the pointer or focus is in the stack. */
  paused?: boolean;
  /** Dismiss from outside: plays the exit transition, then calls `onDismiss`. */
  dismissed?: boolean;
}

const STATUS_ICON = {
  neutral: Info,
  information: Info,
  success: CheckCircle2,
  error: AlertCircle,
} as const;

/** Solid tints only — §10 retires translucent surfaces. These are the same
 *  pairs `components/ui/Alert.tsx` already paints per status. */
const STATUS_VISUAL: Record<NotificationStatus, string> = {
  neutral: "bg-background text-text-secondary",
  information: "bg-accent-indigo-50 text-primary",
  success: "bg-emerald-50 text-success",
  error: "bg-red-50 text-error",
};

const VIEWPORT_POSITION: Record<NotificationPosition, string> = {
  "top-center": "top-4 left-1/2 -translate-x-1/2 items-center sm:top-6",
  "top-end": "top-4 end-4 items-end sm:top-6 sm:end-6",
  "bottom-center": "bottom-4 left-1/2 -translate-x-1/2 items-center sm:bottom-6",
  "bottom-end": "end-4 bottom-4 items-end sm:end-6 sm:bottom-6",
};

export function Notification({
  title,
  description,
  status = "neutral",
  actions,
  dismissible = true,
  closeLabel = "Dismiss notification",
  onDismiss,
  autoDismissDuration,
  paused = false,
  dismissed: dismissedProp = false,
  className,
  role,
  ...props
}: NotificationProps) {
  const [leaving, setLeaving] = useState(false);
  const [entered, setEntered] = useState(false);
  const leavingRef = useRef(false);
  const Icon = STATUS_ICON[status];
  const timed = Boolean(autoDismissDuration && autoDismissDuration > 0);

  const startLeaving = () => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    setLeaving(true);
  };

  useEffect(() => {
    if (dismissedProp) startLeaving();
    // `startLeaving` is stable in effect: it only reads and sets local state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dismissedProp]);

  // Enter on the frame after mount, so the transition has a `from` state.
  useEffect(() => {
    const frame = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  // The card is removed once its exit transition has run. A timer, not
  // `transitionend`: a card dismissed under `prefers-reduced-motion` fires no
  // transition at all and would otherwise never leave.
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => onDismiss?.(), NOTIFICATION_EXIT_MS);
    return () => window.clearTimeout(timer);
    // `onDismiss` identity is not a reason to restart the exit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving]);

  // The countdown bar runs as one Web Animation so `paused` holds the bar and
  // the timer together, and the timer resumes with the time that was left.
  const barRef = useRef<HTMLSpanElement>(null);
  const bar = useRef<Animation | null>(null);
  const remaining = useRef(autoDismissDuration ?? 0);

  useEffect(() => {
    const element = barRef.current;
    if (!timed || !element || typeof element.animate !== "function") return;
    bar.current = element.animate(
      [{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }],
      { duration: autoDismissDuration, easing: "linear", fill: "forwards" },
    );
    return () => bar.current?.cancel();
  }, [timed, autoDismissDuration]);

  useEffect(() => {
    if (!timed || leaving) return;
    if (paused) {
      bar.current?.pause();
      return;
    }
    bar.current?.play();
    const startedAt = Date.now();
    const timer = window.setTimeout(startLeaving, remaining.current);
    return () => {
      window.clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (Date.now() - startedAt));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timed, paused, leaving]);

  const open = entered && !leaving;

  return (
    <div
      role={role ?? (status === "error" ? "alert" : "status")}
      data-status={status}
      data-auto-dismiss={timed ? "true" : "false"}
      data-state={leaving ? "exiting" : entered ? "open" : "entering"}
      className={cx(
        "pointer-events-auto relative flex w-full items-start gap-3 overflow-hidden",
        "rounded-xl border border-border bg-surface p-4 pe-2 shadow-elevation-1",
        "transition duration-200 ease-out motion-reduce:transition-none",
        open ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0",
        "motion-reduce:translate-y-0 motion-reduce:opacity-100",
        className,
      )}
      {...props}
    >
      <span
        className={cx(
          "flex size-10 shrink-0 items-center justify-center rounded-full",
          STATUS_VISUAL[status],
        )}
      >
        <Icon className="size-5" aria-hidden="true" />
      </span>

      <div className="flex min-w-0 flex-1 flex-col gap-1 py-1.5">
        <p className="font-body text-body-md font-semibold text-text-primary">{title}</p>
        {description ? (
          <p className="font-body text-body-md text-text-secondary">{description}</p>
        ) : null}

        {actions?.length ? (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {actions.map((action, index) => (
              <button
                key={index}
                type="button"
                onClick={action.onClick}
                className={cx(
                  "inline-flex min-h-office-control items-center rounded-md px-3",
                  "font-label text-body-md font-bold text-primary underline",
                  "outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
                  "active:opacity-80 motion-reduce:active:opacity-100",
                )}
              >
                {action.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {dismissible ? (
        <button
          type="button"
          aria-label={closeLabel}
          onClick={startLeaving}
          className={cx(
            // §3: the office touch target, 44px. Toasts are office-only
            // (Product Owner, 2026-12-12), so the 56px floor target does not
            // apply — but the control is still a square target, not the 11px
            // underlined "Dismiss" text link the hand-rolled toasts used.
            "flex min-h-office-control min-w-office-control shrink-0 items-center justify-center",
            "rounded-lg text-text-secondary",
            "outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset",
            "active:bg-background motion-reduce:transition-none",
          )}
        >
          <X className="size-5" aria-hidden="true" />
        </button>
      ) : null}

      {timed ? (
        <span
          ref={barRef}
          aria-hidden="true"
          data-testid="notification-countdown"
          className="absolute inset-x-0 bottom-0 h-[3px] origin-left bg-primary"
        />
      ) : null}
    </div>
  );
}

export interface NotificationViewportProps
  extends Omit<HTMLAttributes<HTMLDivElement>, "children"> {
  children?: ReactNode;
  position?: NotificationPosition;
}

const subscribeToHydration = () => () => {};

/**
 * The region the stack lives in. Portalled to `document.body` so no ancestor's
 * `overflow` or `transform` can clip or re-root a toast, and so the region's
 * place in the stacking order is the one the ladder gives it.
 */
export function NotificationViewport({
  children,
  position = "bottom-end",
  className,
  "aria-label": ariaLabel = "Notifications",
  ...props
}: NotificationViewportProps) {
  const mounted = useSyncExternalStore(
    subscribeToHydration,
    () => true,
    () => false,
  );

  if (!mounted || typeof document === "undefined") return null;

  return createPortal(
    <div
      role="region"
      aria-label={ariaLabel}
      className={cx(
        "pointer-events-none fixed z-(--z-toast) flex w-[min(400px,calc(100vw-2*var(--spacing-floor-padding)))] flex-col gap-3",
        VIEWPORT_POSITION[position],
        className,
      )}
      {...props}
    >
      {children}
    </div>,
    document.body,
  );
}
