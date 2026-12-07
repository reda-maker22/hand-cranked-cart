import { create } from 'zustand'
import { K, solve, distOf, thetaOf } from './kin'

// Stroke-rate presets: operator input (push-pull cycles per second). Speed follows from 1 cycle = 1 wheel turn.
export const RATES = [0.25, 0.5, 0.75, 1.0, 1.25]
export const ACC = 1.0      // operator ramp, Hz/s (input profile, not dynamics)
export const BRAKE_TIME = 0.35   // s, pedal stroke to shoe contact (illustrative)
export const STOP_RAMP = 2.5     // Hz/s, illustrative stop once braking - not a computed braking distance

// Mutable simulation state, advanced every frame (kept out of React for speed)
export const sim = {
  theta: K.thetaTeam0, rate: 0, dir: 0, rateIdx: 1, paused: false,
  brakeCmd: false, brake: 0, extCmd: 0, ext: 0, t: 0, k: {},
}
solve(sim.theta, sim.k)

export function step(dt) {
  if (sim.paused) return
  dt = Math.min(dt, 0.05)
  sim.t += dt
  const eng = K.brakeEngage
  if (sim.brakeCmd) {
    sim.brake = Math.min(eng, sim.brake + eng * dt / BRAKE_TIME)
    const stop = STOP_RAMP * dt
    sim.rate = Math.abs(sim.rate) <= stop ? 0 : sim.rate - Math.sign(sim.rate) * stop
    if (sim.brake >= eng * 0.999) sim.rate = 0
  } else {
    sim.brake = Math.max(0, sim.brake - eng * dt / BRAKE_TIME)
    const target = sim.brake > 0.02 ? 0 : sim.dir * RATES[sim.rateIdx]
    const d = target - sim.rate, m = ACC * dt
    sim.rate += Math.abs(d) <= m ? d : Math.sign(d) * m
  }
  sim.theta -= 2 * Math.PI * sim.rate * dt
  const dE = sim.extCmd - sim.ext, v = 0.12 * dt
  sim.ext += Math.abs(dE) <= v ? dE : Math.sign(dE) * v
  solve(sim.theta, sim.k)
}

export function resetSim() {
  Object.assign(sim, { theta: thetaOf(0), rate: 0, dir: 0, brakeCmd: false, brake: 0, extCmd: 0, ext: 0, paused: false })
  solve(sim.theta, sim.k)
}

export function telemetry() {
  const s = distOf(sim.theta)
  const crank = (((K.thetaTeam0 - sim.theta) * 180 / Math.PI) % 360 + 360) % 360
  const eng = K.brakeEngage
  const brakeState = sim.brakeCmd ? (sim.brake >= eng * 0.999 ? 'Applied' : 'Applying') : (sim.brake > 0.001 ? 'Releasing' : 'Released')
  const dirTxt = Math.abs(sim.rate) < 1e-4 ? (sim.dir === 0 || sim.brakeCmd ? 'Stopped' : 'Starting') : (sim.rate > 0 ? 'Forward' : 'Reverse')
  return {
    dist: s, revs: s / (2 * Math.PI * K.wheelR), crank, lever: sim.k.leverDeg,
    speed: sim.rate * 2 * Math.PI * K.wheelR, rate: sim.rate, dir: dirTxt, brake: brakeState,
    brakeDeg: sim.brake * 180 / Math.PI, ext: sim.ext, paused: sim.paused,
  }
}

export const useUI = create(set => ({
  mode: 'mechanical', cam: 'follow', camNonce: 0, bytes: 0, probe: null, cargo: 200, rider: 80, xray: true,
  dir: 0, rateIdx: 1, brakeCmd: false, handleIdx: 0, paused: false,
  tel: telemetry(), progress: 0, loaded: false, error: null, full: false, panel: 'tel',
  set: p => set(p),
}))
