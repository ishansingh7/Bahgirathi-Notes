import { Menu } from 'lucide-react'
import './Header.css'

export default function Header({ toggleSidebar, open }) {
  return (
    <header className="header">
      <button
        className="menu-toggle"
        aria-label="Menu"
        aria-expanded={open}
        aria-controls="sidebar"
        onClick={toggleSidebar}
      >
        <Menu size={23} aria-hidden="true" />
      </button>
      <span className="wordmark">Bhagirathi</span>
    </header>
  )
}
