// Помощник для форм (.form-body): чтобы экранная клавиатура не закрывала активное поле
// (например «Длина подоконника»), а форма прокручивалась до конца. Без visualViewport не падает.

export interface ViewportMetrics { height: number; offsetTop: number; }
export interface BoxV { top: number; bottom: number; }

/** Высота перекрытой нижней части окна в px (0, если visualViewport нет или окно уже сжато системой). */
export function computeKeyboardInset(innerHeight: number, vv: ViewportMetrics | null | undefined): number {
  if(!vv || !(vv.height > 0)) return 0;
  return Math.max(0, Math.round(innerHeight - vv.height - (vv.offsetTop || 0)));
}

/** На сколько px сдвинуть scrollTop формы, чтобы поле [top, bottom] оказалось видимо над клавиатурой. */
export function computeScrollDeltaToReveal(
  field: BoxV,
  form: BoxV,
  vv: ViewportMetrics | null | undefined,
  margin = 20
): number {
  const visTop = vv ? Math.max(form.top, vv.offsetTop || 0) : form.top;
  const visBottom = vv && vv.height > 0 ? Math.min(form.bottom, (vv.offsetTop || 0) + vv.height) : form.bottom;
  if(visBottom <= visTop) return 0;
  if(field.bottom > visBottom - margin) return Math.round(field.bottom - (visBottom - margin));
  if(field.top < visTop + margin) return Math.round(field.top - (visTop + margin));
  return 0;
}

const isEditable = (el: EventTarget | null): el is HTMLElement =>
  el instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);

let kbInitialized = false;

export function initFormKeyboard(): void {
  if(kbInitialized) return;
  kbInitialized = true;
  let raf = 0;

  const getVv = (): ViewportMetrics | null => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : undefined;
    return vv ? { height: vv.height, offsetTop: vv.offsetTop } : null;
  };

  const applyInset = (): number => {
    const inset = computeKeyboardInset(window.innerHeight || 0, getVv());
    document.documentElement.style.setProperty('--kb-inset', inset + 'px');
    return inset;
  };

  const revealFocused = (): void => {
    applyInset();
    const active = document.activeElement;
    if(!isEditable(active)) return;
    const form = active.closest<HTMLElement>('.form-body');
    if(!form) return;
    const vv = getVv();
    const delta = computeScrollDeltaToReveal(
      active.getBoundingClientRect(),
      form.getBoundingClientRect(),
      vv,
      20
    );
    if(delta !== 0) form.scrollTop += delta;
  };

  const schedule = (): void => {
    if(raf) cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => { raf = 0; revealFocused(); });
  };

  document.addEventListener('focusin', ev => {
    if(!isEditable(ev.target) || !ev.target.closest('.form-body')) return;
    schedule();
    // на Android клавиатура выезжает с анимацией — докручиваем после её открытия
    setTimeout(revealFocused, 220);
  });
  document.addEventListener('focusout', () => {
    setTimeout(() => {
      if(!isEditable(document.activeElement)) document.documentElement.style.setProperty('--kb-inset', '0px');
    }, 80);
  });
  if(typeof window !== 'undefined' && window.visualViewport){
    window.visualViewport.addEventListener('resize', schedule);
    window.visualViewport.addEventListener('scroll', schedule);
  }
  window.addEventListener('resize', schedule);
}
