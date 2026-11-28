# Redhour

Redhour is a Pomodoro timer and time tracker that shows where your focus goes. It's a web
app: a small Python server (standard library only, no framework) with a plain-JavaScript
front end, one SQLite database per person, and no build step.

**Status:** in active development by one person. It runs in two ways today:
- a **personal instance**: the author's own daily copy, on a home server, reachable only
  over a private network;
- a **public demo** (coming soon): every visitor gets a private sandbox of made-up data,
  deleted after 4 days, so nobody can break it for the next visitor.

Accounts, so that people can sign up and keep their own data, may come later.

You time your work in **Pomodoros** (or with a **stopwatch**), and every bit of recorded
time belongs to an **item**, such as a course, a project or the housework. Items are sorted
into **groups** such as *Studies* and *Personal*. Around that sit:

* **daily goals**, a minimum number of Pomodoros per day;
* a **planner**, a Google Calendar-style week where you plan your Pomodoros;
* a **to-do list** of tasks, sorted with an Eisenhower matrix;
* a **statistics** page.

This README explains what everything is and how to use and run the app. The reasoning
behind the design, the exact rules, and the changes already agreed but not built yet are in
[DESIGN.md](DESIGN.md).

## The building blocks

| Thing | What it is | Example | Where you manage it |
|---|---|---|---|
| **Group** | A broad area of your life. Gives its items a colour. | *Studies*, *Personal* | Settings |
| **Item** | Something you keep coming back to, with no fixed end date. Belongs to one group. | *Calculus*, *Gym*, *Admin & paperwork* | Settings |
| **Pomodoro** | One block of focused work on an item, recorded by the Pomodoro timer. | 45 minutes of *Calculus*, Tuesday from 15:02 | Recorded by the timer |
| **Stopwatch run** | Time recorded with the stopwatch, for activities you don't split into Pomodoros. | 1 h 50 of *Gym* | Recorded by the stopwatch |
| **Task** | A to-do: one specific job you tick off when it's done. | *Cancel a subscription*, *Finish problem set 4* | Tasks |
| **Plan entry** | What you intend to do on a day: Pomodoros of a group, item or task, time on something, or a to-do to tick off. | *Tuesday 15:00–17:25: 3 Pomodoros of Calculus* | Plan |
| **Daily goal** | A minimum you want on certain weekdays, in finished Pomodoros or in time. | *4 Studies Pomodoros, Mon–Fri*; *2 hours of Gym, Mon–Fri* | Settings |
| **Preset** | A set of timer lengths to choose from. | 45 min focus, 5 min break, 10 min long break | Settings |

How they connect, in two parts.

**What you track.** A group holds items. Everything you record belongs to one item, and a
task can belong to one too. Solid lines are always there; dotted ones are optional.

```mermaid
flowchart TD
    group["<b>Group</b><br/>Studies"]
    item["<b>Item</b><br/>Calculus"]
    pomodoro["<b>Pomodoro</b><br/>45 min, Tue 15:00"]
    stopwatch["<b>Stopwatch run</b><br/>1 h 20"]
    task["<b>Task</b><br/>Finish problem set 4"]

    group --> item
    item --> pomodoro
    item --> stopwatch
    item -.-> task
    task -. "worked on with" .-> pomodoro
    task -. "worked on with" .-> stopwatch
```

**What you set.** Plans and goals don't hold anything. They count what you record (or, for a
to-do, whether the task is ticked off).

```mermaid
flowchart LR
    work["<b>Pomodoros &<br/>stopwatch runs</b>"]
    task["<b>Task</b> ticked off"]
    plan["<b>Plan entry</b><br/>for a group, an item or a task"]
    goal["<b>Daily goal</b><br/>for everything, a group or an item"]

    work -- "count towards" --> plan
    work -- "count towards" --> goal
    task -- "completes a to-do" --> plan
```

### Groups and items: what your time is for

An **item** answers the question *"what was this time for?"*. Every Pomodoro and every
stopwatch run belongs to exactly one item; that's how the Stats page breaks down your time.
An item has no fixed end date: you come back to it over weeks or months. It can still end
(a course finishes, a project ships), and then you archive it. Items can be anything you
spend time on: a school subject, a job, the gym, housework, paperwork.

A **group** is a folder of items, such as *Studies* or *Personal*. It gives its items their
colour in charts and timelines, and lets goals and stats add up a whole area at once.

Groups and items are never truly deleted, only archived, so your history keeps their names.

### Pomodoros and stopwatch runs: what you actually did

Everything you record is either a Pomodoro or a stopwatch run. Both store the item, an
optional task and note, when they started and ended, any pauses, and how long you focused.

- A **Pomodoro** is a focus block from the Pomodoro timer, using the lengths of the preset
  you picked. If you keep working past the end, the extra **overtime** is added to it.
  - A **finished Pomodoro** reached its planned length. These are what goals, plans and
    Pomodoro counts add up.
  - An **unfinished Pomodoro** was stopped early. Its minutes still count towards your
    hours, but it doesn't count as a Pomodoro.
- A **stopwatch run** is for activities you want to time but not structure into
  Pomodoros, like exercise or chores. It counts towards your hours, **never** towards your
  Pomodoros. There is no fixed conversion, because a Pomodoro is whatever length you set it
  to.

You can't add forgotten time by hand, but you can fix the item, length or note of anything
recorded, or delete it, from the Stats page.

### Tasks: your to-do list

A **task** is something you need to do, like *Cancel a subscription* or *Finish problem set
4*. New tasks wait in the **inbox** until you sort them into the four boxes of the
Eisenhower matrix (*Do first*, *Schedule*, *Fit in*, *Maybe later*), and you tick them off
when they're done.

The difference from an item: an item is something you keep returning to (*Calculus*); a task
is one job that gets finished (*Finish problem set 4*). The item is the subject; the task is
one piece of homework in it.

Most tasks never touch the timer, and those don't need an item. When one does take real
work, press its **Focus** button:

- The first time, if the task has no item, the app asks **"What does this count under?"**
  (with a *New item…* option, so you can make something like *Admin & paperwork* on the
  spot). The task remembers the answer.
- The timer then opens with the task attached, its item selected and its name as the note.
  Everything you record counts for the item **and** shows up on the task ("3 pomodoros ·
  2 h 15 m").
- Focus is a **split button**. The main part starts what you used last time on that task
  (*▶ Pomodoro* or *⏱ Stopwatch*), and the small arrow next to it offers the other one.

A task can also have a **due date** and an **estimate** in Pomodoros, both optional. With
them it shows "Due tomorrow" or "Overdue", and "2 of 3 pomodoros"; without them it stays a
plain to-do.

### Plan entries: what you intend to do

The **planner** is where you decide what you'll do on which day. A plan entry is **for**
one of three things, from broad to specific:

- a **group**: *2 Studies Pomodoros*, any Studies item will do;
- an **item**: *2 Pomodoros of Calculus*;
- a **task**: *1 Pomodoro on Finish problem set 4*.

And it's **measured** in one of three ways:

- **Pomodoros**: done by that many finished Pomodoros;
- **Time**: done by that much recorded time, for things like the gym (*Gym, 2 hours*);
- **Tick off**: for to-dos that need no timer (*Cancel the subscription, Tuesday*). It's done
  when you tick the task off, which you can do right there in the plan.

The planner remembers which measure you last used for each thing. An entry can have a start
and end time, which makes it a block in the calendar, or no time at all, which puts it in the
day's "No time" row as a simple budget.

When plans overlap, each Pomodoro counts for the **most specific** plan first. With
*1 × Calculus* and *2 × Studies* on the same day, your first Calculus Pomodoro fills the
Calculus plan and the next two fill the Studies one, so nothing is counted twice.

The calendar shows your plan on the left of each day and the Pomodoros and stopwatch runs you
actually recorded on the right, so you can compare intention with reality at a glance.

### Daily goals: your minimum

A **daily goal** is a minimum you want each day, in total, for one group or for one item.
It applies on the weekdays you choose (*Monday to Friday*), or, if you prefer, on **any N
days a week** (*any 3 days*). It's measured either way:

- **in Pomodoros**: *4 Studies Pomodoros*, counting finished Pomodoros only;
- **in time**: *2 hours of Gym*, counting every minute you record, with the stopwatch or the
  Pomodoro timer.

Each goal keeps **its own streak**, so missing the gym doesn't erase a run of study days.
Days a goal doesn't apply to are rest days for it: they don't add to its streak, but they
don't break it either. A goal for "any N days a week" counts its streak in weeks.

A goal can also **add itself to the planner**: on each of its days, an entry like
"4 × Studies" (tagged *goal*) appears in the plan. Not doing it one day? Delete it from that
day. That only tidies the plan: the goal still counts what you actually do.

Planning something more precise takes from the goal's entry: add "1 × Calculus" (a Studies
item) and it becomes "3 × Studies"; plan all four by item and it goes. Deleting the
Calculus plan later doesn't give it back, so the plan always shows exactly what you left in
it. You can also open the goal's entry and use **Split into items** to hand its Pomodoros
to specific items in one go. Want more than the goal? Add your own "2 × Studies" on top, or
raise the goal's entry.

### Presets and settings

A **preset** is a set of timer lengths to pick from before starting: focus, break, and an
optional long break after a few finished Pomodoros. Each item remembers the preset you last
used with it, and you can always pick another. Each Pomodoro keeps its own planned length,
so changing or deleting a preset never changes your history. **Settings** hold everything
else: groups and items, goals, when your day starts, 12- or 24-hour times, timer behaviour,
sound, notifications, the tab icon and the background.

### A day, end to end

1. In Settings you have a group *Studies* with an item *Calculus*, and a goal of
   *4 Studies Pomodoros on weekdays*.
2. On the Tasks page, *Finish problem set 4* goes into the inbox, then into *Do first*,
   linked to *Calculus*.
3. On the Plan page you drop a block on Tuesday at 15:00: 3 Pomodoros of *Calculus*, for the
   problem set.
4. On Tuesday you press Focus on the task, then Start. Each Pomodoro is recorded for
   *Calculus* and linked to the task.
5. In the evening you time the gym with the stopwatch, which offers to remind you once
   your *2 hours of Gym* goal is reached. It counts towards your hours and the gym goal,
   not your Pomodoros.
6. The Today panel, the Plan calendar, the task, the goal and the Stats page all show that
   same recorded work, each from its own angle.

## Features

### Pomodoro timer
- Presets for focus, break and an optional long break (for example 45/5 or 50/10 with a long
  break every 4 finished Pomodoros).
- Pick the item a Pomodoro is for and add an optional note. Each item remembers the preset
  you last used with it.
- **Overtime:** when the focus time runs out, the timer keeps counting until you start your
  break, and the extra time is added to that Pomodoro. An overtime limit pauses it if you
  walk away and forget.
- Pause and resume. Each pause is recorded, so timelines show the gaps.
- Breaks and the next Pomodoro can start automatically or by hand, with a cap on automatic
  rounds in a row.
- Chime and desktop notifications when a phase ends.
- The timer keeps time from saved timestamps, so a slow background tab or a page reload
  doesn't make it drift, and it survives the tab being closed.
- The browser tab can show the remaining time (a setting turns it off), and there's a choice of tab icons.
- Backgrounds: gradients, built-in photos (cafés, libraries, cities, nature, water) or your
  own uploaded pictures, with sliders for how dark the background and controls are. The
  chosen photo's title, author and licence are shown under the preview in Settings.

### Stopwatch
- Its own page, for activities you want to time but not split into Pomodoros. Counts towards
  your hours, not your Pomodoros or goals.
- **Remind me after:** before starting, choose when it should chime. It suggests the time
  your time goal for that item still needs today (plus a few minutes), or what you chose last
  time. The reminder doesn't stop anything.
- A "Still there?" check pauses it after a set number of hours, in case you forget it.

### Today panel
- A timeline beside the timer showing today's Pomodoros and stopwatch runs in their group
  colours, the running one filling in live, and a line for the current time.
- A paused Pomodoro is drawn as separate pieces joined by a dotted line.
- Hide it with the arrow in its corner; on a wide screen it folds into a **‹ Today** tab on the
  right edge, which opens it again. The button under the timer shows and hides it too.

### Daily goals
- Goals count **finished Pomodoros** or **hours**, for everything, for a group or for a
  single item.
- Each goal applies on chosen weekdays, or on any N days a week, and has its own streak.
  Other days are rest days: they neither add to nor break it.
- **Add to the planner:** a goal can put its own entry in the plan on each of its days.
  Delete it from a day you'd rather not see it; the goal still counts. Planning specific
  items of its group takes from it, so the day adds up to the goal.
- Progress and streaks show on the timer page and on Stats.

### Plan
- Plan for a group, an item or a task, measured in Pomodoros, in time, or as a to-do to
  tick off; optionally at a set time. Each plan shows its progress ("1/2", "1h 10m / 2h"),
  with a ✓ when done. Plans for a whole group have a dashed edge.
- **Calendar layout**, in the style of Google Calendar: a week of days as columns with hours
  down the side. Press on an empty time to see a new block appear; drag down to make it
  longer, then let go to fill in the details. Drag a block to move it (also to another day)
  and drag its bottom edge to change its length. Overlapping blocks sit side by side, and a
  line marks the current time.
- **Rescheduling by dragging:** drag any plan to another day, onto a time (it becomes a block
  as long as the plan needs), or up into the "No time" row to remove its time. The List
  layout lets you drag plans between days too. Dragging works with a mouse or trackpad; on a
  phone, tap a plan and change its day in the window.
- **Planned vs done:** each day is split in two, with the plan on the left and what you
  actually recorded on the right, drawn like the Today panel (paused Pomodoros in pieces,
  stopwatch runs with a dashed edge, unfinished Pomodoros faded). Recorded work can't be
  moved. Day headers say what's planned ("4 planned", or "4 · 2h · 1 to-do planned"), with a
  ✓ once all of it is done; each plan shows its own progress. The Pomodoro or stopwatch running right now
  is drawn live, filling in as you go, just like on the Today panel.
- Entries without a time sit in a "No time" row above the hours, so a day can also just
  have a budget of Pomodoros.
- A new block's end time follows your usual preset, breaks included (3 × 45 min with 5 min
  breaks runs 2 h 25 min).
- Days run until the hour your day starts (2 AM by default), so a block from 23:30 to 01:00
  stays on its evening.
- On a phone the calendar shows one day at a time.
- A **List layout** shows the same plan as one row per day. The Plan page remembers which
  layout you chose.

### Tasks
- An **inbox** for tasks you haven't sorted yet. New tasks land there unless you choose a
  box, so writing a task down and deciding its priority can happen at different times.
- An Eisenhower matrix: *Do first*, *Schedule*, *Fit in* and *Maybe later*.
- Drag tasks to reorder them or move them between boxes (inbox tasks also have a
  "Move to…" menu, which works on touch screens), and tick them off when done.
- Start a Pomodoro or the stopwatch on a task with its split **Focus** button, which
  remembers your last choice. A task without an item asks once what it counts under. Each
  task shows how much time and how many Pomodoros it has had.
- Optional due dates ("Due today", "Overdue") and estimates ("2 of 3 pomodoros").

### Stats
- Filter everything by group or item.
- Tiles for today, this week and this month.
- A **Goals** card with each goal's progress today and its own streak. It's the one place
  streaks are shown; with no goals yet, it explains how to add one.
- A heat map of daily focus time over the last 1, 3, 6 or 12 months or all time, with a dot
  on days whose goals were met: all goals, or only those of the group or item the page is
  filtered to. Click a day to see what you recorded.
- For a chosen range (7 days, 30 days, this month, this year, all time): focus time over time
  stacked by group, time of day, day of week, and a breakdown by group and item.
- A **History** list of every Pomodoro and stopwatch run, where you can fix an entry's item,
  length or note, or delete it.

### Settings
- Groups (with colours) and items, which can be archived instead of deleted.
- Timer presets, daily goals, when your day starts (midnight to 06:00), 12- or 24-hour times,
  timer behaviour, tab icon and background.

## Running it

You need **Python 3.9 or newer**. Nothing else needs installing, because the server only
uses Python's standard library.

```bash
python3 server.py            # your real data, kept in ./data
python3 server.py --demo     # the public demo: a sandbox of made-up data per visitor, in ./demo-data
```

Then open <http://127.0.0.1:8765> in a browser. Stop the server with **Ctrl+C**.

| Option | Default | What it does |
|---|---|---|
| `--port` | `8765` | Port to listen on |
| `--host` | `127.0.0.1` | Address to listen on. The default only allows this computer. |
| `--data` | `./data` | Folder for the database and uploaded backgrounds |
| `--demo` | off | The public demo: each visitor gets a sandbox of made-up data (kept in `./demo-data`), deleted after 4 days |

To reach it from your other devices, for example over Tailscale, start it with
`--host 0.0.0.0` (or the machine's Tailscale address) and open
`http://<machine-name>:8765` on the other device.

After changing `server.py` or anything in `backend/`, restart the server. After changing
anything in `static/`, reloading the page is enough (Ctrl+Shift+R to skip the cache).

### In a container

The app also runs in Docker, which is how it's deployed: the image holds only the code,
and the data folder is mounted from outside.

```bash
docker compose up -d --build    # build the image and start it in the background
docker compose down             # stop it
```

The container runs as an ordinary user with a read-only file system (it can only write to
its data folder), no extra Linux privileges and a memory cap. It listens only on the
machine itself, at <http://127.0.0.1:8765>; something like Tailscale serve or a reverse
proxy passes requests on from outside.

**The public demo** runs from the same image with `compose.demo.yaml`: the app in demo mode
(a private sandbox per visitor) next to a Cloudflare Tunnel container (`cloudflared`), so no
port is opened to the internet. The app publishes no ports and sits on an internal Docker
network shared only with the tunnel, and firewall rules (`deploy/redhour-walls.nft`) stop
both containers from reaching the host, the local network or any other container.

### Your data

Everything lives in `data/`:
- `pomodoro.db` holds your Pomodoros and stopwatch runs, items, groups, tasks, plans, goals
  and settings.
- `backgrounds/` holds your uploaded background pictures.

To back up, run `python3 tools/backup.py data/ <backup-folder>`, which is safe while the
server is running. It copies the database with SQLite's backup function and checks the
copy, adds any new uploaded pictures, and keeps the last 30 copies (`--keep` changes that).
It's meant to run every night from a scheduler such as a systemd timer. The database is
updated automatically when a new version needs new columns. This folder is personal, so keep it out
of anything you publish.

## How it works

```
browser (static/)  ──JSON over HTTP──▶  server (backend/)  ──▶  data/pomodoro.db (SQLite)
```

- **The server** (`server.py` starts it, the code is in `backend/`) serves the pages and a
  small JSON API (`/api/...`) for recorded work, groups, items, presets, tasks, plans, goals,
  settings and backgrounds. It checks everything it receives and creates or upgrades the
  database when it starts.
- **The browser** runs the timer. The current run is kept in `localStorage`, so it survives
  reloads and stays in step across open tabs. A finished Pomodoro waits in a local "outbox"
  until the server confirms it, so nothing is lost if the server is down when it ends.
- It's plain JavaScript modules, with no framework and no build step.
- In the code, Pomodoros and stopwatch runs are both called **sessions** (one table, with a
  `mode` of `pomodoro` or `stopwatch`).

### Files

| File | What's in it |
|---|---|
| `server.py` | Starts the server: reads the options and opens the data folder |
| `Dockerfile`, `compose.yaml` | Packaging the app as a container image, and running it |
| `compose.demo.yaml` | Running the public demo behind a Cloudflare Tunnel |
| `deploy/redhour-walls.nft`, `deploy/redhour-walls.service` | Firewall rules around the demo's containers, and loading them at boot |
| `tools/backup.py` | Nightly backup of the data folder, safe while the app runs |
| `tools/check_walls.py` | Testing those walls from inside the demo's networks |
| `backend/config.py` | Where files live |
| `backend/checks.py` | Checking what the browser sends, and the error it gets back |
| `backend/db.py` | The database tables, and upgrading older copies |
| `backend/startup.py` | Preparing the data folder: first-run items, presets and demo data |
| `backend/web.py` | The web server: sends pages and files, routes `/api/` requests |
| `backend/api/__init__.py` | Gathers every API route, plus the start-up data request |
| `backend/api/sessions.py` | Recorded Pomodoros and stopwatch runs, including pauses |
| `backend/api/catalog.py` | Groups, items and timer presets |
| `backend/api/tasks.py` | Tasks, the inbox and the matrix order |
| `backend/api/plans.py` | Planner entries |
| `backend/api/goals.py` | Daily goals |
| `backend/api/settings.py` | Settings and background pictures |
| `static/index.html` | The page shell and top navigation |
| `static/app.js` | Starts the app and switches between pages |
| `static/engine.js` | The timer: phases, pauses, overtime, alerts and saving what you record |
| `static/view-timer.js` | The Pomodoro and Stopwatch pages |
| `static/day-panel.js` | The Today timeline |
| `static/view-plan.js` | The Plan page and its Calendar / List switch |
| `static/plan-calendar.js` | The planner's calendar layout: drawing, dragging, the edit dialog |
| `static/plan-list.js` | The planner's list layout |
| `static/plan-shared.js` | Planner helpers shared by both layouts: times, labels, progress ("most specific first") |
| `static/plan-editor.js` | The window for adding and changing a plan |
| `static/item-picker.js` | "What does this count under?": choosing or creating an item for a task |
| `static/view-tasks.js` | The inbox and Eisenhower matrix |
| `static/view-stats.js` | The Stats page and its charts |
| `static/view-settings.js` | The Settings page |
| `static/goals.js` | Goal progress in Pomodoros or time, rest days and each goal's streak |
| `static/common.js` | Shared helpers: dates (with the day-start setting), formatting, API calls |
| `static/icons.js` | Tab icon designs |
| `static/tick-worker.js` | Keeps the timer ticking on time in background tabs |
| `static/app.css` | All the styling |

## Personal and demo, on the internet

The two modes are built for different places:
- **Personal** (`server.py`) has **no login**: anyone who can open the page can see and
  change everything. So it listens only on the machine itself, and is reached from the
  owner's devices over a private network (Tailscale serve, with HTTPS).
- **Demo** (`server.py --demo`) is built for the public internet. A visitor's sandbox is
  found by a random session cookie (HttpOnly, SameSite, Secure). Sandboxes are limited in
  number, in size and in how many one address can make per hour, and expire after 4 days.
  Uploads are refused by the server. It's served through a Cloudflare Tunnel from an
  isolated container (see [In a container](#in-a-container)).

The details and the reasons are in [DESIGN.md](DESIGN.md), under "Going online".

## What's next

Ideas for what comes next (Google Calendar, a weekly review, repeating plans, accounts) are
listed in [DESIGN.md](DESIGN.md).

## Changelog

- **2026-11-28:** New built-in backgrounds: photos of cafés, libraries and cities (Frankfurt,
  Madrid, New York), nature and water, and four new gradients. Settings credits the chosen
  photo. A closed Today panel leaves a **‹ Today** tab on the right edge to bring it back.
  On wide screens the timer stays in the middle with the Today panel beside it. The demo's
  today is a full, varied day instead of a random one.

- **2026-11-27:** The public demo mode: a private sandbox of made-up data for each visitor,
  deleted after 4 days, in the visitor's own time zone, with limits against abuse. The demo
  data is a year of a working person's Pomodoros, goals, plans and tasks, dated from the
  visit. A banner with **Start over**. Buttons to restore the default settings and presets.
  Automated tests (pytest) that run on GitHub after every push. Containers and firewall
  rules for serving the demo through a Cloudflare Tunnel.
- **2026-11-26:** Runs in Docker, in a locked-down container. A nightly backup script.
- **2026-11-25:** The app is named Redhour, with its own logo and tab icons.
- **2026-11-24:** Planning something specific takes from the goal's plan entry, once. "Split
  into items" for group plans. Day headers say only what's planned, with a ✓ when done.
- **2026-11-23 (night):** Goals can add themselves to the planner on their days (and be
  deleted from any day without affecting the goal). Optional due dates and estimates for
  tasks. Goals for "any N days a week". Items remember their preset. Choose when your day
  starts in Settings.
- **2026-11-23 (evening):** Plans can be dragged to another day, onto a time or into "No time".
  The running Pomodoro is drawn live in the planner.
- **2026-11-23:** Plans for a group, an item or a task, measured in Pomodoros, time or a
  tick, with progress on each plan. Goals in hours and a streak per goal. Focus on a task
  asks once what it counts under and remembers Pomodoro or Stopwatch. The stopwatch can
  remind you after a set time. "Session" is gone from the screens. The README explains the
  building blocks; the design moves to DESIGN.md.
- **2026-11-23:** The planner calendar shows what you recorded beside the plan. It gets a
  Google Calendar-style layout with times, dragging and resizing; the first version stays as
  the List layout. Weekly planner (first version). Task inbox for unsorted tasks. Task
  buttons wrap below the title on narrow screens. The server code is split from one large
  `server.py` into the `backend/` package, with no change in behaviour.
- **2026-11-22:** Pauses are recorded, and the Today panel draws paused Pomodoros as
  connected pieces. The heat map can show 1, 3, 6 or 12 months or all time.
- **2026-11-09 onwards:** First version: timer, stopwatch, Today panel, tasks, goals,
  stats and settings.

## Credits

The photo backgrounds come from Wikimedia Commons. Each is public domain, CC0 or CC BY. The
title, author, licence and source of every photo are listed in
`static/backgrounds/credits.json`, and the app shows them under the background preview in
Settings.
