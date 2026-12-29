# Accessibility audit, 29 December 2026

Second light-theme pass for #184. This extends the [first audit](accessibility-audit-2026-12-28.md). The reference was the [WCAG 2.1 quick reference](https://www.w3.org/WAI/WCAG21/quickref/), with the course’s additional 44 CSS pixel minimum for phone controls outside running text.

## Page inventory

I compared the first inventory with the route tree at 2a5b6ae4 and checked again after merging ed7c4295. Of 58 page files, 57 have reachable routes. The remaining placeholder for an unbuilt area is shadowed by concrete pages. The [accessibility spec](../app/e2e/a11y.spec.ts) exercises those 57 types and the 404 page. Signed-in and visitor views of the same route count once.

- Added since the first inventory — `/changelog`, `/exams/cultural-knowledge`, its `/[topic]` and `/[topic]/quiz`, `/data` and `/data/anki`.
- Exams — the index, cultural guide, symbols topic and quiz with translation and feedback, mock 1 through hand-in and results, and A2 ECL paper 1 with writing, all three speaking stages and results. I checked mock marking and speech, then the self-checks with both AI jobs switched off.
- Reading — the fixture story with notes, ten sentences in seven marked paragraphs, keyboard word lookup and Escape. I revisited Help, About, the curriculum, lesson suggestions and the grammar guide.

## Method

I used the local test stack with the exams switch on, sample dictionary, fresh accounts, Chromium’s fake microphone and test providers. No real recording or external AI was used. The automated gate checks for serious and critical axe violations. I also examined accessibility trees, DOM language inheritance and keyboard focus in Chrome for Testing 149 on Linux with software rendering.

At 390 and 1280 CSS pixels I sent Tab and Shift+Tab through controls and recorded the outlines and positions. I intercepted clicks during the sweep to check Enter and Space without following every link or submitting every form. Separately I let the keyboard actions run, including radio and select arrows, opening translations and samples, editing the mock transcript, checking boxes, cancelling confirmation with Escape, and handing in. I moved the browser clock past five minutes and one minute remaining. I used the same late query parameter as the hand-in redirect.

Orca 46.1 ran under Xvfb on a private D-Bus. Synthesis and braille were off. I checked the speech log and AT-SPI events. For the retest I also logged the strings Orca passed to its live-message presenter in a temporary unpacked copy. This lets us check the message even when synthesis is off.

I measured widths at 320, 390, 640 and 1280 CSS pixels. A 640 × 400 viewport at device scale 2 models a 1280 × 800 window at 200% zoom. I included labels and extended audio hit areas when measuring phone controls. For contrast I composited backgrounds, linearised sRGB and used the luminance ratio described in the first audit. I enlarged a screenshot of Inter at 14 px, the smallest Hungarian size seen. The paired strokes in `ő` and `ű` (long rounded front o and u) were distinguishable from the dots in `ö` and `ü` (their short counterparts).

## Findings by severity

### High — losing keyboard focus

- **Speaking microphone.** Starting a take removed the button and focus fell to the body in both modes. One button now keeps focus through starting and recording. It announces changes, guards against duplicate starts and returns focus to the transcript when one is ready.
- **Speaking stage and hand-in.** Advancing left focus on the body. The confirmation replaced Finish section, and Escape left it open. The next heading now receives focus. Hand-in focuses the confirm button, and Escape or Keep working restores Finish section.
- **Sticky clock.** Tabbing backwards put the microphone, letter keys and playback controls under the timer. Exam pages now reserve scroll space above a focused control.

### Medium — language, status and phone layout

- **Cultural mock.** The Hungarian title inherited English. On the result page the questions and answers also inherited English. The running paper now has one Hungarian main landmark, and the hydrated title is marked Hungarian while the paper runs. The site navigation and footer retain English. The result marks the question and both answers in Hungarian, leaving the missing-answer message and explanations in English.
- **Writing score.** The initial unscored points could change in place without an announcement. The writing row now announces its updated score politely, with a separator between the section name and points.
- **Feedback order.** Orca queued the quiz answer, explanation and sources separately, with the verdict last. The quiz now requests one atomic status update in reading order. Speaking lines also separate the speaker’s name from the transcript.
- **Phone links.** The exam plan link measured 20 px high and single-line lesson links could be 20 px high. The standalone links now have a minimum height of 44 px on phones.
- **Topic vocabulary.** With the review button next to it, a long word could extend beyond the available text column. The button now wraps to another line when necessary and the word can break within its column.

## Retest evidence

- All 63 cases in the accessibility spec passed. This includes desktop and mobile layouts, a keyboard hand-in of the cultural paper and the ECL stage, Escape and focus assertions. The speaking spec uses the fake microphone and checks that Stop keeps focus in both modes.
- The four-width sweep covered 30 states, counting the two service configurations separately. At 390 px there were 1,223 forward and 1,283 backward focus visits. At 1280 px there were 1,283 and 1,343. Counts include repeated stops. No stop lacked an outline and every intercepted activation generated a click. The remaining centre-point misses were wrapped links and two partially visible writing fields. A centre point alone cannot establish that the full outline is visible.
- No document exceeded its viewport width. Standalone phone controls met 44 px in the sample. The remaining short links were inside prose, including licence and source citations. See the [phone and desktop captures](screens/X07/).
- Across 25 computed text/background pairs the lowest ratio was 5.02:1 for action text on the page surface. The recording button uses a solid error background without an opacity pulse. With reduced motion enabled neither the quiz feedback nor Stop had an animation.
- After switching tabs, Orca’s speech log named the Hungarian paper as the page tab. Orca prepared the late warning and the five- and one-minute notices. The timer stayed outside the live region and the speech output did not repeat the seconds. Both speaking modes retained focus during recording, announced the next stage heading and restored Finish section on Escape. The word popover returned focus to the selected word.

- After the announcement changes, the log put the verdict before the right answer and explanation. Orca still presented separate messages, repeating the source links after their combined text. It reported the speaker, mock transcript, expanded self-check, and writing estimate of 15 out of 25.

## Needs a new issue

Orca can repeat the quiz citations. The links remain usable. Check whether moving the citations outside the live region improves this without losing context.

The first audit’s limitation on language metadata still applies to mixed-language strings, including individual Hungarian examples embedded in English quiz explanations. A whole-field language tag cannot identify those fragments.

## Not tested

No VoiceOver, Safari, physical phone, hardware microphone, live AI, real pronunciation or dark theme. I did not repeat the first pass’s unchanged lesson, review, drill, signup and dictionary flows with Orca. I did not exercise every paper, external link, download or print dialog. The measurements sample visible states and cannot establish conformance for every combination of content and browser.
