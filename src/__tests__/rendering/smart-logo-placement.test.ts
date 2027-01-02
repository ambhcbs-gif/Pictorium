import sharp from "sharp"
import { describe, expect, it } from "vitest"
import { chooseSmartLogoPlacement, relocateAutoLogo } from "@/lib/smart-logo-placement"
import { generatePosterBuffer } from "@/lib/poster-service"
import { STD_W, STD_H } from "@/lib/poster-render-helpers"
import type { BadgeGeometryReport } from "@/lib/badge-layout"

const W = STD_W, H = STD_H
const old = { left: Math.round(W * .2), top: Math.round(H * .7), w: Math.round(W * .6), h: Math.round(H * .22) }
async function fixtures() {
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 500 750"><rect width="500" height="750" fill="#075584"/><ellipse cx="258" cy="570" rx="115" ry="170" fill="#b77a5b"/><path d="M110 750V650L230 585L370 620L500 750Z" fill="#28262d"/><path d="M177 500Q250 382 342 501L319 522L210 512Z" fill="#182027"/><ellipse cx="220" cy="541" rx="8" ry="5"/><ellipse cx="293" cy="541" rx="8" ry="5"/><path d="M237 585Q258 599 284 583" fill="none" stroke="#53352b" stroke-width="5"/></svg>`)
  const poster = await sharp(svg).png().toBuffer()
  const logo = await sharp({create:{width:old.w,height:old.h,channels:4,background:"#f9ecb0"}}).png().toBuffer()
  return { logo, poster }
}
describe("smart automatic title placement", () => {
  it("prefers empty sky above a subject and avoids actual rating/rank rectangles", async () => {
    const { logo, poster } = await fixtures()
    const obstacles = [{left:0,top:0,w:W*.45,h:H*.1},{left:W*.84,top:0,w:W*.16,h:H*.45},{left:0,top:H*.94,w:W,h:H*.06}]
    const result = await chooseSmartLogoPlacement(poster,logo,old,W,H,obstacles,false)
    expect(result.top + result.h).toBeLessThan(Math.round(H*.55))
    expect(Math.abs(result.left + result.w / 2 - W / 2)).toBeLessThanOrEqual(.5)
    expect(result.w).toBe(old.w)
    expect(obstacles.every(o => result.left + result.w <= o.left || result.left >= o.left + o.w || result.top + result.h <= o.top || result.top >= o.top + o.h)).toBe(true)
  })
  it("preserves legacy placement on uniform background", async () => {
    const { logo } = await fixtures()
    const poster = await sharp({create:{width:W,height:H,channels:3,background:"#075584"}}).png().toBuffer()
    expect(await chooseSmartLogoPlacement(poster,logo,old,W,H,[],true)).toEqual(old)
  })
  it("recenters a previously offset portrait logo even on a uniform background", async () => {
    const { logo } = await fixtures()
    const poster = await sharp({create:{width:W,height:H,channels:3,background:"#075584"}}).png().toBuffer()
    const offCenter = {...old,left:old.left-25}
    const result = await chooseSmartLogoPlacement(poster,logo,offCenter,W,H,[],false)
    expect(result).toEqual(old)
  })
  it("retains horizontal freedom for landscape mode", async () => {
    const poster = await sharp({create:{width:H,height:W,channels:3,background:"#075584"}}).png().toBuffer()
    const {logo} = await fixtures()
    const landscape = {left:30,top:Math.round(W*.55),w:old.w,h:old.h}
    expect(await chooseSmartLogoPlacement(poster,logo,landscape,H,W,[],false)).toEqual(landscape)
  })
  it("falls back without destructive clipping when all positions are blocked", async () => {
    const { logo, poster } = await fixtures()
    expect(await chooseSmartLogoPlacement(poster,logo,old,W,H,[{left:0,top:0,w:W,h:H}],true)).toEqual(old)
  })
  it("updates actual logo layer and reports final coordinates without moving badges", async () => {
    const { logo, poster } = await fixtures()
    const logoLayer = {...old,input:logo}
    const badge = {left:W-60,top:15,input:await sharp({create:{width:50,height:250,channels:4,background:"#fff"}}).png().toBuffer()}
    const comps = [logoLayer,badge]
    await relocateAutoLogo({poster,logo:logoLayer,originalLogo:logo,composites:comps,oldScrim:null,oldShadow:null,cw:W,ch:H,shadow:true,canShrink:false})
    expect(logoLayer.top).toBeLessThan(old.top)
    expect(Math.abs(logoLayer.left + logoLayer.w / 2 - W / 2)).toBeLessThanOrEqual(.5)
    expect(comps[comps.length-1]).toBe(badge)
    expect(comps.indexOf(logoLayer)).toBeGreaterThan(0)
  })
  it("renders a real poster with matching geometry, while manual anchors stay fixed", async () => {
    const {logo,poster} = await fixtures()
    const input = {
      posterBuf:poster,logoFetch:logo,backdropFetch:null,shape:"poster",
      backdropScale:100,backdropOffsetX:0,backdropOffsetY:0,
      blurEnabled:false,blurHeight:50,blurIntensity:10,blurFade:10,blurDarkness:0,
      badgesEnabled:true,rankingEnabled:false,genreName:"Drama",voteAverage:8.1,
      badgeStyle:"shadow",rankingBadgeStyle:"default",badgeGenre:true,badgeYear:true,badgeRating:true,
      topLight:false,targetCenter:30,ribbonSide:"left",
      logoScale:60,logoOffsetX:0,logoOffsetY:0,
      topBadgeScale:100,topBadgeOffsetX:0,topBadgeOffsetY:0,
      genreBadgeScale:100,qualityBadgeScale:100,separateBadgeScale:100,networkLogoScale:100,
      genreBadgeOffsetX:0,genreBadgeOffsetY:0,qualityBadgeOffsetX:0,qualityBadgeOffsetY:0,networkLogoOffsetX:0,networkLogoOffsetY:0,
      mediaType:"movie",finalRank:null,animeRankResult:null,rankingResult:null,mapping:null,tmdbNetworks:[],productionCompanies:[],tmdbStudios:[],
      tvType:null,tvStatus:null,releaseDate:null,firstAirDate:null,lastAirDate:null,seasonCount:null,originCountries:[],
      wikidataResult:{awards:[],nominations:[],studios:[],director:null},tmdbKeywords:[],locale:"en",t:(k:string)=>k,
      qLabel:null,queryExtra:null,qNetLogo:null,networkLogo:false,sd:{networkLogo:false},accentOverride:null,imdbTop250:false,preRelease:false,quality:null,
    } as Parameters<typeof generatePosterBuffer>[0]
    let auto:BadgeGeometryReport|null=null, manual:BadgeGeometryReport|null=null
    const buf=await generatePosterBuffer({...input,logoAnchor:"auto",onBadgeGeometry:g=>{auto=g}})
    await generatePosterBuffer({...input,logoAnchor:"bc",onBadgeGeometry:g=>{manual=g}})
    expect((await sharp(buf).metadata()).width).toBe(W)
    expect(auto!.families.logo!.top).toBeLessThan(manual!.families.logo!.top)
    expect(Math.abs(auto!.families.logo!.left + auto!.families.logo!.w / 2 - W / 2)).toBeLessThanOrEqual(.5)
    expect(manual!.families.logo!.top).toBeGreaterThan(H*.45)
  })
})
