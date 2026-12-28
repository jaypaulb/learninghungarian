# Series bible: bedtime (`series: bedtime`)

An adult reads these aloud to a small child, so the adult is the learner. Levels A1 and A2.

## Characters

- **Péter**: a small boy, in `Hol a hold?` (where is the moon?). He notices things, asks short questions and is sleepy by the end. The name is a stand-in that the owner may change: the comment at the top of `A1/hol-a-hold.yaml` says how.
- **Anna**: in `Az alma` (the apple). She eats the apple that the dog wanted. A Péter is in the garden there.
- **A dog, a cat and a frog.** They have no names: they are `a kutya` (the dog), `a macska` (the cat) and `a béka` (the frog), and they talk.
- **The family**: `anya` (mum), `apa` (dad) and `nagymama` (grandma), who read to Péter in `Még egy mese` (one more story).
- **Visitors**: a duck in `Van még hely?` (is there any room left?) and a little owl that says good morning at bedtime in `Huhú!` (hoo-hoo!).
- **Grandpa**, `nagypapa`, who sleeps in his armchair in `Pszt!` (shh!) and looks at the stars in his slippers in `Csillag a kertben` (a star in the garden).
- **Three sheep** that Péter counts in `Három bárány` (three sheep), and **a hedgehog**, `a sün`, that sleeps in the garden from autumn to spring in `Jó éjszakát, sün!` (good night, hedgehog!). Hedgehogs make no sound here.
- A story may add an animal. Record it here, with its sound, in the same pull request.

## How they look in the pictures

Each picture is made on its own, so every prompt describes its characters in full, in the same words. Copy them from
`tools/illustrate/codex-bedtime-stories-1.yaml` and `codex-bedtime-stories-2.yaml`:

- Péter: a small boy of about five with short messy dark brown hair, in teal pyjamas with plain amber buttons; outside in a teal winter coat.
- The dog: big, shaggy and light brown, with floppy dark-brown ears and no collar. The cat: slim and grey, with a white chest and white paws. The frog: small, round and bright green, with a cream belly.
- The duck: plump and white, with an orange beak. The owl: very small, round and brown, with big amber eyes.
- Mum: long dark brown hair in a loose plait, amber cardigan. Dad: short dark beard, cream jumper. Grandma: white hair in a bun, round glasses, teal shawl. Grandpa: bald, big white moustache, round glasses, amber cardigan, brown trousers, brown slippers.
- The sheep: fluffy and white, with brown faces. The hedgehog: small, round and brown, with a cream face.

## Facts that stay the same

- Péter lives in a house with a garden and a pond.
- The dog says `vau` (woof), the cat `miau` (miaow), the frog `brekeke` (ribbit), the duck `háp` (quack), the owl `huhú` (hoo-hoo) and a sheep `bee` (baa). Mark each as `sound: true`. The spelling check of `content:qa` does not know every sound word: `vau` and `brekeke` are excused there for one word list only, so the first story that uses them adds a line for its own file to `app/content/qa-names.txt`.
- It is evening or night. Nothing happens that needs a grown-up to rescue anyone.
- `Az alma` (the apple) is the first story (`position: 1`), because the library offers it to every new learner and it is the easier one; `Hol a hold?` (where is the moon?) is the second. Both are ported from the owner's prototypes with their sentences kept, so they have forms above A1, such as `keressük meg` (let's find it) and `tónál` (by the pond), declared in `newGrammar`. A new A1 story does without them.

## Tone

- Repetition is the point: one question or line comes back three or more times, with one thing changed.
- Animal sounds the reader can act out.
- One small surprise, then a calm ending: yawning, `jó éjt` (good night), sleep.
- No danger, no villains, no scolding.

## Shape

Very short sentences, mostly dialogue, present tense at A1.
