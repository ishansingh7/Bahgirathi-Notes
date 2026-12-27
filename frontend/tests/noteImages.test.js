import test from 'node:test'
import assert from 'node:assert/strict'
import { readBlocks, writeBlocks, insertImage, removeImage } from '../src/noteImages.js'

test('inline photos preserve existing text, blank lines and legacy attachments', () => {
  const attachment = { attachmentId: 'background' }
  const original = { content: 'First\n\nLast', files: [attachment] }
  const blocks = insertImage(readBlocks(original), { attachmentId: 'a' }, 0, 0)
  assert.equal(blocks[1].text, original.content)
  blocks[0].text = 'Before\nphoto'
  const saved = writeBlocks(insertImage(blocks, { attachmentId: 'b' }, 1, 5), [attachment])
  assert.deepEqual(saved.files.map(f => f.afterLine), [1, 2, undefined])
  assert.deepEqual(readBlocks(saved).map(b => b.text), ['Before\nphoto', 'First', '\n\nLast'])
  assert.equal(saved.files[2], attachment)
  const withoutFirst = writeBlocks(removeImage(readBlocks(saved), 0), [attachment])
  assert.deepEqual(readBlocks(withoutFirst).map(b => b.text), ['Before\nphoto\nFirst', '\n\nLast'])
})

test('checking tasks and moving image boundaries keep the right text together', () => {
  const data = { content: 'One\nTwo', files: [{ afterLine: 0 }] }
  const blocks = readBlocks({ ...data, content: '[x] ' + data.content })
  assert.equal(blocks[1].text, 'Two')
  blocks[0].text += '\nThree'
  const updated = writeBlocks(blocks, [])
  assert.equal(updated.files[0].afterLine, 1)
  assert.equal(readBlocks(updated)[1].text, 'Two')
  assert.equal(removeImage(blocks, 0)[0].text, '[x] One\nThree\nTwo')
})

test('stale image positions never truncate note text', () => {
  const data = { content: 'Edited elsewhere', files: [{ afterLine: 8 }] }
  assert.deepEqual(readBlocks(data), [{ text: data.content }])
})
