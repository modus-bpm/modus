// Prometheus metrics for one server (GET /api/metrics, administrators only): what an operator watches
// to run a deployment. Commands and how long they take, items, the work and jobs waiting, how far
// behind the clock is, and the process's memory and CPU. Never anything of an item's data: only
// counts, labeled by application, service and state.

import { activeTokens, openJob } from '@modus-bpm/core'
import pkg from '../package.json' with { type: 'json' }
import type { Runtime } from './runtime'

/** Upper bounds, in seconds, of the command-duration histogram's buckets. */
const BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10]

/** `command`: a request's command. `tick`: the clock moving on its own. */
export type CommandKind = 'command' | 'tick'

interface Timing {
  count: number
  failed: number
  sum: number
  /** How many fell in each bucket (not cumulative; rendered cumulative). */
  buckets: number[]
}

/** Commands per application and kind: how many, how many threw, and how long they took. */
export class CommandStats {
  private readonly timings = new Map<string, Timing>()

  record(appId: string, kind: CommandKind, seconds: number, ok: boolean) {
    const key = `${appId}\n${kind}`
    let t = this.timings.get(key)
    if (!t) this.timings.set(key, (t = { count: 0, failed: 0, sum: 0, buckets: BUCKETS.map(() => 0) }))
    t.count++
    if (!ok) t.failed++
    t.sum += seconds
    const i = BUCKETS.findIndex((b) => seconds <= b)
    if (i >= 0) t.buckets[i]!++
  }

  entries(): Array<{ appId: string; kind: CommandKind; timing: Timing }> {
    return [...this.timings].map(([key, timing]) => {
      const [appId, kind] = key.split('\n') as [string, CommandKind]
      return { appId, kind, timing }
    })
  }
}

const escape = (v: string) => v.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')
const labels = (l: Record<string, string>) => {
  const parts = Object.entries(l).map(([k, v]) => `${k}="${escape(v)}"`)
  return parts.length ? `{${parts.join(',')}}` : ''
}

/** Builds the exposition text: each metric's HELP and TYPE, then its samples. */
class Exposition {
  private readonly lines: string[] = []

  metric(name: string, type: 'counter' | 'gauge' | 'histogram', help: string, samples: Array<[Record<string, string>, number]>) {
    this.lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`)
    for (const [l, v] of samples) this.lines.push(`${name}${labels(l)} ${Number.isFinite(v) ? v : 0}`)
  }

  histogram(name: string, help: string, series: Array<{ labels: Record<string, string>; timing: Timing }>) {
    this.lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} histogram`)
    for (const { labels: l, timing } of series) {
      let cumulative = 0
      BUCKETS.forEach((b, i) => {
        cumulative += timing.buckets[i]!
        this.lines.push(`${name}_bucket${labels({ ...l, le: String(b) })} ${cumulative}`)
      })
      this.lines.push(`${name}_bucket${labels({ ...l, le: '+Inf' })} ${timing.count}`)
      this.lines.push(`${name}_sum${labels(l)} ${timing.sum}`)
      this.lines.push(`${name}_count${labels(l)} ${timing.count}`)
    }
  }

  text() {
    return `${this.lines.join('\n')}\n`
  }
}

/** The server's metrics now, in Prometheus's text format (version 0.0.4). */
export function renderMetrics(rt: Runtime): string {
  const out = new Exposition()
  const apps = rt.design.apps.map((a) => a.id)

  out.metric('modus_build_info', 'gauge', 'The running release, as a label.', [[{ version: pkg.version }, 1]])

  const known = new Set(apps)
  const commands = rt.commandStats.entries().filter((c) => known.has(c.appId))
  out.metric('modus_commands_total', 'counter', 'Commands run since the server started, by application and kind (command: a request; tick: the clock).', commands.map((c) => [{ app: c.appId, kind: c.kind }, c.timing.count]))
  out.metric('modus_command_failures_total', 'counter', 'Commands that threw (storage unavailable, a bug), as opposed to ones the engine answered or refused.', commands.map((c) => [{ app: c.appId, kind: c.kind }, c.timing.failed]))
  out.histogram('modus_command_seconds', 'How long a command took once its turn came: catching the clock up, the command and the commit.', commands.map((c) => ({ labels: { app: c.appId, kind: c.kind }, timing: c.timing })))

  const items: Array<[Record<string, string>, number]> = []
  const finished: Array<[Record<string, string>, number]> = []
  const held: Array<[Record<string, string>, number]> = []
  const work: Array<[Record<string, string>, number]> = []
  const jobs: Array<[Record<string, string>, number]> = []
  const version: Array<[Record<string, string>, number]> = []
  const clock: Array<[Record<string, string>, number]> = []
  const behind: Array<[Record<string, string>, number]> = []
  const now = Date.now()
  for (const app of apps) {
    const sim = rt.state(app)
    items.push([{ app, status: 'active' }, sim.activeIds.length])
    finished.push([{ app, result: 'completed' }, sim.completed], [{ app, result: 'rejected' }, sim.rejected])
    let n = 0
    for (const _ in sim.objects) n++
    held.push([{ app }, n])
    const byState = new Map<string, number>()
    const byJob = new Map<string, { open: number; leased: number }>()
    const at = rt.clockNow(app)
    for (const t of activeTokens(sim)) {
      byState.set(t.state, (byState.get(t.state) ?? 0) + 1)
      if (t.state !== 'auto' || t.manual || !t.serviceId) continue
      const j = byJob.get(t.serviceId) ?? { open: 0, leased: 0 }
      if (openJob(sim, t, t.serviceId, at)) j.open++
      else j.leased++
      byJob.set(t.serviceId, j)
    }
    for (const [state, count] of [...byState].sort()) work.push([{ app, state }, count])
    for (const service of (rt.design.services ?? []).map((s) => s.id)) {
      const j = byJob.get(service) ?? { open: 0, leased: 0 }
      jobs.push([{ app, service, state: 'open' }, j.open], [{ app, service, state: 'leased' }, j.leased])
    }
    version.push([{ app }, rt.version(app)])
    clock.push([{ app }, sim.clock])
    const ticked = rt.tickedAt(app)
    if (ticked !== undefined) behind.push([{ app }, Math.max(0, now - ticked) / 1000])
  }
  out.metric('modus_items', 'gauge', 'Items in flight.', items)
  out.metric('modus_items_finished_total', 'counter', 'Items finished over the application’s life, by result.', finished)
  out.metric('modus_items_held', 'gauge', 'Items this server holds in memory, finished ones included.', held)
  out.metric('modus_branches', 'gauge', 'Branches of items in flight, by state (assigned, unassigned, queued, working, auto, waiting, joining, stuck).', work)
  out.metric('modus_jobs', 'gauge', 'Automated calls waiting for a worker (open) or taken by one (leased), by service.', jobs)
  out.metric('modus_state_version', 'gauge', 'The version of the application’s state this server holds.', version)
  out.metric('modus_clock_minutes', 'gauge', 'The application’s clock, in application minutes.', clock)
  out.metric('modus_clock_behind_seconds', 'gauge', 'Seconds since the clock this server holds was last committed (high on a quiet application, or when the clock stopped).', behind)

  const mem = process.memoryUsage()
  const cpu = process.cpuUsage()
  out.metric('process_resident_memory_bytes', 'gauge', 'Resident memory size in bytes.', [[{}, mem.rss]])
  out.metric('nodejs_heap_used_bytes', 'gauge', 'V8 heap in use, in bytes.', [[{}, mem.heapUsed]])
  out.metric('nodejs_heap_total_bytes', 'gauge', 'V8 heap allocated, in bytes.', [[{}, mem.heapTotal]])
  out.metric('process_cpu_seconds_total', 'counter', 'User and system CPU time spent, in seconds.', [[{}, (cpu.user + cpu.system) / 1e6]])
  out.metric('process_start_time_seconds', 'gauge', 'When the process started, in seconds since the epoch.', [[{}, Math.round(now / 1000 - process.uptime())]])
  return out.text()
}
