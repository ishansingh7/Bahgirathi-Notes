const { z } = require('zod')
const id = z.string().uuid()
const file = z.object({
  attachmentId: id,
  afterLine: z.number().int().min(0).max(199999).optional(),
  checksum: z.string().regex(/^[a-f0-9]{64}$/),
  fileName: z.string().max(250),
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
  fileSize: z.number().int().positive().max(12582912),
})
const ink = z.enum([
  'ink', 'berry', 'ocean', 'forest', 'plum', 'umber', 'crimson',
  'coralInk', 'rust', 'amber', 'oliveInk', 'moss', 'jade', 'teal',
  'cyan', 'cobalt', 'navy', 'violet', 'magenta', 'cocoa', 'slate',
])
const data = z
  .object({
    title: z.string().max(300),
    content: z.string().max(200000),
    contentType: z.enum(['text', 'checklist']).optional(),
    color: z.string().max(24).optional(),
    textColor: ink.optional(),
    titleColor: ink.nullable().optional(),
    titleSize: z.number().int().min(16).max(48).nullable().optional(),
    backgroundChecksum: file.shape.checksum.nullable().optional(),
    photoOpacity: z.number().int().min(5).max(65).optional(),
    fontSize: z.number().int().min(12).max(36).optional(),
    pinned: z.boolean().optional(),
    favorite: z.boolean().optional(),
    archived: z.boolean().optional(),
    deleted: z.boolean().optional(),
    purged: z.boolean().optional(),
    folderId: z.string().max(100).optional(),
    labels: z.array(z.string().max(80)).max(50).optional(),
    reminderAt: z.string().datetime().nullable().optional(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
    deletedAt: z.string().datetime().nullable().optional(),
    files: z.array(file).max(20).optional(),
    noteId: id.optional(),
  })
  .strict()
const operation = z.object({
  operationId: id,
  entityId: id,
  entityType: z.enum([
    'note',
    'folder',
    'label',
    'checklist',
    'attachment',
    'setting',
  ]),
  operationType: z.enum([
    'CREATE',
    'UPDATE',
    'DELETE',
    'RESTORE',
    'ARCHIVE',
    'PIN',
    'UPLOAD_ATTACHMENT',
    'DELETE_ATTACHMENT',
  ]),
  baseVersion: z.number().int().nonnegative(),
  payload: data,
  deviceId: id,
})
module.exports = { id, operation, file }
