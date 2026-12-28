# Series bible: bedtime (`series: bedtime`)

An adult reads these aloud to a small child, so the adult is the learner. Levels A1 and A2.

## Characters

- **Péter**: a small boy, in `Hol a hold?` (where is the moon?). He notices things, asks short questions and is sleepy by the end. The name is a stand-in that the owner may change: the comment at the top of `A1/hol-a-hold.yaml` says how.
- **Anna**: in `Az alma` (the apple). She eats the apple that the dog wanted. A Péter is in the garden there.
- **A dog, a cat and a frog.** They have no names: they are `a kutya` (the dog), `a macska` (the cat) and `a béka` (the frog), and they talk.
- A story may add an animal. Record it here, with its sound, in the same pull request.

## Facts that stay the same

- Péter lives in a house with a garden and a pond.
- The dog says `vau` (woof), the cat `miau` (miaow), the frog `brekeke` (ribbit). Mark each as `sound: true`. The spelling check of `content:qa` does not know every sound word: `vau` and `brekeke` are excused there for one word list only, so the first story that uses them adds a line for its own file to `app/content/qa-names.txt`.
- It is evening or night. Nothing happens that needs a grown-up to rescue anyone.
- `Az alma` (the apple) is the first story (`position: 1`), because the library offers it to every new learner and it is the easier one; `Hol a hold?` (where is the moon?) is the second. Both are ported from the owner's prototypes with their sentences kept, so they have forms above A1, such as `keressük meg` (let's find it) and `tónál` (by the pond), declared in `newGrammar`. A new A1 story does without them.

## Tone

- Repetition is the point: one question or line comes back three or more times, with one thing changed.
- Animal sounds the reader can act out.
- One small surprise, then a calm ending: yawning, `jó éjt` (good night), sleep.
- No danger, no villains, no scolding.

## Shape

Very short sentences, mostly dialogue, present tense at A1.
