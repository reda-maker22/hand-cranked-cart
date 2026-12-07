import { useEffect, useMemo, useRef, useState } from 'react'
import MAPS from './feamaps.json'
import { FEA, YIELD, FEA_PERSON } from './kin'
import { useUI } from './store'

const KINDS = [
  { id: 'frame', name: 'Frame von Mises', unit: 'MPa', yieldV: YIELD.frame, mat: 'AISI 1020', key: 'frame', dp: 1 },
  { id: 'deck', name: 'Deck bending', unit: 'MPa', yieldV: YIELD.deck, mat: '6061-T6', key: 'deck', dp: 1 },
  { id: 'defl', name: 'Deck deflection', unit: 'mm', yieldV: null, mat: '', key: 'defl', dp: 2 },
]
const CASES = [100, 200, 300]
const fmtN = (v, d) => (v < 0 ? '−' : '') + Math.abs(v).toFixed(d)

// load a band-index map (pixel R = band + 1) into ImageData for fast look-ups
const cache = {}
function useMap(src) {
  const [img, set] = useState(cache[src] || null)
  useEffect(() => {
    if (cache[src]) { set(cache[src]); return }
    const im = new Image()
    im.onload = () => {
      const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0)
      cache[src] = x.getImageData(0, 0, c.width, c.height); set(cache[src])
    }
    im.src = src
  }, [src])
  return img
}

function readAt(data, cal, px, py) {
  if (!data) return null
  const [L, R, T, B] = cal.ax
  if (px < L || px > R || py < T || py > B) return null
  const X = cal.x[0] * px + cal.x[1], Z = cal.z[0] * py + cal.z[1]
  for (let r = 0; r <= 4; r++) {           // nearest classified pixel within 4 px (contour edges are unclassified)
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
      const x = Math.round(px + dx), y = Math.round(py + dy)
      if (x < 0 || y < 0 || x >= data.width || y >= data.height) continue
      const i = (y * data.width + x) * 4
      if (data.data[i + 3] > 0) return { X, Z, band: cal.bands[data.data[i] - 1] }
    }
  }
  return { X, Z, band: null }
}

function Chart({ kind, cur, onPick }) {
  const k = KINDS.find(q => q.id === kind)
  const vals = CASES.map(c => FEA[c][k.key])
  const W = 300, H = 150, l = 40, r = 16, t = 22, b = 30
  const top = Math.max(...vals) * 1.2
  const X = c => l + (c - 100) / 200 * (W - l - r), Y = v => H - b - v / top * (H - t - b)
  const ticks = [0, top / 2, top].map(v => +v.toPrecision(2))
  return (
    <figure className="mini">
      <figcaption>{k.name} peak, {k.unit}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${k.name} peak versus cargo`}>
        {ticks.map(v => <g key={v}><line x1={l} x2={W - r} y1={Y(v)} y2={Y(v)} className="gr" /><text x={l - 6} y={Y(v) + 4} textAnchor="end" className="tk">{v}</text></g>)}
        {CASES.map(c => <text key={c} x={X(c)} y={H - 8} textAnchor="middle" className="tk">{c} kg</text>)}
        <polyline points={CASES.map((c, i) => `${X(c)},${Y(vals[i])}`).join(' ')} className="ln" />
        {CASES.map((c, i) => (
          <g key={c} className={'pt ' + (c === cur ? 'on' : '')} onClick={() => onPick(c)} tabIndex={0} role="button" aria-label={`${c} kg: ${vals[i]} ${k.unit}`} onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && onPick(c)}>
            <circle cx={X(c)} cy={Y(vals[i])} r={14} className="hit" />
            <circle cx={X(c)} cy={Y(vals[i])} r={c === cur ? 6.5 : 4.5} />
            <text x={X(c)} y={Y(vals[i]) - 11} textAnchor="middle" className="vl">{vals[i]}</text>
          </g>
        ))}
      </svg>
    </figure>
  )
}

export default function Structure() {
  const storeCargo = useUI(s => s.cargo), set = useUI(s => s.set)
  const [cs, setCs] = useState(FEA[storeCargo] ? storeCargo : 300)
  const [kind, setKind] = useState('frame')
  const [cmp, setCmp] = useState(0)          // 0 = off, else comparison case
  const [split, setSplit] = useState(50)
  const [zoom, setZoom] = useState(1)
  const [probe, setProbe] = useState(null)
  const [pin, setPin] = useState(null)
  const wrap = useRef()
  useEffect(() => { if (FEA[storeCargo]) setCs(storeCargo) }, [storeCargo])
  useEffect(() => { setPin(null); set({ probe: null }) }, [kind, cs, set])
  const pick = c => { setCs(c); set({ cargo: c }); if (cmp === c) setCmp(0) }
  const k = KINDS.find(q => q.id === kind)
  const key = `${cs}_${kind}`, cal = MAPS[key]
  const data = useMap(`img/fea_${key}_idx.png`)
  const cmpKey = cmp ? `${cmp}_${kind}` : null
  const cmpData = useMap(`img/fea_${cmpKey || key}_idx.png`)
  const f = FEA[cs]

  const locate = e => {
    const im = wrap.current?.querySelector('img.base'); if (!im) return null
    const r = im.getBoundingClientRect()
    const px = (e.clientX - r.left) / r.width * cal.w, py = (e.clientY - r.top) / r.height * cal.h
    const useCmp = cmp && ((e.clientX - r.left) / r.width * 100 > split)
    const res = readAt(useCmp ? cmpData : data, useCmp ? MAPS[cmpKey] : cal, px, py)
    return res && { ...res, fx: (e.clientX - r.left) / r.width, fy: (e.clientY - r.top) / r.height, cs: useCmp ? cmp : cs }
  }
  const onMove = e => setProbe(locate(e))
  const onClick = e => {
    const p = locate(e); if (!p) return
    setPin(p)
    set({ probe: { X: p.X, Z: p.Z, kind, text: p.band ? `${fmtN(p.band[0], k.dp)}–${fmtN(p.band[1], k.dp)} ${k.unit}` : 'outside the result' } })
  }
  const show3D = () => {
    set({ mode: 'structural', cargo: cs, cam: 'top', camNonce: useUI.getState().camNonce + 1 })
    document.getElementById('simulator')?.scrollIntoView({ behavior: 'smooth' })
  }
  const P = probe || pin
  const pct = v => (k.yieldV ? (v / k.yieldV * 100) : null)

  return (
    <section className="band" id="structure">
      <div className="hdr">
        <h2>Peak stresses stay near 13% of yield even with 300 kg of cargo</h2>
        <p>Your static FEA: cargo plus a {FEA_PERSON} kg person. Hover a plot to read the value at any point, click to pin it on the 3D cart, or compare two load cases with the slider.</p>
      </div>
      <div className="sctl">
        <div className="grp seg" role="group" aria-label="Load case"><span className="lab">Load case</span>
          {CASES.map(c => <button key={c} className={'b s ' + (cs === c ? 'on' : '')} onClick={() => pick(c)}>{c} kg</button>)}</div>
        <div className="grp seg" role="group" aria-label="Result"><span className="lab">Result</span>
          {KINDS.map(q => <button key={q.id} className={'b s ' + (kind === q.id ? 'on' : '')} onClick={() => setKind(q.id)}>{q.name}</button>)}</div>
        <div className="grp seg" role="group" aria-label="Compare"><span className="lab">Compare with</span>
          <button className={'b s ' + (!cmp ? 'on' : '')} onClick={() => setCmp(0)}>Off</button>
          {CASES.filter(c => c !== cs).map(c => <button key={c} className={'b s ' + (cmp === c ? 'on' : '')} onClick={() => setCmp(c)}>{c} kg</button>)}</div>
        <div className="grp"><button className="b s" onClick={() => setZoom(z => z === 1 ? 2 : 1)}>{zoom === 1 ? 'Zoom 2×' : 'Fit'}</button></div>
      </div>
      <div className="sgrid">
        <div className="viewer">
          <div className="vscroll">
            <div className="vimg" ref={wrap} style={{ width: zoom * 100 + '%' }} onPointerMove={onMove} onPointerLeave={() => setProbe(null)} onClick={onClick}>
              <img className="base" src={`img/fea_${key}.webp`} alt={`${k.name}, ${cs} kg cargo`} draggable={false} />
              {cmp > 0 && <img className="over" src={`img/fea_${cmpKey}.webp`} alt={`${k.name}, ${cmp} kg cargo`} draggable={false} style={{ clipPath: `inset(0 0 0 ${split}%)` }} />}
              {cmp > 0 && <div className="split" style={{ left: split + '%' }}><span>{cs} kg</span><span>{cmp} kg</span></div>}
              {P && <div className="xh" style={{ left: P.fx * 100 + '%', top: P.fy * 100 + '%' }} />}
              {pin && <div className="pinmk" style={{ left: pin.fx * 100 + '%', top: pin.fy * 100 + '%' }} />}
            </div>
          </div>
          {cmp > 0 && <label className="range"><span>{cs} kg</span><input type="range" id="split" min="0" max="100" value={split} onChange={e => setSplit(+e.target.value)} aria-label="Comparison divider" /><span>{cmp} kg</span></label>}
          {cmp > 0 && kind === 'defl' && <p className="warn">Each deflection plot has its own colour scale; compare the read-out values, not the colours.</p>}
        </div>
        <aside className="sside">
          <div className="probe" aria-live="polite">
            <b>{probe ? 'Under the cursor' : pin ? 'Pinned point' : 'Point read-out'}</b>
            {P ? <>
              <dl>
                <div><dt>Position X, Z</dt><dd>{fmtN(P.X, 0)}, {fmtN(P.Z, 0)} mm</dd></div>
                <div><dt>{k.name}, {P.cs} kg</dt><dd>{P.band ? `${fmtN(P.band[0], k.dp)}–${fmtN(P.band[1], k.dp)} ${k.unit}` : '—'}</dd></div>
                {P.band && k.yieldV && <div><dt>Share of yield</dt><dd>{pct(P.band[0]).toFixed(1)}–{pct(P.band[1]).toFixed(1)}%</dd></div>}
              </dl>
              <small>Read from your plot's colour scale; precision is one colour band. X is rear (−) to lever end (+), Z across the cart.</small>
            </> : <p>Move over the plot to read a value. Click to pin a point.</p>}
            {pin && <button className="b s" onClick={show3D}>Show pinned point in 3D</button>}
          </div>
          <div className="util">
            <b>{cs} kg case, peak values</b>
            {KINDS.map(q => {
              const v = f[q.key], p = q.yieldV ? v / q.yieldV * 100 : null
              return (
                <button key={q.id} className={'urow ' + (kind === q.id ? 'on' : '')} onClick={() => setKind(q.id)}>
                  <span className="un">{q.name}</span><span className="uv">{v} {q.unit}</span>
                  {p != null ? <>
                    <span className="ubar"><i style={{ width: p + '%' }} /></span>
                    <span className="us">{p.toFixed(1)}% of {q.mat} yield ({q.yieldV} MPa) · FoS {(q.yieldV / v).toFixed(1)}</span>
                  </> : <span className="us">No allowable deflection was given, so no ratio is shown.</span>}
                </button>
              )
            })}
            <button className="b s go" onClick={show3D}>Show {cs} kg on the 3D cart</button>
          </div>
        </aside>
      </div>
      <div className="minis">
        {KINDS.map(q => <Chart key={q.id} kind={q.id} cur={cs} onPick={pick} />)}
      </div>
      <p className="srcnote">Lines join your three analysed cases only; nothing is extrapolated. Click a point to switch the load case.</p>
    </section>
  )
}
