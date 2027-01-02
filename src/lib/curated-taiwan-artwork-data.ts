/** Exact reviewed public artwork provenance. No image bytes or credentials.
 * Kept separate from the server decoder so editor selection shares the catalog.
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
export const curatedTaiwanEntries: Readonly<Record<string, CuratedTaiwanEntry>> = Object.freeze({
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

export function hasCuratedTaiwanLogoEntry(mediaType: string, tmdbId: number): boolean {
  return Object.prototype.hasOwnProperty.call(curatedTaiwanEntries, mediaType + ":" + tmdbId)
}
