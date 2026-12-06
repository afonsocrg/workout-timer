# Post-workout effort feedback

[← Backlog](README.md)

## Idea

When a workout finishes, ask for a quick rating of how hard it felt, and keep
it with that run in the log.

## Why

Track how hard sessions felt over time, not just that they happened.

## Options

**Scale**

| Option | Pros | Cons |
|---|---|---|
| RPE 1–10 | Standard in training; fine-grained. | Ten values is more than a tap; the difference between 6 and 7 is fuzzy. |
| 1–5 | Quick, fits one row of buttons. | Coarser; not a known standard. |
| Labels (easy / ok / hard / max) | Fastest, no thinking needed. | Hardest to chart or average. |

**When it's asked**

| Option | Pros | Cons |
|---|---|---|
| Required on the done screen | Every run has it. | An extra step every time; easy to tap anything to get past it. |
| Skippable on the done screen | Quick when wanted. | Gaps in the data. |
| Also editable later from the log entry | Fix mistakes, rate after cooling down. | One more control on the log entry screen. |

## Open questions

- Which scale?
- Required, skippable, or editable later from the Log?
- Effort only, or also a short free-text note?
- Where it shows: log entries, the Home calendar (e.g. colour by effort)?
- Data model: a new optional field on log entries. Optional fields have been
  added without a schema bump so far (see the [decision log](../decisions.md));
  check that still holds.
