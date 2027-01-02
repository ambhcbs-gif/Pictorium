import sharp from "sharp"
import { logoContrast, logoInkLuminance, buildLogoScrim, logoScrimStrength, posterLogoZoneLuminance, buildLogoShadow } from "./logo-contrast"
import type { PosterComposite } from "./poster-render-helpers"

export type LogoRect = { left: number; top: number; w: number; h: number }
type LogoLayer = LogoRect & PosterComposite
const GRID = 96
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

function overlaps(a: LogoRect, b: LogoRect, gap: number) {
  return a.left < b.left + b.w + gap && a.left + a.w + gap > b.left
    && a.top < b.top + b.h + gap && a.top + a.h + gap > b.top
}

/** Bounded local image analysis. No model downloads, network or paid inference.
 * Subject risk is a conservative edge/chroma/skin-colour heuristic, not facial
 * recognition. Uniform images and ambiguous improvements retain the old layout.
 */
export async function chooseSmartLogoPlacement(
  poster: Buffer, logo: Buffer, current: LogoRect, cw: number, ch: number,
  obstacles: readonly LogoRect[], canShrink = true,
): Promise<LogoRect> {
  // Portrait artwork always keeps the title on the horizontal centreline.
  // This includes the fallback when a previous badge pass nudged it sideways.
  // Landscape layouts retain the existing freedom to move left or right.
  const centerHorizontally = ch > cw
  if (centerHorizontally) current = { ...current, left: Math.round((cw - current.w) / 2) }
  const gw = GRID, gh = Math.max(1, Math.round(GRID * ch / cw))
  const { data } = await sharp(poster).resize(gw, gh, { fit: "fill" }).removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true })
  const lum = new Float32Array(gw * gh), skin = new Float32Array(gw * gh), edge = new Float32Array(gw * gh)
  const linear = (v: number) => { const x = v / 255; return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4 }
  for (let i = 0; i < lum.length; i++) {
    const r = data[i * 3], g = data[i * 3 + 1], b = data[i * 3 + 2]
    lum[i] = .2126 * linear(r) + .7152 * linear(g) + .0722 * linear(b)
    // Broad skin-like chroma, deliberately a soft penalty rather than a face label.
    skin[i] = r > 65 && r > g * 1.04 && g > b * .93 && r - b > 13 && r - g < 105 ? 1 : 0
  }
  for (let y = 1; y < gh - 1; y++) for (let x = 1; x < gw - 1; x++) {
    const i = y * gw + x
    const dx = Math.abs(lum[i - 1] - lum[i + 1]), dy = Math.abs(lum[i - gw] - lum[i + gw])
    // Include chromatic edges (equal-luminance hair/background boundaries).
    let color = 0
    for (let c = 0; c < 3; c++) color += Math.abs(data[(i - 1) * 3 + c] - data[(i + 1) * 3 + c]) + Math.abs(data[(i - gw) * 3 + c] - data[(i + gw) * 3 + c])
    edge[i] = Math.min(1, (dx + dy) * 1.2 + color / 1530)
  }
  const ink = await logoInkLuminance(logo)
  if (ink == null) return current
  const margin = Math.round(Math.min(cw, ch) * .035), gap = Math.max(5, Math.round(Math.min(cw, ch) * .018))
  function score(box: LogoRect) {
    if (box.left < 0 || box.top < 0 || box.left + box.w > cw || box.top + box.h > ch || obstacles.some(o => overlaps(box, o, gap))) return -Infinity
    const x0 = clamp(Math.floor(box.left * gw / cw), 0, gw - 1), x1 = clamp(Math.ceil((box.left + box.w) * gw / cw), x0 + 1, gw)
    const y0 = clamp(Math.floor(box.top * gh / ch), 0, gh - 1), y1 = clamp(Math.ceil((box.top + box.h) * gh / ch), y0 + 1, gh)
    let n = 0, l = 0, sq = 0, e = 0, s = 0, readable = 0
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = y * gw + x, v = lum[i]; n++; l += v; sq += v * v; e += edge[i]; s += skin[i]
      readable += Math.min(1, logoContrast(ink, v) / 3)
    }
    const variance = Math.sqrt(Math.max(0, sq / n - (l / n) ** 2))
    const movement = Math.abs(box.top - current.top) / ch + Math.abs(box.left - current.left) / cw
    // Prefer full-size and legacy placement unless the new region is visibly better.
    const shrink = 1 - box.w / current.w
    return readable / n * 1.05 - e / n * 1.45 - variance * 1.2 - s / n * .8 - movement * .14 - shrink * .85
  }
  const originalScore = score(current)
  let best = current, bestScore = originalScore
  for (const scale of canShrink ? [1, .88, .76] : [1]) {
    const w = Math.max(1, Math.round(current.w * scale)), h = Math.max(1, Math.round(current.h * scale))
    if (w < cw * .22 || w > cw - 2 * margin || h > ch - 2 * margin) continue
    const xs = centerHorizontally
      ? new Set([Math.round((cw - w) / 2)])
      : new Set([current.left, ...Array.from({ length: 5 }, (_, i) => Math.round(margin + (cw - w - 2 * margin) * i / 4))])
    const ys = new Set([current.top, ...Array.from({ length: 13 }, (_, i) => Math.round(margin + (ch - h - 2 * margin) * i / 12))])
    for (const left of xs) for (const top of ys) {
      if (left < margin || top < margin || left + w > cw - margin || top + h > ch - margin) continue
      const box = { left, top, w, h }, value = score(box)
      if (value > bestScore + 1e-6) { best = box; bestScore = value }
    }
  }
  if (!Number.isFinite(bestScore) || (Number.isFinite(originalScore) && bestScore < originalScore + .085)) return current
  return best
}

/** Runs after the badge collision pass. Measure actual painted badge layers,
 * retain old output on error/no improvement, and regenerate effects only once
 * the new position is fully ready. The poster's existing render cache stores it.
 */
export async function relocateAutoLogo(args: {
  poster: Buffer; logo: LogoLayer; originalLogo: Buffer; composites: PosterComposite[]
  oldScrim: PosterComposite | null; oldShadow: PosterComposite | null
  cw: number; ch: number; scrimDisabled?: boolean; shadow?: boolean; canShrink?: boolean
}): Promise<void> {
  const { poster, logo, originalLogo, composites, oldScrim, oldShadow, cw, ch } = args
  const at = composites.indexOf(logo)
  if (at < 0) return
  const obstacles = await Promise.all(composites.slice(at + 1).map(async layer => {
    const m = await sharp(layer.input).metadata()
    return { left: layer.left, top: layer.top, w: m.width ?? 0, h: m.height ?? 0 }
  }))
  // Final standalone type icon may be appended after this pass.
  obstacles.push({ left: 0, top: ch - Math.round(ch * .045), w: Math.round(cw * .07), h: Math.round(ch * .045) })
  const pos = await chooseSmartLogoPlacement(poster, originalLogo, logo, cw, ch, obstacles, args.canShrink)
  if (pos.left === logo.left && pos.top === logo.top && pos.w === logo.w && pos.h === logo.h) return
  const image = pos.w === logo.w && pos.h === logo.h ? logo.input : await sharp(logo.input).resize(pos.w, pos.h, { fit: "fill" }).png().toBuffer()
  const layers: PosterComposite[] = []
  if (!args.scrimDisabled) {
    const [ink, zone] = await Promise.all([logoInkLuminance(originalLogo), posterLogoZoneLuminance(poster, { left: pos.left, top: pos.top, width: pos.w, height: pos.h })])
    const strength = logoScrimStrength(logoContrast(ink, zone))
    const png = strength > 0 ? await buildLogoScrim(pos.w, pos.h, strength, (ink ?? 0) > .5, cw, ch) : null
    if (png) {
      const m = await sharp(png).metadata(), w = m.width ?? 0, h = m.height ?? 0
      layers.push({ input: png, left: clamp(Math.round(pos.left + (pos.w - w) / 2), 0, Math.max(0, cw - w)), top: clamp(Math.round(pos.top + (pos.h - h) / 2), 0, Math.max(0, ch - h)) })
    }
  }
  if (args.shadow) {
    const sh = await buildLogoShadow(image, pos.w, pos.h)
    if (sh) {
      const x = pos.left - sh.pad, y = pos.top - sh.pad + sh.dy, w = pos.w + sh.pad * 2, h = pos.h + sh.pad * 2
      const left = Math.max(0, x), top = Math.max(0, y), right = Math.min(cw, x + w), bottom = Math.min(ch, y + h)
      if (right > left && bottom > top) {
        const png = await sharp(sh.png).extract({ left: left - x, top: top - y, width: right - left, height: bottom - top }).png().toBuffer()
        layers.push({ input: png, left, top })
      }
    }
  }
  // Atomic mutation: failures above leave the original effects and geometry intact.
  for (const layer of [oldScrim, oldShadow]) {
    if (layer) { const i = composites.indexOf(layer); if (i >= 0) composites.splice(i, 1) }
  }
  composites.splice(composites.indexOf(logo), 0, ...layers)
  Object.assign(logo, pos, { input: image })
}
