import test from 'node:test'
import assert from 'node:assert/strict'
import { tasks, nextTime } from '../src/reminderSchedule.js'

test('bulk paste ignores blanks and keeps order and duplicates', () => {
  const lines = Array.from({ length: 75 }, (_, i) => 'Question ' + (i % 60))
  assert.deepEqual(tasks('  ' + lines.join('  \r\n\n ') + '  '), lines)
})

const at = (value) => +new Date(value)
const schedule = { date: '2028-01-31', time: '09:15', hours: 3 }
for (const [repeat, after, expected] of [
  ['once', '2028-01-30T09:15', '2028-01-31T09:15'],
  ['once', '2028-01-31T09:15', null],
  ['hours', '2028-02-01T23:00', '2028-02-02T00:15'],
  ['daily', '2028-02-05T09:15', '2028-02-06T09:15'],
  ['weekly', '2028-02-05T12:00', '2028-02-07T09:15'],
  ['monthly', '2028-01-31T09:15', '2028-02-29T09:15'],
  ['monthly', '2028-02-29T09:15', '2028-03-31T09:15'],
  ['yearly', '2028-02-01T09:15', '2029-01-31T09:15'],
]) {
  test(repeat + ' after ' + after, () => {
    assert.equal(
      nextTime({ ...schedule, repeat }, at(after)),
      expected && at(expected),
    )
  })
}
