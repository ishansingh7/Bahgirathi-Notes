# Bhagirathi REST API

All paths below are relative to `/api`. Send JSON except for image bytes. Operations on personal data require `Authorization: Bearer <access>` and scope all reads and writes to the session owner. Use web cookies with credentials enabled. Native clients send the refresh token in JSON from secure storage. Successful mutations may return 204. Errors typically return `{"error":"message"}`. Handle 401 by refreshing once, 409 as a conflict, 422 as incomplete data and 429 or 503 with backoff.

GET `/api/health` is public and returns 200 with `{"status":"ready"}` while Mongoose is connected or 503 with `{"status":"unavailable"}` when disconnected.

## Authentication and devices

| Method and path | Body or result |
| --- | --- |
| POST auth/register | fullName (1?100 characters), username, password (6 characters minimum, 72 UTF-8 bytes maximum), answer |
| POST auth/upgrade | legacyId (previous verified address), previous password, fullName, new username and answer. Retains the account ID |
| POST auth/login | username, password, deviceId UUID, name, optional native boolean. Returns access, fullName (when set) and userId, plus native refresh or an HttpOnly web cookie |
| POST auth/refresh | Empty JSON object for web or refresh for native. Rotates the 30-day session credential. Access JWT lasts ten minutes |
| POST auth/logout | Same body as refresh. Revokes that session |
| POST auth/reset-password | username, answer, password (new). Correct recovery answer required. Revokes all sessions |
| GET auth/me | username, fullName, cursor and backup preferences |
| POST devices/register | name for this login device |
| GET devices | Account devices |
| DELETE devices/:deviceId | Revoke all sessions on that device |
| DELETE account | password. Deletes account and associated cloud documents |

Username accepts 3–32 ASCII letters, digits and underscores and is case insensitive. The recovery question is “Who is your favourite person?” Answers use Unicode NFKC normalization, case folding to lowercase and collapsed whitespace. Use at least three characters and at most 72 UTF-8 bytes after normalization. Passwords and answers are individually hashed with bcrypt. Failed reset attempts are rate limited. No email service is needed.

## Synchronization

POST `sync/push` accepts up to 25 operations. The following is a complete example.

```json
{
  "operations": [{
    "operationId": "a07e13fa-82f6-4522-b64e-ca7d6074144e",
    "deviceId": "7676a6d4-04d0-4eac-8d9a-5e04382c346a",
    "entityType": "note",
    "entityId": "76938bfd-90a8-41b7-950f-074c059ea2c0",
    "operationType": "CREATE",
    "baseVersion": 0,
    "payload": {
      "title": "Trip",
      "content": "Pack a notebook",
      "createdAt": "2026-12-19T00:00:00.000Z",
      "updatedAt": "2026-12-19T00:00:00.000Z",
      "files": [],
      "labels": []
    }
  }]
}
```

The payload represents the complete entity, including flags for pin, archive, deletion and restore. See [validation](src/middleware/validationMiddleware.js) for accepted fields. A response array pairs each operationId with either a change or a conflict containing the cloud version and data. Each successful operation commits separately. Replay the same IDs after transport failure. Submit a new operation against the reviewed version via POST `sync/resolve-conflict` or the normal push path.

GET `sync/pull?cursor=0` returns changes, cursor and more in ascending server sequence, up to 25 rows. Persist the cursor only with applied changes. GET `sync/status` returns cursor, image bytes, username, fullName, days and retain. Add `?brief=1` for cursor only.

GET `sync/status?brief=1&after=42` waits up to 18 seconds for a committed change to the signed-in account when its cursor is 42. It returns immediately when the cursor already differs. Use the returned cursor as a signal to pull from the last locally applied cursor. Reconnect after each response to catch changes committed on another server.

## Attachments

POST `attachments/upload` accepts application/octet-stream with the SHA-256 hex digest in X-Checksum. Upload before referencing it in a note. Each files entry carries attachmentId UUID, checksum, fileName, fileSize and mimeType. GET or HEAD `attachments/:checksum` accesses the original. GET `attachments/:checksum/thumbnail` retrieves a WebP preview. DELETE `attachments/:checksum` removes an unreferenced upload. Versions reference user-scoped content hashes.

## Snapshots

| Method and path | Body or result |
| --- | --- |
| POST backup/create | Empty JSON object. Verifies a snapshot of committed cloud state |
| GET backup/list | Newest first, up to 100 entries |
| GET backup/latest | Latest manifest or null |
| GET backup/:backupId | Verified historical rows |
| POST backup/restore | backupId and optional noteId. Returns count of copies |
| POST backup/schedule | days from 0 through 365, retain from 1 through 100. Zero days stops scheduling |
| DELETE backup/:backupId | Remove one manifest |
| DELETE backup | Delete manifests and stop scheduling |
