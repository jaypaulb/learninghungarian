# AI routing and the monthly budget

Every AI call goes through `chat(messages, { job })` in `app/src/lib/server/ai/provider.ts`.
The jobs are `tutor_chat`, `explain_mistake`, `writing_feedback`, `conversation_turn` and
`exam_scoring`. The tutor (`tutor_chat`), “Explain this” under an exercise (`explain_mistake`), the
writing lab (`server/ai/writing.ts`, `writing_feedback`), the writing section of a mock exam (the same marker, job
`exam_scoring`), the speaking part of a mock exam (also `exam_scoring`) and conversation practice call a model today. Conversation practice calls `conversation_turn` for each
line and `explain_mistake` for the feedback at the end; it needs both routes, or it is switched off.
All keep the prompt far below 100,000 tokens, where Claude Haiku 5.5 costs five times more: a chat
sends at most 12 messages and 60,000 bytes of history, an explanation at most 500 characters of the
learner's answer and at most 8,000 bytes in all, a conversation at most 60,000 bytes. A writing submission is under 12,000 bytes; the lab asks once
more when it cannot read the reply, so one submission is at most two calls, each reserved, settled and
counted against the learner's day by itself. An exam text is at most 3,000 characters and its prompt at most 30,000
bytes; an exam has at most two tasks to a writing section, so at most four calls for it.
The worst case for one 12-turn conversation of the two samples, feedback retry included, is about
0.03 US dollars on `claude-haiku-5-5` and 0.59 on `claude-sonnet-5-6`.
The speaking section of a mock exam (`server/exams/speaking.ts`) calls `conversation_turn` for each
line and `exam_scoring` to mark the finished section, twice when the first reply cannot be read. A
prompt is at most 60,000 bytes as it is sent, and a line is only taken while the marking prompt with
it still fits. The worst case for one section, thirty lines and two marking calls, is about 0.22 US
dollars on `claude-haiku-5-5` and 4.29 on `claude-sonnet-5-6`; a learner who retries by hand adds calls.

## Which model a job may use

**The default is none for every job.** In production, with nothing set, AI features are off and say so.
A cap of zero stops paid calls only: a local model that an operator names with both an address and a
model, and gives no price, **still runs**.
Do not route a learner-facing job to a local model: the [benchmark](ai-bench/results-2026-12-28.md)
found none good enough.

`AI_ROUTES` is a JSON object from job to `"none"` or a route:

```json
{
  "tutor_chat": { "provider": "anthropic", "model": "claude-haiku-5-5", "maxTokens": 2000, "thinking": "off" },
  "exam_scoring": "none"
}
```

- `provider`: `anthropic`, `openai-compat` or `mock` (tests).
- `model`: required.
- `baseUrl`: optional; `openai-compat` otherwise uses `AI_BASE_URL`.
- `maxTokens`: the reply limit, thinking included. Defaults: tutor 2000, explanation 1500, writing
  4000, conversation 1000, exam 4000.
- `thinking`: `off` (default), `low`, `medium` or `high`. Claude Sonnet 5.6 cannot switch thinking off,
  so `off` means effort `low` there.

A job that is not listed uses the older single-provider variables: `AI_PROVIDER`, or else
`ANTHROPIC_API_KEY`, or else `AI_BASE_URL`, with the model in `AI_MODEL`. Claude defaults to
`claude-sonnet-5-6`; a local server has **no default model**.

If anything in these settings is malformed or unknown (`AI_ROUTES`, `AI_PRICES`, `AI_PROVIDER`,
`AI_MONTHLY_BUDGET_USD`), **every job is off** and the log names the setting once, without its value.
`mock` is refused in production.

## Money

- `AI_MONTHLY_BUDGET_USD`: the cap per calendar month (UTC). Default 0, which means no paid calls.
- `AI_PRICES`: JSON from model to `{ "inPerMTok": …, "outPerMTok": … }` in US dollars. Built in:
  `claude-haiku-5-5` 0.10 / 0.50 and `claude-sonnet-5-6` 2 / 10 (read on 2026-12-27). A hosted model
  with no price is not called. A local model with no price is free and the cap never blocks it.

**Set a spending limit on the provider's own account as well.** That is the only truly hard cap: this
one rests on the price table and on what the provider reports.

Before a call, the worst-case cost (every byte of the prompt a token, the reply at `maxTokens`) is
reserved in `ai_budget` in one update, and only if spent plus reserved plus this fits under the cap;
afterwards it is settled to the reported usage. A call that fails or times out releases it. A reply
that is empty or cut off is an error to the learner, does not count against their daily quota, and
**is** charged when the provider reports usage, because it is billed.

A reservation older than five minutes without a settlement (a process that died) no longer counts as
reserved: its **worst case counts as spent**, because the provider may have billed it. A settlement
that arrives later corrects the figure to the real cost, once. The master plan says such a reservation
is "released"; this departs from that on purpose, so that an unknown outcome never becomes free budget.
Amounts are rounded up to 0.0001 USD, so very cheap calls are counted a little high.

`/admin/ai` shows the month's cap, reserved and spent amounts and the answered requests per job.
The tutor is shown as unavailable when the largest possible request would no longer fit under the cap.
The learner's daily limits (`AI_DAILY_LIMIT`, `AI_GLOBAL_DAILY_LIMIT`) apply as before.

## Speech to text

Speaking exercises, conversations and mock exams use Whisper when only `STT_BASE_URL` is set.
Selecting `elevenlabs` with `STT_PROVIDER` sends the recording to ElevenLabs Scribe v3 in Hungarian.
It requires `ELEVENLABS_API_KEY` and a positive `STT_MONTHLY_SECONDS`. A missing key or a missing,
invalid or zero limit turns checking off, even with a Whisper URL. The site does not keep recordings.

Each learner can send 600 seconds a day to ElevenLabs across all three activities. Set
`STT_DAILY_SECONDS_PER_LEARNER` to a positive whole number to change it. Missing or invalid
values, including zero, use 600. A recording that would exceed the allowance gets HTTP 429
before any monthly seconds are taken. A monthly refusal also costs the learner nothing.
The daily counts live in one server process and reset at midnight UTC or on restart.

[ElevenLabs API pricing](https://elevenlabs.io/pricing/api), read 2026-12-29, lists Scribe v3 at
US$0.20 per hour, about US$0.0000556 per second. The site decodes up to 21 seconds per recording
and rounds each duration up to whole seconds. Before sending, it reserves those seconds atomically
in `speech_months.characters` under `stt:YYYY-MM` (UTC). A recording that does not fit is never sent.
Failed sends stay counted. The next calendar month starts fresh. This counter is independent of
spoken replies and the language model budget.

## Spoken replies

The conversation partner on `/speak` and the examiner of a mock exam can be heard. `POST /api/speak`
(`server/speech/tts.ts`) has ElevenLabs speak one line, of at most 400 characters, in the voice the visitor
chose. It is not a job of `chat()`: ElevenLabs bills characters, not tokens, and a clip that is played must not
use up a learner's daily AI requests. So it has a limit of its own, **beside** `AI_MONTHLY_BUDGET_USD`:

- `SPEECH_MONTHLY_CHARACTERS`: the characters that may be sent in a calendar month (UTC). **Default 0:
  spoken replies are off**, also those already bought. Anything but a whole number of 0 or more is off too.
- `SPEECH_DAILY_CHARACTERS`: the characters that may be sent for one person in a day (UTC). Default 2000. Only
  bought characters count: a kept clip still plays when the allowance is used up. With 0, nobody can buy a clip.
  The ten typical replies of the measurement below are 47 characters on average, so 2,000 is about 40 replies: three
  conversations of twelve turns, or the longest exam section (thirty lines, about 1,400) and a short conversation.
- `ELEVENLABS_API_KEY`: without it, production answers 503. Elsewhere a silent clip is played, so no test calls ElevenLabs.

Off, over the limit, or with ElevenLabs failing, `/api/speak` answers 503 and the page keeps showing the text.
The log says which it was. Over the person's own daily allowance it answers 429, and the page says that
today's allowance is used up.

**Both limits are taken before the call**, in one transaction that raises the month's row in `speech_months` and the
person's row in `speech_days`, so requests at the same moment cannot pass either together. A request that ElevenLabs turned away (400, 401, 402, 403, 404, 422, 429)
is given back to both. Every other failure stays counted, because it may have been billed. To see the month:
`SELECT * FROM speech_months WHERE month NOT LIKE 'stt:%'`.

**A clip is bought once.** The MP3 is kept in the table `speech_clips` under a hash of the request (text, voice,
model and settings), so a new container still has it. A clip that is there costs nothing, and two requests
for the same line at the same moment buy one. The table holds at most 200 MB, about three and a half hours of
speech; the clips not played for longest go first. `backup` leaves their data out of its dump;
the production stack's own nightly dump has them. The text is not stored.

One person can use at most the daily allowance, so a month's limit of 20,000 lasts one person who uses it all ten
days: choose the month's limit with the number of learners in mind. **Give the server an ElevenLabs key of its own, with a
credit limit**: that is the hard stop, and the account also pays for the course audio.

**The model** is `REPLY_MODEL` in `app/scripts/voices.mjs`, where the voices are too. Measured on 2026-12-28
from the workstation, with the request the site sends. The first byte is timed for a reply of 200 characters,
three times; the replies were read back by the speech check:

| Model | First byte, 200 characters | First byte, ten short replies | Heard right | Credits for 200 characters |
|---|---|---|---|---|
| `eleven_v3` (course audio) | 4.5 to 4.9 s | 1.2 to 2.0 s | 9 of 10 | 97 |
| `eleven_v4_turbo` | 2.6 to 3.4 s | 0.7 to 1.6 s | 10 of 10 | 48 |
| `eleven_v3_conversational` | 1.9 to 2.3 s | 0.4 to 0.8 s | 9 of 10 | 48 |
| `eleven_flash_v2_5` | 0.5 to 2.0 s | 0.2 to 1.2 s | 10 of 10 | 48 |

"Heard right" ignores how a number is written (`500` for `ötszáz` (five hundred)). Both misses were a price
heard as another price. The two models without a miss then read eight lines full of numbers and abbreviations, and three
lines four times more. `eleven_v4_turbo` had all 20 right. `eleven_flash_v2_5` had 14 of 20: twice it said another year,
and four times it turned `pl.` (for example) into another word. In a course a wrong number is worse than a second's
wait, so the site uses `eleven_v4_turbo`.
