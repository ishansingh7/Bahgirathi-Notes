import { useEffect, useRef } from 'react'
import logo from '../../assets/logo.png'
import './Header.css'

function Header({ showingReminders, toggleSidebar, open, search, setSearch }) {
  const searchInput = useRef(null)

  useEffect(() => {
    function focusSearch(event) {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey ||
          event.defaultPrevented || event.target.isContentEditable ||
          event.target.matches('input, textarea, select')) return

      event.preventDefault()
      searchInput.current.focus()
    }

    document.addEventListener('keydown', focusSearch)
    return () => document.removeEventListener('keydown', focusSearch)
  }, [])

  return (
    <header className="header">
      <div className="logo">
        <img src={logo} alt="" />
        <span>Bhagirathi</span>
      </div>
      <button className="menu-toggle" aria-expanded={open} onClick={toggleSidebar}>
        Menu
      </button>
      <div className="search-bar" role="search">
        <input
          ref={searchInput}
          aria-label={showingReminders ? 'Search reminders' : 'Search notes'}
          aria-keyshortcuts="/"
          placeholder={showingReminders ? 'Search reminders…' : 'Search notes…'}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setSearch('')
              event.currentTarget.blur()
            }
          }}
        />
        {search ? (
          <button className="clear-search" aria-label="Clear search" onClick={() => {
            setSearch('')
            searchInput.current.focus()
          }}>
            Clear
          </button>
        ) : <kbd aria-hidden="true">/</kbd>}
      </div>
    </header>
  )
}

export default Header
