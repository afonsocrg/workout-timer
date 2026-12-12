# Workout Timer

A small, installable interval timer for workouts. Plain HTML, CSS and JavaScript — no framework, no build step.

## Features

- **Home**: stats from the log — your streak (🔥 days in a row with a workout, and the streak allowing 1 day off), and the last 7 days, last 30 days and since your first workout, each with a ring for the % of days with a workout, plus workouts and time — then a row of your workouts (tap one to preview it, with a Start button, or tap its ▶ to start right away), then an activity heatmap: a column per week back to your first workout (tap a day to open it in the log)
- **Workouts** tab: create, edit, reorder, duplicate (⋯ menu) and delete workouts
- **Log** tab: every completed workout, newest first, under a heading per year, one row each (date, name, duration) — tap one to see the run step by step: when each step started, time taken, reps done, skips and pauses. **Edit** corrects names, reps and weights (times were measured and stay as they are); **Delete**, at the bottom, removes it (tap twice)
- **Log by hand** (+ on Log): a run (time, distance, pace), a surf, or a workout done without the timer. A workout can start from a plan (also "Log without timer" on its preview): its sets are listed with the plan's reps, time and weight, ready to adjust before saving. The duration is optional ("Don't know")
- **Import / export** a workout (⋯ menu, and the import button on Workouts) or the whole log (⋯ on Log) as a JSON file; imported log entries are merged in
- **Workouts are a list of items**, each one of:
  - **Work** / **Rest**: a single timed step. A Work step can count **reps** instead (switch Time → Reps in its picker): the run shows the rep count and waits for you to tap **Done**. The first value on the reps wheel is **Failure**: as many reps as you can, and on **Done** the app asks how many you did (kept in the log) before moving on.
  - **Weighted work**: a Work step with a weight (kg or lb, typed in, decimals like 7.5 allowed), shown left of its time or reps. Tap a step's icon to change its kind (Work, Weighted work, Rest) Its expected time only feeds the workout's estimated length
  - **Intervals**: a list of named work/rest steps repeated for N rounds, with optional rest between rounds — covers 5 × 30s, Tabata, EMOM and circuits (Squats → Rest → Push-ups …)

  Drag the handle to reorder items, or steps inside intervals. Edits save as you make them.
- **iOS-style scroll wheels** for picking times and round counts
- **Sounds**: a soft chime on each of the last 3 seconds of every interval, a brighter chime on each change, and a finish chime at the end
- Time remaining and expected finish time while running
- **Keeps the screen awake** during a workout (Screen Wake Lock API)
- **Works offline** and installs to the home screen (PWA)

Workouts are stored in the browser's `localStorage`, on the device.

## Docs

- [Data model](docs/data-model.md): how workout plans and history are stored, with examples
- [Decision log](docs/decisions.md): why things are the way they are
- [Backlog](docs/backlog/README.md): ideas to spec before building, one file each

## Run locally

```sh
python3 -m http.server 8737
```

Then open <http://localhost:8737>. Installing and keeping the screen awake need HTTPS (or `localhost`).

## Deploy (Cloudflare Pages)

Connect this repository and use:

| Setting | Value |
|---|---|
| Framework preset | None |
| Build command | *(empty)* |
| Build output directory | `/` |
