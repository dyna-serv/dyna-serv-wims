"use client";

import React, { createContext, forwardRef, useContext } from "react";

export type CardSurface = "office" | "floor";

const CardSurfaceContext = createContext<CardSurface>("office");
export type CardPadding = "none" | "sm" | "md" | "lg";

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  surface?: CardSurface;
  padding?: CardPadding;
  hoverable?: boolean;
}

const paddingStyles: Record<CardPadding, string> = {
  none: "p-0",
  sm: "p-4",
  md: "p-6",
  lg: "p-8",
};

export const Card = forwardRef<HTMLDivElement, CardProps>(
  (
    {
      surface = "office",
      padding = "md",
      hoverable = false,
      className = "",
      children,
      onClick,
      onKeyDown,
      ...props
    },
    ref
  ) => {
    const isFloor = surface === "floor";

    const baseStyles = isFloor
      ? "bg-surface border-2 border-text-secondary text-text-primary rounded-2xl shadow-none"
      : "bg-surface border border-border text-text-primary rounded-lg shadow-none";

    const hoverStyles = hoverable
      ? isFloor
        ? "cursor-pointer active:scale-[0.97] motion-reduce:active:scale-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
        : "transition-colors duration-150 hover:border-primary/40 cursor-pointer active:scale-[0.99]"
      : "";

    const floorInteractive = isFloor && Boolean(onClick);
    const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
      onKeyDown?.(event);
      if (event.defaultPrevented || !floorInteractive) return;
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        event.currentTarget.click();
      }
    };

    return (
      <CardSurfaceContext.Provider value={surface}>
        <div
          ref={ref}
          data-surface={isFloor ? "floor" : undefined}
          role={floorInteractive ? "button" : undefined}
          tabIndex={floorInteractive ? 0 : undefined}
          onClick={onClick}
          onKeyDown={floorInteractive ? handleKeyDown : onKeyDown}
          className={`flex min-w-0 flex-col overflow-hidden ${baseStyles} ${paddingStyles[padding]} ${hoverStyles} ${className}`}
          {...props}
        >
          {children}
        </div>
      </CardSurfaceContext.Provider>
    );
  }
);

Card.displayName = "Card";

export interface CardHeaderProps extends React.HTMLAttributes<HTMLDivElement> {
  action?: React.ReactNode;
}

export const CardHeader = forwardRef<HTMLDivElement, CardHeaderProps>(
  ({ className = "", action, children, ...props }, ref) => {
    return (
      <div
        ref={ref}
        className={`flex min-w-0 flex-wrap items-center justify-between gap-3 pb-4 ${className}`}
        {...props}
      >
        <div className="min-w-0 flex-1 wrap-break-word">{children}</div>
        {action && <div className="shrink-0 flex items-center gap-2">{action}</div>}
      </div>
    );
  }
);

CardHeader.displayName = "CardHeader";

export const CardTitle = forwardRef<
  HTMLHeadingElement,
  React.HTMLAttributes<HTMLHeadingElement>
>(({ className = "", children, ...props }, ref) => {
  return (
    <h3
      ref={ref}
      className={`font-heading text-lg font-bold tracking-tight text-inherit ${className}`}
      {...props}
    >
      {children}
    </h3>
  );
});

CardTitle.displayName = "CardTitle";

export const CardDescription = forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className = "", children, ...props }, ref) => {
  const isFloor = useContext(CardSurfaceContext) === "floor";
  return (
    <p
      ref={ref}
      className={`font-body ${isFloor ? "text-body-md text-text-primary" : "text-xs text-text-secondary"} mt-2 ${className}`}
      {...props}
    >
      {children}
    </p>
  );
});

CardDescription.displayName = "CardDescription";

export const CardContent = forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className = "", children, ...props }, ref) => {
  return (
    <div ref={ref} className={`min-w-0 flex-1 text-inherit ${className}`} {...props}>
      {children}
    </div>
  );
});

CardContent.displayName = "CardContent";

export const CardFooter = forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className = "", children, ...props }, ref) => {
  const isFloor = useContext(CardSurfaceContext) === "floor";
  return (
    <div
      ref={ref}
      className={`flex items-center justify-between gap-3 pt-4 mt-auto border-t ${isFloor ? "border-border" : "border-inherit/10"} ${className}`}
      {...props}
    >
      {children}
    </div>
  );
});

CardFooter.displayName = "CardFooter";
