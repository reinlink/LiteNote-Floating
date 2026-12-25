import { useEffect, useLayoutEffect } from "react";
import { listen } from "@tauri-apps/api/event";
import { playReminderChime, unlockReminderAudio } from "@/lib/sound";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { WidgetShell } from "@/components/widget/WidgetShell";
import { ReminderWindow } from "@/components/window/ReminderWindow";
import { useAppInit } from "@/hooks/useAppInit";
import { requestBallExpand } from "@/lib/widgetBallShared";
import { isWindows, keyEventToShortcut, shortcutsMatch } from "@/lib/shortcuts";
import { useSettingsStore } from "@/stores/settingsStore";

function App() {
  // 提醒弹窗窗口（?window=reminder）不挂载主应用，主题等不用关心
  const isReminderWindow =
    new URLSearchParams(window.location.search).get("window") === "reminder";

  if (isReminderWindow) {
    return (
      <ErrorBoundary>
        <ReminderWindow />
      </ErrorBoundary>
    );
  }

  return <MainApp />;
}

function MainApp() {
  useAppInit(true);

  const theme = useSettingsStore((s) => s.theme);
  const locked = useSettingsStore((s) => s.locked);

  useEffect(() => {
    if (!isWindows()) return;

    const handleShortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !document.hasFocus()) return;
      const shortcut = keyEventToShortcut(event);
      if (!shortcut) return;

      // Suppress WebView2's system print shortcut even when LiteNote has no binding for it.
      if (shortcutsMatch("Ctrl+Shift+P", shortcut)) event.preventDefault();

      const settings = useSettingsStore.getState();
      if (event.isComposing || !settings.initialized) return;

      if (shortcutsMatch(settings.shortcutFocusMode, shortcut)) {
        event.preventDefault();
        if (!event.repeat) {
          if (settings.focusMode) {
            // 球 → 主界面：复用球点击的展开路径（reveal 动画 + 角定位 + 钳制）
            if (!requestBallExpand()) settings.setFocusMode(false);
          } else {
            settings.setFocusMode(true);
          }
        }
      } else if (shortcutsMatch(settings.shortcutPin, shortcut)) {
        event.preventDefault();
        if (!event.repeat) settings.setAlwaysOnTop(!settings.alwaysOnTop);
      }
    };

    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  // 提醒提示音：Rust 轮询到点 / 全局「提示音」模式都会发这个事件
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    listen("reminder-sound", () => playReminderChime()).then((fn) => {
      unlisten = fn;
    });
    return () => unlisten?.();
  }, []);

  // 首次交互解锁音频自动播放限制
  useEffect(() => {
    const unlock = () => unlockReminderAudio();
    window.addEventListener("pointerdown", unlock, { once: true });
    return () => window.removeEventListener("pointerdown", unlock);
  }, []);

  // 绑定 data-theme 到 html 根节点
  useLayoutEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  // 锁定状态：给根节点加 ln-locked，由 CSS 关闭窗口拖拽
  useEffect(() => {
    document.documentElement.classList.toggle("ln-locked", locked);
  }, [locked]);

  return (
    <ErrorBoundary>
      <WidgetShell />
    </ErrorBoundary>
  );
}

export default App;
