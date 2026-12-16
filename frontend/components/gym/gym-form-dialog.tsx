"use client";

import * as React from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

type GymFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: "md" | "lg" | "xl";
  /** When false, clicking the backdrop does not close the dialog. */
  dismissOnOutsideClick?: boolean;
  className?: string;
};

/** Centered modal for create / edit / view forms. */
export function GymFormDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  size = "md",
  dismissOnOutsideClick = true,
  className,
}: GymFormDialogProps) {
  const maxWidth =
    size === "xl"
      ? "sm:max-w-3xl"
      : size === "lg"
        ? "sm:max-w-2xl"
        : "sm:max-w-md";
  // Leave room for OS taskbar / browser chrome; body scrolls, footer stays pinned.
  const maxHeight =
    size === "xl"
      ? "max-h-[min(92vh,calc(100dvh-1.5rem))]"
      : size === "lg"
        ? "max-h-[min(90vh,calc(100dvh-1.5rem))]"
        : "max-h-[min(88vh,calc(100dvh-1.5rem))]";

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      disablePointerDismissal={!dismissOnOutsideClick}
    >
      <DialogContent
        showCloseButton
        className={cn(
          "!flex h-auto max-h-[min(92vh,calc(100dvh-1.5rem))] flex-col gap-0 overflow-hidden p-0 shadow-lg ring-1 ring-foreground/10",
          maxHeight,
          maxWidth,
          className
        )}
      >
        <DialogHeader className="shrink-0 space-y-1 border-b border-border bg-muted/20 px-5 py-4 text-left">
          <DialogTitle className="text-lg font-semibold">{title}</DialogTitle>
          {description ? (
            <DialogDescription className="text-sm text-muted-foreground">
              {description}
            </DialogDescription>
          ) : null}
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
          {children}
        </div>
        {footer ? (
          <DialogFooter className="mx-0 mb-0 mt-0 shrink-0 border-t border-border bg-background px-5 py-3 sm:py-4">
            <div className="flex w-full flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              {footer}
            </div>
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}