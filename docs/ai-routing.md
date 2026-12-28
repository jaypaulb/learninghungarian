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
