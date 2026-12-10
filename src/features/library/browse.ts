// Sorting and filtering a library's items by the fields its event type declares (and the
// platform's own: use and date added). Each item carries its values from the server; the
// event type decides what they are, this decides only how they order and match.

/** A field as the library's type declares it. */
export interface LibraryFieldRecord {
  key: string;
  label: string;
  filter?: boolean;
  sort?: boolean;
  order?: string[];
}

/** An item's value for a field: text, text that sorts by a number, or none. */
export type FieldValue = string | { text: string; sort: number } | null;

export interface Browsable {
  fields?: Record<string, FieldValue | FieldValue[]>;
  /** The item's one-line label, which a search looks in. */
  label?: string | null;
}

export interface BrowseChoice {
  /** The field to sort by; '' keeps the library's own order (oldest first). */
  sort: string;
  descending: boolean;
  /** By field key: the value text an item must have; '' or absent for any. */
  filters: Record<string, string>;
  /** Words an item's label must hold, in any order, ignoring case and accents. */
  search?: string;
}

/** How many items a library shows at first, and how many more each "Show more" adds. */
export const LIBRARY_PAGE = 50;

/** Text folded for searching: lower case, without accents, spacing collapsed. */
export function searchKey(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Whether text holds every word of a search (an empty search matches everything). */
export function matchesSearch(text: string, search: string | undefined): boolean {
  const words = searchKey(search ?? '')
    .split(' ')
    .filter(Boolean);
  if (words.length === 0) return true;
  const folded = searchKey(text);
  return words.every((word) => folded.includes(word));
}

const natural = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function valuesOf(item: Browsable, key: string): Exclude<FieldValue, null>[] {
  const raw = item.fields?.[key];
  const list = Array.isArray(raw) ? raw : [raw];
  return list.filter((value): value is Exclude<FieldValue, null> => value != null);
}

const textOf = (value: Exclude<FieldValue, null>) =>
  typeof value === 'string' ? value : value.text;

/** Compares two values of a field: by number where given, then by the field's order. */
function compareValues(
  field: LibraryFieldRecord,
  left: Exclude<FieldValue, null> | undefined,
  right: Exclude<FieldValue, null> | undefined,
): number {
  if (left === undefined || right === undefined) {
    // Items without a value go last whichever way the list is sorted.
    return left === right ? 0 : left === undefined ? 1 : -1;
  }
  if (typeof left !== 'string' && typeof right !== 'string' && left.sort !== right.sort) {
    return left.sort - right.sort;
  }
  const order = field.order ?? [];
  const rank = (text: string) => {
    const index = order.findIndex((entry) => entry.toLowerCase() === text.toLowerCase());
    return index === -1 ? order.length : index;
  };
  const leftText = textOf(left);
  const rightText = textOf(right);
  return rank(leftText) - rank(rightText) || natural.compare(leftText, rightText);
}

/** The values a field takes across the items, each once, in the field's sort order. */
export function fieldOptions(items: Browsable[], field: LibraryFieldRecord): string[] {
  const byText = new Map<string, Exclude<FieldValue, null>>();
  for (const item of items) {
    for (const value of valuesOf(item, field.key)) {
      if (!byText.has(textOf(value))) byText.set(textOf(value), value);
    }
  }
  return [...byText.values()].sort((left, right) => compareValues(field, left, right)).map(textOf);
}

/**
 * The items that match every filter and the search, in the chosen order. Equal values keep
 * the library's own order (oldest first), reversed when descending, so newest first puts
 * the last of a file's rows, saved in the same moment, first.
 */
export function browse<T extends Browsable>(
  items: T[],
  fields: LibraryFieldRecord[],
  choice: BrowseChoice,
): T[] {
  const filters = Object.entries(choice.filters).filter(([, text]) => text !== '');
  const matched = items.filter(
    (item) =>
      filters.every(([key, text]) => valuesOf(item, key).some((value) => textOf(value) === text)) &&
      matchesSearch(item.label ?? '', choice.search),
  );
  const field = fields.find((entry) => entry.key === choice.sort);
  if (!field) return choice.descending ? matched.reverse() : matched;
  const sign = choice.descending ? -1 : 1;
  return matched
    .map((item, index) => ({ item, index, value: valuesOf(item, field.key)[0] }))
    .sort((left, right) => {
      if (left.value === undefined || right.value === undefined) {
        return compareValues(field, left.value, right.value) || left.index - right.index;
      }
      return sign * (compareValues(field, left.value, right.value) || left.index - right.index);
    })
    .map((entry) => entry.item);
}
