import { useEffect, useRef } from 'react'
import { CircleUserRound, LayoutGrid, List, Menu, RefreshCw, Search, Moon, Sun, X } from 'lucide-react'
import logo from '../../assets/logo.png'
import './Header.css'

function Header({
  showingReminders, toggleSidebar, search, setSearch, gridView, setGridView,
  darkMode, setDarkMode, onRefresh, onProfile,
}) {
  const searchInput = useRef(null)
  const themeLabel = darkMode ? 'Switch to light mode' : 'Switch to dark mode'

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
      <div className="header-left">
        <button className="icon-btn" aria-label="Toggle sidebar" onClick={toggleSidebar}>
          <Menu size={21} />
        </button>
        <div className="logo">
          <img src={logo} alt="" />
          <span>Bhagirathi</span>
        </div>
      </div>

      <div className="search-bar" role="search">
        <Search size={16} aria-hidden="true" />
        <input
          ref={searchInput}
          aria-label={showingReminders ? 'Search reminders' : 'Search notes'}
          aria-keyshortcuts="/"
          placeholder="Search notes…"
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
          <button className="icon-btn" aria-label="Clear search" onClick={() => {
            setSearch('')
            searchInput.current.focus()
          }}>
            <X size={17} />
          </button>
        ) : <kbd aria-hidden="true">/</kbd>}
      </div>

      <div className="header-actions">
        {!showingReminders && <div className="note-actions">
          <button className="icon-btn" aria-label="Refresh notes" title="Refresh notes"
            onClick={onRefresh}>
            <RefreshCw size={20} />
          </button>
          <div className="view-switch" role="group" aria-label="Note layout">
            <button className="icon-btn" aria-label="Grid view" aria-pressed={gridView}
              title="Grid view" onClick={() => !gridView && setGridView(true)}>
              <LayoutGrid size={18} />
            </button>
            <button className="icon-btn" aria-label="List view" aria-pressed={!gridView}
              title="List view" onClick={() => gridView && setGridView(false)}>
              <List size={19} />
            </button>
          </div>
        </div>}

        <div className="header-right">
          <button className="icon-btn theme-toggle" aria-label={themeLabel}
            title={themeLabel} onClick={() => setDarkMode(!darkMode)}>
            {darkMode ? <Sun size={20} /> : <Moon size={20} />}
          </button>
          <button className="icon-btn" aria-label="Profile" title="Profile" onClick={onProfile}>
            <CircleUserRound size={23} />
          </button>
        </div>
      </div>
    </header>
  )
}

export default Header
