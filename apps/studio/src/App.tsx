import { useEffect, useRef } from 'react'
import { NoApplications } from './features/apps/NoApplications'
import { Shell } from './components/Shell'
import { Themed } from './components/Themed'
import { Toaster } from './components/Toaster'
import { BrandingView } from './features/branding/BrandingView'
import { useWorkspaceLook } from './features/branding/look'
import { IntegrationsView } from './features/integrations/IntegrationsView'
import { ListsView } from './features/lists/ListsView'
import { MonitorView } from './features/monitor/MonitorView'
import { CreateObjectModal } from './features/objects/CreateObjectModal'
import { ObjectDrawer } from './features/objects/ObjectDrawer'
import { OrgView } from './features/org/OrgView'
import { ScenariosView } from './features/scenarios/ScenariosView'
import { TemplatesView } from './features/templates/TemplatesView'
import { TypesView } from './features/types/TypesView'
import { VersionDialogs } from './features/versions/VersionControls'
import { WorkflowView } from './features/workflow/WorkflowView'
import { WorkspaceView } from './features/workspace/WorkspaceView'
import { LandingPage } from './features/home/LandingPage'
import { useDesign } from './store/design'
import { useRoute } from './store/route'
import { useSim } from './store/sim'
import { useUi, type View } from './store/ui'

/** Studio pages about the whole design, not one application: they open while there are no applications. */
const WITHOUT_APP: View[] = ['org', 'integrations', 'templates']

export function App() {
  const view = useUi((s) => s.view)
  const mode = useUi((s) => s.mode)
  const appId = useUi((s) => s.appId)
  const apps = useDesign((s) => s.design.apps)
  const route = useRoute()
  const look = useWorkspaceLook()

  // The URL decides the mode when it names one (#/studio, #/workspace)…
  useEffect(() => {
    if (route && route !== useUi.getState().mode) useUi.getState().setMode(route)
  }, [route])
  // …and switching between Studio and Workspace inside the app updates the URL.
  const lastMode = useRef(mode)
  useEffect(() => {
    if (lastMode.current === mode) return
    lastMode.current = mode
    if (route && route !== mode) window.location.hash = `/${mode}`
  }, [mode, route])

  // Recover if the remembered app was deleted (or storage came from an older version).
  useEffect(() => {
    if (!apps.some((a) => a.id === appId) && apps[0]) useUi.getState().setApp(apps[0].id)
  }, [apps, appId])

  useEffect(() => {
    useSim.getState().refresh()
  }, [appId])

  if (!route) return <LandingPage />
  const hasApp = apps.some((a) => a.id === appId)
  const noApps = apps.length === 0
  // Without the open application (another is chosen above, a moment later) the page waits. The shell
  // stays either way: in Live it holds the server's design, and taking it down would let go of it.
  const page = hasApp || (noApps && mode === 'studio' && WITHOUT_APP.includes(view))

  const content = (
    <>
      {noApps && !page ? (
        <NoApplications workspace={mode === 'workspace'} />
      ) : !page ? null : mode === 'workspace' ? (
        <WorkspaceView />
      ) : (
        <>
          {view === 'workflow' && <WorkflowView />}
          {view === 'types' && <TypesView />}
          {view === 'lists' && <ListsView />}
          {view === 'org' && <OrgView />}
          {view === 'integrations' && <IntegrationsView />}
          {view === 'templates' && <TemplatesView />}
          {view === 'branding' && <BrandingView />}
          {view === 'monitor' && <MonitorView />}
          {view === 'scenarios' && <ScenariosView />}
        </>
      )}
      {hasApp && (
        <>
          <ObjectDrawer />
          <VersionDialogs />
          <CreateObjectModal />
        </>
      )}
      <Toaster />
    </>
  )
  // The Workspace, its top bar and everything opened from it are drawn in the organization's look. The Studio keeps the product's.
  if (mode !== 'workspace') return <Shell>{content}</Shell>
  return (
    <Themed theme={look} className="contents">
      <Shell>{content}</Shell>
    </Themed>
  )
}
