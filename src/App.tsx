import { useEffect, useState } from 'react'
import { Challenges } from './Challenges'
import { GamePage } from './GamePage'
import type { Player } from './games'
import { Lobby } from './Lobby'
import { NewGame } from './NewGame'
import { Rules } from './Rules'
import { SignIn } from './SignIn'

const STORAGE_KEY = 'totk-bingo-player'

function savedPlayer(): Player | null {
  try {
    const p = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
    return p?.id && p?.username ? p : null
  } catch {
    return null
  }
}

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

export function App() {
  const route = useRoute()
  const [player, setPlayer] = useState(savedPlayer)

  function change(next: Player | null) {
    if (next) localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    else localStorage.removeItem(STORAGE_KEY)
    setPlayer(next)
  }

  const code = route.match(/^game\/([a-z]+)$/i)?.[1].toUpperCase()

  let page
  if (route === 'rules') page = <Rules />
  else if (route === 'challenges') page = <Challenges />
  else if (!player) page = <SignIn onSignIn={change} joining={code} />
  else if (route === 'new') page = <NewGame player={player} />
  else if (code) page = <GamePage key={code} code={code} player={player} />
  else page = <Lobby player={player} />

  return (
    <>
      <nav className="topbar" aria-label="Main">
        <a className="brand" href="#/">TotK Bingo</a>
        <a href="#/rules" aria-current={route === 'rules' ? 'page' : undefined}>Rules</a>
        <a href="#/challenges" aria-current={route === 'challenges' ? 'page' : undefined}>Challenges</a>
        {player && (
          <span className="who">
            <span className="name">{player.username}</span>
            <button className="link" onClick={() => change(null)}>Sign out</button>
          </span>
        )}
      </nav>
      {page}
    </>
  )
}
