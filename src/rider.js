// Articulated mannequin: rigid segments on a joint skeleton, posed every frame with analytic two-bone IK.
// Segment lengths are fractions of stature (Drillis & Contini ratios, as tabulated by D. A. Winter).
import * as THREE from 'three'
import { K, rot } from './kin'

const H = 1.75
const L = {
  upper: 0.186 * H, fore: 0.146 * H, hand: 0.06, thigh: 0.245 * H, shank: 0.246 * H,
  ankle: 0.039 * H, foot: 0.152 * H, torso: 0.288 * H, shoulderHalf: 0.17, hipHalf: 0.085, neck: 0.075, head: 0.105,
}
const ZC = 1.676
const HIP = new THREE.Vector3(0.6, K.lidTopY + 0.085, ZC)   // hip-joint centre when seated on the lid
const up = new THREE.Vector3(0, 1, 0)
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3()

function seg(mesh, a, b) {
  mesh.position.copy(a).add(b).multiplyScalar(0.5)
  v1.copy(b).sub(a)
  const len = v1.length()
  mesh.quaternion.setFromUnitVectors(up, v1.normalize())
  mesh.scale.y = len / mesh.userData.len
}

// two-bone IK: returns middle joint position
function ik(root, target, l1, l2, pole, out) {
  v1.copy(target).sub(root)
  let d = v1.length()
  const dir = v1.normalize()
  d = Math.min(Math.max(d, Math.abs(l1 - l2) + 1e-4), l1 + l2 - 1e-4)
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d)
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a))
  v2.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize()
  out.copy(root).addScaledVector(dir, a).addScaledVector(v2, h)
  return out
}

export function buildRider() {
  const g = new THREE.Group(); g.name = 'rider'
  const skin = new THREE.MeshStandardMaterial({ color: '#c9b9a3', roughness: 0.7 })
  const cloth = new THREE.MeshStandardMaterial({ color: '#3d4650', roughness: 0.85 })
  const trous = new THREE.MeshStandardMaterial({ color: '#2a2f36', roughness: 0.9 })
  const shoe = new THREE.MeshStandardMaterial({ color: '#15171a', roughness: 0.6 })
  const parts = {}
  const cap = (name, r, len, mat) => {
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 6, 14), mat)
    m.userData.len = len + 2 * r; m.userData.r = r; m.castShadow = true
    g.add(m); parts[name] = m; return m
  }
  cap('torso', 0.13, 0.30, cloth)
  cap('pelvis', 0.1, 0.13, trous)
  cap('neck', 0.045, 0.05, skin)
  for (const s of ['L', 'R']) {
    cap('upper' + s, 0.05, L.upper - 0.1, cloth)
    cap('fore' + s, 0.04, L.fore - 0.08, skin)
    cap('thigh' + s, 0.075, L.thigh - 0.15, trous)
    cap('shank' + s, 0.055, L.shank - 0.11, trous)
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.045, 14, 10), skin); hand.scale.set(1, 1.2, 0.8); hand.castShadow = true
    g.add(hand); parts['hand' + s] = hand
    const foot = new THREE.Mesh(new THREE.BoxGeometry(L.foot, 0.07, 0.1), shoe); foot.castShadow = true
    g.add(foot); parts['foot' + s] = foot
  }
  const head = new THREE.Mesh(new THREE.SphereGeometry(L.head, 24, 18), skin); head.scale.set(0.92, 1.12, 0.85); head.castShadow = true
  g.add(head); parts.head = head
  g.userData.parts = parts
  g.userData.mats = [skin, cloth, trous, shoe]
  g.userData.joints = {}
  return g
}

// pose the rider for the current mechanism state; returns eye position (SW frame)
const S = {}, tmp = new THREE.Vector3()
export function poseRider(g, k, brake, ext, massKg) {
  const P = g.userData.parts, J = g.userData.joints
  const w = Math.sqrt(massKg / 80)          // girth scale for the selected (illustrative) rider mass
  for (const n of ['torso', 'pelvis', 'upperL', 'upperR', 'foreL', 'foreR', 'thighL', 'thighR', 'shankL', 'shankR']) {
    P[n].scale.x = P[n].scale.z = n === 'torso' ? w : 0.85 + 0.15 * w
  }
  P.torso.scale.z = 1.3 * w; P.torso.scale.x = 0.85 * w; P.pelvis.scale.x = P.pelvis.scale.z = 1.05 * w
  // grip targets: T-grip centres moved by the telescoping slide, then the lever rotation about the pivot pin
  const grips = [K.grip3, K.grip1].map(gp => {
    const x0 = gp[0] + K.tube[0] * ext, y0 = gp[1] + K.tube[1] * ext
    const [x, y] = rot(x0, y0, K.O[0], K.O[1], k.dphi)
    return new THREE.Vector3(x, y, gp[2] > ZC ? ZC + 0.15 : ZC - 0.15)
  })
  const gx = (grips[0].x + grips[1].x) / 2, gy = (grips[0].y + grips[1].y) / 2
  // torso lean so the hands reach the grip with elbows slightly bent
  const reach = 0.93 * (L.upper + L.fore + L.hand)
  let lo = -0.1, hi = 1.15
  const sh = a => [HIP.x + (L.torso) * Math.sin(a), HIP.y + L.torso * Math.cos(a)]
  for (let i = 0; i < 30; i++) {
    const m = (lo + hi) / 2, [sx, sy] = sh(m)
    if (Math.hypot(gx - sx, gy - sy) > reach) lo = m; else hi = m
  }
  const lean = (lo + hi) / 2
  const [sx, sy] = sh(lean)
  const chest = new THREE.Vector3(sx, sy, ZC)
  const pelvisTop = new THREE.Vector3(HIP.x + 0.12 * Math.sin(lean), HIP.y + 0.12 * Math.cos(lean), ZC)
  seg(P.torso, pelvisTop, new THREE.Vector3(sx - 0.03 * Math.sin(lean), sy - 0.08, ZC))
  P.pelvis.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2)
  P.pelvis.position.set(HIP.x, HIP.y + 0.02, ZC); P.pelvis.scale.y = 1
  const neckTop = new THREE.Vector3(sx + 0.09 * Math.sin(lean * 0.5), sy + 0.11, ZC)
  seg(P.neck, chest, neckTop)
  P.head.position.set(neckTop.x + 0.02, neckTop.y + 0.09, ZC)
  P.head.rotation.set(0, 0, -lean * 0.4)
  // arms
  ;['L', 'R'].forEach((s, i) => {
    const side = i === 0 ? -1 : 1
    const sho = new THREE.Vector3(sx, sy - 0.02, ZC + side * L.shoulderHalf)
    const G = grips[i]
    const wrist = G.clone().addScaledVector(tmp.copy(G).sub(sho).normalize(), -L.hand)
    const elbow = ik(sho, wrist, L.upper, L.fore, new THREE.Vector3(-0.35, -1, side * 0.35), new THREE.Vector3())
    seg(P['upper' + s], sho, elbow); seg(P['fore' + s], elbow, wrist)
    P['hand' + s].position.copy(G)
    J['hand' + s] = G
  })
  // legs: left foot flat on the deck, right foot on the brake pedal (which it presses when braking)
  const [px, py] = rot(K.pedalTop[0], K.pedalTop[1], K.BPIV[0], K.BPIV[1], brake)
  const ankles = [new THREE.Vector3(0.9, K.deckTopY + L.ankle, ZC - 0.14), new THREE.Vector3(px - 0.02, py + L.ankle, K.pedalTop[2] - 0.02)]
  ;['L', 'R'].forEach((s, i) => {
    const side = i === 0 ? -1 : 1
    const hip = new THREE.Vector3(HIP.x, HIP.y, ZC + side * L.hipHalf)
    const knee = ik(hip, ankles[i], L.thigh, L.shank, new THREE.Vector3(1, 0.6, side * 0.25), new THREE.Vector3())
    seg(P['thigh' + s], hip, knee); seg(P['shank' + s], knee, ankles[i])
    const f = P['foot' + s]
    f.position.set(ankles[i].x + L.foot * 0.3, ankles[i].y - L.ankle + 0.035, ankles[i].z)
    f.rotation.set(0, 0, i === 1 ? brake * 0.9 + 0.12 : 0)
  })
  // first-person rider view: from the eyes, looking down the lever toward the linkage
  S.eye = new THREE.Vector3(neckTop.x + 0.07, neckTop.y + 0.13, ZC)
  S.look = new THREE.Vector3((gx + K.A[0]) / 2 + 0.05, K.deckTopY + 0.12, ZC)
  return S
}

// fade the rider in the analysis views so the mechanism stays visible
export function riderLook(g, faded) {
  for (const m of g.userData.mats) {
    m.transparent = faded; m.opacity = faded ? 0.16 : 1; m.depthWrite = !faded; m.needsUpdate = true
  }
  for (const k in g.userData.parts) g.userData.parts[k].castShadow = !faded
}
