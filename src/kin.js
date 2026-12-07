// Deterministic kinematics of the CAD linkage (four-bar crank-rocker driven from the rocker).
// All coordinates are the SOLIDWORKS assembly frame (metres): x forward (toward handle), y up, z lateral.
import K from './kin.json'

export { K }
export const R = K.wheelR
const [Ax, Ay] = K.A, [Ox, Oy] = K.O, [P0x, P0y] = K.P0, [Q0x, Q0y] = K.Q0
const thP0 = Math.atan2(P0y - Ay, P0x - Ax)
const phi0 = Math.atan2(Q0y - Oy, Q0x - Ox)
const psi0 = Math.atan2(Q0y - P0y, Q0x - P0x)
const [tx, ty] = K.tube

// theta: crank rotation relative to the CAD pose (rad, +CCW seen from +z).
export function solve(theta, out = {}) {
  const th = thP0 + theta
  const Px = Ax + K.r * Math.cos(th), Py = Ay + K.r * Math.sin(th)
  const dx = Ox - Px, dy = Oy - Py, D = Math.hypot(dx, dy)
  const x = (K.L * K.L - K.a * K.a + D * D) / (2 * D)
  const h = Math.sqrt(Math.max(0, K.L * K.L - x * x))
  const ex = dx / D, ey = dy / D
  const Qx = Px + x * ex - K.branchSign * h * ey
  const Qy = Py + x * ey + K.branchSign * h * ex
  const phi = Math.atan2(Qy - Oy, Qx - Ox)
  const psi = Math.atan2(Qy - Py, Qx - Px)
  out.Px = Px; out.Py = Py; out.Qx = Qx; out.Qy = Qy
  out.dphi = phi - phi0; out.dpsi = psi - psi0
  const c = Math.cos(out.dphi), s = Math.sin(out.dphi)
  const lx = c * tx - s * ty, ly = s * tx + c * ty
  out.leverDeg = Math.atan2(-lx, ly) * 180 / Math.PI   // from vertical, + = top leaning rearward (team convention)
  return out
}

// rotate a point (x,y) about centre (cx,cy) by a
export function rot(x, y, cx, cy, a) {
  const c = Math.cos(a), s = Math.sin(a), dx = x - cx, dy = y - cy
  return [cx + c * dx - s * dy, cy + s * dx + c * dy]
}

// distance travelled (m) for a crank angle; forward travel = crank turning clockwise seen from +z
export const distOf = theta => (K.thetaTeam0 - theta) * R
export const thetaOf = dist => K.thetaTeam0 - dist / R

// Team motion dataset (12 stop-motion frames over one crank revolution)
export const TEAM = [
  [0, 0.2], [52, 7.0], [105, 11.4], [157, 11.7], [209, 8.1], [262, 2.5],
  [314, -3.5], [367, -8.4], [419, -11.3], [471, -11.9], [524, -10.1], [576, -6.0],
]

// Static FEA results supplied by the team (person 77.3 kg in every case)
export const FEA = {
  100: { frame: 19.8, deck: 13.9, defl: 0.67 },
  200: { frame: 33.1, deck: 23.6, defl: 1.11 },
  300: { frame: 46.3, deck: 34.5, defl: 1.56 },
}
export const YIELD = { frame: 351.6, deck: 275 }
export const FEA_PERSON = 77.3
