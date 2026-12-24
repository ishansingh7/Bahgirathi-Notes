import { native } from './platform'
import { device } from './deviceReminders'
import { useState } from 'react'
import { permission } from './useReminders'
import {
  Bell,
  Check,
  Pencil,
  Trash2,
  Clock,
  Plus,
  RotateCcw,
} from 'lucide-react'
import { uuid } from './local'
import { fields, nextTime, repeats, tasks } from './reminderSchedule.js'
import './Reminders.css'

const format = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
})
function Composer({ item, update, close }) {
  const [draft, setDraft] = useState(
    () =>
      item ?? {
        ...fields(Date.now() + 3600000),
        repeat: 'once',
        hours: 1,
        text: '',
      },
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const lines = tasks(draft.text)
  const bind = (name) => ({
    value: draft[name],
    onChange: (e) => setDraft({ ...draft, [name]: e.target.value }),
  })
  async function submit(e) {
    e.preventDefault()
    const start = +new Date(draft.date + 'T' + draft.time)
    const same =
      item &&
      ['date', 'time', 'repeat', 'hours'].every((k) => item[k] === draft[k])
    const at = same ? item.at : nextTime(draft, Date.now())
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(at) ||
      fields(start).time !== draft.time
    )
      return setError(
        'Choose a valid local time. One-time reminders must be in the future.',
      )
    setSaving(true)
    const entries = lines.map((text) => ({
      ...draft,
      text,
      at,
      id: item?.id ?? uuid(),
      done: false,
      alerted: same ? item.alerted : false,
    }))
    const ok = await update((items) =>
      item
        ? items.map((i) => (i.id === item.id ? entries[0] : i))
        : [...entries, ...items],
    )
    setSaving(false)
    if (ok) close()
    else setError('Could not save. Check device storage and try again.')
  }
  return (
    <form className="reminder-form" onSubmit={submit}>
      <h2>{item ? 'Edit reminder' : 'New reminders'}</h2>
      <label>
        {item ? 'Reminder text' : 'Questions or tasks'}
        {item ? (
          <input required {...bind('text')} />
        ) : (
          <textarea
            rows={4}
            placeholder="Type one task or paste 50+ questions, one per line"
            {...bind('text')}
          />
        )}
      </label>
      {!item && (
        <small>
          Each non-empty line becomes a separate reminder with the same
          schedule.
        </small>
      )}
      <div className="reminder-fields">
        <label>
          Start date
          <input type="date" required {...bind('date')} />
        </label>
        <label>
          Time
          <input type="time" required {...bind('time')} />
        </label>
        <label>
          Repeat
          <select {...bind('repeat')}>
            {Object.entries(repeats).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {draft.repeat === 'hours' && (
          <label>
            Hours
            <input
              type="number"
              required
              min="1"
              max="8760"
              {...bind('hours')}
            />
          </label>
        )}
      </div>
      {error && <div role="alert">{error}</div>}
      <div className="line">
        <button className="primary" disabled={saving || !lines.length}>
          {item
            ? 'Save changes'
            : 'Add ' +
              lines.length +
              ' reminder' +
              (lines.length === 1 ? '' : 's')}
        </button>
        <button type="button" disabled={saving} onClick={close}>
          Cancel
        </button>
      </div>
    </form>
  )
}

export default function Reminders({ model, search }) {
  const { items, due, now, loaded, alerts, status, change, update } = model
  const [filter, setFilter] = useState('Active')
  const [composer, open] = useState(null)
  const [warning, setWarning] = useState('')
  const active = items.filter((i) => !i.done)
  const groups = {
    Active: active,
    Due: due,
    Completed: items.filter((i) => i.done),
  }
  const visible = groups[filter]
    .filter((i) => i.text.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => a.at - b.at)
  const modify = (id, fn) =>
    update((all) => all.map((i) => (i.id === id ? fn(i) : i)))
  function finish(i) {
    const at = nextTime(i, Math.max(i.at, Date.now()))
    return at ? { ...i, at, alerted: false } : { ...i, done: true }
  }
  async function settings(exact) {
    try {
      await device.settings({ exact })
    } catch {
      setWarning('Open Bhagirathi in Android settings to change permissions.')
    }
  }
  async function toggleAlerts() {
    setWarning('')
    if (native && !alerts) {
      try {
        if (!(await device.requestAlerts()).enabled) {
          setWarning(
            'Allow notifications in Android settings, then enable device alerts.',
          )
          return
        }
      } catch {
        setWarning('Could not request notifications. Check Android settings.')
        return
      }
    } else if (!native && !alerts && permission() !== 'granted') {
      try {
        if ((await Notification.requestPermission()) !== 'granted') {
          setWarning(
            'Allow notifications in your browser settings to receive alerts.',
          )
          return
        }
      } catch {
        setWarning('Browser notifications are unavailable here.')
        return
      }
    }
    change((data) => ({ ...data, alerts: !alerts }))
  }
  if (!loaded) return <p>Opening reminders…</p>
  return (
    <section className="reminders">
      <div className="line heading">
        <h1>Reminders</h1>
        <button className="primary" onClick={() => open({})}>
          <Plus />
          Add reminders
        </button>
      </div>
      <div className="reminder-info">
        <small>
          Saved on this device only.{' '}
          {native
            ? 'Device alerts work with the app closed. Android controls sound and vibration.'
            : 'Keep the app open for alerts. Missed reminders appear when you return.'}
        </small>
        {native && (
          <>
            <button aria-pressed={!!alerts} onClick={toggleAlerts}>
              <Bell />
              {alerts ? 'Disable' : 'Enable'} device alerts
            </button>
            <button onClick={() => settings(false)}>
              Notification settings
            </button>
            {alerts && status && !status.enabled && (
              <small>Notifications are blocked in Android settings.</small>
            )}
            {alerts && status && !status.exact && (
              <>
                <small>
                  Android may delay alerts. Allow alarms and reminders for
                  precise timing.
                </small>
                <button onClick={() => settings(true)}>
                  Allow precise alarms
                </button>
              </>
            )}
          </>
        )}
        {!native && permission() && (
          <button aria-pressed={!!alerts} onClick={toggleAlerts}>
            <Bell />
            {alerts ? 'Disable' : 'Enable'} browser alerts
          </button>
        )}
      </div>
      {warning && <div role="alert">{warning}</div>}
      {!!due.length && (
        <div role="status" className="line">
          <Bell /> {due.length} due · {due[0].text.slice(0, 90)}
        </div>
      )}
      {composer && (
        <dialog
          className="reminder-dialog"
          ref={(node) => {
            if (node && !node.open) node.showModal()
          }}
          onCancel={() => open(null)}
        >
          <Composer
            item={composer.id ? composer : null}
            update={update}
            close={() => {
              open(null)
              setFilter('Active')
            }}
          />
        </dialog>
      )}
      <div className="line reminder-tabs">
        {Object.entries(groups).map(([name, list]) => (
          <button
            key={name}
            aria-pressed={filter === name}
            onClick={() => setFilter(name)}
          >
            {name} ({list.length})
          </button>
        ))}
      </div>
      {!visible.length && (
        <div className="empty">
          <div className="art">
            <Bell size={68} strokeWidth={1.2} />
          </div>
          <h2>
            {search
              ? 'No matching reminders'
              : filter === 'Due'
                ? 'All caught up'
                : filter === 'Completed'
                  ? 'No completed reminders'
                  : 'What would you like to remember?'}
          </h2>
          {!search && filter === 'Active' && (
            <p>Add a single task or paste 50+ questions, one per line.</p>
          )}
        </div>
      )}
      {visible.map((i) => {
        const dueNow = !i.done && i.at <= now
        const label =
          i.repeat === 'hours'
            ? 'Every ' + i.hours + (+i.hours === 1 ? ' hour' : ' hours')
            : repeats[i.repeat]
        return (
          <div className="reminder-row" key={i.id}>
            <div>
              <strong>{i.text}</strong>
              <small>
                {dueNow && <b>Due · </b>}
                {format.format(i.at)} · {label}
              </small>
            </div>
            <div className="line">
              {i.done ? (
                <button
                  onClick={() =>
                    modify(i.id, (r) => ({
                      ...r,
                      done: false,
                      alerted: false,
                      at: Date.now(),
                    }))
                  }
                >
                  <RotateCcw />
                  Reopen
                </button>
              ) : (
                <>
                  <button
                    title={
                      i.repeat === 'once'
                        ? 'Mark complete'
                        : 'Complete this occurrence and schedule the next'
                    }
                    onClick={() => modify(i.id, finish)}
                  >
                    <Check />
                    {i.repeat === 'once' ? 'Done' : 'Done for now'}
                  </button>
                  {dueNow && (
                    <button
                      onClick={() =>
                        modify(i.id, (r) => ({
                          ...r,
                          at: Date.now() + 600000,
                          alerted: false,
                        }))
                      }
                    >
                      <Clock />
                      Snooze 10 min
                    </button>
                  )}
                  <button aria-label="Edit reminder" onClick={() => open(i)}>
                    <Pencil />
                  </button>
                </>
              )}
              <button
                aria-label="Delete reminder"
                onClick={() => {
                  if (
                    window.confirm(
                      'Delete this reminder and any future repeats?',
                    )
                  )
                    update((all) => all.filter((r) => r.id !== i.id))
                }}
              >
                <Trash2 />
              </button>
            </div>
          </div>
        )
      })}
    </section>
  )
}
