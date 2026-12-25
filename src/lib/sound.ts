/**
 * 提醒提示音。
 *
 * 音频来源（按优先级）：
 * 1. 安装包释放的资源文件：<程序同级目录>/sounds/sounds.wav —— 直接替换同名文件即可换音效，无需重新构建
 * 2. 开发回退：前端 public/sounds.wav
 */
import { convertFileSrc } from "@tauri-apps/api/core";
import { resolveResource } from "@tauri-apps/api/path";

let el: HTMLAudioElement | null = null;
let srcPromise: Promise<string> | null = null;
let unlocked = false;

function getSrc(): Promise<string> {
  if (!srcPromise) {
    srcPromise = (async () => {
      try {
        const p = await resolveResource("sounds/sounds.wav");
        return convertFileSrc(p);
      } catch {
        return "/sounds.wav";
      }
    })();
  }
  return srcPromise;
}

function getEl(): HTMLAudioElement {
  if (!el) {
    el = new Audio("/sounds.wav");
    el.preload = "auto";
    void getSrc().then((src) => {
      if (el && src && !el.src.endsWith(src)) el.src = src;
    });
  }
  return el;
}

/** 首次用户交互时解锁自动播放限制（静音播一帧） */
export function unlockReminderAudio() {
  if (unlocked) return;
  const a = getEl();
  const tryUnlock = () => {
    a.volume = 0;
    void a.play().then(() => {
      a.pause();
      a.currentTime = 0;
      a.volume = 1;
      unlocked = true;
    }).catch(() => {
      a.volume = 1;
    });
  };
  if (a.readyState >= 2) tryUnlock();
  else a.addEventListener("canplaythrough", tryUnlock, { once: true });
}

/** 播放提示音 */
export function playReminderChime() {
  const a = getEl();
  try {
    a.currentTime = 0;
  } catch {
    /* 未加载完成时 seek 会抛错，忽略 */
  }
  void a.play().catch(() => {
    /* 自动播放被拦截时静默失败；下次交互会解锁 */
  });
}
