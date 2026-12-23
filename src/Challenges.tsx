import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { admin, fetchChallenges, type Challenge, type ListName } from './db'

const DECKS: { id: ListName; name: string }[] = [
  { id: 'standard', name: 'Standard' },
  { id: 'combat', name: 'Combat' },
  { id: 'penalties', name: 'Penalties' },
]

export function Challenges() {
  const [all, setAll] = useState<Challenge[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [deck, setDeck] = useState<ListName>('standard')
  const [search, setSearch] = useState('')
  // Kept in memory only, so a refresh locks editing again.
  const [password, setPassword] = useState<string | null>(null)
  const [editing, setEditing] = useState<Challenge | null>(null)
  const [actionError, setActionError] = useState('')

  const reload = useCallback(async () => {
    try {
      setAll(await fetchChallenges())
      setLoadError('')
    } catch {
      setLoadError('Could not load the challenges.')
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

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

  async function setActive(c: Challenge) {
    const error = await admin(c.deck === 'penalties' ? 'admin_set_penalty_active' : 'admin_set_active', {
      p_password: password,
      p_id: c.id,
      p_active: !c.active,
    })
    setActionError(error ?? '')
    if (!error) await reload()
  }

  const row = (c: Challenge) => (
    <li key={c.id} className={c.active ? '' : 'retired'}>
      <span>
        {c.text}
        {!c.active && <em> (retired)</em>}
      </span>
      {password !== null && (
        <span className="actions">
          <button className="link" onClick={() => setEditing(c)} aria-label={`Edit ${c.text}`}>
            Edit
          </button>
          <button
            className="link"
            onClick={() => void setActive(c)}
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

      {password === null ? (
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
            await reload()
          }}
        />
      )}
      {actionError && <p className="error" role="alert">{actionError}</p>}

      {deck === 'penalties' && (
        <p className="muted">
          In Penalties mode, the first to do the penalty challenge gives an opponent one of these at random.
        </p>
      )}

      {loadError ? (
        <p className="error" role="alert">
          {loadError} <button className="link" onClick={() => void reload()}>Try again</button>
        </p>
      ) : all === null ? (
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
      <summary>Add or edit</summary>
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
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const args = { p_password: password, p_id: editing?.id ?? null, p_text: text }
    const error = penalty
      ? await admin('admin_save_penalty', args)
      : await admin('admin_save_challenge', { ...args, p_deck: deck, p_group: group })
    setBusy(false)
    if (error) return setMessage({ ok: false, text: error })
    setMessage({ ok: true, text: `Added "${text.trim()}".` })
    setText('')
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
        <button className="primary" disabled={busy}>{editing ? 'Save' : 'Add'}</button>
        {editing && <button type="button" onClick={onCancel}>Cancel</button>}
      </div>
      {message && (
        <p className={message.ok ? 'ok' : 'error'} role="status">{message.text}</p>
      )}
    </form>
  )
}
