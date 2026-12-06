import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { memoryStorage } from './adapters/memory'
import { buildServer } from './http'
import { Runtime } from './runtime'

// What an operator watches, in Prometheus's text format: commands, items, work, jobs, the clock
// and the process. Administrators only, and never anything of an item's data.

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

const as = (user: string) => ({ 'x-user-id': user })
const ADMIN = 'u_avery'
const scrape = async () => {
  const r = await api.inject({ method: 'GET', url: '/api/metrics', headers: as(ADMIN) })
  expect(r.statusCode).toBe(200)
  return r.body
}
/** The value of one sample, by its name and labels as written. */
const sample = (text: string, series: string) => {
  const line = text.split('\n').find((l) => l.startsWith(`${series} `))
  return line === undefined ? undefined : Number(line.slice(series.length + 1))
}
const createInvoice = (invno: string) =>
  api.inject({ method: 'POST', url: '/api/apps/app_invoice/items', headers: as('u_maya'), payload: { workflowId: 'w_invoice', data: { f_invno: invno, f_vendor: 'l_vendors_0', f_lines: [{ id: 'r', c_desc: 'Toner', c_qty: 1, c_price: 50 }] } } })

describe('/api/metrics', () => {
  it('answers administrators in Prometheus’s text format, every metric described', async () => {
    const r = await api.inject({ method: 'GET', url: '/api/metrics', headers: as(ADMIN) })
    expect(r.statusCode).toBe(200)
    expect(r.headers['content-type']).toMatch(/^text\/plain; version=0\.0\.4/)
    const names = new Set(r.body.split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split(/[{ ]/)[0]!.replace(/_(bucket|sum|count)$/, '')))
    for (const name of names) {
      expect(r.body).toContain(`# HELP ${name} `)
      expect(r.body).toContain(`# TYPE ${name} `)
    }
    expect(sample(r.body, 'modus_build_info{version="0.2.0"}')).toBe(1)
    expect(sample(r.body, 'process_resident_memory_bytes')).toBeGreaterThan(0)
    expect(sample(r.body, 'modus_items{app="app_invoice",status="active"}')).toBe(0)
  })

  it('is refused to anyone but an administrator', async () => {
    expect((await api.inject({ method: 'GET', url: '/api/metrics' })).statusCode).toBe(401)
    expect((await api.inject({ method: 'GET', url: '/api/metrics', headers: as('u_maya') })).statusCode).toBe(403)
  })

  it('counts commands and items, and the work and jobs waiting', async () => {
    const before = await scrape()
    const commands = sample(before, 'modus_commands_total{app="app_invoice",kind="command"}') ?? 0
    expect((await createInvoice('MET-1')).statusCode).toBe(201)
    const after = await scrape()
    expect(sample(after, 'modus_commands_total{app="app_invoice",kind="command"}')).toBe(commands + 1)
    expect(sample(after, 'modus_command_seconds_count{app="app_invoice",kind="command"}')).toBe(commands + 1)
    expect(sample(after, 'modus_command_seconds_bucket{app="app_invoice",kind="command",le="+Inf"}')).toBe(commands + 1)
    expect(sample(after, 'modus_items{app="app_invoice",status="active"}')).toBe(1)
    expect(sample(after, 'modus_items_held{app="app_invoice"}')).toBe(1)
    // The new invoice waits for the ERP match: an open job, until a worker takes it.
    expect(sample(after, 'modus_jobs{app="app_invoice",service="svc_erp",state="open"}')).toBe(1)
    await api.inject({ method: 'POST', url: '/api/jobs/poll', headers: as(ADMIN), payload: { serviceId: 'svc_erp', workerId: 'w', max: 1 } })
    const leased = await scrape()
    expect(sample(leased, 'modus_jobs{app="app_invoice",service="svc_erp",state="open"}')).toBe(0)
    expect(sample(leased, 'modus_jobs{app="app_invoice",service="svc_erp",state="leased"}')).toBe(1)
    expect(sample(leased, 'modus_state_version{app="app_invoice"}')).toBeGreaterThan(0)
  })

  it('counts a refused or failed command as a failure', async () => {
    const before = await scrape()
    const failures = sample(before, 'modus_command_failures_total{app="app_invoice",kind="command"}') ?? 0
    // Refused by the command's own checks: answered, not failed.
    expect((await api.inject({ method: 'POST', url: '/api/apps/app_invoice/items', headers: as('u_carmen'), payload: { workflowId: 'w_invoice', data: {} } })).statusCode).toBe(403)
    await expect(rt.run('app_invoice', () => { throw new Error('boom') })).rejects.toThrow('boom')
    expect(sample(await scrape(), 'modus_command_failures_total{app="app_invoice",kind="command"}')).toBe(failures + 1)
  })

  it('counts nothing for an application that doesn’t exist, so made-up ids can’t add series', async () => {
    for (const id of ['app_nope_1', 'app_nope_2']) {
      await api.inject({ method: 'POST', url: `/api/apps/${id}/items`, headers: as('u_maya'), payload: { workflowId: 'w_invoice', data: {} } })
      await expect(rt.run(id, () => undefined)).rejects.toThrow()
    }
    const text = await scrape()
    expect(text).not.toContain('app_nope')
    expect(rt.commandStats.entries().map((e) => e.appId)).not.toContain('app_nope_1')
  })

  it('never shows anything of an item', async () => {
    await createInvoice('MET-SECRET-77')
    const text = await scrape()
    expect(text).not.toContain('MET-SECRET-77')
    expect(text).not.toContain('Toner')
    expect(text).not.toMatch(/INV-\d/)
  })
})
