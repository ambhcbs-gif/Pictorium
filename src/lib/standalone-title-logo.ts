import sharp from "sharp"
import { getDetails, getImages } from "./tmdb"
import { isTaiwanArtwork, taiwanTitleText } from "./title-language"
import { resolveTextLogo, resolveAutoWordmark, AUTO_WORDMARK_TRACK_FACTOR } from "./text-logo"
import { buildTextLogoBuffer } from "./svg-badge"
import { fetchLogoImg } from "./poster-render-helpers"
import { fetchValidatedCustomImage } from "./custom-poster-base"
import { selectTitleLogoReference, analyzeTitleLogoReference, selectSecondaryTitleLogo } from "./title-logo-reference"
import { composeBilingualTitleLogo } from "./bilingual-title-logo"
import { isCustomPosterUrl } from "./utils"
import { curatedTaiwanEntry, getCuratedTaiwanLogo } from "./curated-taiwan-title-logo"
import { adaptDetailImageLogo, adaptDetailTextLogoStyle } from "./detail-logo-contrast"
import type { Mapping } from "./types"

export type StandaloneLogoSource = "official-tw" | "official-tw-curated" | "taiwan-text" | "original-text" | "saved-image" | "saved-text" | "disabled";
export interface StandaloneLogoResult { png: Buffer; source: StandaloneLogoSource; transient?: boolean; contrastAdjusted?: boolean }
export interface StandaloneLogoRequest {
  mediaType: "movie" | "tv";
  tmdbId: number;
  tmdbKey?: string;
  mapping: Mapping | null;
  signal: AbortSignal;
}

const safeTmdbPath = (p: string) => /^\/[A-Za-z0-9_.-]+\.(png|svg|webp|jpe?g)$/i.test(p)

/** Never return a poster, plate or opaque bitmap as a transparent title logo. */
export async function transparentLogoPng(source: Buffer): Promise<Buffer | null> {
  try {
    const png = await sharp(source, { limitInputPixels: 20_000_000 })
      .resize({ width: 1600, height: 640, fit: "inside", withoutEnlargement: true })
      .ensureAlpha().toColourspace("srgb").png().toBuffer()
    const { channels } = await sharp(png).stats()
    if (channels.length !== 4 || channels[3].max === 0 || channels[3].min === 255) return null
    return png
  } catch { return null }
}

async function manualImage(path: string, signal: AbortSignal): Promise<Buffer | null> {
  try {
    const raw = isCustomPosterUrl(path) ? await fetchValidatedCustomImage(path, signal)
      : safeTmdbPath(path) ? await fetchLogoImg(path, signal) : null
    return raw ? transparentLogoPng(raw) : null
  } catch { return null }
}

export async function renderStandaloneLogo({mediaType,tmdbId,tmdbKey,mapping,signal}:StandaloneLogoRequest): Promise<StandaloneLogoResult | null> {
  if (mapping?.logoDisabled === true) {
    // A successful transparent response preserves an explicit no-logo choice.
    const png=await sharp({create:{width:1,height:1,channels:4,background:{r:0,g:0,b:0,alpha:0}}}).png().toBuffer()
    return {png,source:"disabled"}
  }
  const typed = resolveTextLogo(mapping?.logoText, mapping?.logoFont)
  if (!typed && mapping?.logoPath) {
    const png=await manualImage(mapping.logoPath,signal)
    if (png) return {png,source:"saved-image"}
  }
  if (!tmdbKey) {
    if (typed) return {png:await buildTextLogoBuffer(typed.text,typed.font),source:"saved-text",transient:true}
    return null
  }
  const detailsPromise=getDetails(mediaType,tmdbId,"zh-TW",tmdbKey,signal,8000,true)
  const imagesPromise=getImages(mediaType,tmdbId,"zh,en,null",tmdbKey,signal,8000)
  const [details,images]=await Promise.all([
    detailsPromise.catch(()=>null),
    imagesPromise.catch(()=>null),
  ])
  let transient=!details || !images
  let logos=images?.logos ?? []
  if (!typed) {
    const official=logos.find(l=>isTaiwanArtwork(l) && safeTmdbPath(l.file_path))
    if (official) {
      const png=await manualImage(official.file_path,signal)
      if (png) {
        const display = await adaptDetailImageLogo(png)
        return {png:display.png,source:"official-tw",contrastAdjusted:display.adjusted}
      }
      transient=true
    }
    if (curatedTaiwanEntry(mediaType,tmdbId)) {
      const curated = await getCuratedTaiwanLogo(mediaType,tmdbId,signal)
      if (curated) {
        const display = await adaptDetailImageLogo(curated.png)
        return { png:display.png, source:"official-tw-curated",contrastAdjusted:display.adjusted }
      }
      transient = true
    }
  }

  const localized=details && taiwanTitleText(details)
  const auto=resolveAutoWordmark({enabled:true,preserveCase:true,title:localized,hasImageLogo:false,hasTypedText:false,logoDisabled:false,baseIsTextless:true})
  const textLogo=typed ?? auto
  if (!textLogo) return null
  const originalTitle=details?.original_title || details?.original_name
  const originalLanguage=details?.original_language
  // Automatic Chinese title uses a small, verified English/original logo as
  // secondary artwork, with one bounded reference fetch.
  let style: Parameters<typeof buildTextLogoBuffer>[2] = typed ? undefined : {trackingEm:AUTO_WORDMARK_TRACK_FACTOR}
  let secondary: Buffer | undefined
  let secondaryAdjusted = false
  if (!typed && /\p{Script=Han}/u.test(textLogo.text)) {
    style={...style,fontClass:"bold",alignment:"center"}
    try {
      const refSignal=AbortSignal.any([signal,AbortSignal.timeout(2500)])
      if (originalLanguage && !["zh","en"].includes(originalLanguage) && !logos.some(l=>l.iso_639_1===originalLanguage)) {
        const originalImages=await getImages(mediaType,tmdbId,originalLanguage,tmdbKey,refSignal,2500)
        logos=[...logos,...originalImages.logos]
      }
      const selected=selectSecondaryTitleLogo(logos,originalLanguage,originalTitle)
      const ref=selected ?? selectTitleLogoReference(logos,originalLanguage,originalTitle)
      if (ref) {
        const raw=await fetchLogoImg(ref.path,refSignal)
        const matched=await analyzeTitleLogoReference(raw,ref.originalTitle)
        if (matched) style={...style,...matched,alignment:"center"}
        if (selected?.path===ref.path) {
          const safe=await transparentLogoPng(raw)
          if(safe){const display=await adaptDetailImageLogo(safe);secondary=display.png;secondaryAdjusted=display.adjusted}
        }
      }
    } catch { transient=true }
  }
  const adapted = typed ? {style,adjusted:false} : adaptDetailTextLogoStyle(style)
  const primary=await buildTextLogoBuffer(textLogo.text,textLogo.font,adapted.style)
  const png=(secondary && await composeBilingualTitleLogo(primary,secondary)) || primary
  // Details are already normalized by the shared strict Taiwan metadata path.
  // Compare explicit original text, not a guessed region inferred from script.
  const isLocal=!!localized && localized!==originalTitle
  return {png,source:typed?"saved-text":isLocal?"taiwan-text":"original-text",transient,contrastAdjusted:adapted.adjusted || secondaryAdjusted}
}
