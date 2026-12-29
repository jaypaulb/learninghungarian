// What a paper says while it is being sat. The exams with a study track are only in Hungarian, and so are their mocks.
const count = (n: string, one: string, many: string) => `${n} ${n === '1' ? one : many}`;

export const RUN_TEXT = {
  en: {
    title: '', // the section's own
    late: 'The section had already closed, so your last answers arrived too late and were not counted.',
    question: (n: number) => `Question ${n}`,
    points: (p: string) => count(p, 'point', 'points'),
    choose: 'choose',
    yourAnswer: 'your answer',
    choice: 'Choose…',
    timeLeft: 'Time left',
    oneMinute: 'One minute left.',
    fiveMinutes: 'Five minutes left.',
    loading: 'Loading. You can answer in a moment; the clock is already running.',
    noScript: 'Answering needs JavaScript: turn it on and reload the page.',
    notCounted: 'This section had already closed, or you are signed in to another account, so your last answer was not counted.',
    stale: 'A newer answer from another tab is the one saved.',
    showSaved: 'Show what is saved',
    unsaved: 'Your last answer is not saved yet. Check your connection.',
    timeUp: 'Time is up. Handing in…',
    noReturn: 'A finished section cannot be opened again.',
    finish: 'Finish section',
    yesFinish: 'Yes, finish this section',
    keepWorking: 'Keep working'
  },
  hu: {
    title: 'Kérdések',
    late: 'Az utolsó válaszai a vizsga lezárása után érkeztek, ezért nem számítottuk be őket.',
    question: (n: number) => `${n}. kérdés`,
    points: (p: string) => `${p} pont`,
    choose: 'válasszon',
    yourAnswer: 'az Ön válasza',
    choice: 'Válasszon…',
    timeLeft: 'Hátralévő idő',
    oneMinute: 'Egy perc van hátra.',
    fiveMinutes: 'Öt perc van hátra.',
    loading: 'Betöltés. Hamarosan válaszolhat; az idő már telik.',
    noScript: 'A válaszadáshoz JavaScript szükséges: kapcsolja be, és töltse be újra az oldalt.',
    notCounted: 'A vizsga már lezárult, vagy másik fiókkal jelentkezett be, ezért az utolsó válaszát nem számítottuk be.',
    stale: 'Egy másik lapon újabb választ adott. Ezt mentettük el.',
    showSaved: 'Az elmentett válaszok megjelenítése',
    unsaved: 'Az utolsó válasza még nincs elmentve. Ellenőrizze az internetkapcsolatot!',
    timeUp: 'Lejárt az idő. A válaszok beküldése folyamatban…',
    noReturn: 'A befejezett vizsgát nem lehet újra megnyitni.',
    finish: 'Befejezem a vizsgát',
    yesFinish: 'Igen, befejezem',
    keepWorking: 'Tovább dolgozom'
  }
};
export type RunText = typeof RUN_TEXT.en;
