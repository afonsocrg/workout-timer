# Assisted work

[← Backlog](README.md)

## Idea

A third kind of work step, next to Work and Weighted work: the weight is how
much a machine or band helps (e.g. assisted pull-ups, −20 kg).

## Why

Assisted exercises progress by needing less help, which neither plain nor
weighted work can record.

## Options

**How it's stored**

| Option | Pros | Cons |
|---|---|---|
| Its own field (`assist`, in `unit`) | Clear in the data; can't be confused with a load. | One more field to carry through segments, log, validation. |
| A negative `weight` | Reuses everything weighted work has; "more is better" holds everywhere. | `-20 kg` in the data is easy to misread; the editor still needs its own kind to show it as assistance. |

## Open questions

- Own field or negative weight?
- Bands don't have a number: allow a label (light / medium / heavy) instead?
- How [records](personal-records.md) and [last time](last-set-to-failure.md)
  treat it: less assistance is better.
