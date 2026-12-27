// Each inline image occupies a line break in the plain-text note.
// Line numbers stay stable when a checklist item is checked or unchecked.
export function readBlocks({ content, files }) {
  if (!files.some(file => Number.isInteger(file.afterLine))) return [{ text: content }]
  const lines = content.split('\n')
  const blocks = []
  let start = 0
  for (const file of files) {
    if (!Number.isInteger(file.afterLine) || file.afterLine < start ||
        file.afterLine >= lines.length - 1) continue
    const end = file.afterLine + 1
    blocks.push({ text: lines.slice(start, end).join('\n'), file })
    start = end
  }
  blocks.push({ text: lines.slice(start).join('\n') })
  return blocks
}

export function writeBlocks(blocks, attachments) {
  const files = []
  let line = 0
  for (const { text, file } of blocks) {
    if (!file) continue
    line += text.split('\n').length
    files.push(file.afterLine === line - 1 ? file : { ...file, afterLine: line - 1 })
  }
  return {
    content: blocks.map(block => block.text).join('\n'),
    files: [...files, ...attachments],
  }
}

export function insertImage(blocks, file, index, offset) {
  const block = blocks[index]
  return [
    ...blocks.slice(0, index),
    { text: block.text.slice(0, offset), file },
    { ...block, text: block.text.slice(offset) },
    ...blocks.slice(index + 1),
  ]
}

export function removeImage(blocks, index) {
  const next = blocks[index + 1]
  const text = [blocks[index].text, next.text].filter(Boolean).join('\n')
  return [...blocks.slice(0, index), { ...next, text }, ...blocks.slice(index + 2)]
}
