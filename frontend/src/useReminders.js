import { native } from './platform'
import { device, scheduleDeviceReminders } from './deviceReminders'
import { useEffect, useState } from 'react'
import { owner } from './api'
import { transact } from './storage'
import { uuid } from './local'
import { nextTime } from './reminderSchedule.js'
const key = 'reminders'
const read = async (t) =>
  (await t.meta.get(key)) ?? { id: key, items: [], alerts: false }
export const permission = () => window.Notification?.permission

async function notify(items) {
  const title =
    items.length === 1 ? 'Reminder' : items.length + ' reminders due'
  const options = {
    body: items[0].text,
    tag: 'bhagirathi-reminders',
    icon: '/icon-192.png',
  }
  const registration = await navigator.serviceWorker?.getRegistration()
  if (registration?.active) await registration.showNotification(title, options)
  else new Notification(title, options)
}

export function useReminders(ready) {
  const [status, setStatus] = useState(null)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!ready) return
    let active = true
    function load(event) {
      if (event?.type === 'storage' && event.key !== 'reminder-change') return
      transact(owner, read)
        .then((value) => {
          if (active) {
            setData(value)
            setNow(Date.now())
          }
        })
        .catch(() => setError('Could not load reminders.'))
    }
    load()
    const listener = native && device.addListener('resume', load)
    window.addEventListener('focus', load)
    window.addEventListener('storage', load)
    return () => {
      active = false
      if (listener) listener.then((handle) => handle.remove())
      window.removeEventListener('focus', load)
      window.removeEventListener('storage', load)
    }
  }, [ready])

  useEffect(() => {
    if (!native || !data) return
    let active = true
    scheduleDeviceReminders(data)
      ?.then((value) => {
        if (active) setStatus(value)
      })
      .catch(() => {
        if (active)
          setError(
            'Could not schedule Android alerts. Reopen the app to retry.',
          )
      })
    return () => {
      active = false
    }
  }, [data])

  async function change(update) {
    try {
      const saved = await transact(owner, async (t) => {
        const value = update(await read(t))
        await t.meta.put(value)
        return value
      })
      setError('')
      setData(saved)
      setNow(Date.now())
      try {
        localStorage.setItem('reminder-change', uuid())
      } catch {
        // The transaction succeeded. Other tabs will refresh on focus.
      }
      return true
    } catch {
      setError('Could not save reminders. Check device storage and try again.')
      return false
    }
  }

  useEffect(() => {
    if (!data) return
    const fresh = []
    let wake = now + 60000
    for (const item of data.items) {
      if (item.done) continue
      const alarm = item.alerted ? item.nextAlert : item.at
      if (alarm == null) continue
      if (alarm <= now) fresh.push(item)
      else wake = Math.min(wake, alarm)
    }
    if (!fresh.length) {
      const timer = setTimeout(
        () => setNow(Date.now()),
        Math.max(0, wake - Date.now()),
      )
      return () => clearTimeout(timer)
    }
    // Claim due occurrences transactionally across tabs. Collapse missed repeats.
    const ids = new Set(fresh.map((i) => i.id))
    const timer = setTimeout(() => {
      const claimed = []
      change((current) => ({
        ...current,
        items: current.items.map((item) => {
          if (!ids.has(item.id) || item.done) return item
          const alarm = item.alerted ? item.nextAlert : item.at
          if (alarm == null || alarm > now) return item
          claimed.push(item)
          return { ...item, nextAlert: nextTime(item, now), alerted: true }
        }),
      })).then((ok) => {
        if (
          !native &&
          ok &&
          claimed.length &&
          data.alerts &&
          permission() === 'granted'
        )
          notify(claimed).catch(() =>
            setError('Browser alert failed. Due reminders are shown here.'),
          )
      })
    }, 0)
    return () => clearTimeout(timer)
  }, [data, now])

  const items = data?.items ?? []
  const due = items.filter((i) => !i.done && i.at <= now)
  return {
    items,
    due,
    now,
    error,
    status,
    loaded: !!data,
    alerts: data?.alerts,
    change,
    update: (fn) =>
      change((current) => ({ ...current, items: fn(current.items) })),
  }
}
