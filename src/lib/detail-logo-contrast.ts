import sharp from "sharp"
import { relativeLuminance } from "./accent-color"
import type { TextLogoStyle } from "./badge-svg/text-logo"

type Rgb = readonly [number,number,number]
/** The Nuvio detail page uses a dark scrim. Unlike poster rendering, this
 * standalone bitmap has no knowledge/control of the exact background, so
 * guard only genuinely dark logos against a representative dark surface.
 * Bright source artwork, silhouettes, transparency and layout stay intact.
 */
const MIN_INK = .31
const TARGET_INK = .55
const hexToRgb=(hex:string|undefined):Rgb|null => {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return null
  return [parseInt(hex.slice(1,3),16),parseInt(hex.slice(3,5),16),parseInt(hex.slice(5,7),16)]
}
const lum=(rgb:Rgb)=>relativeLuminance(...rgb)
const blend=(rgb:Rgb,amount:number):Rgb=>{
  const channel=(c:number)=>Math.round(c+(255-c)*amount)
  return [channel(rgb[0]),channel(rgb[1]),channel(rgb[2])]
}
const hex=(rgb:Rgb)=>"#"+rgb.map(c=>c.toString(16).padStart(2,"0")).join("")
function liftAmount(rgb:Rgb):number {
  if(lum(rgb)>=MIN_INK)return 0
  // Pure black/dark neutral lettering is clearest in a restrained off-white.
  // Colorful logos retain hue and lighten only as much as they need.
  if(Math.max(...rgb)-Math.min(...rgb)<24 && lum(rgb)<.075)return .95
  let lo=0,hi=1
  for(let i=0;i<12;i++){
    const mid=(lo+hi)/2
    if(lum(blend(rgb,mid))>=TARGET_INK)hi=mid
    else lo=mid
  }
  return hi
}

export function adaptDetailTextLogoStyle(style:TextLogoStyle|undefined):{style:TextLogoStyle|undefined;adjusted:boolean}{
  if(!style)return {style,adjusted:false}
  const colors = style.gradient ? [...style.gradient] : [style.ink]
  const required = Math.max(0,...colors.map(value=>{
    const rgb=hexToRgb(value)
    return rgb?liftAmount(rgb):0
  }))
  if(!required)return {style,adjusted:false}
  const lift=(value:string):string=>{
    const rgb=hexToRgb(value)
    return rgb?hex(blend(rgb,required)):value
  }
  return {
    style:{ ...style, ...(style.ink?{ink:lift(style.ink)}:{}),
      ...(style.gradient?{gradient:[lift(style.gradient[0]),lift(style.gradient[1])] as const}:{}) },
    adjusted:true,
  }
}

/** Only predominantly dark automatic image logos are adapted. Sampling
 * excludes translucent shadows/empty pixels, and mixed/bright artwork is
 * left exactly byte-identical. Recolor opaque/antialiased ink without adding
 * an outline, glow or plate; the official graphic's shape is unchanged.
 */
export async function adaptDetailImageLogo(png:Buffer):Promise<{png:Buffer;adjusted:boolean}>{
  try {
    const sample=await sharp(png,{limitInputPixels:2_000_000})
      .resize(160,160,{fit:"inside",withoutEnlargement:true})
      .ensureAlpha().toColourspace("srgb").raw().toBuffer()
    let n=0,dark=0,r=0,g=0,b=0
    for(let i=0;i<sample.length;i+=4){
      if(sample[i+3]<160)continue
      const rgb:Rgb=[sample[i],sample[i+1],sample[i+2]]
      n++;if(lum(rgb)<MIN_INK)dark++
      r+=rgb[0];g+=rgb[1];b+=rgb[2]
    }
    if(n<16||dark/n<.85)return {png,adjusted:false}
    const amount=liftAmount([r/n,g/n,b/n])
    if(!amount)return {png,adjusted:false}
    const {data,info}=await sharp(png,{limitInputPixels:2_000_000})
      .ensureAlpha().toColourspace("srgb").raw().toBuffer({resolveWithObject:true})
    if(info.channels!==4)return {png,adjusted:false}
    for(let i=0;i<data.length;i+=4){
      if(!data[i+3])continue
      const rgb=blend([data[i],data[i+1],data[i+2]],amount)
      data[i]=rgb[0];data[i+1]=rgb[1];data[i+2]=rgb[2]
    }
    return {png:await sharp(data,{raw:{width:info.width,height:info.height,channels:4}}).png().toBuffer(),adjusted:true}
  } catch {return {png,adjusted:false}}
}
