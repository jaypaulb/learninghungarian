# Show HN: notes to write from

**Draft only. Nothing has been posted.** Use it after release 7.

## Read this first: Hacker News forbids generated text

Read on 2026-12-29.

From the [guidelines](https://news.ycombinator.com/newsguidelines.html):

> Please don't put generated text in HN posts. Write your text yourself

> Don't post generated text or AI-edited text. HN is for conversation between humans.

So there is no title or first comment here to paste. An AI wrote this file. Below are checked facts in note form; write the post and every reply in your own words, without an AI editing them.

From the [Show HN rules](https://news.ycombinator.com/showhn.html): the title begins with "Show HN"; it must be something people can try, "ideally without barriers such as signups or emails"; it must be something you worked on personally and are around to discuss; do not ask anyone to upvote or comment. The guidelines also ask for no site name in the title and no uppercase or exclamation marks for effect.

## Title: what it has to say

- Show HN, then your own words
- free Hungarian course, beginner to B2
- if there is room: drafted with AI, not yet checked by native speakers

Link: https://magyarul.nyolc.cc

## First comment: points to cover

What it is

- [Jaypaul: why you built this, in your own words]
- Free, no adverts. Lessons A1 to B2 and the first at C1, graded stories and dialogues with audio in two voices, dictionary, drills, grammar guide, mock exams, light and dark themes
- A citizenship exam track: nine topics, ten easy stories, five mock exams, ten practice conversations for the oral part
- Lessons, stories, dictionary, drills and grammar open without an account. Writing, speaking, mock exams and review need one (email and password)

What is different

- Tap a word in a story or lesson to see what it means and what its ending does
- While a story plays, the word being said has an outline round it
- 62 lessons, 222 stories and dialogues, 88 drills

What is honest about it

- Course drafted with AI, checked by machine (word forms against a dictionary, a second model's review)
- Pages say "AI-drafted, provisional". No Hungarian speaker has reviewed anything yet
- Audio is synthetic (ElevenLabs)
- AI conversation and writing feedback are on, with a monthly money cap. What you type goes to a model provider (Anthropic); speaking recordings go to ElevenLabs to be turned into text
- Spoken AI replies are switched off
- Mock exams are in the format of the real ones and are our own papers, not official ones
- Code is public under MIT. The course content and audio are not: all rights reserved
- [Jaypaul: say how much of the code AI agents wrote, or delete this line]

Feedback you want

- Wrong Hungarian, or wrong English for it
- Places where a beginner gets stuck

## Claims and sources

All dated 2026-12-29.

- Hacker News rules quoted above: the two linked pages.
- Free, no adverts: https://magyarul.nyolc.cc/about ("We do not sell data, show ads or track you").
- Lessons: `select count(*) from lessons where status='reviewed'` = 62, the same number as lesson links on live `/learn` (2026-12-29). 58 are A1 to B2; 4 are C1 (module `c1-written-hungarian`, on how written Hungarian is built).
- Stories and dialogues: `select count(*) from stories where status='reviewed' and retired_at is null` = 222, of which 30 with `series='real-life'`; the same number of story links on live `/read` (2026-12-29).
- Drills: `select count(*) from drills where status='reviewed' and retired_at is null` = 88, as on live `/practice`.
- Two voices: https://magyarul.nyolc.cc/about, "The voices".
- Open without an account: routes `app/src/routes/{learn,read,dictionary,practice,grammar}` have no sign-in redirect; `/write`, `/tutor`, `/review`, `/session` and `/exams/[examId]/run` do.
- Email and password account: https://magyarul.nyolc.cc/about, "What we store".
- Tap a word: `app/src/routes/help/+page.svelte` (Reading a story, Lessons); changelog entries for releases 1 and 2.
- The word being said is outlined: https://magyarul.nyolc.cc/help, "Following the words"; release 7 in `/changelog`.
- Citizenship exam track (nine topics with word lists and quizzes, ten easy stories, five mock exams, ten practice conversations for the oral part): https://magyarul.nyolc.cc/exams/citizenship; release 7 in `/changelog`.
- Light and dark theme: https://magyarul.nyolc.cc/help, "Light and dark themes".
- C1 lessons: release 7 in https://magyarul.nyolc.cc/changelog.
- Drafting, second model, "AI-drafted, provisional": https://magyarul.nyolc.cc/about, "How the lessons were made"; badge seen on https://magyarul.nyolc.cc/learn/a1-vowel-harmony.
- Word forms checked against a dictionary: `docs/content-authoring.md`, "Content checks" and "The recorded dictionary check".
- No native review yet: `grep -rl 'status: native_verified\|status: community_verified' app/content` finds no file, and the project owner's status of 2026-12-29 says no Hungarian speaker has reviewed anything. The live coverage page `/admin/reviews` needs an admin sign-in and was not opened.
- ElevenLabs audio and speech-to-text, Anthropic: https://magyarul.nyolc.cc/about.
- AI conversation and writing feedback on, monthly money cap: `docs/ai-routing.md`; live `/speak`; release 4 in `/changelog`.
- Spoken replies off: the release status of 2026-12-29 (`docs/ai-routing.md`, "Spoken replies", default limit 0).
- Mock exams are our own, not official: `docs/exams/claims.md`, "Do not say".
- Licences: `LICENSE`, `CONTENT-LICENSE.md`.
- capacity: the probe against the live site on 30 December 2026 (comment on issue 186): from one address, 90 visitors at once (81 requests a second) with no failed request and a 95th percentile of 13 ms; the site's own limit was not reached.
