import sharp from "sharp"
import type { TMDBImage } from "./tmdb"
import type { TextLogoStyle } from "./badge-svg/text-logo"

export interface TitleLogoReference {
  path: string
  originalTitle?: string
}

/** An original-language image is used only as a palette/shape reference, never composited. */
export function selectTitleLogoReference(logos: readonly TMDBImage[], originalLanguage?: string | null, originalTitle?: string | null): TitleLogoReference | null {
  const lang = originalLanguage?.toLowerCase().split("-")[0]
  const valid = logos.filter(logo => /^\/[A-Za-z0-9_.-]+\.(png|svg|webp|jpe?g)$/i.test(logo.file_path))
  const original = lang ? valid.find(logo => logo.iso_639_1?.toLowerCase() === lang) : undefined
  const fallback = valid.find(logo => logo.iso_639_1 === "en")
  const selected = original ?? fallback
  return selected ? { path: selected.file_path, originalTitle: original ? originalTitle ?? undefined : undefined } : null
}

/** A bilingual subtitle is a real English logo, or the non-Chinese original
 * when English is absent. Never display unverified Chinese-region artwork. */
export function selectSecondaryTitleLogo(logos: readonly TMDBImage[], originalLanguage?: string | null, originalTitle?: string | null): TitleLogoReference | null {
  const lang=originalLanguage?.toLowerCase().split(/[-_]/)[0]
  const valid=logos.filter(logo=>/^\/[A-Za-z0-9_.-]+\.(png|svg|webp|jpe?g)$/i.test(logo.file_path))
  const selected=valid.find(logo=>logo.iso_639_1?.toLowerCase()==="en")
    ?? (lang && !/^(zh|zho|chi|cmn|yue|wuu|nan|hak|gan|hsn|lzh|cdo|cjy|cpx|mnp)$/.test(lang)
      ? valid.find(logo=>logo.iso_639_1?.toLowerCase()===lang):undefined)
  return selected ? {path:selected.file_path,originalTitle:selected.iso_639_1?.toLowerCase()===lang?originalTitle??undefined:undefined}:null
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
const round = (n: number) => Math.round(n * 100) / 100

/** Infer an approximate dominant fill, layout and font class from opaque,
 * interior pixels. Transparent margins, semitransparent shadows and thin
 * outlines receive little/no weight. Font class is heuristic, not exact identification. */
export async function analyzeTitleLogoReference(image: Buffer, originalTitle?: string): Promise<TextLogoStyle | null> {
  try {
    const { data, info } = await sharp(image, { limitInputPixels: 20_000_000 })
      .resize(320, 320, { fit: "inside", withoutEnlargement: true })
      .ensureAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true })
    const { width: w, height: h, channels: c } = info
    const bins = new Map<number, { score: number; r: number; g: number; b: number; n: number }>()
    let left = w, right = -1, top = h, bottom = -1, count = 0
    const bucket = (i: number) => (data[i] >> 5) * 64 + (data[i + 1] >> 5) * 8 + (data[i + 2] >> 5)
    for (let y=0; y<h; y++) for (let x=0; x<w; x++) {
      const i=(y*w+x)*c
      if (data[i+3] < 220) continue
      count++; left=Math.min(left,x); right=Math.max(right,x); top=Math.min(top,y); bottom=Math.max(bottom,y)
      const key=bucket(i)
      const neighbors=[x>0?i-c:-1,x<w-1?i+c:-1,y>0?i-w*c:-1,y<h-1?i+w*c:-1]
      const inside=neighbors.filter(j=>j>=0 && data[j+3]>=220 && bucket(j)===key).length
      const value=bins.get(key) ?? {score:0,r:0,g:0,b:0,n:0}
      // Weight solid interior much more heavily than boundary details.
      const weight=1+inside*inside
      value.score+=weight; value.r+=data[i]*weight; value.g+=data[i+1]*weight; value.b+=data[i+2]*weight; value.n+=weight
      bins.set(key,value)
    }
    if (count<16 || count>w*h*0.94) return null
    const main=[...bins.values()].sort((a,b)=>b.score-a.score)[0]
    const ink="#"+[main.r,main.g,main.b].map(n=>Math.round(n/main.n).toString(16).padStart(2,"0")).join("")
    const units=originalTitle ? [...originalTitle].reduce((n,ch)=>n+(/\s/u.test(ch)?0.25:/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(ch)?1:0.55),0) : 0
    // Analyze the alpha silhouette, not the canvas aspect ratio. A modest
    // threshold excludes translucent shadows and isolated antialias pixels.
    const opaque = (x:number,y:number) => data[(y*w+x)*c+3] >= 220
    const rows = Array.from({length: h}, (_,y) => {
      let n=0,l=w,r=-1
      for(let x=left;x<=right;x++) if(opaque(x,y)){n++;l=Math.min(l,x);r=Math.max(r,x)}
      return {n,l,r}
    })
    const maxRow=Math.max(...rows.map(row=>row.n))
    const threshold=Math.max(2,Math.ceil(maxRow*.035))
    const spans:{top:number;bottom:number;left:number;right:number;count:number}[]=[]
    let active:typeof spans[number]|undefined
    for(let y=top;y<=bottom;y++){
      const row=rows[y]
      if(row.n<threshold) continue
      if(!active || y-active.bottom>Math.max(2,(bottom-top+1)*.025)){
        active={top:y,bottom:y,left:row.l,right:row.r,count:row.n}
        spans.push(active)
      }else{
        active.bottom=y;active.left=Math.min(active.left,row.l);active.right=Math.max(active.right,row.r);active.count+=row.n
      }
    }
    const tallest=Math.max(...spans.map(b=>b.bottom-b.top+1),1)
    const widest=Math.max(...spans.map(b=>b.right-b.left+1),1)
    const bands=spans.filter(b=>b.bottom-b.top+1>=tallest*.33 && b.right-b.left+1>=widest*.25 && b.count>=count*.06)
    const validBands=bands.length>0&&bands.length<=3?bands:[{top,bottom,left,right,count}]
    const lineH=Math.max(1, validBands.reduce((sum,b)=>sum+b.bottom-b.top+1,0)/validBands.length)
    // Measure short runs in each direction, ignoring full glyph spans. A
    // high contrast between horizontal and vertical strokes suggests serif.
    const xs:number[]=[],ys:number[]=[]
    const addRun=(arr:number[],n:number)=>{if(n>=1&&n<=lineH*.34)arr.push(n)}
    for(let y=top;y<=bottom;y++){
      let n=0
      for(let x=left;x<=right+1;x++){if(x<=right&&opaque(x,y))n++;else if(n){addRun(xs,n);n=0}}
    }
    for(let x=left;x<=right;x++){
      let n=0
      for(let y=top;y<=bottom+1;y++){if(y<=bottom&&opaque(x,y))n++;else if(n){addRun(ys,n);n=0}}
    }
    const median=(a:number[])=>a.length?a.sort((a,b)=>a-b)[Math.floor(a.length/2)]:0
    const sx=median(xs),sy=median(ys)
    const contrast=Math.max(sx,sy)/Math.max(1,Math.min(sx,sy))
    const thickness=Math.min(sx||lineH,sy||lineH)/lineH
    // Estimate corner rounding and slant on separated glyphs. Require
    // agreement across several substantial components, not a single letter.
    const visited=new Uint8Array(w*h)
    const slopes:number[]=[],rounded:number[]=[]
    for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++){
      const pos=y*w+x
      if(visited[pos]||!opaque(x,y))continue
      const queue=[pos];visited[pos]=1
      let bx=x,ex=x,by=y,ey=y
      for(let k=0;k<queue.length;k++){
        const px=queue[k]%w,py=Math.floor(queue[k]/w)
        bx=Math.min(bx,px);ex=Math.max(ex,px);by=Math.min(by,py);ey=Math.max(ey,py)
        for(const [nx,ny] of [[px-1,py],[px+1,py],[px,py-1],[px,py+1]]){
          const q=ny*w+nx
          if(nx>=0&&ny>=0&&nx<w&&ny<h&&!visited[q]&&opaque(nx,ny)){visited[q]=1;queue.push(q)}
        }
      }
      const bh=ey-by+1,bw=ex-bx+1
      if(bh<lineH*.55||bw<bh*.13||bw>bh*1.6||queue.length<16)continue
      const slices=Array.from({length:bh},()=>({n:0,sum:0,l:w,r:-1}))
      for(const q of queue){const px=q%w,py=Math.floor(q/w)-by,v=slices[py];v.n++;v.sum+=px;v.l=Math.min(v.l,px);v.r=Math.max(v.r,px)}
      const center=(a:number,b:number)=>{const v=slices.slice(a,b);return v.reduce((n,r)=>n+r.sum,0)/Math.max(1,v.reduce((n,r)=>n+r.n,0))}
      const topC=center(Math.floor(bh*.15),Math.max(1,Math.ceil(bh*.35)))
      const bottomC=center(Math.floor(bh*.65),Math.ceil(bh*.85))
      slopes.push((topC-bottomC)/(bh*.5))
      const topWidth=slices[Math.floor(bh*.08)].r-slices[Math.floor(bh*.08)].l+1
      const bottomWidth=slices[Math.floor(bh*.91)].r-slices[Math.floor(bh*.91)].l+1
      rounded.push(Math.min(topWidth,bottomWidth)/bw)
    }
    let fontClass:TextLogoStyle["fontClass"]="bold"
    if(xs.length>=6&&ys.length>=6&&contrast>=1.65&&thickness<.12)fontClass="serif"
    else if(rounded.length>=3&&median([...rounded])<.65&&contrast<1.45&&thickness>=.055)fontClass="rounded"
    else if(thickness<.07&&sx&&sy)fontClass="regular"
    const slant=median([...slopes])
    const skew=slopes.length>=3&&Math.abs(slant)>.10&&slopes.filter(s=>Math.sign(s)===Math.sign(slant)&&Math.abs(s-slant)<.15).length>=Math.ceil(slopes.length*.7)?round(clamp(slant,-.28,.28)):0
    // A genuine top-to-bottom color transition: three interior bands must
    // agree on a smooth trend, not just a different-colored ornament.
    let gradient:TextLogoStyle["gradient"]
    if(validBands.length===1 && lineH>=24){
      const band=validBands[0]
      const mean=(from:number,to:number)=>{
        let r=0,g=0,b=0,n=0
        for(let y=Math.max(band.top,Math.floor(band.top+lineH*from));y<=Math.min(band.bottom,Math.floor(band.top+lineH*to));y++)
          for(let x=Math.max(1,left);x<=Math.min(w-2,right);x++){
            const i=(y*w+x)*c
            if(data[i+3]<220 || data[i-c+3]<220 || data[i+c+3]<220)continue
            r+=data[i];g+=data[i+1];b+=data[i+2];n++
          }
        return n>=16?[r/n,g/n,b/n]:null
      }
      const a=mean(.08,.26),m=mean(.42,.58),b=mean(.74,.92)
      if(a&&m&&b){
        const distance=(x:number[],y:number[])=>Math.hypot(...x.map((v,i)=>v-y[i]))
        const midpoint=a.map((v,i)=>(v+b[i])/2)
        const delta=distance(a,b)
        if(delta>=45&&distance(midpoint,m)<delta*.28){
          const hex=(arr:number[])=>"#"+arr.map(v=>Math.round(v).toString(16).padStart(2,"0")).join("")
          gradient=[hex(a),hex(b)]
        }
      }
    }
    const totalWidth=right-left+1
    const lineWidths=validBands.map(b=>round((b.right-b.left+1)/widest))
    const leftSpread=Math.max(...validBands.map(b=>b.left))-Math.min(...validBands.map(b=>b.left))
    const rightSpread=Math.max(...validBands.map(b=>b.right))-Math.min(...validBands.map(b=>b.right))
    const alignment=validBands.length>1&&leftSpread<totalWidth*.06&&rightSpread>totalWidth*.12?"left":validBands.length>1&&rightSpread<totalWidth*.06&&leftSpread>totalWidth*.12?"right":"center"
    const density=units>=1?widest/lineH/(units/validBands.length):1
    const gap=validBands.length>1?(validBands.at(-1)!.bottom-validBands[0].top+1-validBands.reduce((n,b)=>n+b.bottom-b.top+1,0))/((validBands.length-1)*lineH):.13
    return {ink,gradient,fontClass,widthScale:round(clamp(density,.72,1.25)),trackingEm:round(clamp(.05+(density-1)*.04,.015,.12)),lineWidths,alignment,lineGapEm:round(clamp(gap,.06,.35)),skew}

  } catch {
    return null
  }
}
