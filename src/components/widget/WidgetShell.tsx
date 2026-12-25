import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen, TauriEvent, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  DndContext,
  DragOverlay,
  pointerWithin,
  rectIntersection,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  sortableKeyboardCoordinates,
} from "@dnd-kit/sortable";
import { resolveLocale, t } from "@/i18n";
import { AboutModal } from "./AboutModal";
import { useWidgetActions } from "@/hooks/useWidgetActions";
import { useWidgetBallSize } from "@/hooks/useWidgetBallSize";
import { WidgetBall } from "./WidgetBall";
import { useTodoWindowDrag } from "@/hooks/useTodoWindowDrag";
import { useSettingsStore } from "@/stores/settingsStore";
import { useTodoStore } from "@/stores/todoStore";
import type { TodoItem } from "@/types/todo";
import { generateExportContent, saveTxt } from "@/lib/exportTodos";
import { projectRecurrenceOccurrences } from "@/lib/recurrence";
import { db } from "@/lib/db";
import { currentListId, LIST_DIALOG_EVENT, LISTS_EVENT, type TodoListInfo } from "@/lib/lists";
import { ClockSection } from "./ClockSection";
import { ConfirmDialog } from "./ConfirmDialog";
import { DatePicker } from "./DatePicker";
import { FooterBar } from "./FooterBar";
import { HeaderBar } from "./HeaderBar";
import { RecurrencePicker } from "./RecurrencePicker";
import { SettingsModal } from "./SettingsModal";
import { TodoComposerModal, type ComposerTarget } from "./TodoComposerModal";
import { TodoList } from "./TodoList";
import { WeekCalendar } from "./WeekCalendar";
import { ListDialog, type ListAction } from "./ListDialog";

/** 获取指定时间戳当天的开始时间（00:00:00） */
function startOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** 获取指定时间戳当天的结束时间（23:59:59.999） */
function endOfDay(ts: number): number {
  return startOfDay(ts) + 86_399_999;
}

export function WidgetShell() {
  const alwaysOnTop = useSettingsStore((s) => s.alwaysOnTop);
  const setAlwaysOnTop = useSettingsStore((s) => s.setAlwaysOnTop);
  const locked = useSettingsStore((s) => s.locked);
  const setLocked = useSettingsStore((s) => s.setLocked);
  const backgroundImage = useSettingsStore((s) => s.backgroundImage);
  const backgroundImageDataUrl = useSettingsStore((s) => s.backgroundImageDataUrl);
  const setBackgroundImage = useSettingsStore((s) => s.setBackgroundImage);
  const localeMode = useSettingsStore((s) => s.localeMode);
  const setLocaleMode = useSettingsStore((s) => s.setLocaleMode);
  const clockCollapsed = useSettingsStore((s) => s.clockCollapsed);
  const setClockCollapsed = useSettingsStore((s) => s.setClockCollapsed);
  const weekCalendarCollapsed = useSettingsStore((s) => s.weekCalendarCollapsed);
  const setWeekCalendarCollapsed = useSettingsStore((s) => s.setWeekCalendarCollapsed);
  const autoSortByPriority = useSettingsStore((s) => s.autoSortByPriority);
  const setAutoSortByPriority = useSettingsStore((s) => s.setAutoSortByPriority);
  const autoStart = useSettingsStore((s) => s.autoStart);
  const setAutoStart = useSettingsStore((s) => s.setAutoStart);
  const theme = useSettingsStore((s) => s.theme);
  const setTheme = useSettingsStore((s) => s.setTheme);
  const reminderMode = useSettingsStore((s) => s.reminderMode);
  const setReminderMode = useSettingsStore((s) => s.setReminderMode);
  const remindAdvanceMin = useSettingsStore((s) => s.remindAdvanceMin);
  const dayBoundaryHour = useSettingsStore((s) => s.dayBoundaryHour);
  const setDayBoundaryHour = useSettingsStore((s) => s.setDayBoundaryHour);
  const ballAdvUrgentH = useSettingsStore((s) => s.ballAdvUrgentH);
  const ballAdvImportantH = useSettingsStore((s) => s.ballAdvImportantH);
  const ballAdvAttentionH = useSettingsStore((s) => s.ballAdvAttentionH);
  const ballAdvNormalH = useSettingsStore((s) => s.ballAdvNormalH);
  const setBallAdvanceHours = useSettingsStore((s) => s.setBallAdvanceHours);
  const setRemindAdvanceMin = useSettingsStore((s) => s.setRemindAdvanceMin);
  const focusMode = useSettingsStore((s) => s.focusMode);
  const setFocusMode = useSettingsStore((s) => s.setFocusMode);
  const closeToBall = useSettingsStore((s) => s.closeToBall);
  const setCloseToBall = useSettingsStore((s) => s.setCloseToBall);
  const escToBall = useSettingsStore((s) => s.escToBall);
  const setEscToBall = useSettingsStore((s) => s.setEscToBall);
  const autoRecycleSecs = useSettingsStore((s) => s.autoRecycleSecs);
  const setAutoRecycleSecs = useSettingsStore((s) => s.setAutoRecycleSecs);
  const settingsInitialized = useSettingsStore((s) => s.initialized);
  const lastSettingsError = useSettingsStore((s) => s.lastError);
  const clearSettingsError = useSettingsStore((s) => s.clearError);
  const lastTodoError = useTodoStore((s) => s.lastError);
  const clearTodoError = useTodoStore((s) => s.clearError);
  const lastTodoSuccess = useTodoStore((s) => s.lastSuccess);
  const clearTodoSuccess = useTodoStore((s) => s.clearSuccess);
  const setTodoSuccess = useTodoStore((s) => s.setSuccess);
  const [lists, setLists] = useState<TodoListInfo[]>([]);
  const [listAction, setListAction] = useState<ListAction | null>(null);
  const [moveTodoId, setMoveTodoId] = useState<string | null>(null);
  const [pendingDeleteListId, setPendingDeleteListId] = useState<string | null>(null);
  const [transferListId, setTransferListId] = useState<string | null>(null);

  // 周日历选中日期（null 表示不筛选）
  const [selectedDate, setSelectedDate] = useState<number | null>(null);
  // 待办视图筛选：进行中 / 已完成
  const [todoView, setTodoView] = useState<"active" | "completed">("active");
  const [showSettings, setShowSettings] = useState(false);
  // 待办设置/添加弹窗（P5+P6：取代右键菜单与快捷草稿输入）
  const [composer, setComposer] = useState<ComposerTarget | null>(null);
  // 球 → 主界面的 clip-path 解锁展开动画开关
  const [ballReveal, setBallReveal] = useState(false);
  // 主界面 → 球的收回动画：closing 期间主界面继续挂载播放收合 clip
  const [closing, setClosing] = useState(false);
  const prevFocusRef = useRef<boolean>(focusMode);
  if (prevFocusRef.current !== focusMode) {
    const was = prevFocusRef.current;
    prevFocusRef.current = focusMode;
    if (was === false && focusMode === true) setClosing(true);
  }
  const mainVisible = !focusMode || closing;
  const [showAbout, setShowAbout] = useState(false);

  const onReceiveTodo = useCallback(({ completed, dueDate }: Pick<TodoItem, "completed" | "dueDate">) => {
    setTodoView(completed ? "completed" : "active");
    setSelectedDate((date) => date !== null && (dueDate < date || dueDate > endOfDay(date)) ? null : date);
  }, []);
  const { isDropTarget, start: startWindowDrag, drop: dropOnWindow, cancel: cancelWindowDrag } =
    useTodoWindowDrag(onReceiveTodo);

  // 直接获取 setTodoDueDate（拖拽到日历日期时需用）
  const setTodoDueDate = useTodoStore((s) => s.setTodoDueDate);

  const lastError = lastSettingsError || lastTodoError;

  // 错误展示（自动清除）
  useEffect(() => {
    if (lastSettingsError) {
      const id = window.setTimeout(() => clearSettingsError(), 4000);
      return () => window.clearTimeout(id);
    }
  }, [lastSettingsError, clearSettingsError]);

  useEffect(() => {
    if (lastTodoError) {
      const id = window.setTimeout(() => clearTodoError(), 4000);
      return () => window.clearTimeout(id);
    }
  }, [lastTodoError, clearTodoError]);

  useEffect(() => {
    if (lastTodoSuccess) {
      const id = window.setTimeout(() => clearTodoSuccess(), 2500);
      return () => window.clearTimeout(id);
    }
  }, [lastTodoSuccess, clearTodoSuccess]);

  const locale = useMemo(() => resolveLocale(localeMode), [localeMode]);
  const listId = currentListId();
  const currentList = lists.find((list) => list.id === listId) ?? { id: listId, name: "" };
  const listTitle = currentList.name || t(locale, "appName");
  const destinations = lists.filter((list) => list.id !== listId);

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    const cleanups: UnlistenFn[] = [];
    const report = (error: unknown) => console.error("[LiteNote] 清单窗口初始化失败:", error);
    const reload = async () => {
      const result = await db.select<TodoListInfo[]>(
        "SELECT id,name FROM lists WHERE deleted=0 ORDER BY id != 'default', rowid",
      );
      if (!disposed) setLists(result);
    };
    const takeDialogRequest = async () => {
      if (disposed) return;
      const request = await invoke<"create" | "delete" | null>("take_list_dialog_request");
      if (request) setListAction(request === "delete" ? "delete-any" : "create");
    };
    const subscribe = async (event: string, handler: () => Promise<void>) => {
      const unlisten = await listen(event, () => void handler().catch(report));
      if (disposed) unlisten();
      else cleanups.push(unlisten);
    };
    void Promise.all([
      subscribe(LISTS_EVENT, reload).then(reload),
      subscribe(LIST_DIALOG_EVENT, takeDialogRequest).then(takeDialogRequest),
    ]).catch(report);
    return () => { disposed = true; cleanups.forEach((unlisten) => unlisten()); };
  }, []);


  // 背景基础层：始终绘制主题渐变（保证任何情况下样式不塌）
  const bgLayerStyle: React.CSSProperties = useMemo(
    () => ({
      background: "var(--ln-theme-bg)",
    }),
    [],
  );

  // 自定义背景图片覆盖层：以 DataURL 渲染（不依赖资源协议/不受路径字符影响）
  const bgImageStyle: React.CSSProperties | null = backgroundImageDataUrl
    ? {
        backgroundImage: `url("${backgroundImageDataUrl}")`,
        backgroundSize: "cover",
        backgroundPosition: "center",
        backgroundRepeat: "no-repeat",
      }
    : null;

  const {
    todos,
    draftTodo,
    completedCount,
    selectedId,
    editingId,
    confirmClear,
    confirmDeleteId,
    dueDatePickerFor,
    recurrencePicker,
    copyToPickerFor,
    openNoteForId,
    setOpenNoteForId,
    menu,
    setMenu,
    setConfirmClear,
    setConfirmDeleteId,
    updateTodoDraft,
    commitTodoDraft,
    handleSelect,
    handleEdit,
    handleContextMenu,
    toggleExpand,
    expandedIds,
    handleClearSelection,
    handleEndEdit,
    handleClearCompleted,
    handleDeleteOne,
    handleDueDateConfirm,
    handleDueDateCancel,
    handleRecurrenceConfirm,
    handleRecurrenceCancel,
    handleCopyToConfirm,
    handleCopyToCancel,
    updateTodoText,
    toggleCompleted,
    reorderTodos,
  } = useWidgetActions(locale);

  const focusActiveTodos = useMemo(
    () => todos.filter((t) => !t.completed),
    [todos],
  );

  useWidgetBallSize(focusMode, settingsInitialized);

  // 进入专注模式时关闭编辑态与弹窗
  useEffect(() => {
    if (!focusMode) return;
    setComposer(null);
    handleEndEdit();
    commitTodoDraft();
  }, [focusMode, handleEndEdit, commitTodoDraft]);

  // ── ESC 收球 & 失焦自动回收（设置项 escToBall / autoRecycleSecs）──
  const focusModeRef = useRef(focusMode);
  focusModeRef.current = focusMode;
  // 弹窗/对话框打开期间暂停自动回收，避免编辑中的内容被收球打断
  const modalBusyRef = useRef(false);
  modalBusyRef.current = !!(
    composer || showSettings || showAbout || listAction || transferListId ||
    confirmClear || confirmDeleteId !== null || pendingDeleteListId !== null ||
    dueDatePickerFor || recurrencePicker || copyToPickerFor
  );

  useEffect(() => {
    if (!escToBall) return;
    // 捕获阶段监听：先于各二级 UI 自己的 ESC 处理执行，此刻弹窗都还开着，
    // 守卫判断准确；命中守卫时不拦截事件，让二级 UI 自己「返回/取消」，绝不收球。
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || focusModeRef.current) return;
      const target = e.target as HTMLElement | null;
      // ① ESC 落在输入框/文本域/可编辑元素里：交给输入框自身逻辑
      //    （内联添加子项、待办编辑、设置输入、清单改名等都属此类）
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      // ② 任何二级 UI 存在（弹窗状态 或 DOM 里的 [data-ln-secondary]）：
      //    只让它自己取消本次操作，不收球
      if (modalBusyRef.current || document.querySelector("[data-ln-secondary]")) return;
      // ③ 干净主界面上的逐级解除：编辑 → 选中 → 菜单 → 备注气泡
      if (editingId) { handleEndEdit(); return; }
      if (selectedId) { handleClearSelection(); return; }
      if (menu) { setMenu(null); return; }
      if (openNoteForId) { setOpenNoteForId(null); return; }
      // ④ 主界面且无任何附加焦点：收球
      setFocusMode(true);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [escToBall, editingId, selectedId, menu, openNoteForId, handleEndEdit, handleClearSelection, setMenu, setOpenNoteForId, setFocusMode]);

  useEffect(() => {
    if (autoRecycleSecs < 0 || !isTauri()) return;
    let disposed = false;
    let blurred = false;
    let timer: number | undefined;
    const unsubs: (() => void)[] = [];
    const push = (p: Promise<() => void>) => {
      p.then((u) => { if (disposed) u(); else unsubs.push(u); }).catch(console.error);
    };
    const win = getCurrentWindow();
    push(win.listen(TauriEvent.WINDOW_BLUR, () => {
      blurred = true;
      window.clearTimeout(timer);
      if (focusModeRef.current) return;
      timer = window.setTimeout(() => {
        if (disposed || !blurred || focusModeRef.current || modalBusyRef.current) return;
        setFocusMode(true);
      }, autoRecycleSecs * 1000);
    }));
    push(win.listen(TauriEvent.WINDOW_FOCUS, () => {
      blurred = false;
      window.clearTimeout(timer);
    }));
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      for (const u of unsubs) u();
    };
  }, [autoRecycleSecs, setFocusMode]);

  // 当前拖拽中的待办 id（用于 DragOverlay）
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const activeDragTodo = useMemo(
    () => (activeDragId ? todos.find((t) => t.id === activeDragId) ?? null : null),
    [activeDragId, todos],
  );

  // 根据周日历选中日期过滤待办。
  // 循环待办额外匹配：整体截止日 与 投影出的未来轮次日期（与周日历圆点同规则），
  // 保证「日历上有圆点的日子，点开后能看到对应待办」。
  const filteredTodos = useMemo(() => {
    if (selectedDate === null) return todos;
    const dayStart = selectedDate;
    const dayEnd = endOfDay(selectedDate);
    return todos.filter((t) => {
      if (t.dueDate > 0 && t.dueDate >= dayStart && t.dueDate <= dayEnd) return true;
      if (!t.isRecurring) return false;
      if (t.finalDueDate > 0 && t.finalDueDate >= dayStart && t.finalDueDate <= dayEnd) return true;
      if (t.dueDate > 0) {
        const occ = projectRecurrenceOccurrences(
          t.dueDate, t.recurrenceType, t.recurrenceConfig, t.finalDueDate, dayStart, dayEnd,
        );
        if (occ.length > 0) return true;
      }
      return false;
    });
  }, [todos, selectedDate]);

  useEffect(() => {
    document.documentElement.lang = locale === "zh-CN" ? "zh-CN" : "en";
    if (settingsInitialized && isTauri()) {
      void invoke("update_tray_locale", { chinese: locale === "zh-CN" }).catch(console.error);
    }
  }, [locale, settingsInitialized]);

  // Rust 刷新各清单，发起恢复的窗口负责显示成功提示。
  useEffect(() => {
    const handler = () => {
      setTodoSuccess(t(locale, "syncStatusOk"));
    };
    window.addEventListener("litenote-webdav-restored", handler);
    return () => window.removeEventListener("litenote-webdav-restored", handler);
  }, [setTodoSuccess, locale]);

  const handleHide = useCallback(async () => {
    try {
      // 通过 Rust 命令隐藏：先保存窗口状态再隐藏
      await invoke("hide_widget_window");
    } catch (e) {
      if (isTauri()) useTodoStore.setState({ lastError: String(e) });
    }
  }, []);

  const handleSelectList = useCallback((id: string) => {
    void invoke("show_todo_list", { listId: id }).catch((e) => {
      if (isTauri()) useTodoStore.setState({ lastError: String(e) });
    });
  }, []);

  const handleConfirmDeleteEmpty = useCallback(async () => {
    if (!pendingDeleteListId) return;
    try {
      await invoke("delete_todo_list", { sourceId: pendingDeleteListId, targetId: null });
    } catch (e) {
      if (isTauri()) useTodoStore.setState({ lastError: String(e) });
    }
    setPendingDeleteListId(null);
  }, [pendingDeleteListId]);

  // 添加待办：打开添加弹窗；若周日历选中了日期则预填截止时间（当天 23:59:59）
  const handleAddWithDate = useCallback(() => {
    setTodoView("active");
    setComposer({ mode: "create", defaultDueDate: selectedDate !== null ? endOfDay(selectedDate) : undefined });
  }, [selectedDate]);

  // 导出待办
  const handleExport = useCallback(() => {
    const content = generateExportContent(todos, locale);
    void saveTxt(content).then(() => {
      setTodoSuccess(t(locale, "toastExportSuccess"));
    });
  }, [todos, locale, setTodoSuccess]);

  // 拖拽传感器
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 5 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const detectDragTarget = useCallback<CollisionDetection>((args) => {
    if (args.active.data.current?.completed) return [];
    const detect = args.pointerCoordinates ? pointerWithin : rectIntersection;
    if (!autoSortByPriority && args.pointerCoordinates) return detect(args);

    const priorityGroup = args.active.data.current?.priorityGroup;
    const droppableContainers = args.droppableContainers.filter(({ data }) => {
      const target = data.current;
      if (target?.type === "day") return !!args.pointerCoordinates;
      return target?.type === "todo" && (!autoSortByPriority || target.priorityGroup === priorityGroup);
    });
    return detect({ ...args, droppableContainers });
  }, [autoSortByPriority]);

  // 拖拽开始：记录被拖的待办
  const handleDragStart = useCallback((event: DragStartEvent) => {
    startWindowDrag(event.activatorEvent);
    setActiveDragId(String(event.active.id));
  }, [startWindowDrag]);

  const handleDragCancel = useCallback(() => {
    cancelWindowDrag();
    setActiveDragId(null);
  }, [cancelWindowDrag]);

  // 跨窗口移动优先，本窗口内仍可排序或设置截止日期。
  const handleDragEnd = useCallback(
    async (event: DragEndEvent) => {
      const { active, over } = event;
      setActiveDragId(null);

      const activeId = String(active.id);
      const todo = todos.find((t) => t.id === activeId);
      try {
        if (!(await dropOnWindow(todo))) return;
      } catch (error) {
        useTodoStore.setState({ lastError: String(error) });
        return;
      }
      if (!over || !todo || todo.completed) return;

      const overData = over.data.current as { type?: string; date?: number } | undefined;

      if (overData?.type === "day" && overData.date) {
        // 循环待办不允许拖到日历修改日期
        if (!todo.isRecurring) {
          setTodoDueDate(activeId, endOfDay(overData.date));
          setSelectedDate(overData.date);
        }
      } else if (overData?.type === "todo") {
        reorderTodos(activeId, String(over.id), autoSortByPriority);
      }
    },
    [dropOnWindow, setTodoDueDate, reorderTodos, todos, autoSortByPriority],
  );

  return (
    <>
      {isDropTarget ? (
        <div aria-hidden className="pointer-events-none absolute inset-0 z-[190] ring-2 ring-inset ring-[var(--ln-theme-accent)]" />
      ) : null}
      {/* Toast 提示（底部居中，错误优先） */}
      {(lastError || lastTodoSuccess) ? (
        <div
          className={`absolute bottom-16 left-1/2 z-[200] -translate-x-1/2 rounded-full bg-black/50 px-4 py-1.5 text-xs backdrop-blur-md shadow-lg ${
            lastError ? "text-red-300" : "text-emerald-300"
          }`}
        >
          {lastError ?? lastTodoSuccess}
        </div>
      ) : null}

      {focusMode && !closing ? (
        <div className="relative h-full min-h-0 w-full overflow-hidden">
          <WidgetBall
            locale={locale}
            todos={focusActiveTodos}
            onExpand={() => {
              setBallReveal(true);
              setFocusMode(false);
            }}
          />
        </div>
      ) : mainVisible ? (
      <div
        className={"relative flex h-full min-h-0 w-full flex-col overflow-hidden" + (ballReveal ? " ln-ball-reveal" : closing ? " ln-ball-close" : "")}
        onAnimationEnd={(e) => {
          if (e.animationName === "ln-ball-reveal") setBallReveal(false);
          else if (e.animationName === "ln-ball-close") setClosing(false);
        }}
      >
        {/* 透明背景层 */}
        <div
          className="pointer-events-none absolute inset-0 z-0"
          style={bgLayerStyle}
        >
          {bgImageStyle ? <div className="absolute inset-0" style={bgImageStyle} /> : null}
        </div>
        {/* 内容层 - 文字永远清晰可见 */}
        <div className="relative z-10 flex h-full min-h-0 w-full flex-col">
        <HeaderBar
          locale={locale}
          title={listTitle}
          lists={lists}
          currentListId={listId}
          alwaysOnTop={alwaysOnTop}
          locked={locked}
          onToggleAlwaysOnTop={() => setAlwaysOnTop(!alwaysOnTop)}
          onToggleLock={() => setLocked(!locked)}
          onOpenAbout={() => setShowAbout(true)}
          onOpenSettings={() => setShowSettings(true)}
          onSelectList={handleSelectList}
          onDeleteEmptyList={setPendingDeleteListId}
          onDeleteListWithTodos={(id) => {
            setTransferListId(id);
            setListAction("delete-transfer");
          }}
          onHide={closeToBall ? () => setFocusMode(true) : handleHide}
        />

        <DndContext
          sensors={sensors}
          collisionDetection={detectDragTarget}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onDragCancel={handleDragCancel}
        >
          {!clockCollapsed ? <ClockSection locale={locale} /> : null}

          {!weekCalendarCollapsed ? (
            <WeekCalendar
              locale={locale}
              todos={todos}
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
            />
          ) : null}

          <div className="flex px-2 py-1 select-none">
            <div
              className="flex w-full items-center gap-0.5 p-0.5"
              style={{
                background: "rgba(255,255,255,0.05)",
                borderRadius: "5px",
              }}
            >
              {(["active", "completed"] as const).map((view) => {
                const active = todoView === view;
                return (
                  <button
                    key={view}
                    type="button"
                    onClick={() => setTodoView(view)}
                    className="flex-1 px-1.5 py-0 text-[9px] transition-colors"
                    style={{
                      color: active
                        ? "var(--ln-theme-text)"
                        : "var(--ln-theme-text-secondary)",
                      fontWeight: active ? 700 : 400,
                      background: "transparent",
                      borderRadius: "4px",
                    }}
                  >
                    {t(locale, view === "active" ? "viewActive" : "viewCompleted")}
                  </button>
                );
              })}
            </div>
          </div>

          <TodoList
            locale={locale}
            todos={filteredTodos}
            autoSortByPriority={autoSortByPriority}
            draft={draftTodo ? {
              text: draftTodo.text,
              readOnly: draftTodo.saving,
              onChange: updateTodoDraft,
              onEnd: commitTodoDraft,
            } : undefined}
            todoView={todoView}
            selectedId={selectedId}
            editingId={editingId}
            emptyHint={
              selectedDate !== null
                ? locale === "zh-CN"
                  ? "该日期暂无待办"
                  : "No tasks for this day"
                : t(locale, "emptyHint")
            }
            onSelect={handleSelect}
            onEdit={handleEdit}
            expandedIds={expandedIds}
            onToggleExpand={toggleExpand}
            onClearSelection={handleClearSelection}
            onContextMenu={(e, id) => {
              handleContextMenu(e, id);
              setComposer({ mode: "edit", id });
            }}
            onChangeText={updateTodoText}
            onEndEdit={handleEndEdit}
            onToggleCompleted={toggleCompleted}
            onRequestDelete={(id) => setConfirmDeleteId(id)}
            openNoteForId={openNoteForId}
            onOpenNote={setOpenNoteForId}
          />

          {/* 拖拽预览：显示待办内容 */}
          <DragOverlay dropAnimation={null}>
            {activeDragTodo ? (
              <div className="rounded-lg px-3 py-2 text-sm shadow-lg ring-1 max-w-[200px] truncate" style={{ background: "var(--ln-theme-surface)", color: "var(--ln-theme-text)", boxShadow: "var(--ln-shadow-card)", borderColor: "var(--ln-theme-border)" }}>
                {activeDragTodo.text || (locale === "zh-CN" ? "（空）" : "(empty)")}
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>

        <FooterBar
          locale={locale}
          clearCompletedDisabled={completedCount === 0}
          onAdd={handleAddWithDate}
          onExport={handleExport}
          onClearClick={() => setConfirmClear(true)}
        />

        {/* 设置模态框 */}
        <SettingsModal
          open={showSettings}
          locale={locale}
          localeMode={localeMode}
          onSetLocaleMode={setLocaleMode}
          clockCollapsed={clockCollapsed}
          onSetClockCollapsed={setClockCollapsed}
          weekCalendarCollapsed={weekCalendarCollapsed}
          onSetWeekCalendarCollapsed={setWeekCalendarCollapsed}
          autoSortByPriority={autoSortByPriority}
          onSetAutoSortByPriority={setAutoSortByPriority}
          autoStart={autoStart}
          onSetAutoStart={setAutoStart}
          closeToBall={closeToBall}
          onSetCloseToBall={setCloseToBall}
          escToBall={escToBall}
          onSetEscToBall={setEscToBall}
          autoRecycleSecs={autoRecycleSecs}
          onSetAutoRecycleSecs={setAutoRecycleSecs}
          theme={theme}
          onSetTheme={setTheme}
          backgroundImage={backgroundImage}
          backgroundImageDataUrl={backgroundImageDataUrl}
          onSetBackgroundImage={setBackgroundImage}
          reminderMode={reminderMode}
          onSetReminderMode={setReminderMode}
          remindAdvanceMin={remindAdvanceMin}
          onSetRemindAdvanceMin={setRemindAdvanceMin}
          dayBoundaryHour={dayBoundaryHour}
          onSetDayBoundaryHour={setDayBoundaryHour}
          ballAdvUrgentH={ballAdvUrgentH}
          ballAdvImportantH={ballAdvImportantH}
          ballAdvAttentionH={ballAdvAttentionH}
          ballAdvNormalH={ballAdvNormalH}
          onSetBallAdv={setBallAdvanceHours}
          onClose={() => setShowSettings(false)}
        />

        {/* 关于模态框 */}
        <AboutModal
          open={showAbout}
          locale={locale}
          onClose={() => setShowAbout(false)}
        />
        </div>
        </div>
      ) : null}

      {!focusMode && composer ? (
        <TodoComposerModal
          target={composer}
          locale={locale}
          onClose={() => setComposer(null)}
          canListActions={destinations.length > 0}
          onListAction={(todoId) => {
            setComposer(null);
            setMoveTodoId(todoId);
            setListAction("move");
          }}
        />
      ) : null}

      {!focusMode ? (
      <>
      {listAction ? (
        <ListDialog
          key={`${listAction}-${transferListId ?? moveTodoId ?? listId}`}
          action={listAction}
          locale={locale}
          list={currentList}
          lists={lists}
          todoId={moveTodoId}
          initialSourceId={transferListId ?? undefined}
          onClose={() => {
            setListAction(null);
            setTransferListId(null);
          }}
        />
      ) : null}
      <DatePicker
        locale={locale}
        open={dueDatePickerFor !== null}
        title={t(locale, "duePickerTitle")}
        showTime
        onConfirm={handleDueDateConfirm}
        onCancel={handleDueDateCancel}
      />

      <DatePicker
        locale={locale}
        open={copyToPickerFor !== null}
        title={t(locale, "copyToTitle")}
        showTime={false}
        onConfirm={handleCopyToConfirm}
        onCancel={handleCopyToCancel}
      />

      <RecurrencePicker
        locale={locale}
        open={recurrencePicker !== null}
        recurrenceType={recurrencePicker?.type ?? "none"}
        onConfirm={handleRecurrenceConfirm}
        onCancel={handleRecurrenceCancel}
      />

      <ConfirmDialog
        open={confirmClear}
        title={t(locale, "clearCompleted")}
        message={t(locale, "clearCompletedConfirm")}
        confirmLabel={t(locale, "confirm")}
        cancelLabel={t(locale, "cancel")}
        onCancel={() => setConfirmClear(false)}
        onConfirm={handleClearCompleted}
      />

      <ConfirmDialog
        open={confirmDeleteId !== null}
        title={t(locale, "menuDelete")}
        message={t(locale, "deleteOneConfirm")}
        confirmLabel={t(locale, "confirm")}
        cancelLabel={t(locale, "cancel")}
        onCancel={() => setConfirmDeleteId(null)}
        onConfirm={handleDeleteOne}
      />

      <ConfirmDialog
        open={pendingDeleteListId !== null}
        title={t(locale, "deleteList")}
        message={t(locale, "deleteEmptyList")}
        confirmLabel={t(locale, "deleteList")}
        cancelLabel={t(locale, "cancel")}
        onCancel={() => setPendingDeleteListId(null)}
        onConfirm={() => void handleConfirmDeleteEmpty()}
      />
      </>
      ) : null}
    </>
  );
}
