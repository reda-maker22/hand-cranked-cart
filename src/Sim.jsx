import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls, Environment, Lightformer, RoundedBox, Html, Line } from '@react-three/drei'
import { K, distOf, FEA } from './kin'
import { sim, step, telemetry, useUI } from './store'
import { buildRider, poseRider, riderLook } from './rider'

const C = {
  frame: '#a7adb4', pillow: '#80878f', fix: '#8f969e', drive: '#24518a', rod: '#3c73b8', disc: '#6e9bd1',
  idler: '#5e7088', brake: '#d62828', brakeMuted: '#a04a4a', adj: '#7a5af8', box: '#c9ced4', lid: '#c79f62', teal: '#00a19a',
}
const ZC = 1.676, XC = 0.644
const MOVING = new Set(['lever', 'slide', 'rod', 'crank', 'crankdisc', 'rear', 'brake'])
const PIVOT = { lever: 'lever', slide: 'slide', rod: 'rod', crank: 'crank', crankdisc: 'crank', rear: 'rear', brake: 'brake', box: 'box' }

const mats = {}
const mat = (key, color, opts = {}) => mats[key] || (mats[key] = new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.15, ...opts }))
const ghost = (key = 'ghost', color = '#aab1b8', opacity = 0.11) => mats[key] || (mats[key] = new THREE.MeshStandardMaterial({ color, transparent: true, opacity, depthWrite: false, roughness: 0.8 }))
const wire = color => mats['w' + color] || (mats['w' + color] = new THREE.MeshBasicMaterial({ color, wireframe: true }))

function mechColor(m) {
  const g = m.userData.group, n = m.name
  if (g === 'lever' || g === 'crank' || g === 'slide') return C.drive
  if (g === 'rod') return C.rod
  if (g === 'crankdisc') return C.disc
  if (g === 'rear') return C.idler
  if (g === 'brake') return C.brakeMuted
  if (g === 'pillow') return C.pillow
  if (g === 'box') return n.startsWith('P23') ? C.lid : C.box
  if (g === 'handlefix' || g === 'brakefix') return C.fix
  return C.frame
}

function explodeVec(m, c) {
  const g = m.userData.group, n = m.name, lat = Math.sign(c.z - ZC) || 1
  const v = new THREE.Vector3()
  if (g === 'box') { v.set(0, n.startsWith('P23') ? 0.85 : 0.5, 0); v.x += (c.x - 0.483) * 0.35; v.z += (c.z - ZC) * 0.35 }
  else if (g === 'lever') v.set(0.28, 0.3, 0)
  else if (g === 'slide') v.set(0.28 + K.tube[0] * 0.18, 0.3 + K.tube[1] * 0.18, 0)
  else if (g === 'rod') v.set(0.12, -0.12, 0)
  else if (g === 'crankdisc') v.set(0, 0, n.startsWith('P08') ? 0 : lat * 0.06)
  else if (g === 'crank' || g === 'rear') {
    const k = n.startsWith('P11') ? 0.32 : n.startsWith('S08') ? 0.42 : n.startsWith('S09') ? 0.38 : n.startsWith('P12') ? 0.22 : 0.12
    v.set(0, 0, lat * k)
  }
  else if (g === 'pillow') v.set(0, -0.16, lat * 0.08)
  else if (g === 'handlefix') {
    if (n.startsWith('Pivot_pin')) v.set(0.28, 0.3, -0.25)
    else if (n.startsWith('Circlip')) v.set(0.28, 0.3, -0.32)
    else if (n.startsWith('Hex Bolt')) v.set(0.12, 0.3, 0)
    else if (n.startsWith('S05')) v.set(0.12, -0.25, 0)
    else if (n.startsWith('S06')) v.set(0.12, -0.2, 0)
    else v.set(0.12, 0.12, 0)
  }
  else if (g === 'brake') v.set(0, -0.05, 0.3)
  else if (g === 'brakefix') v.set(0, 0, 0.2)
  else if (n.startsWith('Deck')) v.set(0, 0.2, 0)
  else if (n.startsWith('S07')) v.set(0, -0.26, lat * 0.08)
  else if (n.startsWith('S06_Washer')) v.set(0, -0.22, lat * 0.08)
  else if (n.startsWith('Hex Nut M8') || n.startsWith('Washer M8')) v.set(0, 0, 0.2)
  else if (/^3[56]-/.test(n)) v.set(0, 0.2, 0)
  return v
}

// Build the pivot hierarchy from the CAD node list (all nodes come in the assembly frame)
function setupCart(scene) {
  const sw = new THREE.Group(); sw.name = 'assembly'
  const piv = {}
  for (const k of ['static', 'box', 'lever', 'slide', 'rod', 'crank', 'rear', 'brake']) { piv[k] = new THREE.Group(); piv[k].name = 'pivot:' + k }
  piv.lever.position.set(...K.O); piv.rod.position.set(...K.P0); piv.crank.position.set(...K.A)
  piv.rear.position.set(...K.Ar); piv.brake.position.set(...K.BPIV)
  for (const k of ['static', 'box', 'lever', 'rod', 'crank', 'rear', 'brake']) sw.add(piv[k])
  piv.lever.add(piv.slide)
  sw.updateMatrixWorld(true); scene.updateMatrixWorld(true)
  const meshes = []
  scene.traverse(o => { if (o.isMesh) meshes.push(o) })
  const box3 = new THREE.Box3(), c = new THREE.Vector3()
  for (const m of meshes) {
    const ex = m.userData || {}
    const g = ex.group || 'frame'
    m.userData.group = g
    box3.setFromObject(m); box3.getCenter(c)
    m.userData.center = c.clone()
    ;(piv[PIVOT[g]] || piv.static).attach(m)
    m.castShadow = true; m.receiveShadow = true
    m.userData.orig = m.material
    m.userData.mech = mat('m' + mechColor(m), mechColor(m), m.userData.group === 'box' && m.name.startsWith('P23') ? { roughness: 0.7, metalness: 0 } : {})
    m.userData.base = m.position.clone()
    m.userData.explode = explodeVec(m, c)
  }
  // ghost copies of the telescoping section at the two end index positions (handle-adjustment view)
  const ghosts = new THREE.Group(); ghosts.visible = false
  for (const e of K.handleRange) {
    const gg = new THREE.Group(); gg.position.set(K.tube[0] * e, K.tube[1] * e, 0)
    for (const m of meshes.filter(m => m.userData.group === 'slide')) {
      const cl = new THREE.Mesh(m.geometry, ghost('gadj', C.adj, 0.22)); cl.matrix.copy(m.matrix); cl.matrixAutoUpdate = false; gg.add(cl)
    }
    ghosts.add(gg)
  }
  piv.lever.add(ghosts)
  return { sw, piv, meshes, ghosts }
}

function applyMode(cart, mode, xray, cargo) {
  for (const m of cart.meshes) {
    const g = m.userData.group, n = m.name
    let M = m.userData.mech
    if (mode === 'realistic') M = m.userData.orig
    else if (mode === 'wireframe') M = wire(mechColor(m))
    else if (mode === 'transparent') M = MOVING.has(g) ? m.userData.mech : ghost()
    else if (mode === 'power') M = ['lever', 'slide', 'crank'].includes(g) ? mat('pw', C.drive, { emissive: C.teal, emissiveIntensity: 0.18 }) : g === 'rod' ? mat('pwr', C.rod, { emissive: C.teal, emissiveIntensity: 0.25 }) : g === 'crankdisc' ? mat('pwd', C.disc, { emissive: C.teal, emissiveIntensity: 0.25 }) : g === 'rear' ? mat('m' + C.idler, C.idler) : ghost()
    else if (mode === 'braking') M = g === 'brake' ? mat('brk', C.brake) : g === 'brakefix' ? mat('m' + C.fix, C.fix) : n === 'P11_Wheel_D200-1' ? mat('m' + C.drive, C.drive) : ghost()
    else if (mode === 'handle') M = g === 'slide' ? mat('adj', C.adj) : g === 'lever' ? mat('m' + C.drive, C.drive) : g === 'handlefix' ? mat('m' + C.fix, C.fix) : ghost()
    else if (mode === 'structural') M = n.startsWith('Main Frame') ? mat('stf', '#9aa3ad') : n.startsWith('Deck Plate') ? mat('std', '#cdd3d9') : ghost('ghost2', '#b7bdc3', 0.08)
    if (xray && cargo > 0 && g === 'box' && ['realistic', 'mechanical', 'exploded'].includes(mode)) M = ghost('glass', '#d6e2ea', n.startsWith('P23') ? 0.3 : 0.16)
    m.material = M
  }
  cart.ghosts.visible = mode === 'handle'
}

function Floor() {
  const labels = useMemo(() => {
    const out = []
    for (let i = -40; i <= 40; i++) {
      const cv = document.createElement('canvas'); cv.width = 128; cv.height = 64
      const x = cv.getContext('2d'); x.fillStyle = '#1b1c1e'; x.font = '600 40px "Hanken Grotesk", system-ui, sans-serif'
      x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(i + ' m', 64, 34)
      const t = new THREE.CanvasTexture(cv); t.anisotropy = 4; t.colorSpace = THREE.SRGBColorSpace
      out.push([i, t])
    }
    return out
  }, [])
  const ticks = useMemo(() => {
    const g = new THREE.BufferGeometry(), p = []
    for (let i = -400; i <= 400; i++) {
      const x = i * 0.1, l = i % 10 === 0 ? 0.16 : i % 5 === 0 ? 0.09 : 0.045
      for (const zs of [-1, 1]) p.push(x, 0.002, zs * 0.62, x, 0.002, zs * (0.62 + l))
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); return g
  }, [])
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} receiveShadow><planeGeometry args={[120, 30]} /><meshStandardMaterial color="#d3d3cf" roughness={0.95} /></mesh>
      {[-0.6, 0.6].map(z => <mesh key={z} rotation-x={-Math.PI / 2} position={[0, 0.001, z]} receiveShadow><planeGeometry args={[80, 0.035]} /><meshStandardMaterial color="#f2c500" roughness={0.8} /></mesh>)}
      <lineSegments geometry={ticks}><lineBasicMaterial color="#2a2b2e" /></lineSegments>
      {labels.map(([i, t]) => <mesh key={i} rotation-x={-Math.PI / 2} position={[i, 0.002, 1.0]}><planeGeometry args={[0.36, 0.18]} /><meshBasicMaterial map={t} transparent /></mesh>)}
    </group>
  )
}

function Cargo({ kg }) {
  const n = Math.round(kg / 25), b = K.box
  const items = []
  for (let i = 0; i < n; i++) {
    const layer = Math.floor(i / 4), j = i % 4
    const x = b.x0 + 0.035 + 0.12 + (j % 2) * 0.235, z = b.z0 + 0.035 + 0.12 + Math.floor(j / 2) * 0.235
    items.push([x, b.yBottom + 0.06 + layer * 0.118, z, (i * 37 % 7 - 3) * 0.02])
  }
  return items.map(([x, y, z, r], i) => (
    <RoundedBox key={i} args={[0.22, 0.11, 0.22]} radius={0.03} smoothness={3} position={[x, y, z]} rotation-y={r} castShadow>
      <meshStandardMaterial color="#a88d5f" roughness={0.95} />
    </RoundedBox>
  ))
}

const MARK = [
  { id: 'frame', p: [XC - 0.175, 1.1, 1.376 + 0.012], label: f => `Frame peak ${f.frame} MPa` },
  { id: 'frame2', p: [XC - 0.175, 1.1, 1.976 - 0.012], label: f => `Frame peak ${f.frame} MPa` },
  { id: 'deck', p: [XC - 0.15, K.deckTopY + 0.004, ZC + 0.12], label: f => `Deck bending peak ${f.deck} MPa` },
  { id: 'defl', p: [XC, K.deckTopY + 0.004, ZC - 0.12], label: f => `Deck deflection peak ${f.defl} mm` },
]

function Scene({ gltf }) {
  const ui = useUI()
  const cart = useMemo(() => setupCart(gltf), [gltf])
  const rider = useMemo(() => buildRider(), [])
  const root = useRef(), light = useRef(), path = useRef(), ring = useRef(), dots = useRef([])
  const { camera, controls, gl } = useThree()
  const camState = useRef({ last: 0, tween: null, lastKey: null })
  const explodeT = useRef(0)

  useEffect(() => { applyMode(cart, ui.mode, ui.xray, ui.cargo); riderLook(rider, !['realistic', 'mechanical'].includes(ui.mode) || ui.cam === 'mech') }, [cart, rider, ui.mode, ui.xray, ui.cargo, ui.cam])
  useEffect(() => { gl.shadowMap.enabled = true }, [gl])

  // camera presets, relative to the cart
  useEffect(() => {
    const P = {
      orbit: [[2.6, 1.6, 2.8], [0, 0.6, 0]], follow: [[2.25, 1.35, 2.45], [0.08, 0.72, 0]], side: [[0.1, 0.85, 4.2], [0.05, 0.75, 0]],
      front: [[3.9, 0.95, 0], [0, 0.65, 0]], rear: [[-3.9, 1.1, 0], [0, 0.65, 0]], top: [[0.05, 2.7, 0.01], [0.05, 0, 0]],
      mech: [[1.12, 0.165, -0.56], [0.37, 0.115, 0]],
    }[ui.cam]
    if (!P) return
    const cx = distOf(sim.theta)
    camState.current.tween = { t: 0, p0: camera.position.clone(), t0: controls ? controls.target.clone() : new THREE.Vector3(), p1: new THREE.Vector3(P[0][0] + cx, P[0][1], P[0][2]), t1: new THREE.Vector3(P[1][0] + cx, P[1][1], P[1][2]) }
  }, [ui.cam, ui.camNonce, camera, controls])

  useFrame((state, dt) => {
    step(dt)
    const k = sim.k, s = distOf(sim.theta)
    // pose the CAD components
    cart.piv.crank.rotation.z = sim.theta
    cart.piv.rear.rotation.z = sim.theta
    cart.piv.lever.rotation.z = k.dphi
    cart.piv.slide.position.set(K.tube[0] * sim.ext, K.tube[1] * sim.ext, 0)
    cart.piv.rod.position.set(k.Px, k.Py, K.P0[2]); cart.piv.rod.rotation.z = k.dpsi
    cart.piv.brake.rotation.z = sim.brake
    root.current.position.set(s - XC, -K.groundY, -ZC)
    // exploded view interpolation
    const target = useUI.getState().mode === 'exploded' ? 1 : 0
    explodeT.current += (target - explodeT.current) * Math.min(1, dt * 4)
    if (Math.abs(target - explodeT.current) > 1e-4 || target === 1) for (const m of cart.meshes) m.position.copy(m.userData.base).addScaledVector(m.userData.explode, explodeT.current)
    // rider
    const st = useUI.getState()
    rider.visible = st.rider > 0 && st.mode !== 'exploded'
    let eye = null
    if (st.rider > 0 || st.cam === 'rider') eye = poseRider(rider, k, sim.brake, sim.ext, st.rider || 80)
    // power-flow path and brake contact marker
    if (path.current) {
      const pts = [K.O[0], K.O[1], ZC, k.Qx, k.Qy, ZC, k.Px, k.Py, ZC, K.A[0], K.A[1], ZC]
      path.current.geometry.setPositions(pts)
      const seg = [[K.O[0], K.O[1], k.Qx, k.Qy], [k.Qx, k.Qy, k.Px, k.Py], [k.Px, k.Py, K.A[0], K.A[1]]]
      dots.current.forEach((d, i) => {
        if (!d) return
        let u = ((state.clock.elapsedTime * 0.6 + i / dots.current.length) % 1) * 3
        const si = Math.min(2, Math.floor(u)), f = u - si, q = seg[si]
        d.position.set(q[0] + (q[2] - q[0]) * f, q[1] + (q[3] - q[1]) * f, ZC)
      })
    }
    if (ring.current) ring.current.visible = st.mode === 'braking' && sim.brake >= K.brakeEngage * 0.99
    // light follows the cart
    if (light.current) { light.current.position.set(s + 2.2, 4.2, 2.4); light.current.target.position.set(s, 0, 0); light.current.target.updateMatrixWorld() }
    // camera: tween to preset, then keep tracking the cart
    const cs = camState.current, dx = s - cs.last; cs.last = s
    rider.userData.parts.head.visible = rider.userData.parts.neck.visible = st.cam !== 'rider'
    const fov = st.cam === 'rider' ? 62 : 38
    if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix() }
    if (st.cam === 'rider' && eye) {
      const w = v => new THREE.Vector3(v.x + s - XC, v.y - K.groundY, v.z - ZC)
      camera.position.copy(w(eye.eye)); camera.lookAt(w(eye.look))
    }
    if (controls) {
      controls.enabled = st.cam !== 'rider'
      if (st.cam !== 'orbit' && st.cam !== 'rider') { camera.position.x += dx; controls.target.x += dx }
      if (cs.tween) {
        cs.tween.t = Math.min(1, cs.tween.t + dt / 0.7)
        const e = 1 - Math.pow(1 - cs.tween.t, 3)
        if (st.cam !== 'orbit') { cs.tween.p1.x += dx; cs.tween.t1.x += dx }
        camera.position.lerpVectors(cs.tween.p0, cs.tween.p1, e); controls.target.lerpVectors(cs.tween.t0, cs.tween.t1, e)
        if (cs.tween.t >= 1) cs.tween = null
      }
      if (st.cam !== 'rider') controls.update()
    }
    // telemetry to the UI at ~10 Hz
    if ((state.clock.elapsedTime * 10 | 0) !== (cs.tick | 0)) { cs.tick = state.clock.elapsedTime * 10; useUI.setState({ tel: telemetry() }) }
  })

  const fea = FEA[ui.cargo]
  return (
    <>
      <hemisphereLight args={['#ffffff', '#a9a69e', 0.7]} />
      <directionalLight ref={light} castShadow intensity={2.4} shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-normalBias={0.02}
        shadow-camera-left={-1.8} shadow-camera-right={1.8} shadow-camera-top={1.8} shadow-camera-bottom={-1.8} shadow-camera-near={0.5} shadow-camera-far={12} />
      <Environment resolution={128} frames={1}>
        <Lightformer form="rect" intensity={2.5} position={[0, 6, 0]} rotation-x={Math.PI / 2} scale={[12, 6, 1]} />
        <Lightformer form="rect" intensity={1.2} position={[-6, 2, 3]} rotation-y={Math.PI / 2} scale={[8, 3, 1]} />
        <Lightformer form="rect" intensity={0.8} position={[6, 2, -3]} rotation-y={-Math.PI / 2} scale={[8, 3, 1]} color="#dfe8f0" />
        <mesh scale={30}><sphereGeometry args={[1, 16, 8]} /><meshBasicMaterial color="#9a9c9e" side={THREE.BackSide} /></mesh>
      </Environment>
      <Floor />
      <group ref={root}>
        <primitive object={cart.sw} />
        <primitive object={rider} />
        <Cargo kg={ui.cargo} />
        {ui.mode === 'power' && <>
          <Line ref={path} points={[[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]]} color={C.teal} lineWidth={4} depthTest={false} renderOrder={10} />
          {[0, 1, 2, 3, 4, 5].map(i => <mesh key={i} ref={el => (dots.current[i] = el)} renderOrder={11}><sphereGeometry args={[0.009, 12, 8]} /><meshBasicMaterial color={C.teal} depthTest={false} /></mesh>)}
        </>}
        <mesh ref={ring} position={[K.A[0] - 0.098, K.A[1] - 0.02, 2.022]} visible={false}><torusGeometry args={[0.022, 0.004, 8, 32]} /><meshBasicMaterial color={C.brake} depthTest={false} /></mesh>
        {ui.mode === 'structural' && ui.probe && (
          <group position={[XC + ui.probe.X / 1000, K.deckTopY + 0.004, ZC + ui.probe.Z / 1000]}>
            <mesh position={[0, 0.06, 0]}><cylinderGeometry args={[0.0025, 0.0025, 0.12, 8]} /><meshBasicMaterial color="#141414" depthTest={false} /></mesh>
            <mesh position={[0, 0.12, 0]}><sphereGeometry args={[0.014, 16, 12]} /><meshBasicMaterial color="#f2c500" depthTest={false} /></mesh>
            <Html position={[0, 0.12, 0]} distanceFactor={2.2} style={{ pointerEvents: 'none' }} zIndexRange={[30, 0]}><div className="tag pin">Pinned: {ui.probe.text}</div></Html>
          </group>
        )}
        {ui.mode === 'structural' && MARK.map(m => (
          <group key={m.id} position={m.p}>
            <mesh><sphereGeometry args={[0.012, 16, 12]} /><meshBasicMaterial color="#e03131" depthTest={false} /></mesh>
            {fea && m.id !== 'frame2' && <Html distanceFactor={2.2} style={{ pointerEvents: 'none' }} zIndexRange={[20, 0]}><div className="tag">{m.label(fea)}</div></Html>}
          </group>
        ))}
      </group>
    </>
  )
}

export default function Sim({ gltf }) {
  const full = useUI(s => s.full)
  return (
    <Canvas shadows dpr={[1, 2]} camera={{ fov: 38, near: 0.02, far: 200, position: [2.9, 1.6, 3.0] }} gl={{ antialias: true, preserveDrawingBuffer: false }}
      onCreated={({ gl }) => { gl.toneMappingExposure = 1.0 }} data-full={full}>
      <color attach="background" args={['#e7e7e3']} />
      <fog attach="fog" args={['#e7e7e3', 9, 30]} />
      {gltf && <Scene gltf={gltf} />}
      <OrbitControls makeDefault enableDamping dampingFactor={0.12} minDistance={0.35} maxDistance={14} maxPolarAngle={Math.PI * 0.495} target={[0, 0.6, 0]} />
    </Canvas>
  )
}
