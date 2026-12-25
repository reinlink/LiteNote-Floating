import { useEffect, useRef } from "react";
import { resolveStoredFullSize, setWindowLogicalSize } from "@/lib/focusWindowSize";
import { useSettingsStore } from "@/stores/settingsStore";

/**
 * 悬浮球模式窗口尺寸：进入时缩为小球尺寸；退出时单次恢复完整尺寸。
 * 球 → 主界面的丝滑展开由 CSS clip-path 解锁动画承担（ln-ball-reveal），
 * 窗口本身只做一次 resize，避免逐台阶刷新观感。
 */
export function useWidgetBallSize(focusMode: boolean, ready: boolean): void {
  const fullW = useSettingsStore((s) => s.fullWindowWidth);
  const fullH = useSettingsStore((s) => s.fullWindowHeight);
  const prev = useRef<boolean | null>(null);

  useEffect(() => {
    if (!ready) return;
    const was = prev.current;
    prev.current = focusMode;
    // 进入悬浮球的尺寸由 WidgetBall 的 layout effect 负责（含卡片自适应）
    if (!focusMode && was === true) {
      void setWindowLogicalSize(resolveStoredFullSize(fullW, fullH));
    }
  }, [focusMode, ready, fullW, fullH]);
}
