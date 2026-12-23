import { useEffect, useState } from 'react'
import { AccountMenu } from './AccountMenu'
import { Loading } from './art'
import { useAuth, type Auth } from './auth'
import { Challenges } from './Challenges'
import { GamePage } from './GamePage'
import { History } from './History'
import { Lobby } from './Lobby'
import { NewGame } from './NewGame'
import { Rules } from './Rules'
import { Settings } from './Settings'
import { NewPassword, PickName, SignIn } from './SignIn'

function useRoute() {
  const read = () => location.hash.replace(/^#\/?/, '')
  const [route, setRoute] = useState(read)
  useEffect(() => {
    const onChange = () => {
      setRoute(read())
      scrollTo(0, 0)
    }
    addEventListener('hashchange', onChange)
    return () => removeEventListener('hashchange', onChange)
  }, [])
  return route
}

function Page({ route, auth }: { route: string; auth: Auth }) {
  if (auth.state === 'resetting') return <NewPassword onDone={auth.done} />
  if (route === 'rules') return <Rules />
  if (/^challenges(\/|$)/.test(route)) {
    return <Challenges key={route} list={route.split('/')[1]} player={auth.state === 'ready' ? auth.player : null} />
  }
  const code = route.match(/^game\/([a-z]+)$/i)?.[1].toUpperCase()

  switch (auth.state) {
    case 'loading':
      return <main><Loading /></main>
    case 'failed':
      return (
        <main>
          <p className="error" role="alert">
            Could not reach the game server. <button className="link" onClick={auth.retry}>Try again</button>
          </p>
        </main>
      )
    case 'signed-out':
      return <SignIn joining={code} />
    case 'needs-name':
      return <PickName onPicked={auth.setPlayer} />
  }
  const { player } = auth
  if (route === 'new') return <NewGame />
  if (route === 'history') return <History player={player} />
  if (route === 'settings') return <Settings player={player} onRenamed={auth.setPlayer} />
  if (code) return <GamePage key={code} code={code} player={player} />
  return <Lobby player={player} />
}

export function App() {
  const route = useRoute()
  const auth = useAuth()
  const current = (r: string) => (route.split('/')[0] === r ? 'page' : undefined)
  return (
    <>
      <nav className="topbar" aria-label="Main">
        <a className="brand" href="#/" aria-label="TotK Bingo lobby">
          <img src="/favicon.svg" width="30" height="30" alt="" />
          <span>TotK Bingo</span>
        </a>
        <a href="#/rules" aria-current={current('rules')}>Rules</a>
        <a href="#/challenges" aria-current={current('challenges')}>Challenges</a>
        {auth.state === 'ready' && (
          <AccountMenu key={route} name={auth.player.username} />
        )}
      </nav>
      <Page route={route} auth={auth} />
    </>
  )
}
