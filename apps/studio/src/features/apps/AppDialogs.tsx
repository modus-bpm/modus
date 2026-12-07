// Making and removing applications: the application menu's two dialogs, also opened from the page
// a design without applications shows.

import { useState } from 'react'
import { blankApp } from '@modus-bpm/core/model/seed'
import type { App } from '@modus-bpm/core/model/types'
import { Button, Field, Input, Modal, Textarea } from '../../components/ui'
import { useDesign } from '../../store/design'
import { useSim } from '../../store/sim'
import { useUi } from '../../store/ui'

export function NewAppModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const create = () => {
    const app = blankApp(name.trim() || 'New application')
    app.description = description.trim()
    useDesign.getState().update((d) => {
      d.apps.push(app)
    })
    useUi.getState().setApp(app.id)
    useUi.getState().setView('types')
    useUi.getState().toast(`Created “${app.name}”. Start by designing its object type.`, 'success')
    setName('')
    setDescription('')
    onClose()
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New application"
      subtitle="An application bundles object types, lists and the workflows that move them."
      width={480}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={create}>
            Create application
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Name">
          <Input autoFocus value={name} placeholder="e.g. Contract Review" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && create()} />
        </Field>
        <Field label="Description">
          <Textarea value={description} placeholder="What business process does it automate?" onChange={(e) => setDescription(e.target.value)} />
        </Field>
      </div>
    </Modal>
  )
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
/** "Its 2 object types, 1 list and 3 workflows". */
const sentence = (parts: string[]) => `Its ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]}`

/** Take an application out of the design: here at once, on a server when the design is saved. */
export function removeApp(appId: App['id']) {
  const onServer = useDesign.getState().source === 'server'
  useDesign.getState().update((d) => {
    d.apps = d.apps.filter((a) => a.id !== appId)
  })
  // This browser's simulation of it goes too; a server's items are the server's.
  if (!onServer)
    useSim.setState((s) => {
      const { [appId]: _sim, ...sims } = s.sims
      const { [appId]: _view, ...views } = s.views
      return { sims, views, flights: [] }
    })
  const next = useDesign.getState().design.apps[0]
  if (next) useUi.getState().setApp(next.id)
  else useSim.getState().pause()
}

export function RemoveAppModal({ app, open, onClose }: { app: App | undefined; open: boolean; onClose: () => void }) {
  const onServer = useDesign((s) => s.source === 'server')
  const simulated = useSim((s) => (app ? Object.keys(s.sims[app.id]?.objects ?? {}).length : 0))
  if (!app) return null
  const remove = () => {
    removeApp(app.id)
    useUi.getState().toast(onServer ? `Removed “${app.name}” here. Save to remove it from the server.` : `Removed “${app.name}”.`, 'success')
    onClose()
  }
  const processes = app.workflows.filter((w) => (w.kind ?? 'process') === 'process').length
  const sizes: Array<[number, string]> = [
    [app.objectTypes.length, 'object type'],
    [app.lists.length, 'list'],
    [processes, 'workflow'],
    [app.workflows.length - processes, 'subflow'],
  ]
  const parts = sizes.filter(([n]) => n > 0).map(([n, one]) => count(n, one))
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Remove “${app.name}”?`}
      subtitle="The application and everything designed in it are removed from the design."
      width={480}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" onClick={remove}>
            Remove application
          </Button>
        </>
      }
    >
      <div className="space-y-2 text-sm text-slate-600">
        <p>{parts.length ? `${sentence(parts)} go with it.` : 'It has nothing designed in it yet.'} People, groups, services and templates stay.</p>
        {onServer ? (
          <p>
            The server removes an application only while it has no items. Once one has been created there, saving is refused and the application stays. Until you save,{' '}
            <b className="font-medium text-slate-700">Discard unsaved changes</b> in the settings menu (bottom left) brings it back.
          </p>
        ) : (
          simulated > 0 && <p>Its {count(simulated, 'simulated item')} in this browser go too.</p>
        )}
      </div>
    </Modal>
  )
}
