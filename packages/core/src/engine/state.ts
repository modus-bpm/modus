// Runtime state of the engine. Everything here is plain, serializable data so a
// simulation can be cloned (what-if scenarios), saved, or replayed, and so the
// same shapes can later be persisted by a server.

import type { Group, Id, Priority, ServiceDef, User, App } from '../model/types'

/**
 * Where a token is in its step:
 * - auto:       routing, or an automated call in flight
 * - queued:     waiting for a free slot on a service (or for the service to come back online)
 * - unassigned: at a people step, waiting to be assigned / fetched / handed out
 * - assigned:   in someone's basket
 * - working:    someone is working on it right now
 * - waiting:    on a timer
 * - joining:    a parallel branch waiting at a join for its siblings
 * - stuck:      can't continue until the map is fixed or an administrator steps in
 */
export type TokenState = 'auto' | 'queued' | 'unassigned' | 'assigned' | 'working' | 'waiting' | 'joining' | 'stuck'

/** A parallel split the token is part of; joins pair with the innermost frame. */
export interface ForkFrame {
  forkId: Id
  splitId: Id
}

/** A subflow the token is running inside; popped when the subflow ends. */
export interface CallFrame {
  callId: Id
  /** The subflow step in the calling workflow. */
  nodeId: Id
  /** The calling workflow. */
  workflowId: Id
  /** How many fork frames the token had when it entered (restored on return). */
  forkDepth: number
  /** When it entered the subflow step. */
  at: number
}

/** One thread of execution through the process. An item has one or more while active. */
export interface Token {
  id: Id
  objectId: Id
  workflowId: Id
  nodeId: Id
  enteredAt: number
  state: TokenState
  userId?: Id
  assignedAt?: number
  startedAt?: number
  /** Automated call / timer / person finishes at this sim minute. */
  dueAt?: number
  /** Outcome chosen on release that had no path; retried when the map is fixed. */
  pendingOutcomeId?: Id
  stuckReason?: string
  /** Why it is queued or joining (shown to people). */
  waitReason?: string
  forks: ForkFrame[]
  calls: CallFrame[]
  /** Service whose slot an in-flight automated call holds. */
  serviceId?: Id
  /** Live mode: the worker that claimed this job, and until when (sim minute). */
  workerId?: string
  leaseUntil?: number
  /**
   * Live mode: how many times a worker has taken a job on this branch. It only ever grows, so a
   * job's answer names the lease it was taken under, and one from an earlier lease is refused.
   */
  lease?: number
  /** Automated step: which attempt is running (retries). */
  attempt?: number
  /** Automated step being done by a person (automation failed or an administrator reassigned it). */
  manual?: boolean
  /** Escalation already fired at this step. */
  escalated?: boolean
}

export interface Attachment {
  name: string
  size: number
  kind: string
  /** Object URL for files uploaded in this browser session (not persisted). */
  url?: string
}

export type AuditKind =
  | 'created'
  | 'entered'
  | 'decision'
  | 'auto'
  | 'service'
  | 'assigned'
  | 'distributed'
  | 'fetched'
  | 'claimed'
  | 'started'
  | 'released'
  | 'reassigned'
  | 'delegated'
  | 'returned'
  | 'moved'
  | 'notify'
  | 'integration'
  | 'field'
  | 'split'
  | 'joined'
  | 'subflow'
  | 'waiting'
  | 'escalated'
  | 'manual'
  | 'withdrawn'
  | 'priority'
  | 'security'
  | 'completed'
  | 'stuck'

export interface AuditEntry {
  at: number
  kind: AuditKind
  nodeId?: Id
  tokenId?: Id
  userId?: Id
  actor?: string
  text: string
  comment?: string
  /** Fields whose values the text shows. Someone who may not see one of them reads `redacted` instead. */
  fieldIds?: Id[]
  redacted?: string
}

export interface SimObject {
  id: Id
  number: string
  typeId: Id
  /** The process workflow it was created in. */
  workflowId: Id
  data: Record<string, unknown>
  createdAt: number
  createdBy: string
  status: 'active' | 'completed' | 'rejected' | 'cancelled'
  completedAt?: number
  /** The end step it finished at. */
  endNodeId?: Id
  priority: Priority
  /** Due date for the whole item (sim minute), from the workflow's target time. */
  dueBy?: number
  /**
   * Flagged to go faster: ahead of every queue and basket (even urgent work),
   * tighter due dates and escalations, and routable via the `$expedited` rule attribute.
   */
  expedite?: { by: string; at: number; reason?: string }
  /** Active threads of execution (one per parallel branch). Empty once finished. */
  tokens: Token[]
  tokenSeq: number
  /** Steps the item has left, in order (field locks "after step X" use this). */
  passed: Id[]
  /**
   * How a scope (the whole item, or one subflow run) ended while other branches were
   * still running. When its last branch is later absorbed at a join, the scope
   * finishes this way. Keyed by call id, or "root".
   */
  scopeEnds?: Record<string, { result: 'completed' | 'rejected' | 'cancelled'; label: string; nodeId?: Id; outcome?: string }>
  /**
   * The workflow versions this item runs, by workflow id: its process from the
   * moment it is created, each subflow from the moment it first enters it.
   * Workflows not listed run their published version (or, unversioned, as drawn).
   */
  versions?: Record<Id, number>
  history: AuditEntry[]
}

export interface NodeStat {
  entered: number
  exited: number
  timeInStep: number
  waitTotal: number
  waitCount: number
}

export interface UserStat {
  completed: number
  busyMinutes: number
  currentId?: Id
}

export interface ServiceStat {
  inFlight: number
  calls: number
  ok: number
  failed: number
  busyMinutes: number
}

export interface ForkState {
  objectId: Id
  splitId: Id
  /** Branches started by the split. */
  expected: number
  /** Tokens waiting at the join. */
  arrived: Id[]
  /** Branches that finished somewhere else (an end step) and will never arrive. */
  ended: number
  /** The join already continued (any / N-of-M); later arrivals are absorbed. */
  closed: boolean
}

export interface FeedEntry {
  at: number
  objectId: Id
  number: string
  kind: AuditKind
  text: string
  comment?: string
  userId?: Id
  nodeId?: Id
}

export interface Flight {
  edgeId: Id
  objectId: Id
  reject: boolean
}

/**
 * The shape of a stored state and its items. Raise it when a release changes that shape in a way an
 * older release would misread, and bring older states up to it where they are loaded. A server
 * refuses a state stamped with a higher number than its own: a newer release wrote it.
 */
export const STATE_FORMAT = 1

/** A stored state written by a newer release than this one. */
export class StateTooNew extends Error {}

/** Refuse a state stored in a newer format than this release's. Unstamped states are format 1. */
export function checkStateFormat(format: number | undefined, appId: Id): void {
  if ((format ?? 1) <= STATE_FORMAT) return
  throw new StateTooNew(
    `The stored state of ${appId} is in format ${format}, written by a newer release of Modus BPM; this server reads format ${STATE_FORMAT} and older. ` +
      'Upgrade this server to the release that wrote it (or restore a backup from before the upgrade).',
  )
}

export interface SimState {
  appId: Id
  /** The format it was stored in (STATE_FORMAT when written); absent before formats were stamped. */
  format?: number
  clock: number
  rng: number
  seq: number
  objects: Record<Id, SimObject>
  activeIds: Id[]
  users: Record<Id, UserStat>
  nodeStats: Record<Id, NodeStat>
  edgeCounts: Record<Id, number>
  services: Record<Id, ServiceStat>
  forks: Record<Id, ForkState>
  forkSeq: number
  callSeq: number
  nextArrival: Record<Id, number>
  lastDistribution: Record<Id, number>
  rrCursor: Record<Id, number>
  feed: FeedEntry[]
  series: Array<{ t: number; wip: number; done: number }>
  /** Edge traversals since the UI last drained them; used to animate tokens. */
  flights: Flight[]
  arrivals: boolean
  created: number
  completed: number
  rejected: number
  cycleTotal: number
  /** Expedited items finished, and their total cycle time (to compare with normal work). */
  expFinished?: number
  expCycleTotal?: number
  /**
   * The server's creates sent with an `Idempotency-Key`, by caller and key: the item made, a hash of
   * the request, and when (epoch ms), kept for a day. The engine never reads it. Replaced whole,
   * never changed in place, so a copy of the state can share it.
   */
  createKeys?: Record<string, { itemId: Id; hash: string; at: number }>
}

/** Everything the engine needs from the design to run one application. */
export interface Ctx {
  app: App
  users: User[]
  groups: Group[]
  services?: ServiceDef[]
  /**
   * People driven by a real person in the Workspace instead of the simulation:
   * their baskets fill as usual, but nothing is started or released for them.
   */
  manualUserIds?: Id[]
  /**
   * Live mode (the server): no simulated arrivals or people, nobody is worked or
   * dispatched automatically, and service-bound automated steps become jobs that
   * external workers poll and complete (pollJobs / completeJob / failJob).
   */
  live?: boolean
}

export const ADMIN = 'Administrator'

export function newSim(appId: Id, seed = 20261005): SimState {
  return {
    appId,
    clock: 0,
    rng: seed,
    seq: 0,
    objects: {},
    activeIds: [],
    users: {},
    nodeStats: {},
    edgeCounts: {},
    services: {},
    forks: {},
    forkSeq: 0,
    callSeq: 0,
    nextArrival: {},
    lastDistribution: {},
    rrCursor: {},
    feed: [],
    series: [{ t: 0, wip: 0, done: 0 }],
    flights: [],
    arrivals: true,
    created: 0,
    completed: 0,
    rejected: 0,
    cycleTotal: 0,
  }
}

const each = <T>(r: Record<string, T>, copy: (v: T) => T): Record<string, T> => {
  const out: Record<string, T> = {}
  for (const k in r) out[k] = copy(r[k]!)
  return out
}

// changedItems compares exactly these levels (COPIED below): keep the two in step.
const copyObject = (o: SimObject): SimObject => ({
  ...o,
  data: { ...o.data },
  tokens: o.tokens.map((t) => ({ ...t, forks: t.forks.slice(), calls: t.calls.slice() })),
  passed: o.passed.slice(),
  history: o.history.slice(),
  ...(o.scopeEnds && { scopeEnds: { ...o.scopeEnds } }),
  ...(o.versions && { versions: { ...o.versions } }),
})

/**
 * A state made from another by changing only some of its items: the copy `copyState` makes (the items
 * in flight, then any finished one a command takes with `own`, and new ones), or the state `withChanges`
 * rebuilds (the items storage wrote). Every other item is the base's own object, unchanged, so finding
 * what changed looks at these alone, and a command costs what it touches, not every item ever made.
 */
// The base is held weakly: a server keeps each committed state, and a strong link would keep every
// state before it alive too.
const derived = new WeakMap<SimState, { base: WeakRef<SimState>; owned: Set<Id> }>()

/** The items `after` may hold changed from `before`, when it was made from it; undefined when nothing says. */
export function itemsChangedSince(before: SimState, after: SimState): ReadonlySet<Id> | undefined {
  const d = derived.get(after)
  return d && d.base.deref() === before ? d.owned : undefined
}

/**
 * A copy of the state for a command to change, much cheaper than a deep clone: everything the engine
 * changes in place is copied, and what it only ever adds or replaces whole is shared (audit and feed
 * entries, series points, flights, field values and line-item rows, fork and call frames, the
 * expedite flag). Finished items are shared whole: the engine never touches them, and the few
 * commands that change one (an administrator's correction, a requester's priority) take a copy of
 * it first with `own`. The original stays as it was, so `changesBetween(original, copy)` reports what
 * the command did, and `changedItems` which items it changed.
 */
export function copyState(s: SimState): SimState {
  const objects = { ...s.objects }
  const owned = new Set<Id>()
  for (const id of s.activeIds) {
    const o = s.objects[id]
    if (!o) continue
    objects[id] = copyObject(o)
    owned.add(id)
  }
  const out: SimState = {
    ...s,
    objects,
    activeIds: s.activeIds.slice(),
    users: each(s.users, (u) => ({ ...u })),
    nodeStats: each(s.nodeStats, (n) => ({ ...n })),
    edgeCounts: { ...s.edgeCounts },
    services: each(s.services, (v) => ({ ...v })),
    forks: each(s.forks, (f) => ({ ...f, arrived: f.arrived.slice() })),
    nextArrival: { ...s.nextArrival },
    lastDistribution: { ...s.lastDistribution },
    rrCursor: { ...s.rrCursor },
    feed: s.feed.slice(),
    series: s.series.slice(),
    flights: s.flights.slice(),
  }
  derived.set(out, { base: new WeakRef(s), owned })
  return out
}

/**
 * The item, for a command to change: in a copy, a finished item is still the original's, so it is
 * copied first. Every change to an item that may have finished goes through here.
 */
export function own(sim: SimState, id: Id): SimObject | undefined {
  const o = sim.objects[id]
  const d = derived.get(sim)
  if (!o || !d || d.owned.has(id)) return o
  d.owned.add(id)
  return (sim.objects[id] = copyObject(o))
}

/** Add a new item to the state. Every new item goes through here, so a copy knows to report it. */
export function addObject(sim: SimState, obj: SimObject): void {
  sim.objects[obj.id] = obj
  derived.get(sim)?.owned.add(obj.id)
}

/** The parts of an item copyState copies (compared level by level), as opposed to fields compared as they are. */
const COPIED = new Set(['data', 'tokens', 'passed', 'history', 'scopeEnds', 'versions'])
const FRAMES = new Set(['forks', 'calls'])

/** A field of one differs from the other's by `===`, or one has a key the other doesn't. */
function differs(a: object, b: object, skip?: Set<string>): boolean {
  const x = a as Record<string, unknown>
  const y = b as Record<string, unknown>
  let keys = 0
  for (const k in x) {
    keys++
    if (!skip?.has(k) && x[k] !== y[k]) return true
  }
  for (const _ in y) keys--
  return keys !== 0
}

const sameItems = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((v, i) => v === b[i])
const sameRecord = (a: object | undefined, b: object | undefined) => a === b || (!!a && !!b && !differs(a, b))

function itemChanged(was: SimObject, now: SimObject): boolean {
  if (differs(now, was, COPIED) || differs(now.data, was.data) || !sameItems(now.passed, was.passed) || !sameItems(now.history, was.history)) return true
  if (!sameRecord(now.scopeEnds, was.scopeEnds) || !sameRecord(now.versions, was.versions)) return true
  if (now.tokens.length !== was.tokens.length) return true
  return now.tokens.some((t, i) => {
    const u = was.tokens[i]!
    return differs(t, u, FRAMES) || !sameItems(t.forks, u.forks) || !sameItems(t.calls, u.calls)
  })
}

/**
 * The items a command changed, new ones included in the order they were created: `after` must be
 * `copyState(before)` after the command (or `withChanges(before, …)`, or a deep clone). What copyState
 * shares is never changed in place (copy.test.ts holds the engine to that), so comparing the copied
 * levels by `===` finds every change without serializing anything, and only the items the copy owns
 * are looked at. Items are never removed: storage keeps them for good, so a command that removes one
 * throws.
 */
export function changedItems(before: SimState, after: SimState): Id[] {
  const owned = itemsChangedSince(before, after)
  if (owned) {
    // Only the items the copy owns can differ: the rest are the original's own objects.
    const out: Id[] = []
    for (const id of owned) {
      const now = after.objects[id]
      if (!now) throw new Error('A command removed an item from the state; items are kept for good.')
      const was = before.objects[id]
      if (!was || itemChanged(was, now)) out.push(id)
    }
    return out
  }
  const out: Id[] = []
  let kept = 0
  for (const id in after.objects) {
    const was = before.objects[id]
    if (was) kept++
    if (!was || itemChanged(was, after.objects[id]!)) out.push(id)
  }
  let had = 0
  for (const _ in before.objects) had++
  if (kept !== had) throw new Error('A command removed an item from the state; items are kept for good.')
  return out
}

/** What storage hands back of an application since a version the caller holds. */
export interface StateChanges {
  /** The application's state without its items (`objects` is empty). */
  state: SimState
  /** The items written since, in `objects` order. */
  objects: SimObject[]
}

/** The state `base` becomes with `changes`: their rest, base's items with the newer ones replaced and new ones appended. */
export function withChanges(base: SimState | undefined, changes: StateChanges): SimState {
  const objects: Record<Id, SimObject> = { ...base?.objects }
  for (const o of changes.objects) objects[o.id] = o
  const out = { ...changes.state, objects }
  if (base) derived.set(out, { base: new WeakRef(base), owned: new Set(changes.objects.map((o) => o.id)) })
  return out
}

/** The state without its items, as storage keeps it beside them. */
export const withoutItems = (s: SimState): SimState => ({ ...s, objects: {} })

export const PRIORITY_RANK: Record<Priority, number> = { low: 0, normal: 1, high: 2, urgent: 3 }

/** How urgent an item is for ordering work: expedited items outrank even urgent ones. */
export function urgencyRank(obj: Pick<SimObject, 'priority' | 'expedite'> | undefined): number {
  if (!obj) return PRIORITY_RANK.normal
  return obj.expedite ? 4 : PRIORITY_RANK[obj.priority]
}
export const PRIORITIES: Priority[] = ['low', 'normal', 'high', 'urgent']

/** Work order everywhere: most urgent first, then oldest. */
export function byUrgency(when: (t: Token) => number, objectOf: (t: Token) => SimObject | undefined) {
  return (a: Token, b: Token) => {
    return urgencyRank(objectOf(b)) - urgencyRank(objectOf(a)) || when(a) - when(b)
  }
}
