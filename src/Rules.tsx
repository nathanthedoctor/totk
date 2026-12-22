import { MAX_PLAYERS, MODES } from './games'

export function Rules() {
  return (
    <main className="narrow prose">
      <h1>Rules</h1>
      <h2>The idea</h2>
      <p>
        Everyone gets the same board of 25 Tears of the Kingdom challenges. Do them in your own game,
        in any order, and mark them off. The first to meet the goal and confirm it wins.
      </p>
      <h2>Ways to win</h2>
      <dl>
        {Object.values(MODES).map((m) => (
          <div key={m.name}><dt>{m.name}</dt><dd>{m.goal}</dd></div>
        ))}
      </dl>
      <h2>Playing</h2>
      <ul>
        <li>Up to {MAX_PLAYERS} can play. Nobody can join after the start.</li>
        <li>Marking is on your honour. If you mark a square by mistake, unmark it.</li>
        <li>Finishing a challenge doesn't block it. Your opponents can still complete it too.</li>
        <li>Everyone shares one clock. Anyone can pause it, and the game picks up where you left off.</li>
        <li>If nobody opens the game for 2 hours, it pauses itself and takes that time off the clock.</li>
        <li>With a free centre, the middle square counts for everyone from the start.</li>
      </ul>
    </main>
  )
}
