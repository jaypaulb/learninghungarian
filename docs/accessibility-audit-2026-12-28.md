# Accessibility audit, 28 December 2026

First light-theme pass for #184. I used the [WCAG 2.1 quick reference](https://www.w3.org/WAI/WCAG21/quickref/) and the course's 44 CSS pixel target for phone controls. This is a sample of each page type, not a conformance claim for all content.

## Page inventory

I walked the SvelteKit routes at d6518a15 and checked the two extra routes present after merging fea50795. The merge of 8a70dbe4 added the exam guide and plan. I checked both and revisited the account and upgraded review pages after merging through e9b15a44 on 29 December. The automated examples are in [a11y.spec.ts](../app/e2e/a11y.spec.ts). A successful response and final address guard against testing the login page by mistake.

- Public and navigation — `/` as a visitor and a learner, `/about`, `/credits`, `/help`, `/more`, `/offline`, and the 404 page.
- Identity — `/signup`, `/login`, `/login/recovery`, `/forgot`, `/account`, and `/account/password` after redeeming a new recovery code.
- Course — `/learn`, `/learn/[lessonId]` (fixture and alphabet), `/assess/[assessmentId]`, `/placement`, `/can-do`, `/session`, `/progress`, `/review` with a due card, and `/tutor`.
- Reference and practice — `/dictionary`, `/dictionary/[lemma]`, `/conjugate`, `/grammar`, `/grammar/[slug]`, `/practice`, `/practice/[drillId]`, `/speak`, and `/speak/[id]`.
- Reading — `/read`, `/read/paste`, `/read/[storyId]` and its `/dictation` and `/shadow` pages.
- Writing — `/write`, `/write/[promptId]`, and its `/[submissionId]` result with a correction expanded.
- Exams — `/exams`, `/exams/about/[page]`, `/exams/plan`, `/exams/[examId]`, its `/run` page and `/results/[attemptId]` after handing in both sample sections.
- Staff — `/admin/ai`, `/admin/feedback`, `/admin/resets`, `/admin/reviewers`, `/admin/reviews`, `/admin/stats`, and `/review-queue`.
- The generic `[area=unbuilt]` placeholder has no reachable example. Every destination in the feature list has its own page. Server endpoints do not render pages.

## Method

I used the local test stack with sample dictionary, drafts, mock services, fake microphone, and fresh local accounts. The regular Playwright axe helper fails on serious or critical findings. I also inspected ARIA snapshots, computed styles, and focus events in headless Chrome for Testing, using software rendering.

At 390 and 1280 CSS pixels I sent Tab through the controls and Shift+Tab back from the end. I recorded the target, outline and location. The sweep observed Enter on links and Enter and Space on buttons and disclosures, cancelling the resulting clicks before navigation or side effects. I separately let actions run on the flows below, including arrow selection, Space to switch modes, and Escape from the word popover and exam confirmation. This did not submit every form, change staff records or follow external links.

Orca 46.1 ran in a private D-Bus and Xvfb session. I inspected its speech output log with synthesis and braille disabled. The browser and session were muted. I did not listen to pronunciation. I used signup, the seven fixture exercise types plus listening and speaking in the alphabet lesson, a seeded review (including a sentence gap, typed and multiple-choice audio, set-aside retry and the daily limit), both story modes with playback, dictionary search and the word table, a ten-item drill, the timed sample exam and a marked writing task. I advanced the browser clock across the one-minute boundary. Both exam components use a timer with a separate status message at five minutes and one minute. Seconds stay outside the live region.

I checked the document width at 320, 390, 640 and 1280 CSS pixels. The 640 × 400 viewport at device scale 2 models the layout of a 1280 × 800 window at 200% zoom. I inspected the smallest Hungarian glyphs enlarged without smoothing. I measured controls at phone width, counting associated labels and the extended hit areas of compact audio buttons. Words inside running text are exempt.

## Findings by severity

### High — focus or feedback lost during a task

- Lesson answers — Orca named the answer fields but missed newly inserted verdicts. The shared verdict region now exists before checking. Revealed answers have polite announcements and language tags. The assessment result and tutor conversation also have persistent announcement containers.
- Lesson flashcard and review — after grading, focus went to the document body. It now moves to the saved message, next card or completion message. The review card separates the Hungarian front from the English meaning. For gap and audio answers the verdict and answer now share an atomic status region. The accessibility tree showed the two languages running together on a correct answer. The lesson and review verdicts now preserve a space between them.
- Sentence building — removing the focused tile, especially the last one, could leave focus on the body. The next available tile or Check takes focus if the focused node disappears.
- Speaking exercise — Record disappeared while requesting the microphone and Stop disappeared during upload. One button now keeps focus through those changes and prevents duplicate starts.
- Drill — pressing Next removed the focused button. The new question number now receives focus before the next answer field. The score heading still receives focus at the end.
- Exam — Finish section removed itself and Escape left the confirmation open. The confirmation now receives focus and Escape or cancellation returns focus to Finish section.
- Correction form — the trigger disappeared on opening. The textarea now receives focus, Escape and Cancel restore the trigger, and the sent message takes focus on success.

### Medium — reflow, touch, contrast and focus visibility

- At 320 px, Tutor reached 327 px, staff review coverage 365 px and feedback 363 px. The message field can shrink, the wide table scrolls within a named keyboard-focusable region, and long feedback identifiers wrap. The optional staff note now has an explicit accessible name.
- The voice and player groups clipped outer focus rings. Removing the clipping keeps the outline visible.
- Header voice buttons measured 32 px high, exercise choices 30 px, letter keys 36 px wide and several links just one line high. The phone rules now give controls a 44 px minimum. Compact audio keeps its enlarged hit area. The first version applied the minimum to links in sentences too, making lines taller. The revised rule leaves those links inline and sizes standalone links separately. The [390 px comparisons](screens/X07/) use be8be928 as the baseline.
- On the playing audio button the original action text on the action-line background fell below 4.5:1. Switching to action-hover on that same background raised contrast from 4.34:1 to 6.02:1. The old opacity pulse could dim the text further. The remaining colour transition runs only when motion is allowed. No colour variable changed.
- The two dots and double acute were hard to separate in the 12 px navigation subtitles. These now use 14 px. The relevant pairs are `ő` and `ö` (long and short rounded front o), and `ű` and `ü` (long and short rounded front u).

## Retest evidence

- The expanded spec passed 53 tests. The original browser sweep covered 53 page states at four widths. The 1,865 phone and 2,028 desktop focus visits included repeated controls. The two additional exam pages had another 92 focus visits and no document overflow at any of the four widths. Every recorded stop had an outline and each intercepted activation produced a click. A rectangle-centre check also flagged five wrapped links and a partially visible writing textarea. A wrapped link's centre can be in whitespace, so this check does not establish that the full outline is visible.
- Tab order followed the DOM. The header's More menu, word lookup and reading-aloud dialog also have dedicated keyboard tests. The word lookup returned to its trigger, the exam confirmation closed on Escape, and Next in the drill moved to the new question number. The new tests cover the tile, review, feedback and exam transitions.
- I inspected Orca's AT-SPI events as well as its generated speech text. Orca processed live-region events for inserted feedback and the one-minute status change. The speech log did not repeat the seconds. With synthesis disabled, I could not verify the spoken words of every live message or whether another utterance interrupted one.
- I resolved inherited CSS colours and backgrounds in the browser, composited translucent backgrounds over their ancestors, converted sRGB channels to linear values and calculated relative luminance with weights 0.2126, 0.7152 and 0.0722. The ratio is (lighter + 0.05) / (darker + 0.05). Across 31 observed text pairs the minimum was 5.02:1 for action on surface. Muted text on surface was 6.95:1. On the status tints, warning, information and success text reached 6.37, 6.59 and 6.78 respectively. The sweep sampled visible text nodes, not every possible combination of dynamic content, opacity and interaction state.
- The retest found no undersized controls at 390 px once label and pseudo-element hit areas were included. The wider targets pushed Credits to 336 px on a 320 px screen. Its table now permits breaks within long names. Regression checks cover Credits and the three original overflow cases. I checked reduced motion in the browser for the verdict animation and inspected the CSS for recording pulses and celebrations, plus the story player's reduced-motion scroll branch.

## Limits

The screen reader run used Linux only. No VoiceOver, Safari, physical phone, real microphone, external AI or dark theme was tested. The audit did not exercise every state of every control. Some mixed-language lesson and exam prompts lack language metadata in the rendered payload. The importer discards authoring marks for those fields. Preserving them across import and existing content needs a separate change. Inferring language from accented characters would mislabel English prose and Hungarian words without accents.
