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
