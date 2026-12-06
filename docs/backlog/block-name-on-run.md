# Show the Intervals block's name on the run screen

[← Backlog](README.md)

## Idea

When the step being run comes from an Intervals block, show the block's
name above the step's name, smaller. E.g. a small "CIRCUIT" over
"PUSH-UPS".

## Why

In a workout with several blocks, it says which block you're in, not just
which exercise.

## Background

This partly reverses a decision: on 2026-11-15 ("One label per interval" in
the [decision log](../decisions.md)) the run screen went from showing block
and step names together to a single label, because both was noisy. Doing
this means recording why it's worth it now (e.g. the block name as a small,
quiet line is less noisy than two equal labels) and updating that entry.

Today the label is the step's name, else the block's name, else Work / Rest.
So a step with no name already shows the block's name.

## Options

**When to show it**

| Option | Pros | Cons |
|---|---|---|
| Always, for any step in a block | Predictable; same layout every step. | Repeats the label when the step has no name ("CIRCUIT" over "CIRCUIT"). |
| Only when it adds something: the block has a real name (not "Interval 3") and the step has its own | No repetition, no noise from generic names. | The line comes and goes, so the label moves between steps. |
| Also on rests inside a block (and rests between rounds) | Says which block the rest belongs to. | More text on rest screens, which are meant to be calm. |

**Layout**

| Option | Pros | Cons |
|---|---|---|
| Reserve the line's space even when empty | The step name and big number never move. | Less room for the big number, especially in landscape. |
| Only take space when shown | Uses the room when there's nothing to show. | Things shift up and down between steps. |

## Open questions

- When to show it (always, only when it adds something, also on rests)?
- Reserve the space or not? Check portrait and landscape, small phone
  (375×667 / 667×375), as CLAUDE.md asks.
- Combine it with the round within the block ("CIRCUIT · 2/3"), given the
  big round counter in the corner counts work steps across the whole workout?
- Is the "Next: …" line worth the same treatment?
