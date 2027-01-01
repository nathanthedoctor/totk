import { useState, type FormEvent } from 'react'
import { admin, fetchChallenges, fetchChanges, type Challenge, type ListChange, type ListName } from './db'
import { useLive, type Player } from './games'

const DECKS: { id: ListName; name: string }[] = [
  { id: 'standard', name: 'Standard' },
  { id: 'combat', name: 'Combat' },
  { id: 'penalties', name: 'Penalties' },
]

const load = async () => {
  const [all, changes] = await Promise.all([fetchChallenges(), fetchChanges()])
  return { all, changes }
}
const TABLES = ['list_changes']

export function Challenges({ list, player }: { list?: string; player: Player | null }) {
  const { data, failed, reload } = useLive(load, TABLES)
  const all = data?.all
  const [deck, setDeck] = useState<ListName>(DECKS.find((d) => d.id === list)?.id ?? 'standard')
  const [search, setSearch] = useState('')
  // Kept in memory only, so a refresh locks editing again.
  const [password, setPassword] = useState<string | null>(null)
  const [editing, setEditing] = useState<Challenge | null>(null)
  const [confirming, setConfirming] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [sent, setSent] = useState(false)

  const noun = deck === 'penalties' ? 'penalties' : 'challenges'
  const inDeck = (all ?? []).filter((c) => c.deck === deck)
  const query = search.trim().toLowerCase()
  const shown = inDeck.filter(
    (c) =>
      (password !== null || c.active) &&
      `${c.text} ${c.variation_group ?? ''}`.toLowerCase().includes(query),
  )
  const singles = shown.filter((c) => !c.variation_group)
  const groupNames = [...new Set(shown.flatMap((c) => c.variation_group ?? []))].sort()
  const allGroups = [...new Set(inDeck.flatMap((c) => c.variation_group ?? []))].sort()

  async function send(fn: 'propose_change' | 'decide_change', args: Record<string, unknown>) {
    setBusy(true)
    const error = await admin(fn, { p_password: password, ...args })
    setBusy(false)
    setActionError(error ?? '')
    setConfirming(null)
    setSent(!error && fn === 'propose_change')
    await reload()
  }
  const setActive = (c: Challenge) =>
    send('propose_change', { p_action: c.active ? 'retire' : 'restore', p_list: c.deck, p_id: c.id })
  const waiting = (c: Challenge) =>
    data?.changes.some((w) => w.target_id === c.id && (w.list === 'penalties') === (c.deck === 'penalties'))

  const row = (c: Challenge) => (
    <li key={c.id} className={c.active ? '' : 'retired'}>
      <span>
        {c.text}
        {!c.active && <em> (retired)</em>}
      </span>
      {password !== null && waiting(c) && <span className="muted small">Change waiting</span>}
      {password !== null && !waiting(c) && confirming === c.id && (
        <span className="actions">
          <button className="link sure" disabled={busy} onClick={() => void setActive(c)}>
            Yes, {c.active ? 'retire' : 'restore'}
          </button>
          <button className="link" onClick={() => setConfirming(null)}>Cancel</button>
        </span>
      )}
      {password !== null && !waiting(c) && confirming !== c.id && (
        <span className="actions">
          <button className="link" onClick={() => {
              setEditing(c)
              setSent(false)
              scrollTo({ top: 0 })
            }} aria-label={`Edit ${c.text}`}>
            Edit
          </button>
          <button
            className="link"
            onClick={() => setConfirming(c.id)}
            aria-label={`${c.active ? 'Retire' : 'Restore'} ${c.text}`}
          >
            {c.active ? 'Retire' : 'Restore'}
          </button>
        </span>
      )}
    </li>
  )

  return (
    <main>
      <h1>Challenges</h1>

      <div className="toolbar">
        <div className="tabs" role="group" aria-label="List">
          {DECKS.map((d) => (
            <button
              key={d.id}
              aria-pressed={deck === d.id}
              onClick={() => {
                setDeck(d.id)
                setEditing(null)
                setConfirming(null)
                setSent(false)
              }}
            >
              {d.name}{' '}
              <small>{(all ?? []).filter((c) => c.deck === d.id && c.active).length}</small>
            </button>
          ))}
        </div>
        <input
          type="search"
          placeholder={`Search ${noun}`}
          aria-label={`Search ${noun}`}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {(data?.changes.length ?? 0) > 0 && (
        <Waiting
          changes={data!.changes}
          player={player}
          unlocked={password !== null}
          busy={busy}
          onDecide={(id, approve) => void send('decide_change', { p_id: id, p_approve: approve })}
        />
      )}

      {!player ? (
        <p className="panel muted">Sign in to suggest or approve changes.</p>
      ) : password === null ? (
        <Unlock onUnlock={setPassword} />
      ) : (
        <ChallengeForm
          key={`${deck}-${editing?.id ?? 'new'}`}
          password={password}
          deck={deck}
          groups={allGroups}
          editing={editing}
          onCancel={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null)
            setActionError('')
            setSent(true)
            await reload()
          }}
        />
      )}
      {sent && <p className="ok" role="status">Sent. Someone else has to approve it before it changes anything.</p>}
      {actionError && <p className="error" role="alert">{actionError}</p>}

      {deck === 'penalties' && (
        <p className="muted">
          In Penalties mode, everyone secretly gets one of these at random, to give to an opponent by doing their penalty challenge.
        </p>
      )}

      {failed && !all ? (
        <p className="error" role="alert">
          Could not load the challenges. <button className="link" onClick={() => void reload()}>Try again</button>
        </p>
      ) : !all ? (
        <p className="muted">Loading…</p>
      ) : shown.length === 0 ? (
        <p className="muted">No {noun} match.</p>
      ) : (
        <>
          {singles.length > 0 && <ul className="list">{singles.map(row)}</ul>}
          {groupNames.length > 0 && (
            <section>
              <h2>Variations</h2>
              <p className="muted">A board never gets two from the same group.</p>
              <div className="groups">
                {groupNames.map((g) => (
                  <div key={g}>
                    <h3>{g}</h3>
                    <ul className="list">
                      {shown.filter((c) => c.variation_group === g).map(row)}
                    </ul>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </main>
  )
}

const VERBS = { add: 'Add', edit: 'Change', retire: 'Retire', restore: 'Restore' }

/** Changes someone suggested. A different person has to approve each one. */
function Waiting(props: {
  changes: ListChange[]
  player: Player | null
  unlocked: boolean
  busy: boolean
  onDecide: (id: number, approve: boolean) => void
}) {
  const { changes, player, unlocked, busy, onDecide } = props
  return (
    <section className="panel waiting">
      <h2>Waiting for approval</h2>
      <ul className="list">
        {changes.map((c) => {
          const mine = c.proposed_by === player?.id
          return (
            <li key={c.id}>
              <span>
                <strong>{VERBS[c.action]}:</strong> {c.old_text ?? c.new_text}
                {c.action === 'edit' && c.new_text !== c.old_text && <> → {c.new_text}</>}
                {c.action === 'edit' && c.new_group !== c.old_group && (
                  <> (group: {c.old_group ?? 'none'} → {c.new_group ?? 'none'})</>
                )}
                {c.action === 'add' && c.new_group && <> (group: {c.new_group})</>}
                <span className="muted small by">
                  {DECKS.find((d) => d.id === c.list)!.name}, from {mine ? 'you' : c.players.username}
                </span>
              </span>
              {unlocked && (
                <span className="actions">
                  {!mine && <button className="link" disabled={busy} onClick={() => onDecide(c.id, true)}>Approve</button>}
                  <button className="link" disabled={busy} onClick={() => onDecide(c.id, false)}>
                    {mine ? 'Withdraw' : 'Turn down'}
                  </button>
                </span>
              )}
            </li>
          )
        })}
      </ul>
      {!unlocked && player && <p className="muted small">Unlock below to decide.</p>}
    </section>
  )
}

function Unlock({ onUnlock }: { onUnlock: (password: string) => void }) {
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const err = await admin('admin_check', { p_password: value })
    setBusy(false)
    if (err) setError(err)
    else onUnlock(value)
  }

  return (
    <details className="panel">
      <summary>Suggest or approve changes</summary>
      <form className="row" onSubmit={submit}>
        <input
          type="password"
          aria-label="Password"
          placeholder="Password"
          autoComplete="off"
          required
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <button className="primary" disabled={busy}>Unlock</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
    </details>
  )
}

function ChallengeForm(props: {
  password: string
  deck: ListName
  groups: string[]
  editing: Challenge | null
  onCancel: () => void
  onSaved: () => Promise<void>
}) {
  const { password, deck, groups, editing, onCancel, onSaved } = props
  const penalty = deck === 'penalties'
  const [text, setText] = useState(editing?.text ?? '')
  const [group, setGroup] = useState(editing?.variation_group ?? '')
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const error = await admin('propose_change', {
      p_password: password,
      p_action: editing ? 'edit' : 'add',
      p_list: deck,
      p_id: editing?.id ?? null,
      p_text: text,
      p_group: group,
    })
    setBusy(false)
    setProblem(error ?? '')
    if (error) return
    setText('')
    setGroup('')
    await onSaved()
  }

  return (
    <form className="panel" onSubmit={submit}>
      <h2>{editing ? `Edit ${penalty ? 'penalty' : 'challenge'}` : `Add to ${DECKS.find((d) => d.id === deck)!.name}`}</h2>
      <div className="row">
        <label className="grow">
          {penalty ? 'Penalty' : 'Challenge'}
          <input
            required
            autoFocus
            minLength={3}
            maxLength={penalty ? 160 : 80}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        {!penalty && (
          <label>
            Variation group (optional)
            <input
              list="groups"
              maxLength={40}
              value={group}
              onChange={(e) => setGroup(e.target.value)}
            />
          </label>
        )}
        <datalist id="groups">
          {groups.map((g) => (
            <option key={g} value={g} />
          ))}
        </datalist>
        <button className="primary" disabled={busy}>{editing ? 'Suggest edit' : 'Suggest'}</button>
        {editing && <button type="button" onClick={onCancel}>Cancel</button>}
      </div>
      {problem && <p className="error" role="alert">{problem}</p>}
    </form>
  )
}
