/**
 * One step on the signed-in home page. `load` in routes/+page.server.ts returns them in the order
 * to do them; the first gets the large button. To add a step, add a card to that array.
 */
export type TodayCard = {
  id: string;
  title: string;
  /** The link's text: what the learner opens. */
  action: string;
  href: string;
};
