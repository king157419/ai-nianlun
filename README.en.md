# AI Rings

[中文](README.md) · English

Try the online demo (nothing to install): https://king157419.github.io/ai-nianlun/en/

Your year with AI coding tools, wrapped up in your terminal; press Enter for the full story in your browser. It reads the logs that Claude Code, Codex, Cursor and friends already keep on your machine. Zero dependencies, no network, Node.js 18+.

<!-- clone:start -->
```bash
git clone <repo-url>
cd ai-nianlun
npm install -g .
nianlun
```
<!-- clone:end -->

Once it's on npm: `npx ai-nianlun`

![Share cards in both looks, Chinese and English](docs/图/风格/分享图-两风格-中英.png)

```bash
nianlun              # Your year on one screen; press Enter for the full story in your browser (the web version)
nianlun web          # Open the web version directly: Detailed folio by default; toggles top right for Minimal | Detailed and 中 | EN
nianlun share        # Save a share card (PNG + SVG) and copy the image itself, ready to paste
nianlun story        # Page through the full story in the terminal: guess, catchphrase, lineup & models, cost, that night… W opens the web version
nianlun --demo       # No logs yet? See it with demo data
```

## Getting to the web version

The web version opens on your own computer; nothing is uploaded. Three ways in, all the same:

- Run `nianlun`, look at the scorecard, **press Enter**.
- Run `nianlun web`.
- Inside `nianlun story`, on any page, **press W**.

Your browser opens an `http://127.0.0.1:…` address that only this computer can reach. Press Ctrl+C in the terminal when you're done.

## On the web

`nianlun web` opens the page first and shows the reading progress there. The bar moves by data read, not by tool count ("3.2 GB of 12.5 GB read"), so it keeps moving even through one huge log. When it's done, the folio appears.

It is a quiet, paper-toned folio: one big number or name per page, a single line beneath it, and a figure grown from your own data — a woven strip of the whole year, a calendar of dots, a knitted heatmap, the soft curve of your hours, a timeline of your streak. On a computer, click the right side to turn the page and the left side to go back (click three times, turn three pages), or use the arrow keys. On a phone, tap anywhere for the next page and use the little arrow at the bottom left to go back; tall pages scroll up and down as usual. There is no sideways swipe, because it fights the browser's own swipe-to-go-back. The last page is a portrait share card: the main button, "Copy image", puts the picture on your clipboard (if the browser won't allow that, it saves to Downloads instead), next to "Save image" and a small "Copy as text". That is the Detailed look; click "Minimal" top right for a one-page scorecard, or "中 | EN" to switch language. The current choice is the dark one.

![The web folio (Detailed)](docs/图/风格/网页-详细-英.png)

## In the terminal

`nianlun` shows one screen: the hero is how many messages you sent this year, next to your persona and a one-line quip, with a full-year heatmap and eight numbers below (sessions, active days, latest sign-off, ...). The bottom line says "Press Enter to see the full story in your browser". Enter opens the web version and leaves the scorecard and the address in your terminal; Q quits. It fits an 80×24 window. When the output goes to a pipe or a file, it never waits for a key: it prints once and ends with the `nianlun web` command.

![The terminal scorecard](docs/图/风格/成绩单-中英-深色.png)

For the full story in the terminal, use `nianlun story`: one page per Enter, 14 pages (since 0.1.7): cover (messages, sessions, active days) → guess → catchphrase → lineup & models (one page) → cost → busiest day (with your biggest week on one line) → that night → project blocks → command replay → you vs. AI → behind the scenes → most-hammered files (top three) → the reveal → end credits. Pages without data are skipped. The full key list is only on the first page's footer; after that it just says "Enter next". On the reveal page, press Enter once more to list the other personas you unlocked; the last line of the credits says "Enter share card · P save page · W open in browser". Every page fits in 80×24.

## Two looks: Minimal / Detailed

The web page and the share card come in two looks. Switch on the web with the toggle top right; pick the share card's look with `nianlun share --style minimal|detailed`. The web opens in Detailed, the share card defaults to Minimal.

- **Minimal** (`minimal`): a one-page scorecard with the same numbers as the terminal, plus one line for your biggest week and biggest month.
- **Detailed** (`detailed`): the paper-toned folio, one big number or name per page.

**Biggest week, biggest month** (0.1.5): your messages counted per ISO week (Monday start) and per month. Right after "Busiest day" the folio has a page: "Week 15" in big type, the dates in a small tag, "135 messages, 3.2× a normal week" (a normal week = the average of weeks with any messages), one bar per week with the biggest in full color and its count on top, and the biggest month shaded behind; below, the biggest month's count and the projects you were on that week. `nianlun story` draws the same page as a one-line sparkline. Project names stay on the web page and in the terminal; the share card and the text post leave them out.

**Trimmed in 0.1.7**: down to 14 pages. The big picture moved into the cover; tools and models share one page; biggest week is a line under busiest day; streaks and peak hours each became one line in behind the scenes; the title collection folded into the reveal; the terminal share page folded into the credits. Each number shows up on one page only (apart from deliberate callbacks like the catchphrase in the credits), and the cover gives away neither your persona nor your latest hour. Locked personas never show. The web folio has the same order, plus the share card after the credits.

**0.1.9**: busiest day no longer shows "that day's longest session" (a resumed session can span days, and its active time adds up every day, not just that one). Instead it shows **how long you were busy that day**: the same rule as session time: within each session, the stretch between two events less than 5 minutes apart counts as busy; those stretches are marked minute by minute on that day (split at midnight), merged across every session and tool, so parallel chats count once, and a lone message counts as one minute; plus **the longest break that day and when it was** (the longest gap between the first and last busy minute, e.g. "Longest break 4 hours (5:07 AM → 9:08 AM)"); if there was no break of an hour or more, it shows the times of the first and last event instead. Days follow the same rule as everywhere else (local midnight). Exports from other computers merge slot by slot; exports from 0.1.8 or earlier have no slots, so that line is left out. **Hours for the whole year** (the opening line on the web cover, the Sessions row of the scorecard, the credits easter egg) now use the same rule: busy minutes of every day added up, so parallel chats, tools and computers count once; a single tool's book counts only its own slots. It used to add up session times, which counts parallel windows twice; now the total is about the same when nothing ran in parallel, and lower when something did. Old exports without slots (including the 5-minute slots tried during 0.1.9 development) fall back to adding up sessions. In "You vs AI", ratios in the thousands now carry a comma in the sentence too (2,525), same as the big number. "You also unlocked" now lists names only. **Busiest day is now picked by your own messages**: the day you sent the most (ties go to the day you were busy longest); the thousands of replies and tool calls a sub-agent can rack up in the background no longer count. Only a book with no record of your messages at all falls back to replies and tool calls. The heatmap shades by how many messages you sent each day too, so the busiest day is always in the darkest shade, and it matches "you sent X messages that day" and the biggest week.

**0.1.10 catchphrase, redone**: the catchphrase used to count only messages that were nothing but one short line, so everyone's turned out to be "hi" or "continue". Now it's **the phrase that keeps showing up in your sentences**: chunks taken from your own messages (3 to 6 Chinese characters aligned to word boundaries, or 2 to 3 English words, case ignored), each counted once per message, after stripping code blocks, URLs, paths, file names, commands, angle-bracket tags and pasted logs, so only your own words are left. It ranks by **how many days you said it** (a habit, not one day of spamming), then by total count; the page reads "Said on 121 days, 199 times in all". Filler words, single plain words, tech and project words (file, code, bug, page, and their Chinese counterparts), your own project and file names, "continue" and "thanks" (the credits and personas count those separately), and the resume messages apps send for you are all left out. When one phrase contains another ("explain it", "explain it again"), only one stays: the longer one if their day counts are close, the shorter one only if it clearly shows up on more days. The catchphrase page shows the winner in big type, with the runners-up in the same format and never on more days; the quick guess offers the top few, with the winner as the answer. The old whole-message lines are still there, moved to behind the scenes: "149 times, your whole message was just “continue”" (the most common one, skipping it if it's the same as the catchphrase; for "continue" it uses the same number as the credits). That line is your own words, so saved pages and share cards leave it out. Stats keep only the phrases, their counts and which days they appeared on, never the sentences; when the list grows too big while reading, phrases seen on only a day or two are dropped. An export carries only the 200 phrases seen on the most days; merging computers takes the union of days and adds up counts. Exports from 0.1.9 or earlier have no phrases; they still merge, that machine just doesn't count toward the catchphrase, and with no phrases at all it falls back to the old whole-message catchphrase.

**0.1.11, two more tools**: the Pi coding agent (session logs under `~/.pi/agent/sessions`, honoring `PI_CODING_AGENT_DIR` and `PI_CODING_AGENT_SESSION_DIR`; the part a forked session copies is not counted twice) and the Ollama app (chats in the app window only, no tokens). Ollama model names like "gpt-oss:20b" show as "GPT OSS 20B".

**New in 0.1.6** (both `nianlun story` and the web folio):


- **Opening**: the cover gets a line picked from your own numbers, then a quick guess: "What did you say to AI most this year?" Three choices (the answer is your catchphrase, the others are its runners-up). Press 1/2/3 in the terminal or tap a card on the web; the cards flip, and the next page tells how many days and times. Skipped under 30 messages or without a clear favorite.
- **Catchphrase** gets its own page: one huge word, then how many days and times you said it (since 0.1.10, see above).
- **That night**: your latest sign-off, replayed. When you sent your last message, how long the AI kept going, and how many reads, edits and runs it did. Same rules as Latest sign-off and Overnight Boss (a night runs until 6 AM), cross-checked by the number audit.
- **Behind the scenes**: one real stat per line, each with a number; missing data just doesn't show.
- **The reveal**: "This year, you were…", a beat (about 1.7 s), then your persona typed out letter by letter (about 0.3 s each), then the quip and proof fade in. Big numbers roll and settle. Click or press any key to skip; `--plain` never waits.
- **More personas** (replaces the title collection in 0.1.7): after the reveal, one more press lists the other personas you unlocked (locked ones never show). On the web, click one to make it your persona (saved on this computer); in the terminal and for share cards, use `--title <name>` (unlocked only).
- **End credits**: starring, guest starring, filmed on location, script supervisor, special thanks, plus a closing line.
- Top projects is now a block map, and Top commands a terminal replay.
- **Save this page**: bottom right on the web, or P in the terminal, saves the current page as a 1080×1350 image. Same rule as the share card: no project names, file names or anything you typed (the catchphrase word aside) unless you pass `--full`.

## Sharing

`nianlun share` writes a 1080×1350 share card. If Edge or Chrome is installed, it turns the card into a PNG (headless, closed right after) and puts the image itself on your clipboard, ready to paste into a chat. It only uses what the system already has: PowerShell on Windows, osascript on macOS, wl-copy or xclip on Linux if present. If that fails (or there's only an SVG), it says so, prints where the image is, and copies a short post that fits in a tweet instead. Nothing is uploaded.

```text
My 2026 in AI
2,094 messages · 599 sessions · 286 active days
Mostly Claude Code (67%) · Opus 5.5
357M tokens with context & cache · $418 at API prices
Latest sign-off 5:42 AM (Apr 7) · 27-day streak
Persona: One-File Wonder (edited one file into legend)
Get yours: npx ai-nianlun
```

## Combining several computers

AI Rings only reads the computer it runs on. To add another one (a Raspberry Pi, a work laptop), three steps:

1. On the other computer run `nianlun export`. You get `nianlun-<machine>-2026.json` in the current folder (`--out <folder or file>` to put it elsewhere; `--year` and `--tz` work as usual).
2. Copy that file to your main computer.
3. There, run `nianlun --merge nianlun-<machine>-2026.json`. `web`, `share` and `story` take `--merge` too, with as many files as you like.

The cover then says "2 computers", and every page adds both up. A session found on both is counted once, a day you worked on both counts as one day, several exports from the same computer use only the newest, and a file exported from this very computer isn't added again. Different time zones get a warning (export with `--tz` to line them up); an export format it doesn't know is reported, not guessed at.

The export holds numbers only: no chat text or code, and session ids are hashed. For the catchphrase it keeps just the 200 phrases (3–6 characters or 2–3 words) seen on the most days, with their counts and which days, never the sentences. Projects are just folder names, only the 40 most-edited file names are kept (for the "most-edited file" page), plus the machine name, model names, tool names and command names (`git status` level). Since 0.1.5 it also holds hashed session ids per 10-minute window (for Parallel Prompting Pro) and counts of Chinese characters and English words (for Bilingual Compiler), numbers only. Have a look before sending it to anyone. Exports from 0.1.4 still merge; that machine just doesn't count toward those two personas.

## Personas

Every persona has a bar. Of the ones you clear, the one you clear by the most wins: scores are usually "yours ÷ the bar"; for the personas added in 0.1.3, open-ended counts (money, models, subagents, days away) are square-rooted first so one huge number doesn't drown out the rest. Holiday Shipper (0.1.5) scores 1–1.5 by the share of holidays you showed up on, so daily users don't get it by default; Bilingual Compiler scores higher the closer you are to half and half. Clear none and you're **Just Visiting** (under 30 active days) or **Steady Shipper**.

| Persona | Bar |
|---|---|
| 3 AM Architect | 30%+ of messages 10 PM–5 AM, peak after 9 PM |
| Dawn Patrol | 20%+ of messages 5–9 AM, peak before noon |
| 9-to-5 Ninja | 65%+ of messages on weekdays, 9 to 6 |
| Weekend Warlord | 40%+ of messages on weekends |
| Human Daemon | One session with 4+ hours of real work in total (idle gaps not counted; a resumed session counts as one) |
| Army of One | 30+ messages, 10+ actions per message |
| Iron Streak | 95%+ attendance, a month or more into the year |
| The Regular | Not perfect, but 200 days, a 60-day streak, or 60%+ attendance |
| Human Multithread | 15+ projects |
| Model Polyglot | 3+ AIs, none above half |
| Ctrl+Z Samurai | "That's wrong" 30+ times, 1 in 20 messages |
| Please & Thank You | "Thanks" 30+ times, 1 in 20 messages |
| Prompt Poet | 50+ messages, 80+ tokens each |
| Two-Word Tyrant | 200+ tokens back for every token you type |
| git push Ronin | 150+ git runs, 40%+ of commands |
| One-File Wonder | One file edited 150+ times |
| One-Day Blitz | 120+ messages on your busiest day, 6× a normal day |
| Token Whale | ¥20,000+ (about $3,000) at list API prices |
| Model Hopper | 8+ models with 30+ replies each |
| Ride-or-Die | Tried other models, 50+ sessions, still 95%+ from one |
| Subagent Boss | 300+ subagents, 2+ per session |
| The "Continue" Masher | 60+ messages that are just "continue", 10%+ of all |
| Fine, I'll Do It | "Never mind" 15+ times, 1 in 100 messages |
| Chief Why Officer | 60+ "why"s, 16%+ of messages |
| Chief Delegator | 100+ messages, 35%+ say "help me" |
| Net-Negative Legend | Deleted more lines than added (2,000+ deleted, 1,000+ added) |
| rm -rf Daredevil | 50+ rm / git reset / git clean, 4%+ of commands |
| Look, Don't Touch | 200+ actions, 60%+ reads and searches, under 5% edits |
| Prod Firefighter | 50+ ssh / docker / kubectl, 15%+ of commands |
| Zero-Tab Researcher | 150+ web searches, 20%+ of actions |
| Monorepo Monk | 30+ active days, 80%+ in one project |
| Fresh-Chat Addict | 200+ sessions, 3 messages or fewer each |
| Overnight Boss | 5+ times your last message was 11 PM–3 AM and it kept working 30+ min |
| The Comeback Kid | A 30+ day break, then 3+ of the next 7 days |
| Hockey-Stick Dev | One month at 4× your earlier monthly average, 200+ messages |
| Rubber Duck Deluxe | 30+ sessions, and in 65%+ of them the AI never touched a tool |
| Bilingual Compiler | 35–65% Chinese characters in what you typed (5,000+ characters and words); natural language only: code blocks, inline code, URLs, paths, symbol-heavy lines without Chinese (code, logs) and strings over 24 characters are dropped |
| Parallel Prompting Pro | 4+ different sessions got your messages within one 10-minute window, on 3+ days (sessions left open don't count) |
| Holiday Shipper | Active on 5+ Chinese public holidays (State Council schedule; 2025 and 2026 so far, make-up workdays excluded). Outside UTC+8 with an English interface: US federal holidays (observed days count too), 3+ |
| Just Visiting | None of the above, under 30 active days |
| Steady Shipper | None of the above |

## Language

Chinese and English. It follows your system: `--lang` first, then `LC_ALL`, `LC_MESSAGES`, `LANG`, then the OS locale. Anything starting with `zh` gets Chinese, everything else gets English. English numbers use K / M / B, and costs are shown in US dollars.

## Supported tools

| Tool | How | Tested with |
|---|---|---|
| Claude Code | found automatically | real logs |
| Codex (CLI and desktop) | found automatically | real logs |
| Antigravity (app and CLI) | found automatically | real logs |
| Gemini CLI | found automatically | real logs |
| DeepSeek desktop | found automatically | real logs |
| WorkBuddy | found automatically | real logs |
| Kimi Code | found automatically | real logs |
| OpenCode 1.x | found automatically | real logs |
| OpenCode 2.x | found automatically | **fixtures built from the official source schema only; not checked against real 2.x data** |
| Kiro | found automatically | real logs |
| GitHub Copilot CLI | found automatically | a single real session |
| Cursor | found automatically | **made-up samples only** |
| OpenClaw | found automatically | **made-up samples only** |
| ChatGPT (web, mobile) | export your data, then `--path archive.zip` | **made-up samples only** |
| Claude.ai | same as above | **made-up samples only** |
| Pi coding agent (including Pi run by the Claudian Obsidian plugin) | found automatically | **fixtures built from the official format docs only; not checked against real logs** |
| Ollama app | found automatically (Windows, macOS) | **fixtures built from the official source schema; the real database on the author's machine has the same schema but no chats yet** |

Ollama counts only chats in the desktop app window: `ollama run` in a terminal keeps no conversation log, so there is nothing to read. Ollama records no tokens, so it shows messages, sessions, models and times only.

## Privacy

- Only reads each tool's own log files. Never changes them, never reads credentials, never goes online. The web version listens on 127.0.0.1 only.
- Share cards and the post leave out project names, file names and anything you typed, unless you add `--full`. The page from `--html` does include them, so check it before sending.
- Files from `nianlun export` hold numbers only; see "Combining several computers".
- Stats (not chat text) are cached locally: Windows `%LOCALAPPDATA%\ai-nianlun`, macOS `~/Library/Caches/ai-nianlun`, elsewhere `~/.cache/ai-nianlun`. Safe to delete.

## Options

```text
--style minimal      Look of the share card and web page: minimal · detailed
--lang zh|en         Language (defaults to your system language)
--year 2026          Which year (in Jan/Feb it defaults to last year)
--book claude        Just one tool (all = everything)
--only claude,codex  Only read these
--path <file>        Add an exported chat archive (repeatable)
--name <name>        What to call you
--tz America/New_York  Time zone for the clock
--full               Include project names, file names & catchphrases when sharing
--out <dir>          Where share cards go
--no-png             Skip the PNG, SVG only
--html [file]        Export a single-file web page
--json               Dump all stats
--plain              No color, no waiting, print once
--list               Supported tools and what was found
--no-cache           Re-read everything
--port 4731          Web port
--no-open            Don't open a browser
check [--db file]    Compare with CC Switch on this computer (see "Numbers don't match")
```

API value is estimated at **official list prices** with the price table and method from [CC Switch](https://github.com/farion1231/cc-switch). If you're on a subscription, that's not what you actually paid. Usage through a third-party relay (a custom base URL) counts as long as the logs have token numbers, also priced by model name at official rates; the relay may charge differently. Models with no known price are never dropped silently: the cost page lists them as "Unpriced" with their token count and names. One model with different reasoning-effort, context-length or orchestrator suffixes counts as one (rules in [docs/读取器约定.md](docs/读取器约定.md)).

Only logs on **the computer you run it on** are counted: for AI tools you use on a Raspberry Pi or a server, run `npx ai-nianlun` on that machine.

## Numbers don't match CC Switch or Codex?

Check these three first; they explain most gaps:

1. **The big number includes cache reads.** Total tokens = fresh input + output + cache read + cache write, and cache reads (context re-read from the cache) are usually over 90% of it. Tools that show only "input + output" will be an order of magnitude smaller.
2. **AI Rings counts the whole year, from logs still on disk.** Claude Code keeps 30 days of logs by default; what's deleted can't be read. CC Switch keeps its own copy of what it read earlier, so its history is often longer.
3. **AI Rings recomputes cost at today's prices every time.** CC Switch stores each record's cost at the price of the moment and never recomputes it.

If you have CC Switch installed, run:

```bash
nianlun check
```

It lists both sides per tool and model (requests, the four token kinds, USD), marks the rows that are far apart, compares separately just the days both sides have complete per-request records (CC Switch keeps those for about 30 days) to show how much the reading itself differs, and explains each kind of gap in plain words. The output has only model names and numbers, so you can paste it to someone. It reads only the two usage tables in the CC Switch database, from a copy; it never touches the original or any other table.

The rules for reading Claude Code, Codex and OpenCode logs are aligned with CC Switch (from its open-source code, commit 39f1059d). On the author's computer, over the 29 days both have complete records, Claude and Codex agree per model within 1% on all four token kinds (Codex exactly); Codex agrees per model for the whole year except 8 auto-review requests (old Codex copied the previous review's usage into the new file; CC Switch counts it again, AI Rings doesn't).

**Fixed in 0.1.4:** up to 0.1.3, resumed or forked Codex sessions that start with earlier cumulative usage or copied parent records were counted again, which could inflate Codex numbers several times over. It now counts each request's own usage like CC Switch and drops the copied part. If you ran an older version, upgrade and run it again.

## Adding a tool

Each tool has a reader in `src/sources/` that turns its logs into a few common event types. See [docs/读取器约定.md](docs/读取器约定.md) (in Chinese). `npm test` runs the tests; `node tools/try-source.mjs claude` tries a single reader.

## License

MIT
