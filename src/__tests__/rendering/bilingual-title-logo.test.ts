import { describe, expect, it } from "vitest"
import sharp from "sharp"
import { splitStyledTitle, buildTextLogoSvg } from "@/lib/badge-svg/text-logo"
import { selectSecondaryTitleLogo } from "@/lib/title-logo-reference"
import { composeBilingualTitleLogo } from "@/lib/bilingual-title-logo"
import type { TMDBImage } from "@/lib/tmdb"

const image=(file_path:string,iso_639_1:string):TMDBImage=>({file_path,iso_639_1,width:200,height:60,aspect_ratio:3.3,vote_average:5,vote_count:1})
const png=(width:number,height:number,rect:string)=>sharp(Buffer.from(`<svg width="${width}" height="${height}">${rect}</svg>`)).png().toBuffer()

describe("Taiwan bilingual wordmark",()=>{
  it("keeps short titles on one line even when the original has three rows",()=>{
    for(const title of ["夢魘絕鎮","愛你致死不渝","我的摯愛殺手","星際：啟程"]){
      expect(splitStyledTitle(title,[1,.8,.5])).toEqual([title])
      expect(buildTextLogoSvg(title,"inter",{fontClass:"bold",lineWidths:[1,.8,.5]}).svg.match(/<text /g)).toHaveLength(1)
    }
  })
  it("uses a phrase pause instead of chopping long titles in the middle",()=>{
    expect(splitStyledTitle("三人要守密，兩人得死去",[1,.8])).toEqual(["三人要守密，","兩人得死去"])
    expect(splitStyledTitle("蜘蛛人：返校日",[1,.9])).toEqual(["蜘蛛人：返校日"])
    const title="即使這份戀情今晚會從世上消失"
    const lines=splitStyledTitle(title,[1,1])
    const boundaries=[...new Intl.Segmenter("zh-TW",{granularity:"word"}).segment(title)].map(a=>a.index)
    expect(lines).toEqual(["即使這份戀情","今晚會從世上消失"])
    expect(lines.join("")).toBe(title)
    expect(boundaries).toContain(lines[0].length)
  })
  it("prefers English, allows non-Chinese original and excludes ambiguous Chinese",()=>{
    const logos=[image("/cn.png","zh"),image("/ja.png","ja"),image("/en.png","en")]
    expect(selectSecondaryTitleLogo(logos,"ja")?.path).toBe("/en.png")
    expect(selectSecondaryTitleLogo(logos.slice(0,2),"ja")?.path).toBe("/ja.png")
    expect(selectSecondaryTitleLogo(logos.slice(0,1),"zh")).toBeNull()
    expect(selectSecondaryTitleLogo([image("https://evil.example/a.png","en")],"en")).toBeNull()
  })
  it("centers two transparent marks while keeping the original much smaller",async()=>{
    const [main,sub]=await Promise.all([png(500,140,'<rect x="40" y="20" width="420" height="100" fill="red"/>'),png(400,130,'<rect x="10" y="20" width="320" height="80" fill="blue"/>')])
    const out=await composeBilingualTitleLogo(main,sub)
    expect(out).not.toBeNull()
    const {data,info}=await sharp(out!).raw().toBuffer({resolveWithObject:true})
    const bounds=(channel:number)=>{
      let l=info.width,r=-1,t=info.height,b=-1
      for(let y=0;y<info.height;y++)for(let x=0;x<info.width;x++){
        const i=(y*info.width+x)*4
        if(data[i+channel]<128||data[i+3]<128)continue
        l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y)
      }
      return {l,r,t,b,w:r-l+1,h:b-t+1}
    }
    const a=bounds(0),b=bounds(2)
    expect(b.t).toBeGreaterThan(a.b)
    expect(b.w).toBeLessThanOrEqual(a.w*.55+1)
    expect(b.h).toBeLessThanOrEqual(a.h*.37+1)
    expect(Math.abs((b.l+b.r)-(a.l+a.r))).toBeLessThanOrEqual(2)
    expect(data[3]).toBe(0)
  })
  it("rejects opaque posters instead of attaching a picture",async()=>{
    const main=await png(500,140,'<rect x="40" y="20" width="420" height="100" fill="red"/>')
    const opaque=await png(200,300,'<rect width="200" height="300" fill="blue"/>')
    expect(await composeBilingualTitleLogo(main,opaque)).toBeNull()
    expect(await composeBilingualTitleLogo(main,Buffer.from("invalid"))).toBeNull()
  })
})
