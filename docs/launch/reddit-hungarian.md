# Post for r/hungarian

**Draft only. Nothing has been posted.** Use it after release 7.

## Rules that matter

From https://www.reddit.com/r/hungarian/about/rules/, read on 2026-12-29:

> Ads are permitted only once a week (free or paid). Paid products/services must be clearly stated. Posts are limited to a maximum of 7 links, and include a brief description for each.

> Note: It is perfectly fine to be a Redditor with a website or product, but it's not okay to be a website or product with a Reddit account.

> All posts must be related to the Hungarian *language*

No rule there about AI-written text on that date. Posts on the front page show some members want nothing to do with AI, so expect that and answer it plainly. Rewriting this in your own words would be better. Post it from an account that does more than advertise, at most once a week, and check the rules again on the day.

## Title

Free Hungarian course, A1 to B2. It was drafted with AI and needs Hungarians to check it

## Post

[Jaypaul: one sentence on why you built this]

It's a website: https://magyarul.nyolc.cc. It is free and has no adverts.

What's in it:

- 62 lessons: 58 from A1 to B2, and the first 4 at C1
- 222 graded stories and everyday dialogues with audio in two voices. While one plays, the word being said has an outline round it. Tap a word to see what it means
- A dictionary with tables of word forms, short drills and a grammar guide
- A track for the citizenship exam: nine topics with word lists and quizzes, ten easy stories and ten practice conversations for the oral part
- Mock papers for the cultural knowledge exam, the citizenship exam and in the ECL format. They are my own papers, not official ones
- A light and a dark theme

Before you use it: the course was drafted with AI and checked by machine (word forms against a dictionary, and a second model reading it over). The pages are labelled "AI-drafted, provisional", and no Hungarian speaker has checked any of it yet. The voices are synthetic. So there will be mistakes, and I want to hear about them.

Lessons, stories and the dictionary work without an account. A few parts need a free one, including the AI conversation and writing feedback, which send what you write to an AI company (speaking recordings go to a speech service).

If you speak Hungarian and have ten minutes to check some sentences, say so in a comment or send me a message.

## Claims and sources

All dated 2026-12-29.

- Rules quoted above: https://www.reddit.com/r/hungarian/about/rules/.
- Some members avoid AI: a post on https://www.reddit.com/r/hungarian/ asking people not to recommend "anything AI".
- Free, no adverts: https://magyarul.nyolc.cc/about.
- Lessons: `select count(*) from lessons where status='reviewed'` = 62, the same number as lesson links on live `/learn` (2026-12-29). 58 are A1 to B2; 4 are C1 (module `c1-written-hungarian`, on how written Hungarian is built).
- Stories and dialogues: `select count(*) from stories where status='reviewed' and retired_at is null` = 222, of which 30 with `series='real-life'`; the same number of story links on live `/read` (2026-12-29).
- Two voices, synthetic: https://magyarul.nyolc.cc/about, "The voices".
- Tap a word: changelog release 2; `app/src/routes/help/+page.svelte`, "Reading a story".
- The word being said is outlined: https://magyarul.nyolc.cc/help, "Following the words"; release 7 in `/changelog`.
- Citizenship exam track (nine topics with word lists and quizzes, ten easy stories, five mock exams, ten practice conversations for the oral part): https://magyarul.nyolc.cc/exams/citizenship; release 7 in `/changelog`.
- Light and dark theme: https://magyarul.nyolc.cc/help, "Light and dark themes".
- Dictionary with form tables, drills, grammar guide: live `/dictionary`, `/practice`, `/grammar`.
- Mock papers, our own: `select count(*) from exams where status='reviewed' and (id like 'cultural-mock-%' or id like 'ecl-%' or id like 'citizenship-mock-%')` = 19 (5 cultural knowledge, 9 ECL format, 5 citizenship; the two how-it-works samples are not counted), as on live `/exams` (2026-12-29); `docs/exams/claims.md`.
- AI-drafted, second model, label: https://magyarul.nyolc.cc/about, "How the lessons were made".
- Dictionary-form check: `docs/content-authoring.md`, "Content checks".
- No native review: `grep -rl 'status: native_verified\|status: community_verified' app/content` finds no file, and the project owner's status of 2026-12-29 says no Hungarian speaker has reviewed anything. The live coverage page `/admin/reviews` needs an admin sign-in and was not opened.
- What needs an account, what is sent where: https://magyarul.nyolc.cc/about; sign-in redirects in `app/src/routes/`.
- Checking sentences takes an account that the owner switches to reviewer: `app/src/routes/admin/reviewers/+page.server.ts`.
- capacity: the probe against the live site on 30 December 2026 (comment on issue 186): from one address, 90 visitors at once (81 requests a second) with no failed request and a 95th percentile of 13 ms; the site's own limit was not reached.
