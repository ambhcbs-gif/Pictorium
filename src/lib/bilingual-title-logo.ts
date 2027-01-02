import sharp from "sharp"

/** Alpha-crop a bounded transparent logo, not an opaque poster or plate. */
async function trimLogo(input:Buffer):Promise<{png:Buffer;width:number;height:number}|null>{
  const {data,info}=await sharp(input,{limitInputPixels:20_000_000})
    .resize({width:1200,height:640,fit:"inside",withoutEnlargement:true})
    .ensureAlpha().toColourspace("srgb").raw().toBuffer({resolveWithObject:true})
  const {width,height}=info
  let left=width,right=-1,top=height,bottom=-1,transparent=0,strong=0
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const alpha=data[(y*width+x)*4+3]
    if(alpha===0)transparent++
    if(alpha>=220)strong++
    if(alpha<10)continue
    left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y)
  }
  if(!transparent || strong<8 || strong>width*height*.94 || right<left || bottom<top)return null
  const w=right-left+1,h=bottom-top+1
  const png=await sharp(data,{raw:{width,height,channels:4}}).extract({left,top,width:w,height:h}).png().toBuffer()
  return {png,width:w,height:h}
}

/** Compose a single transparent wordmark. The Chinese title is always dominant;
 * size the original logo to BOTH its width and height, retaining aspect ratio.
 * Padding and visual centers use alpha bounds, not TMDB's transparent margins.
 * Failure returns null so the caller can retain the primary text unchanged. */
export async function composeBilingualTitleLogo(primary:Buffer,secondary:Buffer):Promise<Buffer|null>{
  try{
    const [main,sub]=await Promise.all([trimLogo(primary),trimLogo(secondary)])
    if(!main||!sub)return null
    const factor=Math.min(main.width*.55/sub.width,main.height*.37/sub.height)
    const sw=Math.max(1,Math.floor(sub.width*factor)),sh=Math.max(1,Math.floor(sub.height*factor))
    // A broad, very thin English wordmark can be tiny in height; keep it
    // under the Chinese row rather than distorting its official proportions.
    const resized=await sharp(sub.png).resize(sw,sh,{fit:"inside"}).png().toBuffer({resolveWithObject:true})
    const h=resized.info.height,w=resized.info.width
    const gap=Math.max(5,Math.round(main.height*.09))
    const pad=Math.max(4,Math.round(main.height*.04))
    const width=main.width+2*pad,height=main.height+gap+h+2*pad
    return await sharp({create:{width,height,channels:4,background:{r:0,g:0,b:0,alpha:0}}})
      .composite([{input:main.png,left:pad,top:pad},{input:resized.data,left:Math.round((width-w)/2),top:pad+main.height+gap}])
      .png().toBuffer()
  }catch{return null}
}
