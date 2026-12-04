"use client";

import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";
import { cn } from "@/shared/lib/cn";

interface FormSubmitButtonProps {
  children: ReactNode;
  pendingLabel?: string;
  className?: string;
  title?: string;
}

export function FormSubmitButton({
  children,
  pendingLabel,
  className,
  title,
}: FormSubmitButtonProps) {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      disabled={pending}
      title={title}
      className={cn(
        "transition-all duration-150 active:scale-[0.98] disabled:active:scale-100",
        className
      )}
    >
      {pending ? (
        <>
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          {pendingLabel ? <span>{pendingLabel}</span> : null}
        </>
      ) : (
        children
      )}
    </button>
  );
}
