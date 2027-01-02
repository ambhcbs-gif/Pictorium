import sharp from "sharp"
import type { TMDBImage } from "./tmdb"
import type { TextLogoStyle } from "./badge-svg/text-logo"

export interface TitleLogoReference {
  path: string
  originalTitle?: string
}

/** An original-language image is used only as a palette/shape reference, never composited. */
export function selectTitleLogoReference(logos: readonly TMDBImage[], originalLanguage?: string | null, originalTitle?: string | null): TitleLogoReference | null {
  const lang = originalLanguage?.toLowerCase().split("-")[0]
  const valid = logos.filter(logo => /^\/[A-Za-z0-9_.-]+\.(png|svg|webp|jpe?g)$/i.test(logo.file_path))
  const original = lang ? valid.find(logo => logo.iso_639_1?.toLowerCase() === lang) : undefined
  const fallback = valid.find(logo => logo.iso_639_1 === "en")
  const selected = original ?? fallback
  return selected ? { path: selected.file_path, originalTitle: original ? originalTitle ?? undefined : undefined } : null
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
const round = (n: number) => Math.round(n * 100) / 100

/** Infer an approximate dominant fill and typographic proportions from opaque,
 * interior pixels. Transparent margins, semitransparent shadows and thin
 * outlines receive little/no weight. This is not font or lettering matching. */
export async function analyzeTitleLogoReference(image: Buffer, originalTitle?: string): Promise<Pick<TextLogoStyle, "ink" | "widthScale" | "trackingEm"> | null> {
  try {
    const { data, info } = await sharp(image, { limitInputPixels: 20_000_000 })
      .resize(180, 180, { fit: "inside", withoutEnlargement: true })
      .ensureAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true })
    const { width: w, height: h, channels: c } = info
    const bins = new Map<number, { score: number; r: number; g: number; b: number; n: number }>()
    let left = w, right = -1, top = h, bottom = -1, count = 0
    const bucket = (i: number) => (data[i] >> 5) * 64 + (data[i + 1] >> 5) * 8 + (data[i + 2] >> 5)
    for (let y=0; y<h; y++) for (let x=0; x<w; x++) {
      const i=(y*w+x)*c
      if (data[i+3] < 220) continue
      count++; left=Math.min(left,x); right=Math.max(right,x); top=Math.min(top,y); bottom=Math.max(bottom,y)
      const key=bucket(i)
      const neighbors=[x>0?i-c:-1,x<w-1?i+c:-1,y>0?i-w*c:-1,y<h-1?i+w*c:-1]
      const inside=neighbors.filter(j=>j>=0 && data[j+3]>=220 && bucket(j)===key).length
      const value=bins.get(key) ?? {score:0,r:0,g:0,b:0,n:0}
      // Weight solid interior much more heavily than boundary details.
      const weight=1+inside*inside
      value.score+=weight; value.r+=data[i]*weight; value.g+=data[i+1]*weight; value.b+=data[i+2]*weight; value.n+=weight
      bins.set(key,value)
    }
    if (count<16) return null
    const main=[...bins.values()].sort((a,b)=>b.score-a.score)[0]
    const ink="#"+[main.r,main.g,main.b].map(n=>Math.round(n/main.n).toString(16).padStart(2,"0")).join("")
    const units=originalTitle ? [...originalTitle].reduce((n,ch)=>n+(/\s/u.test(ch)?0.25:/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(ch)?1:0.55),0) : 0
    if (units<1) return {ink}
    const density=(right-left+1)/Math.max(1,bottom-top+1)/units
    // Only moderate adjustments, to preserve legibility and avoid wildly
    // distorted CJK when the original logo consists of multiple lines.
    return {ink, widthScale:round(clamp(density,0.82,1.15)), trackingEm:round(clamp(0.05+(density-1)*0.025,0.02,0.08))}
  } catch {
    return null
  }
}
