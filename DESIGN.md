# Design

This document is for whoever shapes the app: why it works the way it does, the exact rules
behind each part, and the changes that are agreed but not built yet. For what the app is and
how to use it, start with the [README](README.md).

Markers used below:
- ✅ **built**: the app works this way today.
- 🔜 **agreed**: decided, waiting to be built (see [Build order](#build-order)).
- ❓ **open**: still to be decided or tried out.

## Principles

These shape every other decision. When a new idea conflicts with one of them, the principle
wins unless it's deliberately changed here.

1. **The Pomodoro is the unit of focused work.** Goals and plans for focused work are
   counted in finished Pomodoros, not hours. Hours are still shown, but they're the side
   measure.
2. **Time and Pomodoros are different things.** Every Pomodoro has a length, so it counts as
   time; but a length of time is not a Pomodoro. Activities that aren't focus blocks (exercise,
   chores) are measured in time, with their own kind of goal.
3. **Stats must be honest.** You can't add forgotten time by hand, and nothing converts loose
   time into Pomodoros. Safety nets catch timers left running by accident.
4. **Nothing starts unless you want it to.** Breaks and the next Pomodoro start by hand unless
   you turn automation on, and even then it stops after a few rounds.
5. **Items, not subjects.** The app tracks any activity (studying, work, the gym, chores),
   so the vocabulary stays general.
6. **A day can end after midnight.** Work just after midnight belongs to the evening before.
   When the day starts is a setting (midnight to 06:00; 2 AM by default).
7. **Simple concepts, few of them.** A new feature should reuse an existing idea (scope,
   measure, rest day) rather than invent a new one.

Inspirations: TickTick (timer behaviour), Toggl and Clockify (tracking time by item), and
study sites with ambient backgrounds.

## Vocabulary

The same words are used on screen, in the README and in this document.

| Word | Meaning |
|---|---|
| **Group** | A folder of items with a colour (*Studies*, *Personal*). |
| **Item** | Something you keep coming back to, with no fixed end date (*Calculus*, *Gym*). It can end; then it's archived. Belongs to exactly one group. |
| **Pomodoro** | A focus block recorded by the Pomodoro timer, for one item. |
| **Finished Pomodoro** | A Pomodoro that reached its planned length. The only kind that counts as "a Pomodoro" for goals, plans and counts. |
| **Unfinished Pomodoro** | A Pomodoro stopped before its planned length. Counts as time only. |
| **Stopwatch run** | Time recorded with the stopwatch, for one item. Counts as time only. |
| **Recorded work** | Pomodoros and stopwatch runs together. (In the code: *sessions*.) |
| **Task** | A to-do that gets ticked off. Needs an item only if you record work on it. |
| **Plan entry** | Something you intend to do on a day, maybe at a set time. |
| **Daily goal** | A minimum you want on chosen weekdays. |
| **Scope** | What a goal or plan is about: everything, one group, one item, or (plans only) one task. |
| **Measure** | How a goal or plan is counted: Pomodoros, time, or (task plans only) a tick. |
| **Rest day** | A day a goal doesn't apply to. It neither adds to nor breaks that goal's streak. |
| **Preset** | Timer lengths: focus, break, optional long break. |

"Session" is a code word only; it doesn't appear on screen. ✅

## Rules

### Groups and items ✅
- Every Pomodoro and stopwatch run belongs to **exactly one item**. This is what makes
  stats, goals and plans add up.
- Deleting a group or item **archives** it, so recorded work keeps its name. Archiving also
  removes goals for it and unlinks tasks from it.
- The group's colour is used for its items everywhere (charts, timelines, calendar).

### Recording work ✅
- A Pomodoro records the item, an optional task and note, start and end, pauses, the planned
  length and the focus time.
- **Finished** means focus time ≥ planned length. **Overtime** (working past the end until
  you start the break) is added to the focus time.
- An **overtime limit** (60 minutes by default) pauses a forgotten Pomodoro.
- Long breaks come after a set number of **finished** Pomodoros; the count restarts after
  three hours without one.
- ✅ Each item remembers the preset it was last started with: choosing the item selects that
  preset. Any preset can still be picked.
- Pauses are stored as start/end pairs, so timelines can draw the gaps.
- Recorded work can be edited (item, length, note) or deleted, but never added by hand.

### Stopwatch
- ✅ For activities you want to time but not structure into Pomodoros. Counts towards hours,
  never towards Pomodoros. Runs under a minute aren't saved.
- ✅ **"Still there?"** pauses it after a set number of hours (4 by default).
- ✅ **Never converted into Pomodoros:** a Pomodoro's length depends on the preset, so no
  conversion would be fair, and it would reward a forgotten stopwatch.
- ✅ **"Remind me after"** when starting: a chime, a notification (if turned on) and a line
  on the page at the chosen time, without stopping. Prefilled with the time still needed for
  the most specific time goal covering the item today, plus 5 minutes' grace, rounded up to
  5 minutes; otherwise with the last value used for that item (remembered across devices);
  0 means off.

### Tasks
- ✅ Tasks are a **to-do list**: an inbox, then the four Eisenhower boxes, ticked off when
  done.
- ✅ A task can be linked to an item. A task that's never worked on with a timer doesn't need
  one.
- ✅ **Focus** opens the timer with the task attached; work recorded is linked to the task and
  shown on it.
- ✅ **Ask once:** the first time you press Focus on a task without an item, the app asks
  *"What does this count under?"*, with a **"New item…"** option, and saves the answer on the
  task. The planner asks the same question when an itemless task is planned in Pomodoros or
  time.
- ✅ **Pomodoro or stopwatch:** Focus is a split button. The main part repeats what you did
  last time on *that task* and says so ("▶ Pomodoro"); the small arrow offers the other one.
  A task starts as Pomodoro.
- There is no "no item" bucket for recorded work: it would grow into an unsorted pile that
  stats and group goals can't use.
- ✅ **Optional extras:** a due date and an estimate in Pomodoros. Without them a task looks
  and works exactly as before. With them, the task shows "Due today", "Due tomorrow",
  "Due Fri 27 Nov" or "Overdue · …", and "2 of 3 pomodoros".

### Daily goals
- ✅ A goal has a **scope** (everything, a group or an item), a **target**, and the
  **weekdays** it applies on. Other days are rest days.
- ✅ Pomodoro goals count **finished Pomodoros** only.
- ✅ **Time goals** ("2 hours of Gym, Monday to Friday") count **all recorded time** in their
  scope: stopwatch runs, Pomodoros (finished or not) and overtime. Settings shows them in
  hours (in steps of a quarter hour); they're stored in minutes.
- ✅ **One streak per goal.** A missed gym day doesn't erase a study streak.
  - Stats has a Goals card with each goal's progress today and its own streak. It's the only
    place streaks appear. With no goals, it says what a goal is and links to Settings.
  - The heat map dot means "every goal met" with no filter, and "this group's (or item's)
    goals met" when the page is filtered to it.
  - There's no separate streak tile: an "all goals met" streak duplicated the card (or
    undid per-goal streaks), and a "days with anything recorded" streak meant too little.
  - The timer page shows each goal's progress, and its streak once it's at least a day.
- ✅ Goals use **fixed weekdays** by default. As an option, a goal can apply on **any N days
  a week** ("1 hour of Gym, any 3 days a week"). Such a goal applies every day, a day without
  it is never "missed", and its streak counts **weeks** in which it was reached on enough
  days. The current week only counts once it's done, like today for a daily goal.

### Planner
- ✅ A **calendar** of the week (one day at a time on phones) and a **list** layout.
- ✅ Entries can be **timed** (a block with start and end) or **untimed** (the "No time" row).
  Times run from the day-start hour to the same hour the next night (02:00 to 02:00 by
  default).
- ✅ Each day shows the **plan on the left** and **recorded work on the right**, read-only.
- ✅ **Scope:** an entry is for a **group**, an **item** or a **task**. There is no "any
  Pomodoro" option; it's too vague to plan with.
- ✅ **Measure:** an entry is done by
  - **Pomodoros**: N finished Pomodoros in its scope;
  - **Time**: a duration of recorded work in its scope, for activities like the gym;
  - **Tick**: for tasks only, done when the task is ticked off. For to-dos that need no
    timer ("cancel the subscription on Tuesday").

  The plan window remembers the last measure used for each group, item and task; a task
  starts as Tick. A timed plan measured in time is exactly as long as its block, and changes
  length when the block is stretched.
- ✅ **Most specific first:** within each measure, each piece of recorded work counts towards
  the most specific matching entry first (task, then item, then group), filling it up to its
  amount before moving on. Anything left over goes to the most specific match, which can then
  show more than planned ("3/2"). Each block and chip shows its own progress ("1/2",
  "1h 10m / 2h") with a ✓ when done; group plans have a dashed edge.
- ✅ Day headers say only **what's planned**: "4 planned", or "4 · 2h · 1 to-do planned" when a
  day mixes kinds (a bare number is Pomodoros). A ✓ is added once everything planned that day
  is done. How far each plan has got shows on the plan itself, and what was done in total
  shows in the "done" lane, the Today panel and Stats, so the header doesn't repeat it. The
  week total at the top works the same way.
- ✅ A to-do can be ticked straight from the plan; that ticks the task itself.
- ✅ **Rescheduling by dragging** (mouse and trackpad; on touch screens a press scrolls):
  timed blocks move to any day and time; "No time" chips move to another day's "No time"
  row or onto a time, becoming a block as long as the plan needs; a block dragged up into
  "No time" loses its time. In the list layout, chips move between days and keep their time.
- ✅ The Pomodoro or stopwatch **running right now is drawn live** in today's "done" lane,
  pauses included. It counts towards plans once it's saved.
- ✅ Deleting a task deletes its plans.
- ✅ **Goals fill in the plan.** A goal with **"Add to the planner"** on (the default) puts
  its own entry ("4 × Studies", "2h Gym") in the "No time" row of each day it applies to,
  from today on, tagged "goal". Rules:
  - Each goal fills each day **once**. An entry you delete stays deleted.
  - Deleting or moving a goal's entry **never affects the goal**, which keeps counting
    what you record. (This replaces the earlier idea that you couldn't plan below a goal.)
  - An entry you **edit or move becomes yours**: the goal stops managing it.
  - Changing a goal updates the entries it added for today and later that you haven't
    touched; turning "Add to the planner" off removes them.
  - Goals for "Everything" and "any N days a week" can't fill the plan: there's no one
    thing, or no set day, to put there. The option is greyed out with the reason.
  - **Planning something more specific takes from the goal's entry, once.** Adding (or
    splitting off, or moving in) a plan for an item or task inside the goal's scope, in the
    same measure, takes its amount from the goal's entry that day: "4 × Studies" plus your
    "1 × Calculus" becomes "3 × Studies"; plan all four by item and the goal's entry goes.
    Deleting the specific plan later gives nothing back: the plan behaves like a plain list.
    A goal filling a day that already has specific plans starts at what's left.
  - Plans of the same kind aren't "more specific": your own "2 × Studies" next to the goal's
    sits on top of it, and that's how to plan more than the goal. Raising the goal's entry
    works too.
  - Plans made before this rule existed got it applied once, on the first start after it.
- ✅ **Split into items:** in the plan window, an entry of N Pomodoros for a group can hand
  some of them to its items. New item entries are added (one after another from its start
  time, if it has one). The entry keeps what's left, or goes if nothing is. Splitting your
  own group entry doesn't touch the goal's entry: it only reshuffles your own plan.
- ✅ **Whatever happens to the plan, a goal is never "skipped":** it always counts only what
  you actually record.

## Build order

All six steps were built on 2026-11-23.

1. ✅ **Planner scopes and measures:** groups, items and tasks in one picker; "most specific
   first" counting; progress on each block; tick entries for tasks.
2. ✅ **Time:** time goals, time plans, and a streak per goal.
3. ✅ **Tasks:** ask once what a task counts under (with "New item…"); the Pomodoro/Stopwatch
   split button.
4. ✅ **Stopwatch:** "Remind me after".
5. ✅ **Words on screen:** Pomodoro, unfinished Pomodoro, stopwatch run; no "session".
6. ✅ **Goals fill in the plan**, deletable per day, with "Add to the planner" per goal.

## Notes from building (2026-11-23)

Things worth knowing, or worth judging once you've used them:

- **Existing plans were converted** automatically on the first start: each became a plan of
  N Pomodoros for its item. A plan that named a task became a plan for that task, and the
  task took the plan's item (as if Focus had asked).
- **Pomodoros and time are counted separately.** A 45-minute Pomodoro of Gym counts towards
  a "2 × Personal" Pomodoro plan *and* a "Gym, 2 hours" time plan. "Most specific first"
  stops double counting within a measure, not across the two.
- **A to-do plan follows the task**, not the day: ticking the task on any day marks every
  plan for it done.
- **Group plans in the calendar** are drawn in the group's colour with a dashed edge, to say
  "any item".
- **"Remind me after"** respects the Sound and Notifications settings; with both off, the
  only sign is the line on the timer page.
- **The goals' "Mon–Fri" display** groups common patterns ("every day", "Mon–Fri",
  "weekends"); other combinations are listed day by day.

## Open questions

- ❓ **Time plans** were agreed provisionally; judge them once they've been used.
- ❓ **A task planned in Pomodoros** is done by its Pomodoros, not by being ticked. Check that
  this feels right in use.

## Parked for later

Ideas worth keeping, not built yet:
- Read-only Google Calendar events (classes, exams) shown as busy time in the planner.
- Today's plan on the timer page ("Next up: 2 × Calculus").
- A weekly review: planned vs done, goals held, where the time went, compared with last week.
- Repeating plans ("copy last week", "every Tuesday").
- Exporting your data as a spreadsheet file.
- Automatic daily backups of the database.

## Going online

How the app moves from one person's machine to the internet. Agreed on 2026-11-25; nothing
here is built yet.

### Three ways to run the same code
One codebase, started in one of three modes. The default stays exactly as it is today.

1. 🔜 **Personal:** one person, every feature, reachable only on a private network. This is
   how the app runs now.
2. 🔜 **Public demo:** no account, every feature, for anyone with the link (including
   recruiters).
3. ❓ **Accounts:** people sign up and keep their own data, probably with a free trial and
   some paid features. To be designed.

### The public demo 🔜
- **Each visitor gets their own sandbox**: a private copy of the demo data, linked to their
  browser by a cookie. Nobody sees anyone else's changes, so there's nothing to break for
  the next visitor.
  - Rejected: a **read-only** demo (visitors couldn't try the timer or the planner) and **one
    shared copy reset every night** (visitors would see each other's changes and uploads).
  - Rejected: a **browser-only** version (data kept in the visitor's browser). It would only
    work for this app, not for later projects that need a server.
- A sandbox is **deleted 4 days after the first visit**. The link keeps working: a returning
  visitor simply gets a fresh sandbox. This keeps the demo from becoming someone's daily tool.
- A **banner** says it's a demo and when the changes will be deleted. It has a **Start over**
  button.
- The sandbox cookie is strictly necessary for the demo and nothing tracks visitors, so no
  cookie banner is needed. If a browser blocks cookies, the page says the demo needs them.
- **Uploading backgrounds is off** in the demo; the built-in backgrounds stay.
- ✅ **Built (2026-11-27):** the banner sits above the top bar: "Demo with made-up data. Try
  anything: your changes are private and are deleted on Tuesday, 1 December." (the visitor's
  date), with **Start over**, which swaps the sandbox for a fresh one and counts towards
  the hourly limit. In Settings the upload tile stays (so visitors see the feature), but
  clicking it says uploads are off in the demo. If the browser blocks
  cookies, the banner says the demo needs them instead.
- ✅ **Built (2026-11-27):** sandboxes (`backend/sandboxes.py`, started with `--demo`). A
  sandbox is made by the page's first request for data, not by loading the page, so
  crawlers that don't run JavaScript never make one; `robots.txt` also asks crawlers to
  stay away from `/api/`. Each sandbox uses the **visitor's time zone** for "today".
  Limits against abuse: at most **5,000 sandboxes** (when full, the one unused for longest
  is deleted, so nobody is turned away), **20 new sandboxes per IP address per hour**
  (generous because offices, universities and providers share addresses; per /64 block
  for IPv6), and **5 MB per sandbox** (25 times the demo data; beyond it, saving is
  refused). Uploads are refused by the server, not just hidden.
- The server **counts new sandboxes and page views per day** without storing anything personal.
- **Better demo data:** goals, plans, tasks and items as well as Pomodoros, all **dated from
  the visit**, so the demo never looks out of date.

### Publishing the code 🔜
- The code is **all rights reserved**: published to be read, not to be reused. Other people
  aren't meant to host their own copies.
- The repository starts **private** and goes public once the README has screenshots.
- **Kept out of the repository:** the `data/` folder (the database and uploaded pictures),
  `demo-data/` and generated files. ✅ The built-in background photos live in
  `static/backgrounds/` so they can be published with their credits; removing one in the app
  hides it for that copy instead of deleting the file.
- **Two audiences:** the README (with this document) is for recruiters and engineers and can
  explain how the app is built. Customers will get a separate, non-technical product page and
  never need to read the repository.
- **Screenshots and GIFs** for the README come from the demo, never from real data, so the
  demo comes first.
- A **permanent automated test suite**, run on every change. ✅ Started: `tests/`, run with
  pytest (a development tool only; the app itself still needs nothing beyond Python).

### The name ❓
The product needs its own name. "Pomodoro" is a registered EU trademark of Francesco Cirillo,
who created the Pomodoro Technique. Inside the app the word can still describe the technique,
with a line saying the app isn't affiliated with him.

## Decision log

- **2026-11-27:** ✅ Settings get a **Restore defaults** card (every setting back to its
  default, keeping what the app remembers: last item and preset, plan measures, item
  presets, stopwatch reminders, background order, the Today panel, removed photos) and
  Timer presets a **Restore default presets** button (25/5, 45/5, 50/10). Both ask for a
  second click. ✅ The public demo is built: a sandbox per visitor (see
  [The public demo](#the-public-demo-)), with richer demo data: a junior software engineer's
  year (work, learning German and AWS, exercise) with goals, plans, tasks, stopwatch runs
  and the Today panel open, dated from the visit in the visitor's time zone. A worker
  rather than a student, because recruiters and most future customers are working people.
- **2026-11-25 (night):** ✅ A "Time format" setting (Settings → Timer behavior) chooses
  24-hour (13:30, the default) or 12-hour (1:30 PM) times on the Today panel, the Plan page,
  Stats and the "Day starts at" list. The timer's countdown isn't a time of day, so it's
  unchanged. Limitation: the start and end boxes in the plan editor are the browser's own
  time inputs, which follow the browser's language setting and can't be switched by the page.
- **2026-11-25 (evening):** The app is called **Redhour**. Its logo is an hourglass whose red
  sand collects into a small tomato (files in `static/brand/`; the hourglass outline is dark
  on light backgrounds and light on dark ones). A second design, a tomato with an hourglass
  inside (`redhour-tomato.svg`), may become a tab-icon choice. On trial: the logo at the
  left of the top bar. The logo as used everywhere is the hourglass on a dark rounded square
  (`redhour-app-icon.svg`, called "Graphite" while we chose it): the default tab icon, the top
  bar, phones and profile pictures. The tab-icon choices are all versions of it: Redhour (the
  logo; its saved id is still `graphite`), Plain, Bold, Mono, Red line, Tile, Frost and Tomato
  (last on purpose). Old choices fall back to Graphite.
  Wordmark font: Outfit SemiBold for now, likely final but not settled (the user may ask a
  designer friend). It's free (SIL Open Font License); when a page uses it, host the font file
  ourselves rather than loading it from Google. The app's own text keeps the system font.
  Idea for later: a short, skippable branded loading screen.
- **2026-11-25:** How the app goes online (see [Going online](#going-online)): three modes
  (personal, public demo, accounts later); a sandbox per demo visitor, deleted 4 days after
  the first visit; better demo data dated from each visit; code all rights reserved, in a
  repository that starts private; the README is for recruiters and a separate product page
  will be for customers; the product gets its own name.

- **2026-11-24:** Planning something more specific takes from the goal's entry once (deleting
  it gives nothing back), replacing a first version where the goal's entry was recalculated
  live and deleted plans flowed back into it. "Split into items" in the plan window. Day
  headers say only what's planned, with a ✓ when it's all done; the "x done" part was
  dropped as redundant with each plan's own progress.
- **2026-11-23 (night):** Goals fill in the plan, deletable per day without touching the goal,
  with an "Add to the planner" option per goal. Optional due dates and estimates for tasks.
  Optional "any N days a week" goals with streaks in weeks. Items remember the preset they
  were last started with. When the day starts is a setting.
- **2026-11-23 (later):** ✅ A setting turns the countdown in the browser tab's title on or
  off (on by default). It sits with the tab icons under Settings → Browser tab.
- **2026-11-23 (evening):** The Stats streak tile is removed; streaks live only in the Goals
  card, which shows how to add a goal when there are none.
- **2026-11-23 (evening):** Steps 1–5 of the build order built. Step 6 (goals filling in the
  plan) deliberately left for after some use.
- **2026-11-23:** The stopwatch stays, for time-not-Pomodoros activities, and is never
  converted into Pomodoros. Time goals and a streak per goal agreed; goals keep fixed
  weekdays; "remind me after" agreed. "Session" leaves the screen in favour of Pomodoro,
  unfinished Pomodoro and stopwatch run. Items are defined as having no fixed end date
  (not "never finished"). Tasks are a to-do list; Focus asks once what an itemless task
  counts under, and becomes a split button. Planner entries get scopes (group, item, task)
  and measures (Pomodoros, time, tick), with "most specific first" counting; goals filling
  in the plan comes last.
- **2026-11-23:** The planner becomes a Google Calendar-style week (the first version kept as
  a list layout), with recorded work shown beside the plan. Tasks get an inbox. Leaning
  towards goals as a minimum that plans can't go below (confirmed on 2026-11-23).
- **2026-11-22:** Weekday-only goals confirmed: days outside a goal are rest days, by design.
- **2026-11-09:** First version. Work is tracked per item in groups; goals count finished
  Pomodoros; overtime is added to the Pomodoro; the stopwatch is not a Pomodoro; no
  hand-added time; the day rolls over at 2 AM.
