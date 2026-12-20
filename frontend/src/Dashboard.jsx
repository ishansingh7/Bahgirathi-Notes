import { useEffect, useState, useCallback, useRef } from 'react'
import {
  LoaderCircle,
  ArrowLeft,
  CircleUserRound,
  KeyRound,
  Cloud,
  Download,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react'
import { owner, deviceId, api, login, logout, prepareLogin } from './api'
import { configure, read, resolve } from './local'
import {
  useNotes,
  sync,
  pause,
  update,
  exportNotes,
  reload,
  importGuest,
  restoreImage,
  report,
} from './sync'

const sizes = (n) =>
  n == null ? '—' : n < 1024 ? n + ' B' : (n / 1048576).toFixed(2) + ' MB'
const date = (d) => (d ? new Date(d).toLocaleString() : 'Never')
const modes = {
  login: 'Sign in',
  register: 'Create account',
  'reset-password': 'Reset password',
  upgrade: 'Upgrade existing account',
}
const resetMessage = 'Password changed. Sign in with your new password.'
const pendingLabels = {
  login: 'Signing in…',
  register: 'Creating account…',
  'reset-password': 'Changing password…',
  upgrade: 'Upgrading account…',
}
export function Account({ back, resetFor, passwordReset }) {
  const [mode, change] = useState(resetFor ? 'reset-password' : 'login')
  const [notice, set] = useState(passwordReset ? resetMessage : '')
  const [busy, wait] = useState(false)
  const reset = mode === 'reset-password'
  const entering = mode === 'login'
  const [phase, setPhase] = useState('')
  const [slow, setSlow] = useState(false)
  const request = useRef(null)
  useEffect(() => {
    prepareLogin()
    return () => request.current?.abort()
  }, [])
  function switchMode(next) {
    change(next)
    set('')
  }
  async function submit(e) {
    e.preventDefault()
    if (busy || request.current) return
    if (!navigator.onLine) {
      set('You’re offline. Reconnect to use your account. Your local notes are available.')
      return
    }
    const input = Object.fromEntries(new FormData(e.currentTarget))
    let created = false
    let slowTimer, timeout
    function finishRequest() {
      clearTimeout(slowTimer)
      clearTimeout(timeout)
      request.current = null
      setSlow(false)
    }
    wait(true)
    setPhase(mode)
    set('')
    try {
      if ('fullName' in input && !input.fullName.trim())
        throw Error('Enter your full name.')
      if (!entering) {
        if (reset && input.password !== input.confirmation)
          throw Error('The new passwords do not match.')
        delete input.confirmation
        await api('auth/' + mode, input)
        if (reset) {
          if (resetFor) {
            sessionStorage.setItem('passwordReset', '1')
            await logout(true)
            return
          }
          change('login')
          set(resetMessage)
          return
        }
      }
      created = mode === 'register'
      const controller = new AbortController()
      request.current = controller
      setPhase('login')
      slowTimer = setTimeout(() => setSlow(true), 5000)
      timeout = setTimeout(() => controller.abort(new DOMException('Timed out', 'TimeoutError')), 25000)
      await login(input.username, input.password, async (userId) => {
        setPhase('Preparing your notes…')
        // A previous expired session may have paused automatic transfers.
        await configure(userId, { blocked: false })
        const local = useNotes.getState()
        const rows = owner === 'guest' && local.ready ? local.rows : (await read('guest')).rows
        const guest = rows.filter((r) => !r.data.purged)
        if (
          guest.length &&
          confirm(
            'Move ' +
              guest.length +
              ' guest note(s) and their images to @' +
              input.username.toLowerCase() +
              ' for backup? They will leave the shared guest workspace. Cancel to keep them local.',
          )
        ) {
          setPhase('Moving your guest notes…')
          await importGuest(userId, guest)
        }
      }, {
        signal: controller.signal,
        onVerified: () => {
          finishRequest()
          setPhase('Saving your session…')
        },
      })
    } catch (err) {
      if (created) change('login')
      const reason = request.current?.signal.reason ?? err
      const message = reason.name === 'AbortError'
        ? 'Sign-in cancelled.'
        : reason.name === 'TimeoutError'
          ? 'The server took too long. Check your connection and try again.'
          : reason.name === 'TypeError'
            ? 'Could not reach the server. Check your internet connection and try again.'
            : reason.message
      set(created ? 'Account created. Sign in to continue. ' + message : message)
    } finally {
      finishRequest()
      wait(false)
    }
  }
  return (
    <div className="dashboard account">
      <div className="line">
        <button
          title={resetFor ? 'Back to profile' : 'Back to notes'}
          disabled={busy}
          onClick={back}
        >
          <ArrowLeft />
        </button>
        <h1>Account</h1>
      </div>
      <form className="panel" key={mode} onSubmit={submit}>
        <h2>{modes[mode]}</h2>
        <p>
          {resetFor
            ? 'Enter your recovery answer and a new password. This will sign you out on all devices.'
            : reset
              ? 'Enter your username and recovery answer to set a new password.'
              : mode === 'upgrade'
                ? 'Use your previous account details once to keep your existing notes.'
                : 'Your notes save locally and back up to your account automatically when online.'}
        </p>
        {mode === 'upgrade' && (
          <input
            name="legacyId"
            type="email"
            aria-label="Previous account address"
            placeholder="Previous account address"
            required
          />
        )}
        {(mode === 'register' || mode === 'upgrade') && (
          <input
            name="fullName"
            placeholder="Full name"
            aria-label="Full name"
            autoComplete="name"
            maxLength={100}
            required
          />
        )}
        <input
          name="username"
          defaultValue={resetFor}
          readOnly={!!resetFor}
          placeholder="Username"
          aria-label="Username"
          required
          autoComplete="username"
          minLength={3}
          maxLength={32}
          pattern="[A-Za-z0-9_]{3,32}"
          title="3–32 letters, numbers or underscores"
          autoCapitalize="none"
          spellCheck={false}
        />
        {mode === 'register' && (
          <small>Use 3–32 letters, numbers or underscores.</small>
        )}
        {!entering && (
          <>
            <label htmlFor="recovery-answer">
              Who is your favourite person?
            </label>
            <input
              id="recovery-answer"
              name="answer"
              type="password"
              placeholder="Recovery answer"
              autoComplete="off"
              minLength={3}
              maxLength={72}
              required
            />
            {!reset && (
              <small>
                Choose a private answer of at least 3 characters that others
                can’t guess. Capitalization doesn’t matter.
              </small>
            )}
          </>
        )}
        <input
          type="password"
          name="password"
          minLength={6}
          required
          autoComplete={
            entering || mode === 'upgrade' ? 'current-password' : 'new-password'
          }
          placeholder={
            reset
              ? 'New password'
              : mode === 'upgrade'
                ? 'Previous password'
                : 'Password'
          }
          aria-label={reset ? 'New password' : 'Password'}
        />
        {reset && (
          <input
            type="password"
            name="confirmation"
            placeholder="Confirm new password"
            aria-label="Confirm new password"
            minLength={6}
            autoComplete="new-password"
            required
          />
        )}
        {!entering && (
          <small>Use at least 6 characters for your password.</small>
        )}
        {busy && slow && (
          <p role="status">Still waiting for the server. You can cancel and try again.</p>
        )}
        {notice && <p role="status">{notice}</p>}
        <div className="line">
          <button className="primary" disabled={busy} aria-live="polite">
            {busy && <LoaderCircle className="login-spinner" aria-hidden="true" />}
            {busy ? pendingLabels[phase] || phase : modes[mode]}
          </button>
          {busy && phase === 'login' && (
            <button type="button" onClick={() => request.current?.abort()}>
              Cancel sign-in
            </button>
          )}
          {resetFor ? (
            <button type="button" disabled={busy} onClick={back}>
              Cancel
            </button>
          ) : entering ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => switchMode('register')}
              >
                Create account
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => switchMode('reset-password')}
              >
                Forgot password?
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => switchMode('upgrade')}
              >
                Upgrade existing account
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => switchMode('login')}
            >
              Back to sign in
            </button>
          )}
        </div>
      </form>
    </div>
  )
}
function Conflict({ row, run }) {
  const [merged, set] = useState(row.data.content)
  return (
    <section className="panel">
      <h2>Review conflicting edits</h2>
      {[
        ['This device', row.data],
        ['Cloud', row.conflict.data],
      ].map(([label, n]) => (
        <div key={label}>
          <strong>
            {label} · {n?.title}
          </strong>
          <p>{n?.content}</p>
          <small>
            {n?.deleted ? 'In trash · ' : ''}
            {n?.files?.length || 0} images
          </small>
        </div>
      ))}
      <textarea
        aria-label="Merged content"
        value={merged}
        onChange={(e) => set(e.target.value)}
      />
      <div className="line">
        {(row.type === 'setting'
          ? ['local', 'cloud']
          : ['local', 'cloud', 'both', 'merge']
        ).map((choice) => (
          <button
            key={choice}
            onClick={() =>
              run(async () => {
                if (
                  choice !== 'both' &&
                  !confirm(
                    'Use this version? Merging keeps this device’s title and images.',
                  )
                )
                  return
                await resolve(owner, deviceId, row, choice, merged)
                await reload(true)
                await sync()
              })
            }
          >
            {choice === 'merge' ? 'Use merged text' : 'Keep ' + choice}
          </button>
        ))}
      </div>
    </section>
  )
}
export default function Dashboard({ back, account }) {
  const [resetFor, setResetFor] = useState('')
  const { queue, settings: s, busy, rows } = useNotes()
  const [status, set] = useState({})
  const [history, list] = useState([])
  const [devices, show] = useState([])
  const [guestRows, guests] = useState([])
  const guest = guestRows.filter(
    (r) => !r.data.purged && !rows.some((y) => y.id === r.id),
  ).length
  const [usage, measure] = useState()
  const [working, wait] = useState(false)
  const [snapshot, view] = useState()
  const [notice, say] = useState('')
  const local = owner === 'guest'
  const username = status.username || localStorage.getItem('username:' + owner)
  const fullName = status.fullName || localStorage.getItem('fullName:' + owner)
  const inspect = useCallback(async () => {
    if (local) return
    await Promise.all([
      api('sync/status').then((info) => {
        set(info)
        if (info.username && localStorage.getItem('account') === owner)
          localStorage.setItem('username:' + owner, info.username)
      }),
      api('backup/list').then(list),
      api('devices').then(show),
    ])
  }, [local])
  useEffect(() => {
    navigator.storage
      ?.estimate?.()
      .then((x) => measure(x.usage))
      .catch(report)
    if (!local)
      read('guest')
        .then((x) => guests(x.rows))
        .catch(report)
    void Promise.resolve().then(inspect).catch(report)
  }, [inspect, local])
  async function run(fn) {
    wait(true)
    say('')
    try {
      await fn()
      await inspect()
    } catch (e) {
      say(e.message)
    } finally {
      wait(false)
    }
  }
  async function restore(id, noteId) {
    if (!confirm('Restore as new copies on all synced devices?')) return
    const result = await api('backup/restore', { backupId: id, noteId })
    view(null)
    await sync()
    say(result.count + ' copies restored to cloud.')
  }
  async function enable() {
    if (
      rows.length &&
      !confirm(
        'Upload pending notes in this account and receive cloud changes?',
      )
    )
      return
    await update({ enabled: true })
    await sync()
  }
  if (resetFor)
    return <Account resetFor={resetFor} back={() => setResetFor('')} />
  if (local)
    return (
      <div className="dashboard">
        <div className="line">
          <button title="Back to notes" onClick={back}>
            <ArrowLeft />
          </button>
          <h1>Backup & sync</h1>
        </div>
        <section className="panel summary">
          <div className="line">
            <Cloud />
            <h2>Back up your notes</h2>
          </div>
          <p>
            Sign in with your Bhagirathi account to sync notes across devices.
            You can choose whether to move existing guest notes into your account.
          </p>
          <div className="line">
            <button className="primary" onClick={account}>
              Sign in or create account
            </button>
            <button onClick={() => exportNotes().catch(report)}>
              <Download />
              Export local backup
            </button>
          </div>
        </section>
      </div>
    )
  return (
    <div className="dashboard">
      <div className="line">
        <button title="Back to notes" onClick={back}>
          <ArrowLeft />
        </button>
        <div className="profile-heading">
          {fullName && <strong className="profile-name">{fullName}</strong>}
          {username && (
            <strong className="profile-username">
              <CircleUserRound size={21} aria-hidden="true" />
              <span>@{username}</span>
            </strong>
          )}
          <h1>Backup & sync</h1>
        </div>
        {username && (
          <button onClick={() => setResetFor(username)}>
            <KeyRound />
            Reset password
          </button>
        )}
      </div>
      <section className="panel summary">
        <div className="line">
          <Cloud />
          <h2>Automatic backup {s.enabled && s.auto ? 'on' : 'off'}</h2>
          <button
            role="switch"
            aria-label="Automatic backup"
            className="backup-switch"
            aria-checked={s.enabled && s.auto}
            onClick={() =>
              (s.enabled && s.auto
                ? pause()
                : update({ enabled: true, auto: true, blocked: false })
              ).catch(report)
            }
          >
            <span />
          </button>
        </div>
        <p>
          Only successfully uploaded changes can be recovered from the cloud.
        </p>
        <div className="stats">
          {[
            ['Last sync', date(s.lastSync)],
            ['Latest snapshot', date(history[0]?.createdAt)],
            ['Pending', queue.filter((x) => x.status !== 'failed').length],
            ['Failed', queue.filter((x) => x.status === 'failed').length],
            ['Device storage', sizes(usage)],
            ['Cloud images', sizes(status.bytes)],
          ].map(([label, v]) => (
            <div key={label}>
              <small>{label}</small>
              <strong>{v}</strong>
            </div>
          ))}
        </div>
        <div className="line">
          <button onClick={() => exportNotes().catch(report)}>
            <Download />
            Export local backup
          </button>
          {!local &&
            (s.enabled ? (
              <>
                <button disabled={busy} onClick={() => run(() => sync())}>
                  <RefreshCw />
                  Sync now
                </button>
                {busy && (
                  <button onClick={() => pause().catch(report)}>Pause</button>
                )}
                <button
                  onClick={() => update({ enabled: false }).catch(report)}
                >
                  Disable sync
                </button>
              </>
            ) : (
              <button
                className="primary"
                disabled={working}
                onClick={() => run(enable)}
              >
                {status.cursor && !rows.length
                  ? 'Restore from cloud & enable sync'
                  : 'Enable cloud backup'}
              </button>
            ))}
        </div>
      </section>
      {notice && <p role="status">{notice}</p>}
      {!local && (
        <>
          {!!guest && (
            <section className="panel">
              <h2>{guest} local notes on this device</h2>
              <p>
                Moving these notes makes them available only in this account.
              </p>
              <button
                disabled={working}
                onClick={() =>
                  run(async () => {
                    if (
                      confirm(
                        'Move guest notes and images to this account for backup? They will leave the guest workspace.',
                      )
                    ) {
                      await importGuest()
                    }
                  })
                }
              >
                Move guest notes
              </button>
            </section>
          )}
          {rows
            .filter((r) => r.conflict)
            .map((r) => (
              <Conflict key={r.id} row={r} run={run} />
            ))}
          <section className="panel">
            <h2>Sync preferences</h2>
            {Object.entries({
              images: 'Include images',
              ...(navigator.connection?.type ? { wifi: 'Wi-Fi only' } : {}),
            }).map(([k, label]) => (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={s[k]}
                  onChange={(e) =>
                    update({ [k]: e.target.checked }).catch(report)
                  }
                />
                {label}
              </label>
            ))}
            <p>
              Turning automatic backup off keeps new edits on this device until
              you turn it back on or use Sync now. Existing cloud snapshots
              remain. Excluding images pauses notes that contain them.
            </p>
            {queue
              .filter((o) => o.errorMessage)
              .map((o) => (
                  <div key={o.id}>
                    <p>{o.payload.title || 'Untitled note'} · {o.errorMessage}</p>
                    {o.missingChecksum && (
                      <label>
                        Select original image
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          disabled={busy || working}
                          onChange={event => {
                            const file = event.target.files[0]
                            event.target.value = ''
                            if (file) run(() => restoreImage(o, file))
                          }}
                        />
                      </label>
                    )}
                  </div>
              ))}
            {s.enabled && (
              <button
                onClick={() =>
                  run(async () => {
                    await update({ cursor: 0 })
                    await sync()
                  })
                }
              >
                Restore from cloud
              </button>
            )}
          </section>
          <section className="panel">
            <div className="line">
              <ShieldCheck />
              <h2>Snapshot history</h2>
            </div>
            <p>
              Snapshots preserve uploaded versions. Restoring makes new copies,
              including notes in Trash.
            </p>
            {status.username && (
              <form
                key={status.days + '-' + status.retain}
                className="line"
                onSubmit={(e) => {
                  e.preventDefault()
                  const form = new FormData(e.currentTarget)
                  run(() =>
                    api('backup/schedule', {
                      days: Number(form.get('days')),
                      retain: Number(form.get('retain')),
                    }),
                  )
                }}
              >
                <select
                  name="days"
                  aria-label="Frequency"
                  defaultValue={status.days}
                >
                  <option value="0">Manual only</option>
                  <option value="1">Daily</option>
                  <option value="7">Weekly</option>
                  <option value="30">Monthly</option>
                </select>
                <label>
                  Keep{' '}
                  <input
                    type="number"
                    name="retain"
                    min="1"
                    max="100"
                    defaultValue={status.retain}
                  />
                </label>
                <button>Save schedule</button>
              </form>
            )}
            <button
              className="primary"
              disabled={working || busy || !s.enabled}
              onClick={() =>
                run(async () => {
                  const complete = await sync()
                  const state = useNotes.getState()
                  if (
                    !complete ||
                    state.queue.length ||
                    state.message ||
                    !state.settings.lastSync
                  )
                    throw Error('Complete sync before creating a snapshot.')
                  await api('backup/create', {})
                })
              }
            >
              Create snapshot
            </button>
            {history.map((b) => (
              <div className="line entry" key={b._id}>
                {date(b.createdAt)}
                <button
                  disabled={working}
                  onClick={() =>
                    run(async () =>
                      view({ id: b._id, rows: await api('backup/' + b._id) }),
                    )
                  }
                >
                  Browse
                </button>
                <button
                  disabled={working || !s.enabled}
                  onClick={() => run(() => restore(b._id))}
                >
                  Restore all
                </button>
                <button
                  disabled={working}
                  onClick={() =>
                    run(async () => {
                      if (
                        confirm('Delete this snapshot? Synced notes remain.')
                      ) {
                        await api('backup/' + b._id, null, 'DELETE')
                        view(null)
                      }
                    })
                  }
                >
                  Delete
                </button>
              </div>
            ))}
            {!!history.length && (
              <button
                disabled={working}
                onClick={() =>
                  run(async () => {
                    if (
                      confirm(
                        'Delete all cloud snapshots and stop scheduled backups? Synced notes and version history remain.',
                      )
                    ) {
                      await api('backup', null, 'DELETE')
                      view(null)
                    }
                  })
                }
              >
                Delete all snapshots
              </button>
            )}
            {snapshot && (
              <div>
                <h3>Snapshot contents</h3>
                {snapshot.rows
                  .filter((x) => !x.data.purged && x.entityType === 'note')
                  .map((x) => (
                    <button
                      key={x.seq}
                      disabled={working || !s.enabled}
                      onClick={() =>
                        run(() => restore(snapshot.id, x.entityId))
                      }
                    >
                      Restore {x.data.title || 'Untitled'}{' '}
                      {x.data.deleted ? '(Trash)' : ''}
                    </button>
                  ))}
              </div>
            )}
          </section>
          <section className="panel">
            <h2>Connected devices</h2>
            {devices.map((d) => (
              <div className="line entry" key={d.deviceId}>
                {d.name}
                {d.deviceId === deviceId ? (
                  ' · This device'
                ) : (
                  <button
                    onClick={() =>
                      run(
                        () =>
                          confirm('Revoke all sessions on this device?') &&
                          api('devices/' + d.deviceId, null, 'DELETE'),
                      )
                    }
                  >
                    Remove
                  </button>
                )}
              </div>
            ))}
            <p>
              Signing out keeps this account’s notes on this device. Sign in
              again to access them.
            </p>
            <div className="line">
              <button onClick={() => logout().catch(report)}>Sign out</button>
              <button
                onClick={() =>
                  run(async () => {
                    if (
                      !confirm(
                        'Delete this account, all cloud notes and backups? Export first. Local account data will become inaccessible.',
                      )
                    )
                      return
                    const password = prompt(
                      'Confirm your password to delete the account',
                    )
                    if (password) {
                      await api('account', { password }, 'DELETE')
                      await logout(true)
                    }
                  })
                }
              >
                Delete account & cloud data
              </button>
            </div>
          </section>
        </>
      )}
    </div>
  )
}
