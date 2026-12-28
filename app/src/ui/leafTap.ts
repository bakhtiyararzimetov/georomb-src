// Распознавание тапа (включая долгое нажатие) на поле схемы без сдвига.
// WebView после долгого касания может не присылать click, поэтому выбор делаем по pointerup,
// а приходящий следом click подавляем, чтобы не было двойного переключения.

export const LEAF_TAP_MOVE_PX = 10;
const CLICK_SUPPRESS_MS = 500;

interface ActiveTap {
  pointerId: number;
  nid: number;
  x0: number;
  y0: number;
  moved: boolean;
}

export interface LeafTapRecognizer {
  down(pointerId: number, nid: number, x: number, y: number): void;
  move(pointerId: number, x: number, y: number): void;
  up(pointerId: number, x: number, y: number): number | null;
  cancel(pointerId?: number): void;
  shouldIgnoreClick(): boolean;
}

export function createLeafTapRecognizer(now: () => number = () => Date.now(), thresholdPx = LEAF_TAP_MOVE_PX): LeafTapRecognizer {
  let active: ActiveTap | null = null;
  let ignoreClickUntil = 0;

  return {
    down(pointerId, nid, x, y){
      // второе касание (мультитач / масштабирование) сбрасывает текущий тап
      if(active !== null){
        active = null;
        return;
      }
      active = { pointerId, nid, x0: x, y0: y, moved: false };
    },
    move(pointerId, x, y){
      if(!active || active.pointerId !== pointerId) return;
      if(Math.hypot(x - active.x0, y - active.y0) > thresholdPx) active.moved = true;
    },
    up(pointerId, x, y){
      if(!active || active.pointerId !== pointerId) return null;
      const cur = active;
      active = null;
      if(cur.moved || Math.hypot(x - cur.x0, y - cur.y0) > thresholdPx) return null;
      ignoreClickUntil = now() + CLICK_SUPPRESS_MS;
      return cur.nid;
    },
    cancel(pointerId){
      if(pointerId === undefined || (active && active.pointerId === pointerId)) active = null;
    },
    shouldIgnoreClick(){
      return now() < ignoreClickUntil;
    }
  };
}
