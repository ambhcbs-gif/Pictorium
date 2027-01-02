import { createHash } from "node:crypto"
import sharp from "sharp"

/**
 * Verified Taiwan artwork supplement. Each entry is identified by media type
 * and TMDB ID, with an original local distributor/exhibitor source, fixed
 * bytes and a verified transparent logo, or reviewed title-only extraction. No user supplied URL,
 * generic scraping, OCR, or AI redrawing. Never label generated text official.
 * Source images are fetched only for a matching entry; no copyrighted poster
 * or derived image is bundled in the repository.
 */
interface CuratedTaiwanSource {
  readonly sourceUrl: string
  readonly sourcePage: string
  readonly sha256: string
  readonly size: { readonly width: number; readonly height: number }
}
interface CuratedTaiwanPoster extends CuratedTaiwanSource {
  readonly kind?: "poster-jpeg"
  readonly crop: { readonly left: number; readonly top: number; readonly width: number; readonly height: number }
  readonly exclude: { readonly left: number; readonly top: number }
  readonly ink: readonly [number, number, number]
  readonly alphaRed: readonly [number, number]
}
interface CuratedTaiwanPng extends CuratedTaiwanSource {
  readonly kind: "transparent-png"
}
export type CuratedTaiwanEntry = CuratedTaiwanPoster | CuratedTaiwanPng
const entries: Readonly<Record<string, CuratedTaiwanEntry>> = Object.freeze({
  // Sony Pictures Taiwan, Vieshow 2022 theatrical re-release. IMDb tt5726616.
  // Yellow lettering on blue, including the embedded English signature that
  // is part of the official Taiwan graphic. Exclude the actor credits.
  "movie:398818": {
    sourceUrl: "https://www.unicornpopcorn.com.tw/ForVsWeb/upload/film/film_20220923006.jpg",
    sourcePage: "https://www.vscinemas.com.tw/vsweb/film/detail.aspx?id=2964",
    sha256: "0d990721b2688a399dc151363a1d3d98fe81271d2fc06fee95b3ffe6b2194e9f",
    size: { width: 1000, height: 1429 },
    crop: { left: 185, top: 347, width: 635, height: 413 },
    exclude: { left: 440, top: 398 },
    ink: [247,235,19],
    alphaRed: [12,235],
  },
  // Netflix Taiwan canonical title page (IMDb tt8962124 / Netflix 81037371).
  // Exact white Traditional Chinese title-treatment image, not the Netflix brand logo.
  // Public CDN link may change: do not search alternate hashes or scrape on expiry.
  "tv:82596": {
    kind: "transparent-png",
    sourceUrl: "https://occ-0-3012-993.1.nflxso.net/dnm/api/v6/S4oi7EPZbv2UEPaukW54OORa0S8/AAAABQSeMiyCD7GUPCC5sX2IYnlkNuyX2ycWtAL_AlKOHz5krK1-cpF_hAJU9zlEtaAiomGeKwYcetBZblBfbm0lwJyBkOjHL5O8iA.png?r=d1b",
    sourcePage: "https://www.netflix.com/tw/title/81037371",
    sha256: "da9f3ea3aeb1c723ce8db8092faff647dfe8219d1617b92c6237e26d479d4b38",
    size:{width:361,height:87},
  },
})
export interface CuratedTaiwanLogo {
  readonly png: Buffer
  readonly key: string
}
export function curatedTaiwanEntry(mediaType: "movie" | "tv", tmdbId: number): CuratedTaiwanEntry | undefined {
  return entries[mediaType + ":" + tmdbId]
}

/** Extract the actual title silhouette from the manually verified source.
 * The red channel separates yellow strokes from the blue plate; use the
 * reference ink color to remove JPEG blue fringes from transparent edges.
 * Reject changed source bytes/dimensions, empty or mostly opaque output.
 */
export async function extractCuratedTaiwanLogo(source: Buffer, entry: CuratedTaiwanEntry): Promise<Buffer | null> {
  try {
    if (source.length > 1_048_576 || createHash("sha256").update(source).digest("hex") !== entry.sha256) return null
    const image = sharp(source, { limitInputPixels: 2_000_000 })
    const meta = await image.metadata()
    if (meta.width !== entry.size.width || meta.height !== entry.size.height) return null
    if (entry.kind === "transparent-png") {
      if(meta.format !== "png" || !meta.hasAlpha || (meta.pages ?? 1) !== 1)return null
      // Validate genuine visible and transparent pixels. Return the verified
      // PNG unchanged (including its original alpha and resolution).
      const {channels}=await sharp(source,{limitInputPixels:2_000_000}).ensureAlpha().stats()
      const alpha=channels.at(-1)
      return alpha && alpha.min < 255 && alpha.max > 0 && alpha.mean > 1 && alpha.mean < 254 ? source : null
    }
    if (meta.format !== "jpeg") return null
    const { data, info } = await image.extract(entry.crop).toColourspace("srgb").removeAlpha().raw().toBuffer({ resolveWithObject: true })
    const { width, height, channels } = info
    if (channels !== 3 || width !== entry.crop.width || height !== entry.crop.height) return null
    const out = Buffer.alloc(width * height * 4)
    let left = width, right = -1, top = height, bottom = -1, visible = 0, opaque = 0
    for (let y=0; y<height; y++) for (let x=0; x<width; x++) {
      if (x >= entry.exclude.left && y >= entry.exclude.top) continue
      const i = y*width+x
      const alpha = Math.round(255*Math.max(0, Math.min(1, (data[i*3]-entry.alphaRed[0])/(entry.alphaRed[1]-entry.alphaRed[0]))))
      if (!alpha) continue
      const p = i*4
      out[p] = entry.ink[0]; out[p+1] = entry.ink[1]; out[p+2] = entry.ink[2]; out[p+3] = alpha
      visible++; if (alpha >= 220) opaque++
      left=Math.min(left,x); right=Math.max(right,x); top=Math.min(top,y); bottom=Math.max(bottom,y)
    }
    if (visible < 100 || visible > width*height*.6 || opaque < 50 || right-left < 20 || bottom-top < 20) return null
    return await sharp(out, { raw: { width, height, channels: 4 } })
      .extract({ left, top, width: right-left+1, height: bottom-top+1 })
      .extend({top:4,bottom:4,left:4,right:4,background:{r:0,g:0,b:0,alpha:0}})
      .png().toBuffer()
  } catch { return null }
}

const CAP = 1_048_576
const cache = new Map<string, { until: number; result: CuratedTaiwanLogo | null }>()
const pending = new Map<string, Promise<CuratedTaiwanLogo | null>>()
async function loadEntry(entry: CuratedTaiwanEntry): Promise<CuratedTaiwanLogo | null> {
  try {
    // Exact allowlisted source URL, no credentials/cookies, no redirects.
    const res = await fetch(entry.sourceUrl, { redirect: "error", credentials: "omit", signal: AbortSignal.timeout(5000), cache:"no-store" })
    if (!res.ok || !res.body || !(entry.kind === "transparent-png" ? /^image\/png(?:;|$)/i : /^image\/jpeg(?:;|$)/i).test(res.headers.get("content-type") ?? "") ||
        Number(res.headers.get("content-length") ?? 0) > CAP) return null
    const reader = res.body.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > CAP) { await reader.cancel(); return null }
        chunks.push(value)
      }
    } finally { reader.releaseLock() }
    const png = await extractCuratedTaiwanLogo(Buffer.concat(chunks), entry)
    return png ? { png, key: "curated-tw:" + entry.sha256 } : null
  } catch { return null }
}

/** Deduplicate one bounded fetch per known entry. Short negative TTL keeps
 * a temporary source failure from hammering the exhibitor or breaking posters.
 */
export async function getCuratedTaiwanLogo(mediaType: "movie"|"tv", tmdbId: number, signal?: AbortSignal): Promise<CuratedTaiwanLogo | null> {
  if (signal?.aborted) return null
  const entry = curatedTaiwanEntry(mediaType,tmdbId)
  if (!entry) return null
  const id = mediaType+":"+tmdbId
  const cached = cache.get(id)
  if (cached && cached.until > Date.now()) return cached.result
  let work = pending.get(id)
  if (!work) {
    work = loadEntry(entry).then(result => {
      cache.set(id,{result,until:Date.now()+(result?24*60*60*1000:2*60*1000)})
      return result
    }).finally(()=>pending.delete(id))
    pending.set(id,work)
  }
  // The bounded shared operation must survive one caller disconnecting.
  if (!signal) return work
  return new Promise(resolve => {
    const aborted = () => resolve(null)
    signal.addEventListener("abort",aborted,{once:true})
    if (signal.aborted) aborted()
    void work.then(result => {
      signal.removeEventListener("abort",aborted)
      resolve(signal.aborted?null:result)
    })
  })
}
