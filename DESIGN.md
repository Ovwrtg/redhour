# Redhour: design

How Redhour works and why: the ideas behind it, the rules each part follows, and how it's
built. For what it is, with screenshots and a live demo, start with the [README](README.md).

- [Principles](#principles)
- [Vocabulary](#vocabulary)
- [How each part works](#how-each-part-works)
- [Architecture](#architecture)

## Principles

Every other decision follows from these.

1. **The Pomodoro is the unit of focused work.** Goals and plans for focused work count
   finished Pomodoros. Hours are shown too, but they're the side measure.
2. **Time and Pomodoros are different things.** A Pomodoro has a length, so it counts as
   time; but a length of time is not a Pomodoro. Activities that aren't focus blocks
   (exercise, chores) are measured in time, with their own kind of goal.
3. **Stats must be honest.** Forgotten time can't be added by hand, and nothing converts
   loose time into Pomodoros. Safety nets catch timers left running by accident.
4. **Nothing starts unless you want it to.** Breaks and the next Pomodoro start by hand
   unless automation is on, and even then it stops after a few rounds.
5. **Items, not subjects.** Redhour tracks any activity (study, work, the gym, chores), so
   its words stay general.
6. **A day can end after midnight.** Work just after midnight belongs to the evening
   before. When the day starts is a setting (midnight to 06:00; 02:00 by default).
7. **Few concepts, reused.** A new feature should reuse an existing idea (scope, measure,
   rest day) rather than invent a new one.

Inspired by TickTick (timer behaviour), Toggl and Clockify (tracking time by item), and study
sites with ambient backgrounds.

## Vocabulary

The same words are used on screen, in the README, here and in the code.

| Word | Meaning |
|---|---|
| **Group** | A folder of items, with a colour (*Work*, *Personal*). |
| **Item** | Something you keep coming back to, with no fixed end date (*Calculus*, *Gym*). Belongs to one group. |
| **Pomodoro** | A focus block recorded by the timer, for one item. **Finished** once it reaches its planned length; only finished ones count as Pomodoros. An **unfinished** one counts as time only. |
| **Stopwatch run** | Time recorded with the stopwatch, for one item. Counts as time only. |
| **Recorded work** | Pomodoros and stopwatch runs together (`sessions` in the code). |
| **Task** | A to-do that gets ticked off. It needs an item only if you record work on it. |
| **Plan entry** | Something you intend to do on a day, maybe at a set time. |
| **Daily goal** | A minimum you want on chosen days. |
| **Scope** | What a goal or plan is about: everything, a group, an item, or (plans only) a task. |
| **Measure** | How a goal or plan is counted: Pomodoros, time, or (task plans only) a tick. |
| **Rest day** | A day a goal doesn't apply to. It neither adds to nor breaks that goal's streak. |
| **Preset** | Timer lengths: focus, break, and an optional long break. |

## How each part works

### Recording work
- Every Pomodoro and stopwatch run belongs to **exactly one item**. That's what makes
  stats, goals and plans add up. There's no "no item" bucket: it would grow into an
  unsorted pile that nothing else could use.
- A Pomodoro stores its item, optional task and note, start and end, its pauses (as
  start/end pairs, so timelines can draw the gaps), the planned length and the focus time.
- **Overtime**, working past the end until you start the break, is added to the focus time.
  An **overtime limit** (60 minutes by default) pauses a forgotten Pomodoro.
- **Long breaks** come after a set number of finished Pomodoros; the count restarts after
  three hours without one.
- Each item remembers the preset it was last started with.
- Recorded work can be edited (item, length, note) or deleted, but never added by hand.
  Stats' history does all of it; clicking a block in the Today panel changes its item or
  note, also while it's running.
- The Today panel shows when the running Pomodoro will finish. A pause pushes that later.
- The Today panel's total, its split by group (and by item, for a group with several) and
  the timer pages' goals include the running timer, minute by minute. A Pomodoro is still
  only counted as one once it's recorded.
- Under the total are the last two days you recorded any work, to compare with. Days off
  are skipped.
- A timer that runs past the start of the next day keeps the timer pages on the day it
  started, which is the day its work belongs to. The new day begins once it ends.
- Deleting a group or item **archives** it, so recorded work keeps its name.

### Stopwatch
- For activities you want to time but not split into Pomodoros. Counts towards hours,
  never towards Pomodoros: a Pomodoro's length depends on the preset, so no conversion would
  be fair, and it would reward a forgotten stopwatch. Runs under a minute aren't saved.
- **"Still there?"** pauses it after a set number of hours (4 by default).
- **"Remind me after"** sounds a chime at a chosen time without stopping. It's prefilled
  with what's still needed for today's most specific time goal, plus 5 minutes.

### Tasks
- An **inbox**, then the four **Eisenhower** boxes (urgent and important, important, urgent,
  neither), ticked off when done. Optional due date and estimate in Pomodoros.
- **Focus** starts the timer with the task attached; the work recorded shows on the task.
  It's a split button: the main part repeats what you used last time on that task (Pomodoro
  or stopwatch), the arrow offers the other.
- **Ask once:** the first time a task without an item is focused on (or planned in
  Pomodoros or time), Redhour asks what it counts under, and saves the answer on the task.

### Daily goals
- A goal has a **scope**, a **target** and the **days** it applies on. Other days are rest
  days. A goal can also apply on **any N days a week**; its streak then counts weeks.
- **Pomodoro goals** count finished Pomodoros only. **Time goals** count all recorded time
  in their scope: stopwatch runs, Pomodoros (finished or not) and overtime.
- **Reaching a time goal** chimes, notifies (if turned on) and says so on the page, on any
  page and also in the middle of a Pomodoro, once a day. Pomodoro goals don't need it:
  finishing a Pomodoro chimes already.
- **One streak per goal**, so a missed gym day doesn't erase a study streak. Streaks show on
  the timer page and in Stats' Goals card; the year's heat map marks the days every goal was
  met.

### Planner
- A **calendar** of the week (one day at a time on phones) and a **list** layout. Each day
  shows the **plan** next to the **recorded work**, read-only, with the running timer drawn
  live.
- An entry is **timed** (a block) or **untimed** (the "No time" row), and has a **scope**
  (group, item or task) and a **measure**: N finished Pomodoros, an amount of time, or for
  tasks a **tick** (done when the task is ticked off).
- **Most specific first:** within each measure, each piece of recorded work counts towards
  the most specific matching entry first (task, then item, then group), up to its amount,
  before moving on. So "2 × Calculus" and "4 × Studies" on the same day don't count the same
  Pomodoro twice.
- **Goals fill in the plan.** A goal can add its own entry ("4 × Studies", "2h Gym") to each
  day it applies to. Deleting or moving that entry never touches the goal, which always
  counts only what you actually record. An entry you edit becomes yours. Planning something
  more specific inside the goal's scope takes its amount from the goal's entry that day:
  "4 × Studies" plus your "1 × Calculus" becomes "3 × Studies". It happens once: deleting
  the specific plan later gives nothing back, so the plan behaves like a plain list.
- **Dragging** moves and resizes blocks, moves entries between days, and turns a "No time"
  entry into a block or back.
- **Split into items:** an entry for a group can hand some of its Pomodoros to its items.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    V["Views<br>(timer, plan, tasks, stats, settings)"] --> E["Timer engine<br>+ Web Worker tick"]
    V --> C["API client"]
    E --> C
  end
  C -- "JSON over HTTP" --> H["Python server<br>(standard library)"]
  H --> R["Route table<br>one module per resource"]
  R --> D[("SQLite<br>one database per data folder")]
```

### Back end
- **Python standard library only:** `http.server`'s `ThreadingHTTPServer` (a thread per
  request), `sqlite3`, `json`. No framework and nothing to install, so the app runs on any
  machine with Python 3.14.
- **Routing** is a table of (method, URL pattern, function), with one module per kind of
  data: sessions, groups and items, tasks, plans, goals, settings. `GET /api/bootstrap`
  returns everything the page needs at start-up in one request.
- **One transaction per request.** Each API call runs inside a single SQLite transaction,
  so a call that fails part-way changes nothing. The database runs in WAL mode, so reads
  don't wait for writes.
- **Validation lives on the server.** Every field is checked before it's stored
  (`backend/checks.py`); the page is never trusted.
- **Schema upgrades in place.** On start, missing tables and columns are added. One bigger
  change, moving plans from "N Pomodoros of an item" to scopes and measures, rebuilt a table
  and converted the old plans, inside one transaction.
- **A data folder per person.** Each request first finds its data folder (a database plus
  uploaded pictures). The personal mode has one; the demo has one per visitor. Nothing else
  in the code knows the difference.

### Front end
- **Plain JavaScript modules and CSS:** no framework, no build step, no dependencies. One
  module per view, plus shared modules for the API, the timer engine and the planner.
- **The timer never counts.** It stores when it started and when it was paused, and works
  out the time from those, so a slow background tab or a reload can't make it drift. A small
  **Web Worker** wakes it twice a second, because browsers slow down timers in background
  tabs but not in workers, and the alarm has to ring on time.
- **A running timer survives a reload or a crash.** Its state lives in `localStorage`, and
  other tabs follow it through the browser's `storage` event, so two tabs never disagree.
- **Saving is safe to retry.** A finished Pomodoro goes into an outbox and is sent with an
  id made in the browser. If the connection drops, it's sent again later, and the server
  stores each id only once.
- **Themes** are about 30 named colours (CSS custom properties) in a dark and a light set,
  switched by one attribute on the page.

### The public demo
The same server, started with `--demo`, gives every visitor a private sandbox.
- **A sandbox** is a data folder of its own, found by a random 128-bit id in a cookie
  (`HttpOnly`, `SameSite=Lax`, `Secure`). It's made by the page's first request for data,
  not by loading the page, so crawlers that don't run JavaScript never make one.
- **Made-up data, dated from the visit:** a year of a junior software engineer's work,
  learning and exercise, with goals, plans and tasks. It's generated from a fixed random seed
  and dated from the visit in the visitor's own time zone, so the demo never looks old.
- **Deleted 4 days after the first visit** by a cleanup thread. The link keeps working: a
  returning visitor simply gets a fresh sandbox. **Start over** swaps it for a new one.
- **Limits against abuse:** at most 5,000 sandboxes (when full, the one unused for longest
  goes); 20 new sandboxes per address per hour (per /64 block for IPv6, and generous because
  offices and mobile networks share addresses); 5 MB per sandbox. Uploads are refused by the
  server, not just hidden in the page.

### Security
- Changes are accepted **only as JSON**, which browsers won't send to another site without
  its permission, so other websites can't make changes on a visitor's behalf.
- File paths are checked so a request can't climb out of the app's folders, and request
  bodies have size limits. An uploaded picture is recognised by its first bytes, whatever
  its name claims, and saved under a random name.
- Every response says `X-Content-Type-Options: nosniff`, and the page loads no scripts
  from anywhere else.

### Deployment
- One **Docker** image (the official slim Python image plus the code), started in personal
  or demo mode.
- The container runs as an **ordinary user** on a **read-only file system** (it can write
  only to its data folder), with every Linux capability dropped and no way to gain new
  privileges, and with a memory cap (in the demo, also caps on CPU and the number of
  processes).
- The demo sits on an **internal network** with no ports open to the internet. It's reached
  only through an outbound tunnel, and **firewall rules** stop it from reaching the host,
  the local network or any other container.
- Backups: the personal database is copied every night with SQLite's online backup API and
  checked for integrity.

### Tests
- **104 automated tests** (pytest). Each one starts the real server on a free port with a
  throwaway data folder and talks to it over HTTP, the way the page does.
- They cover the whole API, validation, the security checks above, schema upgrades, the
  sandbox limits and the demo data.
- **GitHub Actions** runs them on every push, with read-only permissions and every action
  pinned to an exact commit.
