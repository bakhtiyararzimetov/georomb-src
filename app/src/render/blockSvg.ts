// Отрисовка многорамного блока в родном стиле GeoRomb (рамы вплотную,
// чистые чёрные размерные цепочки с засечками и белым разрывом, внутренние размеры импостов и ступенька под окном).
import type { BlockJointLayout, BlockLayout, BlockPartLayout, Rect } from '../types.ts';
import { glassDefsSvg } from '../data/glass.ts';
import { sashBand } from '../data/profiles.ts';
import { JOINT_META } from '../model/block.ts';
import { insetRect } from '../model/layout.ts';
import { encodeNodeRefs, globalChain } from '../model/dims.ts';
import { CONTOUR_COLOR, CONTOUR_COLOR_BLOCK, CONTOUR_COLOR_SCALED, PROFILE_STROKE, buildFrameBodySvg, proportionalContourStyle } from './svg.ts';

export interface BlockSvgOptions {
  mode: 'editor' | 'thumb' | 'pdf';
  selectedPartIdx?: number | null;
  selectedJointIdx?: number | null;
  selectedNid?: number | null;
  gradId?: string;
  showDims?: boolean;
  lineW?: number;
}

const DIM_INK = '#000000';
const DIM_LINE = '#222222';
const DIM_ACTIVE = '#1a56db';
const FONT = '-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif';

let blockSvgSeq = 0;

function innerRectMap(pl: BlockPartLayout): Record<number, Rect> {
  const map: Record<number, Rect> = {};
  pl.layout.leaves.forEach(l => {
    if(l.node.opening && l.node.inner){
      map[l.node.nid] = insetRect(l.rect, sashBand(pl.layout.profile, l.node.opening));
    }
  });
  return map;
}

function partChains(pl: BlockPartLayout, axis: 'x' | 'y', includeInner: boolean) {
  const ctx = includeInner ? (() => {
    const rects = innerRectMap(pl);
    return { innerRect: (nid: number) => rects[nid] || null };
  })() : null;
  return globalChain(pl.part.root, axis, ctx, axis === 'x' ? pl.w : pl.h);
}

/** Тонкий естественный шов стыка + кликабельная мини-метка над верхней кромкой. */
function jointOverlaySvg(
  j: BlockJointLayout,
  scaleRef: number,
  gradPrefix: string,
  interactive: boolean,
  selected: boolean,
  isThumb: boolean,
  showTopTag: boolean
): string {
  if(j.h <= 0) return '';
  const meta = JOINT_META[j.joint.type];
  const cx = j.x + j.w / 2;
  const out: string[] = [];
  const attrs = interactive
    ? ` data-joint-idx="${j.index}" class="blk-joint-hit${selected ? ' selected' : ''}" style="cursor:pointer"`
    : '';

  out.push(`<g${attrs}>`);

  // Линия шва: пропорциональная scaleRef — одинаково чёткая в браузере, Android WebView и серверном PDF (resvg)
  const jLineW = Number((scaleRef * (selected ? 0.0095 : (isThumb ? 0.0085 : 0.0068))).toFixed(1));
  const jDash = `${Math.round(scaleRef * 0.015)} ${Math.round(scaleRef * 0.012)}`;
  if(j.joint.type === 'none'){
    out.push(`<line x1="${cx}" y1="${j.y}" x2="${cx}" y2="${j.y + j.h}" stroke="${selected ? DIM_ACTIVE : '#94a3b8'}" stroke-width="${Number((scaleRef * (selected ? 0.0075 : 0.0042)).toFixed(1))}" stroke-dasharray="${jDash}"/>`);
  }else if(selected){
    out.push(`<line x1="${cx}" y1="${j.y}" x2="${cx}" y2="${j.y + j.h}" stroke="${meta.colorEnd}" stroke-width="${jLineW}" stroke-linecap="round"/>`);
  }else if(j.joint.type === 'corner90' || j.joint.type === 'bay135'){
    out.push(`<line x1="${cx}" y1="${j.y}" x2="${cx}" y2="${j.y + j.h}" stroke="${meta.color}" stroke-width="${jLineW}" stroke-linecap="round"/>`);
  }else if(j.w > 0){
    out.push(`<rect x="${j.x}" y="${j.y}" width="${j.w}" height="${j.h}" fill="url(#${gradPrefix}_straight)"/>`);
  }

  // Аккуратный кликабельный маркер стыка НАД верхней кромкой (не раздвигает и не закрывает рамы)
  if(showTopTag && !isThumb){
    const bh = Math.max(58, Math.round(scaleRef * 0.032));
    const txt = meta.badge;
    const bw = Math.max(txt.length * bh * 0.45 + bh * 0.9, bh * 1.85);
    const by = -Math.max(46, Math.round(scaleRef * 0.028)) - bh / 2;
    const fillBg = selected ? meta.colorEnd : meta.bgTint;
    const strokeCol = selected ? meta.colorEnd : meta.color;
    const textCol = selected ? '#ffffff' : meta.stroke;
    const tagSw = Number((scaleRef * 0.0038).toFixed(1));
    out.push(`<line x1="${cx}" y1="${by + bh / 2}" x2="${cx}" y2="${j.y}" stroke="${strokeCol}" stroke-width="${tagSw}"/>`);
    out.push(`<rect x="${cx - bw / 2}" y="${by - bh / 2}" width="${bw}" height="${bh}" rx="${bh / 2}" fill="${fillBg}" stroke="${strokeCol}" stroke-width="${tagSw}"/>`);
    out.push(`<text x="${cx}" y="${by + bh * 0.21}" text-anchor="middle" font-size="${bh * 0.56}" font-weight="700" fill="${textCol}" font-family="${FONT}">${txt}</text>`);
    if(interactive){
      out.push(`<rect x="${cx - bw * 0.7}" y="${by - bh * 0.8}" width="${bw * 1.4}" height="${bh * 1.6}" fill="transparent"/>`);
    }
  }

  // Удобная невидимая область тапа по вертикальному шву
  if(interactive){
    const hitPad = Math.max(46, scaleRef * 0.026);
    out.push(`<rect x="${cx - hitPad}" y="${j.y}" width="${hitPad * 2}" height="${j.h}" fill="transparent"/>`);
  }

  out.push('</g>');
  return out.join('');
}

function jointGradientsSvg(prefix: string): string {
  return `
    <linearGradient id="${prefix}_straight" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#fbbf24"/>
      <stop offset="100%" stop-color="#ea580c"/>
    </linearGradient>
    <linearGradient id="${prefix}_corner90" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#60a5fa"/>
      <stop offset="100%" stop-color="#1d4ed8"/>
    </linearGradient>
    <linearGradient id="${prefix}_bay135" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#a78bfa"/>
      <stop offset="100%" stop-color="#6d28d9"/>
    </linearGradient>`;
}

/**
 * Размерные цепочки 1-в-1 в стиле GeoRomb:
 * тонкая чёрная линия с перпендикулярными засечками и чистым белым разрывом под цифрой (без серых рамок-таблеток).
 */
function georombDimsSvg(
  out: BlockLayout,
  opts: BlockSvgOptions,
  layout: {
    hasBottomInnerRow: boolean;
    leftInnerY: ReturnType<typeof partChains>;
    rightInnerY: ReturnType<typeof partChains>;
    hasStepLeft: boolean;
    hasStepRight: boolean;
    hasOuterRightTotal: boolean;
  }
): string {
  const S: string[] = [];
  const scaleRef = Math.max(out.visualW, out.H, 1000);
  const interactive = opts.mode === 'editor';
  const selPart = opts.selectedPartIdx;

  const fsFrame = Math.max(54, Math.round(scaleRef * 0.036));
  const fsMullion = Math.max(42, Math.round(fsFrame * 0.78));
  const tickFrame = Math.max(22, Math.round(scaleRef * 0.013));
  const tickMullion = Math.max(16, Math.round(scaleRef * 0.010));
  const rowGap = Math.max(92, Math.round(scaleRef * 0.056));
  const sideGap = Math.max(88, Math.round(scaleRef * 0.052));
  const bgBreak = '#ffffff';
  // Пропорциональные толщины размерных линий (~1px на экране 360px и чёткие в PDF/resvg)
  const lwFrame = Number((scaleRef * 0.0034).toFixed(1));
  const lwActive = Number((scaleRef * 0.0044).toFixed(1));
  const lwMullion = Number((scaleRef * 0.0026).toFixed(1));
  const lwStep = Number((scaleRef * 0.0028).toFixed(1));
  const stepDash = `${Math.round(scaleRef * 0.015)} ${Math.round(scaleRef * 0.012)}`;

  const hTick = (x: number, y: number, half: number, col: string, lw: number) =>
    `<line x1="${x}" y1="${y - half}" x2="${x}" y2="${y + half}" stroke="${col}" stroke-width="${lw}"/>`;
  const vTick = (x: number, y: number, half: number, col: string, lw: number) =>
    `<line x1="${x - half}" y1="${y}" x2="${x + half}" y2="${y}" stroke="${col}" stroke-width="${lw}"/>`;

  const hTextBreak = (xm: number, y: number, txt: string, fs: number, col: string, bold: boolean) => {
    const bw = txt.length * fs * 0.62 + fs * 0.55;
    const bh = fs * 1.12;
    return `<rect x="${xm - bw / 2}" y="${y - bh / 2}" width="${bw}" height="${bh}" fill="${bgBreak}"/>`
      + `<text x="${xm}" y="${y + fs * 0.35}" text-anchor="middle" font-size="${fs}" font-weight="${bold ? 500 : 400}" fill="${col}" font-family="${FONT}">${txt}</text>`;
  };
  const vTextBreak = (x: number, ym: number, txt: string, fs: number, col: string, bold: boolean) => {
    const bw = txt.length * fs * 0.62 + fs * 0.55;
    const bh = fs * 1.12;
    return `<g transform="translate(${x} ${ym}) rotate(-90)">`
      + `<rect x="${-bw / 2}" y="${-bh / 2}" width="${bw}" height="${bh}" fill="${bgBreak}"/>`
      + `<text x="0" y="${fs * 0.35}" text-anchor="middle" font-size="${fs}" font-weight="${bold ? 500 : 400}" fill="${col}" font-family="${FONT}">${txt}</text>`
      + `</g>`;
  };

  // ── НИЗ (Вариант 1): короткие окна показывают свои створки прямо под окном в свободном пространстве,
  // а снизу всегда ровные линии на всю ширину блока (без «висящих» половинок!) ──
  const sillExtra = out.hasSill ? (out.profile.frame || 45) * 0.95 : 0;
  const underWinSpace = Math.max(210, Math.round(scaleRef * 0.13));
  const isShortPart = (pl: BlockPartLayout) => (pl.y + pl.h) < (out.H - underWinSpace);

  // Внутренние створки под короткими окнами (например, 700 | 750 прямо под окном 1450×1400)
  out.parts.forEach((pl: BlockPartLayout) => {
    if(!isShortPart(pl)) return;
    const segs = partChains(pl, 'x', interactive);
    if(!segs.length) return;
    const py = pl.y + pl.h + sillExtra + Math.max(72, Math.round(scaleRef * 0.042));
    let cx = pl.x;
    segs.forEach((seg, si) => {
      const x0 = cx, x1 = cx + seg.size, xm = (x0 + x1) / 2;
      cx = x1;
      const gAttrs = interactive
        ? ` data-block-node-part="${pl.index}" data-block-node-refs="${encodeNodeRefs(seg.refs)}" data-block-node-axis="width" data-block-node-off="${seg.off || 0}" class="blk-dim-hit" style="cursor:pointer"`
        : '';
      S.push(`<g${gAttrs}>`);
      S.push(`<line x1="${x0}" y1="${py}" x2="${x1}" y2="${py}" stroke="${DIM_LINE}" stroke-width="${lwMullion}"/>`);
      if(si === 0) S.push(hTick(x0, py, tickMullion, DIM_LINE, lwMullion));
      S.push(hTick(x1, py, tickMullion, DIM_LINE, lwMullion));
      S.push(hTextBreak(xm, py, String(Math.round(seg.size)), fsMullion, DIM_INK, false));
      if(interactive){
        S.push(`<rect x="${x0}" y="${py - fsMullion}" width="${seg.size}" height="${fsMullion * 2}" fill="transparent"/>`);
      }
      S.push('</g>');
    });
  });

  let curY = out.H + sillExtra + Math.max(76, Math.round(scaleRef * 0.044));

  // Если хотя бы одна полноразмерная рама (на всю высоту H) имеет внутренние вертикальные импосты
  // (например, ровный угловой блок 90°), рисуем ЕДИНУЮ непрерывную цепочку от 0 до W (без обрывающихся половин)
  if(layout.hasBottomInnerRow){
    out.parts.forEach((pl: BlockPartLayout, pi: number) => {
      const segs = partChains(pl, 'x', interactive);
      if(segs.length){
        let cx = pl.x;
        segs.forEach((seg, si) => {
          const x0 = cx, x1 = cx + seg.size, xm = (x0 + x1) / 2;
          cx = x1;
          const gAttrs = interactive
            ? ` data-block-node-part="${pl.index}" data-block-node-refs="${encodeNodeRefs(seg.refs)}" data-block-node-axis="width" data-block-node-off="${seg.off || 0}" class="blk-dim-hit" style="cursor:pointer"`
            : '';
          S.push(`<g${gAttrs}>`);
          S.push(`<line x1="${x0}" y1="${curY}" x2="${x1}" y2="${curY}" stroke="${DIM_LINE}" stroke-width="${lwMullion}"/>`);
          if(pi === 0 && si === 0) S.push(hTick(x0, curY, tickMullion, DIM_LINE, lwMullion));
          S.push(hTick(x1, curY, si === segs.length - 1 ? tickMullion * 1.2 : tickMullion, DIM_LINE, si === segs.length - 1 ? lwFrame : lwMullion));
          S.push(hTextBreak(xm, curY, String(Math.round(seg.size)), fsMullion, DIM_INK, false));
          if(interactive){
            S.push(`<rect x="${x0}" y="${curY - fsMullion}" width="${seg.size}" height="${fsMullion * 2}" fill="transparent"/>`);
          }
          S.push('</g>');
        });
      }else{
        const x0 = pl.x, x1 = pl.x + pl.w, xm = (x0 + x1) / 2;
        const gAttrs = interactive
          ? ` data-block-dim-part="${pl.index}" data-block-dim-axis="width" class="blk-dim-hit" style="cursor:pointer"`
          : '';
        S.push(`<g${gAttrs}>`);
        S.push(`<line x1="${x0}" y1="${curY}" x2="${x1}" y2="${curY}" stroke="${DIM_LINE}" stroke-width="${lwMullion}"/>`);
        if(pi === 0) S.push(hTick(x0, curY, tickMullion, DIM_LINE, lwMullion));
        S.push(hTick(x1, curY, tickMullion * 1.2, DIM_LINE, lwFrame));
        S.push(hTextBreak(xm, curY, String(Math.round(pl.w)), fsMullion, DIM_INK, false));
        S.push('</g>');
      }
    });
    curY += rowGap * 0.88;
  }

  // Строка ширин каждой рамы блока
  out.parts.forEach((pl: BlockPartLayout, i: number) => {
    const active = interactive && selPart === pl.index;
    const col = active ? DIM_ACTIVE : DIM_LINE;
    const txtCol = active ? DIM_ACTIVE : DIM_INK;
    const lw = active ? lwActive : lwFrame;
    const x0 = pl.x, x1 = pl.x + pl.w, xm = (x0 + x1) / 2;
    const gAttrs = interactive
      ? ` data-block-dim-part="${pl.index}" data-block-dim-axis="width" class="blk-dim-hit" style="cursor:pointer"`
      : '';
    S.push(`<g${gAttrs}>`);
    S.push(`<line x1="${x0}" y1="${curY}" x2="${x1}" y2="${curY}" stroke="${col}" stroke-width="${lw}"/>`);
    if(i === 0 || active) S.push(hTick(x0, curY, tickFrame, col, lw));
    S.push(hTick(x1, curY, tickFrame, col, lw));
    S.push(hTextBreak(xm, curY, String(Math.round(pl.w)), fsFrame * 0.92, txtCol, active));
    if(interactive){
      S.push(`<rect x="${x0}" y="${curY - fsFrame}" width="${pl.w}" height="${fsFrame * 2}" fill="transparent"/>`);
    }
    S.push('</g>');
  });

  // Общая ширина блока
  curY += rowGap;
  S.push(`<line x1="0" y1="${curY}" x2="${out.visualW}" y2="${curY}" stroke="${DIM_LINE}" stroke-width="${lwFrame}"/>`);
  S.push(hTick(0, curY, tickFrame * 1.1, DIM_LINE, lwFrame));
  S.push(hTick(out.visualW, curY, tickFrame * 1.1, DIM_LINE, lwFrame));
  S.push(hTextBreak(out.visualW / 2, curY, String(Math.round(out.W)), fsFrame, DIM_INK, true));

  // ── ЛЕВАЯ СТОРОНА: внутренние горизонтальные импосты левой части + высота левой части (+ ступенька, если ниже блока) ──
  const first = out.parts[0];
  const last = out.parts[out.parts.length - 1];
  const tallest = out.parts.reduce((best, p) => (p.h > best.h ? p : best), out.parts[0]);

  let leftX = -Math.max(82, Math.round(scaleRef * 0.048));
  if(first && layout.leftInnerY.length){
    let cy = first.y;
    layout.leftInnerY.forEach((seg, si) => {
      const y0 = cy, y1 = cy + seg.size, ym = (y0 + y1) / 2;
      cy = y1;
      const gAttrs = interactive
        ? ` data-block-node-part="${first.index}" data-block-node-refs="${encodeNodeRefs(seg.refs)}" data-block-node-axis="height" data-block-node-off="${seg.off || 0}" class="blk-dim-hit" style="cursor:pointer"`
        : '';
      S.push(`<g${gAttrs}>`);
      S.push(`<line x1="${leftX}" y1="${y0}" x2="${leftX}" y2="${y1}" stroke="${DIM_LINE}" stroke-width="${lwMullion}"/>`);
      if(si === 0) S.push(vTick(leftX, y0, tickMullion, DIM_LINE, lwMullion));
      S.push(vTick(leftX, y1, tickMullion, DIM_LINE, lwMullion));
      S.push(vTextBreak(leftX, ym, String(Math.round(seg.size)), fsMullion, DIM_INK, false));
      if(interactive){
        S.push(`<rect x="${leftX - fsMullion}" y="${y0}" width="${fsMullion * 2}" height="${seg.size}" fill="transparent"/>`);
      }
      S.push('</g>');
    });
    leftX -= sideGap;
  }

  if(first){
    const active = interactive && selPart === first.index;
    const col = active ? DIM_ACTIVE : DIM_LINE;
    const txtCol = active ? DIM_ACTIVE : DIM_INK;
    const lw = active ? lwActive : lwFrame;
    const y0 = first.y, y1 = first.y + first.h;
    const gAttrs = interactive
      ? ` data-block-dim-part="${first.index}" data-block-dim-axis="height" class="blk-dim-hit" style="cursor:pointer"`
      : '';
    S.push(`<g${gAttrs}>`);
    S.push(`<line x1="${leftX}" y1="${y0}" x2="${leftX}" y2="${y1}" stroke="${col}" stroke-width="${lw}"/>`);
    S.push(vTick(leftX, y0, tickFrame, col, lw));
    S.push(vTick(leftX, y1, tickFrame, col, lw));
    S.push(vTextBreak(leftX, (y0 + y1) / 2, String(Math.round(first.h)), fsFrame, txtCol, active));
    if(interactive){
      S.push(`<rect x="${leftX - fsFrame}" y="${y0}" width="${fsFrame * 2}" height="${first.h}" fill="transparent"/>`);
    }
    S.push('</g>');

    // Ступенька под левым окном (например 1400 + 800 = 2200)
    if(layout.hasStepLeft && tallest){
      const stepH = out.H - y1;
      if(stepH > 20){
        const stepAttrs = interactive
          ? ` data-block-dim-part="${tallest.index}" data-block-dim-axis="height" class="blk-dim-hit" style="cursor:pointer"`
          : '';
        S.push(`<g${stepAttrs}>`);
        S.push(`<line x1="${leftX}" y1="${y1}" x2="${leftX}" y2="${out.H}" stroke="#64748b" stroke-width="${lwStep}" stroke-dasharray="${stepDash}"/>`);
        S.push(vTick(leftX, out.H, tickMullion, '#64748b', lwStep));
        S.push(vTextBreak(leftX, (y1 + out.H) / 2, String(Math.round(stepH)), fsMullion, '#475569', false));
        if(interactive){
          S.push(`<rect x="${leftX - fsMullion}" y="${y1}" width="${fsMullion * 2}" height="${stepH}" fill="transparent"/>`);
        }
        S.push('</g>');
      }
    }
  }

  // ── ПРАВАЯ СТОРОНА: внутренние импосты правой части + высота правой части (+ ступенька под правым окном) + общая высота центральной двери ──
  let rightX = out.visualW + Math.max(82, Math.round(scaleRef * 0.048));
  if(last && last.index !== first?.index && layout.rightInnerY.length){
    let cy = last.y;
    layout.rightInnerY.forEach((seg, si) => {
      const y0 = cy, y1 = cy + seg.size, ym = (y0 + y1) / 2;
      cy = y1;
      const gAttrs = interactive
        ? ` data-block-node-part="${last.index}" data-block-node-refs="${encodeNodeRefs(seg.refs)}" data-block-node-axis="height" data-block-node-off="${seg.off || 0}" class="blk-dim-hit" style="cursor:pointer"`
        : '';
      S.push(`<g${gAttrs}>`);
      S.push(`<line x1="${rightX}" y1="${y0}" x2="${rightX}" y2="${y1}" stroke="${DIM_LINE}" stroke-width="${lwMullion}"/>`);
      if(si === 0) S.push(vTick(rightX, y0, tickMullion, DIM_LINE, lwMullion));
      S.push(vTick(rightX, y1, tickMullion, DIM_LINE, lwMullion));
      S.push(vTextBreak(rightX, ym, String(Math.round(seg.size)), fsMullion, DIM_INK, false));
      if(interactive){
        S.push(`<rect x="${rightX - fsMullion}" y="${y0}" width="${fsMullion * 2}" height="${seg.size}" fill="transparent"/>`);
      }
      S.push('</g>');
    });
    rightX += sideGap;
  }

  const showRightPart = !!(last && first && last.index !== first.index && (
    last.h !== first.h || layout.hasStepRight || layout.hasOuterRightTotal || (interactive && selPart === last.index)
  ));

  if(last && showRightPart){
    const active = interactive && selPart === last.index;
    const col = active ? DIM_ACTIVE : DIM_LINE;
    const txtCol = active ? DIM_ACTIVE : DIM_INK;
    const lw = active ? lwActive : lwFrame;
    const y0 = last.y, y1 = last.y + last.h;
    const gAttrs = interactive
      ? ` data-block-dim-part="${last.index}" data-block-dim-axis="height" class="blk-dim-hit" style="cursor:pointer"`
      : '';
    S.push(`<g${gAttrs}>`);
    S.push(`<line x1="${rightX}" y1="${y0}" x2="${rightX}" y2="${y1}" stroke="${col}" stroke-width="${lw}"/>`);
    S.push(vTick(rightX, y0, tickFrame, col, lw));
    S.push(vTick(rightX, y1, tickFrame, col, lw));
    S.push(vTextBreak(rightX, (y0 + y1) / 2, String(Math.round(last.h)), fsFrame, txtCol, active));
    if(interactive){
      S.push(`<rect x="${rightX - fsFrame}" y="${y0}" width="${fsFrame * 2}" height="${last.h}" fill="transparent"/>`);
    }
    S.push('</g>');

    if(layout.hasStepRight && tallest){
      const stepH = out.H - y1;
      if(stepH > 20){
        const stepAttrs = interactive
          ? ` data-block-dim-part="${tallest.index}" data-block-dim-axis="height" class="blk-dim-hit" style="cursor:pointer"`
          : '';
        S.push(`<g${stepAttrs}>`);
        S.push(`<line x1="${rightX}" y1="${y1}" x2="${rightX}" y2="${out.H}" stroke="#64748b" stroke-width="${lwStep}" stroke-dasharray="${stepDash}"/>`);
        S.push(vTick(rightX, out.H, tickMullion, '#64748b', lwStep));
        S.push(vTextBreak(rightX, (y1 + out.H) / 2, String(Math.round(stepH)), fsMullion, '#475569', false));
        if(interactive){
          S.push(`<rect x="${rightX - fsMullion}" y="${y1}" width="${fsMullion * 2}" height="${stepH}" fill="transparent"/>`);
        }
        S.push('</g>');
      }
    }
    rightX += sideGap;
  }

  // Если самая высокая часть (дверь) стоит в центре — показываем её полную высоту 2200 снаружи справа
  if(layout.hasOuterRightTotal && tallest){
    const active = interactive && selPart === tallest.index;
    const col = active ? DIM_ACTIVE : DIM_LINE;
    const txtCol = active ? DIM_ACTIVE : DIM_INK;
    const lw = active ? lwActive : lwFrame;
    const gAttrs = interactive
      ? ` data-block-dim-part="${tallest.index}" data-block-dim-axis="height" class="blk-dim-hit" style="cursor:pointer"`
      : '';
    S.push(`<g${gAttrs}>`);
    S.push(`<line x1="${rightX}" y1="${tallest.y}" x2="${rightX}" y2="${tallest.y + tallest.h}" stroke="${col}" stroke-width="${lw}"/>`);
    S.push(vTick(rightX, tallest.y, tickFrame, col, lw));
    S.push(vTick(rightX, tallest.y + tallest.h, tickFrame, col, lw));
    S.push(vTextBreak(rightX, tallest.y + tallest.h / 2, String(Math.round(tallest.h)), fsFrame, txtCol, active));
    if(interactive){
      S.push(`<rect x="${rightX - fsFrame}" y="${tallest.y}" width="${fsFrame * 2}" height="${tallest.h}" fill="transparent"/>`);
    }
    S.push('</g>');
  }

  return S.join('');
}

export function buildBlockSvg(out: BlockLayout, opts: BlockSvgOptions): { svg: string; vbX: number; vbY: number; vbW: number; vbH: number } {
  const gradId = opts.gradId || ('glassGradBlk' + (++blockSvgSeq));
  const jointGrad = 'jGrad_' + gradId;
  const scaleRef = Math.max(out.visualW, out.H, 1000);
  const frameT = out.profile.frame || 45;
  const showDims = opts.showDims ?? (opts.mode === 'editor');
  const interactive = opts.mode === 'editor';
  const isThumb = opts.mode === 'thumb';
  const showTopTag = opts.mode === 'editor' || (opts.mode === 'pdf' && showDims);
  const proportional = !opts.lineW;
  // Пропорциональный вектор (Вариант 1): линии рамы/створок/штапиков сжимаются вместе с блоком и не заливают профиль
  const sw = isThumb
    ? Math.min(frameT * 0.17, Math.max(5.2, scaleRef / 260))
    : proportional
      ? Math.min(frameT * 0.14, Math.max(4.4, scaleRef / 480))
      : scaleRef / 330;
  const openMm = proportional
    ? (isThumb ? Math.max(7, scaleRef / 215) : Math.max(6.5, scaleRef / 310))
    : undefined;

  const sillPadX = out.hasSill ? frameT * 0.85 : 0;
  const sillPadB = out.hasSill ? frameT * 0.95 : 0;

  // Предрасчёт размерных цепочек для точных полей viewBox
  const first = out.parts[0];
  const last = out.parts[out.parts.length - 1];
  const tallest = out.parts.reduce((best, p) => (p.h > best.h ? p : best), out.parts[0]);
  const underWinSpace = Math.max(210, Math.round(scaleRef * 0.13));
  const hasBottomInnerRow = showDims && out.parts.some(pl => (pl.y + pl.h) >= (out.H - underWinSpace) && partChains(pl, 'x', interactive).length > 0);
  const leftInnerY = (showDims && first) ? partChains(first, 'y', interactive) : [];
  const rightInnerY = (showDims && last && last.index !== first?.index) ? partChains(last, 'y', interactive) : [];
  const hasStepLeft = !!(showDims && first && first.y + first.h < out.H - 20);
  const hasStepRight = !!(showDims && last && last.index !== first?.index && last.y + last.h < out.H - 20);
  const hasOuterRightTotal = !!(showDims && tallest && first && last && tallest.index !== first.index && tallest.index !== last.index && tallest.h > Math.max(first.h, last.h));

  let padL = Math.max(sillPadX, scaleRef * 0.015);
  let padR = Math.max(sillPadX, scaleRef * 0.015);
  let padT = scaleRef * 0.02;
  let padB = Math.max(sillPadB, scaleRef * 0.02);

  if(showTopTag && !isThumb){
    padT = Math.max(padT, Math.max(125, scaleRef * 0.075));
  }
  if(showDims){
    const sideBase = Math.max(175, scaleRef * 0.105);
    const sideStep = Math.max(88, scaleRef * 0.052);
    const leftChains = 1 + (leftInnerY.length ? 1 : 0);
    const hasRightMain = !!(last && first && last.index !== first.index && (
      last.h !== first.h || hasStepRight || hasOuterRightTotal || (interactive && opts.selectedPartIdx === last.index)
    ));
    const rightChains = (rightInnerY.length ? 1 : 0) + (hasRightMain ? 1 : 0) + (hasOuterRightTotal ? 1 : 0);
    padL = Math.max(padL, sideBase + (leftChains - 1) * sideStep);
    padR = Math.max(padR, rightChains > 0 ? sideBase + (rightChains - 1) * sideStep : scaleRef * 0.03);
    const bottomRows = 2 + (hasBottomInnerRow ? 1 : 0);
    padB = Math.max(padB, sillPadB + Math.max(155, scaleRef * 0.10) + (bottomRows - 1) * Math.max(92, scaleRef * 0.056));
  }

  const vbX = -padL;
  const vbY = -padT;
  const vbW = out.visualW + padL + padR;
  const vbH = out.H + padT + padB;

  const lineStyle = opts.lineW
    ? `<style>[stroke="${PROFILE_STROKE}"]{stroke:${CONTOUR_COLOR};stroke-width:${opts.lineW}px;vector-effect:non-scaling-stroke}</style>`
    : proportionalContourStyle(isThumb ? CONTOUR_COLOR_SCALED : CONTOUR_COLOR_BLOCK);

  const S: string[] = [];
  S.push(`<svg viewBox="${vbX} ${vbY} ${vbW} ${vbH}" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="display:block;overflow:visible">`);
  S.push(lineStyle);
  S.push(`<defs>`);
  S.push(glassDefsSvg(out.glass, scaleRef, scaleRef).replace(/id="glassGrad"/g, `id="${gradId}"`));
  S.push(jointGradientsSvg(jointGrad));
  S.push(`</defs>`);

  // 1. Все рамы блока — 1-в-1 родной стиль GeoRomb (buildFrameBodySvg)
  out.parts.forEach((pl: BlockPartLayout) => {
    const active = interactive && opts.selectedPartIdx === pl.index && opts.selectedJointIdx == null;
    pl.layout.color = out.color;
    pl.layout.glass = out.glass;
    const partNid = interactive ? opts.selectedNid : null;
    const gAttrs = interactive ? ` data-part-idx="${pl.index}" class="blk-part-g${active ? ' active' : ''}"` : '';
    S.push(`<g transform="translate(${pl.x} ${pl.y})"${gAttrs}>`);
    S.push(buildFrameBodySvg(pl.w, pl.h, pl.layout, partNid, gradId, sw, { proportional, openMm }));
    if(active){
      // деликатная тонкая синяя рамка вокруг выбранной части (без визуального шума)
      S.push(`<rect x="0" y="0" width="${pl.w}" height="${pl.h}" fill="none" stroke="${DIM_ACTIVE}" stroke-width="${Number((scaleRef * 0.005).toFixed(1))}" stroke-opacity="0.72" pointer-events="none"/>`);
    }
    S.push(`</g>`);
  });

  // 2. Стыки между рамами (вплотную + верхний мини-бейдж стыка)
  out.joints.forEach((j: BlockJointLayout) => {
    const sel = interactive && opts.selectedJointIdx === j.index;
    S.push(jointOverlaySvg(j, scaleRef, jointGrad, interactive, sel, isThumb, showTopTag));
  });

  // 3. Родные размерные цепочки GeoRomb
  if(showDims){
    S.push(georombDimsSvg(out, opts, {
      hasBottomInnerRow, leftInnerY, rightInnerY, hasStepLeft, hasStepRight, hasOuterRightTotal
    }));
  }

  S.push('</svg>');
  let svg = S.join('');
  if(!interactive){
    svg = svg
      .replace(/ data-nid="\d+"/g, '')
      .replace(/ onclick="selectNode\(\d+\)"/g, '')
      .replace(/ style="cursor:pointer"/g, '');
  }
  return { svg, vbX, vbY, vbW, vbH };
}
