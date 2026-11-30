// Ширина схемы окна (px), при которой схема W×H мм влезает в availW×availH px.
// Высокое узкое окно (500×2000) иначе растягивалось на всю ширину и уходило за экран по высоте.
export function fitShapeWidth(availW: number, availH: number, W: number, H: number): number {
  if(!(W > 0) || !(H > 0) || !(availH > 0)) return availW;
  return Math.min(availW, availH * W / H);
}
