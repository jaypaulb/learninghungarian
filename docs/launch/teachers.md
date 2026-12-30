# Message to Hungarian teachers and university departments

**Draft only. Nothing has been sent.** Use it after release 7.

## Subject

A free Hungarian course with graded stories: would you look at it?

## Message

Dear colleague,

I have made a free website for learning Hungarian, from the first letters to B2, with the first lessons at C1: https://magyarul.nyolc.cc. It has no adverts.

[Jaypaul: one sentence on who you are and why you are writing to this person]

Before you look, you should know how it was made. The material was drafted with AI and checked by machine: word forms against a dictionary, and a second AI model reading it over. It is labelled "AI-drafted, provisional", and no Hungarian speaker has checked any of it yet. You will probably find mistakes.

Three things may be useful to you:

- Graded stories and dialogues (222 of them), with audio that outlines each word as it is said, and a meaning for every word.
- Printable lessons and grammar pages. The exercises print as a worksheet with the answer key on a separate page.
- A correction form on lessons, stories and grammar pages. You need a free account to send one.

The printed sheets currently say "All rights reserved. For personal study only." [Jaypaul: say whether teachers may copy them for a class]

If you have a few minutes, I would be glad to hear what is wrong, or what would make it usable for your students.

With thanks,
Jaypaul

## Claims and sources

All dated 2026-12-29.

- Free, no adverts: https://magyarul.nyolc.cc/about.
- First letters to B2, first lessons at C1: https://magyarul.nyolc.cc/about; `select count(*) from lessons where status='reviewed'` = 62 (58 A1 to B2, 4 C1), the same number as lesson links on live `/learn` (2026-12-29).
- AI-drafted, second model, label: https://magyarul.nyolc.cc/about, "How the lessons were made".
- Dictionary-form check: `docs/content-authoring.md`, "Content checks".
- No native review: `grep -rl 'status: native_verified\|status: community_verified' app/content` finds no file, and the project owner's status of 2026-12-29 says no Hungarian speaker has reviewed anything. The live coverage page `/admin/reviews` needs an admin sign-in and was not opened.
- Stories and dialogues: `select count(*) from stories where status='reviewed' and retired_at is null` = 222, of which 30 with `series='real-life'`; the same number of story links on live `/read` (2026-12-29).
- Audio: https://magyarul.nyolc.cc/about, "The voices". Meaning under each word: `app/src/routes/help/+page.svelte`, "Reading a story".
- The word being said is outlined: https://magyarul.nyolc.cc/help, "Following the words"; release 7 in `/changelog`.
- Printable lessons and grammar pages with answer key: `app/src/lib/content/Worksheet.svelte`, `app/e2e/exports.spec.ts`.
- Notice on printed sheets: `app/src/lib/content/notice.ts`.
- Correction form on lessons, stories and grammar pages: `FeedbackForm` in `app/src/routes/{learn,read,grammar}`; sign-in needed: `app/src/routes/api/feedback/+server.ts`.
- capacity: the probe against the live site on 30 December 2026 (comment on issue 186): from one address, 90 visitors at once (81 requests a second) with no failed request and a 95th percentile of 13 ms; the site's own limit was not reached.
