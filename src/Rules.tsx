import { EXTRA_MODES, MAX_PLAYERS, MODES } from './games'

export function Rules() {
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
        <li>Marking is on your honor. If you mark a square by mistake, unmark it.</li>
        <li>Finishing a challenge doesn't block it for your opponents, unless Lockout is on.</li>
        <li>Everyone shares one clock. Anyone can pause it, and the game picks up where you left off.</li>
        <li>If nobody opens the game for 2 hours, it pauses itself and takes that time off the clock.</li>
        <li>Once you meet the goal, press Confirm win. You can do it even while the game is paused. The first to confirm wins.</li>
        <li>You can give up at any time. If only one player is left, they win. Giving up a solo game just ends it.</li>
        <li>The host can cancel a game that isn't over. It's deleted for everyone and doesn't count in anyone's history.</li>
        <li>Only the players in a game can read its chat. It's deleted an hour after the game ends.</li>
        <li>In Lockout, a challenge is blocked wherever it sits on the other boards. Unmarking it frees it again. If the most squares decides the game and it's a tie, whoever got there first wins.</li>
      </ul>
      <h2>Penalties</h2>
      <p>
        In Penalties mode, everyone gets their own extra challenge and a penalty to go with it, even in
        Mirror. Only you can see yours. Do your challenge to give an opponent your penalty. They find
        out what it is when they get it. The clock keeps running while they do it, and they press
        "I completed it" when they finish.{' '}
        <a href="#/challenges/penalties">See the penalties</a>
      </p>
    </main>
  )
}
