import { describe, expect, it } from 'vitest'
import { startingDesign } from './seed'
import { seedServices } from './seed-services'
import { seedTemplates } from './seed-templates'

// What a server started without the sample data begins with: none of the sample organization,
// and still the starter templates, so nobody starts from a blank page.

describe('the starting design', () => {
  const d = startingDesign()

  it('has no applications, people or groups', () => {
    expect(d.apps).toEqual([])
    expect(d.users).toEqual([])
    expect(d.groups).toEqual([])
    expect(d.theme).toBeUndefined()
  })

  it('keeps the starter templates, and only the services they call, so a template routes on their outputs', () => {
    expect(d.templates.map((t) => t.id)).toEqual(seedTemplates().map((t) => t.id))
    const called = new Set(d.templates.flatMap((t) => t.nodes.flatMap((n) => (n.type === 'auto' && n.data.serviceId ? [n.data.serviceId] : []))))
    expect(called.size).toBeGreaterThan(0)
    expect(new Set(d.services.map((s) => s.id))).toEqual(called)
    // The same services as the sample's, operations and outputs included.
    for (const s of d.services) expect(s).toEqual(seedServices().find((x) => x.id === s.id))
  })

  it('is a fresh copy each time', () => {
    const a = startingDesign()
    a.templates.pop()
    expect(startingDesign().templates).toHaveLength(seedTemplates().length)
  })
})
