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

describe("reference-sensitive traditional Chinese typography",()=>{
  it("detects distinct text rows and preserves their alignment",async()=>{
    const ref=await sharp(Buffer.from('<svg width="300" height="180"><g fill="#edcf56"><rect x="30" y="10" width="230" height="36"/><rect x="30" y="70" width="130" height="36"/></g><rect x="120" y="150" width="40" height="5" fill="white"/></svg>')).png().toBuffer()
    const style=await analyzeTitleLogoReference(ref,"BEHIND HER EYES")
    expect(style?.lineWidths).toHaveLength(2)
    expect(style?.alignment).toBe("left")
    expect(style?.lineWidths?.[1]).toBeCloseTo(.57,1)
    const {svg,w,h}=buildTextLogoSvg("三人要守密，兩人得死去","inter",style!)
    expect(svg.match(/<text /g)).toHaveLength(2)
    expect(svg.replace(/<[^>]+>/g,"")).toBe("三人要守密，兩人得死去")
    expect(w/h).toBeLessThan(4)
  })
  it("identifies thin and highly contrasting strokes conservatively",async()=>{
    const thin=await sharp(Buffer.from('<svg width="220" height="100"><g fill="white"><path d="M10 10h4v80h-4z M30 10h4v80h-4z M50 10h4v80h-4z M10 10h44v4H10z M10 86h44v4H10z"/></g></svg>')).png().toBuffer()
    const a=await analyzeTitleLogoReference(thin,"H")
    expect(a?.fontClass).toBe("regular")
    const serif=await sharp(Buffer.from('<svg width="220" height="100"><g fill="white"><path d="M10 10h22v80H10z M50 10h22v80H50z M90 10h22v80H90z M2 10h118v3H2z M2 87h118v3H2z"/></g></svg>')).png().toBuffer()
    const b=await analyzeTitleLogoReference(serif,"III")
    expect(b?.fontClass).toBe("serif")
  })
  it("renders each font and different row layouts as distinct transparent PNGs",async()=>{
    const text="三人要守密，兩人得死去"
    const variants=await Promise.all((["bold","regular","serif","rounded"] as const).map(fontClass=>buildTextLogoBuffer(text,"inter",{fontClass,lineWidths:[1,.8],alignment:"center",ink:"#f2cc78"})))
    expect(new Set(variants.map(v=>v.toString("base64"))).size).toBe(4)
    for(const image of variants){
      const info=await sharp(image).metadata()
      const stats=await sharp(image).stats()
      expect(info.height).toBeLessThanOrEqual(641)
      expect(stats.channels[3].min).toBe(0)
      expect(stats.channels[3].max).toBe(255)
    }
    const stretched=await buildTextLogoBuffer(text,"inter",{fontClass:"serif",lineWidths:[1],ink:"#f2cc78"})
    expect(stretched.equals(variants[2])).toBe(false)
  },30000)
  it("rejects opaque plates and preserves escaped text",async()=>{
    const opaque=await sharp({create:{width:100,height:100,channels:3,background:"white"}}).png().toBuffer()
    expect(await analyzeTitleLogoReference(opaque)).toBeNull()
    expect(buildTextLogoSvg("台灣<script>","inter",{fontClass:"rounded",lineWidths:[1]}).svg).not.toContain("<script>")
  })
})

it("preserves a detected smooth color gradient without introducing borders",async()=>{
  const ref=await sharp(Buffer.from('<svg width="200" height="100"><defs><linearGradient id="g" x1="0%" x2="0%" y1="0%" y2="100%"><stop offset="0%" stop-color="#fff19d"/><stop offset="100%" stop-color="#c43a21"/></linearGradient></defs><rect x="15" y="10" width="170" height="76" fill="url(#g)"/></svg>')).png().toBuffer()
  const style=await analyzeTitleLogoReference(ref,"TITLE")
  expect(style?.gradient).toHaveLength(2)
  const {svg}=buildTextLogoSvg("台灣片名","inter",style!)
  expect(svg).toContain('fill="url(#title-ink)"')
  expect(svg).not.toContain("stroke=")
})
