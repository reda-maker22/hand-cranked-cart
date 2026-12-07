import { useEffect, useMemo, useRef, useState } from 'react'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import Sim from './Sim'
import Structure from './Structure'
import { sim, resetSim, useUI, RATES } from './store'
import { K, solve, TEAM, FEA, FEA_PERSON, R } from './kin'

const MODES = [
  ['realistic', 'Realistic product', 'CAD material appearances: AISI 1020 frame, 6061-T6 deck and handle, plywood seat lid, rubber wheels.'],
  ['mechanical', 'Mechanical animation', 'Colour-coded: navy drive train, light-blue crank discs, slate idler wheels, grey stationary structure.'],
  ['transparent', 'Transparent assembly', 'Stationary parts faded so every moving part stays visible.'],
  ['exploded', 'Exploded view', 'Components pulled apart along their assembly directions; the linkage keeps running.'],
  ['wireframe', 'Wireframe', 'The CAD display tessellation as exported from SOLIDWORKS.'],
  ['power', 'Power transmission', 'Teal path: lever pivot → rod pin → crank pin → front axle, recomputed every frame.'],
  ['braking', 'Braking mechanism', 'Pedal lever pivots on the M10 bolt; the shoe meets the front-wheel tread after about 18°.'],
  ['handle', 'Handle adjustment', 'Purple inner tube slides in the lower lever; faded copies mark the ±50 mm index limits.'],
  ['structural', 'Structural analysis', 'Peak locations and values from your static FEA for the selected cargo. No contours are invented.'],
]
const CAMS = [['follow', 'Follow'], ['orbit', 'Orbit'], ['side', 'Side'], ['front', 'Front'], ['rear', 'Rear'], ['top', 'Top'], ['mech', 'Mechanism'], ['rider', 'Rider']]
const fmt = (v, d = 2) => (v < 0 ? '−' : '') + Math.abs(v).toFixed(d)

function useCart() {
  const set = useUI(s => s.set)
  const [gltf, setG] = useState(null)
  useEffect(() => {
    let dead = false
    ;(async () => {
      try {
        // glTF 2.0 JSON with the geometry buffer embedded (base64); rebuilt as GLB in memory, no further requests
        const res = await fetch('assets/cart.gltf.json')
        if (!res.ok) throw new Error('HTTP ' + res.status)
        const total = +res.headers.get('Content-Length') || 5911500
        const rd = res.body.getReader(), chunks = []; let got = 0
        for (;;) { const { done, value } = await rd.read(); if (done) break; chunks.push(value); got += value.length; set({ progress: got / total, bytes: got }) }
        const raw = new Uint8Array(got); let o = 0; for (const c of chunks) { raw.set(c, o); o += c.length }
        const gl = JSON.parse(new TextDecoder().decode(raw))
        const b64 = gl.buffers[0].uri.split(',')[1]; delete gl.buffers[0].uri
        const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
        const jsonB = new TextEncoder().encode(JSON.stringify(gl)), jl = (jsonB.length + 3) & ~3, bl = (bin.length + 3) & ~3
        const glb = new Uint8Array(12 + 8 + jl + 8 + bl), dv = new DataView(glb.buffer)
        dv.setUint32(0, 0x46546C67, true); dv.setUint32(4, 2, true); dv.setUint32(8, glb.length, true)
        dv.setUint32(12, jl, true); dv.setUint32(16, 0x4E4F534A, true); glb.fill(0x20, 20, 20 + jl); glb.set(jsonB, 20)
        dv.setUint32(20 + jl, bl, true); dv.setUint32(24 + jl, 0x004E4942, true); glb.set(bin, 28 + jl)
        new GLTFLoader().parse(glb.buffer, '', g => { if (!dead) { setG(g.scene); set({ loaded: true }) } }, e => set({ error: String(e?.message || e) }))
      } catch (e) { set({ error: String(e.message || e) }) }
    })()
    return () => { dead = true }
  }, [set])
  return gltf
}

// commands shared by buttons and keys
const cmd = {
  fwd() { if (sim.brakeCmd) return; sim.dir = 1; useUI.setState({ dir: 1 }) },
  rev() { if (sim.brakeCmd) return; sim.dir = -1; useUI.setState({ dir: -1 }) },
  stop() { sim.dir = 0; useUI.setState({ dir: 0 }) },
  brake(on) { sim.brakeCmd = on; if (on) sim.dir = 0; useUI.setState({ brakeCmd: on, dir: sim.dir }) },
  faster() { sim.rateIdx = Math.min(RATES.length - 1, sim.rateIdx + 1); useUI.setState({ rateIdx: sim.rateIdx }) },
  slower() { sim.rateIdx = Math.max(0, sim.rateIdx - 1); useUI.setState({ rateIdx: sim.rateIdx }) },
  handle(d) { const i = Math.max(-2, Math.min(2, useUI.getState().handleIdx + d)); sim.extCmd = i * K.handlePitch; useUI.setState({ handleIdx: i }) },
  pause() { sim.paused = !sim.paused; useUI.setState({ paused: sim.paused }) },
  reset() { resetSim(); useUI.setState(s => ({ dir: 0, brakeCmd: false, handleIdx: 0, paused: false, cam: 'follow', camNonce: s.camNonce + 1 })) },
}

function Telemetry() {
  const t = useUI(s => s.tel), cargo = useUI(s => s.cargo), rider = useUI(s => s.rider), hi = useUI(s => s.handleIdx)
  const f = FEA[cargo]
  const rows = [
    ['Distance', fmt(t.dist) + ' m'], ['Speed', fmt(t.speed) + ' m/s'], ['Wheel revolutions', fmt(t.revs)],
    ['Crank angle', t.crank.toFixed(0) + '°'], ['Lever angle', fmt(t.lever, 1) + '°'], ['Stroke rate', fmt(Math.abs(t.rate) * 60, 0) + ' /min'],
    ['Direction', t.dir], ['Brake', t.brake + (t.brakeDeg > 0.05 ? ` · ${t.brakeDeg.toFixed(1)}°` : '')],
    ['Handle', `${hi + 3} of 5 · ${hi === 0 ? '0' : (hi > 0 ? '+' : '−') + Math.abs(hi * 25)} mm`],
    ['Cargo', cargo ? cargo + ' kg' : 'none'], ['Rider', rider ? rider + ' kg (visual)' : 'hidden'],
  ]
  return (
    <div className="tel" aria-live="off">
      <div className="tel-h"><b>Live telemetry</b><span className={'dot ' + (t.paused ? 'p' : '')}>{t.paused ? 'Paused' : 'Running'}</span></div>
      <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <div className="fea">
        <b>Static FEA, {cargo ? cargo + ' kg cargo' : 'no cargo case'}</b>
        {f ? <dl>
          <div><dt>Frame σ<sub>vM</sub> max</dt><dd>{f.frame} MPa</dd></div>
          <div><dt>Deck bending max</dt><dd>{f.deck} MPa</dd></div>
          <div><dt>Deck deflection max</dt><dd>{f.defl} mm</dd></div>
        </dl> : <p>No analysis was run without cargo.</p>}
        <small>Every FEA case uses a {FEA_PERSON} kg person; the rider selector does not change these results.</small>
      </div>
    </div>
  )
}

function Dock() {
  const u = useUI()
  const brakeOn = u.brakeCmd
  return (
    <div className="dock">
      <div className="grp drive">
        <button className={'b fwd ' + (u.dir === 1 ? 'on' : '')} onClick={cmd.fwd} disabled={brakeOn} aria-pressed={u.dir === 1}>▲ Forward</button>
        <button className={'b ' + (u.dir === 0 && !brakeOn ? 'on' : '')} onClick={cmd.stop}>Stop</button>
        <button className={'b rev ' + (u.dir === -1 ? 'on' : '')} onClick={cmd.rev} disabled={brakeOn} aria-pressed={u.dir === -1}>▼ Reverse</button>
      </div>
      <div className="grp">
        <button className={'b brk ' + (brakeOn ? 'on' : '')} onClick={() => cmd.brake(true)} aria-pressed={brakeOn}>Apply brake</button>
        <button className="b" onClick={() => cmd.brake(false)} disabled={!brakeOn}>Release</button>
      </div>
      <div className="grp step">
        <span className="lab">Stroke rate</span>
        <button className="b sq" onClick={cmd.slower} aria-label="Decrease speed">−</button>
        <output>{(RATES[u.rateIdx] * 60).toFixed(0)}/min · {(RATES[u.rateIdx] * 2 * Math.PI * R).toFixed(2)} m/s</output>
        <button className="b sq" onClick={cmd.faster} aria-label="Increase speed">+</button>
      </div>
      <div className="grp step">
        <span className="lab">Handle</span>
        <button className="b sq" onClick={() => cmd.handle(-1)} aria-label="Lower handle">−</button>
        <output>{u.handleIdx === 0 ? '0' : (u.handleIdx > 0 ? '+' : '−') + Math.abs(u.handleIdx * 25)} mm</output>
        <button className="b sq" onClick={() => cmd.handle(1)} aria-label="Raise handle">+</button>
      </div>
      <div className="grp seg" role="group" aria-label="Cargo">
        <span className="lab">Cargo</span>
        {[0, 100, 200, 300].map(k => <button key={k} className={'b s ' + (u.cargo === k ? 'on' : '')} onClick={() => u.set({ cargo: k })}>{k ? k + ' kg' : 'None'}</button>)}
      </div>
      <div className="grp seg" role="group" aria-label="Rider">
        <span className="lab">Rider</span>
        {[0, 60, 80, 100].map(k => <button key={k} className={'b s ' + (u.rider === k ? 'on' : '')} onClick={() => u.set({ rider: k })}>{k ? k + ' kg' : 'Hide'}</button>)}
      </div>
      <div className="grp">
        <button className="b" onClick={cmd.pause}>{u.paused ? 'Resume' : 'Pause'}</button>
        <button className="b" onClick={cmd.reset}>Reset</button>
      </div>
    </div>
  )
}

function SimPanel() {
  const gltf = useCart()
  const u = useUI()
  const wrap = useRef()
  const mode = MODES.find(m => m[0] === u.mode)
  const toggleFull = async () => {
    const el = wrap.current
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else if (el.requestFullscreen) await el.requestFullscreen()
      else throw new Error('no fullscreen')
    } catch { u.set({ full: !u.full }) }
  }
  useEffect(() => {
    const onKey = e => {
      if (e.target.closest('input,textarea,select')) return
      const k = e.key
      const map = { ArrowUp: cmd.fwd, w: cmd.fwd, ArrowDown: cmd.rev, s: cmd.rev, x: cmd.stop, ' ': () => cmd.brake(!sim.brakeCmd), b: () => cmd.brake(!sim.brakeCmd), '+': cmd.faster, '=': cmd.faster, '-': cmd.slower, ']': () => cmd.handle(1), '[': () => cmd.handle(-1), p: cmd.pause, r: cmd.reset, f: toggleFull, h: () => u.set({ rider: useUI.getState().rider ? 0 : 80 }), c: () => { const i = CAMS.findIndex(c => c[0] === useUI.getState().cam); u.set({ cam: CAMS[(i + 1) % CAMS.length][0], camNonce: useUI.getState().camNonce + 1 }) } }
      const fn = map[k] || map[k.toLowerCase?.()]
      if (/^[1-9]$/.test(k)) { u.set({ mode: MODES[+k - 1][0] }); e.preventDefault(); return }
      if (fn) { fn(); e.preventDefault() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return (
    <section className={'sim ' + (u.full ? 'max' : '')} ref={wrap} id="simulator" aria-label="Interactive 3D simulator">
      <div className="stage">
        <Sim gltf={gltf} />
        {!u.loaded && <div className="load">{u.error ? <p>Could not load the CAD model: {u.error}</p> : <>
          <p>Loading the CAD assembly · {((u.bytes || 0) / 1e6).toFixed(1)} of 5.9 MB</p>
          <div className="bar"><i style={{ width: (u.progress * 100).toFixed(0) + '%' }} /></div></>}
        </div>}
        <nav className="modes" aria-label="Visualization mode">
          {MODES.map(([id, name], i) => <button key={id} className={'m ' + (u.mode === id ? 'on' : '')} onClick={() => u.set({ mode: id })}><kbd>{i + 1}</kbd>{name}</button>)}
          <label className="xr"><input type="checkbox" id="xray" checked={u.xray} onChange={e => u.set({ xray: e.target.checked })} /> See cargo through box</label>
        </nav>
        <div className="cams" role="group" aria-label="Camera">
          {CAMS.map(([id, n]) => <button key={id} className={'c ' + (u.cam === id ? 'on' : '')} onClick={() => u.set({ cam: id, camNonce: u.camNonce + 1 })}>{n}</button>)}
          <button className="c" onClick={toggleFull} aria-label="Fullscreen">⤢</button>
        </div>
        <p className="cap"><b>{mode[1]}.</b> {mode[2]}</p>
        {u.mode === 'structural' && <figure className="feaov">
          {FEA[u.cargo] ? <img src={`img/fea_${u.cargo}kg.webp`} alt={`Static stress results, ${u.cargo} kg cargo`} /> : <p>Select 100, 200 or 300 kg cargo to show your FEA case.</p>}
        </figure>}
        <Telemetry />
      </div>
      <Dock />
      <p className="keys">Keys: ↑/W forward · ↓/S reverse · X stop · Space brake · +/− stroke rate · [ ] handle · 1–9 views · C camera · H rider · P pause · R reset · F fullscreen. Drag to orbit, scroll or pinch to zoom, right-drag or two-finger drag to pan.</p>
    </section>
  )
}

function Validation() {
  const rows = useMemo(() => TEAM.map(([d, a]) => { const k = solve(K.thetaTeam0 - d / 1000 / R); return [d, a, k.leverDeg] }), [])
  const max = Math.max(...rows.map(r => Math.abs(r[2] - r[1])))
  return (
    <section className="band two" id="kinematics">
      <div>
        <h2>The simulator reproduces your motion study to within {max.toFixed(1)}°</h2>
        <p>Every frame solves the CAD linkage as a four-bar crank–rocker: crank radius {(K.r * 1000).toFixed(0)} mm, connecting rod {(K.L * 1000).toFixed(0)} mm, lever arm {(K.a * 1000).toFixed(0)} mm and pivot-to-axle distance {(K.d * 1000).toFixed(1)} mm, all measured from component positions in the assembly. Travel is wheel angle × 100 mm radius, so one push–pull cycle moves the cart {(2 * Math.PI * R * 1000).toFixed(0)} mm.</p>
        <p>The table compares lever angle (from vertical, positive when the top leans rearward) at your twelve stop-motion frames.</p>
      </div>
      <div className="scroll"><table>
        <thead><tr><th>Distance</th><th>Your study</th><th>Simulator</th><th>Δ</th></tr></thead>
        <tbody>{rows.map(([d, a, s]) => <tr key={d}><td>{d} mm</td><td>{fmt(a, 1)}°</td><td>{fmt(s, 2)}°</td><td>{fmt(s - a, 2)}°</td></tr>)}</tbody>
      </table></div>
    </section>
  )
}

const TEAM_MEMBERS = [['Hassan Alshakhs', '202537610'], ['Reda Almulfi', '202454220'], ['Mohammed Alharbi', '202437080'], ['Abdulamlik Alshaalan', '202465920']]

const GALLERY = [
  ['power', 'Power transmission', 'Hand force at the T-grip rocks the lever; the connecting rod turns the crank pin, crank discs, half-axles and both front wheels.'],
  ['forward', 'Forward', 'The push–pull stroke turns the crank clockwise (brake-side view).'],
  ['reverse', 'Reverse', 'The same stroke, started in the opposite phase, turns the crank the other way.'],
  ['brake', 'Foot brake', 'The pedal lever pivots on an M10 bolt and presses the polyurethane shoe onto the front tyre.'],
  ['handle', 'Telescoping handle', 'Five Ø8.5 mm index holes at 25 mm pitch give ±50 mm of height adjustment.'],
  ['linkage', 'Linkage close-up', 'GE16E spherical plain bearings at both rod eyes; crank pin Ø16 between twin crank discs.'],
]
function Gallery() {
  const sc = useRef()
  const go = d => sc.current?.scrollBy({ left: d * sc.current.clientWidth * 0.8, behavior: 'smooth' })
  return (
    <section className="band" id="mechanism">
      <div className="hdr row"><h2>How the drive works</h2>
        <div className="nav2"><button className="b sq" onClick={() => go(-1)} aria-label="Previous">‹</button><button className="b sq" onClick={() => go(1)} aria-label="Next">›</button></div></div>
      <div className="gal" ref={sc} tabIndex={0} onKeyDown={e => { if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1) }}>
        {GALLERY.map(([f, t, c]) => <figure key={f}><img src={`img/${f}.webp`} alt={t} loading="lazy" /><figcaption><b>{t}.</b> {c}</figcaption></figure>)}
      </div>
    </section>
  )
}

function Notes() {
  return (
    <section className="band two" id="notes">
      <div><h2>What the model shows, and what it does not</h2>
        <p>Geometry, materials and component positions come from your SOLIDWORKS assembly; motion comes from its linkage dimensions. Anything without a validated model is stated as such rather than simulated.</p></div>
      <ul className="notes">
        <li><b>Drive.</b> Lever–crank linkage. The assembly has no chain, sprockets or rotary hand crank.</li>
        <li><b>Speed.</b> Set by the operator's stroke rate (an input). Cargo and rider mass do not change it: no rolling-resistance or operator-force model exists.</li>
        <li><b>Braking.</b> Pedal travel to shoe contact (about 18°) is kinematic. The stop after contact is a fixed illustrative ramp, not a braking distance.</li>
        <li><b>Handle.</b> Index holes are in the CAD; the locking pin is not modelled.</li>
        <li><b>Rider.</b> An articulated mannequin with two-bone IK. Body proportions follow standard stature ratios; 60, 80 and 100 kg change only its girth. No realistic scanned human was available offline.</li>
        <li><b>Cargo.</b> Drawn as 25 kg units inside the box. Stress values are your FEA results; no stress contours are drawn on the 3D model, and peak markers are placed from your plots.</li>
        <li><b>Reversing.</b> Shown as the operator slowing, stopping and stroking in the opposite phase. Dead-centre carry-through relies on cart momentum and has not been physically tested.</li>
        <li><b>Mates.</b> Angle1/Angle2 mates between pillow blocks and half-axles exist in the wheels sub-assembly; their suppression state was not confirmed.</li>
      </ul>
    </section>
  )
}

export default function App() {
  return (
    <>
      <header className="top">
        <div><b>Hand-Cranked Cart</b><span>ME EXPO | ME210 | Sec #02 | Team 03</span></div>
        <nav><a href="#simulator">Simulator</a><a href="#structure">Structure</a><a href="#mechanism">Mechanism</a><a href="#kinematics">Kinematics</a><a href="#notes">Notes</a><a href="#team">Team</a></nav>
      </header>
      <SimPanel />
      <Structure />
      <Gallery />
      <Validation />
      <Notes />
      <section className="teamband" id="team">
        <div className="band">
          <h2>Team 03</h2>
          <p className="tmeta">ME EXPO | ME210 Cornerstone Design | Section #02 | Mechanical Engineering Department, KFUPM</p>
          <ul className="members">
            {TEAM_MEMBERS.map(([n, id]) => <li key={id}><b>{n}</b><span>{id}</span></li>)}
          </ul>
        </div>
      </section>
      <footer className="band foot"><p>Built from Team 03's SOLIDWORKS assembly, static FEA results and motion study. Real-time kinematics with Three.js and React Three Fiber.</p></footer>
    </>
  )
}
