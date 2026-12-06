import type { FastifyInstance } from 'fastify'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { memoryStorage } from './adapters/memory'
import { buildServer } from './http'
import type { Storage } from './ports'
import { Runtime } from './runtime'

// A create sent again with the same Idempotency-Key (a retry after a dropped connection) makes
// one item, not two.

let storage: Storage
let rt: Runtime
let api: FastifyInstance

beforeAll(async () => {
  process.env.NODE_ENV = 'test'
  storage = memoryStorage()
  rt = await Runtime.create({ storage })
  api = buildServer(rt)
})

afterAll(async () => {
  await api.close()
  await rt.stop()
})

afterEach(() => void vi.useRealTimers())

const invoice = (invno: string) => ({ workflowId: 'w_invoice', data: { f_invno: invno, f_lines: [{ id: 'r', c_desc: 'Paper', c_qty: 1, c_price: 10 }] } })
const create = (server: FastifyInstance, payload: object, headers: Record<string, string> = {}, user = 'u_maya') =>
  server.inject({ method: 'POST', url: '/api/apps/app_invoice/items', headers: { 'x-user-id': user, ...headers }, payload })
const made = (r: { json(): unknown }) => (r.json() as { value: { id: string; number: string } }).value

describe('creating with an Idempotency-Key', () => {
  it('makes one item however often the same request is sent', async () => {
    const first = await create(api, invoice('IDEM-1'), { 'idempotency-key': 'order-7731' })
    expect(first.statusCode).toBe(201)
    expect(first.headers['idempotent-replayed']).toBeUndefined()
    const again = await create(api, invoice('IDEM-1'), { 'idempotency-key': 'order-7731' })
    expect(again.statusCode).toBe(201)
    expect(again.headers['idempotent-replayed']).toBe('true')
    expect(made(again)).toMatchObject({ id: made(first).id, number: made(first).number })
    // The retry used up no number: the next item is the one after.
    const next = made(await create(api, invoice('IDEM-2')))
    expect(Number(next.number.replace(/\D/g, ''))).toBe(Number(made(first).number.replace(/\D/g, '')) + 1)
  })

  it('refuses the same key with a different request', async () => {
    expect((await create(api, invoice('IDEM-3'), { 'idempotency-key': 'order-7732' })).statusCode).toBe(201)
    const other = await create(api, invoice('IDEM-4'), { 'idempotency-key': 'order-7732' })
    expect(other.statusCode).toBe(422)
    expect(other.json()).toMatchObject({ ok: false, error: expect.stringMatching(/already used for a different request/) })
  })

  it('keeps each caller’s keys apart', async () => {
    const maya = made(await create(api, invoice('IDEM-5'), { 'idempotency-key': 'shared-key' }, 'u_maya'))
    const other = await create(api, invoice('IDEM-5'), { 'idempotency-key': 'shared-key' }, 'u_avery')
    expect(other.statusCode).toBe(201)
    expect(other.headers['idempotent-replayed']).toBeUndefined()
    expect(made(other).id).not.toBe(maya.id)
  })

  it('refuses a key that is empty, too long or not plain text', async () => {
    for (const key of ['', 'x'.repeat(256), 'has space', 'tab\tkey']) expect((await create(api, invoice('IDEM-6'), { 'idempotency-key': key })).statusCode).toBe(400)
  })

  it('is answered by every server on the same storage', async () => {
    const first = made(await create(api, invoice('IDEM-7'), { 'idempotency-key': 'order-7733' }))
    const other = await Runtime.create({ storage })
    const second = buildServer(other)
    try {
      const again = await create(second, invoice('IDEM-7'), { 'idempotency-key': 'order-7733' })
      expect(again.headers['idempotent-replayed']).toBe('true')
      expect(made(again).id).toBe(first.id)
    } finally {
      await second.close()
      await other.stop()
    }
  })

  it('forgets a key after a day', async () => {
    const first = made(await create(api, invoice('IDEM-8'), { 'idempotency-key': 'order-7734' }))
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 25 * 60 * 60_000)
    const later = await create(api, invoice('IDEM-8'), { 'idempotency-key': 'order-7734' })
    expect(later.statusCode).toBe(201)
    expect(later.headers['idempotent-replayed']).toBeUndefined()
    expect(made(later).id).not.toBe(first.id)
  })
})
