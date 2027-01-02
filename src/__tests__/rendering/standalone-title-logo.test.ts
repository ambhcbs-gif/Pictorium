import sharp from "sharp"
import { describe, expect, it, beforeEach, vi } from "vitest"
import { NextRequest } from "next/server"
import { renderStandaloneLogo, transparentLogoPng } from "@/lib/standalone-title-logo"
import { curatedTaiwanEntry, getCuratedTaiwanLogo } from "@/lib/curated-taiwan-title-logo"
import { getDetails, getImages } from "@/lib/tmdb"
import { fetchLogoImg } from "@/lib/poster-render-helpers"
import { buildTextLogoBuffer } from "@/lib/svg-badge"
import type { TMDBImage } from "@/lib/tmdb"
import type { Mapping } from "@/lib/types"
import { GET } from "@/app/api/logo/[type]/[id]/route"
import { admitPosterRequest } from "@/app/api/poster/[type]/[id]/admission"
import { getById } from "@/lib/store"
import { cacheClear } from "@/lib/cache"
vi.mock("@/lib/curated-taiwan-title-logo",()=>({curatedTaiwanEntry:vi.fn(),getCuratedTaiwanLogo:vi.fn()}))
vi.mock("@/lib/tmdb",()=>({getDetails:vi.fn(),getImages:vi.fn()}))
vi.mock("@/lib/poster-render-helpers",()=>({fetchLogoImg:vi.fn()}))
vi.mock("@/lib/custom-poster-base",()=>({fetchValidatedCustomImage:vi.fn()}))
vi.mock("@/app/api/poster/[type]/[id]/admission",()=>({admitPosterRequest:vi.fn()}))
vi.mock("@/lib/store",()=>({getById:vi.fn()}))
vi.mock("@/lib/svg-badge", async()=>({
  buildTextLogoBuffer:vi.fn(async(text:string,_font:string,style?:{ink?:string}) => {
    // Fast actual transparent fixture, while the established wordmark suite
    // separately tests font and precisely rendered text.
    const color=style?.ink ?? "#ffffff"
    return sharp(Buffer.from(`<svg width="200" height="60"><rect x="12" y="10" width="170" height="40" fill="${color}"/></svg>`)).png().toBuffer()
  })
}))
const img=(path:string,lang:string,region?:string):TMDBImage=>({file_path:path,iso_639_1:lang,iso_3166_1:region,aspect_ratio:4,width:200,height:50,vote_average:5,vote_count:1})
const details={id:1,name:"三人要守密，兩人得死去",original_name:"Behind Her Eyes",original_language:"en",translations:{translations:[{iso_639_1:"zh",iso_3166_1:"TW",data:{name:"三人要守密，兩人得死去"}}]}}
const request={mediaType:"tv" as const,tmdbId:1,tmdbKey:"test",mapping:null,signal:AbortSignal.timeout(20000)}
const transparent=()=>sharp(Buffer.from('<svg width="200" height="70"><rect x="8" y="10" width="170" height="40" fill="#b42035"/></svg>')).png().toBuffer()
beforeEach(()=>{
  vi.clearAllMocks();cacheClear()
  vi.mocked(curatedTaiwanEntry).mockReturnValue(undefined)
  vi.mocked(getCuratedTaiwanLogo).mockResolvedValue(null)
  vi.mocked(getDetails).mockResolvedValue(details as never)
  vi.mocked(getImages).mockResolvedValue({id:1,logos:[],posters:[],backdrops:[]})
  vi.mocked(fetchLogoImg).mockImplementation(async()=>transparent())
  vi.mocked(getById).mockResolvedValue(null)
  vi.mocked(admitPosterRequest).mockResolvedValue({mediaType:"tv",tmdbId:1,scopedUser:null,effTmdbKey:"test"} as never)
})

describe("transparent standalone Taiwan logo",()=>{
  it("picks explicitly Taiwan artwork over generic Chinese, CN or HK",async()=>{
    vi.mocked(getImages).mockResolvedValue({id:1,logos:[img("/cn.png","zh","CN"),img("/hk.png","zh","HK"),img("/generic.png","zh"),img("/tw.png","zh","TW")],posters:[],backdrops:[]})
    const result=await renderStandaloneLogo(request)
    expect(result?.source).toBe("official-tw")
    expect(fetchLogoImg).toHaveBeenCalledExactlyOnceWith("/tw.png",request.signal)
    expect((await sharp(result!.png).metadata()).hasAlpha).toBe(true)
    expect(buildTextLogoBuffer).not.toHaveBeenCalled()
  })
  it("uses a curated verified Taiwan title when no official TMDB logo exists",async()=>{
    vi.mocked(curatedTaiwanEntry).mockReturnValue({} as never)
    vi.mocked(getCuratedTaiwanLogo).mockResolvedValue({png:await transparent(),key:"curated"})
    const result=await renderStandaloneLogo(request)
    expect(result?.source).toBe("official-tw-curated")
    expect(buildTextLogoBuffer).not.toHaveBeenCalled()
  })
  it("retains original priority and manual overrides when a curated title exists",async()=>{
    vi.mocked(curatedTaiwanEntry).mockReturnValue({} as never)
    vi.mocked(getImages).mockResolvedValue({id:1,logos:[img("/tw.png","zh","TW")],posters:[],backdrops:[]})
    expect((await renderStandaloneLogo(request))?.source).toBe("official-tw")
    expect(getCuratedTaiwanLogo).not.toHaveBeenCalled()
    expect((await renderStandaloneLogo({...request,mapping:{logoText:"自訂",logoFont:"inter"} as Mapping}))?.source).toBe("saved-text")
    expect(getCuratedTaiwanLogo).not.toHaveBeenCalled()
  })
  it("falls back to Taiwan text if the verified source cannot be reached",async()=>{
    vi.mocked(curatedTaiwanEntry).mockReturnValue({} as never)
    const result=await renderStandaloneLogo(request)
    expect(result?.source).toBe("taiwan-text")
    expect(result?.transient).toBe(true)
  })
  it("brightens an automatic official black logo without replacing its identity",async()=>{
    const black = await sharp(Buffer.from('<svg width="200" height="70"><rect x="8" y="10" width="170" height="40" fill="#000000"/></svg>')).png().toBuffer()
    vi.mocked(fetchLogoImg).mockResolvedValue(black)
    vi.mocked(getImages).mockResolvedValue({id:1,logos:[img("/tw.png","zh","TW")],posters:[],backdrops:[]})
    const result=await renderStandaloneLogo(request)
    expect(result?.source).toBe("official-tw")
    expect(result?.contrastAdjusted).toBe(true)
    expect((await sharp(result!.png).stats()).channels[0].max).toBe(242)
  })
  it("preserves manual image selection even when black",async()=>{
    const black=await sharp(Buffer.from('<svg width="200" height="70"><rect x="8" y="10" width="170" height="40" fill="#000000"/></svg>')).png().toBuffer()
    vi.mocked(fetchLogoImg).mockResolvedValue(black)
    const result=await renderStandaloneLogo({...request,mapping:{logoPath:"/manual.png"} as Mapping})
    expect(result?.source).toBe("saved-image")
    expect(result?.contrastAdjusted).toBeUndefined()
    expect((await sharp(result!.png).stats()).channels[0].max).toBe(0)
  })
  it("uses a Taiwan text wordmark and a smaller English logo",async()=>{
    vi.mocked(getImages).mockResolvedValue({id:1,logos:[img("/chinese.png","zh","CN"),img("/english.png","en")],posters:[],backdrops:[]})
    const result=await renderStandaloneLogo(request)
    expect(result?.source).toBe("taiwan-text")
    expect(result?.contrastAdjusted).toBe(true)
    expect(buildTextLogoBuffer).toHaveBeenCalledWith("三人要守密，兩人得死去",expect.any(String),expect.objectContaining({ink:expect.stringMatching(/^#[0-9a-f]{6}$/)}))
    expect(fetchLogoImg).toHaveBeenCalledWith("/english.png",expect.anything())
    // Two stacked alpha bands; the original mocked text alone is 200×60.
    const meta=await sharp(result!.png).metadata()
    expect(meta.height).toBeGreaterThan(60)
    expect(meta.hasAlpha).toBe(true)
  })
  it("uses original text when there is no Taiwan title rather than generic zh metadata",async()=>{
    vi.mocked(getDetails).mockResolvedValue({...details,name:"完美圈套",translations:{translations:[{iso_639_1:"zh",iso_3166_1:"CN",data:{name:"完美圈套"}}]}} as never)
    const result=await renderStandaloneLogo(request)
    expect(result?.source).toBe("original-text")
    expect(buildTextLogoBuffer).toHaveBeenCalledWith("Behind Her Eyes",expect.any(String),expect.anything())
  })
  it("does not mistake opaque poster art for a transparent logo",async()=>{
    const bmp=await sharp({create:{width:80,height:100,channels:3,background:"#ff0000"}}).png().toBuffer()
    expect(await transparentLogoPng(bmp)).toBeNull()
  })
  it("honors explicit disabled logo and serves transparent PNG",async()=>{
    const result=await renderStandaloneLogo({...request,mapping:{logoDisabled:true} as Mapping})
    expect(result?.source).toBe("disabled")
    const stats=await sharp(result!.png).stats()
    expect(stats.channels[3].max).toBe(0)
  })
  it("serves PNG via GET, cached, and does not expose key",async()=>{
    const next=new NextRequest("http://localhost/api/logo/series/tt9698442")
    const arg={params:Promise.resolve({type:"series",id:"tt9698442"})}
    const [res,concurrent]=await Promise.all([GET(next,arg),GET(next,arg)])
    expect(concurrent.status).toBe(200)
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toBe("image/png")
    expect(res.headers.get("x-pictorium-logo-source")).toBe("taiwan-text")
    expect((await sharp(Buffer.from(await res.arrayBuffer())).metadata()).hasAlpha).toBe(true)
    expect(await GET(next,arg).then(r=>r.status)).toBe(200)
    expect(getDetails).toHaveBeenCalledTimes(1)
  })
  it("invalid type and denied admission do not invoke upstream",async()=>{
    const req=new NextRequest("http://localhost/api/logo/foo/123")
    expect((await GET(req,{params:Promise.resolve({type:"foo",id:"123"})})).status).toBe(400)
    vi.mocked(admitPosterRequest).mockResolvedValue(new Response("rate limited",{status:429}))
    expect((await GET(req,{params:Promise.resolve({type:"tv",id:"123"})})).status).toBe(429)
    expect(getDetails).not.toHaveBeenCalled()
  })
})
