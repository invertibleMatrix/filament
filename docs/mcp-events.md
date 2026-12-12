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
   For signed delivery, check **Allow webhooks** and enter the exact public HTTPS address
   in **Webhook URL**. Approve only a receiver you control or have permission to use.
   Keep credentials out of the URL. Leave this off for polling and streaming alone.
4. Choose **Grant access**, then **Copy token** within five minutes to activate the grant.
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

## Receive signed webhooks

An approved grant adds `webhook` to the event types returned by `events/list`. Each grant
allows one exact URL, including its path and query. To change it, revoke the grant and
create another. Filament stores the origin and a digest of the approved address.

1. Configure your receiver to verify [Standard Webhooks](https://www.standardwebhooks.com/).
   Have the client generate 24 to 64 random bytes and share them privately with the receiver.
   Use `whsec_` followed by the standard base64 encoding of those bytes as `delivery.secret`.
   Keep the signing secret and the event token separate. Keep both out of logs and chat.
2. Use the request headers and metadata from the poll example. Change both method fields
   to `events/subscribe`. Keep the name and any chat filter, omit `maxEvents`, and provide
   a `delivery` object with `mode` set to `webhook`, the approved `url` and the client's
   `secret`. Use a null `cursor` for new events or a saved cursor to resume.
3. Save the returned subscription `id`, `cursor` and `refreshBefore`. Renew before that
   time by sending the same request with the latest saved cursor. Omit the ID from the
   request. The optional `ttlMs` is a suggestion. Filament grants one second to five
   minutes, capped by the grant's remaining life. A grant allows eight subscriptions
   and one server allows 64. A renewed subscription keeps its slot.
4. To stop one subscription, send `events/unsubscribe` with the same name, arguments,
   metadata and `delivery` containing only `url`. Keep a record of these in the client.
   The owner can see active subscriptions and revoke the entire grant in **Event access…**.

Filament checks all resolved addresses before each attempt, connects only to public
addresses over verified HTTPS and never follows redirects. An attempt has five seconds.
The receiver uses `X-MCP-Subscription-Id` to find the signing key. Verify `webhook-signature`
over the timestamped raw body with a Standard Webhooks library before processing.
Reject stale timestamps. Rotating the secret on renewal allows both signatures for 30 seconds.

Persist the event and cursor before returning a 2xx response. Deduplicate retries by
`webhook-id` and replayed events by subscription ID and `eventId`. Each subscription
delivers in order. Failed deliveries retry after 2, 8 and 32 seconds. HTTP 410 and 413
end attempts for that message immediately. The next delivery can then proceed.
Check `deliveryStatus` on renewal or choose **Refresh** in the owner dialog to see
failures and the number of abandoned deliveries. To recover a missed event, poll from
an earlier saved cursor while it remains in history.

The full callback URL, signing keys and delivery position live only in memory.
After a restart, renew with the last saved cursor to resume from the journal.
A signed `{"type":"gap","cursor":"…"}` delivery or a renewal with `truncated: true`
means history was lost. Save the supplied cursor and reconcile the current state.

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
