<script lang="ts">
  // The product manual. Every section is exercised by e2e/help.spec.ts, which also takes the pictures.
  import type { Snippet } from 'svelte';
  import Meta from '$lib/seo/Meta.svelte';
  import { page } from '$app/stores';
  import { isSwitchedOff, LANGUAGES, MENU, OFFLINE, OFFLINE_REVIEWS } from '$lib/features';

  const screens = import.meta.glob<string>('./screens/*.png', { eager: true, query: '?url', import: 'default' });

  // Areas behind a switch are described only while they are on.
  const practice = !isSwitchedOff('/practice');
  const grammar = !isSwitchedOff('/grammar');
  const dictionary = !isSwitchedOff('/dictionary');
  const read = !isSwitchedOff('/read');
  const speaking = !isSwitchedOff('/speak');

  let { data } = $props();
  // Also needs the language service, which a site may run without.
  const paste = $derived(read && data.paste);

  const contents = $derived([
    ['menu', 'Finding your way'],
    ['lessons', 'Lessons'],
    ...(data.hints?.sentences.length ? [['say-sentence', 'A hint on a sentence you said']] : []),
    ...(read || grammar || practice || speaking ? [['keep-going', 'After a lesson']] : []),
    ['downloads', 'Printing and downloads'],
    ...($page.data.dictionary ? [['words', 'Tap a word']] : []),
    ...(dictionary ? [['dictionary', 'Dictionary'], ['forms', 'Tables of forms']] : []),
    ['theme', 'Light and dark themes'],
    ...($page.data.dictionary ? [['save-word', 'Saving a word']] : []),
    ['voice', 'Female or male voice'],
    ['visitor', 'Learning without an account'],
    ...(LANGUAGES ? [['language', 'Explanations in another language']] : []),
    ...(OFFLINE ? [['offline', 'Without a connection']] : []),
    ...(OFFLINE_REVIEWS ? [['offline-reviews', 'Offline reviews']] : []),
    ...(data.placement ? [['placement', 'Placement test']] : []),
    ['today', 'Today'],
    ['session', 'The steps of a session'],
    ['session-end', 'The end of a session'],
    ['progress', 'Daily goal and progress'],
    ['review', 'Review'],
    ...(read ? [['read', 'Reading a story'], ['read-along', 'Following the words'], ['story-notes', 'Story notes'], ['dialogues', 'Real-life dialogues'], ['reading-aloud', 'Reading aloud to a child'], ['after-story', 'After a story'], ['dictation', 'Dictation'], ['shadowing', 'Shadowing']] : []),
    ...(paste ? [['paste', 'Reading your own text']] : []),
    ...(read ? [['review-queue', 'Checking the Hungarian']] : []),
    ...(practice ? [['practice', 'Practice'], ['drill', 'A practice round'], ['by-ear', 'Listening drills']] : []),
    ...(practice && data.hints?.words.length ? [['say-it', 'Saying the words of a sound pair']] : []),
    ...(grammar ? [['grammar', 'Grammar']] : []),
    ['checkpoints', 'Checkpoints'],
    ['can-do', 'What you can do'],
    ...(isSwitchedOff('/write') ? [] : [['write', 'Writing']]),
    ...(isSwitchedOff('/exams') ? [] : [['exam-guide', 'Which exam do I need?'], ['cultural-knowledge', 'The cultural knowledge exam'], ['cultural-mock', 'Mock exams for the cultural knowledge exam'], ['exam-plan', 'Study plan'], ['exams', 'Mock exams'], ['exam-writing', 'Writing in a mock exam'], ['exam-speaking', 'Speaking in a mock exam']]),
    ['tutor', 'Tutor'],
    ['explain', 'Explain this'],
    ...(isSwitchedOff('/speak') ? [] : [['speak', 'Speak']]),
    ['sign-in', 'Passkeys and recovery codes'],
    ['account', 'Your account'],
    ['changelog', 'Changelog'],
    ['credits', 'Credits']
  ]);
  const link = 'text-action underline';
</script>

<Meta title="Help · Magyarul" description="How to use Magyarul: lessons, audio, reviews, checkpoints and your account, with pictures." path="/help" />

{#snippet section(id: string, picture: string, alt: string, text: Snippet)}
  <section aria-labelledby={id} class="mt-10 border-t border-line pt-6">
    <h2 {id} class="scroll-mt-4 text-lg font-semibold text-text-strong">{contents.find(([key]) => key === id)![1]}</h2>
    <div class="mt-3 space-y-3 leading-relaxed">{@render text()}</div>
    <!-- A section whose picture has not been taken yet shows its text alone. -->
    {#if screens[`./screens/${picture}-390.png`]}
    <picture>
      <source media="(min-width: 768px)" srcset={screens[`./screens/${picture}-1280.png`]} width="1280" height="800" />
      <img
        src={screens[`./screens/${picture}-390.png`]}
        {alt}
        width="390"
        height="844"
        loading="lazy"
        class="mx-auto mt-4 h-auto w-full max-w-xs rounded-lg border border-line shadow-md md:max-w-full"
      />
    </picture>
    {/if}
  </section>
{/snippet}

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <h1 class="text-2xl font-bold text-action">Help</h1>
  <p class="mt-4 leading-relaxed">
    What each part of Magyarul does and how to use it. The pictures show a phone on a small screen, and a
    computer on a large one.
  </p>

  <nav aria-label="On this page" class="mt-4">
    <ul class="grid gap-x-6 sm:grid-cols-2">
      {#each contents as [id, title]}
        <li><a href="#{id}" class="{link} inline-flex min-h-11 items-center">{title}</a></li>
      {/each}
    </ul>
  </nav>

  {#snippet menu()}
    <p>
      The menu has four places: {#each MENU.primary as place, i}{i === 0 ? '' : i < MENU.primary.length - 1 ? ', ' : ' and '}<a
          href={place.href}
          class={link}>{place.label}</a
        >{/each}, each with its Hungarian name below it. {#if MENU.overflow.length > 0}The other parts of the course are under More.{/if}
      On a phone the menu is at the bottom of the screen, and More also holds your account and the page about
      privacy. On a computer everything is at the top.
    </p>
    <p>Lessons, checkpoints and the can-do list are open to everyone. Review and the tutor need a free account.</p>
  {/snippet}
  {@render section('menu', 'menu', 'The home page with the menu: Today, Learn, Read, Dictionary and More.', menu)}

  {#snippet lessons()}
    <p>
      <a href="/learn" class={link}>Learn</a> lists every lesson, from A1 to B2, and the first ones at C1. A lesson explains one topic,
      then gives you exercises on it. Your answer is checked at once. If the word is right but an accent is
      missing, the exercise says so.
    </p>
    <p>
      Speaking exercises ask you to say a phrase into your microphone. They need an account.
      {#if data.recordingNotice}{data.recordingNotice}{/if}
      If something in a
      lesson looks wrong, sign in and use “Suggest a correction or improvement” at the end of it.
    </p>
  {/snippet}
  {@render section('lessons', 'lessons', 'An exercise in the alphabet lesson, answered correctly.', lessons)}

  {#if data.hints?.sentences.length}
    {#snippet saySentence()}
      <p>
        After a speaking exercise you may see a hint on one sound: which word it was in, and what it sounded like. The
        only sounds it knows in a sentence are <span lang="hu">{data.hints?.sentences.join(', ')}</span>. Only one sound of the
        sentence is checked, always the same one.
      </p>
      <p>
        A computer listens, and it can be wrong. We tested it on recordings of Hungarian speakers, by comparing correct
        speech with a wrong text. We have not yet tested it on learners’ own mistakes, so it may miss some. It never
        changes the result of the exercise. The hint is not saved, unless you press “Report this hint”: then the word and
        the sound are saved with your report, never the recording.
      </p>
    {/snippet}
    {@render section('say-sentence', 'say-sentence', 'A speaking exercise with its result, and below it a hint that one sound came out as another.', saySentence)}
  {/if}

  {#if read || grammar || practice || speaking}
    {#snippet keepGoing()}
      <p>
        After its last exercise a lesson may have “Keep going”: what to do next on the same topic. A card is there
        only when we have something that fits the lesson, so some lessons have fewer cards than others.
      </p>
      <ul class="list-disc space-y-1 pl-5">
        {#if read}<li><strong>Read</strong>: a story that uses what the lesson taught.</li>{/if}
        {#if grammar}<li><strong>Look it up</strong>: the page of the grammar guide with the rule.</li>{/if}
        {#if practice}<li><strong>Practise</strong>: a short round of questions on the point.</li>{/if}
        {#if speaking}<li><strong>Speak</strong>: an everyday situation to act out.</li>{/if}
      </ul>
    {/snippet}
    <!-- The picture has all four cards, so it is shown only where all four can appear. -->
    {@render section('keep-going', read && grammar && practice && speaking ? 'keep-going' : '', 'The end of the lesson on the accusative: cards with a story, a grammar page, a drill and a conversation.', keepGoing)}
  {/if}

  {#snippet downloads()}
    <p>
      Press “Print” on a lesson{#if grammar} or a grammar page{/if} to print it or save it as a PDF.
      The exercises have space for your answers. The answer key starts on a page of its own.
    </p>
    <p>
      Open <a href="/data" class={link}>Downloads</a> for word lists, example sentences and course guides.
      The <a href="/data/anki" class={link}>Anki decks</a> have vocabulary cards for each level from A1 to B2, and for the C1 lessons.
    </p>
  {/snippet}
  {@render section('downloads', 'downloads', 'The Downloads page: a link to the Anki decks, then the files with words and example sentences and their licences.', downloads)}

  {#if $page.data.dictionary}
    {#snippet words()}
      <p>
        In a lesson, tap a Hungarian word with a dotted line under it: in the examples, in the word tables, and in
        the sentences of an exercise you have answered. It shows the dictionary form, what the word means, what its
        ending says and our own estimate of its level. Where we have a clip, a play button says the word, and
        another its first example. A recording made by a person names them and its licence. Escape or a tap
        elsewhere closes it.
      </p>
      <p>
        With a keyboard, switch on “Look up words with the keyboard” near the top of the page. Each word then
        takes a Tab stop, and Enter or Space opens it. It is off until you switch it on, so that the page reads
        and tabs as plain text, and this browser remembers your choice.
      </p>
      <p>
        “Worked out automatically” means it is not certain: the spelling can be read in more than one way, or a
        computer chose or guessed the reading. The other readings are listed below the first. “Unknown word” means
        only that our dictionary does not have it.
      </p>
    {/snippet}
    {@render section('words', 'words', 'A word of a lesson example tapped: a small box with its meaning, grammar and level.', words)}
  {/if}

  {#if dictionary}
    {#snippet dictionaryText()}
      <p>
        The <a href="/dictionary" class={link}>dictionary</a> finds a Hungarian word by any of its forms, with or
        without accents, and by an English word in its meaning. Results appear as you type. The buttons below the
        box write the nine accented letters. Swear words and slurs are listed only when you type the word itself.
      </p>
      <p>
        A word’s page has its meanings, our own estimate of its level, example sentences, and the lessons{#if grammar} and
        grammar pages{/if} that use it. A word that is, for instance, both a noun and a verb has a section for each.
        Where we have a clip, a play button beside the word and its first example says them; not every word has one.
        Signed in, you can add it to your review or mark it as known there.
      </p>
      <p>
        Volunteers wrote the example sentences, and each names its author. If one is wrong or unsuitable, sign in
        and choose “Report this sentence” below it.
      </p>
    {/snippet}
    {@render section('dictionary', 'dictionary', 'The dictionary after typing a word without its accent: the word itself first, then words that start the same.', dictionaryText)}

    {#snippet forms()}
      <p>
        The page of a noun or an adjective has a table of its cases, each with its plain meaning first. Open “With
        an owner” for “my”, “your” and so on. The page of a verb shows its indefinite and definite endings side by
        side, with the rule for choosing between them. To look up verbs only, use the
        <a href="/conjugate" class={link}>verb conjugator</a>.
      </p>
      <p>
        Where a cell has more than one form, a line below the table says that the more usual one comes first. A form
        with an asterisk belongs to a less common word that is spelled the same.
        Some pairs are ordered by how often each form appears in film subtitles. Native speakers can check
        these under “Usual forms only” in the review queue. They can confirm the order, reverse it or say
        both forms are equally usual. Corrections appear after a maintainer updates the dictionary.
      </p>
      <p>
        Every form comes from the dictionary. A dash means that it has none, not that the word cannot have one. A
        wide table scrolls sideways in its own box.
      </p>
    {/snippet}
    {@render section('forms', 'forms', 'The page of a verb: the rule, then the present tense with the indefinite and definite forms side by side.', forms)}
  {/if}

  {#snippet theme()}
    <p>
      At the bottom of any page, choose “Light” or “Dark” under “Theme”. This browser remembers your choice,
      even when you sign out. Choose “Follow the device” to switch automatically when your device does.
      That’s how the site starts.
    </p>
  {/snippet}
  {@render section('theme', 'theme', 'The Theme menu at the bottom of the page, set to Dark.', theme)}
  {#if $page.data.dictionary}
    {#snippet saveWord()}
      <p>
        Signed in, the box of a tapped word{#if dictionary} and a word’s page in the dictionary have{:else} has{/if} two
        buttons. “Add to my review” makes the word a card in <a href="/review" class={link}>Review</a>, which shows the
        Hungarian word and, turned over, its meaning. A word our dictionary has no meaning for cannot be added.
      </p>
      <p>“I know this word” records that you know it. Press it again to take that back.</p>
    {/snippet}
    {@render section('save-word', 'save-word', 'The box of a tapped word after both buttons were pressed: the word is in the review and marked as known.', saveWord)}
  {/if}

  {#snippet voice()}
    <p>
      Press “play” to hear the Hungarian. Female and Male at the top of every page choose who
      speaks. You can change it at any time, also in the middle of a lesson, and this browser remembers your
      choice. The voices are synthetic.
    </p>
  {/snippet}
  {@render section('voice', 'voice', 'The voice switch at the top of a lesson, set to Male.', voice)}

  {#snippet visitor()}
    <p>
      You can do lessons without signing in. Your answers are kept in this browser only, and the exercises you
      have done are marked. At most 2,000 answers are kept.
    </p>
    <p>
      When you <a href="/signup" class={link}>create an account</a>, they are added to it. If you sign in to an
      account that already has answers, you are asked first: Add puts them in your account, Discard deletes
      them. Signing out also clears them from the browser.
    </p>
  {/snippet}
  {@render section('visitor', 'visitor', 'The question after signing in: add this device’s progress to your account, or discard it.', visitor)}

  {#if LANGUAGES}
  {#snippet language()}
    <p>
      At the foot of every page, under “Language of the explanations”, choose Deutsch (German) or English. The menu,
      Today, the list of lessons, the lessons of level A1 and the pages for signing in then change to that language.
      The Hungarian and the recordings stay as they are.
    </p>
    <p>
      The German was made by a machine and has not yet been checked by a native speaker. A line at the top of each
      page says so. A page or lesson that has no German yet is shown in English, and that line says so too. What a word
      means when you tap it is always in English.
    </p>
    <p>
      Signed in, your choice is kept in your account and follows you to your other devices. Without an account it is kept
      in this browser. If you find a mistake, use “Suggest a correction or improvement” at the end of the lesson.
    </p>
  {/snippet}
  {@render section('language', 'language', 'An exercise of the alphabet lesson with its question and choices in German.', language)}
  {/if}

  {#if OFFLINE}
  {#snippet offline()}
    <p>
      Press “Save for offline” on a lesson{#if read} or a story{/if} to keep it on this device, with its recordings in the voice you
      have chosen. It then opens without a connection. Everything you have saved is under
      <a href="/offline" class={link}>Saved for offline</a>, where you can also remove it.{#if read}{' '}A story brings its dictation and shadowing with it, and a real-life dialogue is kept in both voices.{/if}
    </p>
    <p>
      Answers you give without a connection are kept on the device and sent when you are connected again. {OFFLINE_REVIEWS ? 'Looking' : 'Review, looking'} up words and everything else that needs the site says “This needs a connection”. Signing out removes the saved pages and
      any answers that have not been sent.{#if read}{' '}On Wi-Fi without internet your browser may think it is online. Then “I have finished the story”
      is not kept for later: the page tells you, and you can press it again once you are connected.{/if}
    </p>
    <p>
      You can also install Magyarul, so that it opens like an app: use “Install” or “Add to Home Screen” in your
      browser’s menu. On an iPhone or iPad, “Add to Home Screen” is in Safari’s Share menu. Saving pages has been
      checked in Chrome and Firefox, but not yet on a real iPhone or in Safari. If saved audio does not play there without a
      connection, you can still read the {read ? 'story' : 'lesson'}.
    </p>
  {/snippet}
  {@render section('offline', 'offline', 'The page Saved for offline with one lesson, its size and a Remove button.', offline)}
  {/if}

  {#if OFFLINE_REVIEWS}
    <section aria-labelledby="offline-reviews" class="mt-10 border-t border-line pt-6">
      <h2 id="offline-reviews" class="scroll-mt-4 text-lg font-semibold text-text-strong">Offline reviews</h2>
      <p class="mt-3 leading-relaxed">
        Before you leave, open <a href="/review" class={link}>Review</a> while signed in and press “Save for offline”.
        That saves the cards due now, up to your daily limit, with their recordings. Open Review from
        <a href="/offline" class={link}>Saved for offline</a> to practise without a connection.
      </p>
      <p class="mt-3 leading-relaxed">
        Your device works out when each card comes back. Reconnect before signing out so your answers reach your account.
        If you used two devices, the site puts both sets of answers in time order. Open Review online for the updated cards.
        You need a connection to bring back a word that was set aside.
      </p>
    </section>
  {/if}

  {#snippet placement()}
    <p>
      Already know some Hungarian? The <a href="/placement" class={link}>placement test</a> suggests the level to start
      at. It asks three questions of a level at a time and takes less than ten minutes. Your first answer counts,
      an answer with its accents wrong counts as right, and “I don’t know” is better than a guess. “Stop the test”
      leaves it at any point.
    </p>
    <p>
      The result says which level to start at, and marks no lesson as done. If it is too hard, choose the level
      below on the same screen. Signed in, it is saved to your account and Today starts there. It offers an earlier
      lesson only while you are in one you opened yourself. Without an account it is kept in this browser only.
    </p>
  {/snippet}
  {#if data.placement}
    {@render section('placement', 'placement', 'The result of the placement test: the level to start at, with a button to its first lesson.', placement)}
  {/if}

  {#snippet today()}
    <p>
      Signed in, <a href="/" class={link}>Today</a> plans a session for you: the reviews that are due, the next part
      of your lesson{#if read}, a story at your level{/if} and, once you have finished a lesson, a phrase from it to say
      aloud. What has nothing for you today is left out. Choose 10, 20 or 30 minutes, and press Start.
    </p>
    <p>
      The times are estimates. To do only one thing, use the buttons below the plan. In a new account, it starts
      with the first A1 lesson. Not a beginner? {#if data.placement}Take the <a href="#placement" class={link}>placement test</a>
      while signed in, and Today starts at your level.{:else}Choose any lesson under <a href="/learn" class={link}>Learn</a>.{/if}
    </p>
  {/snippet}
  {@render section('today', 'today', 'Today with a session of two steps, reviews and a lesson, a Start button and three lengths to choose from.', today)}

  {#snippet session()}
    <p>
      During a session, a bar at the bottom of each page says which step you are at. Press Next when you are ready:
      you can also skip a step. A lesson you have begun opens at the first exercise you have not answered. Outside a
      session, “Continue from exercise …” near the top of the lesson takes you there.
    </p>
    <p>
      You can stop at any point, because every answer is saved as you give it. In the same browser tab, Today then
      offers “Carry on”. In another tab or later, it plans a new session from where you are.
    </p>
  {/snippet}
  {@render section('session', 'session', 'A lesson in a session, open at exercise 5, with a bar at the bottom: step 2 of 2, and the button to go on.', session)}

  {#snippet sessionEnd()}
    <p>
      After the last step you see what you did: reviews, exercises, words you met and minutes. Only the time you
      were at work counts. It stops while the tab is hidden, and when you do nothing for more than five minutes.
    </p>
  {/snippet}
  {@render section('session-end', 'session-end', 'The summary of a session: 1 review, 4 exercises, 1 word met and 14 minutes of study.', sessionEnd)}

  {#snippet progress()}
    <p>
      Today shows your minutes against your daily goal. Choose 5, 10, 20 or 30 minutes on your
      <a href="/account#habit" class={link}>account page</a>. An answered exercise counts as a minute, a review as a
      quarter of one and a finished story as its reading time; a session from Today counts the time you spend in it.
      Days change at midnight UTC.
    </p>
    <p>
      <a href="/progress" class={link}>Your progress</a> shows the words you know and are learning, lessons and stories,
      minutes, your strongest grammar points and those worth practising, and what you have ticked as things you can do.
      On the first day you come in a new week, Today also sums up the week before.
    </p>
    <p>
      For a reminder, choose a time on your account page and add the calendar file to your own calendar. We send no
      emails or notifications.
    </p>
  {/snippet}
  {@render section('progress', 'progress', 'The progress page: how many words are known and being learned, stories read, minutes, and lessons completed at each level.', progress)}

  {#snippet review()}
    <p>
      Words from the exercises you answer come back in <a href="/review" class={link}>Review</a>, just before
      you are likely to forget them. Think of the answer, tap the card to check, then say how it went:
    </p>
    <ul class="list-disc space-y-1 pl-5">
      <li><strong>Didn’t know</strong>: the word is due again straight away.</li>
      <li><strong>Hard</strong>: you knew it, but only just. It comes back sooner.</li>
      <li><strong>Knew it</strong>: the usual choice.</li>
      <li><strong>Easy</strong>: you knew it at once. It stays away longer.</li>
    </ul>
    <p>
      Some cards are checked for you: a sentence with a word left out, where you type the word, and cards by ear,
      where you choose the meaning or type what you hear.
    </p>
    <p>
      You are asked at most 30 cards a day, a number you can change on your <a href="/account" class={link}>account page</a>.
      When that many are done, Today says “Today’s reviews are done” and how many are waiting for another day.
    </p>
    <p>
      A word you keep getting wrong is set aside and listed on the review page under “Words that keep slipping”,
      with a button to try it again.
    </p>
  {/snippet}
  {@render section('review', 'review', 'A review card, turned over, with four buttons: Didn’t know, Hard, Knew it and Easy.', review)}

  {#if read}
    {#snippet readAlong()}
      <p>
        Press play on a story: the sentence you hear is highlighted, and the word being said has an outline round it, at
        either speed. In the plain text and in “Reading aloud” too. Pause, and the outline stays where the voice stopped.
      </p>
      <p>
        The words are timed story by story. Where a sentence has not been timed yet, only the sentence is highlighted.
      </p>
    {/snippet}
    {#snippet reading()}
      <p>
        Pick a story under <a href="/read" class={link}>Read</a>. With “English under words”, each word has its
        meaning below it, and endings are coloured. “Show sentence” gives the whole sentence in English.
      </p>
      <p>
        When you have met a word three times, its English hides and a <strong>?</strong> takes its place. Guess, then
        tap the word to check. A tap means you did not know it, so the count for that word starts again. You can
        change three times to eight, or to never, and show or hide all the English at once. Names always keep theirs.
      </p>
      <p>
        “Tap for help” shows the plain Hungarian: tap a word to see what it means there. Stories at B1 and B2 open
        this way. To do it without a mouse, switch on “Look up words with the keyboard”.
      </p>
      <p>
        The bar at the bottom reads the story to you: play or pause, go back or on by a sentence, slow it down to
        0.75×, or change the voice. The sentence you hear is highlighted. The small button beside a sentence plays only
        that one. With “Listen first”, each sentence stays hidden until you have heard it.
      </p>
      <p>
        Press “I have finished the story” at the end. Signed in, that saves the words you met, and your place is kept if you stop
        halfway. Without an account, this browser remembers the words.
      </p>
    {/snippet}
    {@render section('read', 'read', 'A story with English under each word. The English of one word is hidden behind a question mark, and a bar at the bottom plays the story.', reading)}

    {@render section('read-along', 'read-along', 'A story paused in its first sentence: the sentence is highlighted and one word of it has an outline round it.', readAlong)}
    {#snippet storyNotes()}
      <p>Some stories have notes below the last sentence. They explain in English when or why someone uses a Hungarian word or phrase. You can read them in either reading mode.</p>
    {/snippet}
    {@render section('story-notes', 'story-notes', 'A Hungarian word and its English explanation below the story.', storyNotes)}

    {#snippet dialogues()}
      <p>
        The real-life dialogues are conversations between two people: at the market, at the doctor’s, at the bank. They
        always play both voices, a woman for speaker A and a man for speaker B, whichever voice you chose. That is why the
        bar has no voice switch there.
      </p>
    {/snippet}
    {@render section('dialogues', 'dialogues', 'A dialogue with speakers A and B. The bar at the bottom has the play buttons, the speed and the words “In a dialogue each speaker keeps their own voice.” It has no voice switch, although Male is chosen at the top of the page.', dialogues)}

    {#snippet readingAloud()}
      <p>
        The bedtime stories are for reading to a small child, and some have pictures between the sentences. Press “Reading
        aloud” at the top of one: it fills the screen with one sentence in large type, the English under every word, and the
        picture above. A picture stays until the next one.
      </p>
      <p>
        “Next” and “Back” turn the page. The round button says the sentence for you, and “Show sentence in English” tells
        you what it means as a whole. “Close” takes you back to the story, at that sentence; press “Reading aloud” again to
        go on from it. “The end”, on the last one, marks the story as finished.
      </p>
    {/snippet}
    {@render section('reading-aloud', 'reading-aloud', 'One sentence of a story in large type with English under each word, below a picture, with the buttons Back, Close and Next.', readingAloud)}

    {#snippet afterStory()}
      <p>
        Most stories end with a few questions: “Check your understanding”. At A1 they are in English, later in Hungarian.
        Without an account, your answers are kept in this browser, as in a lesson.
      </p>
      <p>
        “Words from this story” lists its new words, and for a dialogue some useful phrases. Signed in, “Add to my review”
        makes one a card in your <a href="/review" class={link}>Review</a>, and “Add all to my review” takes them all.
        Nothing is added twice. A word our dictionary has no meaning for cannot be added.
      </p>
    {/snippet}
    {@render section('after-story', 'after-story', 'The new words and useful phrases at the end of a story, one of them added to the review.', afterStory)}

    {#snippet dictationText()}
      <p>
        Press “Dictation” at the top of a story to type what you hear, one sentence at a time. Play it as often as you
        like, at 0.75× if you wish. The buttons under the field type the accented letters. Press Check, and every word is
        marked: correct, accents only, or wrong. At the end you see your totals. Capitals and punctuation do not matter.
      </p>
      <p>
        Signed in, each checked sentence is saved to your account, with what you typed. It changes no lesson progress.
        Without an account nothing is kept.
      </p>
    {/snippet}
    {@render section('dictation', 'dictation', 'A checked dictation sentence: each word is marked as correct, accents only or wrong, with the right sentence below.', dictationText)}

    {#snippet shadowingText()}
      <p>
        Press “Shadowing” at the top of a story. For each sentence, play the model, press Record and say it the same way,
        then press “Play both” to hear the model and yourself one after the other. Nothing is scored.
      </p>
      <p>
        Your browser may ask to use the microphone the first time. The recording stays in your browser and is never
        uploaded. It is gone when you move to another sentence or leave the page, and you need no account.
      </p>
    {/snippet}
    {@render section('shadowing', 'shadowing', 'A sentence in shadowing, with buttons to play it, to record, and to play the model and your recording.', shadowingText)}
  {/if}

  {#if paste}
    {#snippet pasteText()}
      <p>
        Under <a href="/read" class={link}>Read</a>, “<a href="/read/paste" class={link}>Read your own text</a>” takes any
        Hungarian text of up to 5,000 characters: a letter, a news article, a note from school. Paste it, press Read and
        tap a word. Above the text you see how many words it has, their levels and how many of them you know. It needs a
        free account, and you can have 30 texts read in an hour.
      </p>
      <p>
        A computer works the meanings out, so a meaning can be wrong. Your text is analysed by this site’s own language service on this site’s own server. It is not sent to any outside company or AI provider, not stored and not logged. So
        copy it from where you got it if you want to read it again. “Dictionary page” opens in a new tab, so that your text
        stays where it is.
      </p>
    {/snippet}
    {@render section('paste', 'paste', 'A pasted text with one word tapped: a box with its meaning, marked as worked out automatically.', pasteText)}
  {/if}

  {#if read}
    {#snippet reviewQueue()}
      <p>
        Native Hungarian speakers can check the course’s Hungarian. No sentence counts as verified until one of them has
        confirmed it. When an administrator has made your account a reviewer, “Review queue” appears under More.
      </p>
      <p>
        Each screen shows one sentence. Press <span lang="hu">Jó</span> (good), or
        <span lang="hu">Javítás kell</span> (needs a correction) and type the right sentence.
        <span lang="hu">Kihagyom</span> (skip) passes over one, and <span lang="hu">Visszavonás</span> (undo) takes back
        your last answer. For a sound clip the answers are <span lang="hu">Igen</span> (yes) and
        <span lang="hu">Nem</span> (no).
      </p>
    {/snippet}
    {@render section('review-queue', 'review-queue', 'The review queue on one sentence, with its English, a button to confirm it and one to correct it.', reviewQueue)}
  {/if}

  {#if practice}
    {#snippet hub()}
      <p>
        <a href="/practice" class={link}>Practice</a> has short drills on one point at a time, by level. Signed
        in, each shows your score for its point. After five answers on a point, “Suggested for you” lists
        drills for the points you find hardest, and Today may offer one too.
      </p>
      <p>You can use the drills without an account, but then your answers are not kept.</p>
    {/snippet}
    {@render section('practice', 'practice', 'The Practice page, with a suggested drill and your score for its point.', hub)}

    {#snippet drill()}
      <p>
        Open a drill to start a round of ten sentences. Type the word in brackets with the right ending,
        choose between the answers, or put the words in order. Your first answer counts. You then see the whole sentence, and can try
        again before you press “Next”.
      </p>
      <p>
        At the end you see your score and the sentences to look at again. “Another round” starts with the ones
        you got wrong, and adds new ones.
      </p>
    {/snippet}
    {@render section('drill', 'drill', 'A drill sentence answered correctly, with the whole sentence below it.', drill)}

    {#snippet byEar()}
      <p>
        <strong>Numbers, prices, clock times and dates by ear.</strong> Press “play”, then type what you heard
        in digits: 1500, 1 500 and 1.500 are all right, and a time can be 7:30 or 19:30.
        You can also write just the two numbers in words, like <span lang="hu">nyolc ötvenöt</span> (8:55). For a date, pick one of
        the four. Other questions go the other way: you see the digits and write the Hungarian words.
      </p>
    {/snippet}
    {@render section('by-ear', 'by-ear', 'A price heard and typed in digits, with the Hungarian words shown below it.', byEar)}

    {#if data.hints?.words.length}
      {#snippet sayIt()}
        <p>
          In the drills on sounds, after you say which word you heard, you can say it yourself. Press “Record”, say the
          word, and press “Stop”. If one sound came out as the other of the pair, you see which word it sounded like, and
          can play both. You need an account and a microphone.
        </p>
        <p>
          <strong>It is a hint, not a mark.</strong> A computer listens, and it can be wrong. No hint does not mean that
          everything was right. The only sounds it knows are <span lang="hu">{data.hints.words.join(', ')}</span>. On other words
          there is nothing to record. Nothing you say here is kept or counted, unless you press “Report this hint”: then the two words are saved with your report, never the recording.
        </p>
      {/snippet}
      {@render section('say-it', 'say-it', 'A word said aloud, with a hint that it sounded like the other word of the pair, and both clips to compare.', sayIt)}
    {/if}
  {/if}

  {#if grammar}
    {#snippet guide()}
      <p>
        <a href="/grammar" class={link}>Grammar</a> explains one point to a page: what it means, a table, and
        examples you can hear. Search by title, or pick a page by level.
      </p>
      <p>
        {#if practice}Under “Practise this” is a round of five sentences on the same point.{/if} A page links to
        the lessons that teach it, and each of those lessons links back under “Grammar”.
      </p>
    {/snippet}
    {@render section('grammar', 'grammar', 'A grammar page with its explanation and its table.', guide)}
  {/if}

  {#snippet checkpoints()}
    <p>
      Each level from A1 to B2 has a checkpoint: a short set of questions, opened from the level’s heading under
      <a href="/learn" class={link}>Learn</a>. Your first answer to each question counts, and 80% is a pass. You
      can take it as often as you like.
    </p>
  {/snippet}
  {@render section('checkpoints', 'checkpoint', 'The start of the A1 checkpoint.', checkpoints)}

  {#snippet canDo()}
    <p>
      <a href="/can-do" class={link}>What you can do</a> is a checklist for each level, with the lessons that
      practise each point. Signed in, tick what you can already do. It is your own judgement and changes nothing
      else.
    </p>
  {/snippet}
  {@render section('can-do', 'can-do', 'The A1 checklist with two points ticked.', canDo)}

  {#snippet write()}
    <p>
      Under <a href="/write" class={link}>Writing</a> there are short tasks for each level. Write your text in
      Hungarian, using the letter buttons for accents, and watch the word count. Then press Submit. You can send
      five texts a day, of up to 1,500 characters each, and they are kept so that you can read them again.
    </p>
    <p>
      A text also gets a spelling check when the spelling service is running. When AI feedback is on, mistakes are marked in your text: tap one to see
      the correction and the reason. Exam-style tasks also get an estimate on the five criteria the ECL exam
      marks. It is not an official mark, and the AI can be wrong. When AI feedback is off, you get a checklist and
      a model answer instead.
    </p>
  {/snippet}
  {#if !isSwitchedOff('/write')}
    {@render section('write', 'write', 'A marked text: a mistake picked out, with its correction and the reason.', write)}
  {/if}

  {#snippet examGuide()}
    <p>
      The <a href="/exams/about/which-exam" class={link}>exam pages</a> explain, in English, which exam each situation
      leads to, and the cultural knowledge exam, ECL, Origó and the citizenship exam. Each links the official pages and
      says when it was last checked. They are a study aid, not legal advice. You do not need an account to read them.
    </p>
  {/snippet}
  {#snippet culturalKnowledge()}
    <p>
      <a href="/exams/cultural-knowledge" class={link}>Study for the cultural knowledge exam</a> has the exam’s six topics.
      Each topic has a list of words with their meaning{#if read} and easy stories about it{/if}. Its practice quiz has 20 questions
      in Hungarian: tap “In English” for a translation, and check each answer to read why, with its source. You do not need an
      account for any of this. Signed in, “Add all to my review” puts a topic’s words in your review, or add them one by one. If your study
      plan is for this exam, the Today page leads you to the next topic, and to the mock exams once you have read every story.
    </p>
  {/snippet}
  {#snippet culturalMock()}
    <p>
      There are five <a href="/exams/cultural-knowledge#mocks" class={link}>mock exams</a> for the cultural knowledge exam,
      sat signed in. As in the real exam, you have 60 minutes for 12 questions, two on each topic, and pass with 16 of 30
      points. The types of question are our own choice, because the official ones are not published.
    </p>
    <p>
      While you sit one, everything in it is in Hungarian and nothing tells you whether an answer is right. Finish with
      “<span lang="hu">Befejezem a vizsgát</span>” (I finish the exam), then “<span lang="hu">Igen, befejezem</span>” (yes, I
      finish). The result is in English: your points, whether you passed, and why each answer is right. No question comes
      up in two of the mocks.
    </p>
    {#if data.citizenship}
      <p>
        <a href="/exams/citizenship" class={link}>Study for the citizenship exam</a> has the same parts: a word list{#if read}, stories{/if} and a practice quiz
        for each of that exam’s nine topics, and five mock exams, which you sit like the ones above. Only the 60 minutes
        are official there: the 18 questions, their types, the points and the pass mark are our own choice.
        {#if speaking}Its page also lists ten practice conversations for the oral part, which cover all 20 published pairs of questions.{/if}
      </p>
    {/if}
  {/snippet}
  {#snippet examPlan()}
    <p>
      Signed in, open the <a href="/exams/plan" class={link}>study plan</a>, choose an exam, the course level you want to
      reach and your exam date, and save. The lessons, stories, grammar pages and mock exams that are left are spread
      over the weeks until then, with the last two weeks kept for mocks while any is left (the date can be at most 1,095
      days ahead), and the page says about how many minutes a day
      that takes. If that is more than an hour a day, it names the first date that would do. After a placement test, only the lessons from your starting level on are counted. You can change or remove
      the plan at any time.
    </p>
  {/snippet}
  {#snippet examPace()}
    <p>
      While you have a plan, the Today page shows one line under the greeting, for example “On pace for 12 June”. It is
      worked out once a week. If a placement test changes your starting level, the comparison starts again from that day.
    </p>
  {/snippet}
  {#if !isSwitchedOff('/exams')}
    {@render section('exam-guide', 'exam-page', 'The page about the ECL exam: when it was checked, what the exam is and how it is passed.', examGuide)}
    {@render section('cultural-knowledge', 'cultural-topic', 'A topic of the cultural knowledge exam: its stories and its word list.', culturalKnowledge)}
    {@render section('cultural-mock', 'cultural-mock', 'A cultural knowledge mock exam being sat: the time left and the first questions, in Hungarian.', culturalMock)}
    {@render section('exam-plan', 'planner', 'The study plan: the goal, what is done, the minutes a day and the weeks.', examPlan)}
    <div class="mt-3 leading-relaxed">{@render examPace()}</div>
    <picture>
      <source media="(min-width: 768px)" srcset={screens['./screens/pace-line-1280.png']} width="1280" height="800" />
      <img src={screens['./screens/pace-line-390.png']} alt="The Today page with a line under the greeting saying how the study plan is going." width="390" height="844" loading="lazy" class="mx-auto mt-4 h-auto w-full max-w-xs rounded-lg border border-line shadow-md md:max-w-full" />
    </picture>
  {/if}

  {#snippet exams()}
    <p>
      <a href="/exams" class={link}>Mock exams</a> are timed practice papers, sat signed in. Each section has its
      own countdown, which keeps running if you close the page. Answers are saved as you give them, and at zero
      the section is handed in as it stands. A finished section cannot be opened again.
    </p>
    <p>
      There are three papers each at A2, B1 and B2 in the format of the ECL exam, with reading, writing, listening and
      speaking, and two short samples that show how it works. They are our own texts: Magyarul is not connected to ECL.
      A recording plays only as often as it says beside it, and a short answer needs its accents right.
    </p>
    <p>
      You see which answers were right only at the end. The result gives your points for each section, says whether each
      pass rule is met, and explains every question. The exam’s own page keeps your past attempts. A result is practice, not proof of a
      level.
    </p>
  {/snippet}
  {#snippet examWriting()}
    <p>
      In a writing section, type each text under the list of points to cover; the letter buttons give the accents,
      and the word count shows how far you are. When AI marking is on, your texts are sent to an AI provider after
      the exam and scored from 0 to 5 on the five criteria ECL marks writing on. That is an AI’s estimate, not an
      official mark. When it is off, the section is marked “Not scored” and the pass rules are applied to the other
      sections only: you get a self-check list and a model answer for each task, as in the picture.
    </p>
  {/snippet}
  {#if !isSwitchedOff('/exams')}
    {@render section('exams', 'exam-hub', 'The exams page: links to the exam guide and the study plan, then the mock exams with their levels.', exams)}
    {@render section('exam-writing', 'exams', 'A mock exam result: the writing section’s self-check list and model answer.', examWriting)}
  {/if}

  {#snippet speakingExam()}
    <p>
      A speaking section has three stages, as the ECL exam does: a warm-up, a conversation with another candidate,
      and a talk about four pictures. When the AI is on, it plays the examiner and the other candidate. Speak or
      type; what was heard is put in the box for you to correct first. {#if data.recordingNotice}{data.recordingNotice}{/if} Only what you type, correct or confirm as what
      you said is read when the talk is marked, so a mishearing is never held against you. Afterwards you can ask for comments on your grammar, words, style and whether you got
      your message across. Pronunciation and fluency are not assessed, because they cannot be judged from text.
      When the AI is off, as in the picture, the section is practice: record yourself, play it back, check yourself
      against a list and a sample answer. It is then not scored and not counted.
    </p>
  {/snippet}
  {#if !isSwitchedOff('/exams')}
    {@render section('exam-speaking', 'exam-speaking', 'The speaking section of a mock exam as self-practice: a notice that it is not scored, the stage and its clock.', speakingExam)}
  {/if}

  {#snippet tutor()}
    <p>
      The <a href="/tutor" class={link}>tutor</a> is an AI that answers questions about Hungarian. It is told your
      level, from your placement result and the lessons you have finished, and the skills you find hardest. It
      can be wrong. When it is switched off, or the site’s budget for the month is used up, its page says so.
      Everything else works without it.
    </p>
  {/snippet}
  {@render section('tutor', 'tutor', 'The tutor’s answer to a question about Hungarian.', tutor)}

  {#snippet explain()}
    <p>
      Signed in, an answer that is wrong or has its accents wrong gets an “Explain this” button under the
      exercise, in lessons and checkpoints. It says what was wrong, shows the correct form, gives the rule and
      one more example. “Ask a follow-up” takes the explanation to the tutor, where you can ask more.
    </p>
    <p>
      The button is there only while the AI tutor is switched on. An explanation counts towards your daily
      limit of tutor messages, and is not saved.
    </p>
  {/snippet}
  {@render section('explain', 'explain', 'A fill-in exercise answered without its accent, with the Explain this button and the explanation under it.', explain)}

  {#snippet speak()}
    <p>
      <a href="/speak" class={link}>Speak</a> lists everyday situations, such as ordering a coffee. Open one, and
      with an account, answer the other person in Hungarian: type, using the letter buttons for accents, or press
      “Speak your reply”. What was heard is put in the box for you to correct before you send it. “Hints” shows
      useful phrases. The speaker button reads a line aloud in the voice you chose; when that is not available,
      the page says so and the text is still there.
    </p>
    <p>
      The other person is played by an AI. When you finish, you get your goals, up to three corrections and some
      words you can add to your review. When the AI is switched off, the page says so: you can still study each
      situation’s phrases and do the written dialogues in the lessons.
    </p>
  {/snippet}
  {#if !isSwitchedOff('/speak')}
    {@render section('speak', 'speak', 'A conversation at a café: the other person greets you and asks what you would like, and you order a coffee.', speak)}
  {/if}

  {#snippet signIn()}
    <p>
      A passkey signs you in with your fingerprint, face or screen lock. To add one, open
      <a href="/account" class={link}>your account</a>, type your password under “Confirm it is you”, name the
      device and press “Add a passkey”. From then on, press “Use a passkey” when you sign in. Your password
      keeps working.
    </p>
    <p>
      Recovery codes are for the day you lose your password. Create them in the same place and save them: they
      are shown once. Each one signs you in once, under
      <a href="/login/recovery" class={link}>Use a recovery code</a>, and lets you choose a new password.
    </p>
    <p>
      No codes? <a href="/forgot" class={link}>Ask for a new password</a>. It is sent by hand, usually within a
      day or two, and it removes your passkeys and recovery codes.
    </p>
    <p>
      If someone signs out, or in to another account, in another tab, the tabs still open change to that
      account and say so. A page where you have typed something waits for you to copy it, and saves nothing
      until you press “Load the page again”.
    </p>
  {/snippet}
  {@render section('sign-in', 'sign-in', 'The account page with one passkey, named My phone, and the form to add another.', signIn)}

  {#snippet account()}
    <p>
      At the end of <a href="/account" class={link}>your account</a> page, “Export my data” downloads what is
      stored about you as one file, without the secrets you sign in with. “Delete my account” asks once more,
      then removes the account and all its data from the site for good. It can remain in
      <a href="/about#backups" class={link}>backup copies</a> for a year or longer.
    </p>
  {/snippet}
  {@render section('account', 'account', 'The end of the account page, with the export and delete buttons.', account)}

  {#snippet changelog()}
    <p>
      Open the <a href="/changelog" class={link}>Changelog</a> at the bottom of any page to see what’s new.
      For a week after a release, “What’s new” on Today takes you straight to the latest entry.
    </p>
  {/snippet}
  {@render section('changelog', 'changelog', 'The changelog with dated updates, newest first.', changelog)}

  {#snippet credits()}
    <p>
      <a href="/credits" class={link}>Credits</a> lists the outside sources the course uses, with their
      licences. What the site stores about you is on <a href="/about" class={link}>About, privacy and data</a>.
      Both are linked at the bottom of every page.
    </p>
  {/snippet}
  {@render section('credits', 'credits', 'The credits page, a table of sources and licences.', credits)}
</main>
