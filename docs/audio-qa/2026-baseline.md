# Audio check by speech round trip

Made by `npm run audio:qa`. Three words or more pass at a word error rate of 0.15 or less;
one or two words are judged by their length (without the 0.5 s padding) and pauses, not by
the transcript.

Baseline of the 998 committed clips, 2026-12-28, run with `--no-regen` against
`onerahmet/openai-whisper-asr-webservice:v1.10.0-gpu`, `ASR_MODEL=large-v3`,
`ASR_QUANTIZATION=int8`. No clip was regenerated or changed. File paths are under `app/`.

| Verdict | Clips |
|---|---|
| pass | 936 |
| listen | 62 |
| flagged | 0 |
| unchecked | 0 |

## Cut short

These seven sentence clips stop after a pause in the middle of the text: the old tail trim,
which until then also ran on sentences, cut them. Each ends with the trim's 0.35 s of silence.
The other voice of the same text is complete, except where both are listed. They need a new
take; that is a decision per clip and was not done here.

| Voice | Clip | Text (under `text` in the manifest) | What is left |
|---|---|---|---|
| f | `009751dfa0bca197ad3c` | A kanapé a nappaliban van, … | the first sentence of two |
| f | `2364d27083612ef047e2` | Szabadság, szerelem! … | the first half |
| f | `2d8134d48abf83662d07` | Hány éves vagy? — … | the question, not the answer |
| f | `4ea56b53336f2121703a` | velem, veled, … | the first word of six |
| f | `61b07ac5fc63198a61f6` | Ismered Pétert? — … | the question, not the answer |
| f | `943f2e1df803fd0252de` | Félsz a kutyától? Csak … | the first sentence of three |
| m | `b209bfd3a827ddc90353` | Félsz a kutyától? — … | two sentences of three |

## To hear

| Verdict | Text | Transcript | Why | File |
|---|---|---|---|---|
| listen | A barátomtól jövök. | A barátontól jövök. | word error rate 0.33 | `static/audio/f/0549a05048e1981a24cc.mp3` |
| listen | A boltot nyolckor nyitják, de vasárnap zárva van. | A bolytot nyolckor nyikják, de vasárnap zárva van. | word error rate 0.25 | `static/audio/m/407ba31ede7d3d510a1c.mp3` |
| listen | A kanapé a nappaliban van, az ablak mellett. A macska az ágy alatt alszik. | A kanapé a nappaliban van, az ablak mellett. | word error rate 0.43 | `static/audio/f/009751dfa0bca197ad3c.mp3` |
| listen | A kulcs az asztalon van. | A kulcs az asztalomban. | word error rate 0.40 | `static/audio/f/4494af16468919d6f1c5.mp3` |
| listen | A nővérem Budapesten lakik. | A nővérem Budapesttel lakik. | word error rate 0.25 | `static/audio/m/c984330e01de40716a34.mp3` |
| listen | Addig üsd a vasat, amíg meleg. | Addig is davashat, amíg menek. | word error rate 0.67 | `static/audio/f/471cef412aa8adfc1192.mp3` |
| listen | Aki korán kel, aranyat lel. | Aki korán kell, aranyat lel. | word error rate 0.20 | `static/audio/f/0a3c75e26f1c1aa32240.mp3` |
| listen | Aki korán kel, aranyat lel. | Aki korán kell, aranyat lel. | word error rate 0.20 | `static/audio/m/0a3c75e26f1c1aa32240.mp3` |
| listen | Albérletet keresek a belvárosban, egy kétszobás lakást erkéllyel. | Albérletet keresek a belvárosban, egy kétszobás lakásterkéjjel. | word error rate 0.25 | `static/audio/m/06522f9fae219ba8e65e.mp3` |
| listen | Augusztus huszadikán Budapesten nagy tűzijáték van a Duna fölött. | Augustus 20-án Budapesten nagy tűzi játék van a Duna fölött. | word error rate 0.44 | `static/audio/f/67b0a58b5aa9d13555ab.mp3` |
| listen | Augusztus huszadikán Budapesten nagy tűzijáték van a Duna fölött. | Augustus 20-án Budapesten nagy tűzi játék van a Duna fölött. | word error rate 0.44 | `static/audio/m/67b0a58b5aa9d13555ab.mp3` |
| listen | Beszélhetnék veled egy percre? | Beszélhetnénk veled egy percre. | word error rate 0.25 | `static/audio/m/c02ffdd0239fe13b0f3d.mp3` |
| listen | Boldog névnapot kívánok! | Boldog négy napot kívánok! | word error rate 0.67 | `static/audio/f/629586cd01b1416d4d22.mp3` |
| listen | Busszal megyek dolgozni, mert nincs autóm. | busszal megyek dolgozni, mert nincs autón. | word error rate 0.17 | `static/audio/f/e34503976a7138861c63.mp3` |
| listen | Debrecenben — why -ben? | Debrecenben, vaj, ben! | word error rate 0.33 | `static/audio/f/3855d522f8dc9363908a.mp3` |
| listen | Debrecenben — why -ben? | Debrecenben, vaj, ben. | word error rate 0.33 | `static/audio/m/3855d522f8dc9363908a.mp3` |
| listen | Fontos, hogy holnap időben érkezz. | Fontos, hogy holnap időben érkez. | word error rate 0.20 | `static/audio/f/ba8ead3052fc6fadfa48.mp3` |
| listen | Félsz a kutyától? Csak egy kicsit. Fél órája ülök a fán. | Félsz a kutyától. | word error rate 0.73 | `static/audio/f/943f2e1df803fd0252de.mp3` |
| listen | Félsz a kutyától? — Csak egy kicsit. Fél órája ülök a fán. | Félsz a kutyától? Csak egy kicsit. | word error rate 0.45 | `static/audio/m/b209bfd3a827ddc90353.mp3` |
| listen | Ha szép idő lenne, kirándulnánk. | Ha szép idő rennek, kirándulnánk. | word error rate 0.20 | `static/audio/f/0f71936feb9fbdaa3a87.mp3` |
| listen | Hány éves vagy? — Huszonnyolc éves vagyok. | Hány éves vagy? | word error rate 0.50 | `static/audio/f/2d8134d48abf83662d07.mp3` |
| listen | Ismered Pétert? — Igen, ismerem. | Ismered Pétert? | word error rate 0.50 | `static/audio/f/61b07ac5fc63198a61f6.mp3` |
| listen | Itt van a kutya elásva. | Itt van a kutya ellásva. | word error rate 0.20 | `static/audio/f/d3e99708defd49629ca3.mp3` |
| listen | Jó napot kívánok! A hirdetés miatt hívom. Még kiadó a lakás? | Jónakot kívánok! A hirdetés miatt hívom. Még kiadó a lakás? | word error rate 0.18 | `static/audio/f/d8eee25f447e4574ba17.mp3` |
| listen | Jó napot kívánok! Elnézést, tudna segíteni? | Jónakot kívánok! Elnézést tudna segíteni? | word error rate 0.33 | `static/audio/f/3391a6df9094909ed407.mp3` |
| listen | Kéz kezet mos. | Kész kezet most! | word error rate 0.67 | `static/audio/m/4db752290b2a1cf144a0.mp3` |
| listen | Kéz kezet mos. | Kész, kezet, mos. | word error rate 0.33 | `static/audio/f/4db752290b2a1cf144a0.mp3` |
| listen | Könyvelő vagyok, egy irodában dolgozom. | Könyverű vagyok, egy irodában dolgozom. | word error rate 0.20 | `static/audio/f/20c19d005ede08952782.mp3` |
| listen | Legyen szíves, várjon egy percet. | Megyen szíves, várjon egy percet. | word error rate 0.20 | `static/audio/f/6f009d41e91d996b6546.mp3` |
| listen | Lehetne kérni egy pohár vizet? | Lehetne kérnék pohár vizet? | word error rate 0.40 | `static/audio/f/d9a03d563990dbf3073b.mp3` |
| listen | Meg tudná mutatni a fürdőszobát? | Meg tudnám mutatni a fürdőszobát. | word error rate 0.20 | `static/audio/m/a64b48a87593a253a5e9.mp3` |
| listen | Mennyibe kerül egy kiló alma? | Mennyibe kerület kiló alma? | word error rate 0.40 | `static/audio/m/cb6fa107251c5abab485.mp3` |
| listen | Most jövök haza a boltból. | Most jövök haza a boetból. | word error rate 0.20 | `static/audio/f/f7d272e8c4b67de8cf83.mp3` |
| listen | Március tizenötödikén sokan kokárdát viselnek. | Március 15-én sokan kokárdát viselnek. | word error rate 0.20 | `static/audio/f/02168e4c59c8a4c39718.mp3` |
| listen | Március tizenötödikén sokan kokárdát viselnek. | Március 15-én sokan kokárdát viselnek. | word error rate 0.20 | `static/audio/m/02168e4c59c8a4c39718.mp3` |
| listen | Szabadság, szerelem! E kettő kell nekem. Szerelmemért föláldozom az életet, szabadságért föláldozom szerelmemet. | Szabadság, szerelem. E kettő kell nekem. | word error rate 0.54 | `static/audio/f/2364d27083612ef047e2.mp3` |
| listen | Szeretem a kávét — why -em? | Szeretem a kávét! YM | word error rate 0.40 | `static/audio/m/43b481cbde203d56d5db.mp3` |
| listen | Szeretem a kávét — why -em? | Szeretem a kávét. Y. M. | word error rate 0.40 | `static/audio/f/43b481cbde203d56d5db.mp3` |
| listen | Szia, Anna! Ráérsz holnap délután? Beszélnünk kell a projektről. | Szia Anna! Ráérsz holnap délután? Beszélünk el a projektről! | word error rate 0.22 | `static/audio/m/eada65080eb75603d5f1.mp3` |
| listen | Szia, Anna! Ráérsz holnap délután? Beszélnünk kell a projektről. | Szia, Anna! Rájössz volna a délután. Beszélnünk kell a projektről. | word error rate 0.33 | `static/audio/f/eada65080eb75603d5f1.mp3` |
| listen | Tegnap este moziba mentünk. | Tegymapeste moziba mentünk. | word error rate 0.50 | `static/audio/f/c5ed9e8c2b6d57ede3e1.mp3` |
| listen | Van kedved szombaton moziba menni? | Monkedet szombaton mozibba menni! | word error rate 0.60 | `static/audio/f/f353fdc65328169d4914.mp3` |
| listen | Van kedved szombaton moziba menni? | Van kedve, hogy szombaton moziba menni. | word error rate 0.40 | `static/audio/m/f353fdc65328169d4914.mp3` |
| listen | a ház, amely a sarkon van | A ház, amely a sarkonban. | word error rate 0.33 | `static/audio/f/0a33168a7af644ce2ce1.mp3` |
| listen | beszél | Beszél! | 0.89 s of silence in the middle | `static/audio/f/5cf950d2f9e8e23d9a6e.mp3` |
| listen | bocsánat | Bocsánat! | 0.64 s of silence in the middle | `static/audio/f/1d119f249c73bc27c931.mp3` |
| listen | eső után köpönyeg | Eső után köpönnyeg. | word error rate 0.33 | `static/audio/f/ace4dd6de3a56396309e.mp3` |
| listen | falra hányt borsó | Falra hány porsó? | word error rate 0.67 | `static/audio/f/9098bbe964252fcc7250.mp3` |
| listen | falra hányt borsó | Farahányt borsó | word error rate 0.67 | `static/audio/m/9098bbe964252fcc7250.mp3` |
| listen | hol? / hova? / honnan? | Hól, hova, honnan. | word error rate 0.33 | `static/audio/f/8484455f09294b634c58.mp3` |
| listen | jövő héten / jövőre | Jövő hiten, jövőre! | word error rate 0.33 | `static/audio/f/de3ed68c069ec898309f.mp3` |
| listen | jövő héten / jövőre | Jövő héten, per jövőre! | word error rate 0.33 | `static/audio/m/de3ed68c069ec898309f.mp3` |
| listen | lovat ad valaki alá | Lovat ad valaki a nál. | word error rate 0.50 | `static/audio/f/e247956a024dd6ac6460.mp3` |
| listen | ma / holnap / tegnap | Ma, hóenap, tegnap. | word error rate 0.33 | `static/audio/f/ed996ed83cf5905fdd92.mp3` |
| listen | megír | Megír. | 0.68 s of silence in the middle | `static/audio/f/faeaaf2574b85336685e.mp3` |
| listen | nagy fába vágja a fejszéjét | Nagy fába vágja a fejszét. | word error rate 0.20 | `static/audio/f/6c73ae8cef0f2cfc8c1f.mp3` |
| listen | rossz fát tesz a tűzre | Rossz feltesz a tűzre. | word error rate 0.40 | `static/audio/f/14f14babf659d0fa7319.mp3` |
| listen | szemet huny valami fölött | Szemet húny valami fölött. | word error rate 0.25 | `static/audio/f/fd8bcef0b1d25da5453f.mp3` |
| listen | színész | Színész | 0.83 s of silence in the middle | `static/audio/m/785fd8221e86ef268894.mp3` |
| listen | töri a fejét valamin | Töri a fejét valamint. | word error rate 0.25 | `static/audio/f/df1b590d871ee34e44d8.mp3` |
| listen | velem, veled, vele, velünk, veletek, velük | Delem. | word error rate 1.00 | `static/audio/f/4ea56b53336f2121703a.mp3` |
| listen | viszlát | Viszlát! | 0.92 s of silence in the middle | `static/audio/m/2fddd660f592f2e6efa4.mp3` |
