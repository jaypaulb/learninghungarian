# r/languagelearning: do not post a standalone announcement

**Draft only. Nothing has been posted and no moderator has been written to.**

## What the rules forbid

Read on 2026-12-29.

From the [community rules](https://www.reddit.com/r/languagelearning/about/rules/):

> Users may not post self-owned content (apps, videos, blogs, etc) without permission.

> **Do not post disallowed content** These include: posts focused on one language, [...] and AI language learning tools or chatbots.

> **No AI** Do not use AI to compose your posts. You can use it to check your writing but your words must be your own.

From the [rules for promotion](https://www.reddit.com/r/languagelearning/wiki/rules_for_promotion/):

> ALL self-promotion outside of the monthly stickied thread is allowed only by permission.

> Do not write with AI, we can see it a mile away and it will result in rejection.

> If your product only serves a very specific niche, works for a very limited set of languages, was vibe coded in a relatively short amount of time (i.e. it took you less than 6 months to develop), you are likely falling short on this criterion. Please just use the stickied thread.

The course covers one language, has an AI tutor and AI conversation, and was built recently. A post of its own, or a request for one, is very unlikely to be allowed, and the text could not come from this file anyway.

## What is allowed instead

One comment in the monthly stickied thread "Share Your Resources", written by you. The rules page says it reappears on the 4th of each month and stays about two weeks.

Its conditions: no services; not the same thing again within six months; say that you made it; do not post it elsewhere in the community without permission. The moderators may still judge the AI features to be disallowed content.

Do not ask anyone to upvote it.

## Facts to write it from (your words, not these)

- https://magyarul.nyolc.cc
- I made it
- Free, no adverts, Hungarian only, A1 to B2, with the first lessons at C1
- 62 lessons, 222 stories and dialogues with audio; the word being said is outlined
- A citizenship exam track with mock exams of my own
- Drafted with AI and checked by machine; not yet confirmed by any native speaker; labelled that way on the pages
- AI conversation and writing feedback need an account and send your text to an AI company
- [Jaypaul: who you think it is for, in your own words]

## Claims and sources

All dated 2026-12-29.

- Rules quoted above: the two linked pages.
- Thread timing and conditions: the rules for promotion page.
- The course has an AI tutor and AI conversation: https://magyarul.nyolc.cc/about; release 4 in `/changelog`.
- Built recently: the first release in https://magyarul.nyolc.cc/changelog is dated 28 December 2026. The repository's older site predates it.
- Free, no adverts: https://magyarul.nyolc.cc/about.
- Lessons: `select count(*) from lessons where status='reviewed'` = 62, the same number as lesson links on live `/learn` (2026-12-29). 58 are A1 to B2; 4 are C1 (module `c1-written-hungarian`, on how written Hungarian is built).
- Stories and dialogues: `select count(*) from stories where status='reviewed' and retired_at is null` = 222, of which 30 with `series='real-life'`; the same number of story links on live `/read` (2026-12-29).
- The word being said is outlined: https://magyarul.nyolc.cc/help, "Following the words"; release 7 in `/changelog`.
- Citizenship exam track (nine topics with word lists and quizzes, ten easy stories, five mock exams, ten practice conversations for the oral part): https://magyarul.nyolc.cc/exams/citizenship; release 7 in `/changelog`.
- Citizenship mock exams are our own, not official: https://magyarul.nyolc.cc/exams.
- AI-drafted, machine-checked, labelled: https://magyarul.nyolc.cc/about; `docs/content-authoring.md`.
- No native review: `grep -rl 'status: native_verified\|status: community_verified' app/content` finds no file, and the project owner's status of 2026-12-29 says no Hungarian speaker has reviewed anything. The live coverage page `/admin/reviews` needs an admin sign-in and was not opened.
- What AI features send: https://magyarul.nyolc.cc/about.
- capacity: the probe against the live site on 30 December 2026 (comment on issue 186): from one address, 90 visitors at once (81 requests a second) with no failed request and a 95th percentile of 13 ms; the site's own limit was not reached.
