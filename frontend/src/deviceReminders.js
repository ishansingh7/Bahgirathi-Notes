import { registerPlugin } from '@capacitor/core'

export const device = registerPlugin('DeviceReminders')

export function deviceItems(data) {
  if (!data.alerts) return []
  return data.items
    .filter((item) => !item.done)
    .map(({ id, text, at, date, time, repeat, hours }) => ({
      id,
      text: text.slice(0, 500),
      at,
      repeat,
      hours: Number(hours),
      start: +new Date(date + 'T' + time),
      rule: [date, time, repeat, hours].join('/'),
    }))
}

let switching = false
export async function clearDeviceReminders() {
  switching = true
  try {
    await device.sync({ items: [] })
  } catch (error) {
    switching = false
    throw error
  }
}

export function scheduleDeviceReminders(data) {
  if (!switching) return device.sync({ items: deviceItems(data) })
}
