import { describe, expect, it } from 'vitest'
import { createEmitter } from './bridge'

interface TestEvents extends Record<string, unknown> {
  ping: number
  pong: string
}

describe('typed event emitter (bridge)', () => {
  it('delivers payloads to subscribers', () => {
    const emitter = createEmitter<TestEvents>()
    const received: number[] = []
    emitter.on('ping', (n) => received.push(n))
    emitter.emit('ping', 1)
    emitter.emit('ping', 2)
    expect(received).toEqual([1, 2])
  })

  it('stops delivering after the returned unsubscribe function is called', () => {
    const emitter = createEmitter<TestEvents>()
    const received: number[] = []
    const off = emitter.on('ping', (n) => received.push(n))
    emitter.emit('ping', 1)
    off()
    emitter.emit('ping', 2)
    expect(received).toEqual([1])
  })

  it('stops delivering after off()', () => {
    const emitter = createEmitter<TestEvents>()
    const received: string[] = []
    const listener = (s: string) => {
      received.push(s)
    }
    emitter.on('pong', listener)
    emitter.off('pong', listener)
    emitter.emit('pong', 'x')
    expect(received).toEqual([])
  })

  it('survives a listener unsubscribing another during emit', () => {
    const emitter = createEmitter<TestEvents>()
    const calls: string[] = []
    let offB: () => void = () => {}
    emitter.on('ping', () => {
      calls.push('a')
      offB()
    })
    offB = emitter.on('ping', () => {
      calls.push('b')
    })
    emitter.emit('ping', 1) // iteration over a copy: b still sees THIS emit
    emitter.emit('ping', 2) // ...but not the next one
    expect(calls).toEqual(['a', 'b', 'a'])
  })

  it('ignores emits with no listeners', () => {
    const emitter = createEmitter<TestEvents>()
    expect(() => emitter.emit('ping', 1)).not.toThrow()
  })
})
