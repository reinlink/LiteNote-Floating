/**
 * WidgetBall 共享核心：几何常量/落位函数 + 跨实例恢复锚 + 快捷键展开处理器注册。
 * WidgetBall 每次展开/缩回都会卸载重挂，实例 ref 活不过周期，锚必须放模块级。
 */

export type Dir = "br" | "bl" | "tr" | "tl";

export const BALL = 64;
export const MARGIN = 4;
export const BALL_WINDOW = BALL + MARGIN * 2;
export const CARD_WIDTH = 232;
export const PANEL_WIDTH = MARGIN * 2 + CARD_WIDTH;
/** 无卡片球态窗口：64 球 + 四周 2px 出血，宽高定死不可调 */
export const BALL_ONLY_SIZE = 68;
export const BALL_ONLY_MARGIN = 2;

/** 球在窗口内的左上角偏移（按弹出方向） */
export function ballOffset(dir: Dir, windowH: number): { x: number; y: number } {
  // 球态（无卡片）：68×68 方窗，球居中，弹出方向不影响布局
  if (windowH <= BALL_ONLY_SIZE) return { x: BALL_ONLY_MARGIN, y: BALL_ONLY_MARGIN };
  const rightX = PANEL_WIDTH - MARGIN - BALL;
  const bottomY = windowH - MARGIN - BALL;
  switch (dir) {
    case "bl": return { x: rightX, y: MARGIN };
    case "tr": return { x: MARGIN, y: bottomY };
    case "tl": return { x: rightX, y: bottomY };
    default: return { x: MARGIN, y: MARGIN };
  }
}

/**
 * 展开落位：由球屏幕中心 + 方向反推完整窗口左上角（角起点 + 显示器钳制）。
 * doExpand 与缩回恢复比对共用，保证两条路径算出同一个目标位。
 */
export function computeExpandTarget(
  ball: { x: number; y: number },
  dir: Dir,
  target: { width: number; height: number },
  mon: { x: number; y: number; width: number; height: number } | null,
): { tx: number; ty: number; rx: number; ry: number } {
  const ballBottom = dir === "tr" || dir === "tl";
  const ballRight = dir === "bl" || dir === "tl";
  let tx = ball.x - 36;
  let ty = ball.y - 36;
  let rx = 36;
  let ry = 36;
  if (ballBottom) {
    ty = ball.y - target.height + 36;
    ry = target.height - 36;
  }
  if (ballRight) {
    tx = ball.x - target.width + 36;
    rx = target.width - 36;
  }
  if (mon) {
    tx = Math.max(mon.x, Math.min(tx, mon.x + mon.width - target.width));
    ty = Math.max(mon.y, Math.min(ty, mon.y + mon.height - target.height));
  }
  return { tx, ty, rx, ry };
}

/** 恢复锚：球屏幕中心 + 方向（模块级，跨 WidgetBall 卸载/重挂存活） */
export type BallAnchor = { ball: { x: number; y: number }; dir: Dir };
let ballAnchor: BallAnchor | null = null;
export const getBallAnchor = (): BallAnchor | null => ballAnchor;
export const setBallAnchor = (a: BallAnchor): void => { ballAnchor = a; };

/** 快捷键展开处理器注册：让快捷键复用球点击的展开路径（reveal 动画 + 角定位 + 钳制） */
type ExpandHandler = () => void;
let expandHandler: ExpandHandler | null = null;
export const registerBallExpandHandler = (fn: ExpandHandler | null): void => { expandHandler = fn; };
export const requestBallExpand = (): boolean => {
  if (!expandHandler) return false;
  expandHandler();
  return true;
};
