import { useEffect, useState } from 'react'
import { EXTRA_MODES, fetchPenalties, MAX_PLAYERS, MODES } from './games'

export function Rules() {
  const [penalties, setPenalties] = useState<string[]>([])
  useEffect(() => {
    fetchPenalties().then(setPenalties, () => {})
  }, [])
  return (
    <main className="narrow prose">
      <h1>Rules</h1>
      <h2>The idea</h2>
      <p>
        Everyone gets a board of 25 Tears of the Kingdom challenges. Do them in your own game, in any
        order, and mark them off. The first to meet the goal and confirm it wins.
      </p>
      <h2>Ways to win</h2>
      <dl>
        {Object.values(MODES).map((m) => (
          <div key={m.name}><dt>{m.name}</dt><dd>{m.goal}</dd></div>
        ))}
      </dl>
      <h2>Modes</h2>
      <p>The host can turn on any of these when creating the game.</p>
      <dl>
        {Object.values(EXTRA_MODES).map((m) => (
          <div key={m.name}><dt>{m.name}</dt><dd>{m.about}</dd></div>
        ))}
      </dl>
      <h2>Playing</h2>
      <ul>
        <li>Up to {MAX_PLAYERS} can play. Nobody can join after the start.</li>
        <li>Marking is on your honour. If you mark a square by mistake, unmark it.</li>
        <li>Finishing a challenge doesn't block it for your opponents, unless Lockout is on.</li>
        <li>Everyone shares one clock. Anyone can pause it, and the game picks up where you left off.</li>
        <li>If nobody opens the game for 2 hours, it pauses itself and takes that time off the clock.</li>
        <li>In Lockout, a challenge is blocked wherever it sits on the other boards. Unmarking it frees it again. If the most squares decides the game and it's a tie, whoever got there first wins.</li>
      </ul>
      {penalties.length > 0 && (
        <>
          <h2>Penalties</h2>
          <p>
            In Penalties mode, you find out which one it is when someone earns it. The clock keeps running
            while you do it. If you won't do yours, buy your way out by paying the opponent
            who gave it to you $5, or forfeit. With 2 players a forfeit ends the game. With more, the
            others play on.
          </p>
          <ul>{penalties.map((p) => <li key={p}>{p}</li>)}</ul>
        </>
      )}
    </main>
  )
}
