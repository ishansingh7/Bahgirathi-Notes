import { useState } from 'react'
import { ArrowRightLeft, Bell, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { clampDate, converterDate, monthView, shift, supported } from './calendar.js'
import './Calendar.css'

const englishDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const nepaliDays = ['आइत', 'सोम', 'मंगल', 'बुध', 'बिही', 'शुक्र', 'शनि']

function DateRow({ selected, select, bs }) {
  const system = bs ? 'BS' : 'AD'
  const { values, options, names } = converterDate(selected, bs)
  return (
    <div className="converter-row">
      <strong>{system}</strong>
      {['year', 'month', 'day'].map(field => (
        <select key={field} aria-label={system + ' ' + field} value={values[field]}
          onChange={event => select(converterDate(selected, bs, { [field]: Number(event.target.value) }).date)}>
          {options[field].map(value => (
            <option key={value} value={value}>{field === 'month' ? names[value] : value}</option>
          ))}
        </select>
      ))}
    </div>
  )
}

export default function Calendar({ reminders }) {
  const today = shift(new Date(reminders.now))
  const [selected, select] = useState(() => clampDate(today))
  const [converterOpen, setConverterOpen] = useState(false)
  const [nepali, setNepali] = useState(() => localStorage.calendarMode === 'bs')
  const { title, days, previous, next, current } = monthView(selected, nepali)
  const byDay = new Map()
  for (const item of reminders.items) {
    if (item.done) continue
    const key = +shift(new Date(item.at))
    if (!byDay.has(key)) byDay.set(key, [])
    byDay.get(key).push(item)
  }
  const events = byDay.get(+selected) ?? []
  return (
    <section className="calendar" aria-label="Calendar">
      <div className="calendar-top">
        <h1>Calendar</h1>
        <div className="calendar-mode" role="group" aria-label="Calendar system">
          {['English', 'नेपाली'].map((label, i) => (
            <button key={label} lang={i ? 'ne' : 'en'} aria-pressed={nepali === !!i}
              onClick={() => {
                setNepali(!!i)
                localStorage.calendarMode = i ? 'bs' : 'ad'
              }}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="date-converter">
        <button type="button" aria-expanded={converterOpen} aria-controls="converter-fields"
          onClick={() => setConverterOpen(open => !open)}>
          <ArrowRightLeft aria-hidden="true" /> Date Converter <ChevronDown aria-hidden="true" />
        </button>
        <div id="converter-fields" hidden={!converterOpen}>
          <DateRow selected={selected} select={select} bs={false} />
          <DateRow selected={selected} select={select} bs />
        </div>
      </div>
      <div className="month-panel">
        <div className="month-bar">
          <h2 lang={nepali ? 'ne' : 'en'} aria-live="polite">{title}</h2>
          <button aria-label="Previous month" disabled={!previous} onClick={() => select(previous)}>
            <ChevronLeft />
          </button>
          <button aria-label="Today" disabled={!supported(today)} onClick={() => select(today)}>
            {nepali ? 'आज' : 'Today'}
          </button>
          <button aria-label="Next month" disabled={!next} onClick={() => select(next)}>
            <ChevronRight />
          </button>
        </div>
        {(!previous || !next) && <small>Available from २००० to २०९० BS</small>}
        <div className="month-grid">
          {(nepali ? nepaliDays : englishDays).map(day => <span key={day}>{day}</span>)}
          {days.map((day, i) => {
            const marked = byDay.has(+day.date)
            return (
              <button key={+day.date} className="calendar-day"
                style={!i ? { gridColumnStart: day.date.getDay() + 1 } : undefined}
                aria-label={day.ad + ', ' + day.bs + (marked ? ', reminders' : '')}
                aria-current={+day.date === +today ? 'date' : undefined}
                aria-pressed={+day.date === +selected}
                onClick={() => select(day.date)}>
                {nepali ? day.nepaliNumber : day.number}
                <small>{nepali ? day.number : day.nepaliNumber}</small>
                {marked && <i aria-hidden="true" />}
              </button>
            )
          })}
        </div>
        <div className="calendar-selection" aria-live="polite">
          <strong>{nepali ? current.bs : current.ad}</strong>
          <span>{nepali ? current.ad : current.bs}</span>
        </div>
        {events.sort((a, b) => a.at - b.at).map(item => (
          <div className="calendar-event" key={item.id}>
            <Bell size={16} />
            <time>{new Date(item.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time>
            {item.text}
          </div>
        ))}
      </div>
    </section>
  )
}
