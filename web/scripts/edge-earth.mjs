// Rebuild from Natural Earth's public-domain 1:110m physical land polygons.
// node scripts/edge-earth.mjs [path/to/ne_110m_land.geojson]
// The browser only loads the resulting SVG. No map service or canvas loop is used.
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'

const source =
  'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_land.geojson'
const land = process.argv[2]
  ? await readFile(process.argv[2])
  : Buffer.from(await (await fetch(source)).arrayBuffer())
if (
  createHash('sha256').update(land).digest('hex') !==
  '9e0729ee253ca7d7a5c4ae9395fb1902264c5377c52e224d13dd85010e2835d9'
) {
  throw new Error(
    'Review the Natural Earth release before regenerating the globe'
  )
}
const shorelines = JSON.parse(land.toString()).features.flatMap(
  ({ geometry: g }) =>
    g.type === 'Polygon' ? g.coordinates : g.coordinates.flat()
)
const rad = Math.PI / 180
const tilt = 26 * rad
const radius = 222
const fixed = (n) => Math.round(n * 10) / 10
function project(lon, lat) {
  const d = (lon - 109) * rad,
    p = lat * rad
  const x = Math.cos(p) * Math.sin(d)
  const y =
    Math.sin(p) * Math.cos(tilt) - Math.cos(p) * Math.cos(d) * Math.sin(tilt)
  const z =
    Math.sin(p) * Math.sin(tilt) + Math.cos(p) * Math.cos(d) * Math.cos(tilt)
  return [fixed(360 + radius * x), fixed(277 - radius * y), z]
}

// Orthographic graticule clipped at the limb of the globe.
function gridLine(vertical, value) {
  let visible = false,
    path = ''
  for (let t = 0; t <= 360; t += 3) {
    const [x, y, z] = vertical
      ? project(value, t / 2 - 90)
      : project(t - 180, value)
    if (z >= 0) path += `${visible ? 'L' : 'M'}${x} ${y}`
    visible = z >= 0
  }
  return path
}
let grid = ''
for (let i = -165; i <= 180; i += 15) grid += gridLine(true, i)
for (let i = -75; i <= 75; i += 15) grid += gridLine(false, i)

// Intersect latitude scan lines with polygons, and space the dots evenly on the sphere.
const paths = ['', '', '']
for (let lat = -88; lat < 89; lat += 1.55) {
  const crossings = []
  for (const ring of shorelines) {
    for (let i = 1; i < ring.length; i++) {
      const [x, y] = ring[i - 1],
        [xx, yy] = ring[i]
      if (y > lat !== yy > lat) {
        crossings.push(x + ((xx - x) * (lat - y)) / (yy - y))
      }
    }
  }
  crossings.sort((a, b) => a - b)
  const count = Math.round((360 * Math.cos(lat * rad)) / 1.55)
  let cursor = 0
  for (let i = 0; i < count; i++) {
    const lon = (i * 360) / count - 180
    while (cursor < crossings.length && lon > crossings[cursor]) cursor++
    if (cursor % 2 === 0) continue
    const [x, y, z] = project(lon, lat)
    if (z < 0.08) continue
    const size = z < 0.35 ? 0 : Number(z > 0.65) + 1
    paths[size] += `M${x} ${y}h.01`
  }
}
const dots = paths
  .map((p, i) => `<path d="${p}" stroke-width="${[1.45, 2.45, 3.25][i]}"/>`)
  .join('\n')

// Decorative paths across the projected sphere, not live endpoints or traffic.
const nodes = [
  [119, 30],
  [106, 31],
  [114, 22],
  [89, 43],
  [123, 47],
  [138, 36],
  [102, 13],
  [77, 21],
  [108, -7],
  [152, -27],
  [46, 32],
  [52, 56],
  [28, -8],
  [151, 64],
  [74, 53],
  [25, 46],
  [115, -31],
  [69, 5],
  [35, 14],
]
const routes = [
  [0, 3, 45],
  [0, 5, 38],
  [0, 8, 58],
  [1, 10, 67],
  [1, 11, 103],
  [2, 9, 102],
  [2, 7, 51],
  [4, 13, 42],
  [4, 14, 60],
  [7, 12, 55],
  [6, 16, 50],
  [10, 15, 26],
  [14, 0, 74],
  [2, 6, 18],
  [8, 9, 44],
  [0, 1, 18],
  [1, 2, 16],
  [7, 18, 64],
  [17, 8, 38],
]
const links = routes
  .map(([a, b, rise], index) => {
    const [x, y] = project(...nodes[a]),
      [endX, endY] = project(...nodes[b])
    const distance = Math.hypot(endX - x, endY - y)
    const direction = endX < x ? -1 : 1
    const cx = fixed(
      (x + endX) / 2 + ((direction * (endY - y)) / distance) * rise
    )
    const cy = fixed(
      (y + endY) / 2 - ((direction * (endX - x)) / distance) * rise
    )
    const path = `M${x} ${y}Q${cx} ${cy} ${endX} ${endY}`
    const timing = `--delay:-${fixed((index * 1.87) % 5)}s;--duration:${fixed(4.4 + distance / 100 + (index % 3) * 0.45)}s`
    return `<g style="${timing}"><path id="l${index}" d="${path}" pathLength="100" class="link"/><path d="${path}" pathLength="100" class="trail"/><path d="${path}" pathLength="100" class="beam"/></g>`
  })
  .join('\n')
const pins = nodes
  .map((node, i) => {
    const [x, y] = project(...node)
    const size = [0, 1, 2, 4, 7, 9, 11, 16].includes(i) ? 5 : 3.4
    return `<g transform="translate(${x} ${y})"><circle r="${size * 3}" fill="url(#glow)"/><circle r="${size * 1.7}" class="halo" style="--delay:-${i % 4}s"/><circle r="${size}" class="pin"/><circle r="${size * 0.45}" fill="white"/></g>`
  })
  .join('\n')
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="558" viewBox="0 0 720 558">
<!-- Physical contours from Natural Earth. Connections are illustrative. -->
<style>
svg{--ocean:#fafdff;--ambient:#d9eaff;--rim:#a3c8fd;--edge:#e5f3ff;--coast:#89b9ff;--land:#367fee;--grid:#80aeea;--line:#286df0;--node:#1761fb;--aura:#66b6ff;--orbit:#83b3ff;--core:#fff;--spark:#0055fd}
@media(prefers-color-scheme:dark){svg{--ocean:#182232;--ambient:#192c46;--rim:#22497f;--edge:#558ac9;--coast:#3f82d8;--land:#588cff;--grid:#739ce9;--line:#6da2ff;--node:#338bff;--aura:#209bff;--orbit:#376ead;--core:#91d7ff;--spark:#c5efff}}
.wire{stroke:var(--orbit);stroke-width:.8;fill:none}
.link{stroke:var(--line);stroke-width:1.2;opacity:.69}
.beam,.trail{stroke:var(--spark);stroke-linecap:round;stroke-width:3.3;stroke-dasharray:1 120;animation:flow var(--duration) ease-in-out var(--delay) infinite}
.trail{stroke-dasharray:9 112;opacity:.4;stroke-width:2;animation-delay:calc(var(--delay) + .16s)}
.pin{fill:var(--node);stroke:var(--core);stroke-width:1.2}
.halo{stroke:var(--node);fill:none;opacity:.55;stroke-width:1;animation:pulse 4s ease-out var(--delay) infinite}
@keyframes flow{0%{stroke-dashoffset:12;opacity:0}12%,56%{opacity:1}76%,100%{stroke-dashoffset:-102;opacity:0}}
@keyframes pulse{0%{transform:scale(.62);opacity:.85}60%,100%{transform:scale(1.65);opacity:0}}
@media(prefers-reduced-motion:reduce){.trail,.beam{display:none}.halo{animation:none}}
</style>
<defs>
<radialGradient id="air"><stop offset=".53" stop-color="var(--aura)" stop-opacity=".22"/><stop offset="1" stop-color="var(--aura)" stop-opacity="0"/></radialGradient>
<radialGradient id="glow"><stop stop-color="var(--core)"/><stop offset=".35" stop-color="var(--aura)" stop-opacity=".9"/><stop offset="1" stop-color="var(--aura)" stop-opacity="0"/></radialGradient>
<radialGradient id="water" cx="39%" cy="32%" r="70%"><stop stop-color="var(--ocean)"/><stop offset=".64" stop-color="var(--ambient)"/><stop offset=".91" stop-color="var(--rim)"/><stop offset="1" stop-color="var(--edge)"/></radialGradient>
<linearGradient id="dots" x2=".6" y2="1"><stop stop-color="var(--coast)"/><stop offset=".46" stop-color="var(--land)"/><stop offset="1" stop-color="var(--coast)"/></linearGradient>
</defs>
<ellipse cx="360" cy="286" rx="351" ry="280" fill="url(#air)"/>
<g class="wire" opacity=".55">
<ellipse cx="360" cy="277" rx="332" ry="92" transform="rotate(-21 360 277)"/>
<ellipse cx="360" cy="277" rx="303" ry="126" transform="rotate(26 360 277)" stroke-dasharray="4 6"/>
<circle cx="360" cy="277" r="237" stroke-dasharray="1 5"/>
<path d="M76 435Q320 525 651 166M136 98Q373 40 619 369"/>
</g>
<circle cx="360" cy="277" r="226" fill="none" stroke="var(--edge)" stroke-width="2"/>
<circle cx="360" cy="277" r="222" fill="url(#water)" stroke="var(--core)" stroke-width="1.7"/>
<path d="${grid}" fill="none" stroke="var(--grid)" opacity=".33" stroke-width=".65"/>
<g fill="none" stroke="url(#dots)" stroke-linecap="round">${dots}</g>
<g fill="none">${links}</g>${pins}
<g class="wire" opacity=".72"><path d="M51 375C20 536 680 243 671 163"/><path stroke-dasharray="2 5" d="M84 132Q76 343 568 449Q687 463 639 377"/></g>
<g fill="var(--node)"><circle cx="84" cy="132" r="3"/><circle cx="671" cy="163" r="3"/><circle cx="51" cy="375" r="3"/><circle cx="568" cy="449" r="2"/></g>
</svg>\n`
await writeFile(new URL('../public/cxy/edge-earth.svg', import.meta.url), svg)
