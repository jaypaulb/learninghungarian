# Design

Visual system for magyarul.nyolc.cc (SvelteKit + Tailwind, app/). Captured
from the shipped code 2026-07-06, with the evolution direction set by
PRODUCT.md (energetic & encouraging).

## Theme

Follow the device by default, with a Light or Dark override in the footer. Scene: an adult learner at the kitchen table in the
evening or on a phone during a commute; ambient light varies, text-heavy
Hungarian content must stay maximally legible — both palettes use the same semantic tokens. The values below describe the light palette.

## Color

The values are CSS variables in `app/src/app.css` (`--color-<name>`, as red, green and blue channels
so that opacity works), mapped to Tailwind names in `app/tailwind.config.js`. Use the names, never a
palette class such as `teal-700`, in anything new. The lesson, exercise and account pages still hold
palette classes with the same values; move them over when you change them.

Strategy: **Committed** — teal carries identity through actions and progress;
warm amber/emerald signal states. Avoid pure black/white; tint neutrals.

| Role | Tailwind names | Value today |
|---|---|---|
| Action / identity: buttons, links, active states | `action`, `action-hover`, `action-tint` (hover and current background), `action-line` (border), `on-action` (text on it) | teal 700, 800, 50, 200, white |
| Focus ring | `--color-focus`, set once in `app.css` | teal 600 |
| Page surface | `surface` | stone 100 |
| Card surface | `card` | white; should move to a slightly warm off-white |
| Borders and dividers | `line` | stone 200 |
| Body text | `text`, `text-strong`, `text-muted` | slate 700, 900, 600 |
| Success / correct, completed, accepted | `success`, `success-strong`, `success-tint` | emerald 700, 800, 100 |
| Accent-warning: "check your accents", drafts, in progress | `warning-strong`, `warning-tint` | amber 800, 100 |
| Error / wrong, destructive actions | `error`, `error-tint` | red 700, 50 |
| Status badges | draft `warning-*`, provisional `info-strong` and `info-tint`, community-verified `success-*` | amber, sky 800 and 100, emerald: the honest-labelling ladder |

As classes these read `bg-action`, `text-text-muted`, `border-line`. `text-muted` is the lightest grey
allowed for text: slate 500 fails WCAG AA on the page surface.

## Typography

- **Inter**, weights 400/600/700. One variable font, served from this site (`app/src/fonts/`, in
  three files declared in `app.css`: Latin, a small one with ő, ű and the pronunciation signs, and Latin
  Extended for the rest), so no visitor's browser asks a third party for it. Until it has loaded the
  device's Arial or Roboto shows, scaled to Inter's width and height so that the page moves
  much less when Inter comes. A device with neither shows its system font unscaled.
- Hungarian diacritics rule: exercise-critical Hungarian ≥ 1rem, never
  tighten letter-spacing below normal; ő/ö and ű/ü must be distinguishable.
- Hierarchy: page title `text-2xl font-bold`, section `text-lg font-semibold`,
  body `text-sm`/`text-base`; keep ≥1.25 scale steps.

## Components

- **Exercise shell**: bordered light card per exercise (`rounded-lg border
  border-slate-100 p-4`) with `data-exercise-id`/`data-exercise-type`.
- **Feedback line**: emoji + short verdict (✔️ / 🔶 accents / ✖️) via
  `FEEDBACK` map in `#lib/engine/validate.ts` — single source of truth.
- **AudioButton**: pill with 🔉 play / 🔊 playing pulse; error chip on failure.
- **Buttons**: solid teal primary, outlined teal secondary, outlined red
  destructive; `rounded-md px-3/4 py-1/2 text-sm font-semibold`.
- **Badges**: `rounded-full px-2 py-0.5 text-xs` tinted per status.
- **Status badge**: `#lib/content/StatusBadge.svelte`, the honest-labelling ladder. New pages use it.
- **Story reader** (`#lib/read/Reader.svelte`): a word block is the Hungarian at `text-xl` with its endings in
  `text-action` semibold, over the English at 13 px. A block whose English is hidden is a button with a dotted
  line and a `?`; the English keeps its room, so nothing moves when it returns. Tap mode is plain
  paragraphs at `text-xl leading-loose` with the word popover.
- **Pictures in a story**: above the sentence they belong to, 4:3, `rounded-lg`, at most `max-w-md`; in tap mode the picture starts a paragraph.
- **Reading aloud** (`#lib/read/ReadingAloud.svelte`, bedtime stories): a full-screen `<dialog>` with one sentence at
  `text-3xl` (`md:text-5xl`), the English at 16 px under every word, never hidden, and Back, play, Close and Next at the
  bottom, 48 px tall. The picture has the top half: it fills it on an upright screen, so its sides are cut, and is shown whole on a wide one.
- **Story player** (`#lib/read/StoryPlayer.svelte`): a bar fixed to the bottom, above the phone's menu bar, with
  previous, play (solid teal) and next, the speed and the voice. The sentence that plays has `action-line` at half strength behind it
  and `aria-current`; each sentence has a small round play button. Where the clip's words are timed, the word being said has a 2 px `action` outline on `card` (`data-speaking`): no motion, nothing shifts, and the coloured endings stay readable. Under “Listen first” the words of a sentence
  keep their room but are invisible until heard. `app.css` keeps focused controls and the page's end clear of the bar.
- **Main navigation** (`app/src/routes/+layout.svelte`): each area is an English label with the
  Hungarian under it, in lighter weight and marked `lang="hu"`. The first four enabled areas are shown
  and the rest go under "More".
  - Under 768 px: a bottom bar, fixed, with those four and More, each at least 44 px tall (56 px
    today). The current area has a teal line above it. More opens `/more`, which also has the account
    and About. The header keeps only the name, the voice switch and "Sign in".
  - From 768 px: in the header, on its own row until 1024 px. More is a drop-down there, shown only
    when something is left over. It closes on Escape, on a click outside and after a choice.
- **Feature switches** (`app/src/lib/features.ts`): the list of areas and their labels. Today, Learn,
  Review and Tutor are always on; the others appear only when named in `PUBLIC_FEATURES`. The menu
  never links to an area that is off, and its address and everything under it answer 404 (`app/src/hooks.ts`). An area that is on but has no route
  yet shows a plain "not built yet" page.
- **Today cards** (`/`, signed in): one panel holding an ordered list of next steps. Each
  card is a file in `app/src/lib/server/today/cards/`; a card whose area is switched off is left out.
  The session plan above them has the page's one solid button, "Start"; without a plan, the first card gets it. Not a grid of tiles.
- **Session bar** (`#lib/session/SessionBar.svelte`): on each step of a Today session, a strip in `action-tint` that sticks
  to the bottom of the screen (above the phone's menu) with "Step 2 of 4", the step's name and "Next".
  On a story with audio it stands at the end of the page instead, because the story player has that place.
- **Without a connection** (`#lib/offline/`): "Offline" as a small `warning-tint` badge beside the name in the header; one line at the top
  of the page for "This needs a connection" and "A new version is ready". Neither is fixed, so they cover nothing.
- **Keep going** (end of a lesson): up to four white cards (Read, Look it up, Practise, Speak), one column on a phone and
  two from 640 px, each a heading, one line and its links. A kind with nothing to offer has no card.
- **In-page navigation**: back-links top-left, prev/next lesson footer chain.

## Motion

Sparing and functional: `animate-pulse` on live audio, transitions on hover
states. Respect `prefers-reduced-motion` (audit item). Ease-out only; nothing
bouncy. Progress celebration (checkpoint pass) is the one place bigger motion
is allowed.

## Layout

- Content column `max-w-3xl mx-auto`, page padding `p-4 md:p-8`
  (admin uses `max-w-4xl`).
- Mobile-first; exercises must be fully usable on a phone (tile buttons and
  inputs sized for touch, ≥44px targets).

## Voice & copy

Short, encouraging, bilingual garnish: Hungarian interjections with context
(Köszönjük!, gondolkodom…). Errors never blame; they redirect ("Not quite —
try again", "Right word — check the accents!").
