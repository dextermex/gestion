import { Icon, type IconName } from "@/components/pro/icons";

/**
 * What every settings screen is made of, so that the eleven of them read as
 * one place. A head (the section's name and one line), cards with a title and
 * at most one action, and rows: a symbol, what the line is, what it holds,
 * and the one thing that can be done to it. A value that is missing is not a
 * blank: the row says "add" and opens the field. An empty section is a
 * symbol, a sentence, what it brings in three lines and one button.
 *
 * No hooks here: the server pages and the client panels share the same parts.
 */
export function SettingsHead({ title, subtitle, action }: { title: string; subtitle?: string; action?: React.ReactNode }) {
  return (
    <header className="set-head">
      <div className="min-w-0">
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {action && <div className="flex flex-none flex-wrap items-center gap-2">{action}</div>}
    </header>
  );
}

export function SettingsCard({
  title,
  hint,
  action,
  children,
  flush,
  ...rest
}: {
  title?: string;
  hint?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  /** The body carries its own padding (a form, a paragraph) instead of rows. */
  flush?: boolean;
} & Omit<React.HTMLAttributes<HTMLElement>, "title">) {
  return (
    <section className="set-card" {...rest}>
      {(title || action) && (
        <div className="set-card-head">
          <div className="min-w-0">
            {title && <h2 className="set-card-title">{title}</h2>}
            {hint && <p className="set-card-hint">{hint}</p>}
          </div>
          {action && <div className="flex flex-none items-center gap-2">{action}</div>}
        </div>
      )}
      {flush ? <div className="set-card-body">{children}</div> : <div className="set-rows">{children}</div>}
    </section>
  );
}

export function Well({ icon, tone = "brand", size = 18 }: { icon: IconName; tone?: "brand" | "quiet" | "warn" | "ok"; size?: number }) {
  return (
    <span className={`set-well set-well-${tone}`} aria-hidden>
      <Icon name={icon} size={size} />
    </span>
  );
}

export function SettingsRow({
  icon,
  tone,
  label,
  value,
  hint,
  action,
  lead,
  strong,
  wide,
  ...rest
}: {
  icon?: IconName;
  tone?: "brand" | "quiet" | "warn" | "ok";
  /** The line is a thing with a name (an account, a member, a template), not a field with a value. */
  strong?: boolean;
  /** The action is a button or a figure: on a phone it goes under the line instead of squeezing it. */
  wide?: boolean;
  label: string;
  value?: React.ReactNode;
  hint?: React.ReactNode;
  action?: React.ReactNode;
  /** In place of the symbol: an avatar, a flag. */
  lead?: React.ReactNode;
} & Omit<React.HTMLAttributes<HTMLDivElement>, "title">) {
  return (
    <div className={"set-row" + (strong ? " set-row-title" : "") + (wide ? " set-row-wide" : "")} {...rest}>
      {lead ?? (icon ? <Well icon={icon} tone={tone} /> : <span />)}
      <div className="min-w-0">
        <p className="set-row-label">{label}</p>
        {value !== undefined && value !== null && value !== "" && <div className="set-row-value">{value}</div>}
        {hint && <p className="set-row-hint">{hint}</p>}
      </div>
      {action && <div className="set-row-action">{action}</div>}
    </div>
  );
}

/** The quiet action at the end of a row or a card's head: "Modifier", "Ajouter", "Ouvrir". */
export function rowActionClass(kind: "edit" | "add" = "edit") {
  return `set-action tactile ${kind === "add" ? "set-action-add" : ""}`;
}

export function SettingsEmpty({
  icon,
  title,
  body,
  benefits,
  children,
  ...rest
}: {
  icon: IconName;
  title: string;
  body?: string;
  benefits?: Array<{ icon: IconName; text: string }>;
  /** The one button, and what must be said under it. */
  children?: React.ReactNode;
} & Omit<React.HTMLAttributes<HTMLElement>, "title">) {
  return (
    <section className="set-card set-empty" {...rest}>
      <span className="set-empty-symbol" aria-hidden>
        <Icon name={icon} size={28} />
      </span>
      <h2 className="set-empty-title">{title}</h2>
      {body && <p className="set-empty-body">{body}</p>}
      {benefits && benefits.length > 0 && (
        <ul className="set-empty-benefits">
          {benefits.map((b) => (
            <li key={b.text}>
              <Well icon={b.icon} size={16} />
              <span>{b.text}</span>
            </li>
          ))}
        </ul>
      )}
      {children && <div className="set-empty-action">{children}</div>}
    </section>
  );
}

/** A line of context under a card: who to write to, what is read-only. Never a card of its own. */
export function SettingsNote({ icon = "lock", children }: { icon?: IconName; children: React.ReactNode }) {
  return (
    <p className="set-note">
      <Icon name={icon} size={14} />
      <span>{children}</span>
    </p>
  );
}
