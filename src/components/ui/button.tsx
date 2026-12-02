"use client";
import * as React from "react";
import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "@/components/app/toast-bus";

const variants = {
  default: "bg-primary text-primary-foreground shadow-sm hover:bg-primary-hover",
  outline: "border border-border bg-card text-foreground hover:bg-accent-bg hover:border-accent",
  ghost: "text-foreground hover:bg-muted",
  destructive: "bg-error text-white hover:opacity-90",
  secondary: "bg-accent-soft text-accent-foreground hover:bg-accent-bg",
  gradient: "bg-gradient-brand text-white shadow-sm hover:opacity-95",
};

export type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: keyof typeof variants;
  size?: "sm" | "md" | "lg";
  /** Toast shown when the surrounding <form> action finished without error (real completion, not optimistic). */
  successText?: string;
};

/**
 * Every button reacts within one frame: hover/active states via CSS, and when it submits a server-action form
 * it immediately shows a spinner, disables itself (no double submits) and announces completion.
 */
export function Button({ className, variant = "default", size = "md", children, disabled, successText, ...p }: ButtonProps) {
  const status = useFormStatus();
  // only the button that submitted the form shows the spinner
  const isSubmitter = status.pending && (p.type === "button" ? false : !p.name || status.data?.get(p.name) === String(p.value ?? ""));
  const wasPending = React.useRef(false);
  React.useEffect(() => {
    if (isSubmitter) wasPending.current = true;
    else if (wasPending.current) { wasPending.current = false; if (successText) toast(successText); }
  }, [isSubmitter, successText]);
  return (
    <button
      aria-busy={isSubmitter || undefined}
      disabled={disabled || (status.pending && p.type !== "button")}
      className={cn(
        "inline-flex select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] font-medium transition-[background-color,border-color,opacity,transform] duration-150 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-55",
        size === "sm" ? "h-8 px-2.5 text-xs" : size === "lg" ? "h-11 px-5 text-sm" : "h-9 px-3.5 text-[13px]",
        variants[variant], className,
      )}
      {...p}
    >
      {isSubmitter && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}
