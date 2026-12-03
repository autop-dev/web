# Mobile Jobs filter density

Date: 2026-10-17

Disposition: confirmed. The expanded filter/status region placed the first
available job link below the initial viewport in the non-error loaded fixture,
so Jobs uses a native filter disclosure at phone layout widths. Desktop keeps
the controls expanded. Active-filter count and values, plus **Clear all**, stay
outside the disclosure.

## Reproduction

The deterministic `MockApi` fixture was opened at
`/jobs?project=p-alpha&state=active&kind=implement`. It contains the fictional
Alpha project and available `implement` jobs. The named
`ux052_us13_s1` Playwright scenario opens the disclosure to reproduce the
pre-change always-expanded layout before measuring the first available job
link.

| Mode | CSS viewport | Device scale | First available job link | Threshold met |
| --- | --- | --- | --- | --- |
| Phone | 390×844 | 1 | `y = 964px` | Yes (`964 > 844`) |
| 1280×900 at 200% zoom | 640×450 | 2 | `y = 740px` | Yes (`740 > 450`) |

The scenario attaches full-page captures and a structured measurement for both
modes. It then reloads the same active-filter URL with deterministic Projects
and Jobs source errors and captures that recovery state. Those errors remain
visible below the filter summary; their additional height was inspected but
was not used to confirm the threshold. Generated captures remain ignored and
are not committed.

## Conditional outcome

At phone layout widths the native `<details>` control starts closed. Keyboard
activation exposes the three existing labelled native selects, whose URL-backed
values survive closing and reopening. The active count/value summary and Clear
action remain visible while closed, and the compact state puts the first
available result within the initial 390×844 viewport without horizontal page
overflow. At desktop widths the disclosure summary is absent and the controls
remain expanded.
