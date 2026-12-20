import { useEffect, useRef, useState } from 'react'
import { owner } from './api'
import './Welcome.css'

const moods = [
  ['😊', 'Happy', 'What made you smile today?'],
  ['😌', 'Calm', 'What would you like to remember about this moment?'],
  ['😐', 'Okay', 'What’s one small thing on your mind?'],
  ['😔', 'Sad', 'What might bring you a little comfort today?'],
  ['😟', 'Worried', 'What’s one thing you can take at your own pace?'],
]
const key = 'welcomed:' + owner

export default function Welcome() {
  const dialog = useRef(null)
  const [visible, setVisible] = useState(() => !sessionStorage.getItem(key))
  const [choice, choose] = useState(null)
  const [hour] = useState(() => new Date().getHours())
  const greeting =
    hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const name =
    owner !== 'guest' &&
    (localStorage.getItem('fullName:' + owner) ||
      localStorage.getItem('username:' + owner))
  useEffect(() => {
    if (visible) dialog.current.showModal()
  }, [visible])
  if (!visible) return null
  function dismiss() {
    sessionStorage.setItem(key, '1')
    setVisible(false)
  }
  return (
    <dialog
      className="welcome"
      ref={dialog}
      onClose={dismiss}
      aria-labelledby="welcome-title"
    >
      <p>
        {greeting}
        {name ? ', ' + name : ''}!
      </p>
      <h2 id="welcome-title">How are you feeling today?</h2>
      <div className="moods">
        {moods.map(([icon, label, prompt]) => (
          <button
            key={label}
            aria-pressed={choice === prompt}
            onClick={() => choose(prompt)}
          >
            <span aria-hidden="true">{icon}</span>
            {label}
          </button>
        ))}
      </div>
      <p aria-live="polite">
        {choice || 'This check-in is optional. Your answer won’t be saved.'}
      </p>
      <button className="welcome-action" onClick={() => dialog.current.close()}>
        {choice ? 'Continue to notes' : 'Skip for now'}
      </button>
    </dialog>
  )
}
