import { useState } from "react";
import type { Locale } from "@/i18n";
import type { TodoItem } from "@/types/todo";
import { useTodoStore } from "@/stores/todoStore";
import { RowActionIcon } from "./RowActionIcon";
import { TodoCompletionMark, TodoTextEditor } from "./TodoRow";

interface SubTodoRowProps {
  todo: TodoItem;
  locale: Locale;
  /** 1=子项 2=孙项 */
  level: 1 | 2;
  editing: boolean;
  selected: boolean;
  hasChildren: boolean;
  expanded: boolean;
  /** 子树进度（子女数 ≥2 时才有值）：底色填充 + 悬停数值 */
  subProgress?: { done: number; total: number } | null;
  onToggleExpand: () => void;
  onSelect: () => void;
  onEdit: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
  onChangeText: (text: string) => void;
  onEndEdit: () => void;
  onToggleCompleted: () => void;
  onRequestDelete: () => void;
  /** 仅子项（level=1）可再加孙项 */
  onRequestAddChild?: () => void;
}

/** 子/孙待办行：无拖拽，随父项缩进；右键打开设置弹窗 */
export function SubTodoRow(props: SubTodoRowProps) {
  const {
    todo, locale, level, editing, selected, hasChildren, expanded, subProgress,
    onToggleExpand, onSelect, onEdit, onContextMenu, onChangeText, onEndEdit,
    onToggleCompleted, onRequestDelete, onRequestAddChild,
  } = props;
  const zh = locale === "zh-CN";
  const setTodoNote = useTodoStore((s) => s.setTodoNote);
  const [noteOpen, setNoteOpen] = useState(false);

  const indent = level === 1 ? 24 : 44;
  const pct = subProgress && subProgress.total > 0
    ? Math.round((subProgress.done / subProgress.total) * 100)
    : null;

  const bgStyle: React.CSSProperties = pct === null
    ? {}
    : {
        background: `linear-gradient(to right, var(--ln-theme-accent-soft-bg) ${pct}%, transparent ${pct}%)`,
      };

  return (
    <div
      data-tauri-no-drag
      title={subProgress ? `${subProgress.done}/${subProgress.total} · ${pct}%` : undefined}
      className={
        "group relative mx-1.5 mb-1 flex min-h-10 items-center gap-1 rounded-lg border pr-2 sm:pr-3 " +
        (selected ? " bg-[var(--ln-theme-surface-active)]" : " hover:bg-[var(--ln-theme-surface-hover)]")
      }
      style={{ paddingLeft: indent, border: "1px solid var(--ln-theme-border-light)", ...bgStyle }}
      onContextMenu={(e) => {
        e.preventDefault();
        onContextMenu(e);
      }}
    >
      {hasChildren ? (
        <button
          type="button"
          data-tauri-no-drag
          aria-label={expanded ? (zh ? "收起" : "Collapse") : (zh ? "展开" : "Expand")}
          className="shrink-0 rounded p-0.5 transition"
          style={{ color: "var(--ln-theme-text-muted)" }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onToggleExpand();
          }}
        >
          <svg
            className={`h-3 w-3 transition-transform ${expanded ? "rotate-90" : ""}`}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden
          >
            <path d="M9 6l6 6-6 6" />
          </svg>
        </button>
      ) : (
        <span className="w-[1.125rem] shrink-0" aria-hidden />
      )}
      <button
        type="button"
        data-tauri-no-drag
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full outline-none"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onToggleCompleted();
        }}
      >
        <TodoCompletionMark colorId={todo.colorId} completed={todo.completed} />
      </button>
      <button
        type="button"
        data-tauri-no-drag
        className="flex min-w-0 flex-1 items-center py-1 text-left cursor-pointer bg-transparent border-0"
        onClick={onSelect}
        onDoubleClick={onEdit}
      >
        {editing ? (
          <TodoTextEditor text={todo.text} onChange={onChangeText} onEnd={onEndEdit} />
        ) : (
          <span
            className={
              "min-w-0 flex-1 whitespace-pre-wrap text-sm leading-snug" +
              (todo.completed ? " opacity-50 line-through" : "")
            }
            style={{ color: "var(--ln-theme-text)" }}
          >
            {todo.text || (zh ? "（空）" : "(empty)")}
          </span>
        )}
      </button>
      {/* 备注按钮 + 气泡 */}
      <span className="relative">
        <RowActionIcon
          aria-label={zh ? "备注" : "Note"}
          style={{ color: "var(--ln-theme-text-secondary)" }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            setNoteOpen((v) => !v);
          }}
        >
          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M14 3v4a1 1 0 0 0 1 1h4" />
            <path d="M17 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2z" />
            <path d="M9 13h6" />
          </svg>
        </RowActionIcon>
        {noteOpen ? (
          <div
            data-tauri-no-drag
            className="absolute right-1 top-full z-20 mt-1 w-60 rounded-lg border p-2 shadow-xl"
            style={{
              background: "var(--ln-theme-surface)",
              borderColor: "var(--ln-theme-border)",
              color: "var(--ln-theme-text)",
            }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="mb-1 text-xs font-semibold" style={{ color: "var(--ln-theme-text-secondary)" }}>
              {zh ? "备注" : "Note"}
            </div>
            <textarea
              data-tauri-no-drag
              autoFocus
              className="h-20 w-full resize-none rounded border bg-transparent p-1.5 text-sm outline-none focus:ring-1"
              style={{
                borderColor: "var(--ln-theme-border)",
                color: "var(--ln-theme-text)",
              }}
              placeholder={zh ? "添加备注…" : "Add a note…"}
              value={todo.note}
              onChange={(e) => setTodoNote(todo.id, e.target.value)}
            />
          </div>
        ) : null}
      </span>
      {onRequestAddChild ? (
        <RowActionIcon
          aria-label={zh ? "添加子项" : "Add subtask"}
          style={{ color: "var(--ln-theme-text-secondary)" }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onRequestAddChild();
          }}
        >
          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <path d="M12 5v14M5 12h14" />
          </svg>
        </RowActionIcon>
      ) : null}
      <RowActionIcon
        variant="danger"
        aria-label={zh ? "删除子项" : "Delete subtask"}
        style={{ color: "var(--ln-theme-text-secondary)" }}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onRequestDelete();
        }}
      >
        <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
        </svg>
      </RowActionIcon>
    </div>
  );
}
