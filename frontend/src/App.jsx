import { useState, useEffect, useRef } from 'react'
import {
  ArrowLeft,
  CalendarDays,
  Check,
  Palette,
  SlidersHorizontal,
  NotebookPen,
  Star,
  Archive,
  Trash2,
  Cloud,
  CloudCheck,
  Download,
  Smartphone,
  Plus,
  Pin,
  ImagePlus,
  X,
  ArchiveRestore,
  RotateCcw,
  Folder,
  Tag,
  HardDrive,
  ListChecks,
} from 'lucide-react'
import Header from './Components/Header/Header'
import Dashboard, { Account } from './Dashboard'
import { owner } from './api'
import { showInstaller } from './platform'
import Welcome from './Welcome'
import { applyUpdate, checkForUpdates } from './updates'
import { blank, uuid, now } from './local'
import { fileStore, checksum } from './storage'
import { useNotes, start, save, sync, download, report } from './sync'
import logo from './assets/logo.png'
import './App.css'
import './Editor.css'

const views = [
  ['All notes', NotebookPen, (n) => !n.deleted && !n.archived],
  ['Favorites', Star, (n) => n.favorite && !n.deleted],
  ['Archive', Archive, (n) => n.archived && !n.deleted],
  ['Trash', Trash2, (n) => n.deleted],
]
function Photo({ file }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    let url,
      live = true
    async function load() {
      let blob
      try {
        blob = await fileStore(owner, file.checksum)
      } catch {
        blob = await download(file, true)
      }
      if (live) {
        url = URL.createObjectURL(blob)
        setSrc(url)
      }
    }
    load().catch(() => {})
    return () => {
      live = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [file])
  return (
    <button
      className="photo"
      onClick={async () => {
        try {
          const blob = await download(file)
          const a = document.createElement('a')
          a.download = file.fileName
          a.href = URL.createObjectURL(blob)
          a.click()
          setTimeout(() => URL.revokeObjectURL(a.href), 1000)
        } catch (e) {
          report(e)
        }
      }}
    >
      {src ? <img src={src} alt={file.fileName} /> : file.fileName}
    </button>
  )
}
const backgrounds = ['paper', 'rose', 'sand', 'sage', 'lilac', 'sky', 'peach']
const inks = {
  ink: 'Default',
  berry: 'Berry',
  ocean: 'Ocean',
  forest: 'Forest',
  plum: 'Plum',
  umber: 'Umber',
}
function noteStyle(data) {
  return {
    '--note-size': (data.fontSize ?? 16) + 'px',
    '--note-text':
      'var(--' +
      (Object.hasOwn(inks, data.textColor) ? data.textColor : 'ink') +
      ')',
  }
}
function Editor({ row, close }) {
  const dialog = useRef()
  const [data, set] = useState(row.data)
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  const patch = (fields) => set((old) => ({ ...old, ...fields }))
  useEffect(() => {
    const el = dialog.current
    el.showModal()
    return () => el.close()
  }, [])
  async function add(file) {
    if (!file) return
    wait(true)
    try {
      if (
        !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
        file.size > 12582912 ||
        data.files.length >= 20
      )
        throw Error('Choose up to 20 JPEG, PNG or WebP images, 12 MB each.')
      const key = await checksum(file)
      await fileStore(owner, key, file)
      patch({
        files: [
          ...data.files,
          {
            attachmentId: uuid(),
            checksum: key,
            fileName: file.name.slice(0, 250),
            mimeType: file.type,
            fileSize: file.size,
          },
        ],
      })
    } catch (e) {
      warn(e.message)
    } finally {
      wait(false)
    }
  }
  async function submit(copy) {
    wait(true)
    try {
      await save(copy ? uuid() : row.id, data, copy ? 0 : row.localVersion)
      close()
    } catch (e) {
      warn(e.message)
    } finally {
      wait(false)
    }
  }
  function cancel() {
    if (data === row.data || confirm('Discard unsaved changes?')) close()
  }
  const [options, showOptions] = useState(false)
  const filePicker = useRef()
  const canSave =
    !busy && !!(data.title.trim() || data.content.trim() || data.files.length)
  const words = data.content.match(/\S+/g)?.length ?? 0
  const checklist = data.contentType === 'checklist'
  const label = row.localVersion ? 'Edit note' : 'New note'
  return (
    <dialog
      ref={dialog}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault()
        if (options) showOptions(false)
        else cancel()
      }}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          e.preventDefault()
          if (canSave) submit(false)
        }
      }}
      className={'editor ' + data.color}
      style={noteStyle(data)}
    >
      <header className="editor-bar">
        <button
          aria-label="Back to notes"
          title="Back to notes"
          onClick={cancel}
        >
          <ArrowLeft />
        </button>
        <img className="editor-logo" src={logo} alt="Bhagirathi" />
        <strong>{label}</strong>
        <button
          className="pin-note"
          title={data.pinned ? 'Unpin note' : 'Pin note'}
          aria-pressed={!!data.pinned}
          onClick={() => patch({ pinned: !data.pinned })}
        >
          <Pin />
        </button>
        <button
          className="primary"
          disabled={!canSave}
          onClick={() => submit(false)}
        >
          <Check />
          Save note
        </button>
      </header>
      <div className="studio">
        <section className="sheet">
          <div className="writing">
            <div className="dateline">
              <CalendarDays size={16} />
              {new Date(data.createdAt).toLocaleDateString(undefined, {
                weekday: 'long',
                month: 'long',
                day: 'numeric',
                year: 'numeric',
              })}
            </div>
            <input
              autoFocus
              className="title"
              aria-label="Note title"
              placeholder="Title"
              maxLength={300}
              value={data.title}
              onChange={(e) => patch({ title: e.target.value })}
            />
            <textarea
              aria-label="Note text"
              placeholder={checklist ? 'One task per line' : 'Start writing…'}
              maxLength={200000}
              value={data.content}
              onChange={(e) => patch({ content: e.target.value })}
            />
            {!!data.files.length && (
              <div className="attachments">
                <div className="line">
                  {data.files.map((f) => (
                    <div key={f.attachmentId}>
                      <Photo file={f} />
                      <button
                        title="Remove image"
                        onClick={() =>
                          patch({ files: data.files.filter((x) => x !== f) })
                        }
                      >
                        <X size={16} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {error && (
              <p role="alert">
                {error}{' '}
                <button disabled={busy} onClick={() => submit(true)}>
                  Save a new copy
                </button>
              </p>
            )}
          </div>
          <footer className="editor-footer">
            <input
              hidden
              ref={filePicker}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => {
                add(e.target.files[0])
                e.target.value = ''
              }}
            />
            <button
              title="Add image"
              disabled={busy}
              onClick={() => filePicker.current.click()}
            >
              <ImagePlus />
              Image
            </button>
            <button
              title="Checklist"
              aria-pressed={checklist}
              onClick={() =>
                patch({ contentType: checklist ? 'text' : 'checklist' })
              }
            >
              <ListChecks />
              Checklist
            </button>
            <button
              className="options-toggle"
              aria-expanded={options}
              aria-controls="note-options"
              onClick={() => showOptions(true)}
            >
              <SlidersHorizontal />
              Style
            </button>
            <small>
              {words} {words === 1 ? 'word' : 'words'}
            </small>
          </footer>
        </section>
        {options && (
          <button
            aria-label="Dismiss options"
            className="options-shade"
            onClick={() => showOptions(false)}
          />
        )}
        <section
          id="note-options"
          className={'note-options' + (options ? ' expanded' : '')}
        >
          <div className="options-title">
            <Palette />
            <h2>Appearance</h2>
            <button title="Close options" onClick={() => showOptions(false)}>
              <X />
            </button>
          </div>
          <div className="format">
            <div className="line">
              <label>
                Text color
                <select
                  value={data.textColor ?? 'ink'}
                  onChange={(e) => patch({ textColor: e.target.value })}
                >
                  {Object.entries(inks).map(([key, name]) => (
                    <option key={key} value={key}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Font size
                <select
                  value={data.fontSize ?? 16}
                  onChange={(e) => patch({ fontSize: Number(e.target.value) })}
                >
                  {[12, 14, 16, 18, 20, 24, 28, 32, 36].map((size) => (
                    <option key={size} value={size}>
                      {size} px
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div
              className="line swatches"
              role="group"
              aria-label="Note background"
            >
              <span>Background</span>
              {backgrounds.map((c) => (
                <button
                  key={c}
                  className={'dot ' + c}
                  aria-pressed={data.color === c}
                  title={'Background ' + c}
                  onClick={() => patch({ color: c })}
                >
                  {data.color === c && <Check />}
                </button>
              ))}
            </div>
          </div>

          <div className="options-title organize">
            <Folder />
            <h2>Organize</h2>
          </div>
          <div className="metadata">
            <div className="line">
              <Folder size={17} />
              <input
                maxLength={100}
                aria-label="Folder"
                placeholder="Folder"
                value={data.folderId || ''}
                onChange={(e) => patch({ folderId: e.target.value })}
              />
            </div>
            <div className="line">
              <Tag size={17} />
              <input
                aria-label="Labels"
                placeholder="Labels, separated by commas"
                value={data.labels.join(',')}
                onChange={(e) =>
                  patch({
                    labels: e.target.value
                      .split(',')
                      .slice(0, 50)
                      .map((s) => s.slice(0, 80)),
                  })
                }
              />
            </div>
          </div>
          <button
            className="primary done-options"
            onClick={() => showOptions(false)}
          >
            Done
          </button>
        </section>
      </div>
    </dialog>
  )
}
function Card({ row, edit }) {
  const n = row.data
  function change(fields, action) {
    save(row.id, { ...n, ...fields }, row.localVersion, action).catch(report)
  }
  const actions = n.deleted
    ? [
        [
          'Restore',
          RotateCcw,
          () => change({ deleted: false, deletedAt: null }, 'RESTORE'),
        ],
        [
          'Delete permanently',
          Trash2,
          () => {
            if (
              confirm(
                'Remove this note permanently from active devices? Historical cloud versions and snapshots may remain.',
              )
            )
              change({ ...blank(), deleted: true, purged: true }, 'DELETE')
          },
        ],
      ]
    : [
        ['Pin', Pin, () => change({ pinned: !n.pinned }, 'PIN'), n.pinned],
        ['Favorite', Star, () => change({ favorite: !n.favorite }), n.favorite],
        [
          n.archived ? 'Unarchive' : 'Archive',
          n.archived ? ArchiveRestore : Archive,
          () => change({ archived: !n.archived }, 'ARCHIVE'),
        ],
        [
          'Trash',
          Trash2,
          () => {
            if (
              confirm(
                'Move to Trash' +
                  (owner === 'guest'
                    ? ' on this device'
                    : ' on all synced devices') +
                  '?',
              )
            )
              change({ deleted: true, deletedAt: now() }, 'DELETE')
          },
        ],
      ]
  return (
    <article className={'card ' + n.color} style={noteStyle(n)}>
      {n.files?.[0] && <Photo file={n.files[0]} />}
      <button className="open" disabled={n.deleted} onClick={edit}>
        <strong>{n.title || 'Untitled'}</strong>
        {n.contentType !== 'checklist' && <span>{n.content}</span>}
      </button>
      {n.contentType === 'checklist' &&
        n.content.split('\n').map((task, i, all) => (
          <label className="task" key={i}>
            <input
              type="checkbox"
              disabled={n.deleted}
              checked={task.startsWith('[x] ')}
              onChange={(e) => {
                all[i] = e.target.checked ? '[x] ' + task : task.slice(4)
                change({ content: all.join('\n') })
              }}
            />
            {task.replace(/^\[x\] /, '')}
          </label>
        ))}
      <small>
        {[n.folderId, ...(n.labels || []).filter(Boolean).map((x) => '#' + x)]
          .filter(Boolean)
          .join(' · ')}
      </small>
      <div className="line">
        <small>
          {row.syncStatus === 'local'
            ? new Date(n.updatedAt).toLocaleDateString()
            : row.syncStatus}
        </small>
        {actions.map(([label, Icon, fn, on]) => (
          <button key={label} title={label} aria-pressed={on} onClick={fn}>
            <Icon size={17} />
          </button>
        ))}
      </div>
    </article>
  )
}
const passwordReset =
  owner === 'guest' && sessionStorage.getItem('passwordReset') === '1'
sessionStorage.removeItem('passwordReset')

export default function App() {
  const [open, toggle] = useState(() => innerWidth > 760)
  const [search, setSearch] = useState('')
  const [fallback, setFallback] = useState({
    grid: localStorage.view !== 'list',
    dark: localStorage.theme === 'dark',
  })
  const [page, go] = useState(passwordReset ? 'Account' : 'All notes')
  const [editing, edit] = useState(null)
  const [release, setRelease] = useState(null)
  const [later, setLater] = useState(false)
  const [updating, setUpdating] = useState(false)
  const [updateFailed, setUpdateFailed] = useState(false)
  const { rows, settings, queue, message, ready, busy } = useNotes()
  useEffect(start, [])
  useEffect(() => {
    if (ready) return checkForUpdates((update) => {
      setRelease(update)
      setLater(false)
      setUpdateFailed(false)
    })
  }, [ready])
  async function restart() {
    if (!release || busy || editing || updating) return
    setUpdating(true)
    try {
      await applyUpdate(release)
    } catch {
      setUpdating(false)
      setUpdateFailed(true)
    }
  }
  const preference = rows.find(
    (r) => r.type === 'setting' && r.data.title === 'Appearance',
  )
  const grid = preference
    ? preference.data.content.includes('grid')
    : fallback.grid
  const dark = preference
    ? preference.data.content.includes('dark')
    : fallback.dark
  function appearance(grid, dark) {
    setFallback({ grid, dark })
    if (owner === 'guest') {
      localStorage.theme = dark ? 'dark' : 'light'
      localStorage.view = grid ? 'grid' : 'list'
      return
    }
    const data = {
      ...blank(),
      ...preference?.data,
      title: 'Appearance',
      content: (grid ? 'grid' : 'list') + ' ' + (dark ? 'dark' : 'light'),
    }
    save(
      preference?.id || '0993e42b-33fa-4488-8204-6b508f26728c',
      data,
      preference?.localVersion || 0,
      'UPDATE',
      'setting',
    ).catch(report)
  }
  const notes = rows.filter((r) => r.type === 'note' && !r.data.purged)
  const groups = [
    ...new Set(
      notes
        .flatMap(({ data: n }) =>
          n.deleted
            ? []
            : [
                n.folderId && '📁 ' + n.folderId,
                ...(n.labels || []).filter(Boolean).map((l) => '# ' + l),
              ],
        )
        .filter(Boolean),
    ),
  ]
  const backup = page === 'Backup & sync'
  const filtered = notes
    .filter(
      ({ data: n }) =>
        (views.find((v) => v[0] === page)?.[2](n) ??
          (!n.deleted &&
            (page === '📁 ' + n.folderId ||
              n.labels?.some((l) => page === '# ' + l)))) &&
        [n.title, n.content, n.folderId, ...(n.labels || [])]
          .join(' ')
          .toLowerCase()
          .includes(search.toLowerCase()),
    )
    .sort(
      (a, b) =>
        Number(!!b.data.pinned) - Number(!!a.data.pinned) ||
        b.data.updatedAt.localeCompare(a.data.updatedAt),
    )
  function navigate(next) {
    go(next)
    setSearch('')
    if (innerWidth <= 760) toggle(false)
  }
  const cloud = () => navigate('Backup & sync')
  const profile = () => navigate(owner === 'guest' ? 'Account' : 'Backup & sync')
  const create = () =>
    edit({
      id: uuid(),
      localVersion: 0,
      data: {
        ...blank(),
        ...(page.startsWith('📁 ')
          ? { folderId: page.slice(3) }
          : page.startsWith('# ')
            ? { labels: [page.slice(2)] }
            : page === 'Favorites'
              ? { favorite: true }
              : {}),
      },
    })
  const Status = settings.enabled ? CloudCheck : HardDrive
  return (
    <div className={'app' + (dark ? ' dark' : '')}>
      {ready && !passwordReset && <Welcome />}
      <Header
        toggleSidebar={() => toggle(!open)}
        search={search}
        setSearch={(s) => {
          if (backup || page === 'Account') go('All notes')
          setSearch(s)
        }}
        gridView={grid}
        setGridView={(v) => appearance(v, dark)}
        darkMode={dark}
        setDarkMode={(v) => appearance(grid, v)}
        onRefresh={() => sync()}
        onProfile={profile}
      />
      <div className="workspace">
        {open && (
          <>
            <button
              className="scrim"
              aria-label="Close menu"
              onClick={() => toggle(false)}
            />
            <aside>
              <button className="primary" onClick={create}>
                <Plus />
                New note
              </button>
              <nav>
                {views.map(([label, Icon, test]) => (
                  <button
                    key={label}
                    aria-current={page === label}
                    onClick={() => navigate(label)}
                  >
                    <Icon />
                    {label}
                    <small>{notes.filter((r) => test(r.data)).length}</small>
                  </button>
                ))}
                {owner === 'guest' && (
                  <button aria-current={page === 'Account'} onClick={profile}>
                    <CloudCheck />
                    Sign in or create account
                  </button>
                )}
                <button aria-current={backup} onClick={cloud}>
                  <Cloud />
                  Backup & sync
                </button>
                {release && later && (
                  <button onClick={() => { setLater(false); navigate('All notes') }}>
                    <Download /> Update available
                  </button>
                )}
              </nav>
              {showInstaller && (
                <nav aria-label="Mobile app" className="mobile-app">
                  <small>Mobile app</small>
                  <details className="web-install">
                    <summary>Install the web app</summary>
                    <p>
                      On Android, open this site in Chrome. Tap ⋮, then
                      <strong> Add to Home screen</strong> and choose
                      <strong> Install</strong> or <strong>Create shortcut</strong>.
                      You can keep Advanced Protection on.
                    </p>
                  </details>
                  <a className="apk" href="/downloads/Bhagirathi.apk" download>
                    <Smartphone size={22} aria-hidden="true" />
                    <span>Download Android APK</span>
                    <Download size={17} aria-hidden="true" />
                  </a>
                </nav>
              )}
              {!!groups.length && (
                <nav>
                  <small>FOLDERS & LABELS</small>
                  {groups.map((g) => (
                    <button
                      key={g}
                      aria-current={page === g}
                      onClick={() => navigate(g)}
                    >
                      {g}
                    </button>
                  ))}
                </nav>
              )}
              <button className="status" onClick={cloud}>
                <Status />
                {!settings.enabled
                  ? 'Local only'
                  : !settings.auto
                    ? 'Auto backup off'
                    : busy
                      ? 'Syncing…'
                      : queue.length
                        ? queue.length + ' pending'
                        : settings.lastSync
                          ? 'Synced'
                          : 'Sync enabled'}
              </button>
            </aside>
          </>
        )}
        <main>
          {release && !later && !editing && !backup && page !== 'Account' && (
            <section className="release-notice" aria-label="App update">
              <div role="status">
                <strong><Download size={18} /> Update ready</strong>
                {updateFailed
                  ? 'Close and reopen Bhagirathi to finish updating.'
                  : busy
                    ? 'You can update when your notes finish syncing.'
                    : 'Restart Bhagirathi to use the latest version.'}
              </div>
              <div className="line">
                <button disabled={updating} onClick={() => setLater(true)}>Later</button>
                <button className="primary" disabled={busy || updating} onClick={restart}>
                  {updating ? 'Updating…' : 'Update now'}
                </button>
              </div>
            </section>
          )}
          {message && <div role="status">{message}</div>}
          {page === 'Account' ? (
            <Account
              passwordReset={passwordReset}
              back={() => navigate('All notes')}
            />
          ) : backup ? (
            <Dashboard account={profile} back={() => navigate('All notes')} />
          ) : (
            <>
              <div className="line heading">
                <h1>{page}</h1>
                <small>{filtered.length}</small>
                {!open && (
                  <button className="primary" onClick={create}>
                    <Plus />
                    New note
                  </button>
                )}
              </div>
              {!ready ? (
                <p>
                  {message
                    ? 'Local storage could not open. Keep the original device data and retry after checking storage access.'
                    : 'Opening local notes…'}
                </p>
              ) : filtered.length ? (
                <section className={grid ? 'cards' : 'list'}>
                  {filtered.map((r) => (
                    <Card key={r.id} row={r} edit={() => edit(r)} />
                  ))}
                </section>
              ) : (
                <section className="empty">
                  <div className="art">
                    <NotebookPen strokeWidth={1.15} size={78} />
                  </div>
                  <h2>
                    {search
                      ? 'No matching notes'
                      : page === 'All notes'
                        ? 'Your first note starts here'
                        : page + ' is empty'}
                  </h2>
                  {page === 'All notes' && !search && (
                    <>
                      <p>
                        Capture an idea, a list, or a photo. Notes save on this
                        device, even offline.
                      </p>
                      <button className="primary" onClick={create}>
                        <Plus />
                        Create a note
                      </button>
                      <button onClick={profile}>
                        <Cloud />
                        Restore from cloud
                      </button>
                    </>
                  )}
                </section>
              )}
            </>
          )}
        </main>
        {editing && <Editor row={editing} close={() => edit(null)} />}
      </div>
    </div>
  )
}
