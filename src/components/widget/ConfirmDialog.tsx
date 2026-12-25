import { useEffect } from "react";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  // ESC = 取消本次操作（二级菜单一致性：只取消，不触发外层收球）
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onCancel();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      data-ln-secondary
      className="fixed inset-0 z-[160] flex items-center justify-center bg-black/40"
      onClick={onCancel}
    >
      <div
        className="mx-4 w-full max-w-xs rounded-xl border border-[var(--ln-theme-border)] bg-[var(--ln-theme-surface)] p-4 shadow-xl backdrop-blur"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-sm font-semibold text-[var(--ln-theme-text)]">{title}</h3>
        <p className="mt-1.5 text-sm text-[var(--ln-theme-text-secondary)]">{message}</p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            className="rounded-lg bg-[var(--ln-theme-surface-hover)] px-3 py-1.5 text-sm text-[var(--ln-theme-text-secondary)] hover:bg-[var(--ln-theme-surface-active)]"
            onClick={onCancel}
          >
            {cancelLabel ?? "取消"}
          </button>
          <button
            type="button"
            className="rounded-lg bg-[var(--ln-theme-accent)] px-3 py-1.5 text-sm text-[var(--ln-theme-accent-contrast)] hover:bg-[var(--ln-theme-accent-hover)]"
            onClick={onConfirm}
          >
            {confirmLabel ?? "确定"}
          </button>
        </div>
      </div>
    </div>
  );
}
