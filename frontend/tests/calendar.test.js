import test from 'node:test'
import assert from 'node:assert/strict'
import { monthView, shift, clampDate, converterDate } from '../src/calendar.js'

test('editing either calendar converts the same local date', () => {
  const start = new Date(2026, 0, 1, 12)
  const ad = converterDate(start, false, { month: 3, day: 14 })
  const bs = { year: 2083, month: 0, day: 1 }
  assert.deepEqual(converterDate(ad.date, true).values, bs)
  assert.deepEqual(converterDate(start, true, bs).date, ad.date)
  assert.equal(converterDate(new Date(2028, 1, 29), false, { year: 2027 }).values.day, 28)
})

test('converter respects partial AD months and variable BS month lengths', () => {
  for (const year of [1900, 2100]) {
    const edge = clampDate(new Date(year, 0))
    for (const bs of [false, true]) assert.deepEqual(converterDate(edge, bs).date, edge)
  }
  const selected = new Date(2026, 3, 14)
  for (let month = 0; month < 12; month++) {
    const end = converterDate(selected, true, { month, day: 32 })
    assert.equal(end.values.month, month)
    assert.equal(converterDate(shift(end.date, 1), true).values.day, 1)
  }
})

test('switching calendars preserves the day across Nepali New Year', () => {
  const first = new Date(2026, 3, 14, 12)
  const bs = monthView(first, true)
  assert.equal(bs.title, 'बैशाख २०८३')
  assert.equal(bs.days[0].date.getDay(), 2)
  assert.equal(bs.current.nepaliNumber, '१')
  assert.equal(+bs.previous, +shift(first, -1))
  assert.equal(monthView(bs.previous, true).title.endsWith('२०८२'), true)
  assert.equal(monthView(first, false).current.ad, 'April 14, 2026')
})

test('Poush spans the Gregorian year boundary and February includes leap day', () => {
  const view = monthView(new Date(2026, 11, 27, 12), true)
  assert.equal(view.current.bs, '१२ पौष २०८३')
  assert.equal(view.days[16].ad, 'January 1, 2027')
  assert.equal(monthView(new Date(2028, 1, 1, 12), false).days.length, 29)
})

test('both modes stop at the supported calendar boundaries', () => {
  for (const mode of [true, false]) {
    assert.equal(monthView(clampDate(new Date(1900, 0)), mode).previous, null)
    assert.equal(monthView(clampDate(new Date(2100, 0)), mode).next, null)
  }
})
