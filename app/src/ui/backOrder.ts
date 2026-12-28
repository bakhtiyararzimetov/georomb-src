// Какой из открытых экранов виден сверху: больший z-index, при равном — тот, что позже в разметке.
// Кнопка «Назад» закрывает именно его, иначе закрылся бы экран, спрятанный под верхним.
export interface OpenScreen { id: string; z: number }

/** screens — открытые экраны в порядке разметки. */
export function topScreenId(screens: OpenScreen[]): string | null {
  let top: OpenScreen | null = null;
  for(const s of screens) if(!top || s.z >= top.z) top = s;
  return top ? top.id : null;
}
