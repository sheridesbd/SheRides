// Several SheRides tabs see the same update; only one of them should ring or show it.
const KEY = "sherides-alerted";

function claimNow(id: string) {
  try {
    const seen: string[] = JSON.parse(localStorage.getItem(KEY) || "[]");
    if (seen.includes(id)) return false;
    localStorage.setItem(KEY, JSON.stringify([...seen, id].slice(-200)));
  } catch {
    /* Storage blocked: show it rather than lose it. */
  }
  return true;
}

export async function claimAlert(id: string): Promise<boolean> {
  const locks = (navigator as Navigator & { locks?: LockManager }).locks;
  return locks ? locks.request(`${KEY}:${id}`, () => claimNow(id)) : claimNow(id);
}
