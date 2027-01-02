import type { BadgeFont } from "../badge-styles"
import { escSvg, estimateTextWidth, fontFamilyFor, normalizeBadgeFont } from "./core"
import { TOP_SHADOW_PAD } from "./primitives"

/** Corpo base del logo testuale (griglia interna; resvg scala il run). */
export const TEXT_LOGO_FS = 100


/** Peso del wordmark (Black dei font inclusi, come i marchi tecnici). */
export const TEXT_LOGO_FONT_WEIGHT = 900


/** Inchiostro: bianco polarità-indipendente. La leggibilità sul fondo la
 *  decide la velatura adattiva esistente (logoInkLuminance +
 *  posterLogoZoneLuminance in poster-service), che lavora sull'inchiostro
 *  effettivo del buffer — nessun secondo canale di adattamento. */
export const TEXT_LOGO_INK = "#ffffff"


// Gentle ink shadow only: no outline, no halo, no background plate.
const TEXT_LOGO_SHADOW_FILTER = `<filter id="tls" x="-20%" y="-40%" width="140%" height="180%"><feDropShadow dx="0" dy="1.5" stdDeviation="1.8" flood-color="#000000" flood-opacity="0.20"/></filter>`


/** Tracking del wordmark manuale (0.02em). */
export const TEXT_LOGO_TRACK_FACTOR = 0.02


/** Opzioni di resa del wordmark. Il default riproduce il logo manuale
 *  (nessun cambio byte); l'automatico passa un tracking più arioso, vedi
 *  `AUTO_WORDMARK_TRACK_FACTOR` in text-logo.ts. */
export interface TextLogoStyle {
  /** Tracking in em applicato ai glifi (default `TEXT_LOGO_TRACK_FACTOR`). */
  readonly trackingEm?: number
  readonly ink?: string
  readonly widthScale?: number
  readonly gradient?: readonly [string,string]
  readonly fontClass?: "bold" | "regular" | "serif" | "rounded"
  readonly lineWidths?: readonly number[]
  readonly alignment?: "left" | "center" | "right"
  readonly lineGapEm?: number
  readonly skew?: number
}


const bounded = (value: number | undefined, lo: number, hi: number, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(hi, Math.max(lo, value)) : fallback

/** Keep short titles intact. Word segmentation and punctuation, rather than
 * the foreign logo's line breaks, determine safe Chinese phrase boundaries. */
export function splitStyledTitle(text:string, widths:readonly number[]):string[] {
  const clean=text.trim()
  const chars=[...clean]
  if(chars.filter(c=>!/[\s\p{Punctuation}]/u.test(c)).length<=6)return [clean]
  const desired=Math.min(chars.length>20?3:2,Math.max(widths.length,chars.length>20?3:chars.length>9 || /[，。！？：；:;!?]/u.test(clean)?2:1))
  if(desired<=1)return [clean]
  const wordBounds=new Set<number>()
  const phraseBounds=new Set<number>()
  let offset=0
  for(const segment of new Intl.Segmenter("zh-TW",{granularity:"word"}).segment(clean)){
    offset+=[...segment.segment].length
    wordBounds.add(offset)
    if(/[，。！？、：；：—－:;,!?]/u.test(segment.segment) || /\s/u.test(segment.segment))phraseBounds.add(offset)
  }
  // ICU word segmentation can choose another plausible reading (e.g.
  // 今|晚會 instead of 今晚|會). Protect common time/grammar phrases and
  // season/part suffixes before scoring candidate breaks.
  const protectedCuts=new Set<number>()
  const protectedPhrases=/今晚|今晨|今夜|今天|明晚|明天|昨天|昨晚|後天|前天|早上|晚上|凌晨|時候|世界|世上|第一次|第[一二三四五六七八九十百零兩0-9]+[季集部章篇]|還是|不會|不能|不再|再見|一起|一個|一場|一段|這份|那份|這個|那個/gu
  for(const match of clean.matchAll(protectedPhrases)){
    const start=[...clean.slice(0,match.index)].length
    const len=[...match[0]].length
    for(let i=start+1;i<start+len;i++)protectedCuts.add(i)
  }
  const safe=(i:number)=>wordBounds.has(i) && !protectedCuts.has(i)
    && !/[，。！？、：；）】》」』,.!?:;)]/u.test(chars[i]??"")
    && !/[（【《「『(]/u.test(chars[i-1]??"")
    && !/[的地得了著過們]/u.test(chars[i]??"")
    && !/[的地得之在從向對把被於與和跟及]/u.test(chars[i-1]??"")
  const out:string[]=[]
  let from=0
  for(let k=0;k<desired-1;k++){
    const remaining=desired-k
    const target=from+(chars.length-from)/remaining
    let best=-1,bestScore=Infinity
    for(let i=from+2;i<=chars.length-2*(remaining-1);i++){
      if(!safe(i))continue
      const distance=Math.abs(i-target)
      // Natural clause pauses outrank an arbitrary balanced split, but avoid
      // a very short dangling line. Never break a known multi-character word.
      const next=chars.slice(i,i+3).join("")
      const transition=/^(今晚|今夜|今天|明天|明晚|當|直到|如果|然而|卻|仍然|從此)/u.test(next)
      const score=distance-(phraseBounds.has(i)?Math.min(3,(chars.length-from)*.22):0)-(transition?1.25:0)
      if(score<bestScore){best=i;bestScore=score}
    }
    if(best<0)break
    out.push(chars.slice(from,best).join("").trim())
    from=best
  }
  out.push(chars.slice(from).join("").trim())
  return out.every(Boolean)?out:[clean]
}

function buildMatchedCjkLogoSvg(text:string,style:TextLogoStyle):{svg:string;w:number;h:number}{
  const fs=TEXT_LOGO_FS
  const fontClass=style.fontClass==="serif"||style.fontClass==="rounded"||style.fontClass==="regular"?style.fontClass:"bold"
  const family=fontClass==="serif"?"Noto Serif CJK TC, Noto Sans CJK TC":fontClass==="rounded"?"jf-openhuninn-2.1, Noto Sans CJK TC":"Noto Sans CJK TC"
  const weight=fontClass==="bold"?900:400
  const track=bounded(style.trackingEm,.015,.12,.05)*fs
  const scale=bounded(style.widthScale,.72,1.25,1)
  const skew=bounded(style.skew,-.28,.28,0)
  const gap=bounded(style.lineGapEm,.06,.35,.13)*fs
  const widths=style.lineWidths?.slice(0,3)??[1]
  const lines=splitStyledTitle(text,widths)
  const measure=(s:string)=>[...s].reduce((n,ch)=>n+(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Punctuation}]/u.test(ch)?fs:ch===" "?fs*.5:fs*.64),0)+Math.max(0,[...s].length-1)*track
  const baseWidths=lines.map(measure)
  const maxWidth=Math.max(...baseWidths)
  const rowScales=baseWidths.map((actual,i)=>{
    if(lines.length===1)return scale
    const target=maxWidth*bounded(widths[i],.25,1,1)
    return scale*bounded(target/actual,.86,1.14,1)
  })
  const rowWidths=baseWidths.map((v,i)=>v*rowScales[i])
  const pad=TOP_SHADOW_PAD+7+Math.ceil(Math.abs(skew)*fs)
  const w=Math.ceil(Math.max(...rowWidths)+pad*2)
  const glyphH=fs*1.24
  const h=Math.ceil(glyphH*lines.length+gap*(lines.length-1)+pad*2)
  const ink=typeof style.ink==="string"&&/^#[0-9a-f]{6}$/i.test(style.ink)?style.ink.toLowerCase():TEXT_LOGO_INK
  const gradient=style.gradient?.length===2&&style.gradient.every(v=>/^#[0-9a-f]{6}$/i.test(v))?style.gradient:undefined
  const gradientDef=gradient?`<linearGradient id="title-ink" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="${gradient[0]}"/><stop offset="100%" stop-color="${gradient[1]}"/></linearGradient>`:""
  const fill=gradient?"url(#title-ink)":ink
  const els=lines.map((line,i)=>{
    const cy=pad+glyphH/2+i*(glyphH+gap)
    const cx=style.alignment==="left"?pad+rowWidths[i]/2:style.alignment==="right"?w-pad-rowWidths[i]/2:w/2
    // Use an anchored affine transform: no synthetic outline, no clipping.
    return `<text x="0" y="0" text-anchor="middle" dominant-baseline="central" font-family="${family}" font-size="${fs}" font-weight="${weight}" letter-spacing="${track}" fill="${fill}" transform="translate(${cx} ${cy}) matrix(${rowScales[i]} 0 ${-skew} 1 0 0)">${escSvg(line)}</text>`
  }).join("")
  return {w,h,svg:`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" data-title-cjk="1" data-title-font="${fontClass}"><defs>${TEXT_LOGO_SHADOW_FILTER}${gradientDef}</defs><g filter="url(#tls)">${els}</g></svg>`}
}

/**
 * SVG del logo testuale: canvas TRASPARENTE (nessuna placca, nessun bordo),
 * una sola riga di testo con una leggera ombra senza contorno
 * (leggibilità su artwork chiaro/scuro), font risolto da `fontFamilyFor`
 * (Barlow Condensed / Oswald / Inter + fallback Rubik) e testo passato da
 * `escSvg` (nessuna iniezione SVG possibile: il testo è input utente).
 *
 * Il viewport include il padding dell'ombra: il bitmap risultante è più
 * largo del solo run, come i badge che usano `TOP_SHADOW_PAD`.
 */
export function buildTextLogoSvg(
  text: string,
  font: BadgeFont = "inter",
  style?: TextLogoStyle,
): { svg: string; w: number; h: number } {
  const f = normalizeBadgeFont(font)
  const fs = TEXT_LOGO_FS
  const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text)
  if (cjk && style?.fontClass) return buildMatchedCjkLogoSvg(text,style)
  const family = cjk ? "Noto Sans CJK TC" : fontFamilyFor(text, f)
  const trackFactor = style?.trackingEm ?? TEXT_LOGO_TRACK_FACTOR
  const track = text.length > 1 ? trackFactor * fs * (text.length - 1) : 0
  // The CJK family is full-width, even when the chosen Latin font is condensed.
  // Reserve a full em per visible glyph so the centered title cannot clip.
  const widthScale = typeof style?.widthScale === "number" && Number.isFinite(style.widthScale) ? Math.max(0.82, Math.min(1.15, style.widthScale)) : 1
  const ink = typeof style?.ink === "string" && /^#[0-9a-f]{6}$/i.test(style.ink) ? style.ink.toLowerCase() : TEXT_LOGO_INK
  const textW = Math.round((cjk ? [...text].reduce((n, ch) => n + (ch === " " ? 0.5 : 1), 0) * fs : estimateTextWidth(text, fs, f)) + track)
  // Altezza ottica del run (ascendenti + discendenti) senza il leading del
  // font: il wordmark resta compatto e la scala auto per aspect del logo
  // (logoDefaultScaleFromAspect) lo porta alla larghezza del titolo.
  const glyphH = Math.round(fs * 1.24)
  // Preserve the old viewport dimensions (including the former 7px halo)
  // so the text placement and scale do not jump when the outline is removed.
  const pad = TOP_SHADOW_PAD + 7
  const w = Math.ceil(textW * widthScale + pad * 2)
  const h = Math.ceil(glyphH + pad * 2)
  const cx = w / 2
  const cy = h / 2
  // toFixed solo quando lo stile esplicito lo richiede: 0.05 * 100 non è
  // esatto in binario e un raw concatenato spaccerebbe il render in due
  // stringhe SVG leggermente diverse. Il default manuale resta byte-identico.
  const letterSpacing = style?.trackingEm != null ? Number((trackFactor * fs).toFixed(3)) : trackFactor * fs
  const textAttrs = `x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="central" font-family="${family}" font-weight="${TEXT_LOGO_FONT_WEIGHT}" font-size="${fs}" letter-spacing="${letterSpacing}"`
  // One ink pass; the faint shadow is not a stroke around the glyphs.
  const inkEl = `<text ${textAttrs} fill="${ink}"${widthScale !== 1 ? ` transform="translate(${cx} 0) scale(${widthScale} 1) translate(${-cx} 0)"` : ""}>${escSvg(text)}</text>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"${cjk ? ' data-title-cjk="1"' : ""}><defs>${TEXT_LOGO_SHADOW_FILTER}</defs><g filter="url(#tls)">${inkEl}</g></svg>`
  return { svg, w, h }
}
