import { describe, expect, it } from 'vitest'
import { MAX_TILT, arcVectors, decay, dragRotation, hitTest, normalizeLon, project, projectVector, rotationGap, rotationTo, stepToward, toVector } from './globe-math.ts'
import { isLand, landDots, landGrid } from './land-mask.ts'

const front = { lat: 0, lon: 0 }

describe('globe projection', () => {
  it('puts the centre of view in the middle, facing the visitor', () => {
    const p = project({ lat: 0, lon: 0 }, front)
    expect([p.x, p.y, p.z].map((value) => Number(value.toFixed(6)))).toEqual([0, 0, 1])
    expect(p.visible).toBe(true)
  })

  it('maps east to the right and north to the top of the screen', () => {
    expect(project({ lat: 0, lon: 90 }, front).x).toBeCloseTo(1)
    expect(project({ lat: 0, lon: -90 }, front).x).toBeCloseTo(-1)
    expect(project({ lat: 90, lon: 0 }, front).y).toBeCloseTo(-1)
    expect(project({ lat: -45, lon: 0 }, front).y).toBeGreaterThan(0)
  })

  it('hides the far side', () => {
    expect(project({ lat: 0, lon: 180 }, front).visible).toBe(false)
    expect(project({ lat: 10, lon: 120 }, front).visible).toBe(false)
    expect(project({ lat: 10, lon: 60 }, front).visible).toBe(true)
  })

  it('keeps every projected point on or inside the unit disc', () => {
    for (let lat = -90; lat <= 90; lat += 15) {
      for (let lon = -180; lon <= 180; lon += 15) {
        const p = project({ lat, lon }, { lat: 25, lon: 40 })
        expect(Math.hypot(p.x, p.y)).toBeLessThanOrEqual(1 + 1e-9)
        expect(p.x * p.x + p.y * p.y + p.z * p.z).toBeCloseTo(1)
      }
    }
  })

  it('survives bad input without producing NaN', () => {
    const p = project({ lat: Number.NaN, lon: Number.POSITIVE_INFINITY }, { lat: Number.NaN, lon: Number.NaN })
    expect([p.x, p.y, p.z].every(Number.isFinite)).toBe(true)
  })
})

describe('globe rotation', () => {
  it('rotates to a point so it lands in the centre', () => {
    const cairo = { lat: 30, lon: 31 }
    const p = project(cairo, rotationTo(cairo))
    expect(p.x).toBeCloseTo(0)
    expect(p.y).toBeCloseTo(0)
    expect(p.z).toBeCloseTo(1)
  })

  it('limits the tilt, so a polar point stays visible but off-centre', () => {
    expect(rotationTo({ lat: 85, lon: 10 })).toEqual({ lat: MAX_TILT, lon: 10 })
    expect(project({ lat: 85, lon: 10 }, rotationTo({ lat: 85, lon: 10 })).visible).toBe(true)
  })

  it('wraps longitude into (-180, 180]', () => {
    expect([normalizeLon(190), normalizeLon(-190), normalizeLon(540), normalizeLon(180), normalizeLon(-180), normalizeLon(0)]).toEqual([-170, 170, 180, 180, 180, 0])
  })

  it('steps toward a target the short way round and arrives', () => {
    const from = { lat: 0, lon: 170 }
    const to = { lat: 20, lon: -170 }
    const half = stepToward(from, to, 0.5)
    expect(half.lon).toBeCloseTo(180)
    expect(half.lat).toBeCloseTo(10)
    expect(rotationGap(stepToward(from, to, 1), to)).toBeCloseTo(0)
    expect(rotationGap(from, to)).toBeCloseTo(20)
  })

  it('drags: right brings the west into view, down shows the north, and the tilt is clamped', () => {
    expect(dragRotation(front, 0.5, 0).lon).toBeLessThan(0)
    expect(dragRotation(front, 0, 0.5).lat).toBeGreaterThan(0)
    expect(dragRotation(front, 0, 99).lat).toBe(MAX_TILT)
    expect(dragRotation(front, 0, -99).lat).toBe(-MAX_TILT)
    expect(Number.isFinite(dragRotation(front, Number.NaN, Number.NaN).lon)).toBe(true)
  })

  it('lets inertia die out', () => {
    expect(decay(1, 220)).toBeCloseTo(0.5)
    expect(decay(0.001, 16)).toBe(0)
    let velocity = 2
    for (let frame = 0; frame < 400 && velocity !== 0; frame += 1) velocity = decay(velocity, 33)
    expect(velocity).toBe(0)
  })
})

describe('globe hit test', () => {
  const points = [
    { lat: 0, lon: 0 },
    { lat: 0, lon: 20 },
    { lat: 0, lon: 180 },
  ]

  it('picks the nearest visible point within the tolerance', () => {
    expect(hitTest(points, front, 0.01, 0.01, 0.1)).toBe(0)
    expect(hitTest(points, front, Math.sin((20 * Math.PI) / 180), 0, 0.05)).toBe(1)
    expect(hitTest(points, front, 0.17, 0, 0.3)).toBe(0)
    expect(hitTest(points, front, 0.18, 0, 0.3)).toBe(1)
  })

  it('misses empty space and never picks a point on the far side', () => {
    expect(hitTest(points, front, 0.7, 0.6, 0.1)).toBe(-1)
    expect(hitTest([{ lat: 0, lon: 180 }], front, 0, 0, 0.5)).toBe(-1)
    expect(hitTest([], front, 0, 0, 1)).toBe(-1)
  })
})

describe('globe arcs', () => {
  it('starts and ends on the two points and rises in between', () => {
    const a = { lat: 30, lon: 31 }
    const b = { lat: 40, lon: -98 }
    const arc = arcVectors(a, b, 24, 0.2)
    expect(arc).toHaveLength(25)
    const [ax, ay, az] = toVector(a)
    expect(arc[0]?.[0]).toBeCloseTo(ax)
    expect(arc[0]?.[1]).toBeCloseTo(ay)
    expect(arc[0]?.[2]).toBeCloseTo(az)
    const end = toVector(b)
    expect(arc[24]?.[0]).toBeCloseTo(end[0])
    const mid = arc[12] ?? [0, 0, 0]
    expect(Math.hypot(mid[0], mid[1], mid[2])).toBeCloseTo(1.2)
  })

  it('shows a lifted arc past the rim but not behind the disc', () => {
    expect(projectVector([0, 1.2, 0], front).visible).toBe(true)
    expect(projectVector([-1.2, 0, 0], front).visible).toBe(false)
  })

  it('handles the same point twice', () => {
    const arc = arcVectors(front, front, 4, 0.2)
    expect(arc.every((v) => v.every(Number.isFinite))).toBe(true)
  })
})

describe('land mask', () => {
  it('is a 72 by 36 grid', () => {
    const grid = landGrid()
    expect(grid).toHaveLength(36)
    expect(grid.every((row) => row.length === 72 && /^[#.]+$/.test(row))).toBe(true)
  })

  it('reads as Earth: land where the continents are, water where the oceans are', () => {
    const land: Array<[string, number, number]> = [['Cairo', 30, 31], ['Brazil', -10, -55], ['Australia', -25, 135], ['Siberia', 62, 100], ['USA', 40, -100], ['Congo', 0, 22], ['India', 22, 78], ['Antarctica', -85, 0], ['Greenland', 72, -40]]
    const water: Array<[string, number, number]> = [['mid Atlantic', 30, -40], ['Pacific', 0, -140], ['Indian Ocean', -30, 80], ['Southern Ocean', -57, 0], ['Arctic', 88, 0], ['North Pacific', 40, -160]]
    expect(land.filter(([, lat, lon]) => !isLand(lat, lon)).map(([name]) => name)).toEqual([])
    expect(water.filter(([, lat, lon]) => isLand(lat, lon)).map(([name]) => name)).toEqual([])
  })

  it('covers roughly the share of the globe that land does', () => {
    let land = 0
    let total = 0
    for (let lat = -89; lat < 90; lat += 2) {
      const weight = Math.cos((lat * Math.PI) / 180)
      for (let lon = -179; lon < 180; lon += 2) {
        total += weight
        if (isLand(lat, lon)) land += weight
      }
    }
    expect(land / total).toBeGreaterThan(0.22)
    expect(land / total).toBeLessThan(0.36)
  })

  it('rejects bad coordinates and wraps longitude', () => {
    expect(isLand(Number.NaN, 0)).toBe(false)
    expect(isLand(95, 0)).toBe(false)
    expect(isLand(30, 31 + 360)).toBe(true)
  })

  it('gives the canvas a bounded number of dots', () => {
    const dots = landDots()
    expect(dots.length % 2).toBe(0)
    expect(dots.length / 2).toBeGreaterThan(1200)
    expect(dots.length / 2).toBeLessThan(3200)
  })
})
