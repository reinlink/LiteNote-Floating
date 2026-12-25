import { useMemo, useState, type ReactNode } from "react";
import {
  SortableContext,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import type { Locale } from "@/i18n";
import { t } from "@/i18n";
import { useSettingsStore } from "@/stores/settingsStore";
import { bucketCompletedByWeek, sortTodos, bucketCompletedByTime, effectiveCompletedTime } from "@/lib/todoSort";
import { FOCUS_MAX_LIST_HEIGHT } from "@/lib/focusWindowSize";
import type { TodoItem, TodoColorId } from "@/types/todo";
import { useTodoStore } from "@/stores/todoStore";
import { todoDefaultColor } from "@/lib/todoImportanceColors";
import { TodoRow, TodoTextEditor } from "./TodoRow";
import { SubTodoRow } from "./SubTodoRow";

const emptyCenter =
  "flex min-h-0 flex-1 flex-col items-center justify-center px-4 py-6 text-center text-sm";
const emptyStyle = { color: "var(--ln-theme-text-secondary)" } as React.CSSProperties;

interface TodoListProps {
  locale: Locale;
  todos: TodoItem[];
  draft?: {
    text: string;
    readOnly: boolean;
    onChange: (text: string) => void;
    onEnd: () => void;
  };
  selectedId: string | null;
  editingId: string | null;
  emptyHint: string;
  /** 专注模式：仅未完成、只读列表 */
  focusMode?: boolean;
  autoSortByPriority: boolean;
  /** 视图筛选：进行中 / 已完成（由 WidgetShell 的 Segment 控制） */
  todoView?: "active" | "completed";
  /** 周日历选中日期（null 表示不筛选）；已完成视图按 completedTime 落在当天叠加过滤 */
  selectedDate?: number | null;
  onSelect: (id: string) => void;
  /** 双击进入编辑（专注模式可不传） */
  onEdit?: (id: string) => void;
  /** 层级展开状态 */
  expandedIds?: Record<string, boolean>;
  onToggleExpand?: (id: string) => void;
  /** 点击列表空白处：取消选中 */
  onClearSelection?: () => void;
  onContextMenu: (e: React.MouseEvent, id: string) => void;
  onChangeText: (id: string, text: string) => void;
  onEndEdit: () => void;
  onToggleCompleted: (id: string) => void;
  /** hover 删除图标点击后请求删除（需二次确认） */
  onRequestDelete: (id: string) => void;
  /** 当前打开「备注与进度」气泡的待办 id（null 表示无） */
  openNoteForId?: string | null;
  /** 传入待办 id 打开气泡，传入 null 关闭 */
  onOpenNote?: (id: string | null) => void;
}

export function TodoList({
  locale,
  todos,
  draft,
  selectedId,
  editingId,
  emptyHint,
  focusMode = false,
  autoSortByPriority,
  todoView = "active",
  selectedDate = null,
  onSelect,
  onEdit,
  expandedIds = {},
  onToggleExpand,
  onClearSelection,
  onContextMenu,
  onChangeText,
  onEndEdit,
  onToggleCompleted,
  onRequestDelete,
  openNoteForId = null,
  onOpenNote,
}: TodoListProps) {
  const weekly = useSettingsStore((s) => s.groupCompletedByWeek);
  const { activeSorted, hasCompleted, activeIds, completedBuckets } = useMemo(() => {
    // 层级视图：仅顶层项参与排序/分桶，子孙项跟随父项嵌套展示
    const active = todos.filter((x) => !x.completed && !x.parentId);
    let done = todos.filter((x) => x.completed && !x.parentId);
    // 叠加周日历选中日期：已完成视图按完成时间落在当天过滤
    if (selectedDate !== null) {
      const start = new Date(selectedDate);
      start.setHours(0, 0, 0, 0);
      const dayStart = start.getTime();
      const nextDay = start.setDate(start.getDate() + 1);
      done = done.filter((x) => {
        const time = effectiveCompletedTime(x);
        return time >= dayStart && time < nextDay;
      });
    }
    const activeSorted = sortTodos(active, autoSortByPriority);
    return {
      activeSorted,
      hasCompleted: done.length > 0,
      activeIds: activeSorted.map((x) => x.id),
      completedBuckets: weekly ? bucketCompletedByWeek(done, autoSortByPriority) : bucketCompletedByTime(done, autoSortByPriority),
    };
  }, [todos, selectedDate, autoSortByPriority, weekly]);

  // 已完成视图：分组折叠态（默认全部展开）
  const [collapsedBuckets, setCollapsedBuckets] = useState<
    Record<string, boolean>
  >({});

  const childrenOf = (id: string) => todos.filter((x) => x.parentId === id);

  // ── 内联添加子/孙项（主界面直接填内容+选重要度） ──
  const insertTodoItems = useTodoStore((s) => s.insertTodoItems);
  const [inlineDraft, setInlineDraft] = useState<{ parentId: string } | null>(null);
  const [inlineText, setInlineText] = useState("");
  const [inlineColor, setInlineColor] = useState<TodoColorId>("none");

  const descendantsFlat = (list: TodoItem[], rootId: string): TodoItem[] => {
    const kids = list.filter((x) => x.parentId === rootId);
    return kids.flatMap((k) => [k, ...descendantsFlat(list, k.id)]);
  };

  /** 子树进度：子女数 ≥2 才显示；只统计子树末端（无下级的最深层）项的完成度 */
  const subProgressOf = (id: string): { done: number; total: number } | null => {
    const kids = todos.filter((x) => x.parentId === id);
    if (kids.length < 2) return null;
    const desc = descendantsFlat(todos, id);
    const leaves = desc.filter(
      (x) => !todos.some((y) => y.parentId === x.id),
    );
    if (leaves.length === 0) return null;
    return { done: leaves.filter((x) => x.completed).length, total: leaves.length };
  };

  const nextOrderLocal = (): number =>
    todos.length === 0 ? 1 : Math.max(...todos.map((x) => x.sortOrder)) + 1;

  const startInlineAdd = (parentId: string) => {
    setInlineDraft({ parentId });
    setInlineText("");
    setInlineColor("none");
    if (!expandedIds[parentId]) onToggleExpand?.(parentId);
  };

  const cancelInlineAdd = () => {
    setInlineDraft(null);
    setInlineText("");
    setInlineColor("none");
  };

  const commitInlineAdd = () => {
    const draftState = inlineDraft;
    const text = inlineText.trim();
    const color = inlineColor;
    cancelInlineAdd();
    if (!draftState || !text) return;
    const parent = todos.find((x) => x.id === draftState.parentId);
    if (!parent) return;
    const parentLevel =
      parent.parentId === ""
        ? 0
        : todos.find((x) => x.id === parent.parentId)?.parentId === ""
          ? 1
          : 2;
    if (parentLevel >= 2) return;
    const now = Date.now();
    const item: TodoItem = {
      id: crypto.randomUUID(),
      text,
      colorId: color,
      pinned: false,
      completed: false,
      completedTime: 0,
      sortOrder: nextOrderLocal(),
      createTime: now,
      updateTime: now,
      // 复用父项的时限；循环仅顶层有意义（父项 dueDate 是当前轮内部触发时间，不继承）
      dueDate: parent.dueDate,
      reminded: false,
      isRecurring: false,
      recurrenceType: "none",
      recurrenceConfig: "",
      finalDueDate: 0,
      ballPopup: false,
      note: "",
      progress: 0,
      parentId: parent.id,
      reminderTimes: [],
    };
    insertTodoItems([item]);
  };

  /** 递归渲染已展开父项下的子/孙行 */
  const renderSubRows = (parent: TodoItem, level: 1 | 2): ReactNode[] => {
    if (!expandedIds[parent.id]) return [];
    return childrenOf(parent.id).flatMap((kid) => [
      <SubTodoRow
        key={kid.id}
        todo={kid}
        locale={locale}
        level={level}
        editing={kid.id === editingId}
        selected={kid.id === selectedId}
        hasChildren={childrenOf(kid.id).length > 0}
        expanded={!!expandedIds[kid.id]}
        onToggleExpand={() => onToggleExpand?.(kid.id)}
        onSelect={() => {
          onSelect(kid.id);
          // 有孙项的子项：单击同样展开/收起
          if (childrenOf(kid.id).length > 0) onToggleExpand?.(kid.id);
        }}
        onEdit={() => onEdit?.(kid.id)}
        onChangeText={(text) => onChangeText(kid.id, text)}
        onEndEdit={onEndEdit}
        onToggleCompleted={() => onToggleCompleted(kid.id)}
        onRequestDelete={() => onRequestDelete(kid.id)}
        subProgress={subProgressOf(kid.id)}
        onContextMenu={(e) => onContextMenu(e, kid.id)}
        onRequestAddChild={level === 1 ? () => startInlineAdd(kid.id) : undefined}
      />,
      ...renderSubRows(kid, 2),
      ...(inlineDraft?.parentId === kid.id
        ? [
            <InlineAddRow
              key="inline-add"
              indent={level === 1 ? 24 : 44}
              text={inlineText}
              color={inlineColor}
              placeholder={locale === "zh-CN" ? "孙项内容…" : "Sub-subtask…"}
              onTextChange={setInlineText}
              onColorChange={setInlineColor}
              onCommit={commitInlineAdd}
              onCancel={cancelInlineAdd}
            />,
          ]
        : []),
    ]);
  };

  const renderRows = (list: TodoItem[]) =>
    list.flatMap((todo) => {
      const kids = childrenOf(todo.id);
      const expanded = !!expandedIds[todo.id];
      return [
        <TodoRow
          key={todo.id}
          todo={todo}
          locale={locale}
          focusMode={focusMode}
          selected={todo.id === selectedId}
          editing={todo.id === editingId}
          hasChildren={kids.length > 0 && !!onToggleExpand}
          expanded={expanded}
          onToggleExpand={onToggleExpand ? () => onToggleExpand(todo.id) : undefined}
          subProgress={subProgressOf(todo.id)}
          onRequestAddChild={() => startInlineAdd(todo.id)}
          onSelect={() => {
            onSelect(todo.id);
            // 单击父项即展开/收起（规格要求）
            if (kids.length > 0) onToggleExpand?.(todo.id);
          }}
          onEdit={onEdit ? () => onEdit(todo.id) : undefined}
          onContextMenu={(e) => onContextMenu(e, todo.id)}
          onChangeText={(text) => onChangeText(todo.id, text)}
          onEndEdit={onEndEdit}
          onToggleCompleted={() => onToggleCompleted(todo.id)}
          onRequestDelete={() => onRequestDelete(todo.id)}
          openNoteForId={openNoteForId}
          onOpenNote={onOpenNote}
        />,
        ...(expanded ? renderSubRows(todo, 1) : []),
        ...(inlineDraft?.parentId === todo.id
          ? [
              <InlineAddRow
                key="inline-add"
                indent={0}
                text={inlineText}
                color={inlineColor}
                placeholder={locale === "zh-CN" ? "子项内容…" : "Subtask…"}
                onTextChange={setInlineText}
                onColorChange={setInlineColor}
                onCommit={commitInlineAdd}
                onCancel={cancelInlineAdd}
              />,
          ]
        : []),
      ];
    });

  if (focusMode) {
    if (activeSorted.length === 0) {
      return (
        <div
          className={`${emptyCenter} min-h-0 flex-1 whitespace-pre-line`}
          style={emptyStyle}
        >
          {emptyHint}
        </div>
      );
    }

    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div
          className="min-h-0 flex-1 overflow-y-auto"
          style={{ maxHeight: FOCUS_MAX_LIST_HEIGHT }}
        >
          {renderRows(activeSorted)}
        </div>
      </div>
    );
  }

  if (todos.length === 0 && !draft) {
    return (
      <div className={emptyCenter} style={emptyStyle}>
        {emptyHint}
      </div>
    );
  }

  // 已完成视图：按完成时间互斥分桶渲染
  if (todoView === "completed") {
    const bucketTitles: Record<string, string> = {
      today: t(locale, "completedToday"),
      "3days": t(locale, "completed3Days"),
      "7days": t(locale, "completed7Days"),
      "30days": t(locale, "completed30Days"),
      older: t(locale, "completedOlder"),
    };
    const visibleBuckets = completedBuckets.filter((b) => b.items.length > 0);

    if (visibleBuckets.length === 0) {
      return (
        <div className={emptyCenter} style={emptyStyle}>
          {selectedDate !== null
            ? locale === "zh-CN"
              ? "该日期暂无已完成待办"
              : "No completed tasks for this day"
            : t(locale, "emptyNoCompleted")}
        </div>
      );
    }

    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="min-h-0 flex-1 overflow-y-auto" onClick={(e) => { if (e.target === e.currentTarget) onClearSelection?.(); }}>
          {visibleBuckets.map((bucket) => {
            const collapsed = collapsedBuckets[bucket.id] ?? false;
            return (
              <div key={bucket.id} data-tauri-no-drag>
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-[var(--ln-theme-surface-hover)]"
                  style={{ color: "var(--ln-theme-text)" }}
                  onClick={() =>
                    setCollapsedBuckets((prev) => ({
                      ...prev,
                      [bucket.id]: !collapsed,
                    }))
                  }
                >
                  <span>
                    {"title" in bucket ? bucket.title : bucketTitles[bucket.id]} ({bucket.items.length})
                  </span>
                  <span
                    className="text-xs"
                    style={{ color: "var(--ln-theme-text-secondary)" }}
                    aria-hidden
                  >
                    {collapsed ? "▶" : "▼"}
                  </span>
                </button>
                {!collapsed ? (
                  <SortableContext
                    items={bucket.items.map((x) => x.id)}
                    strategy={verticalListSortingStrategy}
                  >
                    {renderRows(bucket.items)}
                  </SortableContext>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="min-h-0 flex-1 overflow-y-auto" onClick={(e) => { if (e.target === e.currentTarget) onClearSelection?.(); }}>
        {activeSorted.length > 0 ? (
          <SortableContext
            items={activeIds}
            strategy={verticalListSortingStrategy}
          >
            {renderRows(activeSorted)}
          </SortableContext>
        ) : !draft && (
          <div className={emptyCenter} style={emptyStyle}>
            {hasCompleted
              ? t(locale, "emptyNoActive")
              : emptyHint}
          </div>
        )}
        {draft && (
          <div
            data-tauri-no-drag
            className="flex min-h-12 items-center py-1 ps-10 pe-2 sm:ps-11 sm:pe-3"
            style={{
              borderBottom: "1px solid var(--ln-theme-border-light)",
              background: "var(--ln-theme-surface-active)",
            }}
          >
            <TodoTextEditor {...draft} label={t(locale, "footerAddTooltip")} />
          </div>
        )}
      </div>
    </div>
  );
}

const INLINE_COLORS: TodoColorId[] = ["none", "attention", "important", "urgent"];

/** 内联添加子/孙项行：先选重要程度（色点），再填内容；Enter 提交、Esc 取消 */
function InlineAddRow({
  indent,
  text,
  color,
  placeholder,
  onTextChange,
  onColorChange,
  onCommit,
  onCancel,
}: {
  indent: number;
  text: string;
  color: TodoColorId;
  placeholder: string;
  onTextChange: (v: string) => void;
  onColorChange: (v: TodoColorId) => void;
  onCommit: () => void;
  onCancel: () => void;
}) {
  return (
    <div
      data-tauri-no-drag
      className="flex items-center gap-1 py-1 pr-2"
      style={{
        paddingLeft: indent + 8,
        background: "var(--ln-theme-surface-hover)",
        borderBottom: "1px solid var(--ln-theme-border-light)",
      }}
    >
      <span className="flex shrink-0 items-center gap-0.5">
        {INLINE_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={c}
            className={`h-3.5 w-3.5 rounded-full border transition ${color === c ? "ring-1" : ""}`}
            style={{
              background: todoDefaultColor(c),
              borderColor: "var(--ln-theme-border)",
              boxShadow: color === c ? `0 0 0 1.5px ${todoDefaultColor(c)}` : undefined,
            }}
            onClick={() => onColorChange(c)}
          />
        ))}
      </span>
      <input
        autoFocus
        data-tauri-no-drag
        className="min-w-0 flex-1 rounded border bg-transparent px-1.5 py-1 text-sm outline-none"
        style={{ borderColor: "var(--ln-theme-border)", color: "var(--ln-theme-text)" }}
        value={text}
        placeholder={placeholder}
        onChange={(e) => onTextChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            onCommit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            onCancel();
          }
        }}
      />
      <button
        type="button"
        className="shrink-0 rounded px-1.5 py-0.5 text-xs transition hover:underline"
        style={{ color: "var(--ln-theme-accent)" }}
        onClick={onCommit}
      >
        ✓
      </button>
      <button
        type="button"
        className="shrink-0 rounded px-1.5 py-0.5 text-xs transition hover:underline"
        style={{ color: "var(--ln-theme-text-muted)" }}
        onClick={onCancel}
      >
        ✕
      </button>
    </div>
  );
}

