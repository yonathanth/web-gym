"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { IconButton } from "./button";

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);

  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      previous?.focus();
    };
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div aria-hidden onClick={onClose} className="absolute inset-0 animate-[fade-in_0.2s_ease-out] bg-black/40" />
      <div
        ref={panel}
        tabIndex={-1}
        className="relative flex max-h-[calc(100dvh-2rem)] w-full max-w-md animate-[pop-in_0.2s_ease-out] flex-col overflow-hidden rounded-3xl bg-surface shadow-pop outline-none"
      >
        <div className="flex items-start justify-between gap-3 px-6 pt-6">
          <div>
            <h2 id={titleId} className="text-xl leading-tight font-bold tracking-tight">
              {title}
            </h2>
            {description && <p className="mt-1 text-[15px] text-hint">{description}</p>}
          </div>
          <IconButton label="Close" onClick={onClose} className="-mt-1 -mr-2">
            <X />
          </IconButton>
        </div>
        {children && <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-4 pb-2">{children}</div>}
        {footer && <div className="flex justify-end gap-2 px-6 pt-4 pb-6">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
