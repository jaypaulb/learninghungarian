<script lang="ts">
  import Meta from '#lib/seo/Meta.svelte';
  import { LANGUAGES, OFFLINE, OFFLINE_REVIEWS, isSwitchedOff } from '#lib/features.ts';
  let { data } = $props();
</script>

<Meta title="About, privacy and data · Magyarul" description="What Magyarul is, how its Hungarian lessons are checked, and what it stores about you." path="/about" />

<main class="mx-auto max-w-3xl px-4 py-8 md:px-8">
  <h1 class="text-2xl font-bold text-action">About, privacy and data</h1>

  <section class="mt-6 space-y-3 leading-relaxed">
    <h2 class="text-lg font-semibold text-heading">What this is</h2>
    <p>
      Magyarul is a free Hungarian course from the alphabet to B2, with the first lessons at C1, built as a personal project. It
      is open source, so you can read how it works and suggest changes.
    </p>
  </section>

  <section class="mt-8 space-y-3 leading-relaxed">
    <h2 class="text-lg font-semibold text-heading">How the lessons were made</h2>
    <p>
      Lessons are drafted by an AI model, then checked line by line by a second, independent model
      against published grammars. That catches many errors, not all. Native speakers can confirm the
      Hungarian one sentence at a time: a lesson is labelled “verified by a native speaker” only when
      every Hungarian sentence it has in the review queue has been confirmed as it now reads. Until
      then it says “AI-drafted, provisional”. Each lesson lists its sources, and “Suggest a
      correction” on any lesson goes straight to the author.
    </p>
  </section>

  <section id="verified" class="mt-8 space-y-3 leading-relaxed">
    <h2 class="text-lg font-semibold text-heading">What “verified by a native speaker” covers</h2>
    <p>
      Every Hungarian sentence and exercise on the page, as it now reads and with the English shown
      with it, has been confirmed. Not included: single words and short phrases quoted in the
      explanations, the wrong choices of an exercise, and on a grammar page the practice round,
      whose sentences are put together as you practise.
    </p>
  </section>

  <section class="mt-8 space-y-3 leading-relaxed">
    <h2 class="text-lg font-semibold text-heading">What we store</h2>
    <ul class="list-disc space-y-1 pl-5">
      <li>Your email address and a hashed (scrypt) password, to identify your account. We never see or store your actual password. A cookie keeps you signed in for 30 days. A second one holds a code that stands for your account, so that a page left open in another tab notices when a different account signs in; it does not contain your email address, cannot be used to sign in, and is removed when you sign out. We only email you if you ask for a password reset, and we store when you asked and when it was dealt with.</li>
      <li>If you add a passkey: the name you gave it, its public key and identifier, how your browser reaches it, how often it has been used if the device counts that, and when it was added and last used. Your fingerprint, face or screen lock never leaves your device. While you add or use one, we keep a random number for five minutes, and clear it away the next time anyone uses a passkey.</li>
      <li>If you create recovery codes: a scrypt hash of each, and when it was used. We cannot show you the codes again. After you use one, a cookie lets you choose a new password for 15 minutes.</li>
      <li>Before you change passkeys or recovery codes we ask for your password or a passkey again. A cookie remembers that for 10 minutes. If you ask us for a new password, setting it signs you out everywhere and removes your passkeys and recovery codes, so that anyone else who had got in is locked out.</li>
      {#if !isSwitchedOff('/classes')}<li>Classes are for ages 16 and up. We store the teacher, class name, private join code, assigned lessons and stories and due dates. The code is left out of downloads. We store your membership and the nickname you choose. Your teacher sees only that nickname, completion and first-try accuracy for work assigned to the class, including earlier results. Leaving removes your membership and ends access. Deleting your account removes your memberships and any classes you teach, including their assignments and member lists.</li>{/if}
      <li>Your progress: which lessons you opened, completed, and the result of each answer, in lessons, in practice drills, about stories, in a story’s dictation and in the topic quizzes for the cultural knowledge exam and the citizenship exam. For a dictation and a topic quiz the answer you gave is kept too, also what you typed. Individual answers are stored, with the time you gave them, so that review scheduling and progress can be worked out.</li>
      <li>Your review schedule for each word, and every review of it: when, and how well you knew it, and whether a word you keep getting wrong has been set aside.{#if OFFLINE_REVIEWS} We keep the schedule before each review so we can put delayed answers in order.{/if}</li>
      <li>The words and phrases you have added to your review, the words you have marked as known, and, for a word you have met or looked up while reading, how many times and in which meaning.</li>
      <li>Not a text you paste to read. It is analysed by this site’s own language service on this site’s own server. It is not sent to any outside company or AI provider, not stored and not logged.</li>
      <li>Each story you open: whether you have finished it, how far you got, and when you first finished it.</li>
      <li>Daily activity totals: for each day (in UTC) on which you do something here, how long you were at work (an answered exercise counts as a minute, a review as a quarter of one, a finished story as its reading time, and a session from the Today page as the time you spent in it), the lessons, stories and drill rounds you completed, and the reviews and exercises you did in sessions. From these your Today and progress pages are made, and the site’s owner sees counts over all learners, without names or addresses: how many signed up, how many came back, and how much was done. While a session is open, your browser tab holds its plan and the times you were at work, until you close the tab. A calendar reminder you download is made on request and not recorded.</li>
      <li>A score for each grammar point and topic: how many answers you gave, how many were right, and how well the recent ones went.</li>
      <li>Each mock exam you start: when, the paper as you saw it, your answers, how often you played each recording, and the result, including the AI’s corrections and scores for a written text if it marked it. For a speaking part also what you typed or corrected and what the AI examiner and other candidate said, as text, with the AI’s comments. While an AI is switched on, {#if data.recordingNotice}the text is sent to the AI model. {data.recordingNotice} With no AI, a recording never leaves your device.{:else}a recording you make there is turned into text on this site’s own server and not kept, and the text is sent to the AI model; with no AI, a recording never leaves your device.{/if} While you sit one, your browser tab also holds any answer that has not reached us yet, so that reloading the page does not lose it, until it arrives or you close the tab.</li>
      <li>Each text you send on the writing pages: which task, what you wrote, when, the words the spelling check did not know, and the AI’s corrections and scores if it marked the text.</li>
      <li>Any preferences you set for your account (your study plan’s exam, level and date{#if LANGUAGES} and the language of the explanations{/if} among them), the latest result and date of your placement test, and the statements you tick on the can-do list. If you take the test without signing in, the result stays in your browser.</li>
      <li>Each conversation you practise: the situation, what you and the other side said, when, and the feedback. It is kept until you delete your account. Recordings of your voice are not kept.</li>
      <li>If you are a reviewer: that you are one, and for each sentence you judged, the sentence, your verdict, any correction and note, and when. If you delete your account, your notes are deleted with it. Your verdicts and corrected sentences stay, without your name or account, because they are about the Hungarian; so write nothing about yourself in a corrected sentence.</li>
      <li>Messages you send with “Suggest a correction”, and how many tutor and other AI requests you make per day, of which kind and how long they were.</li>
      <li>For each day (in UTC), how many characters were sent to be spoken because you asked to hear a line; not which lines.</li>
    </ul>
    <p>
      We do not sell data, show ads or track you across other sites. You can download everything we
      hold except {#if !isSwitchedOff('/classes')}private class codes and {/if}what proves who you are when you sign in (your password’s hash, sessions, passkeys and recovery codes), or delete your account and all of it (except what a reviewer’s list entry above says stays), on your <a href="/account" class="text-action underline">account page</a>.
    </p>
  </section>

  <section id="backups" class="mt-8 space-y-3 leading-relaxed">
    <h2 class="text-lg font-semibold text-heading">Backups</h2>
    <p>
      Every night we copy the database, so that a fault does not lose your progress. That copy is encrypted before it goes to
      a storage company, which cannot read it. We keep the last 14 nightly copies and eight weekly ones, and a copy we
      remove stays in the storage company’s trash for about a month.
    </p>
    <p>
      The server the site runs on is also backed up as a whole, with everything else on it: snapshots on the server, a
      nightly copy on a second machine of the site’s owner, and nightly copies with the same storage company, some of them
      not encrypted by us. A copy of the database is also made before each update of the site and kept the same way. These
      routines keep data for months and have no removal date of their own for one account. So what you delete is gone from
      the site at once, but can remain in a backup for a year or longer. We use copies only to repair the site.
    </p>
  </section>

  <section class="mt-8 space-y-3 leading-relaxed">
    <h2 class="text-lg font-semibold text-heading">Without an account</h2>
    <p>
      When you answer exercises without signing in, your browser keeps a list of them on your device:
      which exercise, whether the answer was right, nearly right (accents) or wrong, for a flashcard whether
      you found it hard or easy, when you gave it,
      and a random number that stops it being counted twice. What you typed is not kept. The list
      holds at most 2,000 answers, and the oldest go first. Your browser also notes, until you close
      the tab, that you have been invited to create an account. We do not receive the list while you are
      signed out. When you read stories without signing in, your browser also keeps how often you have met each word, so
      that its English can step back; that list is never sent to us. Signed in or not, it remembers after how many times you want
      a word’s English hidden. Answers to practice drills, a story’s dictation and a topic quiz are not kept at all when you are signed out. Visits are still counted, as described below.
    </p>
    <p>
      The list is sent to us only when you create an account or sign in on this device. A new account,
      or one with no answers yet, gets it straight away. An account that already has answers asks you
      first, and you can add the list or discard it. Once added or discarded, or when you sign out or
      delete your account, it is removed from your device. Clearing your browser’s data for this site
      removes it too.
    </p>
    <p>
      So that the list cannot pass to someone else, your browser also notes the number of the first
      account that signs in while there is a list, and whether it chose to add it. Only that account
      can receive the list. Signing out or deleting an account sets a cookie that tells your browser
      to clear the list; it is removed as soon as that is done, and lasts 30 days at most.
    </p>
  </section>

  <section class="mt-8 space-y-3 leading-relaxed">
    <h2 class="text-lg font-semibold text-heading">What your device keeps for use without a connection</h2>
    {#if OFFLINE}<p>
      Your browser keeps this site’s own scripts, fonts and icons. It keeps a lesson or a story only if you press “Save for
      offline”: the page as you saw it, which includes your email address if you were signed in, its recordings and pictures, and the
      <a href="/offline" class="text-action underline">list of what you saved</a>.{#if OFFLINE_REVIEWS} Saving Review includes the cards and their schedules.{/if} Pages saved in one account are never
      shown to another, and are removed when another account signs in. What you save without an account becomes the
      account’s that signs in next.
    </p>{/if}
    <p>
      Signed in, your browser {#if OFFLINE}also {/if}keeps each answer, review and finished story until our server has confirmed it: what it was about,
      the result, the time, the number of your account and a random number that stops it being counted twice. If your session ends
      in the meantime, it is kept until you sign in again.
      All of this is removed when you sign out{#if OFFLINE}, delete your account or press “Remove everything” on that list{:else} or delete your account{/if}.
      Signing out sets a cookie for it, which is removed as soon as that is done.
    </p>
  </section>

  <section class="mt-8 space-y-3 leading-relaxed">
    <h2 class="text-lg font-semibold text-heading">Counting visits</h2>
    <p>
      To see whether changes help, we count visits with Umami, which runs on this project’s own
      server, so nothing goes to another company. It sets no cookies. It records the page opened,
      the site you came from, your browser, system, screen size, language and country. Your IP
      address is used to work out the country and to tell visits apart, and is not stored.
    </p>
    <p>
      It also counts a few actions: creating an account, starting and finishing a lesson (with the
      lesson’s name), opening and finishing a story (with the story’s name), and starting a review. These never include your email address, an account
      number or anything you typed. If your browser sends “Do Not Track”, nothing is counted.
    </p>
  </section>

  <section class="mt-8 space-y-3 leading-relaxed">
    <h2 class="text-lg font-semibold text-heading">The tutor, writing, conversations and speaking practice</h2>
    <p>
      Questions you type to the tutor are sent to an AI provider (Anthropic) to produce an answer, so
      don’t put anything private in one. The tutor is also told your level and the skills you find
      hardest. When you press “Explain this” under an exercise, the exercise, your answer to it and your
      level are sent the same way; the explanation is not saved. When AI feedback on writing is switched
      on, the task and the text you send are sent to the same provider to be marked, without your email
      address or name. Its corrections can be wrong, and its scores are not an exam mark. The same goes for the
      writing section of a mock exam: your texts are sent only if the page told you so when you started that section. Speaking practice needs an account: without one, the
      microphone is not switched on and no recording leaves your device. Shadowing on a story needs none: its recording stays in
      your browser and is never uploaded. {#if data.recordingNotice}
        {data.recordingNotice} In lessons we save only the result.
      {:else}
        Signed in, your recording is turned into text by a speech model running on this site’s own server.
        The recording is not kept; only the result is saved.
      {/if} {#if data.pronunciation}When you say a word in the sound drills, that recording is not turned into text. It goes
        only to a second speech model on this site’s own server, which listens to one sound and may give you a hint. The
        recording of a speaking exercise goes there too, beside being turned into text. The second model keeps no
        recording, and we do not save the hint. The one exception: if you press “Report this hint” and send the form, what
        the hint said (the word, the sound, and which exercise it was) is saved with your report.
      {/if} In conversation practice, your lines, as you send them, and the lines before
      them are sent to the same AI provider to play the other person and to write your feedback (the same
      goes for your lines in the speaking part of a mock exam), so
      don’t say anything private there either: personal details you type or say in a line go to it as written. Your email address is not sent with them. When you press the speaker button beside a line, or have
      replies played aloud, the text of that line is sent to ElevenLabs, which speaks it. It is sent as it is, so
      anything personal in the line goes with it and stays in the sound, which we keep so that the same line need
      not be sent again. Your name, email address and account are not attached to either. The tutor,
      conversation practice and spoken replies are limited per person and per day.
    </p>
  </section>

  <section class="mt-8 space-y-3 leading-relaxed">
    <h2 class="text-lg font-semibold text-heading">The voices{LANGUAGES ? ' and the language of the explanations' : ''}</h2>
    <p>
      The spoken audio is synthetic, made with ElevenLabs, and so are the replies you have read aloud in a
      conversation. You can switch between a female and a male
      voice in the header; your voice and theme choices are remembered in this browser only. Synthetic voices can slip
      on stress or rhythm, so treat them as a guide, not a native speaker.
    </p>
    {#if LANGUAGES}<p>
      Explanations and menus can also be shown in German, which a machine translated and no native speaker has checked yet. A
      cookie remembers the language you choose in this browser for a year, and your account does too if you have one. A
      second one holds the language shown now, so that without a connection the site speaks it, and a page saved in another language says so.
      “Explain this” then gets the exercise as you see it, and is asked to answer in that language.
    </p>{/if}
    <p>
      The other sources the course is built on, and their licences, are on the
      <a href="/credits" class="text-action underline">credits page</a>.
    </p>
  </section>
</main>
