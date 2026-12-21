/** Numbers as both languages write them. */

export const count = (value: number) => value.toLocaleString('en-US');

/** @param several where it is not the word with an s */
export function many(value: number, one: string, several = `${one}s`): string {
  return `${count(value)} ${value === 1 ? one : several}`;
}
