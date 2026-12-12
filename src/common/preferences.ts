import {
  UIButton,
  UIExcludableMultiPickerSheet,
  UIListSection,
  UIMultiPicker,
  UIMultiPickerSheet,
  UIPicker,
  UIStepper,
  UITextField,
  UIToggle,
  type Form,
  type FormSection,
  type Option,
  type UIListElement,
} from "@mana-app/types";

export type PreferenceValue = string | string[] | boolean | number;

/**
 * ObjectStore's typed accessors throw when the stored value is not of the
 * requested type, and a throw here would take down the whole settings screen.
 * Every read is therefore attempted, never assumed.
 */
async function attempt<T>(read: () => Promise<T | null>): Promise<T | null> {
  try {
    return await read();
  } catch {
    return null;
  }
}

/** Values written by an older version of a source may still be JSON-encoded strings. */
function decodeLegacy(raw: string | null): unknown {
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function asStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.every((entry) => typeof entry === "string") ? (value as string[]) : undefined;
}

/**
 * The stored value as it actually is, before any typed accessor sees it.
 *
 * The typed accessors are documented to answer `null` only when nothing is stored, but a
 * stored `false` has been observed coming back as `null` all the same — and `false`, `0`
 * and `""` are exactly the values that a falsy check inside such an accessor would lose.
 * That is indistinguishable from "never set", so the default wins and the setting appears
 * to undo itself the moment the screen is left. It only shows where the default is the
 * other way round, which is why a toggle defaulting to on could not be turned off.
 *
 * Reading the raw value first sidesteps the whole question; the typed accessors stay as
 * the fallback for a host that answers `get` with nothing useful.
 */
async function readRaw(key: string): Promise<unknown> {
  return attempt(() => ObjectStore.get(key));
}

async function readValue(key: string, fallback: PreferenceValue): Promise<PreferenceValue> {
  const raw = await readRaw(key);

  if (Array.isArray(fallback)) {
    const stored = asStringArray(raw);
    if (stored) return stored;
    const native = asStringArray(await attempt(() => ObjectStore.stringArray(key)));
    if (native) return native;
    return asStringArray(decodeLegacy(await attempt(() => ObjectStore.string(key)))) ?? fallback;
  }

  if (typeof fallback === "boolean") {
    if (typeof raw === "boolean") return raw;
    const native = await attempt(() => ObjectStore.boolean(key));
    if (native !== null) return native;
    const legacy = decodeLegacy(await attempt(() => ObjectStore.string(key)));
    return typeof legacy === "boolean" ? legacy : fallback;
  }

  if (typeof fallback === "number") {
    if (typeof raw === "number" && Number.isFinite(raw)) return raw;
    const native = await attempt(() => ObjectStore.number(key));
    if (native !== null) return native;
    const legacy = decodeLegacy(await attempt(() => ObjectStore.string(key)));
    return typeof legacy === "number" && Number.isFinite(legacy) ? legacy : fallback;
  }

  if (typeof raw === "string") {
    const stored = decodeLegacy(raw);
    return typeof stored === "string" ? stored : raw;
  }

  const native = await attempt(() => ObjectStore.string(key));
  if (native === null) return fallback;
  const legacy = decodeLegacy(native);
  return typeof legacy === "string" ? legacy : native;
}

export class PreferenceStore<T extends Record<string, PreferenceValue>> {
  private readonly namespace: string;
  private readonly defaults: T;

  constructor(namespace: string, defaults: T) {
    this.namespace = namespace;
    this.defaults = defaults;
  }

  keyFor(key: string): string {
    return `${this.namespace}.${key}`;
  }

  async get<K extends keyof T & string>(key: K): Promise<T[K]> {
    const fallback = this.defaults[key];
    if (fallback === undefined) return fallback;
    return (await readValue(this.keyFor(key), fallback)) as T[K];
  }

  async set<K extends keyof T & string>(key: K, value: T[K]): Promise<void> {
    await ObjectStore.set(this.keyFor(key), value);
  }

  async reset<K extends keyof T & string>(key: K): Promise<void> {
    await ObjectStore.remove(this.keyFor(key));
  }

  async strings<K extends keyof T & string>(key: K): Promise<string[]> {
    const value = await this.get(key);
    return Array.isArray(value) ? value.map(String).filter(Boolean) : [];
  }

  async text<K extends keyof T & string>(key: K, fallback: string): Promise<string> {
    const value = await this.get(key);
    return typeof value === "string" && value ? value : fallback;
  }

  async flag<K extends keyof T & string>(key: K): Promise<boolean> {
    return (await this.get(key)) === true;
  }
}

type PreferenceOptions = readonly Option[] | (() => Promise<readonly Option[]>);

export type PreferenceField =
  | {
      type: "text";
      key: string;
      title: string;
      placeholder?: string;
      secure?: boolean;
      keyboard?: "alphanumeric" | "numeric" | "email";
      multiline?: boolean;
    }
  | { type: "toggle"; key: string; title: string }
  /**
   * An action rather than a stored value, so it carries no key of its own —
   * `id` only has to be unique within the form.
   */
  | {
      type: "button";
      id: string;
      title: string;
      isDestructive?: boolean;
      systemImage?: string;
      action: () => Promise<void>;
    }
  | { type: "select"; key: string; title: string; options: PreferenceOptions }
  | {
      type: "multiselect";
      key: string;
      title: string;
      options: PreferenceOptions;
      minSelectionCount?: number;
      maxSelectionCount?: number;
      /** A list too long to draw inline, such as every group a site knows, opens as a sheet. */
      sheet?: boolean;
    }
  /**
   * One picker over two stored lists — what to require and what to hide — tapped once to
   * include and again to exclude, the way a site's own tag filter works. Each half keeps
   * its own key, so a hide-list saved before the picker had two states reads as before.
   */
  | {
      type: "excludable";
      includeKey: string;
      excludeKey: string;
      title: string;
      options: PreferenceOptions;
    }
  | {
      type: "stepper";
      key: string;
      title: string;
      lowerBound?: number;
      upperBound?: number;
      step?: 10 | 1 | 0.1;
    };

export type PreferenceSection = {
  header?: string;
  footer?: string;
  fields: readonly PreferenceField[];
};

async function resolveOptions(options: PreferenceOptions): Promise<Option[]> {
  return typeof options === "function" ? [...(await options())] : [...options];
}

/**
 * Returns null when the field cannot be rendered meaningfully — a picker whose
 * options failed to load has nothing to pick, and shipping one with an empty
 * options array gives the app a control it cannot present.
 */
async function buildElement(
  field: PreferenceField,
  id: string,
  current: PreferenceValue | undefined,
  store: PreferenceStore<Record<string, PreferenceValue>>,
): Promise<UIListElement | null> {
  switch (field.type) {
    case "text":
      return UITextField({
        id,
        title: field.title,
        value: typeof current === "string" ? current : "",
        ...(field.placeholder === undefined ? {} : { placeholder: field.placeholder }),
        ...(field.secure === undefined ? {} : { secure: field.secure }),
        ...(field.keyboard === undefined ? {} : { keyboard: field.keyboard }),
        ...(field.multiline === undefined ? {} : { multiline: field.multiline }),
        didChange: async (value: string) => {
          await store.set(field.key, value);
        },
      });

    case "toggle":
      return UIToggle({
        id,
        title: field.title,
        value: current === true,
        didChange: async (value: boolean) => {
          await store.set(field.key, value);
        },
      });

    case "button":
      return UIButton({
        id,
        title: field.title,
        ...(field.isDestructive === undefined ? {} : { isDestructive: field.isDestructive }),
        ...(field.systemImage === undefined ? {} : { systemImage: field.systemImage }),
        action: field.action,
      });

    case "select": {
      const options = await resolveOptions(field.options);
      if (options.length === 0) return null;
      const selected = typeof current === "string" ? current : "";
      // Only reconcile against the option list when there is one. A failed
      // fetch must not blank a saved choice, or the next edit writes the blank.
      const keep = options.some((option) => option.id === selected);
      return UIPicker({
        id,
        title: field.title,
        options,
        value: keep ? selected : "",
        didChange: async (value: string) => {
          await store.set(field.key, value);
        },
      });
    }

    case "multiselect": {
      const options = await resolveOptions(field.options);
      if (options.length === 0) return null;
      const known = new Set(options.map((option) => option.id));
      const stored = Array.isArray(current) ? current : [];
      const selected = stored.filter((entry) => known.has(entry));
      return (field.sheet ? UIMultiPickerSheet : UIMultiPicker)({
        id,
        title: field.title,
        options,
        value: selected,
        ...(field.minSelectionCount === undefined
          ? {}
          : { minSelectionCount: field.minSelectionCount }),
        ...(field.maxSelectionCount === undefined
          ? {}
          : { maxSelectionCount: field.maxSelectionCount }),
        didChange: async (value: string[]) => {
          await store.set(field.key, value);
        },
      });
    }

    case "excludable": {
      const options = await resolveOptions(field.options);
      if (options.length === 0) return null;
      const known = new Set(options.map((option) => option.id));
      const read = async (key: string): Promise<string[]> => {
        const stored = await store.get(key);
        return Array.isArray(stored) ? stored.filter((entry) => known.has(entry)) : [];
      };
      const [included, excluded] = await Promise.all([
        read(field.includeKey),
        read(field.excludeKey),
      ]);
      return UIExcludableMultiPickerSheet({
        id,
        title: field.title,
        options,
        value: { included, excluded: excluded.filter((entry) => !included.includes(entry)) },
        didChange: async (value: { included: string[]; excluded: string[] }) => {
          await store.set(field.includeKey, value.included);
          await store.set(field.excludeKey, value.excluded);
        },
      });
    }

    case "stepper":
      return UIStepper({
        id,
        title: field.title,
        value: typeof current === "number" ? current : (field.lowerBound ?? 0),
        ...(field.lowerBound === undefined ? {} : { lowerBound: field.lowerBound }),
        ...(field.upperBound === undefined ? {} : { upperBound: field.upperBound }),
        ...(field.step === undefined ? {} : { step: field.step }),
        didChange: async (value: number) => {
          await store.set(field.key, value);
        },
      });
  }
}

export async function buildPreferenceMenu(
  store: PreferenceStore<Record<string, PreferenceValue>>,
  specs: readonly PreferenceSection[],
): Promise<Form> {
  const sections: FormSection[] = [];
  const orphanedNotes: string[] = [];

  for (const spec of specs) {
    const children: UIListElement[] = [];
    const unavailable: string[] = [];

    for (const field of spec.fields) {
      // A button stores nothing, so it has an id of its own and no value to read.
      const element =
        field.type === "button"
          ? await buildElement(field, store.keyFor(field.id), undefined, store)
          : field.type === "excludable"
            ? // Its own id: the hide-list's picker had a different shape under the old one.
              await buildElement(field, `${store.keyFor(field.excludeKey)}.both`, undefined, store)
            : await buildElement(field, store.keyFor(field.key), await store.get(field.key), store);

      if (element) children.push(element);
      else unavailable.push(field.title);
    }

    const note =
      unavailable.length > 0
        ? `${unavailable.join(", ")} could not be loaded — check the server is reachable, then reopen this screen. Your saved selection is unchanged.`
        : "";

    // A section with no renderable children is dropped, but its note must not
    // vanish with it or the setting just silently disappears.
    if (children.length === 0) {
      if (note) orphanedNotes.push(note);
      continue;
    }

    const footer = [spec.footer, note].filter(Boolean).join(" ");

    sections.push(
      UIListSection({
        ...(spec.header === undefined ? {} : { header: spec.header }),
        ...(footer === "" ? {} : { footer }),
        children,
      }),
    );
  }

  const first = sections[0];
  if (first && orphanedNotes.length > 0) {
    first.footer = [first.footer, ...orphanedNotes].filter(Boolean).join(" ");
  }

  return { sections };
}
