import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Locale } from "@/i18n";
import type { TodoColorId, TodoItem } from "@/types/todo";
import { LogicalPosition } from "@tauri-apps/api/dpi";
import { availableMonitors, getCurrentWindow } from "@tauri-apps/api/window";
import { resolveStoredFullSize, setWindowLogicalSize } from "@/lib/focusWindowSize";
import {
  BALL_ONLY_SIZE,
  CARD_WIDTH,
  MARGIN,
  PANEL_WIDTH,
  ballOffset,
  computeExpandTarget,
  getBallAnchor,
  registerBallExpandHandler,
  setBallAnchor,
  type Dir,
} from "@/lib/widgetBallShared";
import { formatDueDate } from "@/lib/dueDate";
import { todoDefaultColor } from "@/lib/todoImportanceColors";
import { useSettingsStore } from "@/stores/settingsStore";
import { useNow } from "@/hooks/useNow";

const LEVEL_RANK: Record<TodoColorId, number> = { urgent: 0, important: 1, attention: 2, none: 3 };
const CARD_HEIGHT = 48;
const CARD_GAP = 4;
const MAX_CARDS = 8;
const EDGE_PAD = 8;

interface Props {
  locale: Locale;
  todos: TodoItem[];
  onExpand: () => void;
}

/** 卡片容器位置（球占一侧，卡片占另一侧） */
function cardsPos(dir: Dir): { left: number; top: number } {
  const left = dir === "br" || dir === "tr" ? MARGIN : 0;
  const top = dir === "br" || dir === "bl" ? BALL_ONLY_SIZE + 4 : 0;
  return { left, top };
}

/** 四象限弹出方向：哪侧空间不足就往反侧弹 */
function dirFor(bx: number, by: number, mon: { x: number; y: number; width: number; height: number }, cardsH: number, cur: Dir): Dir {
  const spaceRight = mon.x + mon.width - bx;
  const spaceDown = mon.y + mon.height - by;
  const needRight = PANEL_WIDTH + EDGE_PAD;
  const needDown = BALL_ONLY_SIZE + 4 + cardsH + EDGE_PAD;
  // 迟滞：阈值内外各留 48px 缓冲，抑制边界附近的来回翻转鬼畜
  const HYST = 48;
  const hLeftNow = cur === "bl" || cur === "tl";
  const vUpNow = cur === "tr" || cur === "tl";
  const hLeft = hLeftNow ? spaceRight < needRight + HYST : spaceRight < needRight - HYST;
  const vUp = vUpNow ? spaceDown < needDown + HYST : spaceDown < needDown - HYST;
  if (vUp) return hLeft ? "tl" : "tr";
  return hLeft ? "bl" : "br";
}

/**
 * 悬浮球：常驻小球；到点待办自动弹出在球侧（方向随边界四象限自适应，翻转带过渡）。
 */
export function WidgetBall({ locale, todos, onExpand }: Props) {
  const zh = locale === "zh-CN";
  const theme = useSettingsStore((s) => s.theme);
  const advUrgent = useSettingsStore((s) => s.ballAdvUrgentH);
  const advImportant = useSettingsStore((s) => s.ballAdvImportantH);
  const advAttention = useSettingsStore((s) => s.ballAdvAttentionH);
  const advNormal = useSettingsStore((s) => s.ballAdvNormalH);
  const fullW = useSettingsStore((s) => s.fullWindowWidth);
  const fullH = useSettingsStore((s) => s.fullWindowHeight);
  const advanceHours: Record<TodoColorId, number> = {
    urgent: advUrgent, important: advImportant, attention: advAttention, none: advNormal,
  };
  const nowTick = useNow(15_000);

  const cards = useMemo(() => {
    const byRank = (a: TodoItem, b: TodoItem) =>
      LEVEL_RANK[a.colorId] - LEVEL_RANK[b.colorId] ||
      (a.dueDate || Number.MAX_SAFE_INTEGER) - (b.dueDate || Number.MAX_SAFE_INTEGER);
    // 自动弹出：重要程度提前量窗口内的到期待办
    const auto = todos
      .filter((t) => {
        if (t.completed || t.ballPopup || t.dueDate <= 0) return false;
        const h = advanceHours[t.colorId];
        return h > 0 && t.dueDate - nowTick <= h * 3_600_000;
      })
      .sort(byRank);
    // 手动弹出（备注气泡里设置）：未完成期间常驻球侧，永远排在自动弹出之后
    const manual = todos.filter((t) => !t.completed && t.ballPopup).sort(byRank);
    return [...auto, ...manual].slice(0, MAX_CARDS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todos, advUrgent, advImportant, advAttention, advNormal, nowTick]);

  const cardsH = cards.length * (CARD_HEIGHT + CARD_GAP) + 4;
  // 尺寸定死：无卡片 68×68；有卡片宽 240、高由卡片数算出（上限 560）
  const windowH = cards.length === 0 ? BALL_ONLY_SIZE : Math.min(560, BALL_ONLY_SIZE + 4 + cardsH);
  const frameW = cards.length === 0 ? BALL_ONLY_SIZE : PANEL_WIDTH;

  const [direction, setDirection] = useState<Dir>("br");
  const [cardAnim, setCardAnim] = useState<"none" | "hide" | "show">("none");
  const ballScreenRef = useRef<{ x: number; y: number } | null>(null);
  const scaleFactorRef = useRef<number | null>(null);
  type Rect = { x: number; y: number; width: number; height: number; work?: Rect };
  // 全部显示器的逻辑矩形（多屏感知：跨屏拖动时按落点屏钳制）
  const monitorsRef = useRef<Rect[]>([]);
  const monitorRef = useRef<Rect | null>(null);
  const monitorKeyRef = useRef<string>("");
  const directionRef = useRef<Dir>("br");
  const winPosRef = useRef<{ x: number; y: number } | null>(null);
  // 程序化 setPosition 的 echo 抑制窗（避免 onMoved 用错帧/错偏移污染状态）
  const skipMovesUntilRef = useRef(0);
  const frameRef = useRef<"ball" | "full">("ball");

  const syncMonitors = async () => {
    try {
      const ms = await availableMonitors();
      monitorsRef.current = ms.map((m) => {
        const p = m.position.toLogical(m.scaleFactor);
        const s = m.size.toLogical(m.scaleFactor);
        const wp = m.workArea.position.toLogical(m.scaleFactor);
        const ws = m.workArea.size.toLogical(m.scaleFactor);
        return { x: p.x, y: p.y, width: s.width, height: s.height, work: { x: wp.x, y: wp.y, width: ws.width, height: ws.height } };
      });
    } catch {
      /* 保留旧缓存 */
    }
  };

  /** 落点所在的显示器（屏外盲兜底优先已采纳屏，避免误adopt副屏） */
  const monitorAt = (bx: number, by: number): Rect | null => {
    const list = monitorsRef.current;
    return (
      list.find((m) => bx >= m.x && bx < m.x + m.width && by >= m.y && by < m.y + m.height) ??
      monitorRef.current ??
      list[0] ??
      null
    );
  };

  /** 把窗口位置钳进指定显示器矩形 */
  const clampWithin = (pos: { x: number; y: number }, w: number, h: number, m: Rect) => {
    const maxX = m.x + Math.max(0, m.width - w);
    const maxY = m.y + Math.max(0, m.height - h);
    return {
      x: Math.max(m.x, Math.min(pos.x, maxX)),
      y: Math.max(m.y, Math.min(pos.y, maxY)),
    };
  };

  const clampWin = (pos: { x: number; y: number }, w: number, h: number) => {
    const m = monitorRef.current;
    if (!m) return pos;
    return clampWithin(pos, w, h, m);
  };

  /** 球心保持在工作区内（窗口钳进全屏后球可能被任务栏遮）：整体平移窗口目标位补偿 */
  const keepBallInWork = (target: { x: number; y: number }, offset: { x: number; y: number }) => {
    const w = monitorRef.current?.work;
    if (!w) return target;
    const pad = 32 + MARGIN;
    const b = { x: target.x + offset.x + 32, y: target.y + offset.y + 32 };
    const cbx = Math.min(Math.max(b.x, w.x + pad), w.x + w.width - pad);
    const cby = Math.min(Math.max(b.y, w.y + pad), w.y + w.height - pad);
    return { x: target.x + (cbx - b.x), y: target.y + (cby - b.y) };
  };

  /** 切换钳制目标屏（值比较，避免引用抖动） */
  const adoptMonitor = (m: Rect | null) => {
    if (!m) return;
    const key = `${m.x},${m.y},${m.width},${m.height}`;
    if (monitorKeyRef.current !== key) {
      monitorKeyRef.current = key;
      monitorRef.current = m;
    }
  };

  // 重新锚定：把窗口摆到「记录的球屏幕位」对应位置（布局 effect 与恢复后的 init 共用）
  const anchorWindowRef = useRef<() => void>(() => {});
  anchorWindowRef.current = () => {
    const ball = ballScreenRef.current;
    if (!ball) return;
    const offset = ballOffset(directionRef.current, windowH);
    // 球心 = 窗口位 + offset + 32（按钮 64px 的中心），反推窗口位须减回 32
    const target = keepBallInWork(clampWin({ x: ball.x - offset.x - 32, y: ball.y - offset.y - 32 }, frameW, windowH), offset);
    winPosRef.current = target;
    skipMovesUntilRef.current = performance.now() + 300;
    void getCurrentWindow().setPosition(new LogicalPosition(target.x, target.y));
  };

  // 拖动后校验：拖拽期间 setPosition 与系统拖拽循环竞态必输，松手后最终位置可能在屏外
  // （方向刚翻转时最危险——球位于窗口远端）；移动停止后重查真实窗口位置，把球拉回屏内。
  // 计时器与窗口高度走组件级 ref：onMoved effect 会随方向/卡片变化重订阅，组件级计时器不能被连带误杀。
  const windowHRef = useRef(windowH);
  windowHRef.current = windowH;
  const validateTimerRef = useRef<number | undefined>(undefined);
  useEffect(() => () => { window.clearTimeout(validateTimerRef.current); }, []);
  const validateBallOnScreen = async (afterPass = false) => {
    if (frameRef.current !== "ball") return;
    const m = monitorRef.current;
    if (!m) return;
    const sf = scaleFactorRef.current ?? 1;
    let pos: { x: number; y: number };
    try {
      pos = (await getCurrentWindow().outerPosition()).toLogical(sf);
    } catch {
      return;
    }
    // 以真实窗口尺寸钳制：宽度可能被外部改动过，假设值会让拉回差一截
    let winW = PANEL_WIDTH;
    let winH = windowHRef.current;
    try {
      const s = (await getCurrentWindow().outerSize()).toLogical(sf);
      if (s.width > 0 && s.height > 0) { winW = s.width; winH = s.height; }
    } catch { /* 回退假设尺寸 */ }
    const offset = ballOffset(directionRef.current, winH);
    const pad = 32 + MARGIN;
    const rawBall = { x: pos.x + offset.x + 32, y: pos.y + offset.y + 32 };
    const wa = m.work ?? m;
    const bx = Math.min(Math.max(rawBall.x, wa.x + pad), wa.x + wa.width - pad);
    const by = Math.min(Math.max(rawBall.y, wa.y + pad), wa.y + wa.height - pad);
    const target = keepBallInWork(clampWin({ x: bx - offset.x - 32, y: by - offset.y - 32 }, winW, winH), offset);
    if (Math.abs(pos.x - target.x) <= 1 && Math.abs(pos.y - target.y) <= 1) return;
    ballScreenRef.current = { x: target.x + offset.x + 32, y: target.y + offset.y + 32 };
    winPosRef.current = target;
    skipMovesUntilRef.current = performance.now() + 300;
    void getCurrentWindow().setPosition(new LogicalPosition(target.x, target.y));
    // 复核一遍：个别迟到写入（锚定/重排 race）会盖掉本次校正，450ms 后仍偏则再校一次（单轮）
    if (!afterPass) {
      window.setTimeout(() => { void validateBallOnScreen(true); }, 450);
    }
  };
  const scheduleValidate = () => {
    window.clearTimeout(validateTimerRef.current);
    validateTimerRef.current = window.setTimeout(() => { void validateBallOnScreen(); }, 220);
  };

  // 缩回编排：挂载即隐藏卡片，球延迟弹出后 clip 逐行揭开
  useLayoutEffect(() => {
    if (cards.length > 0) setCardAnim("show");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 尺寸 + 锚定：方向/卡片数变化时重排窗口，保持球的屏幕位置不变
  useLayoutEffect(() => {
    const size = { width: frameW, height: windowH };
    void setWindowLogicalSize(size);
    const offset = ballOffset(directionRef.current, windowH);
    document.documentElement.style.setProperty("--ln-rx", `${offset.x + 32}px`);
    document.documentElement.style.setProperty("--ln-ry", `${offset.y + 32}px`);
    frameRef.current = "ball";
    anchorWindowRef.current();
  }, [cards.length, windowH, direction]);

  // 任意路径展开（球卸载）时兜底保存恢复锚到模块级：球屏幕位 + 方向（钳进屏内，别存屏外位）
  useEffect(() => () => {
    const ball = ballScreenRef.current;
    if (ball) {
      const m = monitorRef.current;
      const pad = 32 + MARGIN;
      const b = m
        ? {
            x: Math.min(Math.max(ball.x, m.x + pad), m.x + m.width - pad),
            y: Math.min(Math.max(ball.y, m.y + pad), m.y + m.height - pad),
          }
        : ball;
      setBallAnchor({ ball: b, dir: directionRef.current });
    }
  }, []);

  // 球态窗口不可调尺寸：拖拽时误抓隐形边缘会改宽，污染后续所有钳制假设
  useEffect(() => {
    const win = getCurrentWindow();
    void win.setResizable(false);
    return () => { void win.setResizable(true); };
  }, []);

  // 初始化：读到真实窗口位置后做缩回恢复比对；无锚（或主界面已移动）时按当前窗口位判向
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const win = getCurrentWindow();
      await syncMonitors();
      if (cancelled) return;
      const sf = await win.scaleFactor();
      scaleFactorRef.current = sf;
      const pos = (await win.outerPosition()).toLogical(sf);
      winPosRef.current = pos;
      if (cancelled) return;
      // 缩回恢复：主界面自展开以来位移 ≤10px 时，球回到展开前的屏幕位置与方向
      const anchor = getBallAnchor();
      if (anchor) {
        const target = resolveStoredFullSize(fullW, fullH);
        const mon = monitorAt(anchor.ball.x, anchor.ball.y);
        const expWin = computeExpandTarget(anchor.ball, anchor.dir, target, mon);
        if (Math.abs(pos.x - expWin.tx) <= 10 && Math.abs(pos.y - expWin.ty) <= 10) {
          ballScreenRef.current = { x: anchor.ball.x, y: anchor.ball.y };
          adoptMonitor(mon);
          // 方向一并恢复：否则锚定钳制会按默认 br 布局把贴边球推回屏内
          if (anchor.dir !== directionRef.current) {
            directionRef.current = anchor.dir;
            setDirection(anchor.dir);
          }
          anchorWindowRef.current();
          return;
        }
      }
      const offset = ballOffset(directionRef.current, windowH);
      const ball = { x: pos.x + offset.x + 32, y: pos.y + offset.y + 32 };
      ballScreenRef.current = ball;
      const mon = monitorAt(ball.x, ball.y);
      if (mon && !cancelled) {
        adoptMonitor(mon);
        const clamped = keepBallInWork(clampWin(pos, frameW, windowH), offset);
        if (clamped.x !== pos.x || clamped.y !== pos.y) {
          await win.setPosition(new LogicalPosition(clamped.x, clamped.y));
          winPosRef.current = clamped;
          ballScreenRef.current = { x: clamped.x + offset.x + 32, y: clamped.y + offset.y + 32 };
        }
        const b = ballScreenRef.current ?? ball;
        const next = dirFor(b.x, b.y, mon, cardsH, directionRef.current);
        if (next !== directionRef.current) {
          directionRef.current = next;
          setDirection(next);
        }
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 拖拽移动：实时更新球屏幕位置并按边界重判方向
  useEffect(() => {
    const win = getCurrentWindow();
    const un = win.onMoved(({ payload }) => {
      // 每次移动都排校验（含 echo 抑制窗内）：抑制窗吞掉的若是真实微移，
      // 旧逻辑直接 return 就没人再排校验，松手后窗口停在屏外
      scheduleValidate();
      // 程序化移动的 echo：跳过，避免用错帧污染状态
      if (performance.now() < skipMovesUntilRef.current) return;
      const sf = scaleFactorRef.current ?? 1;
      const raw = payload.toLogical(sf);
      const curMon0 = monitorAt(raw.x + 32, raw.y + 32);
      adoptMonitor(curMon0);
      const offset = ballOffset(directionRef.current, windowH);
      const rawBall = { x: raw.x + offset.x + 32, y: raw.y + offset.y + 32 };
      let m = monitorAt(rawBall.x, rawBall.y);
      const curMon = monitorRef.current;
      // 跨屏交接防抖：落点深入新屏 24px 才切换，否则保持当前屏
      if (
        m && curMon &&
        (m.x !== curMon.x || m.y !== curMon.y || m.width !== curMon.width || m.height !== curMon.height)
      ) {
        const insideNew =
          rawBall.x >= m.x + 24 && rawBall.x < m.x + m.width - 24 &&
          rawBall.y >= m.y + 24 && rawBall.y < m.y + m.height - 24;
        if (!insideNew) m = curMon;
      }
      adoptMonitor(m);
      // 拖拽中不再逐事件钳制 setPosition：原生拖拽循环里它必输，只留 stutter 观感，
      // 还和校验/锚定互相盖位（落点偏内元凶）；一致性由松手后的校验兜底
      winPosRef.current = raw;
      const ball = { x: raw.x + offset.x + 32, y: raw.y + offset.y + 32 };
      ballScreenRef.current = ball;
      scheduleValidate();
      if (!m) return;
      const next = dirFor(rawBall.x, rawBall.y, m, cardsH, directionRef.current);
      if (next !== directionRef.current) {
        directionRef.current = next;
        setDirection(next);
      }
    });
    // 松手即排校验：原生拖拽循环结束后可能不再有 Moved 事件
    const onUp = () => scheduleValidate();
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      un.then((fn) => fn());
    };
  }, [direction, windowH, cardsH]);

  const doExpand = useCallback(async () => {
    const target = resolveStoredFullSize(fullW, fullH);
    const win = getCurrentWindow();
    skipMovesUntilRef.current = performance.now() + 600;
    const winPos = winPosRef.current ?? { x: 0, y: 0 };
    const offset = ballOffset(direction, windowH);
    const centerX = winPos.x + offset.x + 32;
    const centerY = winPos.y + offset.y + 32;
    const mon = monitorRef.current;
    // 恢复锚安全网：球心钳进屏内再存锚（拖拽竞态可能把球甩出屏，屏外位不该成为锚）
    const pad = 32 + MARGIN;
    const anchorBall = mon
      ? {
          x: Math.min(Math.max(centerX, mon.x + pad), mon.x + mon.width - pad),
          y: Math.min(Math.max(centerY, mon.y + pad), mon.y + mon.height - pad),
        }
      : { x: centerX, y: centerY };
    // 展开起点角跟随球所在角（共享落位函数）
    const { tx, ty, rx, ry } = computeExpandTarget(anchorBall, direction, target, mon);
    document.documentElement.style.setProperty("--ln-rx", `${rx}px`);
    document.documentElement.style.setProperty("--ln-ry", `${ry}px`);
    // 先切换主界面（球与卡片同帧卸载，杜绝重定位跳变可见），再落位窗口
    onExpand();
    if (tx !== winPos.x || ty !== winPos.y) {
      await win.setPosition(new LogicalPosition(tx, ty));
    }
    await setWindowLogicalSize(target);
    winPosRef.current = { x: tx, y: ty };
    frameRef.current = "full";
    setBallAnchor({ ball: anchorBall, dir: directionRef.current });
  }, [direction, windowH, fullW, fullH, onExpand]);

  const handleExpand = useCallback(() => {
    if (cards.length > 0 && cardAnim === "none") {
      setCardAnim("hide");
      return;
    }
    void doExpand();
  }, [cards.length, cardAnim, doExpand]);

  // 快捷键复用点击展开路径：挂载注册、卸载注销
  useEffect(() => {
    registerBallExpandHandler(handleExpand);
    return () => registerBallExpandHandler(null);
  }, [handleExpand]);

  const offset = ballOffset(direction, windowH);
  const cp = cardsPos(direction);
  const cardsOnTop = direction === "tr" || direction === "tl";
  const flipTransition = "left 240ms cubic-bezier(0.3, 0, 0.4, 1), top 240ms cubic-bezier(0.3, 0, 0.4, 1)";

  return (
    <div className="relative h-full w-full">
      <button
        type="button"
        data-tauri-drag-region
        aria-label={zh ? "悬浮球：展开主界面" : "Floating ball: expand"}
        className="absolute flex h-16 w-16 items-center justify-center rounded-full shadow-lg transition hover:scale-105 active:scale-95 ln-ball-pop"
        style={{
          left: offset.x,
          top: offset.y,
          transition: `${flipTransition}, transform 150ms, box-shadow 150ms`,
          ...(theme === "light"
            ? {
                background: "var(--ln-theme-surface)",
                color: "var(--ln-theme-accent)",
                border: "1px solid var(--ln-theme-border)",
              }
            : {
                background: "linear-gradient(135deg, var(--ln-theme-accent), var(--ln-theme-accent-hover))",
                color: "var(--ln-theme-accent-contrast)",
                border: "1px solid var(--ln-theme-border)",
              }),
        }}
        onClick={handleExpand}
      >
        <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M9 11l3 3L22 4" />
          <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
        </svg>
      </button>

      {cards.length > 0 ? (
        <div
          className={
            "absolute flex flex-col" +
              (cardAnim === "hide"
                ? cardsOnTop ? " ln-cards-hide-top" : " ln-cards-hide"
                : cardAnim === "show"
                  ? cardsOnTop ? " ln-cards-show-top" : " ln-cards-show"
                  : "")
          }
          style={{ left: cp.left, top: cp.top, width: CARD_WIDTH, gap: CARD_GAP, transition: flipTransition }}
          onAnimationEnd={(e) => {
            if (e.animationName.startsWith("ln-cards-hide")) {
              setCardAnim("none");
              void doExpand();
            } else if (e.animationName.startsWith("ln-cards-show")) {
              setCardAnim("none");
            }
          }}
        >
          {cards.map((t) => (
            <button
              key={t.id}
              type="button"
              className="flex w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left shadow-md transition hover:scale-[1.02] active:scale-[0.99]"
              style={{
                height: CARD_HEIGHT,
                background: "var(--ln-theme-surface)",
                borderColor: "var(--ln-theme-border)",
              }}
              onClick={handleExpand}
            >
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: todoDefaultColor(t.colorId) }} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm" style={{ color: "var(--ln-theme-text)" }}>
                  {t.text || (zh ? "（空）" : "(empty)")}
                </span>
                <span className="block text-[11px]" style={{ color: "var(--ln-theme-text-muted)" }}>
                  {formatDueDate(t.dueDate, locale) ?? ""}
                </span>
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
