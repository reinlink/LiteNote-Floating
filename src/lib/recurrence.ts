import type { RecurrenceConfig, RecurrenceType } from "@/types/todo";

/**
 * 根据当前循环规则，计算下一次到期时间戳。
 * 用于循环待办到达截止时间后自动推进到下一轮。
 *
 * @param currentDueDate 当前截止时间戳（毫秒）
 * @param type 循环类型
 * @param config 循环配置 JSON 字符串
 * @returns 下一次的截止时间戳，如果无法计算则返回 0
 */
export function computeNextDueDate(
  currentDueDate: number,
  type: RecurrenceType,
  config: string,
): number {
  if (!currentDueDate || currentDueDate <= 0 || type === "none") return 0;

  let cfg: RecurrenceConfig;
  try {
    cfg = JSON.parse(config);
  } catch {
    return 0;
  }

  const due = new Date(currentDueDate);
  const interval = Math.max(1, cfg.interval || 1);

  switch (type) {
    case "daily":
      return advanceDaily(due, interval);
    case "weekly":
      return advanceWeekly(due, interval, cfg.days || []);
    case "monthly":
      return advanceMonthly(due, interval, cfg.daysOfMonth || (cfg.dayOfMonth != null ? [cfg.dayOfMonth] : []));
    default:
      return 0;
  }
}

/** 解析结果：时/分/秒 */
export interface RecurrenceTimeParts {
  hour: number;
  minute: number;
  second: number;
}

/**
 * 解析循环配置中的每轮触发时间。
 * 接受 "HH:mm" 与 "HH:mm:ss"（部分 WebView 的 time 输入框会带秒）。
 * 未设置或非法时返回 null（由调用方决定是否回退）。
 */
export function parseConfigTime(config: string): RecurrenceTimeParts | null {
  try {
    const cfg = JSON.parse(config || "");
    if (typeof cfg.time === "string" && /^\d{1,2}:\d{2}(:\d{2})?$/.test(cfg.time)) {
      const parts = cfg.time.split(":").map(Number);
      const [h, m, s] = parts;
      const second = parts.length === 3 ? s : 0;
      if (h >= 0 && h <= 23 && m >= 0 && m <= 59 && second >= 0 && second <= 59) {
        return { hour: h, minute: m, second };
      }
    }
  } catch {
    /* 配置解析失败走默认 */
  }
  return null;
}

/**
 * 解析每轮触发时间；未设置或非法时回退到每日刷新时间（defaultHour）的整点。
 */
export function resolveRecurrenceTime(
  config: string,
  defaultHour: number,
): RecurrenceTimeParts {
  const parsed = parseConfigTime(config);
  if (parsed) return parsed;
  const fallbackHour = Math.max(0, Math.min(23, Math.floor(defaultHour) || 0));
  return { hour: fallbackHour, minute: 0, second: 0 };
}

/**
 * 根据循环规则 + 每轮触发时间，计算「下一个」触发时间戳（严格晚于 now）。
 * 用于：新建循环待办时定当前轮触发时间、修复 dueDate=0 的旧循环数据。
 * 日期继承所选的重复日期（每周几 / 每月几号 / 每几天），时间取 config.time。
 */
export function computeFirstOccurrence(
  type: RecurrenceType,
  config: string,
  defaultHour: number,
  now: Date = new Date(),
): number {
  if (type === "none") return 0;

  let cfg: RecurrenceConfig;
  try {
    cfg = JSON.parse(config || "");
  } catch {
    cfg = { interval: 1 };
  }
  const { hour, minute, second } = resolveRecurrenceTime(config, defaultHour);

  const atTime = (d: Date): number => {
    const t = new Date(d);
    t.setHours(hour, minute, second, 0);
    return t.getTime();
  };

  switch (type) {
    case "daily": {
      const today = atTime(now);
      if (today > now.getTime()) return today;
      const d = new Date(now);
      d.setDate(d.getDate() + 1);
      return atTime(d);
    }
    case "weekly": {
      const days = (cfg.days && cfg.days.length > 0 ? cfg.days : [now.getDay()])
        .slice()
        .sort((a, b) => a - b);
      const currentDay = now.getDay();
      const sameDay = days.includes(currentDay);
      const todayTs = atTime(now);
      if (sameDay && todayTs > now.getTime()) return todayTs;
      const nextDay = days.find((d) => d > currentDay);
      const daysUntil =
        nextDay !== undefined ? nextDay - currentDay : 7 - currentDay + days[0];
      const d = new Date(now);
      d.setDate(d.getDate() + daysUntil);
      return atTime(d);
    }
    case "monthly": {
      const days = (
        cfg.daysOfMonth && cfg.daysOfMonth.length > 0
          ? cfg.daysOfMonth
          : cfg.dayOfMonth != null
            ? [cfg.dayOfMonth]
            : [now.getDate()]
      )
        .slice()
        .sort((a, b) => a - b);
      const build = (y: number, m: number, dom: number): number => {
        const maxDay = new Date(y, m + 1, 0).getDate();
        const t = new Date(y, m, Math.min(Math.max(1, dom), maxDay));
        t.setHours(hour, minute, 0, 0);
        return t.getTime();
      };
      let y = now.getFullYear();
      let m = now.getMonth();
      const currentDay = now.getDate();
      if (days.includes(currentDay)) {
        const ts = build(y, m, currentDay);
        if (ts > now.getTime()) return ts;
      }
      const nextDom = days.find((d) => d > currentDay);
      if (nextDom !== undefined) {
        const ts = build(y, m, nextDom);
        if (ts > now.getTime()) return ts;
      }
      m += 1;
      if (m > 11) {
        m = 0;
        y += 1;
      }
      return build(y, m, days[0]);
    }
    default:
      return 0;
  }
}

/** 某天 00:00:00 的时间戳 */
function startOfDayTs(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/**
 * 从当前轮触发时间出发，按循环规则投影 [rangeStart, rangeEnd] 内的未来触发时间戳。
 * 用于周日历把循环待办画进未来日期。规则：
 * - 只收集「日期 > 当前轮日期」且 >= rangeStart 的触发（当前轮由 dueDate 自身展示）；
 * - cutoff（整体截止时间，0=无）之后的轮次不再触发，直接截断；
 * - limit 防御异常配置导致的死循环。
 */
export function projectRecurrenceOccurrences(
  currentDue: number,
  type: RecurrenceType,
  config: string,
  cutoff: number,
  rangeStart: number,
  rangeEnd: number,
  limit = 400,
): number[] {
  if (type === "none" || currentDue <= 0 || rangeEnd < rangeStart) return [];
  const out: number[] = [];
  const baseDay = startOfDayTs(currentDue);
  let cursor = currentDue;
  for (let i = 0; i < limit; i++) {
    const next = computeNextDueDate(cursor, type, config);
    if (next <= 0) break;
    cursor = next;
    if (cutoff > 0 && cursor > cutoff) break;
    const day = startOfDayTs(cursor);
    if (day > rangeEnd) break;
    if (day >= rangeStart && day > baseDay) out.push(cursor);
  }
  return out;
}

/** 每日：加 interval 天，保留原始时分秒 */
function advanceDaily(from: Date, interval: number): number {
  const next = new Date(from);
  next.setDate(next.getDate() + interval);
  return next.getTime();
}

/** 每周：在 days 列表中找下一个符合条件的星期几 */
function advanceWeekly(from: Date, interval: number, days: number[]): number {
  if (days.length === 0) return advanceDaily(from, interval * 7);

  const currentDay = from.getDay(); // 0=Sun
  const sorted = [...days].sort((a, b) => a - b);

  // 先在当前周内找下一个更大的 day
  let found = sorted.find((d) => d > currentDay);

  if (found !== undefined) {
    // 本周内还有
    const next = new Date(from);
    next.setDate(next.getDate() + (found - currentDay));
    return next.getTime();
  }

  // 跨越到下周（按 interval 计算周数），取最小的 day
  const next = new Date(from);
  // 距离下周第一个指定日的天数 = (7 - currentDay) + sorted[0]
  const daysToNext = (7 - currentDay) + sorted[0] + (interval - 1) * 7;
  next.setDate(next.getDate() + daysToNext);
  return next.getTime();
}

/**
 * 每月（多选日期）：在 daysOfMonth 列表中找下一个 >= 当前日期的日期；
 * 若当前月无更大日期，则跨到下一周期（按 interval 个月）取列表最小值。
 * 注意：本函数只在「当前 dueDate 已过期」时被调用，需正确滚动到下个命中日。
 */
function advanceMonthly(
  from: Date,
  interval: number,
  daysOfMonth: number[],
): number {
  if (daysOfMonth.length === 0) {
    // 未指定日期：退化为加 interval 个月，保留原始日
    return advanceMonthlyFallback(from, interval);
  }

  const sorted = [...daysOfMonth].sort((a, b) => a - b);
  const currentDay = from.getDate();

  // 先在「当前月」找下一个更大的日期
  const nextDayThisMonth = sorted.find((d) => d > currentDay);
  if (nextDayThisMonth !== undefined) {
    const candidate = clampToMonth(from.getFullYear(), from.getMonth(), nextDayThisMonth, from);
    if (candidate.getTime() > from.getTime()) return candidate.getTime();
  }

  // 当前月无更大日期 → 跨到下个周期月，取列表最小值
  const base = new Date(from.getFullYear(), from.getMonth() + interval, 1, from.getHours(), from.getMinutes(), from.getSeconds(), from.getMilliseconds());
  return clampToMonth(base.getFullYear(), base.getMonth(), sorted[0], from).getTime();
}

/** 月末截断：目标日超过当月天数则取最后一天，并保留原始时分秒 */
function clampToMonth(y: number, m: number, day: number, src: Date): Date {
  const maxDay = new Date(y, m + 1, 0).getDate();
  const d = Math.min(Math.max(1, day), maxDay);
  return new Date(y, m, d, src.getHours(), src.getMinutes(), src.getSeconds(), src.getMilliseconds());
}

/** 每月兜底：加 interval 个月，保留原始日（无 daysOfMonth 时使用） */
function advanceMonthlyFallback(from: Date, interval: number): number {
  let y = from.getFullYear();
  let m = from.getMonth() + interval;
  while (m > 11) {
    m -= 12;
    y += 1;
  }
  const maxDay = new Date(y, m + 1, 0).getDate();
  const d = Math.min(from.getDate(), maxDay);
  return new Date(y, m, d, from.getHours(), from.getMinutes(), from.getSeconds(), from.getMilliseconds()).getTime();
}

/**
 * 格式化循环规则为简短文本。
 * 用于空间受限的场景（如待办行内的循环 tag），只展示循环类型，不展开具体日期。
 */
export function formatRecurrenceShort(
  type: RecurrenceType,
  config: string,
  locale: "zh-CN" | "en",
): string | null {
  if (type === "none" || !config) return null;

  let cfg: RecurrenceConfig;
  try {
    cfg = JSON.parse(config);
  } catch {
    return null;
  }

  const isZh = locale === "zh-CN";
  const interval = cfg.interval || 1;

  switch (type) {
    case "daily":
      return isZh
        ? interval === 1 ? "每天" : `每${interval}天`
        : interval === 1 ? "Daily" : `Every ${interval} days`;
    case "weekly":
      return isZh
        ? interval === 1 ? "每周" : `每${interval}周`
        : interval === 1 ? "Weekly" : `Every ${interval} weeks`;
    case "monthly":
      return isZh
        ? interval === 1 ? "每月" : `每${interval}月`
        : interval === 1 ? "Monthly" : `Every ${interval} months`;
    default:
      return null;
  }
}

/**
 * 格式化循环规则为可读文本。
 * 用于 UI 显示。
 */
export function formatRecurrence(
  type: RecurrenceType,
  config: string,
  locale: "zh-CN" | "en",
): string | null {
  if (type === "none" || !config) return null;

  let cfg: RecurrenceConfig;
  try {
    cfg = JSON.parse(config);
  } catch {
    return null;
  }

  const isZh = locale === "zh-CN";

  switch (type) {
    case "daily": {
      const n = cfg.interval || 1;
      if (n === 1) return isZh ? "每天重复" : "Daily";
      return isZh ? `每${n}天重复` : `Every ${n} days`;
    }
    case "weekly": {
      const days = cfg.days || [];
      const interval = cfg.interval || 1;
      const dayNames = isZh
        ? ["日", "一", "二", "三", "四", "五", "六"]
        : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

      if (days.length === 0) {
        const prefix = isZh ? "每周重复" : "Weekly";
        if (interval === 1) return prefix;
        return isZh ? `每${interval}周重复` : `Every ${interval} weeks`;
      }

      const dayStr = days.map((d) => dayNames[d]).join("、");
      if (interval === 1) {
        return isZh ? `每周${dayStr}` : `Every ${dayStr}`;
      }
      return isZh
        ? `每${interval}周${dayStr}`
        : `Every ${interval} weeks on ${dayStr}`;
    }
    case "monthly": {
      const days = cfg.daysOfMonth && cfg.daysOfMonth.length > 0
        ? cfg.daysOfMonth
        : (cfg.dayOfMonth != null ? [cfg.dayOfMonth] : []);
      const interval = cfg.interval || 1;
      const dayStr = days.slice().sort((a, b) => a - b).join(isZh ? "、" : ", ");
      if (interval === 1) {
        return days.length
          ? isZh
            ? `每月${dayStr}号`
            : `Monthly on day ${dayStr}`
          : isZh
            ? "每月重复"
            : "Monthly";
      }
      return days.length
        ? isZh
          ? `每${interval}月${dayStr}号`
          : `Every ${interval} months on day ${dayStr}`
        : isZh
          ? `每${interval}月重复`
          : `Every ${interval} months`;
    }
    default:
      return null;
  }
}
