import { listen } from "@tauri-apps/api/event";
import { isTauri } from "@tauri-apps/api/core";
import { currentListId } from "@/lib/lists";
import { create } from "zustand";
import type { TodoItem, RecurrenceType } from "@/types/todo";
import {
  loadTodos,
  insertTodo,
  updateTodo,
  updateTodoOrders,
  removeTodo,
  clearCompletedTodos as dbClearCompleted,
} from "@/lib/db";
import { computeFirstOccurrence, parseConfigTime } from "@/lib/recurrence";
import { useSettingsStore } from "@/stores/settingsStore";
import { compareManualOrder, prioritySortGroup } from "@/lib/todoSort";

// ──────────────── 类型定义 ────────────────

export interface TodoStoreState {
  todos: TodoItem[];
  draftTodo: { text: string; dueDate: number; saving: boolean } | null;
  /** 最近一次 DB 写入错误信息 */
  lastError: string | null;
  /** 最近一次操作成功提示 */
  lastSuccess: string | null;
}

export interface TodoStoreActions {
  init: () => Promise<void>;
  reloadFromDb: () => Promise<void>;
  startTodoDraft: (dueDate?: number) => void;
  updateTodoDraft: (text: string) => void;
  commitTodoDraft: () => void;
  /** 实时更新文本（仅内存，不写 DB） */
  updateTodoText: (id: string, text: string) => void;
  /** 提交编辑（blur / Enter 时调用）：写 DB */
  commitTodoEdit: (id: string) => void;
  deleteTodo: (id: string) => void;
  /** 在父项下新建一条子/孙待办（最多三层），返回新条目 id */
  addSubTodo: (parentId: string) => string | null;
  /** 批量更新一条待办的字段（待办设置弹窗保存用） */
  updateTodoFields: (
    id: string,
    fields: Partial<Pick<TodoItem, "text" | "note" | "colorId" | "pinned" | "dueDate" | "finalDueDate" | "progress" | "isRecurring" | "recurrenceType" | "recurrenceConfig" | "reminderTimes" | "ballPopup">>,
  ) => void;
  /** 批量插入待办（根项 + 子/孙项，添加弹窗用） */
  insertTodoItems: (items: TodoItem[]) => void;
  clearCompletedTodos: () => void;
  togglePinned: (id: string) => void;
  toggleCompleted: (id: string) => void;
  setTodoColor: (id: string, colorId: TodoItem["colorId"]) => void;
  setTodoDueDate: (id: string, dueDate: number) => void;
  /** 设置备注文本（空串表示无） */
  setTodoNote: (id: string, note: string) => void;
  /** 设置完成进度 0-100（0 表示不启用进度） */
  setTodoProgress: (id: string, progress: number) => void;
  setTodoRecurrence: (
    id: string,
    isRecurring: boolean,
    type: RecurrenceType,
    config: string,
  ) => void;
  /** 直接更新一条 todo（用于自动推进循环时间等场景） */
  updateTodoDirect: (id: string, dueDate: number) => void;
  /** 拖拽排序：自动排序开启时，仅调整相同置顶状态、相同优先级的待办 */
  reorderTodos: (fromId: string, toId: string, byPriority?: boolean) => void;
  /** 复制待办到指定截止日期（生成新条目，原始不变） */
  duplicateTodo: (id: string, dueDate: number) => void;
  clearError: () => void;
  /** 设置操作成功提示 */
  setSuccess: (msg: string) => void;
  clearSuccess: () => void;
}

function nextOrder(todos: TodoItem[]): number {
  if (todos.length === 0) return 1;
  return Math.max(...todos.map((x) => x.sortOrder)) + 1;
}

/** 收集 rootId 的全部后代（子 + 孙） */
function descendantsOf(todos: TodoItem[], rootId: string): TodoItem[] {
  const children = todos.filter((x) => x.parentId === rootId);
  return children.flatMap((c) => [c, ...descendantsOf(todos, c.id)]);
}

// ──────────────── 异步 DB 写（带错误反馈） ────────────────

function dbWrite(
  promise: Promise<unknown>,
  label: string,
  onError: (msg: string) => void,
): void {
  promise
    .then(() => console.log(`[LiteNote] ${label} ✅`))
    .catch((e) => {
      const msg = e instanceof Error ? e.message : String(e);
      console.error(`[LiteNote] ${label} ❌`, e);
      onError(`${label} 失败: ${msg}`);
    });
}

// ──────────────── Store ────────────────

let reloadSequence = 0;

export const useTodoStore = create<TodoStoreState & TodoStoreActions>()(
  (set, get) => ({
    todos: [],
    draftTodo: null,
    lastError: null,
    lastSuccess: null,

    clearError: () => set({ lastError: null }),
    clearSuccess: () => set({ lastSuccess: null }),
    setSuccess: (msg) => set({ lastSuccess: msg }),

    init: async () => {
      await get().reloadFromDb();
      // 修复循环待办旧数据：
      // 1) 当前轮触发时间缺失（dueDate<=0，历史上添加弹窗不为其生成）→ 补算首个触发时间；
      // 2) 配置里有有效每轮时间、但当前轮触发时间的时分秒与之不符（如时间格式
      //    回退兜底造成的污染）→ 按配置重算。
      const dayBoundaryHour = useSettingsStore.getState().dayBoundaryHour;
      const repairs: { id: string; dueDate: number }[] = [];
      for (const x of get().todos) {
        if (!x.isRecurring || x.recurrenceType === "none") continue;
        const missing = !x.dueDate || x.dueDate <= 0;
        let needsRepair = missing;
        if (!missing) {
          const parts = parseConfigTime(x.recurrenceConfig);
          if (parts) {
            const d = new Date(x.dueDate);
            needsRepair =
              d.getHours() !== parts.hour ||
              d.getMinutes() !== parts.minute ||
              d.getSeconds() !== parts.second;
          }
        }
        if (!needsRepair) continue;
        const first = computeFirstOccurrence(x.recurrenceType, x.recurrenceConfig, dayBoundaryHour);
        if (first > 0) repairs.push({ id: x.id, dueDate: first });
      }
      for (const r of repairs) get().updateTodoDirect(r.id, r.dueDate);
    },

    reloadFromDb: async () => {
      const sequence = ++reloadSequence;
      const todos = await loadTodos();
      if (sequence === reloadSequence) set({ todos });
    },

    // ── Todo 操作（乐观更新：同步改 state，异步写 DB） ──

    startTodoDraft: (dueDate = 0) => {
      if (!get().draftTodo) {
        set({ draftTodo: { text: "", dueDate, saving: false } });
      }
    },

    updateTodoDraft: (text) => {
      const draftTodo = get().draftTodo;
      if (draftTodo && !draftTodo.saving) {
        set({ draftTodo: { ...draftTodo, text } });
      }
    },

    commitTodoDraft: () => {
      const { draftTodo, todos } = get();
      if (!draftTodo || draftTodo.saving) return;
      if (!draftTodo.text.trim()) {
        set({ draftTodo: null });
        return;
      }

      const now = Date.now();
      const item: TodoItem = {
        id: crypto.randomUUID(),
        text: draftTodo.text,
        colorId: "none",
        pinned: false,
        completed: false,
        completedTime: 0,
        sortOrder: nextOrder(todos),
        createTime: now,
        updateTime: now,
        dueDate: draftTodo.dueDate,
        finalDueDate: 0,
        ballPopup: false,
        reminded: false,
        isRecurring: false,
        recurrenceType: "none",
        recurrenceConfig: "",
        note: "",
        progress: 0,
        parentId: "",
        reminderTimes: [],
      };
      set({ draftTodo: { ...draftTodo, saving: true } });
      dbWrite(
        insertTodo(item).then(() => {
          set((s) => ({
            draftTodo: null,
            todos: s.todos.some((todo) => todo.id === item.id) ? s.todos : [...s.todos, item],
          }));
          void get().reloadFromDb().catch(console.error);
        }),
        "addTodo",
        (msg) => set({ draftTodo, lastError: msg }),
      );
    },

    updateTodoText: (id, text) => {
      set((s) => ({
        todos: s.todos.map((x) =>
          x.id === id ? { ...x, text } : x,
        ),
      }));
    },

    commitTodoEdit: (id) => {
      const item = get().todos.find((x) => x.id === id);
      if (!item) return;

      // 保留编辑时的显示顺序，数据库写入时会刷新同步用的时间戳
      set((s) => ({
        todos: s.todos.map((x) => (x.id === id ? item : x)),
      }));
      dbWrite(
        updateTodo(item),
        "updateTodo",
        (msg) => set({ lastError: msg }),
      );
    },

    deleteTodo: (id) => {
      // 本地同步级联移除（DB 侧级联在 SQL 中）
      set((s) => {
        const childIds = s.todos.filter((x) => x.parentId === id).map((x) => x.id);
        const grandIds = s.todos.filter((x) => childIds.includes(x.parentId)).map((x) => x.id);
        const kill = new Set([id, ...childIds, ...grandIds]);
        return { todos: s.todos.filter((x) => !kill.has(x.id)) };
      });
      dbWrite(
        removeTodo(id),
        "deleteTodo",
        (msg) => set({ lastError: msg }),
      );
    },

    addSubTodo: (parentId) => {
      const { todos } = get();
      const parent = todos.find((x) => x.id === parentId);
      if (!parent) return null;
      // 层级检查：顶层(0)→子(1)→孙(2)；孙级不能再加子级
      const parentLevel =
        parent.parentId === ""
          ? 0
          : todos.find((x) => x.id === parent.parentId)?.parentId === ""
            ? 1
            : 2;
      if (parentLevel >= 2) return null;
      const now = Date.now();
      const item: TodoItem = {
        id: crypto.randomUUID(),
        text: "",
        colorId: "none",
        pinned: false,
        completed: false,
        completedTime: 0,
        sortOrder: nextOrder(todos),
        createTime: now,
        updateTime: now,
        dueDate: 0,
        finalDueDate: 0,
        ballPopup: false,
        reminded: false,
        isRecurring: false,
        recurrenceType: "none",
        recurrenceConfig: "",
        note: "",
        progress: 0,
        parentId,
        reminderTimes: [],
      };
      set((s) => ({ todos: [...s.todos, item] }));
      dbWrite(
        insertTodo(item),
        "addSubTodo",
        (msg) => set({ lastError: msg }),
      );
      return item.id;
    },

    updateTodoFields: (id, fields) => {
      const now = Date.now();
      let updated!: TodoItem;
      set((s) => ({
        todos: s.todos.map((x) => {
          if (x.id !== id) return x;
          updated = { ...x, ...fields, updateTime: now };
          return updated;
        }),
      }));
      if (updated) {
        dbWrite(
          updateTodo(updated),
          "updateTodoFields",
          (msg) => set({ lastError: msg }),
        );
      }
    },

    insertTodoItems: (items) => {
      if (items.length === 0) return;
      set((s) => ({ todos: [...s.todos, ...items] }));
      dbWrite(
        Promise.all(items.map((item) => insertTodo(item))).then(() => undefined),
        "insertTodoItems",
        (msg) => set({ lastError: msg }),
      );
    },

    clearCompletedTodos: () => {
      // 与 DB 侧同规则：清除顶层已完成项及其子孙，但受保护的循环完成记录保留
      // （循环项整体截止时间前不可清；无截止时间永久不可清）
      const now = Date.now();
      set((s) => {
        const doomed = new Set<string>();
        for (const x of s.todos) {
          if (!x.completed || x.parentId) continue;
          if (x.isRecurring && (x.finalDueDate <= 0 || x.finalDueDate > now)) continue;
          doomed.add(x.id);
          for (const d of descendantsOf(s.todos, x.id)) doomed.add(d.id);
        }
        return { todos: s.todos.filter((x) => !doomed.has(x.id)) };
      });
      dbWrite(
        dbClearCompleted(),
        "clearCompletedTodos",
        (msg) => set({ lastError: msg }),
      );
    },

    togglePinned: (id) => {
      const now = Date.now();
      let updated!: TodoItem;
      set((s) => ({
        todos: s.todos.map((x) =>
          x.id === id
            ? ((updated = { ...x, pinned: !x.pinned, updateTime: now }), updated)
            : x,
        ),
      }));
      if (updated) {
        dbWrite(
          updateTodo(updated),
          "togglePinned",
          (msg) => set({ lastError: msg }),
        );
      }
    },

    toggleCompleted: (id) => {
      const target = get().todos.find((x) => x.id === id);
      if (!target) return;

      // 子/孙待办：完成联动规则
      //  - 标完成 → 其下全部子孙一并标完成（向下）
      //  - 子孙全完成 → 各级祖先自动标完成（向上，逐级判定）
      //  - 取消完成 → 仅改自身，祖先保持现状（直接标完成的组不被动回退）
      if (target.parentId !== "") {
        const now = Date.now();
        const nextCompleted = !target.completed;
        const changed: TodoItem[] = [];
        set((s) => {
          let next = s.todos.map((x) => {
            if (x.id !== id) return x;
            const patched: TodoItem = {
              ...x,
              completed: nextCompleted,
              completedTime: nextCompleted ? now : 0,
              updateTime: now,
            };
            changed.push(patched);
            return patched;
          });
          if (nextCompleted) {
            // 向下：子树内未完成的子孙全部标完成
            const descIds = new Set(descendantsOf(next, id).map((d) => d.id));
            next = next.map((x) => {
              if (!descIds.has(x.id) || x.completed) return x;
              const patched: TodoItem = { ...x, completed: true, completedTime: now, updateTime: now };
              changed.push(patched);
              return patched;
            });
          }
          // 向上：从直接父项起逐级检查「全部子女完成」，是则该级自动完成并继续上探
          let cursor = target.parentId;
          while (cursor) {
            const parent = next.find((x) => x.id === cursor);
            if (!parent) break;
            const siblings = next.filter((x) => x.parentId === parent.id);
            const allKidsDone = siblings.length > 0 && siblings.every((x) => x.completed);
            if (!allKidsDone || parent.completed) break;
            const patched: TodoItem = { ...parent, completed: true, completedTime: now, updateTime: now };
            changed.push(patched);
            const pid = parent.id;
            next = next.map((x) => (x.id === pid ? patched : x));
            cursor = parent.parentId;
          }
          return { todos: next };
        });
        for (const item of changed) {
          const snapshot = item;
          dbWrite(
            updateTodo(snapshot),
            "toggleSubCompleted",
            (msg) => set({ lastError: msg }),
          );
        }
        return;
      }

      // 普通完成标记（含循环待办的本轮完成 / 取消已完成）：
      // 循环项本轮完成即移入「已完成」页面，轮次刷新（Rust 推进）时自动移回
      // 「进行中」并重置提醒，不再插入副本记录。
      const now = Date.now();
      let updated!: TodoItem;
      set((s) => ({
        todos: s.todos.map((x) => {
          if (x.id !== id) return x;
          const nextCompleted = !x.completed;
          return ((updated = {
            ...x,
            completed: nextCompleted,
            // 完成时记录完成时间；取消完成时清零
            completedTime: nextCompleted ? now : 0,
            pinned: nextCompleted ? false : x.pinned,
            updateTime: now,
          }),
          updated);
        }),
      }));
      if (updated) {
        dbWrite(
          updateTodo(updated),
          "toggleCompleted",
          (msg) => set({ lastError: msg }),
        );
      }
    },

    setTodoColor: (id, colorId) => {
      let updated!: TodoItem;
      set((s) => ({
        todos: s.todos.map((x) =>
          x.id === id
            ? // 仅改颜色，不刷新 updateTime，避免触发按更新时间回退的重排
              ((updated = { ...x, colorId }), updated)
            : x,
        ),
      }));
      if (updated) {
        dbWrite(
          updateTodo(updated),
          "setTodoColor",
          (msg) => set({ lastError: msg }),
        );
      }
    },

    setTodoDueDate: (id, dueDate) => {
      let updated!: TodoItem;
      set((s) => ({
        todos: s.todos.map((x) =>
          x.id === id
            ? ((updated = {
                ...x,
                dueDate,
                // 仅改截止时间，不刷新 updateTime，避免触发按更新时间回退的重排
                // 重新设置截止时间后，进入新一轮提醒窗口，清空 reminded
                reminded: false,
              }), updated)
            : x,
        ),
      }));
      if (updated) {
        dbWrite(
          updateTodo(updated),
          "setTodoDueDate",
          (msg) => set({ lastError: msg }),
        );
      }
    },

    setTodoRecurrence: (id, isRecurring, type, config) => {
      let updated!: TodoItem;
      set((s) => ({
        todos: s.todos.map((x) =>
          x.id === id
            ? ((updated = {
                ...x,
                isRecurring,
                recurrenceType: type,
                recurrenceConfig: config,
                // 设为循环时重置 reminded，确保新轮次能提醒
                reminded: isRecurring ? false : x.reminded,
                // 仅改循环规则，不刷新 updateTime，避免触发按更新时间回退的重排
              }),
              updated)
            : x,
        ),
      }));
      if (updated) {
        dbWrite(
          updateTodo(updated),
          "setTodoRecurrence",
          (msg) => set({ lastError: msg }),
        );
      }
    },

    setTodoNote: (id, note) => {
      let updated!: TodoItem;
      set((s) => ({
        todos: s.todos.map((x) =>
          x.id === id
            ? // 备注仅改内容，不刷新 updateTime，避免触发按更新时间回退的重排
              ((updated = { ...x, note }), updated)
            : x,
        ),
      }));
      if (updated) {
        dbWrite(
          updateTodo(updated),
          "setTodoNote",
          (msg) => set({ lastError: msg }),
        );
      }
    },

    setTodoProgress: (id, progress) => {
      const clamped = Math.max(0, Math.min(100, Math.round(progress)));
      let updated!: TodoItem;
      set((s) => ({
        todos: s.todos.map((x) =>
          x.id === id
            ? // 进度仅改数值，不刷新 updateTime，避免触发按更新时间回退的重排
              ((updated = { ...x, progress: clamped }), updated)
            : x,
        ),
      }));
      if (updated) {
        dbWrite(
          updateTodo(updated),
          "setTodoProgress",
          (msg) => set({ lastError: msg }),
        );
      }
    },

    updateTodoDirect: (id, dueDate) => {
      const now = Date.now();
      let updated!: TodoItem;
      set((s) => ({
        todos: s.todos.map((x) =>
          x.id === id
            ? ((updated = {
                ...x,
                dueDate,
                reminded: false,
                updateTime: now,
              }),
              updated)
            : x,
        ),
      }));
      if (updated) {
        dbWrite(
          updateTodo(updated),
          "updateTodoDirect",
          (msg) => set({ lastError: msg }),
        );
      }
    },

    reorderTodos: (fromId, toId, byPriority = false) => {
      const { todos } = get();
      if (fromId === toId) return;
      const active = todos.filter((x) => !x.completed);
      const source = active.find((item) => item.id === fromId);
      if (!source) return;
      const group = prioritySortGroup(source);
      const isInGroup = (item: TodoItem) => prioritySortGroup(item) === group;
      if (byPriority) active.sort(compareManualOrder);
      const sortable = byPriority ? active.filter(isInGroup) : active;
      const fromIndex = sortable.findIndex((item) => item.id === fromId);
      const toIndex = sortable.findIndex((item) => item.id === toId);
      if (toIndex < 0) return;

      const [moved] = sortable.splice(fromIndex, 1);
      sortable.splice(toIndex, 0, moved);

      // 组内调整沿用组员在手动顺序里的位置，保留其他待办的相对顺序。
      let groupIndex = 0;
      const reordered = byPriority
        ? active.map((item) => isInGroup(item) ? sortable[groupIndex++] : item)
        : sortable;
      // 已有排序值重复时重新编号，确保组内调整重启后仍可恢复。
      const keepExistingOrders = byPriority && new Set(active.map((item) => item.sortOrder)).size === active.length;
      const now = Date.now();
      const updated = reordered.map((item, index) => {
        const sortOrder = keepExistingOrders ? active[index].sortOrder : index + 1;
        if (item.sortOrder === sortOrder) return item;
        return { ...item, sortOrder, updateTime: Math.max(now, item.updateTime + 1) };
      });

      set({ todos: [...updated, ...todos.filter((item) => item.completed)] });
      dbWrite(updateTodoOrders(updated, now), "reorderTodos", (msg) => {
        set({ lastError: msg });
        void get().reloadFromDb().catch((error) => {
          console.error("[LiteNote] 重新加载待办失败:", error);
        });
      });
    },

    duplicateTodo: (id, dueDate) => {
      const original = get().todos.find((x) => x.id === id);
      if (!original) return;

      const now = Date.now();
      const newId = crypto.randomUUID();
      const copy: TodoItem = {
        id: newId,
        text: original.text,
        colorId: original.colorId,
        pinned: false,
        completed: false,
        completedTime: 0,
        sortOrder: original.sortOrder + 0.5,
        createTime: now,
        updateTime: now,
        dueDate,
        finalDueDate: 0,
        ballPopup: false,
        reminded: false,
        isRecurring: false,
        recurrenceType: "none",
        recurrenceConfig: "",
        note: original.note,
        progress: original.progress,
        parentId: original.parentId ?? "",
        reminderTimes: [],
      };

      // 插入到原条目后方，重排 sortOrder
      const todos = [...get().todos];
      const idx = todos.findIndex((x) => x.id === id);
      if (idx === -1) return;
      todos.splice(idx + 1, 0, copy);

      const active = todos.filter((x) => !x.completed);
      const completed = todos.filter((x) => x.completed);
      const reordered = [
        ...active.map((t, i) => ({ ...t, sortOrder: i + 1 })),
        ...completed,
      ];
      set({ todos: reordered });

      const dbCopy = reordered.find((x) => x.id === newId);
      if (dbCopy) {
        dbWrite(
          insertTodo(dbCopy),
          "duplicateTodo",
          (msg) => set({ lastError: msg }),
        );
      }
    },
  }),
);

// ──────────────── 跨窗口待办同步 ────────────────

const TODOS_EVENT = "litenote-todos-updated";

export function initTodosSync(): () => void {
  if (!isTauri()) return () => {};
  let disposed = false;
  let unlisten: (() => void) | undefined;
  listen<{ listIds?: string[] | null }>(TODOS_EVENT, (event) => {
    const listIds = event.payload.listIds;
    if (!disposed && (!listIds || listIds.includes(currentListId()))) {
      void useTodoStore.getState().reloadFromDb().catch(console.error);
    }
  }).then((stop) => {
    if (disposed) stop();
    else unlisten = stop;
  }).catch(console.error);
  return () => { disposed = true; unlisten?.(); };
}
