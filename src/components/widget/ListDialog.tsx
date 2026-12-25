import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type SubmitEvent } from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { useWindowBlur } from "@/hooks/useWindowBlur";
import { t, type Locale } from "@/i18n";
import { db, flushTodoWrites } from "@/lib/db";
import { DEFAULT_LIST_ID, type TodoListInfo } from "@/lib/lists";

export type ListAction = "create" | "delete-any" | "delete-transfer" | "move";

interface ListDialogProps {
  action: ListAction;
  locale: Locale;
  list: TodoListInfo;
  lists: TodoListInfo[];
  todoId: string | null;
  initialSourceId?: string;
  onClose: () => void;
}

const dialogTitles = {
  create: "newList",
  "delete-any": "deleteList",
  "delete-transfer": "deleteList",
  move: "moveToList",
} as const;

interface SelectOption {
  value: string;
  label: string;
}

function ListSelect({
  value,
  options,
  placeholder,
  disabled = false,
  autoFocus = false,
  onChange,
}: {
  value: string;
  options: SelectOption[];
  placeholder: string;
  disabled?: boolean;
  autoFocus?: boolean;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [popStyle, setPopStyle] = useState<CSSProperties>({});
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useWindowBlur(() => setOpen(false), open);

  const updatePopStyle = useCallback(() => {
    const button = buttonRef.current;
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const maxHeight = 208;
    const below = window.innerHeight - rect.bottom;
    if (below < 120 && rect.top > below) {
      setPopStyle({
        position: "fixed",
        left: rect.left,
        bottom: window.innerHeight - rect.top + 2,
        width: rect.width,
        maxHeight: Math.max(96, Math.min(maxHeight, rect.top - 12)),
        zIndex: 180,
      });
    } else {
      setPopStyle({
        position: "fixed",
        top: rect.bottom + 2,
        left: rect.left,
        width: rect.width,
        maxHeight: Math.max(96, Math.min(maxHeight, below - 12)),
        zIndex: 180,
      });
    }
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePopStyle();
    const onOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (buttonRef.current?.contains(target) || listRef.current?.contains(target)) return;
      setOpen(false);
    };
    const timer = window.setTimeout(() => {
      document.addEventListener("mousedown", onOutside);
      window.addEventListener("resize", updatePopStyle);
      window.addEventListener("scroll", updatePopStyle, true);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("mousedown", onOutside);
      window.removeEventListener("resize", updatePopStyle);
      window.removeEventListener("scroll", updatePopStyle, true);
    };
  }, [open, updatePopStyle]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  const selected = options.find((option) => option.value === value);

  return (
    <div className="relative mt-1">
      <button
        ref={buttonRef}
        type="button"
        autoFocus={autoFocus}
        disabled={disabled || options.length === 0}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) {
            event.stopPropagation();
            setOpen(false);
          }
        }}
        className="flex w-full items-center justify-between gap-2 rounded border border-[var(--ln-theme-border)] bg-[var(--ln-theme-surface)] px-2 py-1.5 text-left text-sm text-[var(--ln-theme-text)] transition-colors hover:border-[var(--ln-theme-text-muted)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ln-theme-accent)] disabled:cursor-not-allowed disabled:opacity-60"
      >
        <span className={selected ? "truncate" : "truncate text-[var(--ln-theme-text-muted)]"}>
          {selected?.label ?? placeholder}
        </span>
        <svg
          className={`h-3 w-3 shrink-0 text-[var(--ln-theme-text-muted)] transition-transform ${open ? "rotate-180" : ""}`}
          viewBox="0 0 12 12"
          fill="none"
          aria-hidden="true"
        >
          <path d="M3 4.5 6 7.5 9 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open && options.length > 0
        ? createPortal(
          <div
            ref={listRef}
            role="listbox"
            style={popStyle}
            className="overflow-y-auto rounded-lg border border-[var(--ln-theme-border)] bg-[var(--ln-theme-surface)] p-1 shadow-xl"
          >
            {options.map((option) => (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={option.value === value}
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
                className={`w-full rounded px-2 py-1.5 text-left text-sm transition-colors ${
                  option.value === value
                    ? "bg-[var(--ln-theme-accent-soft-bg)] text-[var(--ln-theme-accent)]"
                    : "text-[var(--ln-theme-text)] hover:bg-[var(--ln-theme-surface-hover)]"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>,
          document.body,
        )
        : null}
    </div>
  );
}

export function ListDialog({ action, locale, list, lists, todoId, initialSourceId, onClose }: ListDialogProps) {
  const [name, setName] = useState("");
  const [sourceId, setSourceId] = useState(initialSourceId ?? "");
  const [targetId, setTargetId] = useState("");
  const [listContents, setListContents] = useState<{ id: string; hasTodos: boolean } | null>(null);
  const [reloadCount, setReloadCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const deleting = action === "delete-any" || action === "delete-transfer";
  const deletableLists = lists.filter((item) => item.id !== DEFAULT_LIST_ID);
  const selectedSource = deleting ? lists.find((item) => item.id === sourceId) : undefined;
  const selectedSourceId = selectedSource?.id;
  const hasTodos = action === "delete-transfer"
    ? true
    : listContents?.id === selectedSourceId ? listContents?.hasTodos : undefined;
  const needsTarget = action === "move" || action === "delete-transfer" || (deleting && hasTodos === true);
  const destinations = lists.filter((item) => item.id !== (deleting ? sourceId : list.id));
  const needsName = action === "create";
  const canSubmit = !busy
    && (!deleting || (selectedSourceId !== undefined && hasTodos !== undefined))
    && (!needsTarget || destinations.some((item) => item.id === targetId))
    && (!needsName || !!name.trim());
  const title = t(locale, dialogTitles[action]);

  useEffect(() => {
    if (!selectedSourceId) return;
    let disposed = false;
    void flushTodoWrites().then(() => db.select<Array<{ hasTodos: number }>>(
      "SELECT EXISTS(SELECT 1 FROM todos WHERE list_id=$1) AS hasTodos",
      [selectedSourceId],
    )).then(([row]) => {
      if (!disposed) setListContents({ id: selectedSourceId, hasTodos: !!row.hasTodos });
    }).catch((e) => {
      if (!disposed) setError(String(e));
    });
    return () => { disposed = true; };
  }, [selectedSourceId, reloadCount]);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError("");
    try {
      await flushTodoWrites();
      switch (action) {
        case "create":
          await invoke("create_todo_list", { name: name.trim() });
          break;
        case "delete-any":
        case "delete-transfer":
          await invoke("delete_todo_list", { sourceId, targetId: needsTarget ? targetId : null });
          break;
        case "move":
          await invoke("move_todo", { todoId, targetId });
          break;
      }
      onClose();
    } catch (e) {
      setError(String(e));
      if (deleting) {
        setListContents(null);
        setReloadCount((count) => count + 1);
      }
    } finally {
      setBusy(false);
    }
  }

  const field = "mt-1 w-full rounded border border-[var(--ln-theme-border)] bg-[var(--ln-theme-surface)] px-2 py-1.5 text-sm text-[var(--ln-theme-text)]";
  const secondaryButton = "rounded bg-[var(--ln-theme-surface-hover)] px-3 py-1.5 text-sm text-[var(--ln-theme-text)] hover:bg-[var(--ln-theme-surface-active)]";

  return (
    <div className="fixed inset-0 z-[170] flex items-center justify-center bg-black/40" onClick={busy ? undefined : onClose}>
      <form
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="mx-4 max-h-[calc(100%-16px)] w-full max-w-xs overflow-y-auto rounded-xl bg-[var(--ln-theme-surface)] p-4 text-[var(--ln-theme-text)] shadow-xl"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => { if (event.key === "Escape" && !busy) onClose(); }}
        onSubmit={submit}
      >
        <h2 className="mb-3 text-sm font-semibold">{title}</h2>
        {needsName ? (
          <label className="block text-xs text-[var(--ln-theme-text-secondary)]">
            {t(locale, "listName")}
            <input className={field} autoFocus required value={name} onChange={(event) => setName(event.target.value)} />
          </label>
        ) : null}
        {action === "delete-transfer" && selectedSource ? (
          <p className="mb-3 text-xs text-[var(--ln-theme-text-secondary)]">{selectedSource.name || t(locale, "appName")}</p>
        ) : null}
        {action === "delete-any" ? (
          <div className="mb-3">
            <span className="block text-xs text-[var(--ln-theme-text-secondary)]">{t(locale, "listToDelete")}</span>
            <ListSelect
              autoFocus
              value={sourceId}
              options={deletableLists.map((item) => ({
                value: item.id,
                label: item.name || t(locale, "appName"),
              }))}
              placeholder={t(locale, "selectList")}
              disabled={busy}
              onChange={(id) => {
                setSourceId(id);
                setTargetId("");
                setListContents(null);
                setError("");
              }}
            />
          </div>
        ) : null}
        {deleting && hasTodos !== undefined ? (
          <p className="mb-2 text-sm text-[var(--ln-theme-text-secondary)]">{t(locale, hasTodos ? "deleteListWithTodos" : "deleteEmptyList")}</p>
        ) : null}
        {needsTarget ? (
          <div>
            <span className="block text-xs text-[var(--ln-theme-text-secondary)]">{t(locale, "destinationList")}</span>
            <ListSelect
              autoFocus={action !== "delete-any"}
              value={targetId}
              options={destinations.map((destination) => ({
                value: destination.id,
                label: destination.name || t(locale, "appName"),
              }))}
              placeholder={t(locale, "selectList")}
              disabled={busy}
              onChange={setTargetId}
            />
          </div>
        ) : null}
        {error ? <p className="mt-2 text-sm text-red-700" role="alert">{error}</p> : null}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className={secondaryButton} disabled={busy} onClick={onClose}>
            {t(locale, "cancel")}
          </button>
          <button
            type="submit"
            className="rounded bg-[var(--ln-theme-accent)] px-3 py-1.5 text-sm text-[var(--ln-theme-accent-contrast)] hover:bg-[var(--ln-theme-accent-hover)] disabled:opacity-50"
            disabled={!canSubmit}
          >
            {t(locale, deleting ? "deleteList" : "confirm")}
          </button>
        </div>
      </form>
    </div>
  );
}
