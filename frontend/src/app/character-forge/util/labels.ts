/** `innerMuzzle` → "Inner muzzle", `big_cat` → "Big cat". */
export function humanise(id: string): string {
  const words = id.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase();
  return words ? words[0].toUpperCase() + words.slice(1) : id;
}

/** `tail_wolf_bushy_01` in the tail slot → "Wolf bushy"; a second variant keeps its number. */
export function partLabel(id: string, slot: string): string {
  const match = /^(.*?)(?:_(\d+))?$/.exec(id)!;
  const words = match[1].split('_').filter(w => w && w !== slot && w !== slot.replace(/s$/, ''));
  const number = Number(match[2] ?? 1);
  const name = humanise(words.join('_') || slot);
  return number > 1 ? `${name} ${number}` : name;
}
