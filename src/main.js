import './style.css'
import './dashboard.css'
import * as Cesium from 'cesium'
import 'cesium/Build/Cesium/Widgets/widgets.css'
import proj4 from 'proj4'
import { fromUrl } from 'geotiff'

Cesium.Ion.defaultAccessToken = import.meta.env.VITE_CESIUM_ION_TOKEN

// ===================================
// KOTAK ERROR
// ===================================
;(function setupErrorBox() {
  const box = document.createElement('div')
  box.style.cssText =
    'position:fixed;right:12px;bottom:12px;z-index:99999;max-width:min(520px,92vw);max-height:40vh;' +
    'overflow:auto;padding:10px 12px;border-radius:10px;background:#3b0a1a;color:#ffe3ea;' +
    'font:12px/1.45 ui-monospace,Consolas,monospace;border:1px solid #ff5f8a;display:none;white-space:pre-wrap;'
  const close = document.createElement('button')
  close.textContent = 'Tutup'
  close.style.cssText = 'float:right;margin-left:10px;cursor:pointer'
  close.onclick = () => { box.style.display = 'none'; body.textContent = ''; seen.clear() }
  const body = document.createElement('div')
  box.append(close, body)
  document.body.appendChild(box)
  const seen = new Set()
  const show = (text) => {
    text = String(text).slice(0, 600)
    if (seen.has(text) || seen.size >= 6) return
    seen.add(text)
    body.textContent += (body.textContent ? '\n\n' : '') + text
    box.style.display = 'block'
  }
  window.addEventListener('error', (e) =>
    show(`${e.message}\n${(e.filename || '').split('/').pop()}:${e.lineno}:${e.colno}`))
  window.addEventListener('unhandledrejection', (e) =>
    show(`Promise ditolak: ${e.reason && (e.reason.stack || e.reason.message || e.reason)}`))
  const orig = console.error
  console.error = (...args) => {
    orig(...args)
    show(args.map((a) => (a && a.message) || (typeof a === 'string' ? a : '')).filter(Boolean).join(' '))
  }
})()

// ===================================
// PENGATURAN
// ===================================
const GEOJSON_URL = '/data/bagunan_ikn2.geojson'
const SOURCE_CRS = 'EPSG:32750'                   // UTM 50S
const DSM_URL = '/data/DSM_05m.tif'               // permukaan + atap
const DTM_URL = '/data/DTM_05m.tif'               // tanah
const DEFAULT_HEIGHT = 20                         // tinggi default (m)
const METER_PER_FLOOR = 3.5
const IKN = { lat: -0.98, lon: 116.7, name: 'Ibu Kota Nusantara' }

// model 3D masjid
// edit: true = mode geser, ubah ke false kalau sudah pas
const MASJID = {
  lon: 116.719789,
  lat: -0.978454,
  height: 0,
  heading: 293,
  scale: 1.30,
  hideOldBuilding: true,
  hideLon: 116.719789,   // titik bangunan lama
  hideLat: -0.978454,
  edit: false
}

// info Masjid Negara (bangunan ke-21)
const MASJID_INFO = {
  name: 'Masjid Negara Ibu Kota Nusantara',
  type: 'Masjid negara',
  height: 99,       // tinggi menara (m)
  area: 32125,      // luas lahan (m2)
  floors: 4,
  source: 'Data resmi',
  props: {
    'Arsitek': 'Nyoman Nuarta',
    'Lokasi': 'Kawasan Inti Pusat Pemerintahan (KIPP), Penajam Paser Utara, Kalimantan Timur',
    'Peletakan batu pertama': '17 Januari 2024',
    'Kapasitas tahap I': 'sekitar 29.000 jemaah',
    'Kapasitas rencana': 'sekitar 60.000 jemaah',
    'Luas bangunan': 'sekitar 76.647 m²',
    'Lantai': '4 lantai + 2 mezanin',
    'Tinggi menara': '99 m'
  },
  paras: [
    'Masjid Negara Ibu Kota Nusantara berada di Kawasan Inti Pusat Pemerintahan (KIPP) IKN, Kabupaten Penajam Paser Utara, Kalimantan Timur. Bangunannya dirancang oleh Nyoman Nuarta dengan bentuk yang terinspirasi dari lekuk serban dan didominasi warna putih.',
    'Peletakan batu pertama dilakukan pada 17 Januari 2024. Tahap pertama berkapasitas sekitar 29.000 jemaah, dan setelah semua tahap selesai ditargetkan sekitar 60.000 jemaah. Bangunan utamanya empat lantai dengan dua lantai mezanin di atas lahan 32.125 m², dengan total luas bangunan sekitar 76.647 m² menurut data Setneg akhir 2025. Angka luas dan kapasitas bisa berbeda antar sumber.',
    'Menaranya (minaret) setinggi 99 m, melambangkan 99 Asmaul Husna. Di peta ini, tinggi 99 m adalah tinggi menara, bukan tinggi bangunan utama.',
    'Model 3D di peta ini model ilustrasi yang diletakkan di atas footprint masjid pada orthophoto, jadi bentuknya bisa berbeda dari bangunan sebenarnya.'
  ]
}

// orthophoto, tiles lokal
const ORTHO_BASE = '/ortho/digital%20twin/digital%20twin'
const ORTHO_MIN_LEVEL = 12
const ORTHO_MAX_LEVEL = 18

// kategori tinggi bangunan (m)
const CATEGORIES = [
  { id: 'rendah',   label: 'Rendah',   range: 'di bawah 10 m',  max: 10,       color: '#8FE3C8' },
  { id: 'menengah', label: 'Menengah', range: '10 sampai 25 m', max: 25,       color: '#FFB3D1' },
  { id: 'tinggi',   label: 'Tinggi',   range: '25 sampai 50 m', max: 50,       color: '#FF7FB0' },
  { id: 'menara',   label: 'Menara',   range: '50 m ke atas',   max: Infinity, color: '#C2468C' }
]
CATEGORIES.forEach((c) => { c.cesium = Cesium.Color.fromCssColorString(c.color) })
const categoryOf = (h) => CATEGORIES.find((c) => h < c.max)

const COLOR = {
  base: Cesium.Color.fromCssColorString('#FFB3D1'),      // soft pink
  selected: Cesium.Color.fromCssColorString('#FFD84D'),  // kuning
  edge: Cesium.Color.fromCssColorString('#FFF6F9')
}

proj4.defs(SOURCE_CRS, '+proj=utm +zone=50 +south +datum=WGS84 +units=m +no_defs')

// ===================================
// VIEWER
// ===================================
const viewer = new Cesium.Viewer('cesiumContainer', {
  animation: false,
  timeline: false,
  baseLayerPicker: true,
  geocoder: true,
  homeButton: true,
  sceneModePicker: true,
  navigationHelpButton: true,
  infoBox: false,
  selectionIndicator: false
})
const container = viewer.container

// ===================================
// DASHBOARD
// ===================================
container.insertAdjacentHTML('beforeend', `
<aside class="dash" id="dash">
  <header class="dash__head">
    <div class="dash__brand">
      <span class="dash__mark">IKN</span>
      <div>
        <h1>Digital Twin IKN</h1>
        <p>Data bangunan dan lingkungan</p>
      </div>
    </div>
    <button class="dash__collapse" data-k="collapse" aria-label="Sembunyikan panel">‹</button>
  </header>

  <nav class="tabs" role="tablist">
    <button role="tab" class="is-active" data-tab="tentang">Tentang</button>
    <button role="tab" data-tab="ringkasan">Ringkasan</button>
    <button role="tab" data-tab="bangunan">Bangunan <span class="tabs__count" data-k="tabcount">0</span></button>
    <button role="tab" data-tab="layer">Layer</button>
  </nav>

  <div class="dash__body">
    <!-- TENTANG -->
    <section class="pane is-active" data-pane="tentang">
      <div class="hero">
        <h2 class="hero__title">Digital Twin IKN</h2>
        <p class="hero__tag">The earth lays down its quiet lines,<br>and from those lines, a city shines.</p>
        <p>Sebuah babak baru pembangunan Indonesia tengah dirancang, dibangun, dan diwujudkan di Nusantara. Ibu Kota Nusantara (IKN) menjadi ruang bagi transformasi, tempat pembangunan, teknologi, dan keberlanjutan berpadu dalam satu visi masa depan.</p>
        <p>Di balik setiap ruang yang dibangun, setiap infrastruktur yang berkembang, dan setiap bentang alam yang berubah, terdapat informasi geospasial yang merekam perkembangan kota.</p>
        <p>Melalui Digital Twin IKN, kami menghadirkan representasi digital dari ruang nyata untuk memahami, memvisualisasikan, dan mengeksplorasi kawasan Ibu Kota Nusantara dalam dimensi yang lebih utuh. Sebuah langkah untuk melihat kota hari ini yang akan tumbuh menuju masa depan.</p>
        <div class="hero__cta">
          <button class="btn" data-nav="buildings" disabled>Zoom ke bangunan</button>
          <button class="btn btn--ghost" data-nav="ortho" disabled>Zoom ke orthophoto</button>
        </div>
        <p class="hero__closing">Layer by layer, a future grows fair.</p>
      </div>

      <h2 class="h">The Team</h2>
      <ol class="team">
        <li>Alaina Affifah</li>
        <li>Lintang Agista</li>
        <li>Zakira Naila Karomi</li>
        <li>Devista Alfianti</li>
      </ol>
    </section>

    <!-- RINGKASAN -->
    <section class="pane" data-pane="ringkasan">
      <div class="card weather">
        <div class="weather__top">
          <div>
            <p class="weather__place" data-k="place"></p>
            <div class="weather__temp"><span data-k="temp">--</span><small>°C</small></div>
            <p class="weather__desc" data-k="desc">Memuat suhu...</p>
          </div>
        </div>
        <div class="weather__grid">
          <div><span>Terasa</span><b data-k="feels">--</b></div>
          <div><span>Lembap</span><b data-k="hum">--</b></div>
          <div><span>Angin</span><b data-k="wind">--</b></div>
        </div>
        <p class="weather__time" data-k="wtime"></p>
      </div>

      <h2 class="h">Navigasi kamera</h2>
      <div class="nav">
        <button data-nav="area" disabled>Zoom ke area</button>
        <button data-nav="buildings" disabled>Zoom ke bangunan</button>
        <button data-nav="ortho" disabled>Zoom ke orthophoto</button>
        <button data-nav="reset" disabled>Reset tampilan</button>
      </div>

      <h2 class="h">Statistik kawasan</h2>
      <div class="metrics">
        <div class="metric"><span>Total bangunan</span><b data-k="total">--</b></div>
        <div class="metric"><span>Rata-rata tinggi</span><b data-k="avg">--</b></div>
        <button class="metric metric--link" data-k="tallest" disabled>
          <span>Tertinggi</span><b data-k="max">--</b><small data-k="maxname">&nbsp;</small>
        </button>
        <div class="metric"><span>Total luas tapak</span><b data-k="areasum">--</b></div>
      </div>

      <h2 class="h">Sebaran tinggi bangunan</h2>
      <div class="dist" data-k="dist"></div>

      <h2 class="h">Sumber data tinggi</h2>
      <div class="src" data-k="src"></div>
      <p class="note" data-k="srcnote" hidden></p>
    </section>

    <!-- BANGUNAN -->
    <section class="pane pane--list" data-pane="bangunan">
      <div class="tools">
        <input class="field" type="search" data-k="q" placeholder="Cari nama atau atribut bangunan" aria-label="Cari bangunan">
        <div class="tools__row">
          <select class="field" data-k="sort" aria-label="Urutkan">
            <option value="nomor">Urut nomor</option>
            <option value="nama">Nama A sampai Z</option>
            <option value="tinggi">Tertinggi dulu</option>
            <option value="luas">Terluas dulu</option>
          </select>
        </div>
        <div class="chips" data-k="chips"></div>
        <div class="tools__meta">
          <span data-k="shown">0 bangunan</span>
          <button class="linkbtn" data-k="csv">Unduh data (CSV)</button>
        </div>
      </div>
      <ul class="list" data-k="list"></ul>

      <div class="detail" data-k="detail">
        <button class="back" data-k="back">‹ Kembali ke daftar</button>
        <h2 class="detail__title" data-k="dtitle"></h2>
        <span class="badge"><i data-k="dcolor"></i><span data-k="dcat"></span></span>
        <div class="desc" data-k="ddesc"></div>
        <div class="kv" data-k="dkv"></div>
        <button class="btn" data-k="dfly">Zoom ke bangunan ini</button>
        <h3 class="h">Atribut data</h3>
        <table class="attrs"><tbody data-k="dattrs"></tbody></table>
      </div>
    </section>

    <!-- LAYER -->
    <section class="pane" data-pane="layer">
      <h2 class="h">Layer peta</h2>
      <div data-k="toggles"></div>

      <h2 class="h">Warna bangunan</h2>
      <div class="seg" data-k="seg">
        <button data-mode="seragam" class="is-on">Seragam</button>
        <button data-mode="tinggi">Menurut tinggi</button>
      </div>
      <div class="legend" data-k="legend"></div>
    </section>
  </div>
</aside>
<button class="dash__open" data-k="open" aria-label="Tampilkan panel">›</button>
<div class="dash-hint" data-k="hint">Klik bangunan di peta untuk melihat detail dan deskripsinya</div>
`)

const dash = container.querySelector('#dash')
const k = (name) => container.querySelector(`[data-k="${name}"]`)

function el(tag, cls, text) {
  const n = document.createElement(tag)
  if (cls) n.className = cls
  if (text !== undefined) n.textContent = text
  return n
}

const fmt = (n, d = 0) => Number(n).toLocaleString('id-ID', { maximumFractionDigits: d })

// ---- tab ----
function setTab(name) {
  dash.querySelectorAll('.tabs button').forEach((b) => {
    const on = b.dataset.tab === name
    b.classList.toggle('is-active', on)
    b.setAttribute('aria-selected', String(on))
  })
  dash.querySelectorAll('.pane').forEach((p) => p.classList.toggle('is-active', p.dataset.pane === name))
}
dash.querySelector('.tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-tab]')
  if (b) setTab(b.dataset.tab)
})

// ---- panel ----
k('collapse').addEventListener('click', () => dash.classList.add('is-collapsed'))
k('open').addEventListener('click', () => dash.classList.remove('is-collapsed'))

// ===================================
// CUACA
// ===================================
k('place').textContent = IKN.name

const weatherCodes = {
  0: 'Cerah', 1: 'Cerah berawan', 2: 'Berawan sebagian', 3: 'Berawan',
  45: 'Berkabut', 48: 'Berkabut', 51: 'Gerimis ringan', 53: 'Gerimis', 55: 'Gerimis lebat',
  61: 'Hujan ringan', 63: 'Hujan', 65: 'Hujan lebat', 80: 'Hujan lokal', 81: 'Hujan lokal',
  82: 'Hujan deras', 95: 'Badai petir', 96: 'Badai petir', 99: 'Badai petir'
}
let currentTemp = null

async function loadWeather() {
  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${IKN.lat}&longitude=${IKN.lon}` +
      `&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code` +
      `&timezone=Asia%2FMakassar`
    const res = await fetch(url)
    const { current } = await res.json()
    currentTemp = current.temperature_2m
    k('temp').textContent = current.temperature_2m.toFixed(1)
    k('desc').textContent = weatherCodes[current.weather_code] ?? 'Cuaca terkini'
    k('feels').textContent = `${current.apparent_temperature.toFixed(1)}°`
    k('hum').textContent = `${current.relative_humidity_2m}%`
    k('wind').textContent = `${current.wind_speed_10m} km/j`
    k('wtime').textContent = 'Diperbarui ' + new Date().toLocaleTimeString('id-ID', {
      hour: '2-digit', minute: '2-digit'
    }) + ' (Open-Meteo)'
    if (selectedRec) renderDetail(selectedRec)
  } catch (err) {
    k('desc').textContent = 'Suhu tidak bisa dimuat'
    console.error('Gagal memuat suhu:', err)
  }
}
loadWeather()
setInterval(loadWeather, 10 * 60 * 1000)

// ===================================
// STATE BANGUNAN
// ===================================
let records = []        // data bangunan
let dataSource = null
let hovered = null
let selected = null     // entity
let selectedRec = null
let colorMode = 'seragam'
const filter = { q: '', cat: 'semua', sort: 'nomor' }
let stats = { avg: 0 }

// state masjid
let masjidModelOn = false      // model menyala
let masjidOldBuildings = []    // bangunan lama
let masjidEntity = null        // entity model 3D

// ---- geometri ----
const ringArea = (ring) => {
  let s = 0
  for (let i = 0; i < ring.length - 1; i++) {
    s += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1]
  }
  return Math.abs(s) / 2
}

function polygonArea(geometry) {
  const polys =
    geometry.type === 'Polygon' ? [geometry.coordinates]
      : geometry.type === 'MultiPolygon' ? geometry.coordinates
        : []
  return polys.reduce((sum, rings) => {
    const [outer, ...holes] = rings
    return sum + ringArea(outer) - holes.reduce((h, r) => h + ringArea(r), 0)
  }, 0)
}

const convert = (c) =>
  typeof c[0] === 'number'
    ? proj4(SOURCE_CRS, 'EPSG:4326', [c[0], c[1]])
    : c.map(convert)

const findKey = (obj, re) => Object.keys(obj).find((k2) => re.test(k2))

// ---- warna ----
function baseColor(entity) {
  return colorMode === 'tinggi' ? entity.__rec.cat.cesium : COLOR.base
}

function paint(entity) {
  // model 3D: tandai dengan garis tepi
  if (!entity.polygon) {
    entity.model.silhouetteColor = COLOR.selected
    entity.model.silhouetteSize = entity === selected ? 3 : entity === hovered ? 1.5 : 0
    return
  }
  const base = baseColor(entity)
  entity.polygon.material =
    entity === selected ? COLOR.selected
      : entity === hovered ? base.brighten(0.5, new Cesium.Color())
        : base
}

function repaintAll() {
  records.forEach((r) => paint(r.entity))
}

// ===================================
// DESKRIPSI
// ===================================
function describe(rec) {
  const d = rec.d
  if (d.paras) return d.paras
  const floors = d.floors ?? Math.max(1, Math.round(d.height / METER_PER_FLOOR))
  const n = records.length
  const paras = []

  let first = `${d.name} adalah bangunan kategori ${rec.cat.label.toLowerCase()} dengan tinggi sekitar ${fmt(d.height, 1)} m (kurang lebih ${floors} lantai) dan luas tapak ${fmt(d.area)} m².`
  if (d.type) first += ` Fungsi atau jenis yang tercatat: ${d.type}.`
  paras.push(first)

  if (n > 1) {
    const diff = ((d.height - stats.avg) / stats.avg) * 100
    let cmp
    if (Math.abs(diff) < 10) cmp = `Tingginya sebanding dengan rata-rata kawasan (${fmt(stats.avg, 1)} m)`
    else if (diff > 0) cmp = `Bangunan ini sekitar ${fmt(diff)}% lebih tinggi dari rata-rata kawasan (${fmt(stats.avg, 1)} m)`
    else cmp = `Bangunan ini sekitar ${fmt(-diff)}% lebih rendah dari rata-rata kawasan (${fmt(stats.avg, 1)} m)`
    paras.push(`${cmp}. Dari ${fmt(n)} bangunan, tingginya berada di urutan ke-${fmt(rec.rankH)} dan luas tapaknya di urutan ke-${fmt(rec.rankA)}.`)
  }

  if (d.ground !== undefined) {
    paras.push(`Tanah di bawah bangunan berada pada elevasi sekitar ${fmt(d.ground, 1)} m menurut DTM.`)
  }

  if (d.source === 'DSM - DTM') {
    paras.push('Tinggi dihitung dari selisih DSM dan DTM, jadi mengikuti kondisi atap hasil pemetaan.')
  } else if (d.source === 'Nilai default') {
    paras.push(`Data tinggi bangunan ini belum tersedia, sehingga dipakai nilai standar ${DEFAULT_HEIGHT} m. Anggap angka tinggi dan jumlah lantainya sebagai perkiraan kasar.`)
  } else {
    paras.push(`Tinggi diambil dari ${d.source.toLowerCase()} pada data bangunan.`)
  }
  return paras
}

// ===================================
// RINGKASAN
// ===================================
function renderSummary() {
  const n = records.length
  k('tabcount').textContent = fmt(n)
  if (!n) return

  const hs = records.map((r) => r.d.height)
  const sum = hs.reduce((a, b) => a + b, 0)
  stats.avg = sum / n
  const top = records.reduce((a, b) => (b.d.height > a.d.height ? b : a))
  const areaSum = records.reduce((a, r) => a + r.d.area, 0)

  k('total').textContent = fmt(n)
  k('avg').textContent = `${fmt(stats.avg, 1)} m`
  k('max').textContent = `${fmt(top.d.height, 1)} m`
  k('maxname').textContent = top.d.name
  k('areasum').textContent = areaSum >= 10000 ? `${fmt(areaSum / 10000, 1)} ha` : `${fmt(areaSum)} m²`
  const tallest = k('tallest')
  tallest.disabled = false
  tallest.onclick = () => selectRecord(top)

  // sebaran tinggi
  const dist = k('dist')
  dist.replaceChildren()
  const counts = CATEGORIES.map((c) => records.filter((r) => r.cat === c).length)
  const maxCount = Math.max(...counts, 1)
  CATEGORIES.forEach((c, i) => {
    const row = el('button', 'dist__row')
    const label = el('span', 'dist__label')
    label.append(el('b', '', c.label), el('small', '', c.range))
    const bar = el('span', 'dist__bar')
    const fill = el('i')
    fill.style.width = `${(counts[i] / maxCount) * 100}%`
    fill.style.background = c.color
    bar.appendChild(fill)
    row.append(label, bar, el('span', 'dist__n', fmt(counts[i])))
    row.title = `Lihat bangunan kategori ${c.label.toLowerCase()}`
    row.addEventListener('click', () => {
      filter.cat = c.id
      renderChips()
      renderList()
      setTab('bangunan')
      showList()
    })
    dist.appendChild(row)
  })

  // sumber tinggi
  const src = k('src')
  src.replaceChildren()
  const bySource = {}
  records.forEach((r) => { bySource[r.d.source] = (bySource[r.d.source] || 0) + 1 })
  Object.entries(bySource).forEach(([name, count]) => {
    const row = el('div')
    row.append(el('span', '', name), el('b', '', `${fmt(count)} bangunan`))
    src.appendChild(row)
  })
  const nDefault = bySource['Nilai default'] || 0
  const note = k('srcnote')
  note.hidden = nDefault === 0
  if (nDefault) note.textContent = `${fmt(nDefault)} bangunan memakai tinggi standar ${DEFAULT_HEIGHT} m karena data tingginya belum terbaca.`
}

// ===================================
// DAFTAR BANGUNAN
// ===================================
function renderChips() {
  const wrap = k('chips')
  wrap.replaceChildren()
  const items = [{ id: 'semua', label: 'Semua' }, ...CATEGORIES]
  items.forEach((c) => {
    const b = el('button', 'chip' + (filter.cat === c.id ? ' is-on' : ''), c.label)
    b.addEventListener('click', () => {
      filter.cat = c.id
      renderChips()
      renderList()
    })
    wrap.appendChild(b)
  })
}

function visibleRecords() {
  const q = filter.q.trim().toLowerCase()
  const out = records.filter((r) =>
    (filter.cat === 'semua' || r.cat.id === filter.cat) && (!q || r.search.includes(q))
  )
  const sorters = {
    nomor: (a, b) => a.d.index - b.d.index,
    nama: (a, b) => a.d.name.localeCompare(b.d.name, 'id', { numeric: true }),
    tinggi: (a, b) => b.d.height - a.d.height,
    luas: (a, b) => b.d.area - a.d.area
  }
  return out.sort(sorters[filter.sort])
}

function renderList() {
  const list = k('list')
  const rows = visibleRecords()
  k('shown').textContent = `${fmt(rows.length)} dari ${fmt(records.length)} bangunan`
  list.replaceChildren()

  if (!rows.length) {
    const li = el('li', 'empty', records.length ? 'Tidak ada bangunan yang cocok.' : 'Data bangunan belum dimuat.')
    list.appendChild(li)
    return
  }

  const frag = document.createDocumentFragment()
  rows.forEach((r) => {
    const li = el('li')
    const b = el('button', 'row' + (r === selectedRec ? ' is-selected' : ''))
    const dot = el('span', 'row__dot')
    dot.style.background = r.cat.color
    const mid = el('span')
    mid.append(
      el('span', 'row__name', r.d.name),
      el('span', 'row__meta', `${fmt(r.d.area)} m² · ${r.cat.label}`)
    )
    b.append(dot, mid, el('span', 'row__h', `${fmt(r.d.height, 1)} m`))
    b.addEventListener('click', () => selectRecord(r))
    li.appendChild(b)
    frag.appendChild(li)
  })
  list.appendChild(frag)
}

k('q').addEventListener('input', (e) => { filter.q = e.target.value; renderList() })
k('sort').addEventListener('change', (e) => { filter.sort = e.target.value; renderList() })

// ---- unduh CSV ----
k('csv').addEventListener('click', () => {
  if (!records.length) return
  const head = ['No', 'Nama', 'Kategori', 'Tinggi (m)', 'Perkiraan lantai', 'Luas tapak (m2)', 'Elevasi tanah (m)', 'Sumber tinggi']
  const rows = records.map((r) => [
    r.d.index, r.d.name, r.cat.label,
    r.d.height.toFixed(2),
    r.d.floors ?? Math.max(1, Math.round(r.d.height / METER_PER_FLOOR)),
    r.d.area.toFixed(1),
    r.d.ground !== undefined ? r.d.ground.toFixed(2) : '',
    r.d.source
  ])
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const csv = '\ufeff' + [head, ...rows].map((r) => r.map(esc).join(',')).join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  a.download = 'data_bangunan_ikn.csv'
  a.click()
  URL.revokeObjectURL(a.href)
})

// ===================================
// DETAIL BANGUNAN
// ===================================
const listPane = dash.querySelector('.pane--list')

function showList() {
  listPane.classList.remove('is-detail')
}

function renderDetail(rec) {
  const d = rec.d
  k('dtitle').textContent = d.name
  k('dcolor').style.background = rec.cat.color
  k('dcat').textContent = `${rec.cat.label} (${rec.cat.range})`

  const desc = k('ddesc')
  desc.replaceChildren()
  describe(rec).forEach((t) => desc.appendChild(el('p', '', t)))
  if (d.note) desc.appendChild(el('p', 'desc__data', d.note))

  const kv = k('dkv')
  kv.replaceChildren()
  const add = (label, value, wide = false) => {
    const div = el('div', wide ? 'wide' : '')
    div.append(el('span', '', label), el('b', '', value))
    kv.appendChild(div)
  }
  add('Tinggi', `${fmt(d.height, 1)} m`)
  add('Perkiraan lantai', `${d.floors ?? Math.max(1, Math.round(d.height / METER_PER_FLOOR))}`)
  add('Luas tapak', `${fmt(d.area)} m²`)
  if (d.ground !== undefined) add('Elevasi tanah', `${fmt(d.ground, 1)} m`)
  add('Peringkat tinggi', `${fmt(rec.rankH)} dari ${fmt(records.length)}`)
  add('Peringkat luas', `${fmt(rec.rankA)} dari ${fmt(records.length)}`)
  add('Sumber tinggi', d.source, true)
  if (currentTemp !== null) add('Suhu sekitar', `${currentTemp.toFixed(1)} °C`, true)

  const tbody = k('dattrs')
  tbody.replaceChildren()
  const entries = Object.entries(d.props)
  if (!entries.length) {
    const tr = el('tr')
    const td = el('td', '', 'Data ini tidak punya atribut tambahan.')
    td.colSpan = 2
    tr.appendChild(td)
    tbody.appendChild(tr)
  }
  entries.forEach(([key, v]) => {
    const tr = el('tr')
    tr.append(el('th', '', key), el('td', '', typeof v === 'number' ? fmt(v, 2) : String(v)))
    tbody.appendChild(tr)
  })

  listPane.classList.add('is-detail')
}

// ===================================
// PILIH BANGUNAN
// ===================================
function flyToRecord(rec) {
  if (!rec.entity.polygon) { flyToMasjid(); return }
  viewer.flyTo(rec.entity, {
    duration: 1.2,
    offset: new Cesium.HeadingPitchRange(
      viewer.camera.heading,
      Cesium.Math.toRadians(-35),
      Math.max(150, Math.sqrt(rec.d.area) * 3)
    )
  })
}

function selectRecord(rec, { fly = true } = {}) {
  const prev = selected
  selectedRec = rec
  selected = rec ? rec.entity : null
  if (prev) paint(prev)
  if (selected) paint(selected)

  if (!rec) {
    showList()
    renderList()
    return
  }
  setTab('bangunan')
  renderDetail(rec)
  k('hint').classList.add('is-hidden')
  if (fly) flyToRecord(rec)
}

k('back').addEventListener('click', () => selectRecord(null))
k('dfly').addEventListener('click', () => { if (selectedRec) flyToRecord(selectedRec) })

// ===================================
// NAVIGASI KAMERA
// ===================================
let buildingSphere = null // batas semua bangunan
let areaRect = null       // area orthophoto

function setNavEnabled(kind, on) {
  container.querySelectorAll(`[data-nav="${kind}"]`).forEach((b) => { b.disabled = !on })
}

function flyToBuildingSphere(pitchDeg, factor, minRange) {
  if (!buildingSphere) return
  viewer.camera.flyToBoundingSphere(buildingSphere, {
    duration: 2,
    offset: new Cesium.HeadingPitchRange(
      0,
      Cesium.Math.toRadians(pitchDeg),
      Math.max(buildingSphere.radius * factor, minRange)
    )
  })
}

const NAV = {
  area: () => flyToBuildingSphere(-45, 3, 1500),
  buildings: () => flyToBuildingSphere(-40, 1.8, 300),
  ortho: () => { if (areaRect) viewer.camera.flyTo({ destination: areaRect, duration: 2 }) },
  reset: () => flyToBuildingSphere(-45, 3, 1500)
}

container.addEventListener('click', (e) => {
  const b = e.target.closest('[data-nav]')
  if (b && !b.disabled && NAV[b.dataset.nav]) NAV[b.dataset.nav]()
})

// ===================================
// TINGGI DARI DSM - DTM
// ===================================
async function openRaster(url) {
  const tiff = await fromUrl(url, { headers: { 'Cache-Control': 'no-cache' } })
  const image = await tiff.getImage()
  const [ox, oy] = image.getOrigin()
  const [rx, ry] = image.getResolution()
  return {
    image, ox, oy, rx, ry,
    w: image.getWidth(),
    h: image.getHeight(),
    nodata: image.getGDALNoData()
  }
}

async function openRasters() {
  try {
    const [dsm, dtm] = await Promise.all([openRaster(DSM_URL), openRaster(DTM_URL)])
    console.log('DSM/DTM terbaca. Resolusi:', dsm.rx, 'm')
    return { dsm, dtm }
  } catch (err) {
    console.warn('DSM/DTM tidak bisa dibaca, tinggi pakai nilai default:', err)
    return null
  }
}

function pointInRing(x, y, ring) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

// titik di dalam poligon?
function geometryContains(geometry, x, y) {
  const polys =
    geometry.type === 'Polygon' ? [geometry.coordinates]
      : geometry.type === 'MultiPolygon' ? geometry.coordinates
        : []
  return polys.some((rings) => pointInRing(x, y, rings[0]))
}

async function valuesInside(r, outerRings) {
  const pts = outerRings.flat()
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  const minx = Math.min(...xs), maxx = Math.max(...xs)
  const miny = Math.min(...ys), maxy = Math.max(...ys)

  const px0 = Math.max(0, Math.floor((minx - r.ox) / r.rx))
  const px1 = Math.min(r.w, Math.ceil((maxx - r.ox) / r.rx))
  const py0 = Math.max(0, Math.floor((maxy - r.oy) / r.ry))
  const py1 = Math.min(r.h, Math.ceil((miny - r.oy) / r.ry))
  if (px1 <= px0 || py1 <= py0) return []

  const [band] = await r.image.readRasters({ window: [px0, py0, px1, py1], samples: [0] })
  const width = px1 - px0
  const out = []
  for (let i = 0; i < band.length; i++) {
    const v = band[i]
    if (!Number.isFinite(v) || v === r.nodata || v < -1000) continue
    const x = r.ox + (px0 + (i % width) + 0.5) * r.rx
    const y = r.oy + (py0 + Math.floor(i / width) + 0.5) * r.ry
    if (outerRings.some((ring) => pointInRing(x, y, ring))) out.push(v)
  }
  return out
}

const percentile = (arr, p) => {
  const s = [...arr].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))]
}

async function heightFromRasters(rasters, geometry) {
  const polys =
    geometry.type === 'Polygon' ? [geometry.coordinates]
      : geometry.type === 'MultiPolygon' ? geometry.coordinates
        : []
  const outer = polys.map((rings) => rings[0])
  if (!outer.length) return null
  try {
    const [dsmVals, dtmVals] = await Promise.all([
      valuesInside(rasters.dsm, outer),
      valuesInside(rasters.dtm, outer)
    ])
    if (!dsmVals.length || !dtmVals.length) return null
    const roof = percentile(dsmVals, 0.9)
    const ground = percentile(dtmVals, 0.5)
    const height = roof - ground
    return height > 1 ? { height, ground } : null
  } catch (err) {
    console.warn('Gagal menghitung tinggi:', err)
    return null
  }
}

// ===================================
// MUAT BANGUNAN
// ===================================
async function loadBuildings() {
  k('shown').textContent = 'Memuat data bangunan...'
  try {
    const res = await fetch(GEOJSON_URL)
    const geojson = await res.json()
    const rasters = await openRasters()

    // titik masjid (UTM)
    const [masjidX, masjidY] = proj4('EPSG:4326', SOURCE_CRS, [MASJID.hideLon, MASJID.hideLat])

    for (let i = 0; i < geojson.features.length; i++) {
      const f = geojson.features[i]
      f.properties = f.properties || {}
      f.properties.__area = polygonArea(f.geometry)
      f.properties.__index = i + 1
      if (MASJID.hideOldBuilding && geometryContains(f.geometry, masjidX, masjidY)) {
        f.properties.__masjid = true
      }
      const calc = rasters ? await heightFromRasters(rasters, f.geometry) : null
      if (calc) {
        f.properties.__calc_height = calc.height
        f.properties.__ground = calc.ground
      }
      f.geometry.coordinates = convert(f.geometry.coordinates)
    }
    delete geojson.crs

    dataSource = await Cesium.GeoJsonDataSource.load(geojson)
    viewer.dataSources.add(dataSource)

    const entities = dataSource.entities.values.filter((e) => e.polygon)

    records = entities.map((e) => {
      const raw = {}
      e.properties.propertyNames.forEach((key) => {
        raw[key] = e.properties[key].getValue()
      })

      const heightKey = findKey(raw, /tinggi|height|elev|ketinggian/i)
      const floorKey = findKey(raw, /lantai|level|floor/i)
      const nameKey = findKey(raw, /^(nama|name|label)/i) || findKey(raw, /^(bangunan|fungsi|jenis)/i)
      const typeKey = findKey(raw, /^(fungsi|jenis|tipe|type|kategori|category)/i)
      const noteKey = findKey(raw, /deskripsi|keterangan|description|catatan|remark/i)

      let height = DEFAULT_HEIGHT
      let source = 'Nilai default'
      if (raw.__calc_height > 0) {
        height = raw.__calc_height
        source = 'DSM - DTM'
      } else if (heightKey && Number(raw[heightKey]) > 0) {
        height = Number(raw[heightKey])
        source = 'Atribut data'
      } else if (floorKey && Number(raw[floorKey]) > 0) {
        height = Number(raw[floorKey]) * METER_PER_FLOOR
        source = 'Atribut lantai'
      }

      const shown = {}
      Object.entries(raw).forEach(([key, v]) => {
        if (key.startsWith('__') || v === null || v === '') return
        shown[key] = v
      })

      const d = {
        index: raw.__index,
        name: nameKey && raw[nameKey] ? String(raw[nameKey]) : `Bangunan ${raw.__index}`,
        type: typeKey && raw[typeKey] ? String(raw[typeKey]) : '',
        note: noteKey && raw[noteKey] ? String(raw[noteKey]) : '',
        height,
        source,
        ground: raw.__ground,
        area: raw.__area,
        props: shown
      }

      const rec = {
        entity: e,
        d,
        cat: categoryOf(height),
        search: `${d.name} ${d.index} ${Object.values(shown).join(' ')}`.toLowerCase(),
        rankH: 0,
        rankA: 0
      }
      e.__rec = rec

      e.polygon.height = 0
      e.polygon.extrudedHeight = height
      e.polygon.outline = true
      e.polygon.outlineColor = COLOR.edge
      paint(e)

      if (raw.__masjid) masjidOldBuildings.push(e)
      return rec
    })

    // sembunyikan bangunan lama masjid
    syncMasjidBuilding()
    if (MASJID.hideOldBuilding) {
      console.log(
        masjidOldBuildings.length
          ? `Masjid: ${masjidOldBuildings.length} bangunan lama di titik masjid disembunyikan`
          : 'Masjid: titik masjid tidak berada di dalam poligon bangunan mana pun, tidak ada yang disembunyikan'
      )
    }

    // masjid jadi bangunan ke-21
    addMasjidRecord()

    // peringkat
    ;[...records].sort((a, b) => b.d.height - a.d.height).forEach((r, i) => { r.rankH = i + 1 })
    ;[...records].sort((a, b) => b.d.area - a.d.area).forEach((r, i) => { r.rankA = i + 1 })

    renderSummary()
    renderChips()
    renderList()

    // batas bangunan untuk tombol zoom
    const pts = []
    entities.forEach((e) => {
      const h = e.polygon.hierarchy && e.polygon.hierarchy.getValue(Cesium.JulianDate.now())
      if (h && h.positions) for (const p of h.positions) pts.push(p)
    })
    if (pts.length) {
      buildingSphere = Cesium.BoundingSphere.fromPoints(pts)
      ;['area', 'buildings', 'reset'].forEach((kind) => setNavEnabled(kind, true))
    }

    await viewer.zoomTo(
      dataSource,
      new Cesium.HeadingPitchRange(0, Cesium.Math.toRadians(-35), 0)
    )
  } catch (error) {
    k('shown').textContent = 'Gagal memuat data bangunan'
    console.error('Gagal memuat bangunan:', error)
  }
}

// ===================================
// HOVER DAN KLIK
// ===================================
const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas)

const pickBuilding = (pos) => {
  const picked = viewer.scene.pick(pos)
  const entity = Cesium.defined(picked) ? picked.id : null
  return entity && entity.__rec ? entity : null
}

handler.setInputAction((move) => {
  const entity = pickBuilding(move.endPosition)
  if (entity === hovered) return
  const prev = hovered
  hovered = entity
  if (prev) paint(prev)
  if (entity) paint(entity)
  viewer.scene.canvas.style.cursor = entity ? 'pointer' : 'default'
}, Cesium.ScreenSpaceEventType.MOUSE_MOVE)

handler.setInputAction((click) => {
  const entity = pickBuilding(click.position)
  if (!entity) {
    if (selectedRec) selectRecord(null)
    return
  }
  dash.classList.remove('is-collapsed')
  selectRecord(entity.__rec)
}, Cesium.ScreenSpaceEventType.LEFT_CLICK)

// ===================================
// TAB LAYER
// ===================================
function addLayerToggle(label, onChange, checked = true, disabled = false) {
  const row = el('label', 'toggle')
  const text = el('span', '', label)
  const input = el('input')
  input.type = 'checkbox'
  input.checked = checked
  input.disabled = disabled
  input.addEventListener('change', () => onChange(input.checked))
  row.append(text, input)
  k('toggles').appendChild(row)
  return { input, text }
}

addLayerToggle('Bangunan 3D', (on) => {
  if (dataSource) dataSource.show = on
})

// mode warna
k('seg').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-mode]')
  if (!b) return
  colorMode = b.dataset.mode
  k('seg').querySelectorAll('button').forEach((x) => x.classList.toggle('is-on', x === b))
  repaintAll()
  renderLegend()
})

function renderLegend() {
  const wrap = k('legend')
  wrap.replaceChildren()
  if (colorMode !== 'tinggi') {
    const row = el('div')
    const sw = el('i')
    sw.style.background = COLOR.base.toCssColorString()
    row.append(sw, el('span', '', 'Semua bangunan'))
    wrap.appendChild(row)
    return
  }
  CATEGORIES.forEach((c) => {
    const row = el('div')
    const sw = el('i')
    sw.style.background = c.color
    row.append(sw, el('span', '', `${c.label} (${c.range})`))
    wrap.appendChild(row)
  })
}
renderLegend()

// ---- raster DTM / DSM ----
const RAMP = [[16, 40, 34], [143, 227, 200], [255, 246, 249]]

function rampColor(t) {
  const x = Math.min(1, Math.max(0, t)) * (RAMP.length - 1)
  const i = Math.min(RAMP.length - 2, Math.floor(x))
  const f = x - i
  return RAMP[i].map((c, idx) => Math.round(c + (RAMP[i + 1][idx] - c) * f))
}

async function buildRasterLayer(url) {
  const r = await openRaster(url)
  const scale = Math.min(1, 1024 / Math.max(r.w, r.h))
  const w = Math.max(1, Math.round(r.w * scale))
  const h = Math.max(1, Math.round(r.h * scale))
  const [band] = await r.image.readRasters({
    width: w, height: h, samples: [0], resampleMethod: 'bilinear'
  })

  const isValid = (v) => Number.isFinite(v) && v !== r.nodata && v > -1000
  const valid = []
  for (let i = 0; i < band.length; i++) if (isValid(band[i])) valid.push(band[i])
  if (!valid.length) throw new Error('Raster kosong / semua nodata')
  const lo = percentile(valid, 0.02)
  const hi = percentile(valid, 0.98)

  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  const img = ctx.createImageData(w, h)
  for (let i = 0; i < band.length; i++) {
    const v = band[i]
    if (!isValid(v)) continue
    const [R, G, B] = rampColor((v - lo) / (hi - lo || 1))
    img.data[i * 4] = R
    img.data[i * 4 + 1] = G
    img.data[i * 4 + 2] = B
    img.data[i * 4 + 3] = 255
  }
  ctx.putImageData(img, 0, 0)

  const corners = [
    [r.ox, r.oy],
    [r.ox + r.w * r.rx, r.oy],
    [r.ox, r.oy + r.h * r.ry],
    [r.ox + r.w * r.rx, r.oy + r.h * r.ry]
  ].map((c) => proj4(SOURCE_CRS, 'EPSG:4326', c))
  const lons = corners.map((c) => c[0])
  const lats = corners.map((c) => c[1])
  const rectangle = Cesium.Rectangle.fromDegrees(
    Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)
  )

  const provider = await Cesium.SingleTileImageryProvider.fromUrl(
    canvas.toDataURL('image/png'),
    { rectangle }
  )
  return { provider, lo, hi }
}

function addRasterToggle(label, url) {
  let layer = null
  let busy = false
  const { input, text } = addLayerToggle(label, async (on) => {
    if (layer) {
      layer.show = on
      return
    }
    if (!on || busy) return
    busy = true
    text.textContent = `${label} (memuat...)`
    try {
      const { provider, lo, hi } = await buildRasterLayer(url)
      layer = viewer.imageryLayers.addImageryProvider(provider)
      layer.alpha = 0.8
      text.textContent = `${label} (${lo.toFixed(0)} sampai ${hi.toFixed(0)} m)`
    } catch (err) {
      console.error(`Gagal memuat ${label}:`, err)
      text.textContent = `${label} (gagal: ${String(err.message || err).slice(0, 60)})`
      input.checked = false
    }
    busy = false
  }, false)
}

addRasterToggle('DTM (tanah)', DTM_URL)
addRasterToggle('DSM (permukaan)', DSM_URL)

// ===================================
// ORTHOPHOTO
// ===================================
async function probeTile(scheme, rectangle) {
  const exts = ['png', 'jpg', 'jpeg', 'webp']
  let tried = 0

  const tryTile = async (level, x, yXyz) => {
    for (const tms of [false, true]) {
      const y = tms ? (2 ** level - 1) - yXyz : yXyz
      for (const ext of exts) {
        const url = `${ORTHO_BASE}/${level}/${x}/${y}.${ext}`
        tried++
        if (tried <= 3) console.log('Ortho: mencoba', url)
        try {
          const res = await fetch(url, { cache: 'no-store' })
          const type = res.headers.get('content-type') || ''
          if (res.ok && type.startsWith('image/')) return { ext, url, tms }
        } catch (_) { /* lanjut */ }
      }
    }
    return null
  }

  for (let level = ORTHO_MIN_LEVEL; level <= ORTHO_MAX_LEVEL; level++) {
    const sw = scheme.positionToTileXY(Cesium.Rectangle.southwest(rectangle), level)
    const ne = scheme.positionToTileXY(Cesium.Rectangle.northeast(rectangle), level)
    if (!sw || !ne) continue
    const x0 = Math.min(sw.x, ne.x), x1 = Math.max(sw.x, ne.x)
    const y0 = Math.min(sw.y, ne.y), y1 = Math.max(sw.y, ne.y)
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 400) break

    const tiles = []
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) tiles.push([x, y])

    for (let i = 0; i < tiles.length; i += 25) {
      const hits = await Promise.all(tiles.slice(i, i + 25).map(([x, y]) => tryTile(level, x, y)))
      const hit = hits.find(Boolean)
      if (hit) return hit
    }
  }
  console.warn(`Ortho: ${tried} URL dicoba, tidak ada yang berupa gambar.`)
  return null
}

async function loadOrtho() {
  try {
    const r = await openRaster(DSM_URL)
    const corners = [
      [r.ox, r.oy],
      [r.ox + r.w * r.rx, r.oy],
      [r.ox, r.oy + r.h * r.ry],
      [r.ox + r.w * r.rx, r.oy + r.h * r.ry]
    ].map((c) => proj4(SOURCE_CRS, 'EPSG:4326', c))
    const lons = corners.map((c) => c[0])
    const lats = corners.map((c) => c[1])
    const rectangle = Cesium.Rectangle.fromDegrees(
      Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)
    )

    const scheme = new Cesium.WebMercatorTilingScheme()
    const found = await probeTile(scheme, rectangle)
    if (!found) {
      console.error('Ortho: tidak ada tile gambar yang ditemukan di', ORTHO_BASE)
      addLayerToggle('Orthophoto (tile tidak ditemukan)', () => {}, false, true)
      return
    }
    console.log('Ortho: tile contoh ditemukan ->', found.url, found.tms ? '(TMS)' : '(XYZ)')

    const provider = new Cesium.UrlTemplateImageryProvider({
      url: `${ORTHO_BASE}/{z}/{x}/${found.tms ? '{reverseY}' : '{y}'}.${found.ext}`,
      tilingScheme: scheme,
      rectangle,
      maximumLevel: ORTHO_MAX_LEVEL,
      credit: 'Orthophoto IKN'
    })
    provider.errorEvent.addEventListener((e) => { e.retry = false })

    const layer = viewer.imageryLayers.addImageryProvider(provider)
    viewer.imageryLayers.raiseToTop(layer)
    addLayerToggle('Orthophoto', (on) => { layer.show = on })
    areaRect = rectangle
    setNavEnabled('ortho', true)
  } catch (error) {
    addLayerToggle('Orthophoto (gagal dimuat)', () => {}, false, true)
    console.error('Gagal memuat ortho:', error)
  }
}

// ===================================
// MODEL 3D MASJID
// ===================================
// bangunan lama disembunyikan selama model menyala
function syncMasjidBuilding() {
  masjidOldBuildings.forEach((e) => { e.show = !masjidModelOn })
}

// masjid sebagai satu baris data, sama seperti bangunan lain
function addMasjidRecord() {
  if (!masjidEntity) return
  const info = MASJID_INFO
  const d = {
    index: records.length + 1,
    name: info.name,
    type: info.type,
    note: '',
    height: info.height,
    floors: info.floors,
    source: info.source,
    ground: undefined,
    area: info.area,
    props: info.props,
    paras: info.paras
  }
  const rec = {
    entity: masjidEntity,
    d,
    cat: categoryOf(d.height),
    search: `${d.name} ${d.index} ${d.type} ${Object.values(info.props).join(' ')}`.toLowerCase(),
    rankH: 0,
    rankA: 0
  }
  masjidEntity.__rec = rec
  records.push(rec)
}

function flyToMasjid() {
  const center = Cesium.Cartesian3.fromDegrees(MASJID.lon, MASJID.lat, 0)
  viewer.camera.flyToBoundingSphere(new Cesium.BoundingSphere(center, 120), {
    duration: 1.2,
    offset: new Cesium.HeadingPitchRange(viewer.camera.heading, Cesium.Math.toRadians(-35), 450)
  })
}

function addMasjidModel() {
  if (!MASJID.lon && !MASJID.lat) return   // lewati kalau kosong

  const position = Cesium.Cartesian3.fromDegrees(MASJID.lon, MASJID.lat, MASJID.height)
  const masjid = viewer.entities.add({
    name: 'Masjid Negara IKN (model 3D)',
    position,
    orientation: Cesium.Transforms.headingPitchRollQuaternion(
      position,
      new Cesium.HeadingPitchRoll(Cesium.Math.toRadians(MASJID.heading), 0, 0)
    ),
    model: { uri: '/models/masjid_ikn_v3.glb', scale: MASJID.scale }
  })
  masjidModelOn = true
  masjidEntity = masjid

  addLayerToggle('Model Masjid IKN', (on) => {
    masjid.show = on
    masjidModelOn = on
    syncMasjidBuilding()
  })

  if (MASJID.edit) enableMasjidEditor(masjid)
}

// ---- MODE GESER ----
// panah geser, Q/E putar, Z/X skala, R/F tinggi, G terbang. Shift besar, Alt halus
function enableMasjidEditor(masjid) {
  const box = el('div')
  box.style.cssText =
    'position:fixed;left:12px;bottom:12px;z-index:9999;max-width:min(560px,92vw);padding:10px 12px;' +
    'border-radius:10px;background:rgba(20,20,28,.88);color:#fff;border:1px solid #ffb3d1;' +
    'font:12px/1.5 ui-monospace,Consolas,monospace;white-space:pre-wrap;user-select:text;'
  document.body.appendChild(box)

  const render = () => {
    box.textContent =
      'MODE GESER MASJID (salin baris ini ke main.js kalau sudah pas)\n' +
      `lon: ${MASJID.lon.toFixed(6)}, lat: ${MASJID.lat.toFixed(6)}, height: ${MASJID.height}, ` +
      `heading: ${Math.round(MASJID.heading) % 360}, scale: ${MASJID.scale.toFixed(2)}\n` +
      'Panah geser | Q/E putar | Z/X kecil/besar | R/F naik/turun | G terbang ke masjid\n' +
      'Shift = besar, Alt = halus'
  }

  const apply = () => {
    const pos = Cesium.Cartesian3.fromDegrees(MASJID.lon, MASJID.lat, MASJID.height)
    masjid.position = pos
    masjid.orientation = Cesium.Transforms.headingPitchRollQuaternion(
      pos,
      new Cesium.HeadingPitchRoll(Cesium.Math.toRadians(MASJID.heading), 0, 0)
    )
    masjid.model.scale = MASJID.scale
    render()
  }

  const flyHere = () => {
    const center = Cesium.Cartesian3.fromDegrees(MASJID.lon, MASJID.lat, 0)
    viewer.camera.flyToBoundingSphere(new Cesium.BoundingSphere(center, 120), {
      duration: 1.5,
      offset: new Cesium.HeadingPitchRange(0, Cesium.Math.toRadians(-75), 450)
    })
  }

  window.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || ''
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return

    const step = e.shiftKey ? 10 : e.altKey ? 0.5 : 2          // meter
    const turn = e.shiftKey ? 10 : e.altKey ? 0.5 : 2          // derajat
    const grow = e.shiftKey ? 1.2 : e.altKey ? 1.01 : 1.05     // pengali skala
    const mLat = step / 110574
    const mLon = step / (111320 * Math.cos(Cesium.Math.toRadians(MASJID.lat)))

    switch (e.key.toLowerCase()) {
      case 'arrowup': MASJID.lat += mLat; break
      case 'arrowdown': MASJID.lat -= mLat; break
      case 'arrowright': MASJID.lon += mLon; break
      case 'arrowleft': MASJID.lon -= mLon; break
      case 'q': MASJID.heading = (MASJID.heading - turn + 360) % 360; break
      case 'e': MASJID.heading = (MASJID.heading + turn) % 360; break
      case 'z': MASJID.scale /= grow; break
      case 'x': MASJID.scale *= grow; break
      case 'r': MASJID.height += step; break
      case 'f': MASJID.height -= step; break
      case 'g': flyHere(); return
      default: return
    }
    e.preventDefault()
    apply()
  })

  render()
}

addMasjidModel()
loadOrtho()
loadBuildings()
