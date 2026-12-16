"use client";

import { GymFormDialog } from "@/components/gym/gym-form-dialog";
import { Button } from "@/components/ui/button";

export type GymConfirmDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Use danger styling for destructive actions (delete / deactivate). */
  tone?: "default" | "danger";
  confirming?: boolean;
  onConfirm: () => void | Promise<void>;
};

/** In-app confirmation modal — replaces browser `window.confirm`. */
export function GymConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "default",
  confirming = false,
  onConfirm,
}: GymConfirmDialogProps) {
  return (
    <GymFormDialog
      open={open}
      onOpenChange={onOpenChange}
      size="md"
      dismissOnOutsideClick={!confirming}
      title={title}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            disabled={confirming}
            onClick={() => onOpenChange(false)}
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={tone === "danger" ? "destructive" : "default"}
            disabled={confirming}
            onClick={() => void onConfirm()}
          >
            {confirming ? "Please wait…" : confirmLabel}
          </Button>
        </>
      }
    >
      <div
        className={
          tone === "danger"
            ? "rounded-lg border border-destructive/20 bg-destructive/5 px-4 py-3 text-sm text-foreground"
            : "rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm text-foreground"
        }
      >
        {description}
      </div>
    </GymFormDialog>
  );
}
