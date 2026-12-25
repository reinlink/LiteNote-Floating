import { invoke } from "@tauri-apps/api/core";
import Database from "@tauri-apps/plugin-sql";
import type { TodoItem } from "@/types/todo";
import type { LocaleMode } from "@/i18n";
import { currentListId, DEFAULT_LIST_ID } from "@/lib/lists";
import { parsePriorityColors, type TodoPriorityColors, type TodoPriorityRingWidth } from "@/lib/todoImportanceColors";

const DB_NAME = "sqlite:litenote.db";

// Rust preloads a single connection pool before creating any widget.
export const db = Database.get(DB_NAME);

let pendingTodoWrite: Promise<unknown> = Promise.resolve();

function writeTodo(operation: () => ReturnType<typeof db.execute>): Promise<void> {
  const write = pendingTodoWrite.then(operation);
  pendingTodoWrite = write.catch(() => {});
  return write.then(({ rowsAffected }) => {
    if (rowsAffected > 0) {
      void invoke("webdav_queue_sync").catch(console.error);
    }
  });
}

export function flushTodoWrites(): Promise<unknown> {
  return pendingTodoWrite;
}

// ──────────────── 设置项默认值（单一真实来源） ────────────────

export type ThemeId = "dark" | "light";

/** 所有设置项的默认值，作为唯一真实来源 */
export const DEFAULT_SETTINGS = {
  clockCollapsed: true,
  weekCalendarCollapsed: true,
  autoSortByPriority: false,
  groupCompletedByWeek: true,
  localeMode: "system" as LocaleMode,
  alwaysOnTop: false,
  autoStart: true,
  theme: "dark" as ThemeId,
  todoPriorityRingWidth: 1 as TodoPriorityRingWidth,
  todoPriorityColors: {} as TodoPriorityColors,
  reminderMode: "popup" as "popup" | "system" | "sound",
  /** 提醒提前量（分钟），默认 15 分钟 */
  remindAdvanceMin: 15,
  /** 每日刷新时间点（0-23 时）：未到该时刻仍算前一天；仅影响周日历等“今天”判定 */
  dayBoundaryHour: 0,
  /** 悬浮球弹出提前量（小时）：按重要程度，截止时间前 N 小时内弹出该待办 */
  ballAdvUrgentH: 24,
  ballAdvImportantH: 12,
  ballAdvAttentionH: 6,
  ballAdvNormalH: 3,
  focusMode: false,
  fullWindowWidth: 360,
  fullWindowHeight: 620,
  shortcutToggleWindow: "CmdOrCtrl+Shift+L",
  shortcutFocusMode: "CmdOrCtrl+Shift+F",
  shortcutPin: "CmdOrCtrl+Shift+P",
  /** 锁定窗口：禁止通过顶栏/拖拽手柄移动整个悬浮窗口 */
  locked: false,
  /** 关闭成悬浮球：开启后点顶栏 × 直接进入悬浮球模式（而非隐藏到托盘） */
  closeToBall: false,
  /** 按 ESC 关闭成悬浮球（无选中/编辑/弹窗时） */
  escToBall: false,
  /** 失焦自动回收（秒）：-1 永不，0 立即 */
  autoRecycleSecs: -1,
  /** 自定义背景图片（DataURL），为 null 时使用主题渐变 */
  backgroundImage: null,
  // WebDAV 同步（密码不在此处，由 Rust 端加密存储）
  webdavEnabled: false,
  webdavUrl: "",
  webdavUser: "",
  webdavRemotePath: "/LiteNote/litenote.json",
};

/** 设置项的运行时类型（非字面量） */
export interface AppSettings {
  readonly clockCollapsed: boolean;
  readonly weekCalendarCollapsed: boolean;
  readonly autoSortByPriority: boolean;
  readonly groupCompletedByWeek: boolean;
  readonly localeMode: LocaleMode;
  readonly alwaysOnTop: boolean;
  readonly autoStart: boolean;
  readonly theme: ThemeId;
  readonly todoPriorityRingWidth: TodoPriorityRingWidth;
  readonly todoPriorityColors: TodoPriorityColors;
  readonly reminderMode: "popup" | "system" | "sound";
  readonly remindAdvanceMin: number;
  readonly dayBoundaryHour: number;
  readonly ballAdvUrgentH: number;
  readonly ballAdvImportantH: number;
  readonly ballAdvAttentionH: number;
  readonly ballAdvNormalH: number;
  readonly focusMode: boolean;
  readonly fullWindowWidth: number;
  readonly fullWindowHeight: number;
  readonly shortcutToggleWindow: string;
  readonly shortcutFocusMode: string;
  readonly shortcutPin: string;
  readonly locked: boolean;
  readonly closeToBall: boolean;
  readonly escToBall: boolean;
  readonly autoRecycleSecs: number;
  readonly backgroundImage: string | null;
  readonly webdavEnabled: boolean;
  readonly webdavUrl: string;
  readonly webdavUser: string;
  readonly webdavRemotePath: string;
}

// ──────────────── Todo CRUD ────────────────


function parseReminderTimes(json: string | undefined): number[] {
  if (!json) return [];
  try {
    const arr = JSON.parse(json);
    return Array.isArray(arr) ? arr.filter((x) => typeof x === "number") : [];
  } catch {
    return [];
  }
}

export async function loadTodos(): Promise<TodoItem[]> {
  await flushTodoWrites();
  const rows = await db.select<
    Array<{
      id: string;
      text: string;
      color_id: string;
      pinned: number;
      completed: number;
      completed_time: number;
      sort_order: number;
      create_time: number;
      update_time: number;
      due_date: number;
      final_due_date: number;
      reminded: number;
      is_recurring: number;
      recurrence_type: string;
      recurrence_config: string;
      note: string;
      progress: number;
      parent_id: string;
      reminder_times: string;
      ball_popup: number;
    }>
  >(
    "SELECT * FROM todos WHERE list_id=$1 ORDER BY sort_order ASC, update_time DESC, id ASC",
    [currentListId()],
  );
  return rows.map((r) => ({
    id: r.id,
    text: r.text,
    colorId: r.color_id as TodoItem["colorId"],
    pinned: !!r.pinned,
    completed: !!r.completed,
    completedTime: r.completed_time ?? 0,
    sortOrder: r.sort_order,
    createTime: r.create_time,
    updateTime: r.update_time,
    dueDate: r.due_date ?? 0,
    finalDueDate: r.final_due_date ?? 0,
    reminded: !!(r.reminded ?? 0),
    isRecurring: !!(r.is_recurring ?? 0),
    recurrenceType: (r.recurrence_type ?? "none") as TodoItem["recurrenceType"],
    recurrenceConfig: r.recurrence_config ?? "",
    note: r.note ?? "",
    progress: r.progress ?? 0,
    parentId: r.parent_id ?? "",
    reminderTimes: parseReminderTimes(r.reminder_times),
    ballPopup: !!r.ball_popup,
  }));
}

export function insertTodo(item: TodoItem): Promise<void> {
  const listId = currentListId();
  return writeTodo(async () => {
    const result = await db.execute(
      `INSERT INTO todos (id,text,color_id,pinned,completed,completed_time,sort_order,
         create_time,update_time,due_date,final_due_date,reminded,is_recurring,recurrence_type,recurrence_config,note,progress,list_id,parent_id,reminder_times,ball_popup)
       SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$20,$11,$12,$13,$14,$15,$16,$17,$18,$19,$21
       WHERE EXISTS (SELECT 1 FROM lists WHERE id=$17 AND deleted=0)`,
      [
        item.id,
        item.text,
        item.colorId,
        item.pinned ? 1 : 0,
        item.completed ? 1 : 0,
        item.completedTime,
        item.sortOrder,
        item.createTime,
        item.updateTime,
        item.dueDate,
        item.reminded ? 1 : 0,
        item.isRecurring ? 1 : 0,
        item.recurrenceType,
        item.recurrenceConfig,
        item.note,
        item.progress,
        listId,
        item.parentId ?? "",
        JSON.stringify(item.reminderTimes ?? []),
        item.finalDueDate ?? 0,
        item.ballPopup ? 1 : 0,
      ],
    );
    if (result.rowsAffected === 0) throw new Error("List is no longer available");
    return result;
  });
}

export function updateTodo(item: TodoItem): Promise<void> {
  const listId = currentListId();
  return writeTodo(() => db.execute(
    `UPDATE todos SET text=$2,color_id=$3,pinned=$4,completed=$5,completed_time=$6,
       sort_order=$7,update_time=MAX($8,update_time+1),due_date=$9,final_due_date=$19,reminded=$10,
       is_recurring=$11,recurrence_type=$12,recurrence_config=$13,note=$14,progress=$15,parent_id=$17,reminder_times=$18,ball_popup=$20
     WHERE id=$1 AND list_id=$16`,
    [
      item.id,
      item.text,
      item.colorId,
      item.pinned ? 1 : 0,
      item.completed ? 1 : 0,
      item.completedTime,
      item.sortOrder,
      Math.max(item.updateTime, Date.now()),
      item.dueDate,
      item.reminded ? 1 : 0,
      item.isRecurring ? 1 : 0,
      item.recurrenceType,
      item.recurrenceConfig,
      item.note,
      item.progress,
      listId,
      item.parentId ?? "",
      JSON.stringify(item.reminderTimes ?? []),
      item.finalDueDate ?? 0,
      item.ballPopup ? 1 : 0,
    ],
  ));
}

export function updateTodoOrders(
  items: Pick<TodoItem, "id" | "sortOrder">[],
  updateTime: number,
): Promise<void> {
  const listId = currentListId();
  const orders = items.map(({ id, sortOrder }) => ({ id, sortOrder }));
  return writeTodo(() => db.execute(
    `UPDATE todos
     SET sort_order=json_extract(orders.value, '$.sortOrder'),
         update_time=MAX($2,todos.update_time+1)
     FROM json_each($1) AS orders
     WHERE todos.id=json_extract(orders.value, '$.id') AND todos.list_id=$3 AND todos.completed=0
       AND todos.sort_order<>json_extract(orders.value, '$.sortOrder')`,
    [JSON.stringify(orders), updateTime, listId],
  ));
}

export function removeTodo(id: string): Promise<void> {
  // 级联删除：自身 + 子级 + 孙级（最多三层）
  return writeTodo(() => db.execute(
    "DELETE FROM todos WHERE list_id=$2 AND (id=$1 OR parent_id=$1 OR parent_id IN (SELECT id FROM todos WHERE parent_id=$1 AND list_id=$2))",
    [id, currentListId()],
  ));
}

export function clearCompletedTodos(): Promise<void> {
  // 仅清除顶层已完成项及其子孙；进行中父项下已勾选的子项不受影响。
  // 保护规则：循环待办的已完成本轮记录，在整体截止时间前不可被清空
  // （final_due_date<=0 表示无截止 → 永久受保护；过了截止才可清）。
  const now = Date.now();
  const protectedCond = "NOT (is_recurring=1 AND (final_due_date<=0 OR final_due_date>$2))";
  return writeTodo(() => db.execute(
    `DELETE FROM todos WHERE list_id=$1 AND (
       (completed=1 AND parent_id='' AND ${protectedCond})
       OR parent_id IN (SELECT id FROM todos WHERE completed=1 AND parent_id='' AND list_id=$1 AND ${protectedCond})
     )`,
    [currentListId(), now],
  ));
}

// ──────────────── Settings CRUD ────────────────

/**
 * 从 DB 加载设置值，缺失字段自动用默认值填充。
 *
 * 标准模式：
 *   DB 有值 → 用 DB 的值
 *   DB 无此 key → 用默认值（不会返回 undefined）
 */
const WINDOW_SETTINGS = new Set<keyof AppSettings>([
  "alwaysOnTop", "locked", "focusMode", "fullWindowWidth", "fullWindowHeight",
]);

export async function loadSettings(): Promise<AppSettings> {
  const id = currentListId();
  const prefix = `window:${id}:`;
  const rows = await db.select<Array<{ key: string; value: string }>>(
    "SELECT key,value FROM settings WHERE key NOT LIKE 'window:%' OR key LIKE $1",
    [`${prefix}%`],
  );
  const result: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const row of rows) {
    const scoped = row.key.startsWith(prefix);
    const key = scoped ? row.key.slice(prefix.length) : row.key;
    if (!Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, key)) continue;
    if (scoped !== (id !== DEFAULT_LIST_ID && WINDOW_SETTINGS.has(key as keyof AppSettings))) continue;
    try {
      result[key] = JSON.parse(row.value);
    } catch {
      result[key] = row.value;
    }
  }
  const storedWidth = result.todoPriorityRingWidth;
  const width = storedWidth && typeof storedWidth === "object" && "width" in storedWidth
    ? storedWidth.width
    : storedWidth;
  result.todoPriorityRingWidth = width === 2 || width === 3 ? width : DEFAULT_SETTINGS.todoPriorityRingWidth;
  result.todoPriorityColors = parsePriorityColors(result.todoPriorityColors);
  return result as unknown as AppSettings;
}

export async function saveSetting<K extends keyof AppSettings>(
  key: K,
  value: AppSettings[K],
): Promise<void> {
  const id = currentListId();
  const storageKey = id !== DEFAULT_LIST_ID && WINDOW_SETTINGS.has(key) ? `window:${id}:${key}` : key;
  await db.execute(
    `INSERT INTO settings (key,value) VALUES ($1,$2) ON CONFLICT(key) DO UPDATE SET value=excluded.value`,
    [storageKey, typeof value === "string" ? value : JSON.stringify(value)],
  );
}
