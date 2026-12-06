# AETHER relay

Two machines, one workspace. The relay is a room with a fan-out: no storage, no
merge, no content inspection — the kernel already merges, the relay only carries
the same `LinkMessage` protocol the two-tab path uses.

```bash
export AETHER_RELAY_TOKEN='pick-something-long'   # optional but recommended
node relay/aether-relay.mjs
# aether-relay 0.1.0 on http://127.0.0.1:7701
```

Then in each session:

```
relay https://my-host:7701/room/officina            # connect
relay off                                           # disconnect
```

The room name and the token are the only access control. The stream is
**plaintext**: put it on a LAN or behind TLS, and do not use it over the open
internet.

| Endpoint | Purpose |
| --- | --- |
| `GET /events?room=ID&token=SECRET` | Server-Sent Events: what peers publish |
| `POST /publish?room=ID&token=SECRET` | Publish one message to the room |
| `GET /health` | Rooms and peers |

Only `localhost` origins are answered, for the same reason the bridge refuses
everything else: another site must not be able to join your room.
