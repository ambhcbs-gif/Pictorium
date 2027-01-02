import type { NextRequest } from "next/server"
import { admitPosterRequest } from "../../../poster/[type]/[id]/admission"
import { getById } from "@/lib/store"
import { isPosterMapping } from "@/lib/types"
import { cacheGet, cacheSet } from "@/lib/cache"
import { renderStandaloneLogo, type StandaloneLogoResult } from "@/lib/standalone-title-logo"
import { RENDER_VERSION } from "@/lib/render-version"

export const runtime = "nodejs"
export const maxDuration = 30
type Params = {type:string;id:string}
const CORS={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"*"}
const TTL=60*60*1000
const LOGO_VERSION="1"
const inflight=new Map<string,Promise<StandaloneLogoResult|null>>()
const MAX_INFLIGHT=24

function pngResponse(result:StandaloneLogoResult):Response {
  return new Response(new Uint8Array(result.png),{headers:{
    ...CORS,"Content-Type":"image/png","X-Content-Type-Options":"nosniff",
    "X-Pictorium-Logo-Source":result.source,"X-Pictorium-Logo-Version":RENDER_VERSION,
    "X-Pictorium-Logo-Contrast":result.contrastAdjusted?"dark-background-lift":"original",
    "Cache-Control":result.transient?"public, max-age=60":"public, max-age=1800, s-maxage=1800",
  }})
}
const failure=(status:number,message:string)=>new Response(message,{status,headers:{...CORS,"Cache-Control":"no-store",...(status===503?{"Retry-After":"5"}:{})}})

export async function GET(req:NextRequest,{params}:{params:Promise<Params>}):Promise<Response> {
  const {type,id}=await params
  if (!["movie","series","tv","show","tvshow"].includes(type.toLowerCase()) || id.length>100) return failure(400,"Invalid logo identity")
  try {
    // Reuse the existing poster admission/rate-limit, scoped key resolution,
    // IMDb aliases, raw ID normalization and validated query bounds.
    const admission=await admitPosterRequest(req,type,id)
    if (admission instanceof Response) return admission
    const {mediaType,tmdbId,scopedUser,effTmdbKey}=admission
    const stored=await getById(mediaType,tmdbId,scopedUser)
    const mapping=stored && isPosterMapping(stored)?stored:null
    const cacheKey=`standalone-logo:${LOGO_VERSION}:${RENDER_VERSION}:${scopedUser??"global"}:${mediaType}:${tmdbId}:${mapping?.updatedAt??"auto"}`
    const cached=cacheGet<StandaloneLogoResult>(cacheKey)
    if(cached) return pngResponse(cached)
    let pending=inflight.get(cacheKey)
    if(!pending) {
      if(inflight.size>=MAX_INFLIGHT) return failure(503,"Title logo temporarily busy")
      // A shared request must survive an individual client's disconnect.
      // The hard timeout still bounds every upstream operation.
      const signal=AbortSignal.timeout(18000)
      const job=renderStandaloneLogo({mediaType,tmdbId,tmdbKey:effTmdbKey,mapping,signal})
        .then(result=>{
          if(result) cacheSet(cacheKey,result,["tmdb","images","standalone-logo"],result.transient?60000:TTL)
          return result
        })
        .finally(()=>{ if(inflight.get(cacheKey)===job) inflight.delete(cacheKey) })
      inflight.set(cacheKey,job)
      pending=job
    }
    const result=await pending
    if(!result) return failure(503,"Title logo unavailable")
    return pngResponse(result)
  } catch { return failure(503,"Title logo temporarily unavailable") }
}
export async function OPTIONS():Promise<Response> {
  return new Response(null,{status:204,headers:{...CORS,"Access-Control-Allow-Methods":"GET, OPTIONS"}})
}
