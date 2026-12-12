# Read chat events

Use this feed to show when a turn ends, a chat needs an answer or a flow changes state.
The feed starts empty. Filament records events for a reader only while its grant is active.
A reader cannot run tools, answer a question or read conversation text.

## Create access

1. On the computer running Filament open **Library › Plugins & Connectors › Connectors**.
   Pick a project under **Show for**, then choose **Event access…**.
2. For **One chat**, paste its ID from **Copy session ID** on the chat menu.
   **Project chats** includes future chats in that project. Threads and forks need
   their own chat grant. A Space covers its own project only.
3. Select event types and a lifetime of one hour, one day or one week.
   Choose **Grant access**, then **Copy token** within five minutes to activate the grant.
   The lifetime starts on activation. Closing before you copy cancels it.
   If confirmation fails, choose **Retry activation**.
   Save the token in the client's credential manager.
   You can copy it once before closing the window. If you lose it, revoke the grant and create another.
   Keep it out of chat, URLs, logs and command arguments.

Access is checked again before replay and during live delivery. Hidden, archived and private
activity stays out. Each event has a stable `eventId`, a UTC `timestamp`, a `name` and `data`.
Every payload contains `chatId`.

| Event | Additional fields |
| --- | --- |
| `turn.settled` | `turn` and `outcome` (`done`, `failed` or `stopped`). A successful retry can change the outcome of the same turn. |
| `input.needed` | Opaque `inputId` for the open question. |
| `input.resolved` | The corresponding `inputId` when the question closes. |
| `flow.changed` | `flowId` and `state`. |

## Connect a client

Use `POST /mcp/events` on the Filament server over loopback or a trusted encrypted connection.
The client needs the [MCP Events extension](https://modelcontextprotocol.io/extensions/events/overview).
Use a separate bearer token for each reader. Filament's tool and memory endpoints keep their own protocols.

This example opens a poll for turn outcomes. Substitute the credential inside the client.

```http
POST /mcp/events HTTP/1.1
Authorization: Bearer <event token>
Content-Type: application/json
Accept: application/json, text/event-stream
MCP-Protocol-Version: 2026-07-28
Mcp-Method: events/poll
Mcp-Name: turn.settled

{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "events/poll",
  "params": {
    "_meta": {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientCapabilities": {
        "extensions": { "io.modelcontextprotocol/events": {} }
      }
    },
    "name": "turn.settled",
    "cursor": null,
    "maxEvents": 50
  }
}
```

Send the metadata with every request. For discovery use `server/discover`, then `events/list` to
get the granted event types, their schemas and delivery modes. Set `Mcp-Method` to match each
request. Omit `Mcp-Name` and keep only `_meta` in `params` for those two calls.
A project reader can narrow polling or streaming with `"arguments": {"chatId": "abcd1234"}`.

## Resume without losing the handover

- Start with a null cursor to get the current position. Keep one cursor per grant, event
  type and chat filter. Save it after processing each page, including empty pages.
  A poll returns up to 200 events. Poll again immediately for `hasMore`, otherwise use `nextPollMs`.
- For live updates change both method fields to `events/stream`, omit `maxEvents`, and send
  the last saved cursor. Read the response as server-sent events. Filament sends
  `notifications/events/active` first, followed by `notifications/events/event` and idle
  `notifications/events/heartbeat` messages. Save their cursors in order. Reconnect with
  the last saved cursor after a disconnect or server restart. Deduplicate by `eventId`.
- A grant retains up to 4,096 occurrences across its selected types for up to 24 hours.
  Set `maxAgeMs` to shorten replay. A poll or active notification with `truncated: true`
  means some history may be missing. Save the new cursor, check current state where needed
  and continue. A first gap resumes at the oldest available position. If that position
  also falls out of retention, the next gap resumes at the current head.
- An expired or revoked grant stops working. Stop retrying on HTTP 401 or a forbidden
  response. Check the grant and the chat's current visibility with the owner.

## Stop access

Choose **Revoke** in the same dialog. Under **All chats**, the dialog lists every grant,
including grants for projects no longer in the selector. Revoking disconnects readers and
deletes the grant's history. The CLI lists and revokes by grant ID without displaying tokens.

```text
filament library connectors events list
filament library connectors events list --project <project>
filament library connectors events list --chat <chat-id>
filament library connectors events revoke <grant-id>
```

The chat filter shows direct grants. Also check project grants when reviewing access to a chat.
