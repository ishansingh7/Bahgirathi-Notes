import NepaliDate from 'nepali-date-converter'

// Keep calendar arithmetic in local civil days, including across DST changes.
export function shift(date, days = 0) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, 12)
}

const first = shift(new NepaliDate(2000, 0, 1).toJsDate())
const last = shift(new NepaliDate(2090, 11, 30).toJsDate())
export const supported = date => date >= first && date <= last
export const clampDate = date => date < first ? first : date > last ? last : date

const monthYear = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' })
const fullDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'long' })

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
const months = range(0, 11)
const adNames = months.map(month => new Date(2000, month).toLocaleString('en-US', { month: 'long' }))
const bsNames = months.map(month => new NepaliDate(2080, month, 1).format('MMMM', 'np'))

function parts(date, bs) {
  if (bs) {
    const { year, month, date: day } = new NepaliDate(date).getBS()
    return { year, month, day }
  }
  return { year: date.getFullYear(), month: date.getMonth(), day: date.getDate() }
}

// Keep the day when possible, including when moving between unequal BS months.
export function converterDate(selected, bs, change = {}) {
  const min = parts(first, bs)
  const max = parts(last, bs)
  const { year, month, day } = { ...parts(selected, bs), ...change }
  const available = months.slice(year === min.year ? min.month : 0, year === max.year ? max.month + 1 : 12)
  const m = Math.max(available[0], Math.min(month, available.at(-1)))
  const start = bs ? shift(new NepaliDate(year, m, 1).toJsDate()) : new Date(year, m, 1, 12)
  const minDay = year === min.year && m === min.month ? min.day : 1
  let maxDay = max.day
  if (year !== max.year || m !== max.month) {
    const next = bs
      ? shift(new NepaliDate(year + Number(m === 11), (m + 1) % 12, 1).toJsDate())
      : new Date(year, m + 1, 1, 12)
    maxDay = parts(shift(next, -1), bs).day
  }
  const d = Math.max(minDay, Math.min(day, maxDay))
  return {
    date: shift(start, d - 1),
    values: { year, month: m, day: d },
    options: { year: range(min.year, max.year), month: available, day: range(minDay, maxDay) },
    names: bs ? bsNames : adNames,
  }
}

export function calendarDay(date) {
  const bs = new NepaliDate(date)
  return {
    date,
    ad: fullDate.format(date),
    bs: bs.format('D MMMM YYYY', 'np'),
    number: date.getDate(),
    nepaliNumber: bs.format('D', 'np'),
    englishMonth: monthYear.format(date),
    nepaliMonth: bs.format('MMMM YYYY', 'np'),
    bsDay: bs.getDate(),
  }
}

export function monthView(selected, nepali) {
  const current = calendarDay(selected)
  const key = nepali ? 'nepaliMonth' : 'englishMonth'
  const start = clampDate(shift(selected, 1 - (nepali ? current.bsDay : current.number)))
  const days = []
  let date = start
  while (supported(date)) {
    const day = calendarDay(date)
    if (day[key] !== current[key]) break
    days.push(day)
    date = shift(date, 1)
  }
  const previous = shift(start, -1)
  return {
    title: current[key],
    days,
    previous: supported(previous) ? previous : null,
    next: supported(date) ? date : null,
    current,
  }
}
