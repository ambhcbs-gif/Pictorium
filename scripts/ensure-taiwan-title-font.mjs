// Download the full official OFL-licensed CJK title font once at build time.
// The checked-in small UI subset is still used for ordinary Han badges.
// Pin both the upstream commit and the content digest; never accept changed
// bytes or a provider response in place of the expected font.
import fs from "node:fs/promises"
import path from "node:path"
import crypto from "node:crypto"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const noto = "https://raw.githubusercontent.com/notofonts/noto-cjk/523d033d6cb47f4a80c58a35753646f5c3608a78/"
const fonts = [
  ["NotoSansCJKTC-Title-Bold.otf", noto + "Sans/OTF/TraditionalChinese/NotoSansCJKtc-Bold.otf", "3ee160e5015106e3ec1a394301df54fa9bbbf8a251519984aec5c0abc50840c0"],
  ["NotoSansCJKTC-Title-Regular.otf", noto + "Sans/OTF/TraditionalChinese/NotoSansCJKtc-Regular.otf", "dce08bd4fd91aa8aa76ed8fea4b694c2dfb8550f67871e326843212ddbeb88b4"],
  ["NotoSerifCJKTC-Title-Regular.otf", noto + "Serif/OTF/TraditionalChinese/NotoSerifCJKtc-Regular.otf", "360778af67c4591d03997312ee33d7354727637faf8a7f57f705a380c7b81fa3"],
  ["Huninn-Title-Regular.ttf", "https://raw.githubusercontent.com/justfont/open-huninn-font/f240f9071a78298f379bc087cae2010df11cf477/font/jf-openhuninn-2.1.ttf", "9d5bf4932d31fe94c18cd8cfddc98bc1b14ce10f4e354c682179db290a99c825"],
]
const digest = (buf) => crypto.createHash("sha256").update(buf).digest("hex")

export async function ensureTaiwanTitleFont() {
  for (const [file, url, expected] of fonts) {
    const destination = path.join(root, "src/assets/fonts", file)
    const existing = await fs.readFile(destination).catch(() => null)
    if (existing && digest(existing) === expected) continue
    const response = await fetch(url, { signal: AbortSignal.timeout(90000) })
    if (!response.ok) throw new Error(`Unable to retrieve pinned Taiwan title font ${file} (HTTP ${response.status})`)
    const data = Buffer.from(await response.arrayBuffer())
    if (digest(data) !== expected) throw new Error(`Taiwan title font SHA-256 mismatch: ${file}`)
    const tmp = `${destination}.${process.pid}.tmp`
    await fs.mkdir(path.dirname(destination), { recursive: true })
    try {
      await fs.writeFile(tmp, data)
      await fs.rename(tmp, destination)
    } finally {
      await fs.rm(tmp, { force: true })
    }
  }
}
