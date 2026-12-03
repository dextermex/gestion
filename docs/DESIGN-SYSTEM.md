# Morada Gestion design system

See [the experience audit](UI-REDESIGN.md) for inspected references and flow decisions.
This system applies to the manager, tenant space and portalled forms. It extends
the existing Tailwind kit and Motion components without another UI dependency.

## Hierarchy

Lead with the amount or task that matters now. Keep dates, record context and
explanations visually secondary. Use text and semantic status alongside color.
Preserve the teal Morada identity and Bricolage wordmark. All other headings use
the existing system/Inter stack; monetary figures use tabular numerals.

## Tokens and spacing

| Purpose | Value |
|---|---|
| Canvas | #f3f7fa with a quiet sky wash |
| Quiet surface / divider | #eaf1f6 / #dce6ed |
| Primary / secondary text | #192e3c / #506576 |
| Editable field border | #7b909e |
| Existing primary teal | #10505c |
| Card corners | 28px |
| Field corners / minimum height | 16px / 56px |
| Icon container | 44px with a 22px symbol |
| Primary form action | 56px |
| Standard button | at least 46px |
| Main panel padding | 28px desktop, 24px phone |
| Panel gap | 24px desktop, 20px phone |

Use an 8px rhythm for related groups. Main content gutters scale from 16px on
phones to 56px on wide desktops. Text-heavy groups need 24–32px separation, not
just larger outer margins. Main text is 15–16px, supporting text 13–14px. Inputs
stay 16px even inside smaller-text containers to prevent Safari zoom. H1 scales
from about 30 to 40px; primary financial figures can reach 60px.

## Materials and icons

Navigation may use backdrop blur, translucent white and inset highlights.
Record surfaces use high-opacity white; overview panels use a sky tint. Neither
financial values nor charts use optical distortion. The glass house is lightweight
vector artwork with dimensional planes and reflections. It is not a record image.
Reduced-transparency and high-contrast modes replace translucent surfaces with
solid fills and stronger edges. Reduced motion removes spatial transitions.

Keep the existing Icon family. Labels accompany destination icons; icons alone
are reserved for familiar small controls with accessible names. Use a consistent
44px symbol well for actions and activity; severity comes from text and state,
not a different icon style on every card.

## Forms and journeys

Field remains a semantic label. The floating text moves on focus, content or
autofill; date, month, select and file controls keep it raised. Complex hints remain
below the control and are connected with aria-describedby. Do not use placeholder
text as the sole label. Preserve native validation, keyboards and autocomplete.

Property: essentials, optional details, review. Optional sections open on demand;
returning to essentials retains entered values. Quick lease: parties, then money.
Contact: a short single form. Existing rental drafts retain their saved nine-step
sequence and explicit activation; show a roadmap rather than inventing completion.
Dialogs trap focus among visible enabled controls and restore focus on dismissal.

## Navigation and data

The 248px floating manager sidebar is read by frequency (`destinations()` in
`Shell.tsx`): Accueil; "Au quotidien" (Loyers, Messages, Interventions, Banque);
"Patrimoine" (Biens, Baux, Contacts, Documents); "Plus" (Finances, Obligations légales,
Investir, Paramètres, each folding its pages). Every page of the space has an entry
(`src/components/__tests__/menu.test.ts`), and each entry opens a page titled as the
menu names it. A section heading is text, never a control; a group's row toggles the
whole group. On a phone use the existing keyboard-contained drawer. Tenant desktop navigation has icons and labels; mobile
uses a floating bottom bar with 12px side gutters and 8px/safe-area bottom clearance.

"Back" returns to the page the person came from. The space keeps the trail of pages
of each tab (`src/lib/trail.ts`, kept by `TrailKeeper` in the layout); the link at the
top of a sheet and a wizard's first-step "Retour" are `BackLink`: it pops the history
entry (the page comes back where it was scrolled) and names that page, and on a direct
visit it is the link to the list, as before. Tabs, views (`Segments`), month arrows
and filter chips change the address with `replace`: the browser's back button leaves
the screen in one press instead of walking back through every tab looked at. A sheet, a
dialog, the search and the phone's drawer are a step of the history while they show
(`useOverlayHistory`, `src/lib/overlay-history.ts`, used by `Modal`): the back gesture
closes them and leaves the page as it was (same address, same scroll, nothing fetched);
closed by their own button they take their step off again, so the next "back" leaves the
page at once; a page opened from one takes its step, so "back" from that page returns to
the page under the sheet.

What a tenancy owes is said every month together, never by the current month alone:
`leaseStanding()` (`src/lib/gestion/ledger.ts`, the ledger's own `isOverdue` line) on
every `UnitLine`, `card.owed` on a property, `StandingBlock` on the property, lot and
lease sheets, the amount behind on the Biens cards and the lot badges.

Loyers is read by rental unit, not by month (`buildRentBook()`, `src/lib/gestion/rent-book.ts`):
each lot with a tenancy in force, or a former one that still owes, appears once, worst
first, with its amount behind, its state in a word and the months concerned. Choosing one
(`?bien=`) shows its history beside the list from 1280px, as a screen of its own below
(pushed, so the back gesture returns to the list): Mois, Loyer attendu, Encaissé, Statut,
each month opening on its papers and, when behind, on its reminder ladder. What is behind
(red, orange when money came in short) is never added to what is not yet due (neutral).
Payment, reminders, papers, the lease, the tenant's thread and the lot sit behind one
"Actions" menu. A month stays available as an option (`?mois=`); `?ouvrir=<period>` opens
a month in its lot's history (the reminder links land there).

Two levels of management, one set of data. A property's page holds everything about that
property, simply (a summary or a tab per domain, routine actions on the spot); a section
(Loyers, Finances, Interventions, Documents, Baux) holds the same things across the
portfolio with the advanced tools (filters, comparisons, month by month). Both render the
same components over the same engines: the rent history is `RentDetail`, `embedded` in
the lot's Location tab and full in Loyers, so a payment or a reminder recorded on either
is read identically by both. A property links to its section already filtered to it
(`/app/loyers?propriete=<id>`, "Voir dans Loyers"); the section links back to the
property. Nothing is shown twice on one screen. The same pairs hold for Finances
(`/app/finance?bien=`), Interventions (`?bien=`, "Nouvelle intervention" on the property's
lots, each intervention opening on the same work-order sheet at both levels), Baux (`?bien=`,
the "À venir" view from `leaseAhead()`), Documents (`?bien=`, the pieces `documentsOf()` picks
by the record each hangs off, never by a name), Échéances légales, Garanties, Indexation,
États des lieux, Charges locatives, Assurances and Compteurs (all `?bien=`) and the lease: a
property's Location tab summarises the tenancy and each summary opens its section of the
lease in Baux ("Voir dans Baux"), which leads back to the property. Every section narrowed
to a property says it the same way (`PropertyFilter`: the select of the portfolio's
properties and "Voir le bien", on the tab where the same things sit).

A tenant's request has one home, Interventions (`RequestsDesk`): those waiting for a
decision first, then those settled without one; a request made an intervention is followed
as that intervention. It opens on its words, photos and status, "Créer une intervention" and
the way to its conversation. Messages keeps one conversation per tenancy, each request a card
in it with the same decisions (`useRequestActions`), and says where requests are followed.

Everything about a property is reachable from its page; not everything is on its overview.
The head carries the facts and the four figures (tenant, monthly rent, what is owed, next
due date); the overview adds only what needs the owner now: the rent's standing with its
actions, how to reach the tenants, the dossiers in preparation and the interventions still
open, each shown only when there is something to show. The rest has its tab: Location (the
lease and every month), Finances (the year's money, the bills to pay and a bill entered on
the spot, the same `BillRow` and engines as Finances), Technique (type, cadastre, energy,
meters, insurance), Interventions, Documents, Historique. Clarity before the number of
things on screen.

One look per kind of control, measured on every page rather than judged by eye: a button
or a link that acts as one is the 46px pill (`buttonClass`, 44px at least on a phone); a
control that narrows a list (a property, a month, a shelf, a search) is the 44px pill of the
chips beside it (`.crm-filter-control`), never a 56px form field; a chip, a link or a toggle,
is drawn by `chipClass()`; a view switch is a row of
pills (`Segments`); page titles and section headings share the system/Inter stack and one
weight per level.

Show three recommended actions before a labelled disclosure. Recent activity uses
separate dates, event titles, context and amounts. Preserve all facts and links.
Charts plot actual monthly values against a shared zero baseline; selected-month
controls work by touch and keyboard, and exact values remain in a native table.
Tables scroll within their own containers and keep currency/date strings intact.

## Phones

The same components take the phone's shape below `sm` (40rem); the desktop keeps its
layout. The rules live in the shared layer (`globals.css`, `pro/ui.tsx`, the shell):

- **Safe areas.** `viewport-fit=cover`; the insets are `--safe-top/right/bottom/left`, the
  bar is `--bar-h`. The CRM lift rules outrank utilities, so the insets are written into the
  rules themselves (`max(2rem, var(--safe-left))`), never only as a utility class.
- **Fields are 16px by width and by touch** (`max-sm:text-base pointer-coarse:text-base`):
  a phone held sideways is wider than `sm`. Safari never zooms into a field.
- **Hover is for a mouse.** `hover:` is `(hover: hover) and (pointer: fine)`; a tapped card
  never stays lifted. Every tap answers: controls without a press of their own dim to 60%
  while pressed (components layer), and never select their label on a long press.
- **No bounce, no reload under a thumb**: `overscroll-behavior-y: none` on the root for
  touch screens; inner scrollers carry `overscroll-contain`.
- **Sheets and drawers let go like a phone's.** The Modal's sheet (pulled by its header),
  the drawer (pulled left) and the meter sheet (pulled right) follow the finger and close on
  a flick or past halfway: `useDragToDismiss` in `src/lib/gesture.ts` on `springSheet`.
- **Keyboard up**: the `typing:` variant hides what is fixed at the foot of the screen.
- **Installable.** `src/app/manifest.ts`, icons drawn from the logo by
  `scripts/app-icons.mjs`, white `theme-color` (the bars), `color-scheme: only light`.

Tables below 40rem come in two shapes, both set on the `table-scroll` wrapper
and both leaving the markup a table: `table-stack` for a table whose rows carry
actions or a handful of facts (rents, leases, interventions, bills): each row is
a card, each cell captioned by its column (`data-label`), the first cell or the
one marked `data-title` the card's title, the `data-actions` cell a full-width
row of 44px buttons at the foot; `table-fold` for a ledger (charges, insurance,
templates, loans, the tenant's payments): the page hides the secondary columns
(`max-sm:hidden`) and folds their value into the first cell (`sm:hidden`), the
cells may wrap, the figures may not (`data-wrap` lets a long cell wrap). The
manager space's type never goes under 12px on a phone: eyebrows, badges and
headings at 12px, notes at 13px (globals.css, the block after the lift). A view
that takes the screen over a list (a conversation) is a history entry
(`useViewHistory`), a wizard step is one too (`useStepHistory`), and a wizard's
work is kept on the device as it goes (`useDraft`, offered back after a reload).

## Preservation

FR/EN/DE/LU dictionaries remain mandatory. Domain calculations, integer cents,
status maps, permissions, routes and persistence semantics are unchanged. Keep the
sample/real distinction visible. Do not fill an empty account with invented metrics.
