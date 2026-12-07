import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { memoryStorage } from './adapters/memory'
import { buildServer } from './http'
import { Runtime } from './runtime'

// A request the server can't read is the caller's mistake: a 400 or 413 that says what is wrong,
// never a 500.

let rt: Runtime
let api: FastifyInstance

beforeAll(async () => {
  process.env.NODE_ENV = 'test'
  rt = await Runtime.create({ storage: memoryStorage() })
  api = buildServer(rt)
})

afterAll(async () => {
  await api.close()
  await rt.stop()
})

const post = (payload: string) =>
  api.inject({ method: 'POST', url: '/api/apps/app_invoice/items', headers: { 'x-user-id': 'u_maya', 'content-type': 'application/json' }, payload })

describe('requests the server can’t read', () => {
  it('answers 400 for a body that isn’t JSON', async () => {
    const r = await post('{"workflowId": "w_invoice",')
    expect(r.statusCode).toBe(400)
    expect(r.json()).toMatchObject({ ok: false, error: expect.stringMatching(/isn’t valid JSON/) })
  })

  it('answers 400 for an empty body sent as JSON', async () => {
    const r = await post('')
    expect(r.statusCode).toBe(400)
    expect(r.json()).toMatchObject({ ok: false, error: expect.stringMatching(/empty/) })
  })

  it('answers 413 for a JSON body over the limit, naming that limit, not the file one', async () => {
    const r = await post(JSON.stringify({ workflowId: 'w_invoice', data: { f_invno: 'x'.repeat(1_100_000) } }))
    expect(r.statusCode).toBe(413)
    expect(r.json().error).toMatch(/1 MB/)
    expect(r.json().error).not.toMatch(/file/)
  })
})
