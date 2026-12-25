import { useState } from "react";
import type { Locale } from "@/i18n";
import type { MessageKey } from "@/i18n/messages";
import { t } from "@/i18n";
import { computeFirstOccurrence } from "@/lib/recurrence";
import type { RecurrenceType } from "@/types/todo";

interface RecurrencePickerProps {
  locale: Locale;
  open: boolean;
  recurrenceType: RecurrenceType;
  onConfirm: (type: RecurrenceType, config: string, dueDate: number) => void;
  onCancel: () => void;
}

const WEEKDAYS_ZH = ["日", "一", "二", "三", "四", "五", "六"];
const WEEKDAYS_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function RecurrencePicker({
  locale,
  open,
  recurrenceType,
  onConfirm,
  onCancel,
}: RecurrencePickerProps) {
  const now = new Date();
  const [hour, setHour] = useState(now.getHours());
  const [minute, setMinute] = useState(0);
  const [weekdays, setWeekdays] = useState<number[]>([now.getDay()]);
  const [daysOfMonth, setDaysOfMonth] = useState<number[]>([now.getDate()]);

  if (!open) return null;

  const mk = (key: MessageKey) => t(locale, key);
  const isZh = locale === "zh-CN";
  const wdLabels = isZh ? WEEKDAYS_ZH : WEEKDAYS_EN;

  const toggleWeekday = (d: number) => {
    setWeekdays((prev) =>
      prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort((a, b) => a - b),
    );
  };
  const toggleDayOfMonth = (d: number) => {
    setDaysOfMonth((prev) =>
      prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort((a, b) => a - b),
    );
  };

  const handleConfirm = () => {
    // 每轮触发时间存入循环配置；日期由规则（每几天/每周几/每月几号）决定
    const time = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
    let config: Record<string, unknown> = { interval: 1, time };
    if (recurrenceType === "weekly") {
      config = { interval: 1, days: weekdays, time };
    } else if (recurrenceType === "monthly") {
      config = { interval: 1, daysOfMonth, time };
    }
    const configJson = JSON.stringify(config);
    const dueDate = computeFirstOccurrence(recurrenceType, configJson, 0);
    onConfirm(recurrenceType, configJson, dueDate);
  };

  const btnBase =
    "inline-flex h-8 w-8 items-center justify-center rounded-md border text-sm transition";
  const btnActive =
    `${btnBase} border-[var(--ln-theme-accent)] bg-[var(--ln-theme-accent-soft-bg)] text-[var(--ln-theme-accent)]`;
  const btnNormal =
    `${btnBase} border-[var(--ln-theme-border)] text-[var(--ln-theme-text-secondary)] hover:bg-[var(--ln-theme-surface-hover)]`;
  const btnBaseSm =
    "inline-flex h-7 w-full items-center justify-center rounded border text-xs transition";
  const btnActiveSm =
    `${btnBaseSm} border-[var(--ln-theme-accent)] bg-[var(--ln-theme-accent-soft-bg)] text-[var(--ln-theme-accent)]`;
  const btnNormalSm =
    `${btnBaseSm} border-[var(--ln-theme-border)] text-[var(--ln-theme-text-secondary)] hover:bg-[var(--ln-theme-surface-hover)] disabled:opacity-40 disabled:hover:bg-transparent`;

  const hourOptions = Array.from({ length: 24 }, (_, i) => i);
  const minOptions = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];

  return (
    <div
      className="fixed inset-0 z-[170] flex items-center justify-center bg-black/30"
      onClick={onCancel}
    >
      <div
        className="mx-4 w-80 max-w-[22rem] rounded-xl border border-[var(--ln-theme-border)] bg-[var(--ln-theme-surface)] p-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="mb-3 text-sm font-semibold text-[var(--ln-theme-text)]">
          {mk(`recurTitle${recurrenceType.charAt(0).toUpperCase() + recurrenceType.slice(1)}` as MessageKey)}
        </h3>

        {/* 每周：星期多选 */}
        {recurrenceType === "weekly" ? (
          <div className="mb-3">
            <div className="mb-1.5 text-xs text-[var(--ln-theme-text-muted)]">{mk("recurPickDay")}</div>
            <div className="flex gap-1">
              {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                <button
                  key={d}
                  type="button"
                  className={weekdays.includes(d) ? btnActive : btnNormal}
                  onClick={() => toggleWeekday(d)}
                >
                  {wdLabels[d]}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {/* 每月：日期多选网格 */}
        {recurrenceType === "monthly" ? (
          <div className="mb-3">
            <div className="mb-1.5 flex items-center justify-between text-xs text-[var(--ln-theme-text-muted)]">
              <span>{mk("recurPickDayOfMonth")}</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="text-[var(--ln-theme-accent)] hover:underline"
                  onClick={() => setDaysOfMonth(Array.from({ length: 31 }, (_, i) => i + 1))}
                >
                  {isZh ? "全选" : "All"}
                </button>
                <button
                  type="button"
                  className="text-[var(--ln-theme-text-muted)] hover:underline"
                  onClick={() => setDaysOfMonth([])}
                >
                  {isZh ? "清空" : "Clear"}
                </button>
              </div>
            </div>
            <div className="grid grid-cols-7 gap-1">
              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                <button
                  key={d}
                  type="button"
                  className={daysOfMonth.includes(d) ? btnActiveSm : btnNormalSm}
                  onClick={() => toggleDayOfMonth(d)}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {/* 时间选择 */}
        <div className="mb-1">
          <div className="mb-1.5 text-xs text-[var(--ln-theme-text-muted)]">{mk("recurPickTime")}</div>
          <div className="flex items-center gap-2">
            <select
              value={hour}
              onChange={(e) => setHour(parseInt(e.target.value, 10))}
              className="rounded-lg border border-[var(--ln-theme-border)] px-2 py-1.5 text-sm text-[var(--ln-theme-text)] focus:border-[var(--ln-theme-accent)] focus:outline-none"
            >
              {hourOptions.map((h) => (
                <option key={h} value={h}>
                  {String(h).padStart(2, "0")}
                </option>
              ))}
            </select>
            <span className="text-sm text-[var(--ln-theme-text-muted)]">:</span>
            <select
              value={minute}
              onChange={(e) => setMinute(parseInt(e.target.value, 10))}
              className="rounded-lg border border-[var(--ln-theme-border)] px-2 py-1.5 text-sm text-[var(--ln-theme-text)] focus:border-[var(--ln-theme-accent)] focus:outline-none"
            >
              {minOptions.map((m) => (
                <option key={m} value={m}>
                  {String(m).padStart(2, "0")}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            className="rounded-lg bg-[var(--ln-theme-surface-hover)] px-3 py-1.5 text-sm text-[var(--ln-theme-text-secondary)] hover:bg-[var(--ln-theme-surface-active)]"
            onClick={onCancel}
          >
            {mk("cancel")}
          </button>
          <button
            type="button"
            disabled={
              (recurrenceType === "weekly" && weekdays.length === 0) ||
              (recurrenceType === "monthly" && daysOfMonth.length === 0)
            }
            className="rounded-lg bg-[var(--ln-theme-accent)] px-3 py-1.5 text-sm text-[var(--ln-theme-accent-contrast)] hover:bg-[var(--ln-theme-accent-hover)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-[var(--ln-theme-accent)]"
            onClick={handleConfirm}
          >
            {mk("confirm")}
          </button>
        </div>
      </div>
    </div>
  );
}
