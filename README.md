<p align="center">
  <img src="docs/banner.png" alt="Redhour" width="420">
</p>

<p align="center"><strong>A Pomodoro timer and time tracker that shows where your focus goes.</strong></p>

<p align="center">
  <a href="https://github.com/Ovwrtg/redhour/actions/workflows/tests.yml"><img src="https://github.com/Ovwrtg/redhour/actions/workflows/tests.yml/badge.svg" alt="Tests"></a>
  <a href="https://github.com/Ovwrtg/redhour/releases"><img src="https://img.shields.io/github/v/release/Ovwrtg/redhour" alt="Release"></a>
  <img src="https://img.shields.io/badge/python-3.14-3776ab?logo=python&logoColor=white" alt="Python 3.14">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-all_rights_reserved-blue" alt="Licence: all rights reserved"></a>
</p>

<p align="center">
  <a href="https://redhour.ovwrtg.com"><strong>Live demo</strong></a> ·
  <a href="#features">Features</a> ·
  <a href="#screenshots">Screenshots</a> ·
  <a href="#how-its-built">How it's built</a>
</p>

Redhour times your work in Pomodoros, or with a stopwatch, and turns it into a clear picture
of where your time goes: a timeline of today, daily goals with streaks, a week planner that
puts what you planned next to what you actually did, a to-do list sorted by urgency and
importance, and statistics.

**[Try the live demo](https://redhour.ovwrtg.com).** No sign-up: you get your own private
copy, filled with a year of made-up work, that nobody else sees. Change anything you like;
it resets after 4 days.

![The timer, with today's timeline beside it](docs/screenshots/timer.jpg)

## Features

- **Pomodoro timer and stopwatch.** Presets such as 25/5 or 50/10 with a long break.
  Overtime is added to the Pomodoro instead of lost, pauses are recorded, and breaks can
  start on their own. The timer keeps time from saved timestamps, so a background tab or a
  reload never makes it drift.
- **Today panel.** The day's hours so far, live and by group, next to your last two days,
  above a timeline of today's Pomodoros and stopwatch runs beside the timer, in
  their group's colours, the running one filling in live with the time it will finish. Click one
  to change its item or note.
- **Daily goals.** A number of finished Pomodoros or hours, for everything, a group or one
  item, on chosen weekdays or any N days a week. Each goal has its own streak.
- **Planner.** A week in the style of Google Calendar: drag to create, move and resize plans
  for a group, an item or a task. Each day shows the plan next to what you actually did.
- **Tasks.** An inbox and an Eisenhower matrix (do first, schedule, fit in, maybe later),
  with due dates, estimates, and a Focus button that starts a Pomodoro on the task.
- **Stats.** A year-long heat map, focus time by day, hour and weekday, a breakdown by group
  and item, and a history you can correct.
- **Make it yours.** Gradients, photos or your own pictures behind the timer, a light or dark
  theme, and a choice of tab icons.

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/plan-calendar.png" alt="The planner's calendar"></td>
    <td width="50%"><img src="docs/screenshots/plan-list.png" alt="The planner as a list"></td>
  </tr>
  <tr>
    <td>The planner: a week of goals and plans, with what was recorded beside them.</td>
    <td>The same week as a list, with each plan's progress.</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/tasks.png" alt="Tasks"></td>
    <td><img src="docs/screenshots/stats.png" alt="Stats"></td>
  </tr>
  <tr>
    <td>Tasks: an inbox, then four boxes by urgency and importance.</td>
    <td>Stats: totals, goals and streaks, and a year at a glance.</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/stats-charts.png" alt="Charts"></td>
    <td><img src="docs/screenshots/settings-background.jpg" alt="Background settings"></td>
  </tr>
  <tr>
    <td>Focus time over a month, by time of day and by weekday.</td>
    <td>Backgrounds, each photo credited to its author.</td>
  </tr>
</table>

## How it's built

- **Back end:** a Python web server that uses only the standard library (no framework), a
  small JSON API, and SQLite, with one database per person.
- **Front end:** plain JavaScript modules and CSS: no framework, no build step, no
  dependencies. The timer ticks in a Web Worker so it stays on time in a background tab.
- **Tests:** over 100 automated tests (pytest) start the real server with a throwaway data
  folder and check the whole API over HTTP, including validation and security checks. They
  run on GitHub Actions after every push.
- **The public demo:** each visitor gets a private sandbox, found by a random session cookie
  (HttpOnly, Secure). Its made-up data is dated from the visit, in the visitor's own time
  zone, and it's deleted after 4 days. Limits on the number of sandboxes, their size and how
  many one address can create per hour keep it from being abused.
- **Deployment:** a Docker container that runs as an ordinary user on a read-only file
  system, with no extra privileges, capped memory and CPU, and a network of its own walled
  off by firewall rules.

**What Redhour tracks.** A group holds items. Every Pomodoro and stopwatch run belongs to an
item, and a task can belong to one too.

<p align="center">
  <img src="docs/data-model.svg" alt="A group holds items; Pomodoros and stopwatch runs belong to an item; a task can belong to an item and be worked on in Pomodoros or stopwatch runs." width="640">
</p>

More detail, from the rules behind each feature to the architecture, is in
[DESIGN.md](DESIGN.md).

## Licence

© 2026 ovwrtg. All rights reserved. This code is published so it can be read. You may not
copy, modify, distribute or host it, in whole or in part, without written permission. See
[LICENSE](LICENSE).

## Credits

- The background photos come from Wikimedia Commons and are public domain, CC0 or CC BY. The
  title, author and licence of each one are in
  [`static/backgrounds/credits.json`](static/backgrounds/credits.json), and the app shows
  them under the background preview in Settings.
- Pomodoro® is a registered trademark of Francesco Cirillo. Redhour is not affiliated with
  him.
