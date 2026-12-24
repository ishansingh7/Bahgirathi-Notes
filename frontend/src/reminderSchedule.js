export const repeats = {
  once: 'Once',
  hours: 'Every N hours',
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
  yearly: 'Yearly',
}

export function tasks(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
}

export function fields(timestamp) {
  const d = new Date(timestamp)
  const two = (n) => String(n).padStart(2, '0')
  return {
    date: [d.getFullYear(), two(d.getMonth() + 1), two(d.getDate())].join('-'),
    time: two(d.getHours()) + ':' + two(d.getMinutes()),
  }
}

// Calculate from the original date so a short month never shifts later months.
export function nextTime({ date, time, repeat, hours }, after) {
  const start = new Date(date + 'T' + time)
  if (+start > after) return +start
  if (repeat === 'once') return null
  if (repeat === 'hours') {
    const step = hours * 3600000
    return +start + (Math.floor((after - start) / step) + 1) * step
  }
  const current = new Date(after)
  const candidate = new Date(start)
  if (repeat === 'daily' || repeat === 'weekly') {
    candidate.setFullYear(
      current.getFullYear(),
      current.getMonth(),
      current.getDate(),
    )
    const weekly = repeat === 'weekly'
    if (weekly)
      candidate.setDate(
        candidate.getDate() + ((start.getDay() - current.getDay() + 7) % 7),
      )
    if (+candidate <= after)
      candidate.setDate(candidate.getDate() + (weekly ? 7 : 1))
    candidate.setHours(start.getHours(), start.getMinutes())
  } else {
    const yearly = repeat === 'yearly'
    const month = yearly ? start.getMonth() : current.getMonth()
    const year = current.getFullYear()
    function setMonth(m) {
      const last = new Date(year, m + 1, 0).getDate()
      candidate.setFullYear(year, m, Math.min(start.getDate(), last))
      candidate.setHours(start.getHours(), start.getMinutes())
    }
    setMonth(month)
    if (+candidate <= after) setMonth(month + (yearly ? 12 : 1))
  }
  return +candidate
}
