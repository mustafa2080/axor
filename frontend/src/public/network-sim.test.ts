import { describe, expect, it } from 'vitest'
import { FRAME_MS, MAX_STEP_SECONDS, NODE_LIMITS, backingSize, createNodes, frameDue, linksOf, nodeCountFor, parallaxOffset, stepNodes } from './network-sim.ts'

/** A fixed generator, so the test is the same on every run. */
function seeded(seed = 7): () => number {
  let state = seed
  return () => {
    state = (state * 16807) % 2147483647
    return (state - 1) / 2147483646
  }
}

describe('network simulation', () => {
  it('creates nodes inside the unit square with small speeds', () => {
    const nodes = createNodes(40, seeded())
    expect(nodes).toHaveLength(40)
    for (const node of nodes) {
      expect(node.x).toBeGreaterThanOrEqual(0)
      expect(node.x).toBeLessThanOrEqual(1)
      expect(node.y).toBeGreaterThanOrEqual(0)
      expect(node.y).toBeLessThanOrEqual(1)
      expect(Math.abs(node.vx)).toBeLessThanOrEqual(0.012)
      expect(Math.abs(node.vy)).toBeLessThanOrEqual(0.012)
    }
    expect(createNodes(-3, seeded())).toEqual([])
    expect(createNodes(2.9, seeded())).toHaveLength(2)
  })

  it('moves each node by its speed and never mutates the input', () => {
    const before = [{ x: 0.5, y: 0.5, vx: 0.1, vy: -0.2 }]
    const after = stepNodes(before, 0.05)
    expect(after[0]?.x).toBeCloseTo(0.505)
    expect(after[0]?.y).toBeCloseTo(0.49)
    expect(before[0]).toEqual({ x: 0.5, y: 0.5, vx: 0.1, vy: -0.2 })
  })

  it('bounces off every edge and stays inside the square', () => {
    const edge = stepNodes(
      [
        { x: 0.999, y: 0.5, vx: 0.5, vy: 0 },
        { x: 0.001, y: 0.5, vx: -0.5, vy: 0 },
        { x: 0.5, y: 0.999, vx: 0, vy: 0.5 },
        { x: 0.5, y: 0.001, vx: 0, vy: -0.5 },
      ],
      0.1,
    )
    expect(edge.map((node) => [node.x, node.y, node.vx, node.vy])).toEqual([
      [1, 0.5, -0.5, 0],
      [0, 0.5, 0.5, 0],
      [0.5, 1, 0, -0.5],
      [0.5, 0, 0, 0.5],
    ])
    let nodes = createNodes(30, seeded(11))
    for (let frame = 0; frame < 5000; frame += 1) nodes = stepNodes(nodes, 0.1)
    for (const node of nodes) {
      expect(node.x).toBeGreaterThanOrEqual(0)
      expect(node.x).toBeLessThanOrEqual(1)
      expect(node.y).toBeGreaterThanOrEqual(0)
      expect(node.y).toBeLessThanOrEqual(1)
    }
  })

  it('caps a long pause so nodes do not jump, and ignores a bad time step', () => {
    const node = { x: 0.5, y: 0.5, vx: 0.1, vy: 0.1 }
    expect(stepNodes([node], 60)[0]?.x).toBeCloseTo(0.5 + 0.1 * MAX_STEP_SECONDS)
    expect(stepNodes([node], Number.NaN)[0]).toEqual(node)
    expect(stepNodes([node], -1)[0]).toEqual(node)
  })

  it('links only nodes that are close, stronger when closer, each pair once', () => {
    const nodes = [
      { x: 0.1, y: 0.1, vx: 0, vy: 0 },
      { x: 0.15, y: 0.1, vx: 0, vy: 0 },
      { x: 0.9, y: 0.9, vx: 0, vy: 0 },
    ]
    const links = linksOf(nodes, 1000, 500, 150)
    expect(links).toHaveLength(1)
    expect(links[0]?.a).toBe(0)
    expect(links[0]?.b).toBe(1)
    expect(links[0]?.strength).toBeCloseTo(1 - 50 / 150)
    expect(linksOf(nodes, 1000, 500, 0)).toEqual([])
    const far = linksOf(nodes, 1000, 500, 5000)
    expect(far).toHaveLength(3)
    for (const link of far) {
      expect(link.strength).toBeGreaterThan(0)
      expect(link.strength).toBeLessThanOrEqual(1)
    }
  })

  it('sizes the node count by area within fixed limits', () => {
    expect(nodeCountFor(390, 600)).toBe(NODE_LIMITS.min)
    expect(nodeCountFor(1440, 720)).toBe(47)
    expect(nodeCountFor(4000, 2000)).toBe(NODE_LIMITS.max)
    expect(nodeCountFor(0, 0)).toBe(NODE_LIMITS.min)
    expect(nodeCountFor(Number.NaN, 100)).toBe(NODE_LIMITS.min)
  })

  it('draws at most 30 frames a second', () => {
    expect(FRAME_MS).toBeCloseTo(33.33, 1)
    expect(frameDue(1000, 990)).toBe(false)
    expect(frameDue(1034, 1000)).toBe(true)
  })

  it('turns the pointer position into a small bounded offset', () => {
    expect(parallaxOffset(0.5)).toBe(0)
    expect(parallaxOffset(0, 14)).toBe(-14)
    expect(parallaxOffset(1, 14)).toBe(14)
    expect(parallaxOffset(9, 14)).toBe(14)
    expect(parallaxOffset(Number.NaN)).toBe(0)
  })

  it('caps the device pixel ratio at 2', () => {
    expect(backingSize(800, 400, 3)).toEqual({ width: 1600, height: 800, ratio: 2 })
    expect(backingSize(800, 400, 1.5)).toEqual({ width: 1200, height: 600, ratio: 1.5 })
    expect(backingSize(800, 400, 0.5)).toEqual({ width: 800, height: 400, ratio: 1 })
    expect(backingSize(0, 0, Number.NaN)).toEqual({ width: 1, height: 1, ratio: 1 })
  })
})
