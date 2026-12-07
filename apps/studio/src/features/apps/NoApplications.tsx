// What the Studio and the Workspace show while the design has no applications: a server started
// without the sample data, or every application removed.

import { AppWindow, LayoutTemplate, Plus } from 'lucide-react'
import { useState } from 'react'
import { Button, Segmented } from '../../components/ui'
import { liveStore, type LiveMode } from '../../server/live'
import { useLive } from '../../server/useLive'
import { useDesign } from '../../store/design'
import { useUi } from '../../store/ui'
import { NewAppModal } from './AppDialogs'

export function NoApplications({ workspace = false }: { workspace?: boolean }) {
  const onServer = useDesign((s) => s.source === 'server')
  const served = useLive((s) => s.available)
  const [creating, setCreating] = useState(false)
  const ui = useUi.getState()
  return (
    <div className="flex h-full items-center justify-center overflow-auto p-8">
      <div className="flex max-w-md flex-col items-center text-center">
        <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
          <AppWindow size={24} />
        </span>
        <h1 className="text-base font-semibold text-slate-900">No applications yet</h1>
        {workspace ? (
          <p className="mt-2 text-sm text-slate-600">There is no work here until an administrator or a designer makes an application in the Studio.</p>
        ) : (
          <>
            <p className="mt-2 text-sm text-slate-600">
              An application holds one kind of work: its object types, lists and the workflows that move it. Start from a ready-made template, or from a blank application.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <Button variant="primary" icon={<LayoutTemplate size={15} />} onClick={() => ui.setView('templates')}>
                Start from a template
              </Button>
              <Button icon={<Plus size={15} />} onClick={() => setCreating(true)}>
                New application
              </Button>
            </div>
            {onServer && <p className="mt-3 text-xs text-slate-500">This is the server’s design: what you make here reaches it when you press Save.</p>}
          </>
        )}
        {workspace && (
          <Button className="mt-5" onClick={() => ui.setMode('studio')}>
            Open the Studio
          </Button>
        )}
        {!onServer && !workspace && <p className="mt-3 text-xs text-slate-500">Restore sample data, in the settings menu at the bottom left, brings back the sample applications.</p>}
        {/* Served by a server, the way between its design and this browser's own: elsewhere it is on pages this one stands in for. */}
        {served && (
          <div className="mt-6 flex flex-col items-center gap-2 border-t border-slate-100 pt-4">
            <p className="text-xs text-slate-500">
              {onServer ? 'To try the sample applications in this browser instead, switch to Simulation.' : 'This is this browser’s own design. Switch to Live for the server’s.'}
            </p>
            <LiveOrSimulation />
          </div>
        )}
      </div>
      <NewAppModal open={creating} onClose={() => setCreating(false)} />
    </div>
  )
}

function LiveOrSimulation() {
  const mode = useLive((s) => s.mode)
  return (
    <Segmented<LiveMode>
      size="sm"
      ariaLabel="Show the server or this browser"
      value={mode}
      onChange={(m) => liveStore.getState().setMode(m)}
      options={[
        { value: 'live', label: 'Live', title: 'The server’s design and work' },
        { value: 'simulation', label: 'Simulation', title: 'This browser’s own design, simulated' },
      ]}
    />
  )
}
