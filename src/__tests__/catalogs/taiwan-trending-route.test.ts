import { afterEach, describe, expect, it, vi } from "vitest"
import { gunzipSync } from "node:zlib"
import { NextRequest } from "next/server"
import { getServerDefaults } from "@/lib/server-defaults"
import { GET } from "@/app/api/tmdb/trending/route"
import { GET as GET_RANK } from "@/app/api/trending/rank/route"
import { cacheClear } from "@/lib/cache"
import { __clearTMDBCache } from "@/lib/tmdb"
import { __resetJWRankingsCache } from "@/lib/justwatch"
import { __resetChartGenerationForTest } from "@/lib/chart-generation"

vi.mock("@/lib/server-defaults", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/server-defaults")>()
  return { ...mod, getServerDefaults: vi.fn(() => ({ region: "TW" })), getServerDefaultsChecked: vi.fn(async () => ({ region: "TW" })) }
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.mocked(getServerDefaults).mockReturnValue({ region: "TW" })
  cacheClear()
  __clearTMDBCache()
  __resetJWRankingsCache()
  __resetChartGenerationForTest()
})

describe("Taiwan trending user-facing route", () => {
  it("reads independent worldwide TMDB day/week sources while Taiwan remains JustWatch", async () => {
    vi.mocked(getServerDefaults).mockReturnValue({ region: "TW", worldwideRankingSourceMovie: "tmdb:worldwide:week", worldwideRankingSourceSeries: "tmdb:worldwide:day" })
    const requests: string[] = []
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input)
      requests.push(url)
      if (url.includes("apis.justwatch.com")) {
        const variables = JSON.parse(String(init?.body)).variables
        expect(variables.countryStreamingCharts).toBe("TW")
        const id = variables.filter.objectType === "SHOW" ? 4111 : 4222
        return Response.json({data:{streamingCharts:{edges:[{streamingChartInfo:{rank:1},node:{content:{title:"TW",externalIds:{tmdbId:id}}}}]}}})
      }
      if (url.includes("api.themoviedb.org")) {
        const pathname = new URL(url).pathname
        if (pathname.includes("/trending/movie/week")) return Response.json({results:[{id:5001,title:"全球電影"}]})
        if (pathname.includes("/trending/tv/day")) return Response.json({results:[{id:5002,name:"全球影集"}]})
        const id = Number(pathname.match(/\/(movie|tv)\/(\d+)/)?.[2])
        return Response.json({id,title:"片名",name:"影集",poster_path:"/p.jpg",genres:[]})
      }
      throw new Error("Unexpected URL")
    })
    const global = await GET(new NextRequest("http://localhost/api/tmdb/trending?worldwide=1&country=GLOBAL&api_key=testkey"))
    const result = await global.json()
    expect(result.movies).toMatchObject([{id:5001,rank:1}])
    expect(result.tv).toMatchObject([{id:5002,rank:1}])
    expect(requests.some(u=>u.includes("apis.justwatch.com"))).toBe(false)
    const regional = await GET(new NextRequest("http://localhost/api/tmdb/trending?country=TW&api_key=testkey"))
    const tw = await regional.json()
    expect(tw.movies).toMatchObject([{id:4222,rank:1}])
    expect(tw.tv).toMatchObject([{id:4111,rank:1}])
    const rank = async (id: number, scope = "") => (await GET_RANK(new NextRequest(`http://localhost/api/trending/rank?type=movie&id=${id}&region=TW&api_key=testkey${scope}`))).json()
    expect(await rank(5001)).toMatchObject({rank:1})
    expect(await rank(4222, "&worldwide=0")).toMatchObject({rank:1})
    expect(await rank(4222)).toMatchObject({rank:null})
    expect(await rank(5001, "&worldwide=0")).toMatchObject({rank:null})
  })
  it.each([
    { worldwide: false, country: "TW" },
    { worldwide: true, country: null },
  ])("keeps Taiwan and worldwide chart scopes separate with Taiwan TMDB metadata ($worldwide)", async ({ worldwide, country }) => {
    const chartCountries: unknown[] = []
    const languages: string[] = []
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input)
      if (url.includes("apis.justwatch.com")) {
        const { variables } = JSON.parse(String(init?.body))
        chartCountries.push(variables.countryStreamingCharts)
        const id = variables.filter.objectType === "SHOW" ? 3001 : 3002
        return Response.json({ data: { streamingCharts: { edges: [{
          streamingChartInfo: { rank: 1 },
          node: { content: { title: "Fallback English", externalIds: { tmdbId: id, imdbId: `tt${id}` } } },
        }] } } })
      }
      if (url.includes("api.themoviedb.org")) {
        const parsed = new URL(url)
        const id = Number(parsed.pathname.match(/\/(movie|tv)\/(\d+)/)?.[2])
        if (parsed.pathname.endsWith("/images")) return Response.json({ posters: [], logos: [], backdrops: [] })
        languages.push(parsed.searchParams.get("language") ?? "")
        return Response.json({
          id, ...(id === 3001 ? { name: "台灣影集名稱" } : { title: "台灣電影名稱" }),
          poster_path: "/p.jpg", release_date: "2024-01-01", first_air_date: "2024-01-01", genres: [],
        })
      }
      throw new Error(`unexpected request ${url}`)
    })
    const response = await GET(new NextRequest(`http://localhost/api/tmdb/trending?region=TW&api_key=testkey${worldwide ? "&worldwide=1" : ""}`))
    expect(response.status).toBe(200)
    const buf = Buffer.from(await response.arrayBuffer())
    const body = JSON.parse(response.headers.get("content-encoding")?.includes("gzip") ? gunzipSync(buf).toString() : buf.toString())
    expect(body.movies).toMatchObject([{ id: 3002, rank: 1, title: "台灣電影名稱" }])
    expect(body.tv).toMatchObject([{ id: 3001, rank: 1, name: "台灣影集名稱" }])
    expect(chartCountries.length).toBeGreaterThan(0)
    expect(chartCountries.every((code) => code === country)).toBe(true)
    expect(languages.length).toBeGreaterThan(0)
    expect(languages.every((locale) => locale === "zh-TW")).toBe(true)
  })
})
