# Research: Quiz Board Event

**Sound without assets.** Tones are generated with the Web Audio API (`AudioContext`, oscillators), which works on plain HTTP; only audio worklets need a secure context. This avoids shipping or licensing audio and guarantees the tones are original. Browsers block audio until a user gesture, which the platform's display prompt provides.

**Vibration.** `navigator.vibrate` exists on Android browsers and not on iOS Safari. It is used when present and never relied on.

**Media formats.** JPEG, PNG, GIF, WebP for images; MP3 and M4A (AAC) for sound; MP4 (H.264 with AAC) for video. These play in current Safari, Chrome, and Firefox and on most television browsers. The upload form checks type and size; the host preview is the real test of a file.

**Keeping displays in step.** Playback is stored as a start time on the server clock plus an offset; each display seeks to `serverNow() - startedAt + offset`. With one display this is exact enough; with several it keeps them within a fraction of a second.

**Buzz fairness.** Order is arrival at the server. On one home network the spread between phones is typically tens of milliseconds, which is below what the room can perceive and far below human reaction-time variation. Client timestamps were rejected: phone clocks cannot be trusted and would invite cheating.

**Early presses.** Handled on the phone, so they cost the server nothing and cannot queue ahead of real buzzes. A modified client gains nothing by sending early, because the server ignores buzzes while closed.

**Why placement points.** Tournament points are separate from game score, so a quiz with five-figure scores does not swamp other events. Fixed points by place are easy to explain; the cost, that a narrow loss and a rout score alike, was accepted by the owner.

**Alternatives rejected.** Typed answers on ordinary squares (slower, needs marking); an enforced picking order (leaves the host stuck when the room disagrees); automatic return to the board (the owner prefers the host to control pace); internet media links (unreliable on a home network).
