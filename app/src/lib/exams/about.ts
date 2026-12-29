// The public exam pages. Every statement is from docs/exams/claims.md and carries its number there;
// about.test.ts fails on a number the file does not have, and if `CHECKED` differs from its date.

export type Statement = { text: string; claims: number[] };
export type AboutPage = {
  slug: string;
  title: string;
  description: string;
  sections: { heading: string; statements: Statement[]; links?: [label: string, url: string][] }[];
  links: [label: string, url: string][];
};

const C1 = 'https://oif.gov.hu/factsheets/hungarian-cultural-knowledge-exam';
const C2 = 'https://njt.jog.gov.hu/jogszabaly/2024-35-20-22';
const C3 = 'https://kormanyhivatalok.hu/sites/default/files/2025-01/magyar-kulturalis-ismereti-vizsga-tajekoztato.pdf';
const C6 = 'https://kormanyhivatalok.hu/sites/default/files/2026-09/kiv_segedanyag_bfkh_honlapra_aug.pdf';
const Z1 = 'https://njt.jog.gov.hu/jogszabaly/1993-55-00-00';
const Z3 = 'https://kormanyhivatalok.hu/sites/default/files/2026-02/alkotmanyos-alapismeretek-vizsga-tajekoztato-2026.pdf';
const Z2 = 'https://njt.jog.gov.hu/jogszabaly/1993-125-20-22';
const Z4 = 'https://kormanyhivatalok.hu/sites/default/files/2026-02/alkotmanyos-alapismeretek-vizsga-tetelsor.pdf';
const O1 = 'https://www.onyc.hu/magyar-mint-idegen-nyelv-vizsga/';

const s = (text: string, ...claims: number[]): Statement => ({ text, claims });

export const ABOUT_PAGES: AboutPage[] = [
  {
    slug: 'which-exam',
    title: 'Which exam do I need?',
    description: 'The situations that lead to a Hungarian exam, with the official page for each.',
    sections: [
      {
        heading: 'You are applying for a national or EU residence card',
        statements: [s('Since 1 January 2025, applicants for these cards must pass the cultural knowledge exam, written in Hungarian, unless they are exempt. The rules we read for the cards do not ask for a language certificate or name a language level.', 1, 2, 19)],
        links: [['Official page: the cultural knowledge exam', C1]]
      },
      {
        heading: 'You are applying for citizenship by ordinary naturalisation',
        statements: [s('Ordinary naturalisation requires an exam in basic constitutional knowledge, taken in Hungarian, unless the law exempts you. It is a different exam from the cultural knowledge exam for residence cards.', 13, 17)],
        links: [['Official notice: the constitutional basics exam', Z3]]
      },
      {
        heading: 'You are applying for citizenship by simplified naturalisation, because an ancestor was a Hungarian citizen',
        statements: [s('This route does not require the constitutional basics exam. It does require knowledge of Hungarian, and the law does not name a level or a certificate.', 18, 20)],
        links: [['The citizenship law (in Hungarian)', Z1]]
      },
      {
        heading: 'You are married to a Hungarian citizen',
        statements: [s('It depends on how long, and on your case. After at least ten years of marriage, or five with a child born to you both, there is a route without the exam that asks for knowledge of Hungarian. The route after at least three years of valid marriage and three years of continuous residence in Hungary before applying includes the exam.', 20)],
        links: [['The citizenship law (in Hungarian)', Z1]]
      },
      {
        heading: 'You want a certificate of your Hungarian for work, study or yourself',
        statements: [s('ECL and Origó both offer exams in Hungarian. Ask whoever wants the certificate which one, and which level, they accept.', 22, 30)],
        links: [['ECL: exam structure', 'https://eclexam.eu/exam-structure/'], ['Origó: Hungarian as a foreign language', O1]]
      },
      {
        heading: 'Which level to aim for',
        statements: [s('We think B2 is a good goal for living and working in Hungarian, and it is this course’s goal. It is not a legal requirement for the residence cards.', 21)]
      }
    ],
    links: [['Official page: the cultural knowledge exam', C1], ['The citizenship law (in Hungarian)', Z1]]
  },
  {
    slug: 'cultural-knowledge',
    title: 'The cultural knowledge exam',
    description: 'Who takes the Hungarian cultural knowledge exam for residence cards, what is in it, what it costs.',
    sections: [
      {
        heading: 'Who takes it',
        statements: [
          s('Since 1 January 2025, applicants for a national residence card or an EU residence card must pass a cultural knowledge exam, written in Hungarian.', 1),
          s('Some people are exempt: anyone who has already passed it in another aliens policing procedure, children under 14, and people placed under guardianship by a final court judgment. It is also not required for a national residence card issued in the national interest.', 2),
          s('The authority says it cannot exempt anyone for other personal reasons, such as advanced age, origin, family ties or qualifications.', 3)
        ]
      },
      {
        heading: 'What is in it',
        statements: [
          s('The exam has 12 questions, two on each of six topics, and lasts 60 minutes. You need 16 of 30 points.', 4),
          s('The six topics are: national symbols and holidays; key events in Hungarian history; major figures in European and Hungarian literature and music; Parliament, the President and the Government; the rights and duties of citizens; Europe and Hungary in everyday life.', 5),
          s('The official notice does not say what types of question the exam uses.', 12),
          s('There is a free official study guide, in Hungarian.', 11)
        ]
      },
      {
        heading: 'Applying, cost and resits',
        statements: [
          s('You apply to the Budapest Government Office, and the exam is always in Budapest.', 7),
          s('Each sitting costs 20,000 forints.', 6),
          s('Once your application is complete and paid, the office tells you the date in writing at least 15 working days before.', 8),
          s('After three failed attempts, an application for another exam is refused.', 9),
          s('If you miss the exam through your own fault and do not send an officially stamped justification by the second working day after it, you lose the fee and the exam can be graded as failed.', 10)
        ]
      }
    ],
    links: [['Official page: the cultural knowledge exam', C1], ['Government Decree 35/2024 (in Hungarian)', C2], ['Government Office notice (in Hungarian)', C3], ['Official study guide (in Hungarian)', C6]]
  },
  {
    slug: 'ecl',
    title: 'The ECL exam in Hungarian',
    description: 'ECL levels, modules, pass rules and the 2027 dates, from the official pages.',
    sections: [
      {
        heading: 'What it is',
        statements: [
          s('ECL offers general exams in Hungarian at A2, B1, B2 and C1. In Hungary they are state-accredited.', 22),
          s('The exam has four modules: reading, writing, listening and speaking.', 23),
          s('You take the speaking exam in pairs, or in a group of three if the number of candidates is odd.', 24),
          s('You can use a printed general dictionary in the writing module only.', 28)
        ]
      },
      {
        heading: 'Passing',
        statements: [
          s('In Hungary, the state-recognised certificate needs at least 40% in each module and an average of at least 60%, all in the same exam session. Since September 2026 the international certificate in Hungarian needs at least 60% in each.', 26),
          s('Outside Hungary, since August 2026, you need at least 60% in each module.', 25)
        ]
      },
      {
        heading: 'Dates in 2027',
        statements: [
          s('Hungarian is offered in June and November. Reading, writing and listening are on 11 June and 19 November for A2, B1 and C1, and on 12 June and 20 November for B2. The speaking exam has its own dates around these.', 27),
          s('Registration closes on 13 May and 22 October. These dates can change.', 27)
        ]
      }
    ],
    links: [['ECL: exam structure', 'https://eclexam.eu/exam-structure/'], ['ECL: passing in Hungary (in Hungarian)', 'https://ecl.hu/a-sikeres-vizsga/'], ['ECL: exam regulations', 'https://eclexam.eu/exam-regulation/'], ['ECL: exam dates', 'https://eclexam.eu/exam-dates/']]
  },
  {
    slug: 'origo',
    title: 'The Origó exam in Hungarian',
    description: 'Origó’s levels, who may take it, and the change of format in 2027.',
    sections: [
      {
        heading: 'A change in 2027',
        statements: [s('Origó’s exam in Hungarian as a foreign language changes in 2027. The present format is offered for the last time in February 2027. From June 2027 there is only the Origó MONO format.', 29)]
      },
      {
        heading: 'Levels and who can take it',
        statements: [
          s('The accredited levels in Hungarian are B1, B2 and C1. The A2 exam is not accredited.', 30),
          s('Only people who are not Hungarian citizens can take it. The minimum age is turning 14 in the year of registration.', 31)
        ]
      }
    ],
    links: [['Origó: Hungarian as a foreign language (in Hungarian)', O1]]
  },
  {
    slug: 'citizenship',
    title: 'The citizenship exam',
    description: 'The exam in basic constitutional knowledge: who takes it, who is exempt, what it costs.',
    sections: [
      {
        heading: 'Who takes it',
        statements: [
          s('Ordinary naturalisation requires an exam in basic constitutional knowledge, taken in Hungarian, unless the law exempts you.', 13),
          s('The law exempts, among others, people aged 60 or over when they apply, and people who gained a qualification at a school or university that teaches in Hungarian.', 15),
          s('Simplified naturalisation, for example for people with an ancestor who was a Hungarian citizen, does not require this exam. It does require knowledge of Hungarian.', 18)
        ]
      },
      {
        heading: 'The exam',
        statements: [
          s('It has a written and an oral part, and you must pass both. The examining board can excuse someone from one part because of a physical disability, on a medical certificate.', 14),
          s('Both parts are on the same day: the written part from 9:00 to 10:00, then the oral exams. You get at least 30 minutes to prepare for the oral part.', 33),
          s('The nine topics are: Hungary’s place in the region, Europe and international organisations; national symbols and holidays; turning points in Hungarian history; leading Hungarians in art, music and science; Hungarian literature; the main institutions of the Fundamental Law; public administration; basic rights and duties; Hungarian citizenship.', 32),
          s('The Budapest Government Office publishes 20 pairs of questions. The official pages do not say how the written part is built or marked, or how the pairs are given out.', 34, 35),
          s('This is a different exam from the cultural knowledge exam for residence cards.', 17)
        ]
      },
      {
        heading: 'Applying, cost and resits',
        statements: [
          s('You apply to the Budapest Government Office for a date it has published. The form and the copies must arrive at least five working days before that date, and at most 25 people can sit the exam on one day.', 36),
          s('In 2026 the fee was 161,400 forints. It is half of the monthly minimum wage, so it changes.', 16),
          s('If you fail only one part, you can repeat that part on another date for half the fee.', 37),
          s('The office runs free one-day preparation sessions. You have to register for them.', 38)
        ]
      }
    ],
    links: [['Official notice for 2026 (in Hungarian)', Z3], ['The 20 published pairs of questions (in Hungarian)', Z4], ['Government Decree 125/1993 (in Hungarian)', Z2], ['The citizenship law (in Hungarian)', Z1]]
  }
];
