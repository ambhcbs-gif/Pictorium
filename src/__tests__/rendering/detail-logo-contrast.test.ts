import sharp from "sharp"
import { describe,expect,it } from "vitest"
import { adaptDetailImageLogo, adaptDetailTextLogoStyle } from "@/lib/detail-logo-contrast"
import { relativeLuminance,contrastRatio } from "@/lib/accent-color"

const luminance=(value:string)=>relativeLuminance(parseInt(value.slice(1,3),16),parseInt(value.slice(3,5),16),parseInt(value.slice(5,7),16))
const darkBg=relativeLuminance(48,48,48)
const icon=(color:string)=>sharp(Buffer.from(`<svg width="300" height="120"><rect x="12" y="10" width="270" height="100" rx="5" fill="${color}"/></svg>`)).png().toBuffer()

describe("Nuvio detail-page logo dark-background adaptation",()=>{
  it("switches neutral black typography to restrained off-white without changing layout",()=>{
    const {style,adjusted}=adaptDetailTextLogoStyle({ink:"#000000",fontClass:"regular",lineWidths:[1,.7],skew:.1})
    expect(adjusted).toBe(true)
    expect(style).toEqual({ink:"#f2f2f2",fontClass:"regular",lineWidths:[1,.7],skew:.1})
    expect(contrastRatio(luminance(style!.ink!),darkBg)).toBeGreaterThan(7)
  })
  it("preserves bright colors byte-for-byte in the style",()=>{
    for(const ink of ["#f7eb13","#ffffff","#00e2fa"]){
      const original={ink,trackingEm:.04}
      expect(adaptDetailTextLogoStyle(original)).toEqual({style:original,adjusted:false})
      expect(adaptDetailTextLogoStyle(original).style).toBe(original)
    }
  })
  it("lightens dark red, retaining red hue and gradient ordering",()=>{
    const {style,adjusted}=adaptDetailTextLogoStyle({ink:"#b42035",gradient:["#b42035","#e67384"]})
    expect(adjusted).toBe(true)
    expect(luminance(style!.gradient![0])).toBeGreaterThanOrEqual(.54)
    expect(luminance(style!.gradient![1])).toBeGreaterThan(luminance(style!.gradient![0]))
    const rgb=style!.ink!.match(/.{2}/g)
    expect(rgb).not.toBeNull()
    expect(parseInt(style!.ink!.slice(1,3),16)).toBeGreaterThan(parseInt(style!.ink!.slice(3,5),16))
  })
  it("protects the official black logo silhouette, unchanged alpha and dimensions",async()=>{
    const original=await icon("#000000")
    const adapted=await adaptDetailImageLogo(original)
    expect(adapted.adjusted).toBe(true)
    const a=await sharp(original).ensureAlpha().raw().toBuffer()
    const b=await sharp(adapted.png).ensureAlpha().raw().toBuffer()
    expect(a.length).toBe(b.length)
    for(let i=0;i<a.length;i+=4)expect(b[i+3]).toBe(a[i+3])
    const middle=(60*300+100)*4
    expect([...b.subarray(middle,middle+4)]).toEqual([242,242,242,255])
  })
  it("never recolors bright official art or disabled logos",async()=>{
    for(const original of [await icon("#f7eb13"),await icon("#ffffff"),await sharp({create:{width:1,height:1,channels:4,background:{r:0,g:0,b:0,alpha:0}}}).png().toBuffer()]){
      const result=await adaptDetailImageLogo(original)
      expect(result.adjusted).toBe(false)
      expect(result.png).toBe(original)
    }
  })
  it("leaves mixed light/dark complex artwork intact",async()=>{
    const original=await sharp(Buffer.from('<svg width="200" height="100"><rect x="1" y="1" width="90" height="98" fill="#000000"/><rect x="105" y="1" width="90" height="98" fill="#ffffff"/></svg>')).png().toBuffer()
    expect(await adaptDetailImageLogo(original)).toEqual({png:original,adjusted:false})
  })
})
