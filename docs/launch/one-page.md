# Magyarul on one page

**Draft only. Nothing has been sent or published.** Use it after release 7.

## The page (200 words)

**Magyarul** is a free Hungarian course, from the alphabet to B2: https://magyarul.nyolc.cc. It has no adverts. Lessons, stories and the dictionary open without an account. An account needs an email address and a password.

The course was drafted with AI and checked by machine. No Hungarian speaker has checked it yet, and the pages say "AI-drafted, provisional". If you speak Hungarian, you can help fix that.

A lesson explains one topic, then checks your answers. Signed in, you can save words for review. The code is public; the lessons and audio are all rights reserved.

Five facts:

1. 62 lessons, A1 to B2 and the first at C1, with checked exercises and review.
2. 222 stories and dialogues with two synthetic voices; each spoken word is outlined. Tap a word for its meaning.
3. A dictionary of 40,161 words, with tables of their forms.
4. 88 drills and 81 grammar pages for one point at a time.
5. 19 mock exam papers: cultural knowledge, citizenship and ECL format. They are our own, not official.

AI conversation and writing feedback are there too. What you type goes to an AI company, and speaking recordings go to a speech service.

![Today](screens/today-1280.png)
![A story, with a word tapped](screens/story-390.png)
![A dictionary entry](screens/dictionary-1280.png)
![A lesson exercise](screens/lesson-390.png)
![A mock exam](screens/mock-exam-1280.png)

## Claims and sources

All dated 2026-12-29.

- Free, no adverts: https://magyarul.nyolc.cc/about.
- Alphabet to B2: https://magyarul.nyolc.cc/about.
- Lessons, stories and dictionary open without an account: no sign-in redirect in `app/src/routes/{learn,read,dictionary}`.
- Email and password: https://magyarul.nyolc.cc/about, "What we store".
- Drafted with AI, checked by machine, labelled: https://magyarul.nyolc.cc/about; `docs/content-authoring.md`, "Content checks".
- No native review: `grep -rl 'status: native_verified\|status: community_verified' app/content` finds no file, and the project owner's status of 2026-12-29 says no Hungarian speaker has reviewed anything. The live coverage page `/admin/reviews` needs an admin sign-in and was not opened.
- Lessons: `select count(*) from lessons where status='reviewed'` = 62, the same number as lesson links on live `/learn` (2026-12-29). 58 are A1 to B2; 4 are C1 (module `c1-written-hungarian`, on how written Hungarian is built).
- Stories and dialogues: `select count(*) from stories where status='reviewed' and retired_at is null` = 222, of which 30 with `series='real-life'`; the same number of story links on live `/read` (2026-12-29).
- Dictionary words: `select count(*) from dict_entries where retired_at is null and form_of is null` = 40,161 (word and part of speech; read from the live database on 2026-12-29).
- Drills: `select count(*) from drills where status='reviewed' and retired_at is null` = 88, as on live `/practice`.
- Grammar pages: `select count(*) from grammar_topics where status='reviewed' and not retired` = 81, as on live `/grammar`.
- Mock papers: `select count(*) from exams where status='reviewed' and (id like 'cultural-mock-%' or id like 'ecl-%' or id like 'citizenship-mock-%')` = 19 (5 cultural knowledge, 9 ECL format, 5 citizenship; the two how-it-works samples are not counted), as on live `/exams` (2026-12-29).
- Checked exercises and review: https://magyarul.nyolc.cc/help.
- Two synthetic voices: https://magyarul.nyolc.cc/about, "The voices". Tap a word: `/help`, "Reading a story".
- The word being said is outlined: https://magyarul.nyolc.cc/help, "Following the words"; release 7 in `/changelog`.
- Form tables: the dictionary screenshot.
- Mock papers are our own: `docs/exams/claims.md`.
- What AI features send: https://magyarul.nyolc.cc/about.
- Screenshots: taken from this branch's test stack, not from the live site, by `app/e2e/launch-screens.spec.ts`.
- A lesson explains a topic and checks answers: https://magyarul.nyolc.cc/help, "Learn".
- Saving words for review needs an account: https://magyarul.nyolc.cc/changelog, release 1.
- Code public under MIT, content and audio reserved: `LICENSE`, `CONTENT-LICENSE.md`; the repository's visibility is public (`gh repo view`).
- capacity: the probe against the live site on 30 December 2026 (comment on issue 186): from one address, 90 visitors at once (81 requests a second) with no failed request and a 95th percentile of 13 ms; the site's own limit was not reached.
