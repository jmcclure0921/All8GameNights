// The library area: no tournament needed. The organiser PIN opens every event type's
// library and manages per-type PINs; a type's own PIN opens only that library. Each item
// shows when and in which tournaments it was used; used items are archived, not deleted.
// Types with import columns also take pasted lines or a CSV file, checked first and then
// saved, and download as a CSV file. Items can be sorted and filtered by the fields their
// type declares, and by use and date added.
import { useCallback, useEffect, useId, useState } from 'react';
import { clientEventPlugin } from '../../events/registry';
import { ApiRequestError } from '../../lib/api-client';
import {
  browse,
  fieldOptions,
  LIBRARY_PAGE,
  type BrowseChoice,
  type LibraryFieldRecord,
} from './browse';
import { readCsvRows, writeCsvRows } from './csv-rows';
import { checkInParts, saveInParts, saveText } from './import-batches';
import {
  asEntry,
  libraryApi,
  listNamesByKey,
  type LibraryItemRecord,
  type LibraryListRecord,
  type ImportLineResult,
  type LibraryTypeSummary,
  usageText,
} from './library-api';

function message(cause: unknown, fallback: string) {
  return cause instanceof Error ? cause.message : fallback;
}

/** "Checked 200 of 1,200…", shown while a long paste or file goes in parts. */
function progress(verb: string, done: number, total: number) {
  return `${verb} ${done.toLocaleString()} of ${total.toLocaleString()}…`;
}

function OpenLibrary({ onOpened }: { onOpened(): void }) {
  const [offered, setOffered] = useState<{ key: string; name: string }[]>([]);
  const [typeKey, setTypeKey] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    libraryApi
      .offered()
      .then((result) => setOffered(result.types))
      .catch(() => setOffered([]));
  }, []);
  return (
    <form
      className="panel stack"
      aria-label="Open the libraries"
      onSubmit={async (submitted) => {
        submitted.preventDefault();
        setBusy(true);
        setError('');
        try {
          await libraryApi.open(pin.trim(), typeKey || undefined);
          onOpened();
        } catch (cause) {
          setError(message(cause, 'Could not open the library.'));
        } finally {
          setBusy(false);
        }
      }}
    >
      <h1>Libraries</h1>
      <p className="muted">
        Each event type keeps its own library of content for every tournament. Enter the organiser
        PIN to open all of them, or one event type’s PIN to open only its library.
      </p>
      <label>
        Which library
        <select value={typeKey} onChange={(change) => setTypeKey(change.target.value)}>
          <option value="">Every library (organiser PIN)</option>
          {offered.map((type) => (
            <option key={type.key} value={type.key}>
              Only {type.name} (its own PIN)
            </option>
          ))}
        </select>
      </label>
      <label>
        PIN
        <input
          type="password"
          inputMode="numeric"
          autoComplete="off"
          value={pin}
          onChange={(change) => setPin(change.target.value)}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <button className="button" type="submit" disabled={busy || !pin.trim()}>
        Open
      </button>
    </form>
  );
}

function TypePin({ typeKey, onError }: { typeKey: string; onError(text: string): void }) {
  const [organiserPin, setOrganiserPin] = useState('');
  const [pin, setPin] = useState('');
  const [status, setStatus] = useState('');
  async function save(next: string | null) {
    setStatus('');
    try {
      const result = await libraryApi.setPin(typeKey, organiserPin.trim(), next);
      setStatus(result.hasPin ? 'This library now has its own PIN.' : 'Its own PIN is cleared.');
      setPin('');
    } catch (cause) {
      onError(message(cause, 'Could not change the PIN.'));
    }
  }
  return (
    <details>
      <summary>This library’s own PIN</summary>
      <form
        className="stack"
        aria-label="Library PIN"
        onSubmit={(submitted) => {
          submitted.preventDefault();
          void save(pin.trim());
        }}
      >
        <label>
          Organiser PIN
          <input
            type="password"
            inputMode="numeric"
            value={organiserPin}
            onChange={(change) => setOrganiserPin(change.target.value)}
          />
        </label>
        <label>
          New PIN for this library (4 to 12 digits)
          <input
            type="password"
            inputMode="numeric"
            value={pin}
            onChange={(change) => setPin(change.target.value)}
          />
        </label>
        <div className="actions">
          <button className="button secondary small" type="submit" disabled={!pin.trim()}>
            Set PIN
          </button>
          <button
            className="button secondary small"
            type="button"
            disabled={!organiserPin.trim()}
            onClick={() => void save(null)}
          >
            Clear PIN
          </button>
        </div>
        {status && <p role="status">{status}</p>}
      </form>
    </details>
  );
}

/** How a checked line or row reads: new, already there, refused, or not valid. */
function resultLabel(result: ImportLineResult): string {
  if (result.status === 'new') return 'New';
  if (result.status === 'invalid') return 'Not valid';
  return result.present ? 'Already in the library' : 'Refused';
}

/** What a dry run found, then a button that saves the new items. */
function ImportPreview({
  name,
  checked,
  lists,
  busy,
  onSave,
}: {
  name: string;
  checked: { label: string; result: ImportLineResult }[];
  lists: { key: string; name: string }[];
  busy: boolean;
  onSave(): void;
}) {
  const fresh = checked.filter((entry) => entry.result.status === 'new').length;
  const count = (label: string) =>
    checked.filter((entry) => resultLabel(entry.result) === label).length;
  return (
    <>
      <p className="muted">
        {fresh} new, {count('Already in the library')} already in the library, {count('Refused')}{' '}
        refused, {count('Not valid')} not valid.
      </p>
      <ul aria-label={name}>
        {checked.map((entry, index) => (
          <li key={index}>
            <strong>{resultLabel(entry.result)}</strong>: {entry.label}
            {entry.result.reason && <span className="muted"> ({entry.result.reason})</span>}
            {Object.entries(entry.result.newNames ?? {}).map(([listKey, names]) => (
              <span key={listKey} className="muted">
                {' '}
                (adds to {lists.find((list) => list.key === listKey)?.name ?? listKey}:{' '}
                {names.join(', ')})
              </span>
            ))}
          </li>
        ))}
      </ul>
      <button className="button" disabled={busy || fresh === 0} onClick={onSave}>
        Save {fresh} new item{fresh === 1 ? '' : 's'}
      </button>
    </>
  );
}

/** Paste lines, see what each would do, then save the new ones. */
function ImportLines({
  typeKey,
  columns,
  lists,
  onSaved,
  onError,
}: {
  typeKey: string;
  columns: string[];
  lists: { key: string; name: string }[];
  onSaved(): Promise<void>;
  onError(text: string): void;
}) {
  const [text, setText] = useState('');
  const [checked, setChecked] = useState<{ line: string; result: ImportLineResult }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  // The non-blank lines, and where each is in the box (counting from 1).
  const numbered = text
    .split('\n')
    .flatMap((line, index) => (line.trim() ? [{ line, number: index + 1 }] : []));
  const lines = numbered.map((entry) => entry.line);
  const fresh = (checked ?? []).filter((entry) => entry.result.status === 'new');

  async function check() {
    setBusy(true);
    setStatus('');
    try {
      const results = await checkInParts(
        lines,
        (part, dryRun, pending) => libraryApi.importLines(typeKey, part, dryRun, pending),
        (done) => setStatus(progress('Checked', done, lines.length)),
      );
      setStatus('');
      setChecked(lines.map((line, index) => ({ line, result: results[index] })));
    } catch (cause) {
      setStatus('');
      onError(message(cause, 'Could not check those lines.'));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    const numbers = (checked ?? []).flatMap((entry, index) =>
      entry.result.status === 'new' ? [numbered[index].number] : [],
    );
    const outcome = await saveInParts(
      fresh.map((entry) => entry.line),
      (part, dryRun) => libraryApi.importLines(typeKey, part, dryRun),
      (done) => setStatus(progress('Saved', done, fresh.length)),
    );
    const said = saveText(outcome, numbers, 'Check and save the same lines again', (cause) =>
      message(cause, 'Could not save those lines.'),
    );
    setChecked(null);
    if (outcome.error === null) {
      setStatus(said);
      setText('');
    } else {
      setStatus('');
      onError(said);
    }
    if (outcome.saved > 0) await onSaved().catch(() => undefined);
    setBusy(false);
  }

  return (
    <details className="stack">
      <summary>Paste many items</summary>
      <label>
        One item per line, as {columns.join(' | ')}
        <textarea
          rows={5}
          value={text}
          onChange={(change) => {
            setText(change.target.value);
            setChecked(null);
          }}
        />
      </label>
      <button
        className="button secondary"
        disabled={busy || lines.length === 0}
        onClick={() => void check()}
      >
        Check lines
      </button>
      {checked && (
        <ImportPreview
          name="Checked lines"
          checked={checked.map((entry) => ({ label: entry.line, result: entry.result }))}
          lists={lists}
          busy={busy}
          onSave={() => void save()}
        />
      )}
      {status && <p role="status">{status}</p>}
    </details>
  );
}

/**
 * Download the library as a CSV file, or upload one: its rows are checked like pasted
 * lines (a dry run first), then the new ones saved, a part at a time for a long file.
 */
function CsvFile({
  type,
  lists,
  onSaved,
  onError,
}: {
  type: LibraryTypeSummary;
  lists: { key: string; name: string }[];
  onSaved(): Promise<void>;
  onError(text: string): void;
}) {
  const columns = type.importColumns ?? [];
  const readOnly = type.exportColumns ?? [];
  const [file, setFile] = useState<{
    name: string;
    rows: Record<string, string>[];
    lines: number[];
  } | null>(null);
  const [checked, setChecked] = useState<ImportLineResult[] | null>(null);
  const [problem, setProblem] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  async function download() {
    setBusy(true);
    try {
      const exported = await libraryApi.exportRows(type.key);
      // A byte order mark, so spreadsheets read accented letters correctly.
      const text = '\uFEFF' + writeCsvRows(exported.columns, exported.rows);
      const address = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = address;
      link.download = `${type.key}-library.csv`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(address), 1000);
    } catch (cause) {
      onError(message(cause, 'Could not download the library.'));
    } finally {
      setBusy(false);
    }
  }

  async function choose(chosen: File | undefined) {
    setFile(null);
    setChecked(null);
    setProblem('');
    setStatus('');
    if (!chosen) return;
    setBusy(true);
    try {
      const read = readCsvRows(await chosen.text(), columns, readOnly);
      setFile({ name: chosen.name, ...read });
      const results = await checkInParts(
        read.rows,
        (part, dryRun, pending) => libraryApi.importRows(type.key, part, dryRun, pending),
        (done) => setStatus(progress('Checked', done, read.rows.length)),
      );
      setStatus('');
      setChecked(results);
    } catch (cause) {
      setStatus('');
      if (cause instanceof ApiRequestError) onError(message(cause, 'Could not check that file.'));
      else setProblem(message(cause, 'That file could not be read.'));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!file || !checked) return;
    setBusy(true);
    const fresh = file.rows.filter((_row, index) => checked[index]?.status === 'new');
    const numbers = file.lines.filter((_line, index) => checked[index]?.status === 'new');
    const outcome = await saveInParts(
      fresh,
      (part, dryRun) => libraryApi.importRows(type.key, part, dryRun),
      (done) => setStatus(progress('Saved', done, fresh.length)),
    );
    const said = saveText(outcome, numbers, 'Upload the same file again', (cause) =>
      message(cause, 'Could not save that file.'),
    );
    setFile(null);
    setChecked(null);
    if (outcome.error === null) {
      setStatus(said.replace(/\.$/, ` from ${file.name}.`));
    } else {
      setStatus('');
      onError(said);
    }
    if (outcome.saved > 0) await onSaved().catch(() => undefined);
    setBusy(false);
  }

  return (
    <details className="stack">
      <summary>CSV file</summary>
      <p className="muted">
        Columns: {[...columns, ...readOnly].join(', ')}. The last {readOnly.length} describe each
        item here and are not read back. Uploading adds new items and never changes ones already in
        the library. Pictures, sounds and videos are not carried in CSV files.
      </p>
      {type.exportColumns && (
        <button className="button secondary" disabled={busy} onClick={() => void download()}>
          Download CSV
        </button>
      )}
      <label>
        Upload CSV
        <input
          type="file"
          accept=".csv,text/csv"
          disabled={busy}
          onChange={(change) => {
            void choose(change.target.files?.[0]);
            change.target.value = '';
          }}
        />
      </label>
      {problem && <p role="alert">{problem}</p>}
      {file && checked && (
        <ImportPreview
          name={`Checked rows of ${file.name}`}
          checked={checked.map((result, index) => ({
            label: `Line ${file.lines[index]}: ${columns
              .map((column) => file.rows[index][column] ?? '')
              .filter(Boolean)
              .join(' | ')}`,
            result,
          }))}
          lists={lists}
          busy={busy}
          onSave={() => void save()}
        />
      )}
      {status && <p role="status">{status}</p>}
    </details>
  );
}

/** Sort by one field and filter by any of them; says how many items are shown. */
function BrowseControls({
  fields,
  items,
  choice,
  onChange,
  shown,
  drawn,
}: {
  fields: LibraryFieldRecord[];
  items: LibraryItemRecord[];
  choice: BrowseChoice;
  onChange(next: BrowseChoice): void;
  /** How many items match. */
  shown: number;
  /** How many of those are on the page so far. */
  drawn: number;
}) {
  const sortable = fields.filter((field) => field.sort !== false);
  const filterable = fields.filter((field) => field.filter !== false);
  const id = useId();
  // Each label holds only its own words, so a select is named by them alone.
  const choose = (
    key: string,
    text: string,
    value: string,
    options: { value: string; text: string }[],
    change: (next: string) => void,
  ) => (
    <div key={key}>
      <label htmlFor={`${id}-${key}`}>{text}</label>
      <select id={`${id}-${key}`} value={value} onChange={(event) => change(event.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.text}
          </option>
        ))}
      </select>
    </div>
  );
  return (
    <div className="stack">
      <div className="library-browse" role="group" aria-label="Sort and filter">
        <div>
          <label htmlFor={`${id}-search`}>Search</label>
          <input
            id={`${id}-search`}
            type="search"
            value={choice.search ?? ''}
            onChange={(event) => onChange({ ...choice, search: event.target.value })}
          />
        </div>
        {choose(
          'sort',
          'Sort by',
          choice.sort,
          sortable.map((field) => ({ value: field.key, text: field.label })),
          // A new sort starts in its natural order: newest first for the date added.
          (sort) => onChange({ ...choice, sort, descending: sort === 'added' }),
        )}
        {choose(
          'order',
          'Order',
          choice.descending ? 'descending' : 'ascending',
          [
            { value: 'ascending', text: 'Ascending' },
            { value: 'descending', text: 'Descending' },
          ],
          (order) => onChange({ ...choice, descending: order === 'descending' }),
        )}
        {filterable.map((field) =>
          choose(
            `filter-${field.key}`,
            field.label,
            choice.filters[field.key] ?? '',
            [
              { value: '', text: 'All' },
              ...fieldOptions(items, field).map((option) => ({ value: option, text: option })),
            ],
            (value) => onChange({ ...choice, filters: { ...choice.filters, [field.key]: value } }),
          ),
        )}
      </div>
      <p className="muted small-text" aria-live="polite">
        {drawn < shown
          ? `Showing the first ${drawn} of ${shown} matching items (${items.length} in all).`
          : `Showing ${shown} of ${items.length} item${items.length === 1 ? '' : 's'}.`}
      </p>
    </div>
  );
}

/** One name in a list: rename (or merge into another name) and remove when unused. */
function ListName({
  entry,
  list,
  change,
}: {
  entry: { name: string; usedBy: number };
  list: LibraryListRecord;
  change(body: { rename: string; to: string } | { remove: string }): Promise<boolean>;
}) {
  const [renaming, setRenaming] = useState(false);
  const [to, setTo] = useState(entry.name);
  const merging = list.names.some(
    (other) =>
      other.name !== entry.name &&
      other.name.toLowerCase().replace(/\s+/g, '') === to.toLowerCase().replace(/\s+/g, ''),
  );
  return (
    <li aria-label={entry.name}>
      <strong>{entry.name}</strong>{' '}
      <span className="muted small-text">
        {entry.usedBy === 0
          ? 'Not needed by any item'
          : `Needed by ${entry.usedBy} item${entry.usedBy === 1 ? '' : 's'}`}
      </span>
      {renaming ? (
        <form
          className="actions"
          onSubmit={async (submitted) => {
            submitted.preventDefault();
            if (await change({ rename: entry.name, to: to.trim() })) setRenaming(false);
          }}
        >
          <label>
            New name for {entry.name}
            <input
              value={to}
              maxLength={list.maxLength}
              onChange={(next) => setTo(next.target.value)}
            />
          </label>
          {merging && (
            <p className="muted small-text">
              This merges {entry.name} into the name already in the list.
            </p>
          )}
          <button className="button secondary small" type="submit" disabled={!to.trim()}>
            {merging ? 'Merge' : 'Rename'}
          </button>
          <button
            className="button secondary small"
            type="button"
            onClick={() => setRenaming(false)}
          >
            Cancel
          </button>
        </form>
      ) : (
        <div className="actions">
          <button
            className="button secondary small"
            onClick={() => {
              setTo(entry.name);
              setRenaming(true);
            }}
          >
            Rename {entry.name}
          </button>
          {entry.usedBy === 0 && (
            <button
              className="button secondary small"
              onClick={() => void change({ remove: entry.name })}
            >
              Remove {entry.name}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

/** A type's name list (such as equipment): add, rename or merge, and remove unused names. */
function NameList({
  typeKey,
  list,
  onChanged,
  onError,
}: {
  typeKey: string;
  list: LibraryListRecord;
  onChanged(): Promise<void>;
  onError(text: string): void;
}) {
  const [name, setName] = useState('');
  async function change(
    body: { add: string } | { rename: string; to: string } | { remove: string },
  ): Promise<boolean> {
    try {
      await libraryApi.changeList(typeKey, list.key, body);
      await onChanged();
      return true;
    } catch (cause) {
      onError(message(cause, 'Could not change the list.'));
      return false;
    }
  }
  return (
    <details className="stack">
      <summary>
        {list.name} ({list.names.length})
      </summary>
      {list.names.length === 0 ? (
        <p className="muted">Nothing in this list yet.</p>
      ) : (
        <ul className="team-list" aria-label={list.name}>
          {list.names.map((entry) => (
            <ListName key={entry.name} entry={entry} list={list} change={change} />
          ))}
        </ul>
      )}
      <form
        className="actions"
        onSubmit={async (submitted) => {
          submitted.preventDefault();
          if (await change({ add: name.trim() })) setName('');
        }}
      >
        <label>
          Add to {list.name}
          <input
            value={name}
            maxLength={list.maxLength}
            onChange={(next) => setName(next.target.value)}
          />
        </label>
        <button className="button secondary small" type="submit" disabled={!name.trim()}>
          Add
        </button>
      </form>
    </details>
  );
}

function TypeLibrary({
  type,
  organiser,
  onError,
}: {
  type: LibraryTypeSummary;
  organiser: boolean;
  onError(text: string): void;
}) {
  const plugin = clientEventPlugin(type.key);
  const [items, setItems] = useState<LibraryItemRecord[] | null>(null);
  const [lists, setLists] = useState<LibraryListRecord[]>([]);
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  // Newest first, so what was just added is on the first page.
  const [choice, setChoice] = useState<BrowseChoice>({
    sort: 'added',
    descending: true,
    filters: {},
    search: '',
  });
  // How many matching items are drawn: a long library is drawn a page at a time, so it
  // stays quick; sorting, filtering and searching always cover every item.
  const [limit, setLimit] = useState(LIBRARY_PAGE);
  const load = useCallback(async () => {
    try {
      const library = await libraryApi.items(type.key);
      setLists(library.lists ?? []);
      setItems(library.items);
    } catch (cause) {
      onError(message(cause, 'Could not load the library.'));
    }
  }, [type.key, onError]);
  useEffect(() => {
    void load();
  }, [load]);

  async function act(work: () => Promise<unknown>, failure: string) {
    try {
      await work();
      await load();
    } catch (cause) {
      onError(message(cause, failure));
    }
  }

  const Form = type.available ? plugin?.LibraryItemForm : undefined;
  const ListTools = type.available ? plugin?.LibraryView : undefined;
  const entries = (items ?? []).map((record) => asEntry(record));
  const fields = type.fields ?? [];
  const listed = (items ?? []).filter((record) => showArchived || !record.archived);
  const shown = browse(listed, fields, choice);
  const drawn = shown.slice(0, limit);
  const listNames = listNamesByKey(lists);
  return (
    <section className="panel stack" aria-label={`${type.name} library`}>
      <h2>{type.name}</h2>
      {!type.available && (
        <p className="muted">This event type is not offered at the moment; its items are kept.</p>
      )}
      {organiser && <TypePin typeKey={type.key} onError={onError} />}
      {Form && editing === 'new' && (
        <Form
          value={null}
          existing={entries}
          lists={listNames}
          uploadFile={(file) => libraryApi.uploadFile(type.key, file)}
          onSave={async (item) => {
            await libraryApi.create(type.key, item);
            setEditing(null);
            // Not awaited: the form notes what to start from next as soon as the save is
            // done, before "Add an item" can open it again, however long the reload takes.
            void load();
          }}
        />
      )}
      {Form && editing !== 'new' && (
        <button className="button" onClick={() => setEditing('new')}>
          Add an item
        </button>
      )}
      {type.available && type.importColumns && type.importColumns.length > 0 && (
        <ImportLines
          typeKey={type.key}
          columns={type.importColumns}
          lists={lists}
          onSaved={load}
          onError={onError}
        />
      )}
      {type.available && type.importColumns && type.importColumns.length > 0 && (
        <CsvFile type={type} lists={lists} onSaved={load} onError={onError} />
      )}
      {type.available &&
        lists.map((list) => (
          <NameList
            key={list.key}
            typeKey={type.key}
            list={list}
            onChanged={load}
            onError={onError}
          />
        ))}
      {ListTools && items && (
        <ListTools
          items={entries}
          updateMany={async (changes) => {
            await libraryApi.updateMany(
              type.key,
              changes.map((change) => ({ id: change.id, data: change.item })),
            );
            await load();
          }}
        />
      )}
      <label className="checkbox">
        <input
          type="checkbox"
          checked={showArchived}
          onChange={(change) => {
            setShowArchived(change.target.checked);
            setLimit(LIBRARY_PAGE);
          }}
        />
        Show archived items
      </label>
      {items && listed.length > 0 && fields.length > 0 && (
        <BrowseControls
          fields={fields}
          items={listed}
          choice={choice}
          onChange={(next) => {
            setChoice(next);
            setLimit(LIBRARY_PAGE);
          }}
          shown={shown.length}
          drawn={drawn.length}
        />
      )}
      {items === null ? (
        <p className="muted">Loading…</p>
      ) : listed.length === 0 ? (
        <p className="muted">No items yet.</p>
      ) : shown.length === 0 ? (
        <p className="muted">No items match these filters.</p>
      ) : (
        <>
          <ul className="team-list" aria-label={`Items in ${type.name}`}>
            {drawn.map((record) => (
              <li key={record.id} aria-label={record.label ?? 'An item'}>
                <strong>{record.label ?? 'An item'}</strong>
                {record.archived && <span className="muted"> (archived)</span>}
                <div className="muted small-text">{usageText(record)}</div>
                {Form && editing === record.id ? (
                  <Form
                    value={record.data}
                    existing={entries}
                    lists={listNames}
                    uploadFile={(file) => libraryApi.uploadFile(type.key, file)}
                    onSave={async (item) => {
                      await libraryApi.update(type.key, record.id, item);
                      setEditing(null);
                      await load();
                    }}
                  />
                ) : (
                  <div className="actions">
                    {Form && (
                      <button
                        className="button secondary small"
                        onClick={() => setEditing(record.id)}
                      >
                        Edit
                      </button>
                    )}
                    <button
                      className="button secondary small"
                      onClick={() =>
                        void act(
                          () => libraryApi.archive(type.key, record.id, !record.archived),
                          'Could not change that item.',
                        )
                      }
                    >
                      {record.archived ? 'Restore' : 'Archive'}
                    </button>
                    {!record.used && (
                      <button
                        className="button secondary small"
                        onClick={() => {
                          if (!window.confirm('Delete this item? It has never been used.')) return;
                          void act(
                            () => libraryApi.remove(type.key, record.id),
                            'Could not delete that item.',
                          );
                        }}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
          {drawn.length < shown.length && (
            <button
              className="button secondary"
              onClick={() => setLimit((now) => now + LIBRARY_PAGE)}
            >
              Show {Math.min(LIBRARY_PAGE, shown.length - drawn.length)} more
            </button>
          )}
        </>
      )}
    </section>
  );
}

export function LibraryPage() {
  const [open, setOpen] = useState(libraryApi.hasSession());
  const [scope, setScope] = useState<string | null>(null);
  const [types, setTypes] = useState<LibraryTypeSummary[]>([]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    libraryApi
      .types()
      .then((result) => {
        setScope(result.scope);
        setTypes(result.types);
        setChosen((current) => current ?? result.types[0]?.key ?? null);
      })
      .catch((cause) => {
        if (cause instanceof ApiRequestError && cause.status === 401) {
          libraryApi.close();
          setOpen(false);
        }
        setError(message(cause, 'Could not open the libraries.'));
      });
  }, [open]);

  if (!open) return <OpenLibrary onOpened={() => setOpen(true)} />;
  const type = types.find((entry) => entry.key === chosen) ?? null;
  return (
    <div className="stack">
      <section className="panel stack">
        <div className="host-toolbar">
          <h1>Libraries</h1>
          <button
            className="button secondary small"
            onClick={() => {
              libraryApi.close();
              setOpen(false);
              setTypes([]);
              setChosen(null);
            }}
          >
            Close the libraries
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        {types.length === 0 ? (
          <p className="muted">No event type keeps a library yet.</p>
        ) : (
          <div className="actions" role="group" aria-label="Event types">
            {types.map((entry) => (
              <button
                key={entry.key}
                className={entry.key === chosen ? 'button small' : 'button secondary small'}
                aria-pressed={entry.key === chosen}
                onClick={() => setChosen(entry.key)}
              >
                {entry.name} ({entry.items})
              </button>
            ))}
          </div>
        )}
      </section>
      {type && (
        <TypeLibrary key={type.key} type={type} organiser={scope === '*'} onError={setError} />
      )}
    </div>
  );
}
