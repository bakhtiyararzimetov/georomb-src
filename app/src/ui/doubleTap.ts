// Распознавание двойного тапа (для масштабирования предпросмотра PDF).
// Считается по touchend двух коротких касаний одним пальцем без сдвига (>10 px) рядом друг с другом;
// свайпы, удержания и мультитач (pinch) сбрасывают состояние. После тач-двойного тапа подавляет dblclick.

export const DOUBLE_TAP_MOVE_PX = 10;
export const DOUBLE_TAP_DIST_PX = 40;
export const DOUBLE_TAP_WINDOW_MS = 300;
const DOUBLE_TAP_MAX_HOLD_MS = 400;
const DBLCLICK_SUPPRESS_MS = 500;

export interface TapPoint { x: number; y: number; }
interface ActiveTouch { x0: number; y0: number; t0: number; moved: boolean; }
interface PrevTap { x: number; y: number; t: number; }

export interface DoubleTapRecognizer {
  start(touchCount: number, x: number, y: number): void;
  move(touchCount: number, x: number, y: number): void;
  end(x: number, y: number): TapPoint | null;
  cancel(): void;
  shouldIgnoreDblClick(): boolean;
}

export function createDoubleTapRecognizer(now: () => number = () => Date.now()): DoubleTapRecognizer {
  let active: ActiveTouch | null = null;
  let prev: PrevTap | null = null;
  let ignoreDblClickUntil = 0;

  return {
    start(touchCount, x, y){
      // второй палец (pinch) не является тапом и сбрасывает ожидание пары
      if(touchCount !== 1){
        active = null;
        prev = null;
        return;
      }
      active = { x0: x, y0: y, t0: now(), moved: false };
    },
    move(touchCount, x, y){
      if(touchCount !== 1){
        active = null;
        prev = null;
        return;
      }
      if(!active) return;
      if(Math.hypot(x - active.x0, y - active.y0) > DOUBLE_TAP_MOVE_PX){
        active.moved = true;
        prev = null;
      }
    },
    end(x, y){
      if(!active) return null;
      const cur = active;
      active = null;
      const t = now();
      if(cur.moved || Math.hypot(x - cur.x0, y - cur.y0) > DOUBLE_TAP_MOVE_PX || t - cur.t0 > DOUBLE_TAP_MAX_HOLD_MS){
        prev = null;
        return null;
      }
      if(prev && t - prev.t <= DOUBLE_TAP_WINDOW_MS && Math.hypot(x - prev.x, y - prev.y) <= DOUBLE_TAP_DIST_PX){
        prev = null;
        ignoreDblClickUntil = t + DBLCLICK_SUPPRESS_MS;
        return { x, y };
      }
      prev = { x, y, t };
      return null;
    },
    cancel(){
      active = null;
      prev = null;
    },
    shouldIgnoreDblClick(){
      return now() < ignoreDblClickUntil;
    }
  };
}
