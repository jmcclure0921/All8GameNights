// Equipment names typed in one box, read as the server reads a pasted line's equipment
// column (supabase/functions/_shared/events/challenges/library.ts, `splitNames`): names
// separated by commas, a name holding a comma or starting with a quote written in double
// quotes with any quote inside doubled. A unit test holds the two to the same answers.

/** The names typed, or null when the quoting cannot be read. */
export function splitTypedNames(text: string): string[] | null {
  const names: string[] = [];
  let index = 0;
  while (index <= text.length) {
    while (text[index] === ' ' || text[index] === '\t') index += 1;
    if (text[index] === '"') {
      let name = '';
      index += 1;
      for (;;) {
        if (index >= text.length) return null;
        if (text[index] === '"') {
          if (text[index + 1] === '"') {
            name += '"';
            index += 2;
            continue;
          }
          index += 1;
          break;
        }
        name += text[index];
        index += 1;
      }
      while (text[index] === ' ' || text[index] === '\t') index += 1;
      if (index < text.length && text[index] !== ',') return null;
      names.push(name);
    } else {
      const end = text.indexOf(',', index);
      names.push(text.slice(index, end === -1 ? text.length : end));
      index = end === -1 ? text.length : end;
    }
    index += 1;
  }
  return names.map((name) => name.trim()).filter(Boolean);
}
