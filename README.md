# Game Night Showdown

A game-night tournament app for one home network: guests check in on their phones, the host runs events one after another (a Quiz Board and Challenges played against the clock), a shared screen such as a TV shows the game, scores add up across the night, and a Hall of Fame keeps every night's results.

**Adding a new kind of event?** Follow [docs/adding-an-event-type.md](docs/adding-an-event-type.md): it covers the two folders and registry lines, every plugin function, what each screen receives, testing, and a checklist. [AGENTS.md](AGENTS.md) lists the check commands.

## Requirements

- Node.js LTS and npm
- Docker Desktop and the Supabase CLI for local database, function, and Realtime development
- Google Chrome or another Playwright-supported browser for end-to-end tests

## Local development

1. Install Docker Desktop, Node.js/npm, and the Supabase CLI.
2. From the project folder, install dependencies and start everything with:

   ```text
   npm install
   npm run start:local
   ```

Creating a tournament, and opening the libraries, asks for the organiser PIN. **Until you set your own, the organiser PIN is `1234`; change it before guests arrive**: copy `supabase/functions/.env.example` to `supabase/functions/.env`, set `ORGANISER_PIN` to 4 to 12 digits, and restart the app. While the default is in use, the app shows a notice wherever it asks for the organiser PIN. The file is ignored by git and is passed to the Edge Functions by `npm run start:local`; the PIN never reaches the browser. Leave `ENABLE_TEST_EVENTS` unset on a real night: it exists only for automated tests and makes the test-only practice event available.

On Windows, run these commands in PowerShell; every npm script in this project works there as well as on macOS and Linux. To create the file in PowerShell: `Copy-Item supabase/functions/.env.example supabase/functions/.env`, then open it in a text editor.

The command starts Supabase, applies any pending migrations, and writes the local URL and publishable key to the ignored `.env.local` file automatically. It does not reset the database, so local game results are preserved between runs. Vite and the Supabase Edge Functions run together in this terminal; open the address Vite prints, usually `http://localhost:5173`.

### Hosting on your home network

The app is meant to run on one machine on your home network and be opened by guests' phones over plain HTTP. Vite listens on every interface and prints a "Network" address such as `http://192.168.1.20:5173`.

- Open the app on the admin device using that network address, not `localhost`. The join code and QR encode the address in use, and phones cannot reach `localhost`; the app warns you when it is opened that way.
- When `VITE_SUPABASE_URL` points at `127.0.0.1` or `localhost`, the browser reaches the API at the same host name the page was opened with (port 54321), so phones need no extra configuration. Your firewall must allow ports 5173 and 54321 from the local network.
- Plain HTTP is not a secure browser context, so the app does not use `crypto.subtle`, `crypto.randomUUID`, the async clipboard, or wake locks (ESLint enforces this in `src/`). Hashing uses the bundled SHA-256 in `src/lib/sha256.ts`.
- Do not expose the site to the internet: Wi-Fi details and viewer access rely on LAN-only hosting.

Press `Ctrl+C` to stop the app and function servers. To also stop the local Supabase containers, run `npm run stop:local`. The local database is preserved between starts; `npm run start:local` does not reset it.

If you intentionally want to erase and recreate the local database, run `supabase db reset`. It deletes every tournament, profile, and library item and then sets the database up again, with the eight original challenges back in the Challenges library. This only affects the local Supabase database.

By default the Edge Functions allow the calling page's origin (no cookies are used; every credential is a header only the app's own page can read). To restrict this, set `ALLOWED_ORIGIN` on the Edge Functions to a comma-separated list of exact origins. Configure Supabase's project URL and publishable key in the frontend environment. Keep the server-side Supabase secret/service-role key in Supabase function secrets only; never use a `VITE_` prefix for a privileged key.

Each tournament has an admin PIN chosen at creation. The creating device keeps admin control in its browser storage, including after a reload. The join code alone gives read-only access. Completed game results are retained in the database; completed results are not editable in this initial version.

### The library area

**Libraries** in the top bar opens the library area, which needs no tournament. The organiser PIN opens every event type's library and lets you set a PIN per event type; a type's own PIN opens only that library, so a helper can prepare questions without the organiser PIN. Items can be added one at a time, pasted in bulk (**Paste many items**, one item per line with columns separated by `|`, checked before anything is saved), uploaded from a spreadsheet (**CSV file**, then **Upload CSV**: the header row names the columns in any order, every row is checked and reported by line before anything is saved, and items already in the library are reported as such rather than added twice; a long file or paste goes to the server in parts of 200, and if saving stops part way the page says which lines were saved, so uploading the same file again adds only the rest), or given a picture, sound, or video where the event type allows it. **Download CSV** saves a type's whole library as a file that opens in a spreadsheet and uploads cleanly into another library; it carries the text of each item, not its files, and adds read-only columns (used, archived, date added, number of files, id) that an upload ignores. The file is made and read on your device. Each library can be sorted and filtered by what its event type declares, and by use and date added, and searched by any words of an item's label; it lists the newest items first and shows 50 at a time (**Show 50 more** adds the next 50), while sorting, filtering and searching always cover the whole library. The event setup screens work the same way with a large library: Quiz Board's final-question list offers 50 questions with a search box to find any other, and the Challenges list of challenges to leave out shows 50 at a time with its own search. Files are kept in the local database's private storage; only people in a tournament that uses them get time-limited links. Event setup picks items from the library and shows when each was last used. An item that has been played can be retired (archived) but not deleted.

- **Quiz Board**: questions by category and difficulty (1 to 5, plus final questions), optionally with a picture, sound, or video. The library shows how many questions each category has at each difficulty and can rename or merge a category, and sorts and filters by category, difficulty, kind (text, picture, sound, video), use and date added. A starter set of 144 questions for a room of enthusiasts (nine categories, harder as the difficulty rises) is in `data/quiz-board/starter-questions.csv` for **Upload CSV**, and the same questions as pasted lines in `starter-questions.txt`.
- **Challenges**: challenges played solo or against another team, with instructions, the equipment they need, a time limit, and the number of attempts. Beside the challenges is the **Equipment** list: names can be added, renamed or merged (every challenge that needs the name follows), and removed once nothing needs them. Saving or pasting a challenge that names new equipment adds it to the list. The eight challenges from the original app are carried over: "Mirror Match" one against one, the rest solo. The library sorts and filters by game or equipment, type (solo, or matched with its size), time limit, attempts, use and date added. A list of 42 video game challenges is in `data/challenges/starter-challenges.csv`, ready for **Upload CSV** (the spreadsheet it came from is kept as `video-game-challenges-original.csv`); nothing loads it for you.

### The test flag

`ENABLE_TEST_EVENTS=1` in `supabase/functions/.env` registers the test-only practice events ("Practice round" and "Practice round (teams)"). The end-to-end tests and the speed test need it; a real night does not. With it unset (the default) they are not offered, and the events to add are the Quiz Board and Challenges. Restart the app after changing it.

### Rejected and failed actions

Every refused or failed request is recorded in the `rejected_actions` table: when, which tournament, a route template (join codes and identifiers replaced), a stable error code, and the caller's role. It holds no names, tokens, PINs, join codes, or request contents. To read it, open Supabase Studio (`http://127.0.0.1:54323`, the Table Editor, `rejected_actions`), or run `select * from rejected_actions order by at desc limit 50;` in its SQL editor.

### Speed

Live updates work like this. After each change the server sends one message on the tournament's live channel carrying the event's public view (what the TV display and spectators show; never anything private) and a short list of the phones whose own view changed (a public view over 32,000 characters is left out and every device reloads instead). Phones show the public view straight away and reload only when they are on that list or missed a message. The local live-update service counts every message delivered to every device, and its bytes, against a budget per second (100 messages and 100,000 bytes on the local stack) and stops delivering once the budget is used up. So the server paces each event's messages to fit the number of players and the message size; a change made sooner is carried by the next message. If you raise the live-update service's limits, set `LIVE_BUDGET_MESSAGES` and `LIVE_BUDGET_BYTES` in `supabase/functions/.env` to match.

`supabase/config.toml` sets `[edge_runtime] policy = "per_worker"`: workers are reused across requests. The alternative, `oneshot`, starts a fresh worker for every request (roughly 80-150 ms of CPU each), and with thirty phones acting at once the requests queue for seconds. The local runtime limits each worker to about 1 second of CPU time, and under `per_worker` that time adds up across requests, so a busy worker is occasionally retired and requests in flight on it fail. The app repeats reads and safe-to-repeat actions when that happens.

Which policy is right depends on the machine that hosts your game nights, so measure it there with the speed test. It plays thirty phones on one throwaway tournament and checks the speed targets: 95% of changes on every phone within one second, thirty players answering at once each recorded exactly once, and a time limit applied within two seconds. It takes a minute or two and deletes everything it made, including its players' profiles. Run it when no game night is on.

1. In `supabase/functions/.env`, set `ENABLE_TEST_EVENTS=1` (the speed test plays the test-only practice event). If the file does not exist yet, create it from the example first (PowerShell: `Copy-Item supabase/functions/.env.example supabase/functions/.env`; macOS or Linux: `cp supabase/functions/.env.example supabase/functions/.env`), and set `ORGANISER_PIN` there too if you use your own PIN.
2. Start the app as usual with `npm run start:local` and leave it running.
3. In a second terminal, in the project folder, run `npm run speedtest`. It reads your organiser PIN from `supabase/functions/.env` (or from an `ORGANISER_PIN` environment variable, which takes precedence). Before it starts it checks that the app is running, that the PIN is accepted, and that the test events are on, and says what to do if not; nothing is measured until all three hold. At the end it prints a "Speed test" block: the typical (median) and slowest-5% time from an answer being sent to every phone showing it, whether answers were recorded exactly once, and how quickly a time limit closed, each marked `MET` or `NOT MET`. Note the numbers, and any line saying sends "were cut off by the server and sent again".
4. Stop the app with `Ctrl+C`. In `supabase/config.toml` change `policy = "per_worker"` to `policy = "oneshot"`, start the app again, and run `npm run speedtest` a second time.
5. Choose the policy:
   - If `per_worker` meets every target, or does better than `oneshot`, keep it (change the line back to `policy = "per_worker"`).
   - If only `oneshot` meets the targets, keep `oneshot`.
   - If neither meets them, keep whichever was faster and pass both printed blocks to whoever maintains the app: they decide whether the design needs to change.

   Either way, keep both printed blocks with the project's notes (they are the hosting-machine measurements the design asked for).

6. Set `ENABLE_TEST_EVENTS=` back to empty in `supabase/functions/.env` and restart the app before guests arrive.

The speed test exits with a failure when a target is not met, so its exit status gives the same answer as the printed block.

The speed test plays a small practice event. A large event view is paced more slowly, because every message carries the whole public view to every device: with thirty players a Challenges view is 12,000 to 20,000 characters (longer instructions make it larger), so its messages go at most once every five seconds. Changes a few seconds apart reach every phone at once; in a rush (many people tapping within the same few seconds) a phone can show another player's change up to about five seconds late. A player always sees their own tap at once. `npm run test:integration` includes a thirty-phone Challenges check that measures both cases (run it with `--silent=false` to see the numbers).

## Quiz Board demo

`npm run demo:quiz` plays a short Quiz Board game on your running app so you can watch it: three browser windows side by side, the host's screen, the TV display, and one player's phone (two more players, making the second team, play in hidden tabs). It uses Google Chrome, or Microsoft Edge, or Playwright's own Chromium if neither is installed (`npx playwright install chromium`).

1. Start the app with `npm run start:local` and leave it running.
2. In a second terminal, in the project folder, run `npm run demo:quiz`.

It loads the questions in `data/quiz-board/starter-questions.txt` into the Quiz Board library through the same bulk import as **Paste many items** (lines already in the library are skipped, and anything refused is listed), creates a tournament with your organiser PIN (from `ORGANISER_PIN` in the terminal or in `supabase/functions/.env`, otherwise `1234`), and plays one round: the buzzer check, three squares with buzzing, a wrong and a right ruling, the wager square, the final question, and the winner. The windows then stay open until you press Enter or `Ctrl+C`.

Options go after `--`, for example `npm run demo:quiz -- --delay=600 --cleanup`:

- `--delay=MS`: the pause between steps in milliseconds (default 1200).
- `--cleanup`: delete the demo tournament and its players at the end. Questions a tournament played stay marked as used while the tournament exists; deleting it makes them unused again. Without `--cleanup` each run uses up three categories' worth of squares and a final question; the starter file has enough for several runs, and the demo stops with a message when the library has no three categories left with an unused question at every level.
- `--close`: close the windows at the end instead of waiting.
- `--headless`: no windows. The demo also runs headless when no display is available.
- `--url=ADDRESS`: where the app is served, if not `http://localhost:5173`.

Without `--cleanup` the demo tournament stays in the app with its results. To delete it later, open it with the join code the demo printed, take admin control with the admin PIN `2580`, and use **Delete tournament** under "Fix or remove this tournament".

## What to check on real devices

The automated tests run in one machine's browsers. These need real phones, a television, and people, on the machine that hosts your game nights. Note what you find with the project's notes.

1. **The speed test on the hosting machine** (platform tasks T028a and T090): run `npm run speedtest` as described under "Speed" and keep the printed block. On the development container the last run met "recorded exactly once" and the time limit (0.39 s), but not "95% within one second" (median 1.08 s, slowest 5% 1.55 s), with the server taking 0.77 s to accept a typical answer; the hosting machine may differ.
2. **A full night on real phones and a television** (T093): follow `specs/003-modular-tournament-system/quickstart.md`. Check that phones join by the QR code, that the host never needs a second device, and that scores match on every screen.
3. **Quiz Board buzzers** (Q041): with real phones on the home network, check that a pressing phone shows its press at once and its place within a quarter of a second, that the TV shows a buzz within half a second, and that the host runs an ordinary question, preview to board, in five taps or fewer without scrolling.
4. **Quiz Board with real players** (Q043): play a full board and compare the actual length with the setup's estimate.
5. **Challenges paste timing** (C053): time a helper pasting twenty challenges into the library.
6. **Challenges with real players** (C055): run `specs/005-challenge-event/quickstart.md` with the shared screen off and ask each player whether they always knew what to do next; time one event with one console and sixteen players and one with three kinds of equipment. Check the time-up sound and vibration on phones that were asleep.
7. **TV readability**: from the back of the room, check that the display's text, clocks, and scores can be read, and that nothing is cut off at the TV's resolution.
8. **Media in step**: on a Quiz Board question with a sound or video, check that it plays on the TV only, starts within a moment of being shown, and that pausing and resuming keeps it in step.

## Validation

```text
npm run build
npm run lint
npm test
npm run test:integration
npm run test:e2e
```

Integration tests run against the local stack (`npm run start:local`, or `supabase start` plus `supabase functions serve --env-file supabase/functions/.env`) when `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` are configured and `ORGANISER_PIN` is exported with the same value as in `supabase/functions/.env` (or left unset when the functions use the default, 1234). Tests that inspect the database directly, including the migration test, also need `TEST_DATABASE_URL` (locally `postgresql://postgres:postgres@127.0.0.1:54322/postgres`). Without these, the affected tests are skipped.

End-to-end tests (`npm run test:e2e`) run against the running local stack using the harness in `tests/e2e/harness.ts`; they need the same `ORGANISER_PIN` (default 1234), and the Edge Functions started with `ENABLE_TEST_EVENTS=1`, because some play the test-only practice event (the dev server they start builds in its screens). They add sample library items of their own and retire them afterwards.

Both suites take out the library items they create. Each run notes every item (and every list name it adds) in a ledger under `node_modules/.cache/test-library-items`, removes them from the database when it ends, and at its start removes what any earlier run left behind because it crashed or was stopped. Only what a ledger names is removed; the rest of the library is never touched. The sweep reaches the database at `TEST_DATABASE_URL`, or the local stack's default address; if it cannot, the ledger is kept for the next run. Setting `E2E_RESET_DB=1` runs `supabase db reset` first, which **erases the local database**.

## Dependencies

- `uqr` (MIT, no dependencies) renders join QR codes in the browser, so the join code is never sent to a third-party service.
- SHA-256 for the browser is a small bundled implementation in `src/lib/sha256.ts`, checked against the FIPS 180-4 known-answer vectors in `tests/unit/sha256.test.ts`, because Web Crypto is unavailable over LAN HTTP.
