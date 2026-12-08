# Research: Modular Tournament Platform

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

**Rationale**: The user chose self-registration with a profile picker. Stakes are low and the group is small. Safeguards: a profile can hold one active check-in per tournament (database uniqueness), the admin can release a check-in, and check-in and search are rate-limited per device and per tournament.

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

**Rationale**: FR-030 requires that a new event type needs no change outside itself. Storing each event's state as JSON owned by its plugin means no migrations or routes per event type.

**Alternatives considered**: Typed tables per event (as challenges have today) give stronger constraints but make every new event a cross-cutting change.

### Decision: Pure rule functions applied under a per-event lock

**Rationale**: `reduce(state, action, actor, roster, context)` is easy to unit-test and cannot perform side effects. Review of the first draft showed that optimistic version checks with bounded retries would drop actions when a room of phones answers within the same second, and would not preserve arrival order for buzzers. Holding the event's row lock for the short load-reduce-save sequence gives a definite order and loses nothing. Idempotency keys reuse the existing `mutation_requests` table.

**Alternatives considered**: Optimistic versioning (rejected as above). An append-only action log with a separate processor needs a worker the project does not have.

### Decision: Client-triggered, server-verified wake-ups instead of a scheduler

**Rationale**: Naming votes and event timers must end by themselves (FR-029 and FR-061), but the project has no background worker. Publishing the next `wakeAt` and letting every connected client call an idempotent `tick` when it passes means the change happens within moments as long as anyone is watching, which is always true during play. The server trusts only its own clock.

**Alternatives considered**: A database cron job would work without clients but adds an extension and a second code path to operate; it can be added later behind the same `tick` function.

### Decision: Device-generated player tokens

**Rationale**: Returning a token once conflicts with making check-in safely retryable on poor Wi-Fi. If the device creates the token and sends its hash, a retry is the same request and no plaintext token is ever held by the server.

### Decision: The host of an event is a role that can move

**Rationale**: The user asked for the tournament admin to hand one event to another player. Modelling "host" as a per-event role resolved in the auth layer keeps plugins unaware of who the admin is, and sending host-only data to exactly one device is what lets the organiser play a quiz board fairly. The player who is offered the role accepts on their own device; the admin can always take it back.

**Alternatives considered**: A co-admin with full tournament rights was rejected as more power than the request needs. A separate host link or code was rejected because the player's existing check-in already identifies their device.

### Decision: Server time and randomness are supplied through the context

**Rationale**: Timers and random draws must be authoritative and testable. The engine passes `now` and a random source into the plugin; plugins store deadlines, as the current timer does.

### Decision: Separate server and client plugin halves joined by a type key

**Rationale**: Rules run in Deno and screens in the browser; the two only share the shape of the projected view. Keeping them in separate folders avoids cross-runtime imports.

**Alternatives considered**: A shared package for both runtimes adds build tooling the project does not have.

### Decision: Ship no event types; prove the framework with a practice event

**Rationale**: The owner wants each event specified and built on its own. An interface designed with no example fits nothing, so a practice event in the test fixtures stands in: it has private per-player answers, a deadline, team and individual forms, a setup step, and library use. It is registered only under a test flag.

**Alternatives considered**: Shipping the timed challenge and a score round in this feature was the earlier plan and was moved to separate specifications at the owner's request.

## Teams and naming

### Decision: Teams belong to a team set that events reference

**Rationale**: Fixed and random teams differ only in how long a formation lives. Modelling the formation as its own record lets a random tournament create one per event and a fixed tournament reuse one, with the same placement, naming, and late-arrival code for both.

**Alternatives considered**: Copying fixed teams into each event duplicates names and membership and lets them drift. Tournament-level teams only would not support random mode.

### Decision: Naming is a shared step before an event becomes active

**Rationale**: Every team event needs it and no event type should reimplement it. Holding the event in a `forming` status keeps the plugin contract unchanged: plugins still receive a complete, named roster at `init`.

**Alternatives considered**: A naming "event type" was rejected because it scores nothing, must run inside another event's start, and would have to be special-cased by the engine anyway.

### Decision: Instant-runoff counting with a time limit

**Rationale**: The user chose ranked-choice voting. Instant runoff is the familiar form and is simple to compute for a handful of ballots. A default 90-second limit, a thirty-second extension, and a host close control keep the vote from stalling the night; teams without a result fall back to a generated name.

**Alternatives considered**: Plurality voting was the earlier assumption and was replaced at the owner's request. Members see the live count and can lock in; all submitted rankings count when the vote ends.

## Display mode

### Decision: Display mode is a public viewer with its own layout, not a new role

**Rationale**: A shared screen is seen by everyone in the room, so what it may show is exactly what a spectator may see. Reusing the viewer projection means there is nothing extra to secure and plugins write one public projection. Only the layout differs, so it is a client concern: a `DisplayView` per event type and a shell for the moments between events.

**Alternatives considered**: A separate display credential with its own projection was rejected: it adds a token to manage on a device nobody is logged in to, and invites putting data on the TV that spectators' phones cannot see, which has no use in a shared room.

### Decision: Store Wi-Fi details with the tournament, given LAN-only hosting

**Rationale**: The organiser confirmed the site is hosted and reached only on the home network. Anyone who can reach the server is therefore already on the Wi-Fi, so serving the Wi-Fi details to viewers discloses nothing new, and it lets a shared screen opened on any device (including a smart TV's own browser) show the code without a special link.

**Alternatives considered**: Carrying the details only in the display link's URL fragment was the earlier design for a publicly hosted site. It cannot be typed on a TV remote and is no longer needed. It should be revisited if the app is ever exposed to the internet.

### Decision: Design for an insecure browser context

**Rationale**: A LAN address over plain HTTP is not a secure context, so several browser features phones would otherwise offer are missing. The design avoids depending on them: hashing uses bundled code, and nothing requires wake lock or the async clipboard.

**Alternatives considered**: Serving HTTPS on the LAN with a locally trusted certificate works but needs every guest's phone to trust it, which is not practical for a party.

### Decision: Event types are either individual or team

**Rationale**: The user asked for events to define themselves as one or the other. A single declared kind removes the ambiguous "zero teams allowed" case from the engine and the admin UI: individual events never show team controls, team events always form or reuse teams.

**Alternatives considered**: Letting the admin choose per event was rejected as contrary to the request; a game wanted both ways can be registered as two event types sharing code.

## Threat and mitigation review

| Threat                                            | Mitigation                                                                                                                                                                     |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A player changes another player's score           | Public score endpoint removed; ledger writes only from event finish and admin-authorized adjustments.                                                                          |
| A player reads admin-only event data              | State is projected on the server per viewer; realtime carries no payload.                                                                                                      |
| Someone claims another person's profile           | One active check-in per profile per tournament; admin release; accepted casual-play tradeoff disclosed in the spec.                                                            |
| Join-code guessing to harvest profile names       | Existing invalid-code throttle; per-tournament and per-device limits on profile search and check-in; search returns at most a small page and requires at least two characters. |
| Stolen player token                               | Token is scoped to one tournament and revoked by admin release; hashes only at rest.                                                                                           |
| A player stuffs or reads another team's name vote | Options and ballots are accepted only from that team's members by player token, limited to 8 options per team, and projected only to members and the admin until closed.       |
| Wi-Fi password disclosed to outsiders             | The site is reachable only from the home network, so only devices already on the Wi-Fi can read it. Documented as a condition of the design.                                   |
| Private data shown on the shared screen           | Display mode has viewer-level access only and receives the public projection.                                                                                                  |
| Admin capability exposed through the QR           | The QR encodes only the join code.                                                                                                                                             |
| Replay or duplicate actions                       | Idempotency keys on adjustments and event actions; check-in keyed by the device's token hash; event actions serialised under a row lock.                                       |
| A delegated host exceeds their role               | Host rights are checked per event and cover only that event's endpoints; they end when the event ends and the admin can reclaim at any time.                                   |
| The admin reads host-only data while playing      | While another player hosts, the admin receives the player or viewer projection and must reclaim the role, giving up playing where the event forbids it, to see more.           |

## Decisions from the design review

### Decision: Admin control by PIN, with several admin devices

**Rationale**: A single key in one browser made the admin's phone a single point of failure. A PIN chosen at creation works on any device with nothing to save beforehand. Each device that enters it registers its own token, so losing one device does not affect the others.

**Alternatives considered**: A backup link or an add-a-device QR only help if prepared before the first device fails.

### Decision: Organiser PIN from server configuration, required to create tournaments

**Rationale**: Libraries hold answers. If anyone on the network could create a tournament, they could add an event and read its library through setup. Requiring the organiser PIN closes that and stops stray tournaments reaching the Hall of Fame. Setting it in configuration avoids a first-run race for who claims the site.

### Decision: Event-scoped refetch with a scope hint

**Rationale**: Refetching the whole tournament on thirty devices after every action is wasteful. A hint saying which event changed lets devices fetch only that event's projection. The hint reveals nothing private.

### Decision: Send the public view in the live message; reload only when your own view changed

**Rationale**: The first speed test showed that having thirty devices each reload their view after every change costs about thirty function calls per action, which the local function server cannot keep up with (median delays of many seconds). After each accepted action the engine already holds the new state, so in the same request it works out the viewer-level view once and each player's, team's and host's view, and compares each with what that audience last had. The live message then carries the viewer-level view itself (it holds nothing private, and is what the display and spectators show) plus the list of audiences whose private view changed. A device applies the public view straight from the message and reloads only if it is on that list, or if it missed a version. A public view too large for one live message is left out and devices reload as before. A buzz changes only the public view, so it reaches every screen with no reload at all.

### Decision: Fixed teams are editable by the admin between events

**Rationale**: People leave and arrive. Allowing moves only between events keeps sides stable during play while letting the admin rebalance. Team names and count stay, preserving team identity.

### Decision: A reveal stage ended by the host

**Rationale**: Without a pause between naming and play there is nowhere to show the names. Host-ended suits a room that needs a moment to settle.

### Decision: Away is a tournament-level state; removal is sticky

**Rationale**: Leaving early is common and should not cost a player their standing or require per-event bookkeeping. Removal is for mistakes and nuisance and so must hold until the admin undoes it.

### Decision: Events report points possible

**Rationale**: The owner asked for the Hall of Fame to show points earned against points possible. Only the event knows its ceiling; where there is none, the event's top score stands in so every event contributes a comparable share.

### Decision: End-to-end tests run against the real local stack

**Rationale**: The existing mock backend would have to re-implement the engine, projection, teams, and voting, and would prove nothing about them. Multi-context Playwright runs against local Supabase exercise real projection and realtime.

## Additional threats

| Threat                                          | Mitigation                                                                                                                                                                         |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Admin or organiser PIN guessed                  | Stored hashed; five attempts per device per five minutes and a per-tournament ceiling; LAN-only reach.                                                                             |
| A guest reads a library                         | Library endpoints require a library session or the event's host; tournament creation requires the organiser PIN; projections never include library data unless the event shows it. |
| A removed player returns                        | Removal blocks check-in for that profile in that tournament; a new profile is visible on the roster.                                                                               |
| A guest takes over another player's device slot | Moving devices needs the admin's approval.                                                                                                                                         |
| Clients send on the update channel              | The channel accepts broadcasts only from the server; verified when built.                                                                                                          |

## Decisions from the first event specification

**Live updates may carry public event data.** Updates were payload-free so that nothing private could leak and every device fetched its own projection. A buzzer needs the order on every screen faster than a fetch allows. An event type may now return a `broadcast` value, built from state every viewer may see, which rides on the realtime message. Private data still travels only by fetch.

**Tie-breakers are event types.** Rather than each event inventing sudden death, an event reports unresolved ties and the platform runs a tie-breaker event type with only the tied entrants, then hands the order back. A built-in "Host decides" keeps the feature usable before any tie-breaker game exists. The same mechanism is offered to the admin for a tied tournament.

**Library files.** Uploaded to local storage under random names and released by short-lived address, to a library session or host at any time and to others only when the event's projection for their role references the file. Links to internet media were rejected: the site runs on a home network and a dead link would break a question on the night.

**Setup is re-validated at Start.** Setup may be saved days ahead or copied by duplicating an event, so the engine calls the event type's setup validation again, with library access, when the event starts.

**Used items follow tournaments.** Usage is recorded at finish and cancel and is removed with a deleted tournament, so a rehearsal night can be undone.
