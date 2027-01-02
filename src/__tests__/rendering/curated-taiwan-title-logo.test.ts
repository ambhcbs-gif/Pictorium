import { createHash } from "node:crypto"
import sharp from "sharp"
import { describe, expect, it, vi } from "vitest"
import { curatedTaiwanEntry, extractCuratedTaiwanLogo, getCuratedTaiwanLogo, type CuratedTaiwanEntry } from "@/lib/curated-taiwan-title-logo"

async function fixture() {
  const source = await sharp(Buffer.from('<svg width="100" height="100"><rect width="100" height="100" fill="#0167b4"/><path d="M10 10 H25 V70 H10 Z M40 15 H65 V60 H40 Z" fill="#f7eb13"/><rect x="80" y="80" width="20" height="20" fill="#f7eb13"/></svg>')).jpeg({quality:100}).toBuffer()
  const entry:CuratedTaiwanEntry = {
    sourceUrl:"https://example.invalid/fixture.jpg",sourcePage:"https://example.invalid/fixture",
    sha256:createHash("sha256").update(source).digest("hex"),
    size:{width:100,height:100},crop:{left:0,top:0,width:100,height:100},exclude:{left:75,top:75},
    ink:[247,235,19],alphaRed:[12,235],
  }
  return {source,entry}
}

describe("reviewed Taiwan poster wordmark supplement",()=>{
  it("resolves only the precise known artwork identity, not a different type or title",()=>{
    expect(curatedTaiwanEntry("movie",398818)?.sourcePage).toContain("vscinemas.com.tw")
    expect(curatedTaiwanEntry("tv",398818)).toBeUndefined()
    expect(curatedTaiwanEntry("movie",398819)).toBeUndefined()
    expect(curatedTaiwanEntry("tv",82596)?.sourcePage).toBe("https://www.netflix.com/tw/title/81037371")
    expect(curatedTaiwanEntry("movie",82596)).toBeUndefined()
  })
  it("never fetches arbitrary or unregistered IDs",async()=>{
    const spy=vi.spyOn(globalThis,"fetch")
    try {
      expect(await getCuratedTaiwanLogo("tv",398818)).toBeNull()
      expect(await getCuratedTaiwanLogo("movie",0)).toBeNull()
      expect(spy).not.toHaveBeenCalled()
    } finally {spy.mockRestore()}
  })
  it("preserves the inspected letter silhouette, removes opaque background and excludes the credit area",async()=>{
    const {source,entry}=await fixture()
    const png=await extractCuratedTaiwanLogo(source,entry)
    expect(png).not.toBeNull()
    const {width,height,hasAlpha}=await sharp(png!).metadata()
    expect(hasAlpha).toBe(true)
    expect(width).toBeLessThan(80)
    expect(height).toBeLessThan(82)
    const stat=await sharp(png!).stats()
    expect(stat.channels[3].min).toBe(0)
    expect(stat.channels[3].max).toBe(255)
    const {data,info}=await sharp(png!).raw().toBuffer({resolveWithObject:true})
    let observed=0
    for(let p=0;p<data.length;p+=info.channels)if(data[p+3]>=220){
      expect([...data.subarray(p,p+3)]).toEqual([247,235,19])
      observed++
    }
    expect(observed).toBeGreaterThan(500)
  })
  it("passes a verified original transparent PNG through byte-for-byte",async()=>{
    const source=await sharp(Buffer.from('<svg width="110" height="40"><rect x="8" y="6" width="94" height="28" fill="#ffffff"/></svg>')).png().toBuffer()
    const entry:CuratedTaiwanEntry={
      kind:"transparent-png",sourceUrl:"https://example.invalid/logo.png",sourcePage:"https://example.invalid/title",
      sha256:createHash("sha256").update(source).digest("hex"),size:{width:110,height:40},
    }
    expect(await extractCuratedTaiwanLogo(source,entry)).toBe(source)
    expect(await extractCuratedTaiwanLogo(source,{...entry,sha256:"0".repeat(64)})).toBeNull()
    expect(await extractCuratedTaiwanLogo(source,{...entry,size:{width:109,height:40}})).toBeNull()
    for(const transparent of [false,true]){
      const invalid=await sharp({create:{width:110,height:40,channels:4,background:{r:255,g:255,b:255,alpha:transparent?0:1}}}).png().toBuffer()
      expect(await extractCuratedTaiwanLogo(invalid,{...entry,sha256:createHash("sha256").update(invalid).digest("hex")})).toBeNull()
    }
  })
  it("fails closed if source bytes or geometry change",async()=>{
    const {source,entry}=await fixture()
    expect(await extractCuratedTaiwanLogo(source,{...entry,sha256:"0".repeat(64)})).toBeNull()
    expect(await extractCuratedTaiwanLogo(source,{...entry,size:{width:99,height:100}})).toBeNull()
    const changed=Buffer.concat([source,Buffer.from([0])])
    expect(await extractCuratedTaiwanLogo(changed,entry)).toBeNull()
  })
  it("does not dispatch on an aborted render",async()=>{
    const spy=vi.spyOn(globalThis,"fetch")
    try {
      expect(await getCuratedTaiwanLogo("movie",398818,AbortSignal.abort())).toBeNull()
      expect(spy).not.toHaveBeenCalled()
    } finally {spy.mockRestore()}
  })
})
