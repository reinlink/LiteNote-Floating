export const TODO_COLOR_IDS = [
  "none",
  "attention",
  "important",
  "urgent",
] as const;

export type TodoColorId = (typeof TODO_COLOR_IDS)[number];

export const RECURRENCE_TYPES = ["none", "daily", "weekly", "monthly"] as const;
export type RecurrenceType = (typeof RECURRENCE_TYPES)[number];

/** 循环规则配置 */
export interface RecurrenceConfig {
  /** 间隔数，如 2 表示每 2 天/周/月 */
  interval: number;
  /** 每周：指定星期几（多选），0=周日 1=周一 ... 6=周六 */
  days?: number[];
  /** 每月：指定几号（兼容旧数据，单选） */
  dayOfMonth?: number;
  /** 每月：指定几号（多选），1-31，优先于 dayOfMonth */
  daysOfMonth?: number[];
  /** 每轮触发时间 "HH:mm"；缺省 = 每日刷新时间（dayBoundaryHour） */
  time?: string;
}

export interface TodoItem {
  id: string;
  text: string;
  colorId: TodoColorId;
  pinned: boolean;
  completed: boolean;
  /** 完成时间戳（毫秒），0 表示未完成或无完成时间 */
  completedTime: number;
  sortOrder: number;
  createTime: number;
  updateTime: number;
  /** 截止时间戳（毫秒），0 表示无截止。
   *  循环待办：由系统管理，表示「当前轮触发时间」，轮次刷新时自动推进 */
  dueDate: number;
  /** 整体截止时间戳（毫秒），仅循环待办有意义：一次性截止，
   *  过了该时间的轮次不再触发；0 表示无。非循环待办恒为 0 */
  finalDueDate: number;
  /** 是否已触发过提醒 */
  reminded: boolean;
  /** 是否为循环待办 */
  isRecurring: boolean;
  /** 循环类型 */
  recurrenceType: RecurrenceType;
  /** 循环规则 JSON 配置 */
  recurrenceConfig: string;
  /** 备注文本，空串表示无 */
  note: string;
  /** 完成进度 0-100，0 表示不启用进度 */
  progress: number;
  /** 父待办 id；空串表示顶层（最多三级：顶层→子→孙） */
  parentId: string;
  /** 独立提醒时间点（毫秒时间戳数组，可多个；到点播放提示音后移除） */
  reminderTimes: number[];
  /** 悬浮球手动弹出：未完成期间卡片常驻球侧，且排在自动弹出卡片之后 */
  ballPopup: boolean;
}
