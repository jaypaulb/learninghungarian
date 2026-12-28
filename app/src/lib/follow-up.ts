// An explanation on its way to the tutor page. Kept in memory only: history state would outlive the
// visit and come back with a restored session, on a computer that others use.
let pending: { text: string; account: string } | null = null;

export function handOver(text: string, account: string) {
  pending = { text, account };
}

/** Once, and only for the account that asked. */
export function takeOver(account: string | undefined): string | null {
  const taken = pending;
  pending = null;
  return taken && taken.account === account ? taken.text : null;
}
