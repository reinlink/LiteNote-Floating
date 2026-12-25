import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import type { Locale } from "@/i18n";
import type { TodoColorId, TodoItem, RecurrenceType } from "@/types/todo";
import { formatDueDate } from "@/lib/dueDate";
import { computeFirstOccurrence } from "@/lib/recurrence";
import { todoDefaultColor } from "@/lib/todoImportanceColors";
import { useTodoStore } from "@/stores/todoStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { ConfirmDialog } from "./ConfirmDialog";

interface Draft {
  text: string; note: string; colorId: TodoColorId; pinned: boolean;
  dueDate: number; progress: number;
  /** 截止时间中的时间部分（HH:mm）；空串=默认用每日刷新时间 */
  dueTimeStr: string;
  /** 循环待办的整体截止时间（到期后重复不再触发；一次性提醒） */
  finalDueDate: number;
  /** 整体截止时间的时间部分（HH:mm）；空串=默认用每日刷新时间 */
  finalTimeStr: string;
  isRecurring: boolean; recurrenceType: RecurrenceType; recurrenceConfig: string;
  /** 每轮触发时间（HH:mm）；空串=默认用每日刷新时间 */
  recurTimeStr: string;
  /** 独立提醒时间点（datetime-local 字符串数组） */
  reminderStrs: string[];
}

const COLOR_IDS: TodoColorId[] = ["none", "attention", "important", "urgent"];
const COLOR_LABELS: Record<TodoColorId, [string, string]> = {
  none: ["普通", "Normal"], attention: ["注意", "Attention"],
  important: ["重要", "Important"], urgent: ["紧急", "Urgent"],
};
const RECURRENCE_TYPES: { id: RecurrenceType; zh: string; en: string }[] = [
  { id: "none", zh: "不重复", en: "None" }, { id: "daily", zh: "每天", en: "Daily" },
  { id: "weekly", zh: "每周", en: "Weekly" }, { id: "monthly", zh: "每月", en: "Monthly" },
];
const WEEK_SHORT = ["日", "一", "二", "三", "四", "五", "六"];

function toDateInput(ts: number): string {
  if (!ts) return "";
  const d = new Date(ts);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

interface RecurrenceConfigShape { interval?: number; days?: number[]; dayOfMonth?: number; daysOfMonth?: number[]; time?: string; }
function parseConfig(json: string): RecurrenceConfigShape {
  try { return JSON.parse(json || "") as RecurrenceConfigShape; } catch { return {}; }
}

function toDatetimeLocal(ts: number): string {
  if (!ts) return "";
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromDatetimeLocal(str: string): number {
  if (!str) return 0;
  const t = new Date(str).getTime();
  return Number.isFinite(t) ? t : 0;
}

function makeDraft(edit?: TodoItem | null, defaultDueDate = 0): Draft {
  return {
    text: edit?.text ?? "",
    note: edit?.note ?? "",
    colorId: edit?.colorId ?? "none",
    pinned: edit?.pinned ?? false,
    dueDate: edit ? edit.dueDate : defaultDueDate,
    dueTimeStr: "",
    finalDueDate: edit?.finalDueDate ?? 0,
    finalTimeStr: "",
    progress: edit?.progress ?? 0,
    isRecurring: edit?.isRecurring ?? false,
    recurrenceType: edit?.recurrenceType ?? "none",
    recurrenceConfig: edit?.recurrenceConfig ?? "",
    recurTimeStr: parseConfig(edit?.recurrenceConfig ?? "").time ?? "",
    reminderStrs: (edit?.reminderTimes ?? []).map(toDatetimeLocal).filter(Boolean),
  };
}

export interface ComposerTarget {
  mode: "create" | "edit";
  /** edit 模式的目标 id */
  id?: string;
  /** create 模式：父项 id（在该父项下创建子/孙项） */
  parentId?: string;
  /** create 模式：默认截止时间（来自周日历选中日） */
  defaultDueDate?: number;
}

interface Props {
  target: ComposerTarget;
  locale: Locale;
  onClose: () => void;
  /** 编辑模式：是否存在其他清单（显示移动入口） */
  canListActions?: boolean;
  onListAction?: (todoId: string) => void;
}

export function TodoComposerModal({ target, locale, onClose, canListActions = false, onListAction }: Props) {
  const zh = locale === "zh-CN";
  const dayBoundaryHour = useSettingsStore((s) => s.dayBoundaryHour);

  /** 日期串 + 可选时间串 → 时间戳；时间留空则用每日刷新时间 */
  const buildDue = useCallback((dateStr: string, timeStr: string): number => {
    if (!dateStr) return 0;
    const d = new Date(dateStr + "T00:00:00");
    if (timeStr) {
      const [hh, mm] = timeStr.split(":").map(Number);
      d.setHours(hh || 0, mm || 0, 0, 0);
    } else {
      d.setHours(dayBoundaryHour, 0, 0, 0);
    }
    return d.getTime();
  }, [dayBoundaryHour]);
  const todos = useTodoStore((s) => s.todos);
  const updateTodoFields = useTodoStore((s) => s.updateTodoFields);
  const insertTodoItems = useTodoStore((s) => s.insertTodoItems);
  const deleteTodo = useTodoStore((s) => s.deleteTodo);
  const setSuccess = useTodoStore((s) => s.setSuccess);

  const editTodo = useMemo(
    () => (target.mode === "edit" ? todos.find((x) => x.id === target.id) ?? null : null),
    [target, todos],
  );

  const [draft, setDraft] = useState<Draft>(() => makeDraft(editTodo, target.defaultDueDate ?? 0));
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const initial = useMemo(
    () => JSON.stringify(makeDraft(editTodo, target.defaultDueDate ?? 0)),
    [editTodo, target.defaultDueDate],
  );
  const dirty = JSON.stringify(draft) !== initial;

  const requestClose = useCallback(() => {
    if (dirty) setConfirmDiscard(true);
    else onClose();
  }, [dirty, onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !confirmDiscard && !confirmDelete) {
        e.stopPropagation();
        requestClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [requestClose, confirmDiscard, confirmDelete]);

  const patch = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));

  const cfg = parseConfig(draft.recurrenceConfig);
  const setRecurrence = (type: RecurrenceType) => {
    // 点击当前已选类型：不重建配置（保持字符串一致，避免误伤当前轮触发时间）
    if (draft.isRecurring && type === draft.recurrenceType) return;
    if (type === "none") {
      // 关闭重复：整体截止时间写回为普通截止日期
      patch({
        isRecurring: false, recurrenceType: "none", recurrenceConfig: "",
        dueDate: draft.finalDueDate, finalDueDate: 0,
      });
    } else {
      const base: RecurrenceConfigShape = {
        interval: cfg.interval ?? 1,
        ...(cfg.time ? { time: cfg.time } : {}),
      };
      if (type === "weekly") base.days = cfg.days ?? [];
      if (type === "monthly") base.daysOfMonth = cfg.daysOfMonth ?? [];
      // 开启重复：原截止日期转为整体截止时间；当前轮触发时间保存时按规则计算
      patch({
        isRecurring: true, recurrenceType: type, recurrenceConfig: JSON.stringify(base),
        finalDueDate: draft.finalDueDate > 0 ? draft.finalDueDate : draft.dueDate,
        dueDate: 0,
      });
    }
  };
  const setInterval2 = (n: number) =>
    patch({ recurrenceConfig: JSON.stringify({ ...cfg, interval: Math.max(1, Math.floor(n) || 1) }) });
  const withTime = (base: RecurrenceConfigShape): RecurrenceConfigShape =>
    cfg.time ? { ...base, time: cfg.time } : base;
  const toggleDay = (day: number) => {
    const days = new Set(cfg.days ?? []);
    if (days.has(day)) days.delete(day); else days.add(day);
    patch({ recurrenceConfig: JSON.stringify(withTime({ interval: cfg.interval ?? 1, days: [...days].sort() })) });
  };
  const toggleDayOfMonth = (dom: number) => {
    const doms = new Set(cfg.daysOfMonth ?? []);
    if (doms.has(dom)) doms.delete(dom); else doms.add(dom);
    patch({ recurrenceConfig: JSON.stringify(withTime({ interval: cfg.interval ?? 1, daysOfMonth: [...doms].sort((a, b) => a - b) })) });
  };

  const buildItem = (base: { text: string; colorId: TodoColorId; parentId: string; root: boolean }, sortOrder: number): TodoItem => {
    const now = Date.now();
    return {
      id: crypto.randomUUID(), text: base.text, colorId: base.colorId, pinned: false,
      completed: false, completedTime: 0, sortOrder, createTime: now, updateTime: now,
      dueDate: base.root ? resolveRoundDue() : 0,
      finalDueDate: base.root && recurring ? draft.finalDueDate : 0,
      ballPopup: false,
      reminded: false,
      isRecurring: base.root ? draft.isRecurring : false,
      recurrenceType: base.root ? draft.recurrenceType : "none",
      recurrenceConfig: base.root ? draft.recurrenceConfig : "",
      note: base.root ? draft.note : "", progress: base.root ? draft.progress : 0,
      parentId: base.parentId,
      reminderTimes: base.root
        ? draft.reminderStrs.map(fromDatetimeLocal).filter((t) => t > 0)
        : [],
    };
  };

  const handleSave = () => {
    if (target.mode === "edit" && editTodo) {
      updateTodoFields(editTodo.id, {
        text: draft.text, note: draft.note, colorId: draft.colorId, pinned: draft.pinned,
        dueDate: resolveRoundDue(), finalDueDate: recurring ? draft.finalDueDate : 0,
        progress: draft.progress,
        isRecurring: draft.isRecurring, recurrenceType: draft.recurrenceType, recurrenceConfig: draft.recurrenceConfig,
        reminderTimes: draft.reminderStrs.map(fromDatetimeLocal).filter((t) => t > 0),
      });
      setSuccess(zh ? "已保存" : "Saved");
      onClose();
      return;
    }
    const rootText = draft.text.trim();
    if (!rootText) { onClose(); return; }
    let order = Math.max(0, ...todos.map((x) => x.sortOrder)) + 1;
    const items: TodoItem[] = [];
    const parentId = target.parentId ?? "";
    const rootItem = buildItem({ text: rootText, colorId: draft.colorId, parentId, root: true }, order++);
    items.push(rootItem);
    insertTodoItems(items);
    setSuccess(zh ? "已添加" : "Added");
    onClose();
  };

  // 截止时间绑定：循环待办绑「整体截止时间」，非循环绑普通截止日期
  const recurring = draft.isRecurring;
  const dueValue = recurring ? draft.finalDueDate : draft.dueDate;
  const dueTimeValue = recurring ? draft.finalTimeStr : draft.dueTimeStr;
  const setDuePatch = (ts: number, tstr: string): Partial<Draft> =>
    recurring ? { finalDueDate: ts, finalTimeStr: tstr } : { dueDate: ts, dueTimeStr: tstr };
  const dueLabel = formatDueDate(dueValue, locale);

  /** 循环待办的当前轮触发时间：规则与每轮时间都没变时不动，否则按规则算首个触发时间 */
  const resolveRoundDue = (): number => {
    if (!recurring) return draft.dueDate;
    const prev = editTodo;
    if (
      prev?.isRecurring &&
      prev.recurrenceType === draft.recurrenceType &&
      prev.recurrenceConfig === draft.recurrenceConfig &&
      prev.dueDate > 0
    ) {
      return prev.dueDate;
    }
    return computeFirstOccurrence(draft.recurrenceType, draft.recurrenceConfig, dayBoundaryHour);
  };

  const inputCls = "w-full rounded-md border px-2 py-1.5 text-sm outline-none focus-visible:ring-1";
  const labelCls = "mb-1 block text-xs font-medium";

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2"
      style={{ background: "var(--ln-theme-overlay)" }}
      data-tauri-no-drag
      onClick={(e) => { if (e.target === e.currentTarget) requestClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="flex h-[36rem] max-h-full w-80 max-w-full flex-col overflow-hidden rounded-lg shadow-2xl"
        style={{ background: "var(--ln-theme-bg)", border: "1px solid var(--ln-theme-border)" }}
      >
        {/* 标题栏 */}
        <div className="mb-2 flex shrink-0 items-center justify-between px-4 pt-3">
          <h2 className="text-base font-semibold" style={{ color: "var(--ln-theme-text)" }}>
            {target.mode === "edit"
              ? zh ? "待办设置" : "Todo settings"
              : target.parentId
                ? zh ? "添加子项" : "Add subtask"
                : zh ? "添加待办" : "New todo"}
          </h2>
          <button type="button" onClick={requestClose}
            className="flex h-7 w-7 items-center justify-center rounded-full transition hover:bg-[var(--ln-theme-surface-hover)]"
            style={{ color: "var(--ln-theme-text-secondary)" }}>
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-2">
          {/* 内容 */}
          <div className="mb-3">
            <label className={labelCls} style={labelStyle(draft.colorId, "var(--ln-theme-text-secondary)")}>
              {zh ? "内容" : "Content"}
            </label>
            <textarea
              autoFocus
              rows={2}
              className={inputCls + " resize-none"}
              style={inputStyle}
              value={draft.text}
              onChange={(e) => patch({ text: e.target.value })}
              placeholder={zh ? "待办内容…" : "What to do…"}
            />
          </div>

          {/* 备注 */}
          <div className="mb-3">
            <label className={labelCls} style={labelStyle(draft.colorId, "var(--ln-theme-text-secondary)")}>
              {zh ? "备注" : "Note"}
            </label>
            <textarea rows={2} className={inputCls + " resize-none"} style={inputStyle}
              value={draft.note} onChange={(e) => patch({ note: e.target.value })}
              placeholder={zh ? "备注…" : "Note…"} />
          </div>

          {/* 重要程度 */}
          <div className="mb-3">
            <label className={labelCls} style={labelStyle(draft.colorId, "var(--ln-theme-text-secondary)")}>
              {zh ? "重要程度" : "Priority"}
            </label>
            <div className="flex gap-1.5">
              {COLOR_IDS.map((c) => (
                <button key={c} type="button"
                  className={"flex-1 rounded-md border px-1 py-1 text-xs transition " + (draft.colorId === c ? "font-semibold" : "")}
                  style={{
                    color: draft.colorId === c ? todoDefaultColor(c) : "var(--ln-theme-text-secondary)",
                    borderColor: draft.colorId === c ? todoDefaultColor(c) : "var(--ln-theme-border)",
                    background: draft.colorId === c ? "var(--ln-theme-surface-active)" : "transparent",
                  }}
                  onClick={() => patch({ colorId: c })}
                >{zh ? COLOR_LABELS[c][0] : COLOR_LABELS[c][1]}</button>
              ))}
            </div>
          </div>

          {/* 截止时间（循环待办 = 整体截止时间，到期后重复不再触发） */}
          <div className="mb-3">
            <label className={labelCls} style={labelStyle(draft.colorId, "var(--ln-theme-text-secondary)")}>
              {recurring ? (zh ? "整体截止时间" : "Final due date") : zh ? "截止时间" : "Due date"}{dueLabel ? ` · ${dueLabel}` : ""}
            </label>
            <div className="flex flex-wrap gap-1.5">
              <QuickBtn label={zh ? "今天" : "Today"} onClick={() => patch(setDuePatch(buildDue(toDateInput(Date.now()), dueTimeValue), dueTimeValue))} />
              <QuickBtn label={zh ? "明天" : "Tomorrow"} onClick={() => { const d = new Date(); d.setDate(d.getDate() + 1); patch(setDuePatch(buildDue(toDateInput(d.getTime()), dueTimeValue), dueTimeValue)); }} />
              <QuickBtn label={zh ? "本周末" : "Weekend"} onClick={() => { const d = new Date(); const day = d.getDay(); d.setDate(d.getDate() + (day === 0 ? 0 : 7 - day)); patch(setDuePatch(buildDue(toDateInput(d.getTime()), dueTimeValue), dueTimeValue)); }} />
              <QuickBtn label={zh ? "清除" : "Clear"} onClick={() => patch(setDuePatch(0, ""))} />
            </div>
            <div className="mt-1.5 flex gap-1.5">
              <input type="date" className={inputCls} style={inputStyle}
                value={toDateInput(dueValue)}
                onChange={(e) => patch(setDuePatch(buildDue(e.target.value, dueTimeValue), dueTimeValue))} />
              <input type="time" className="w-[7.5rem] shrink-0 rounded-md border px-2 py-1.5 text-sm outline-none focus-visible:ring-1" style={inputStyle}
                value={dueTimeValue}
                placeholder={zh ? "默认" : "默认"}
                onChange={(e) => patch(setDuePatch(dueValue ? buildDue(toDateInput(dueValue), e.target.value) : 0, e.target.value))} />
            </div>
            <p className="mt-1 text-[11px]" style={{ color: "var(--ln-theme-text-muted)" }}>
              {recurring
                ? zh
                  ? "整体截止只提醒一次；截止日之前的轮次照常触发，过了截止重复不再触发。时间留空默认为每日刷新时间（" + dayBoundaryHour + " 点）"
                  : `Final due fires once; rounds before it still trigger, repeat stops after. Empty time defaults to daily reset (${dayBoundaryHour}:00)`
                : zh
                  ? `时间留空则默认为每日刷新时间（${dayBoundaryHour} 点）`
                  : `Empty time defaults to daily reset (${dayBoundaryHour}:00)`}
            </p>
          </div>

          {/* 循环 */}
          <div className="mb-3">
            <label className={labelCls} style={labelStyle(draft.colorId, "var(--ln-theme-text-secondary)")}>
              {zh ? "重复" : "Repeat"}
            </label>
            <div className="flex gap-1.5">
              {RECURRENCE_TYPES.map((r) => (
                <button key={r.id} type="button"
                  className={"flex-1 rounded-md border px-1 py-1 text-xs transition " + (draft.recurrenceType === r.id ? "font-semibold" : "")}
                  style={{
                    color: draft.recurrenceType === r.id ? "var(--ln-theme-text)" : "var(--ln-theme-text-secondary)",
                    borderColor: draft.recurrenceType === r.id ? "var(--ln-theme-text-muted)" : "var(--ln-theme-border)",
                    background: draft.recurrenceType === r.id ? "var(--ln-theme-surface-active)" : "transparent",
                  }}
                  onClick={() => setRecurrence(r.id)}
                >{zh ? r.zh : r.en}</button>
              ))}
            </div>
            {draft.isRecurring ? (
              <div className="mt-1.5 flex items-center gap-2 text-xs" style={{ color: "var(--ln-theme-text-secondary)" }}>
                <span>{zh ? "每" : "Every"}</span>
                <input type="number" min={1} className="w-14 rounded-md border px-1 py-0.5 text-center" style={inputStyle}
                  value={cfg.interval ?? 1} onChange={(e) => setInterval2(Number(e.target.value))} />
                <span>{draft.recurrenceType === "weekly" ? (zh ? "周的星期" : "week(s), days") : draft.recurrenceType === "monthly" ? (zh ? "个月的几号" : "month(s), day") : (zh ? "天" : "day(s)")}</span>
              </div>
            ) : null}
            {draft.isRecurring ? (
              <div className="mt-1.5 flex items-center gap-2 text-xs" style={{ color: "var(--ln-theme-text-secondary)" }}>
                <span>{zh ? "每轮时间" : "Time"}</span>
                <input type="time" className="rounded-md border px-1 py-0.5" style={inputStyle}
                  value={draft.recurTimeStr}
                  onChange={(e) => {
                    const v = e.target.value;
                    const next: RecurrenceConfigShape = { ...cfg };
                    if (v) next.time = v; else delete next.time;
                    patch({ recurTimeStr: v, recurrenceConfig: JSON.stringify(next) });
                  }} />
                <span>{zh ? `（留空默认每日刷新时间 ${dayBoundaryHour} 点）` : `(empty = daily reset ${dayBoundaryHour}:00)`}</span>
              </div>
            ) : null}
            {draft.recurrenceType === "weekly" ? (
              <div className="mt-1.5 flex gap-1">
                {WEEK_SHORT.map((w, day) => {
                  const on = (cfg.days ?? []).includes(day);
                  return (
                    <button key={day} type="button"
                      className={"flex-1 rounded border py-1 text-[11px] transition " + (on ? "font-semibold" : "")}
                      style={{
                        color: on ? "var(--ln-theme-text)" : "var(--ln-theme-text-muted)",
                        borderColor: on ? "var(--ln-theme-text-muted)" : "var(--ln-theme-border)",
                        background: on ? "var(--ln-theme-surface-active)" : "transparent",
                      }}
                      onClick={() => toggleDay(day)}>{w}</button>
                  );
                })}
              </div>
            ) : null}
            {draft.recurrenceType === "monthly" ? (
              <div className="mt-1.5 grid grid-cols-7 gap-1">
                {Array.from({ length: 31 }, (_, i) => i + 1).map((dom) => {
                  const on = (cfg.daysOfMonth ?? []).includes(dom);
                  return (
                    <button key={dom} type="button"
                      className={"rounded border py-0.5 text-[11px] transition " + (on ? "font-semibold" : "")}
                      style={{
                        color: on ? "var(--ln-theme-text)" : "var(--ln-theme-text-muted)",
                        borderColor: on ? "var(--ln-theme-text-muted)" : "var(--ln-theme-border)",
                        background: on ? "var(--ln-theme-surface-active)" : "transparent",
                      }}
                      onClick={() => toggleDayOfMonth(dom)}>{dom}</button>
                  );
                })}
              </div>
            ) : null}
          </div>

          {/* 独立提醒时间点 */}
          <div className="mb-3">
            <label className={labelCls} style={labelStyle(draft.colorId, "var(--ln-theme-text-secondary)")}>
              {zh ? "提醒时间" : "Reminder times"}
            </label>
            {draft.reminderStrs.map((v, idx) => (
              <div key={idx} className="mb-1.5">
                <div className="flex items-center gap-1.5">
                  <input type="datetime-local" className="w-48 shrink-0 rounded-md border px-2 py-1.5 text-sm outline-none focus-visible:ring-1" style={inputStyle}
                    value={v}
                    onChange={(e) => patch({
                      reminderStrs: draft.reminderStrs.map((x, i) => (i === idx ? e.target.value : x)),
                    })} />
                  <button type="button" aria-label={zh ? "移除" : "Remove"}
                    className="shrink-0 rounded px-1.5 py-1 text-xs transition hover:underline"
                    style={{ color: "var(--ln-theme-text-muted)" }}
                    onClick={() => patch({ reminderStrs: draft.reminderStrs.filter((_, i) => i !== idx) })}>✕</button>
                </div>
              </div>
            ))}
            <QuickBtn label={zh ? "＋ 添加提醒时间" : "+ Add reminder"}
              onClick={() => patch({ reminderStrs: [...draft.reminderStrs, ""] })} />
            <p className="mt-1 text-[11px]" style={{ color: "var(--ln-theme-text-muted)" }}>
              {zh ? "到点播放提示音，可添加多个" : "Plays a chime at each time; multiple allowed"}
            </p>
          </div>

          {/* 编辑模式附加项 */}
          {target.mode === "edit" ? (
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-medium" style={{ color: "var(--ln-theme-text-secondary)" }}>
                {zh ? "置顶" : "Pin"}
              </span>
              <button type="button"
                className="h-5 w-9 rounded-full p-0.5 transition"
                style={{ background: draft.pinned ? "var(--ln-theme-text-muted)" : "var(--ln-theme-surface-hover)" }}
                onClick={() => patch({ pinned: !draft.pinned })}
              >
                <span className={"block h-4 w-4 rounded-full transition-transform " + (draft.pinned ? "translate-x-4" : "")}
                  style={{ background: "var(--ln-theme-bg)" }} />
              </button>
            </div>
          ) : null}

          {/* 编辑模式：清单操作 */}
          {target.mode === "edit" && canListActions && onListAction ? (
            <div className="mb-3 flex gap-1.5">
              <QuickBtn label={zh ? "移动到清单" : "Move to list"} onClick={() => onListAction(target.id ?? "")} />
            </div>
          ) : null}
        </div>

        {/* 底部按钮 */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-t px-4 py-3"
          style={{ borderColor: "var(--ln-theme-border-light)" }}>
          {target.mode === "edit" && editTodo ? (
            <button type="button"
              className="rounded-md px-2 py-1.5 text-sm transition hover:bg-red-500/10"
              style={{ color: "var(--ln-theme-danger)" }}
              onClick={() => setConfirmDelete(true)}>
              {zh ? "删除" : "Delete"}</button>
          ) : <span />}
          <div className="flex gap-2">
            <button type="button"
              className="rounded-md px-3 py-1.5 text-sm transition hover:bg-[var(--ln-theme-surface-hover)]"
              style={{ color: "var(--ln-theme-text-secondary)", background: "var(--ln-theme-surface-hover)" }}
              onClick={requestClose}>{zh ? "取消" : "Cancel"}</button>
            <button type="button"
              className="rounded-md bg-[var(--ln-theme-accent)] px-3 py-1.5 text-sm text-[var(--ln-theme-accent-contrast)] transition hover:bg-[var(--ln-theme-accent-hover)]"
              onClick={handleSave}>{zh ? "保存" : "Save"}</button>
          </div>
        </div>
      </div>

      <ConfirmDialog open={confirmDiscard} title={zh ? "放弃未保存的修改？" : "Discard changes?"}
        message={zh ? "有改动尚未保存，确定关闭吗？" : "You have unsaved changes."}
        confirmLabel={zh ? "放弃" : "Discard"} cancelLabel={zh ? "继续编辑" : "Keep editing"}
        onConfirm={() => { setConfirmDiscard(false); onClose(); }}
        onCancel={() => setConfirmDiscard(false)} />
      <ConfirmDialog open={confirmDelete} title={zh ? "删除这条待办？" : "Delete this todo?"}
        message={zh ? "其下的子项、孙项也会一并删除。" : "Its subtasks will be deleted too."}
        confirmLabel={zh ? "删除" : "Delete"} cancelLabel={zh ? "取消" : "Cancel"}
        onConfirm={() => { if (editTodo) deleteTodo(editTodo.id); setConfirmDelete(false); onClose(); }}
        onCancel={() => setConfirmDelete(false)} />
    </div>,
    document.body,
  );
}

function QuickBtn({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button"
      className="rounded-md border px-2 py-1 text-xs transition hover:bg-[var(--ln-theme-surface-hover)]"
      style={{ color: "var(--ln-theme-text-secondary)", borderColor: "var(--ln-theme-border)" }}
      onClick={onClick}>{label}</button>
  );
}



const inputStyle: React.CSSProperties = {
  background: "var(--ln-theme-surface)",
  color: "var(--ln-theme-text)",
  borderColor: "var(--ln-theme-border)",
};

function labelStyle(_colorId: TodoColorId, fallback: string): React.CSSProperties {
  return { color: fallback };
}
