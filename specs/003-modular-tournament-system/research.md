# Research: Modular Tournament System

## Existing project patterns

### Decision: Keep `game_nights` as the tournament and extend it

**Rationale**: Join codes, the admin capability, rate limits, realtime notifications, and completed history all hang off `game_nights`. Renaming tables would touch every function and test for no user benefit. The product term changes to "tournament"; storage names stay.

**Alternatives considered**: A new `tournaments` table with a data copy was rejected as a larger, riskier migration with two sources of history during the transition.

### Decision: Keep Edge Function handlers with payload-free realtime and snapshot refetch

**Rationale**: The current model makes the database authoritative and recovery trivial. It also suits per-role projection: each device refetches its own view, so no private data ever travels on the shared realtime channel.

**Alternatives considered**: Broadcasting state over realtime was rejected because one channel cannot carry different content per viewer.

## Identity and check-in

### Decision: Device-bound player token issued at check-in

**Rationale**: Mirrors the existing admin capability: random 256-bit value, SHA-256 hash stored, constant-time comparison. It gives each device a verifiable identity for the tournament without accounts or passwords.

**Alternatives considered**: Supabase Auth anonymous users would add a second identity system and session handling for little gain at this scale. Per-player PINs were rejected as friction at a party.

### Decision: Profiles are picked, not authenticated

**Rationale**: The user chose self-registration with a profile picker. Stakes are low and the group is small. Safeguards: a profile can hold one active check-in per tournament (database uniqueness), the admin can release a check-in, and check-in and search are rate-limited per IP.

**Alternatives considered**: Profile PINs or magic links were rejected as out of proportion; they can be added later without changing the model.

### Decision: Join code in a URL query parameter; no router

**Rationale**: The app is a static single-page build with no routing. A query parameter works on any static host without rewrite rules, and the app only needs to read it once on load.

**Alternatives considered**: Path-based routes need host fallback configuration and a router dependency for one link.

### Decision: Render the QR code in the browser

**Rationale**: The code only encodes a URL the admin's browser already knows. Client-side rendering needs no backend and no third-party request that would leak the join code.

**Alternatives considered**: Remote QR image services were rejected because they receive the join code.

## Scoring

### Decision: Append-only score ledger with a cached total

**Rationale**: Per-event breakdowns, visible admin adjustments, and Hall of Fame statistics by event type all fall out of one table. An insert trigger keeps `participants.score` in step, preserving existing readers. Entries are never updated; corrections are new entries.

**Alternatives considered**: Per-event score columns cannot represent admin adjustments or an open-ended set of events.

### Decision: Events commit scores when they finish

**Rationale**: A single atomic write per event keeps the ledger simple and makes cancellation clean. Events show their own provisional scores while running.

**Alternatives considered**: Committing during play requires reversing entries on cancel and exposes half-finished results in the standings.

## Event engine

### Decision: One generic event table with versioned JSON state

**Rationale**: FR-024 requires that a new event type needs no change outside itself. Storing each event's state as JSON owned by its plugin means no migrations or routes per event type.

**Alternatives considered**: Typed tables per event (as challenges have today) give stronger constraints but make every new event a cross-cutting change.

### Decision: Pure rule functions with optimistic version checks

**Rationale**: `reduce(state, action, actor, context)` is easy to unit-test and cannot perform side effects. The handler saves with `where version = expected` and retries a small number of times, giving a definite order for simultaneous actions without long-held locks. Idempotency keys reuse the existing `mutation_requests` table.

**Alternatives considered**: Row locks held across the Edge Function call would require the rules to run inside the database.

### Decision: Server time and randomness are supplied through the context

**Rationale**: Timers and random draws must be authoritative and testable. The engine passes `now` and a random source into the plugin; plugins store deadlines, as the current timer does.

### Decision: Separate server and client plugin halves joined by a type key

**Rationale**: Rules run in Deno and screens in the browser; the two only share the shape of the projected view. Keeping them in separate folders avoids cross-runtime imports.

**Alternatives considered**: A shared package for both runtimes adds build tooling the project does not have.

### Decision: Ship two event types

**Rationale**: An interface designed from one example fits only that example. The timed challenge (per-player assignments, timers, catalogue access) and the score round (teams, admin-awarded points, late join) stress different parts of the contract.

## Teams and naming

### Decision: Teams belong to a team set that events reference

**Rationale**: Fixed and random teams differ only in how long a formation lives. Modelling the formation as its own record lets a random tournament create one per event and a fixed tournament reuse one, with the same placement, naming, and late-arrival code for both.

**Alternatives considered**: Copying fixed teams into each event duplicates names and membership and lets them drift. Tournament-level teams only would not support random mode.

### Decision: Naming is a shared step before an event becomes active

**Rationale**: Every team event needs it and no event type should reimplement it. Holding the event in a `forming` status keeps the plugin contract unchanged: plugins still receive a complete, named roster at `init`.

**Alternatives considered**: A naming "event type" was rejected because it scores nothing, must run inside another event's start, and would have to be special-cased by the engine anyway.

### Decision: Instant-runoff counting with a time limit

**Rationale**: The user chose ranked-choice voting. Instant runoff is the familiar form and is simple to compute for a handful of ballots. A default 45-second limit and an admin close control keep the vote from stalling the night; teams without a result fall back to a generated name.

**Alternatives considered**: Plurality voting was the earlier assumption and was replaced at the user's request.

## Display mode

### Decision: Display mode is a public viewer with its own layout, not a new role

**Rationale**: A shared screen is seen by everyone in the room, so what it may show is exactly what a spectator may see. Reusing the viewer projection means there is nothing extra to secure and plugins write one public projection. Only the layout differs, so it is a client concern: a `DisplayView` per event type and a shell for the moments between events.

**Alternatives considered**: A separate display credential with its own projection was rejected: it adds a token to manage on a device nobody is logged in to, and invites putting data on the TV that spectators' phones cannot see, which has no use in a shared room.

### Decision: Keep Wi-Fi details out of the server

**Rationale**: The join code is six digits and viewer access needs nothing else, so anything stored with the tournament can be read by someone who guesses a code. A home Wi-Fi password is more sensitive than anything else in the system and outlives the tournament. Passing it in the display link's URL fragment keeps it on the two devices that need it; the room still sees the QR on the TV, which is the intent.

**Alternatives considered**: Storing it with the tournament behind the admin capability would need a separate display credential to read it, reversing the decision that the display is a plain viewer. Typing it on the TV itself was rejected as awkward with a remote; it remains possible as a fallback.

### Decision: Event types are either individual or team

**Rationale**: The user asked for events to define themselves as one or the other. A single declared kind removes the ambiguous "zero teams allowed" case from the engine and the admin UI: individual events never show team controls, team events always form or reuse teams.

**Alternatives considered**: Letting the admin choose per event was rejected as contrary to the request; a game wanted both ways can be registered as two event types sharing code.

## Threat and mitigation review

| Threat                                            | Mitigation                                                                                                                                                               |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A player changes another player's score           | Public score endpoint removed; ledger writes only from event finish and admin-authorized adjustments.                                                                    |
| A player reads admin-only event data              | State is projected on the server per viewer; realtime carries no payload.                                                                                                |
| Someone claims another person's profile           | One active check-in per profile per tournament; admin release; accepted casual-play tradeoff disclosed in the spec.                                                      |
| Join-code guessing to harvest profile names       | Existing invalid-code throttle; new per-IP limits on profile search and check-in; search returns at most a small page and requires at least two characters.              |
| Stolen player token                               | Token is scoped to one tournament and revoked by admin release; hashes only at rest.                                                                                     |
| A player stuffs or reads another team's name vote | Options and ballots are accepted only from that team's members by player token, limited to 8 options per team, and projected only to members and the admin until closed. |
| Wi-Fi password harvested by guessing join codes   | Wi-Fi details are never sent to or stored on the server; they travel only in the display link's fragment.                                                                |
| Private data shown on the shared screen           | Display mode has viewer-level access only and receives the public projection.                                                                                            |
| Admin capability exposed through the QR           | The QR encodes only the join code.                                                                                                                                       |
| Replay or duplicate actions                       | Idempotency keys on check-in, adjustments, and event actions; versioned event state.                                                                                     |
