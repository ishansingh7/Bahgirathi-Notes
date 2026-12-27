import { useState, useEffect, useRef } from 'react'
import {
  Bell,
  CircleUserRound,
  LayoutGrid,
  List,
  Moon,
  Sun,
  RefreshCw,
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
import { readBlocks, writeBlocks, insertImage, removeImage } from './noteImages'
import Reminders from './Reminders'
import Calendar from './Calendar.jsx'
import { useReminders } from './useReminders'
import Header from './Components/Header/Header'
import Dashboard, { Account } from './Dashboard'
import { owner } from './api'
import { device } from './deviceReminders'
import { native, retryStorage, showInstaller } from './platform'
import { applyUpdate, checkAndroidUpdate, checkForUpdates, installerUrl } from './updates'
import { nativeVersion } from './update-version'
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
function Photo({ file, background = false }) {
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
  if (background)
    return src ? <img className="note-backdrop" src={src} alt="" /> : null
  return (
    <button
      className="photo"
      title={"Download " + file.fileName}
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
const backgrounds = [
  'paper',
  'rose',
  'sand',
  'sage',
  'lilac',
  'sky',
  'peach',
  'blush',
  'coral',
  'lemon',
  'lime',
  'mint',
  'aqua',
  'periwinkle',
  'clay',
  'honey',
  'olive',
  'lagoon',
  'denim',
  'orchid',
  'stone',
]
const inks = {
  ink: 'Default',
  berry: 'Berry',
  ocean: 'Ocean',
  forest: 'Forest',
  plum: 'Plum',
  umber: 'Umber',
  crimson: 'Crimson',
  coralInk: 'Coral',
  rust: 'Rust',
  amber: 'Amber',
  oliveInk: 'Olive',
  moss: 'Moss',
  jade: 'Jade',
  teal: 'Teal',
  cyan: 'Cyan',
  cobalt: 'Cobalt',
  navy: 'Navy',
  violet: 'Violet',
  magenta: 'Magenta',
  cocoa: 'Cocoa',
  slate: 'Slate',
}
// Attachment IDs change during restore, but checksums stay stable.
function backgroundFile(data) {
  return data.files?.find((file) => file.checksum === data.backgroundChecksum)
}
function noteStyle(data) {
  return {
    '--photo-opacity': (data.photoOpacity ?? 22) / 100,
    '--note-size': (data.fontSize ?? 16) + 'px',
    '--title-size': data.titleSize ? data.titleSize + 'px' : undefined,
    '--title-color': Object.hasOwn(inks, data.titleColor)
      ? 'var(--' + data.titleColor + ')'
      : 'var(--note-text)',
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
  const asBackground = useRef(false)
  const backdrop = backgroundFile(data)
  const blocks = readBlocks(data)
  const attachments = data.files.filter(file => !blocks.some(block => block.file === file))
  const cursor = useRef(null)
  const focusAfterUpload = useRef(null)
  useEffect(() => {
    if (focusAfterUpload.current === null) return
    const field = dialog.current.querySelectorAll('.writing textarea')[focusAfterUpload.current]
    focusAfterUpload.current = null
    field?.focus({ preventScroll: true })
    field?.setSelectionRange(0, 0)
    field?.scrollIntoView({ block: 'nearest' })
  }, [data.files])
  function remove(fields) {
    if (backdrop && !backgroundFile({ ...data, ...fields }))
      fields.backgroundChecksum = null
    cursor.current = null
    patch(fields)
  }
  async function add(file, background) {
    if (!file) return
    warn('')
    wait(true)
    try {
      if (
        !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
        !file.size ||
        file.size > 12582912
      )
        throw Error('Choose up to 20 JPEG, PNG or WebP images, 12 MB each.')
      const key = await checksum(file)
      const reuse = background && data.files.some((f) => f.checksum === key)
      if (!reuse && data.files.length >= 20)
        throw Error('A note can have up to 20 images.')
      await fileStore(owner, key, file)
      if (reuse) return patch({ backgroundChecksum: key })
      const image = {
        attachmentId: uuid(),
        checksum: key,
        fileName: file.name.slice(0, 250),
        mimeType: file.type,
        fileSize: file.size,
      }
      if (background)
        return patch({ backgroundChecksum: key, files: [...data.files, image] })
      if (data.content.length >= 200000)
        throw Error('Shorten the note by one character to insert an image.')
      const last = blocks.length - 1
      const { index, offset } = last === 0
        ? { index: 0, offset: 0 }
        : cursor.current ?? { index: last, offset: blocks[last].text.length }
      focusAfterUpload.current = index + 1
      cursor.current = null
      patch(writeBlocks(insertImage(blocks, image, index, offset), attachments))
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
          {backdrop && (
            <Photo background key={backdrop.checksum} file={backdrop} />
          )}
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
            {blocks.map(({ text, file }, index) => (
              <div className="writing-block" key={file?.attachmentId ?? 'end'}>
                <textarea
                  aria-label={file ? 'Text above image ' + (index + 1) : 'Note text'}
                  placeholder={
                    checklist ? 'One task per line'
                      : blocks.length === 1 ? 'Start writing…'
                      : index === 0 ? 'Write above the image…'
                      : 'Write below the image…'
                  }
                  rows={1}
                  readOnly={busy}
                  maxLength={200000 - data.content.length + text.length}
                  value={text}
                  onBlur={e => { cursor.current = { index, offset: e.target.selectionStart } }}
                  onChange={e => {
                    const value = e.target.value
                    if (blocks.length === 1) return patch({ content: value })
                    const updated = blocks.map((block, i) => i === index ? { ...block, text: value } : block)
                    patch(writeBlocks(updated, attachments))
                  }}
                />
                {file && (
                  <div className="inline-image">
                    <Photo file={file} />
                    <button
                      className="remove-image"
                      aria-label={'Remove image ' + (index + 1)}
                      title="Remove image"
                      disabled={busy}
                      onClick={() => remove(writeBlocks(removeImage(blocks, index), attachments))}
                    >
                      <X />
                    </button>
                  </div>
                )}
              </div>
            ))}
            {!!attachments.length && (
              <div className="attachments">
                <div className="line">
                  {attachments.map((f) => (
                    <div key={f.attachmentId}>
                      <Photo file={f} />
                      <button
                        title="Remove image"
                        disabled={busy}
                        onClick={() => remove({ files: data.files.filter(x => x !== f) })}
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
                add(e.target.files[0], asBackground.current)
                e.target.value = ''
              }}
            />
            <button
              title="Add image"
              disabled={busy}
              onClick={() => {
                asBackground.current = false
                filePicker.current.click()
              }}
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
            <div className="line title-format">
              <label>
                Title color
                <select
                  value={data.titleColor ?? ''}
                  onChange={(e) => patch({ titleColor: e.target.value || null })}
                >
                  <option value="">Match text</option>
                  {Object.entries(inks).map(([key, name]) => (
                    <option key={key} value={key}>{name}</option>
                  ))}
                </select>
              </label>
              <label>
                Title size
                <select
                  value={data.titleSize ?? ''}
                  onChange={(e) => patch({ titleSize: Number(e.target.value) || null })}
                >
                  <option value="">Auto</option>
                  {[16, 18, 20, 22, 24, 28, 32, 36, 40, 44, 48].map((size) => (
                    <option key={size} value={size}>{size} px</option>
                  ))}
                </select>
              </label>
            </div>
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
              className="swatches ink-swatches"
              role="group"
              aria-label="Ink palette"
            >
              {Object.entries(inks).map(([key, name]) => (
                <button
                  key={key}
                  className="dot"
                  title={'Text ' + name}
                  style={{ backgroundColor: 'var(--' + key + ')' }}
                  aria-pressed={(data.textColor ?? 'ink') === key}
                  onClick={() => patch({ textColor: key })}
                >
                  {(data.textColor ?? 'ink') === key && <Check />}
                </button>
              ))}
            </div>
            <div className="swatches" role="group" aria-label="Note background">
              <span>Background color</span>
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
            <div className="photo-options">
              <span>Photo background</span>
              <button
                className="choose-photo"
                disabled={busy}
                onClick={() => {
                  asBackground.current = true
                  filePicker.current.click()
                }}
              >
                <ImagePlus />
                {backdrop ? 'Change photo' : 'Choose photo'}
              </button>
              {!!data.files.length && (
                <select
                  aria-label="Background photo"
                  value={backdrop?.checksum ?? ''}
                  onChange={(e) =>
                    patch({ backgroundChecksum: e.target.value || null })
                  }
                >
                  <option value="">No photo</option>
                  {[
                    ...new Map(data.files.map((f) => [f.checksum, f])).values(),
                  ].map((f) => (
                    <option key={f.checksum} value={f.checksum}>
                      {f.fileName}
                    </option>
                  ))}
                </select>
              )}
              {backdrop && (
                <>
                  <label>
                    Opacity
                    <input
                      type="range"
                      min="5"
                      max="65"
                      step="1"
                      value={data.photoOpacity ?? 22}
                      onChange={(e) =>
                        patch({ photoOpacity: Number(e.target.value) })
                      }
                    />
                    {data.photoOpacity ?? 22}%
                  </label>
                  <small>
                    Choose No photo to keep the image as an attachment.
                  </small>
                </>
              )}
              {error && <small role="alert">{error}</small>}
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
      {backgroundFile(n) ? (
        <Photo background key={n.backgroundChecksum} file={backgroundFile(n)} />
      ) : (
        n.files?.[0] && <Photo file={n.files[0]} />
      )}
      <button className="open" disabled={n.deleted} onClick={edit}>
        <strong>{n.title || 'Untitled'}</strong>
        {n.contentType !== 'checklist' && <span>{n.content}</span>}
      </button>
      {n.contentType === 'checklist' &&
        n.content.split('\n').map((task, i, all) => task.trim() && (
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
  function closeMobileMenu() {
    if (matchMedia('(max-width: 760px)').matches) toggle(false)
  }
  const [open, toggle] = useState(() => innerWidth > 760)
  useEffect(() => {
    const mobile = matchMedia('(max-width: 760px)')
    const resize = () => toggle(!mobile.matches)
    mobile.addEventListener('change', resize)
    return () => mobile.removeEventListener('change', resize)
  }, [])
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
  const [checking, setChecking] = useState(false)
  const [checkMessage, setCheckMessage] = useState('')
  const { rows, settings, queue, message, ready, busy } = useNotes()
  const reminders = useReminders(ready)
  const showingReminders = page === 'Reminders'
  useEffect(start, [])
  useEffect(() => {
    if (!native) return
    const listener = device.addListener('openReminders', () => {
      go('Reminders')
      closeMobileMenu()
    })
    return () => { listener.then(handle => handle.remove()) }
  }, [])
  function showRelease(update) {
    setRelease(update)
    setLater(false)
    setUpdateFailed(false)
    setCheckMessage('')
  }
  useEffect(() => {
    if (ready) return checkForUpdates(showRelease)
  }, [ready])
  async function checkNow() {
    setChecking(true)
    setCheckMessage('')
    try {
      const update = release || await checkAndroidUpdate()
      if (update) {
        showRelease(update)
        if (backup || page === 'Account') navigate('All notes')
        closeMobileMenu()
      } else {
        setCheckMessage('Bhagirathi is up to date.')
      }
    } catch {
      setCheckMessage('Couldn’t check for updates. Please try again later.')
    } finally {
      setChecking(false)
    }
  }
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
    if (owner === 'guest') {
      localStorage.theme = dark ? 'dark' : 'light'
      localStorage.view = grid ? 'grid' : 'list'
      setFallback({ grid, dark })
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
        views.find((v) => v[0] === page)?.[2](n) ??
          (!n.deleted &&
            (page === '📁 ' + n.folderId ||
              n.labels?.some((l) => page === '# ' + l))),
    )
    .sort(
      (a, b) =>
        Number(!!b.data.pinned) - Number(!!a.data.pinned) ||
        b.data.updatedAt.localeCompare(a.data.updatedAt),
    )
  function navigate(next) {
    go(next)
    closeMobileMenu()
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
  if (!ready) return (
    <div className={'app' + (dark ? ' dark' : '')}>
      <div className="workspace">
        <main className="empty">
          <img src={logo} width="84" alt="Bhagirathi" />
          {message ? (
            <section aria-label="Storage recovery">
              <h2>Couldn’t open local notes</h2>
              <p role="alert">Keep the app installed and don’t clear its data. Retry to reopen your notes and reminders.</p>
              <button className="primary" onClick={retryStorage}><RotateCcw /> Retry opening storage</button>
              {native && <p>Android v{nativeVersion}</p>}
              <details>
                <summary>Technical details</summary>
                <p>{message}</p>
              </details>
            </section>
          ) : <p>Opening local notes…</p>}
        </main>
      </div>
    </div>
  )
  return (
    <div className={'app' + (dark ? ' dark' : '')}>
      <Header toggleSidebar={() => toggle(!open)} open={open} />
      <div className="workspace">
        <button
          className="scrim"
          inert={!open}
          aria-label="Close menu"
          onClick={closeMobileMenu}
        />
        <aside id="sidebar" inert={!open}>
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
            <button aria-current={showingReminders} onClick={() => navigate('Reminders')}>
              <Bell /> Reminders
              <small>{reminders.items.filter(i => !i.done).length}</small>
            </button>
            <button aria-current={page === 'Calendar'} onClick={() => navigate('Calendar')}>
              <CalendarDays /> Calendar
            </button>
            <button aria-current={page === 'Account'} onClick={profile}>
              <CircleUserRound /> Profile
            </button>
            <button aria-current={backup} onClick={cloud}>
              <Cloud />
              Backup & sync
            </button>
            {native && (
              <button disabled={checking || updating} onClick={checkNow}>
                <Download />
                {checking ? 'Checking…' : release ? 'Update available' : 'Check for updates'}
              </button>
            )}
            {!native && release && later && (
              <button onClick={() => { setLater(false); navigate('All notes') }}>
                <Download /> Update available
              </button>
            )}
          </nav>
          <nav aria-label="Preferences and actions">
            {!showingReminders && page !== 'Calendar' && (
              <>
                <div className="view-switch" role="group" aria-label="Note layout">
                  {[[true, LayoutGrid, 'Grid'], [false, List, 'List']].map(([value, Icon, label]) => (
                    <button key={label} aria-label={label + ' view'} aria-pressed={grid === value}
                      onClick={() => {
                        if (grid !== value) appearance(value, dark)
                        closeMobileMenu()
                      }}>
                      <Icon /> {label}
                    </button>
                  ))}
                </div>
                <button onClick={() => { sync(); closeMobileMenu() }}>
                  <RefreshCw /> Refresh notes
                </button>
              </>
            )}
            <button onClick={() => appearance(grid, !dark)}>
              {dark ? <Sun /> : <Moon />}
              {dark ? 'Switch to light mode' : 'Switch to dark mode'}
            </button>
          </nav>
          {native && (
            <div aria-live="polite">
              {checkMessage && !release && <div role="status">{checkMessage}</div>}
              <small>Android v{nativeVersion}</small>
            </div>
          )}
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
        <main key={page}>
          {release && !later && !editing && !backup && page !== 'Account' && (
            <section className="release-notice" aria-label="App update">
              <div role="status">
                <strong><Download size={18} /> Update ready</strong>
                {release.installer
                  ? 'Android v' + release.installer + ' requires an app update. Open the downloaded APK and choose Update. Keep Bhagirathi installed to preserve local data.'
                  : updateFailed
                  ? 'Close and reopen Bhagirathi to finish updating.'
                  : busy
                    ? 'You can update when your notes finish syncing.'
                    : 'Restart Bhagirathi to use the latest version.'}
              </div>
              <div className="line">
                <button disabled={updating} onClick={() => setLater(true)}>Later</button>
                {release.installer ? (
                  <a className="installer-link" href={installerUrl}>Download Android update</a>
                ) : (
                  <button className="primary" disabled={busy || updating} onClick={restart}>
                    {updating ? 'Updating…' : 'Update now'}
                  </button>
                )}
              </div>
            </section>
          )}
          {message && <div role="status">{message}</div>}
          {reminders.error && <div role="alert">{reminders.error}</div>}
          {!!reminders.due.length && !showingReminders && (
            <div role="status" className="line">
              <Bell /> {reminders.due.length} due ? {reminders.due[0].text.slice(0, 90)}
              <button onClick={() => navigate('Reminders')}>View reminders</button>
            </div>
          )}
          {page === 'Calendar' ? (
            <Calendar reminders={reminders} />
          ) : showingReminders ? (
            <Reminders model={reminders} />
          ) : page === 'Account' ? (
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
              {filtered.length ? (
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
                    {page === 'All notes'
                        ? 'Your first note starts here'
                        : page + ' is empty'}
                  </h2>
                  {page === 'All notes' && (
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
