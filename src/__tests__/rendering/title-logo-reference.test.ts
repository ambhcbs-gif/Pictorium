import { describe, expect, it } from "vitest"
import sharp from "sharp"
import { analyzeTitleLogoReference, selectTitleLogoReference } from "../../lib/title-logo-reference"
import { buildTextLogoSvg } from "../../lib/badge-svg-shared"
import { buildTextLogoBuffer } from "../../lib/svg-badge"
import type { TMDBImage } from "../../lib/tmdb"

const logo = (path: string, language: string): TMDBImage => ({file_path:path,iso_639_1:language,width:160,height:50,aspect_ratio:3.2,vote_average:5,vote_count:1})

describe("Taiwan generated title appearance", () => {
  it("uses only original or English reference images, never an arbitrary external URL", () => {
    const images=[logo("/chinese.png","zh"),logo("/english.png","en"),logo("/japanese.svg","ja"),logo("https://evil.example/logo.png","ko")]
    expect(selectTitleLogoReference(images,"ja","日本語")).toEqual({path:"/japanese.svg",originalTitle:"日本語"})
    expect(selectTitleLogoReference(images,"ko","원문")).toEqual({path:"/english.png",originalTitle:undefined})
    expect(selectTitleLogoReference([images[0]],"ja","日本語")).toBeNull()
  })

  it("samples dominant opaque ink, ignoring a large translucent shadow", async () => {
    const ref=await sharp(Buffer.from('<svg width="160" height="60"><rect x="0" y="0" width="160" height="60" fill="black" opacity=".20"/><rect x="15" y="15" width="130" height="30" fill="#ef3721"/></svg>')).png().toBuffer()
    const result=await analyzeTitleLogoReference(ref,"TITLE")
    expect(result?.ink).toBe("#ef3721")
    expect(result?.widthScale).toBeGreaterThan(1)
    expect(buildTextLogoSvg("台灣片名","inter",result!).svg).toContain('fill="#ef3721"')
    expect(buildTextLogoSvg("台灣片名","inter",result!).svg).not.toContain('stroke=')
  })

  it("has a safe fallback for missing or unreadable artwork",async()=>{
    expect(await analyzeTitleLogoReference(Buffer.from("broken"))).toBeNull()
    expect(buildTextLogoSvg("台灣片名","inter",{ink:'url(https://evil.example/)'}).svg).toContain('fill="#ffffff"')
  })

  it("does not reuse a wordmark bitmap when color or width changes",async()=>{
    const red=await buildTextLogoBuffer("Dune","inter",{ink:"#ff0000",widthScale:0.85})
    const blue=await buildTextLogoBuffer("Dune","inter",{ink:"#0000ff",widthScale:0.85})
    const wide=await buildTextLogoBuffer("Dune","inter",{ink:"#ff0000",widthScale:1.15})
    expect(blue.equals(red)).toBe(false)
    expect(wide.equals(red)).toBe(false)
    expect(await buildTextLogoBuffer("Dune","inter",{ink:"#ff0000",widthScale:0.85})).toBe(red)
  }, 20_000)
})
