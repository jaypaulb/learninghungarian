<script lang="ts">
  import { CHECKED_NAME, RECHECKED_NAME } from './labels';
  // What every mock exam page says (docs/exams/claims.md).
  const OFFICIAL = {
    cultural: [['Official page: the cultural knowledge exam', 'https://oif.gov.hu/factsheets/hungarian-cultural-knowledge-exam']],
    ecl: [
      ['Official page: ECL exam structure', 'https://eclexam.eu/exam-structure/'],
      ['Official page: passing ECL in Hungary', 'https://ecl.hu/a-sikeres-vizsga/']
    ]
  };
  let { kinds }: { kinds: (keyof typeof OFFICIAL)[] } = $props();
</script>

<aside class="mt-8 rounded-lg border border-line bg-card p-4 text-sm text-text-muted" data-testid="exam-notice">
  <p>
    This page is a study aid, not legal advice. These mocks are not the official exam, and a result here is not proof of a
    level. Rules change, so check the official pages. Facts last checked on {kinds.length === 1 && kinds[0] === 'ecl' ? RECHECKED_NAME : CHECKED_NAME}.
  </p>
  <ul class="mt-2 space-y-1">
    {#each kinds.flatMap((k) => OFFICIAL[k]) as [label, url]}
      <li><a href={url} rel="external" class="max-md:inline-flex max-md:min-h-11 max-md:items-center text-action underline">{label}</a></li>
    {/each}
  </ul>
</aside>
