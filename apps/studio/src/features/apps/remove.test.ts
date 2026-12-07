import { beforeEach, describe, expect, it } from 'vitest'
import { seedDesign } from '@modus-bpm/core/model/seed'
import { useDesign } from '../../store/design'
import { useSim } from '../../store/sim'
import { useUi } from '../../store/ui'
import { removeApp } from './AppDialogs'

// Removing an application from the application menu: it leaves the design, this browser's
// simulation of it goes too, and another application opens (none left: the "no applications" page).

const ids = () => useDesign.getState().design.apps.map((a) => a.id)

describe('removing an application', () => {
  beforeEach(() => {
    useDesign.getState().leaveServer()
    useDesign.getState().reset()
    useSim.setState({ sims: {}, views: {}, flights: [] })
    useUi.getState().setApp('app_invoice')
  })

  it('takes it and its simulation out, and opens the next one', () => {
    useSim.getState().fastForward(60)
    expect(useSim.getState().sims.app_invoice!.clock).toBeGreaterThan(0)
    removeApp('app_invoice')
    expect(ids()).toEqual(['app_fleet', 'app_soc'])
    expect(useSim.getState().sims.app_invoice).toBeUndefined()
    expect(useSim.getState().views.app_invoice).toBeUndefined()
    expect(useUi.getState().appId).toBe('app_fleet')
  })

  it('leaves a design without applications when the last one goes, and stops the simulation', () => {
    useSim.getState().play()
    for (const id of ids()) removeApp(id)
    expect(ids()).toEqual([])
    expect(useSim.getState().running).toBe(false)
    // People and the rest of the organization stay.
    expect(useDesign.getState().design.users.length).toBe(seedDesign().users.length)
  })

  it('on a server’s design, changes only the working copy: the server’s items are the server’s', () => {
    useSim.getState().fastForward(60)
    const simulated = useSim.getState().sims.app_invoice
    useDesign.getState().enterServer(seedDesign())
    removeApp('app_invoice')
    expect(ids()).toEqual(['app_fleet', 'app_soc'])
    expect(useDesign.getState().source).toBe('server')
    expect(useSim.getState().sims.app_invoice).toBe(simulated)
    // This browser's own design is untouched.
    useDesign.getState().leaveServer()
    expect(ids()).toContain('app_invoice')
  })
})
