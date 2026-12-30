# Message to native speakers: ten minutes of checking

**Draft only. Nothing has been sent.**

## Subject

Could you spend ten minutes checking some Hungarian?

## Message

Szia! (hi)

I have made a free Hungarian course, https://magyarul.nyolc.cc, and I need someone who speaks Hungarian natively to check it. I can't do that myself.

[Jaypaul: one sentence on how you know this person, or why you ask them]

The sentences were drafted with AI and checked by machine: word forms against a dictionary, and a second AI model reading them over. The pages say "AI-drafted, provisional". No Hungarian speaker has confirmed a single one so far.

What you would do:

1. Create a free account at https://magyarul.nyolc.cc/signup (email and password).
2. Tell me which email address you used, so I can switch the account to reviewer.
3. Open https://magyarul.nyolc.cc/review-queue. The screen is in Hungarian, with English beside it.
4. You see one sentence at a time, usually with its English. Press `Jó` (good) if it is right.
5. If it isn't, open `Javítás kell` (needs a correction), fix the sentence, add a note if you like, and press `Mentés` (save).
6. Not sure? `Kihagyom` (skip). Pressed the wrong button? `Visszavonás` (undo).

Some items ask other things: which of two word forms is more usual, or whether a difference can be heard in a recording.

Stop whenever you like. Ten minutes helps.

Why it matters: people learn from these sentences and cannot tell when one is wrong. A lesson is labelled "verified by a native speaker" only when every Hungarian sentence it has in the queue has been confirmed as it now reads.

What is kept: your verdicts, corrections and notes. If you delete your account, your notes are deleted; verdicts and corrected sentences stay without your name, so write nothing about yourself in a corrected sentence.

Köszönöm! (thank you)
Jaypaul

## Claims and sources

All dated 2026-12-29.

- Free: https://magyarul.nyolc.cc/about.
- AI-drafted, second model, label: https://magyarul.nyolc.cc/about, "How the lessons were made".
- Dictionary-form check: `docs/content-authoring.md`, "Content checks".
- Nothing confirmed yet: `grep -rl 'status: native_verified\|status: community_verified' app/content` finds no file, and the project owner's status of 2026-12-29 says no Hungarian speaker has reviewed anything. The live coverage page `/admin/reviews` needs an admin sign-in and was not opened.
- Email and password account: `app/src/routes/signup`.
- Reviewer access is given by the admin, by email address: `app/src/routes/admin/reviewers/+page.server.ts`.
- Screen, buttons, usual-form and sound-clip items: `app/src/routes/review-queue/+page.svelte`.
- When a lesson gets the label: https://magyarul.nyolc.cc/about.
- What is kept: https://magyarul.nyolc.cc/about, "What we store".
- capacity: the probe against the live site on 30 December 2026 (comment on issue 186): from one address, 90 visitors at once (81 requests a second) with no failed request and a 95th percentile of 13 ms; the site's own limit was not reached.
