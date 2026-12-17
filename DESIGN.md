# Personal Dashboard v1: design handoff

This file is the design half of the build input. `SPEC.md` (sections 1 to 8 of the spec doc) says what the app does; this file says how it looks. Where the two disagree on behaviour, `SPEC.md` wins. Where they disagree on looks, this file wins.

- Spec doc: "Personal Dashboard v1: Spec and Build Prompts" (Claude Doc)
- Design system: **composed** (from Photographer Cam). Its tokens are used unchanged; everything marked *new* below extends it.

All UI text is English. The prototype uses realistic mock data only.

## 1. What is on the canvas

| Artboard | What it shows | Interactive |
| --- | --- | --- |
| Desktop · 12 columns · dark | The whole dashboard at 1440 px: header, all 7 widgets, edit mode, Add widget menu, event popover, task views, new task form, notebook tabs and preview, archived column | Yes: Edit layout toggle, hide and re-show widgets, Agenda / Day / Week, Matrix / By due date / By priority, Show completed today, New task, notebook tabs, Markdown preview, Archived expand, sticky note bring-to-front. Tweaks: `theme`, `offline`, `bp` |
| Tablet · 6 columns · dark | Same component at 834 px with the `md` layout | Yes |
| Phone · 1 column · light | Same component at 390 px with the `sm` layout, light theme | Yes |
| Widget states and small sizes | Frame states (empty, loading, error, collapsed, edit), every widget at its minimum size, toasts, banners, save indicator | No |
| Module details | Calendar week view with popover, task drag and drop, rule hint, task detail, delete confirm, sticky note edit / rendered / pinned / colour picker, project list view, notebook find and replace with Markdown split | No |
| Settings (3 artboards) | Backup with full import flow (errors, preview, confirm dialog, done), TickTick with Matrix rules editor and filter menu, Calendar sources | Yes: section nav, import flow, confirm dialog. Tweaks: `section`, `ticktickConnected`, `theme` |
| Login | Single password field, wrong-password state | Yes |
| Handoff tokens | Every token below with swatches and measured contrast, both themes | No |

Every board has a `theme` tweak (dark / light).

## 2. Principles carried over from composed

- Chrome stays grey. Colour is reserved for meaning (task quadrants, priority, project status, calendar sources) and for the one active colour.
- **One active colour: `amber`.** It marks the current state only: Edit layout switch on, the "Now" label and progress bar in Clock, the current-time line in Calendar, focus rings, checked checkboxes, the selected event outline, the active Markdown-preview toggle, find matches. It is never a category colour.
- `navy` = selected surface (selected file, selected settings section, Today pill, selected chip). `army-green` = confirmed or saved fill (TickTick Connected, Import complete). Both are fills with `text` on top, never text colours.
- Numbers are instruments: every time, date, count and code line is IBM Plex Mono so digits do not jump.
- Line icons, 16 px, 1.75 stroke, round caps, `currentColor`. No filled icons, no emoji in chrome (a user may put an emoji in a Quick link badge; that is data).
- Colour never stands alone. Every quadrant, priority, status and source colour sits next to its name, and the save indicator has an icon and a word.

### Extension of composed: the category amber

The spec asks for an *amber* role (Urgent & Not Important, Medium priority, Queued). composed reserves `amber` (#D6A64A) for the active state. So the category amber is a separate token, `role-amber` (#E8904A dark, #9A5410 light), shifted towards orange so the two do not read as the same thing. It is always paired with its label. Decided 2026-12-17: composed is a guide, not a closed palette, so the dashboard adds its own colours where meaning needs them; `role-amber` stays separate.

## 3. Tokens

Paste into the global stylesheet. Theme handling: Settings stores `system | light | dark`. For `system`, resolve with `matchMedia('(prefers-color-scheme: dark)')` and listen for changes; then set `data-theme` on `<html>`. No theme value is stored in the browser.

```css
:root, [data-theme="dark"] {
  color-scheme: dark;
  --ink: #0B0B0C;
  --surface: #161617;
  --raised: #1F1F21;
  --line: #2C2C2F;
  --text: #EDEBE7;
  --text-secondary: #A9A6A0;
  --text-muted: #8A8781;
  --disabled: #55534F;
  --amber: #D6A64A;
  --army-green: #5E6B44;
  --navy: #23304D;
  --role-red: #E5706A;
  --role-red-fill: #3A1E1D;
  --role-amber: #E8904A;
  --role-amber-fill: #3B2715;
  --role-blue: #7AA2EA;
  --role-blue-fill: #1C2840;
  --role-green: #7FC483;
  --role-green-fill: #1E3020;
  --role-grey: #9C9993;
  --role-grey-fill: #262628;
  --note-yellow: #4A4020;
  --note-orange: #4D3220;
  --note-pink: #4A2638;
  --note-purple: #36294D;
  --note-blue: #22324D;
  --note-teal: #1F3D3D;
  --note-green: #283D24;
  --note-grey: #2E2E30;
  --source-purple: #A98BE0;
  --source-teal: #5FC1B5;
  --source-pink: #E57AA6;
  --source-yellow: #D9C25A;
  --syntax-keyword: #A98BE0;
  --syntax-string: #7FC483;
  --syntax-number: #E8904A;
  --syntax-function: #7AA2EA;
  --scrim: rgba(0,0,0,.6);
  --shadow-overlay: 0 12px 32px rgba(0,0,0,.55);
  --source-blue: var(--role-blue);
  --source-orange: var(--role-amber);
  --source-green: var(--role-green);
  --source-grey: var(--role-grey);
  --syntax-comment: var(--text-muted);
}
[data-theme="light"] {
  color-scheme: light;
  --ink: #F3F1ED;
  --surface: #FFFFFF;
  --raised: #E7E4DE;
  --line: #D2CEC6;
  --text: #1C1B19;
  --text-secondary: #4F4C47;
  --text-muted: #6A6761;
  --disabled: #B3AFA8;
  --amber: #946410;
  --army-green: #D9DEC9;
  --navy: #D8DEEA;
  --role-red: #B3362F;
  --role-red-fill: #F8E1DF;
  --role-amber: #9A5410;
  --role-amber-fill: #F7E6D2;
  --role-blue: #2C5FB0;
  --role-blue-fill: #DEE6F5;
  --role-green: #2E7533;
  --role-green-fill: #DDEEDC;
  --role-grey: #6A6761;
  --role-grey-fill: #ECEAE6;
  --note-yellow: #FBF0B8;
  --note-orange: #FCDDBF;
  --note-pink: #F9D6E4;
  --note-purple: #E5DAF5;
  --note-blue: #D6E4F7;
  --note-teal: #CDEDE8;
  --note-green: #DCEFD0;
  --note-grey: #E7E4DE;
  --source-purple: #6B4BB0;
  --source-teal: #1E7A70;
  --source-pink: #A83A6A;
  --source-yellow: #8A7300;
  --syntax-keyword: #6B4BB0;
  --syntax-string: #2E7533;
  --syntax-number: #9A5410;
  --syntax-function: #2C5FB0;
  --scrim: rgba(28,27,25,.35);
  --shadow-overlay: 0 12px 32px rgba(28,27,25,.16);
  --source-blue: var(--role-blue);
  --source-orange: var(--role-amber);
  --source-green: var(--role-green);
  --source-grey: var(--role-grey);
  --syntax-comment: var(--text-muted);
}
```

Shadows: only overlays (popovers, menus, dialogs, toasts, sticky notes) use `--shadow-overlay`. Widgets and cards have no shadow; layering is by fill (`ink` < `surface` < `raised`) and 1 px `line`.

### Semantic colour mapping (final token names)

| Concept | Value | Token (dot, bar, swatch, icon) | Token (header band, drop target) |
| --- | --- | --- | --- |
| Task quadrant | Urgent & Important | `role-red` | `role-red-fill` |
| | Not Urgent & Important | `role-blue` | `role-blue-fill` |
| | Urgent & Not Important | `role-amber` | `role-amber-fill` |
| | Not Urgent & Not Important | `role-grey` | `role-grey-fill` |
| | Unsorted | none: dashed `text-muted` outline swatch, dashed `line` border, no fill | none |
| TickTick priority | High (5) | `role-red` | |
| | Medium (3) | `role-amber` | |
| | Low (1) | `role-blue` | |
| | None (0) | `role-grey` | |
| Project status | In progress | `role-blue` | `role-blue-fill` |
| | Queued | `role-amber` | `role-amber-fill` |
| | Done | `role-green` | `role-green-fill` |
| | Archived | `role-grey` | `role-grey-fill` |
| Calendar source | user pick from 8 | `source-yellow`, `-orange`, `-pink`, `-purple`, `-blue`, `-teal`, `-green`, `-grey` | `raised` block with a 3 px source bar |
| Sticky note | user pick from 8, no meaning | `note-yellow` … `note-grey` (the 8 `NoteColor` values) | text on top is `text` |
| Errors | feed failed, save failed, rejected change | `role-red` text and icon, `role-red-fill` banner | |
| Warnings | secrets warning, corrupt file, rule hint | `role-amber` icon, `role-amber-fill` banner | |

Contrast (WCAG 2.1, measured, see the tokens artboard): every `role-*` passes 4.5:1 as text on `surface` and `ink` in both themes (lowest 5.0:1). `text` on every `*-fill` and `note-*` passes 8.6:1 or better. In the light theme `role-green` and `role-grey` drop to about 4.45:1 on `raised`, so do not put role-coloured text on `raised` in light. Light `source-yellow` is 4.6:1 on `surface`: fine as a dot, do not use it as text.

### Type

| Style | Spec | Use |
| --- | --- | --- |
| `title` | Inter 17/22 600 | Header title, page and dialog titles, section cards |
| `widget-title` *new* | Inter 14/20 600 | Widget header |
| `body` | Inter 14/20 400 | Rows, inputs, settings labels |
| `body-sm` *new* | Inter 13/18 500 | Task, project and agenda titles; toasts |
| `caption` | Inter 11/16 (12/16 in lists) | Meta lines, hints, helper text |
| `label` | Inter 10/12 600, uppercase, 0.07em | Section labels, day headers, readout labels |
| `readout` | IBM Plex Mono 12–13 / 16–20 500 | Times, dates, counts, code, file names |
| `clock` *new* | IBM Plex Mono 56/60 500 (36/40 at min size) | Clock time; seconds in `text-secondary` |

Fonts are bundled with the app (no runtime CDN): Inter 400/500/600 and IBM Plex Mono 400/500, `woff2`, `font-display: swap`.

### Spacing and shape

4 px grid (composed `space-1` … `space-6`). Radii: `radius-lg` 16 for widgets, dialogs and settings cards; `radius-md` 10 for inner panels (quadrants, project columns, banners, buttons); 8 for cards and agenda rows; `radius-sm` 6 for chips, icon buttons, code; `radius-pill` for switches, tags and pills.

## 4. Layout

### Grid (react-grid-layout)

| Breakpoint | Width | Columns | Row height | Margin (gap) | Container padding |
| --- | --- | --- | --- | --- | --- |
| `lg` | ≥ 1000 px | 12 | 72 | 16 | 24 |
| `md` | 641–999 px | 6 | 72 | 16 | 20 |
| `sm` | ≤ 640 px | 1 | 72 | 12 | 12 |

Content max width 1440 px, centred. Header: 1 px bottom line, 12/24 padding, wraps on phone.

### Default layouts (x, y, w, h in grid units)

Sticky notes sit in the first screen at every breakpoint (no scrolling on a 1440×900 laptop, an 834×1194 tablet or a 390×844 phone). Calendar is 6 rows on desktop, not a full-height column; it scrolls inside.

| Widget | lg | md | sm |
| --- | --- | --- | --- |
| Clock | 0, 0, 3, 3 | 0, 0, 3, 3 | 0, 0, 1, 3 |
| Sticky notes | 3, 0, 5, 6 | 3, 0, 3, 6 | 0, 3, 1, 5 |
| Calendar | 8, 0, 4, 6 | 0, 6, 6, 5 | 0, 8, 1, 5 |
| Quick links | 0, 3, 3, 3 | 0, 3, 3, 3 | 0, 13, 1, 3 |
| Tasks | 0, 6, 8, 6 | 0, 11, 6, 7 | 0, 16, 1, 12 |
| Notebook | 8, 6, 4, 6 | 0, 18, 6, 5 | 0, 28, 1, 6 |
| Project status | 0, 12, 12, 4 | 0, 23, 6, 5 | 0, 34, 1, 10 |

### Minimum sizes and how content adapts

| Widget | minW × minH | Below a threshold |
| --- | --- | --- |
| Clock | 2 × 3 | At w < 4: time 36/40, date short ("Thu 17 Dec"), Now line keeps title and bar, drops "Next" |
| Calendar | 3 × 3 (default 4 × 6) | Week view shows the 7-day strip below w 8 and the time grid at w ≥ 8. Day view shows the hour grid and scrolls to now |
| Tasks | 3 × 3 | Matrix 2×2 plus Unsorted column needs w ≥ 6 and h ≥ 5. Below that: quadrant tabs (U&I, NU&I, U&NI, More) above one list. On `sm` the quadrants stack, Unsorted last |
| Quick links | 2 × 3 | Below w 3: badge grid, title in `title` attribute and accessible name |
| Sticky notes | 3 × 4 | Board keeps note positions; notes past the edge are clamped into view on render, not moved in data. Keep it in the first screen when rearranging defaults |
| Project status | 3 × 3 | Board needs w ≥ 8; below it, the compact list. On `md` the board scrolls sideways |
| Notebook | 4 × 4 | File list (176 px) hides below w 6; files open from a menu on the first tab |

## 5. Components

### Shell

- **Header**: title "Dashboard" (`title`), save indicator, Add widget (Edit mode only), Edit layout switch button, Settings icon link.
- **Save indicator** (`role="status"`): Saved (`check` icon, `text-muted`), Saving… (spinner, `text-secondary`), Offline · retrying in N s (`alert` icon, `role-red`, 600). Never colour alone.
- **Edit layout** button: a `button` with `aria-pressed`, a 28×16 switch inside (track `line` off, `amber` on; thumb `ink`), label "Edit layout" ("Edit" on phone).
- **Add widget** menu: 248 px popover, `label` "Hidden widgets", one row per hidden widget with "Show" in `amber`; empty text "All widgets are on the board. Hide one with its eye button to see it here."
- **Edit mode**: widget borders turn dashed `text-muted`; each widget shows a grip (drag handle, left of the icon), an eye-off hide button (replaces settings and collapse), a resize corner bottom-right. Grid guides: 12 column bands in `raised` at 45 % opacity behind the widgets. Normal mode shows none of this.

### Widget frame

- `surface`, 1 px `line`, `radius-lg`, overflow hidden.
- Header 44 px: [grip in edit] · module icon (`text-muted`) · title (`widget-title`, ellipsis; editable in widget settings) · module actions · settings (`sliders`) · collapse (`chevron-up`; `chevron-down` when collapsed).
- Icon buttons 32 px (44 px under `pointer: coarse`), `radius-sm`, hover `raised`.
- States (States artboard): **empty** (icon 24, one-line title, one-line help, one primary action), **loading** (skeleton bars in `raised`, `aria-busy`), **error** (`alert` in `role-red`, title, cause, "Try again"), **collapsed** (header only; grid height is kept so neighbours do not move).

### Buttons and inputs

- Secondary button: 32 px, `raised` fill, 1 px `line`, `radius-md`, 13/16 500.
- Primary button: same shape, `text` fill, `ink` label. One per view.
- Destructive confirm: `role-red` fill, `ink` label.
- Segmented control: `raised` track, selected segment `text` fill with `ink` label (composed rule).
- Switch: 40×24, `amber` on, `line` off, `ink` thumb, `role="switch"`.
- Inputs: 36–38 px, `ink` fill, 1 px `line`, `radius-sm`+2 (8); focus ring 2 px `amber` offset 2.
- Chips (filter and rule chips): 28 px pill, selected = `navy` fill, `text` border, check icon.

### Feedback

- **Toast** (neutral): `text` fill, `ink` text, `radius-md`+2, overlay shadow, action as underlined text button. Bottom centre, 16 px up, one at a time; undo toasts last 5 s.
- **Error toast**: `surface` fill, 1 px `role-red` border, red `alert` icon, "Retry" secondary button. Used for rejected TickTick changes after rollback.
- **Banner** inside a widget or under the header: `role-red-fill` for errors (per-source feed failure), `role-amber-fill` for warnings (corrupt file recovered, secrets warning), `navy` for info ("Updated on another device").

### Clock

Time `clock` style with seconds in `text-secondary`; full date in `text-secondary`; "NOW" `label` in `amber`, event title, "until 15:00" in mono; 4 px progress bar (`raised` track, `amber` fill, `role="progressbar"`); "Next: Seminar in 1 h 34 min" in `caption`. No events left: "No more events today" in `text-muted`.

### Calendar

- Toolbar: segmented Agenda / Day / Week, timezone at right in `caption`.
- Per-source error row: `role-red-fill` banner, "Club feed failed: 404." bold, "Other calendars are up to date.", "Retry" link-button.
- Agenda: day header = `label` ("THU 17 DEC"), today gets a `navy` "TODAY" pill. Row = button: mono time column 84 px ("13:30–15:00" or "All day"), title `body-sm` 500, meta line with 8 px source dot + "Source · Location".
- Day: 44 px per hour, mono hour labels, events as `raised` blocks with a 3 px source bar, `amber` 2 px now-line.
- Week (w ≥ 8): 7 columns, 36 px per hour, all-day lane on top, legend of sources in the toolbar, selected event gets a 2 px `amber` outline.
- Event popover: 280 px (full width minus 24 inside narrow widgets), title 15/20 600, mono time, location, source dot and label, description rendered as safe Markdown, footer "Read-only. Edit this event in Google Calendar."

### Tasks

- Toolbar: segmented Matrix / By due date / By priority, list filter button ("All lists"), "Show completed today" checkbox, primary "New task".
- Header meta (wide only): "TickTick · synced 1 min ago".
- Quadrant panel: `ink` fill, `radius-md`, header band in the role fill with a 10 px role swatch, name 12/18 600, mono count. Unsorted: dashed border, dashed outline swatch, no fill, right column spanning both rows.
- **Task card**: `surface`, 1 px `line`, radius 8. Checkbox (15 px, `amber` accent), title `body-sm` 500, meta line 11/16: flag icon + priority word in the priority colour · due · list name. Overdue due text is `role-red` 600 and starts with "Overdue ·". Completed: checked, title struck through, stays in place until the day ends when "Show completed today" is on.
- Drag: lifted card rotates −2°, overlay shadow, 2 px `amber` outline. Drop target quadrant gets a 2 px role-colour border and role fill, plus a dashed slot "Drop to set priority to Medium".
- Rule hint (quadrant rule needs date, list or tag the task lacks): `role-amber` alert icon + "This quadrant's rule also needs … TickTick may place it elsewhere."
- List views: groups as `label` in the group's colour with a mono count; By due date groups are Overdue (red), Today, Tomorrow, Next 7 days, Later, No date.
- Task form (dialog, max 460 px): Title, Notes (Markdown, mono textarea), Due date, Time, All day, Priority segmented with flag icons (None, Low, Medium, High) and a live hint "Goes to Not Urgent & Important with the default Matrix rules.", List select, Cancel / Create task.
- Task detail: title with checkbox, edit and delete icon buttons, priority / due / list line, notes rendered, "Checklist · read-only in v1".
- Delete confirm: "Delete this task?" / "“Renew library books” will be deleted in TickTick too. This cannot be undone from the dashboard." / Cancel / Delete (red).

### Quick links

Groups with a `label` name; links are 32 px chips: 24 px badge (`radius-sm`, link colour as a `note-*` fill, default `line`; letter or emoji, 12 px 600) + title 13 px on a `raised` chip. Edit mode: chips get a grip on hover and drag within and between groups. Minimum size: badge-only grid.

### Sticky notes

Board fill `ink`. Notes absolutely positioned, `radius-sm`, overlay shadow, `note-*` fill, `text` on top, 12/17 body. Pin icon top-right when pinned (pinned notes always above unpinned). Resize grip bottom-right at 50 % opacity.

**Markdown.** The body is GitHub-flavoured Markdown, stored as the raw source in `notes.json` (`body`). Rendered with the shared Markdown styles (section "Markdown") scaled to the note: headings 13–14 600, bullet and numbered lists, task lists, **bold**, *italic*, `inline code` (mono on a 22 % grey wash so it reads on every note colour), code blocks, links (underlined, open in a new tab), tables. Raw HTML is stripped.

- Rendered mode: a click on the note brings it to the front and opens the editor. A click on a task-list checkbox toggles `[ ]` / `[x]` in the source directly, without opening the editor, and autosaves.
- Edit mode: 2 px `amber` outline, the note grows to at least 200 px tall while editing, mono 12/18 Markdown source, footer "Markdown" with pin, delete and Done. Click outside or Done to render. Autosave 800 ms after typing stops.
- Colour picker: 4×2 grid of 32 px swatches, selected has `amber` border and a check, the name below.

### Project status

Board: four columns (`ink` panels with role-fill header bands, dot, name, mono count); Archived is a 180 px collapsed column with a "+" toggle and "Collapsed. Open to see stopped projects." Cards: name 13/18 600, description 12/16 `text-secondary` (Markdown), tags as `raised` pills, repo link with external-link icon (underlined, `text-secondary`), "Updated …" right-aligned in `text-muted`. List view: groups by status in the order In progress, Queued, Done, Archived; rows = name · description · first tag · updated.

### Notebook

File list 176 px (`label` "FILES" + new-file button; mono 12 px rows, selected = `navy`). Tabs 34 px on `ink`; active tab `surface`; unsaved dot 7 px `text-secondary`; close button. Editor on `ink`, mono 12/20, gutter 40 px `text-muted`. Syntax colours: `syntax-keyword`, `-string`, `-number`, `-function`, `-comment` (italic). Status bar 24 px mono 11: language · Spaces: 4 · Ln, Col · save state. Find bar under the tabs: Find (2 px `amber` border while focused), "1 of 1", Replace, Replace / All, Aa, .*, close. Matches highlighted with `amber` fill and `ink` text; current line `navy`. `.md` files get Source / Split / Preview segmented in the tab row.

### Markdown

Shared styles for notes, task notes, project descriptions, event descriptions and Notebook preview: h1 20/26, h2 17/22, h3 15/20 (600); lists with 18 px indent; task lists as disabled checkboxes with `amber` accent; tables with 1 px `line` header rule and mono numbers right-aligned; inline code mono 12 on `raised` with radius 4; code blocks `ink` with syntax colours; links `text` underlined, open in a new tab. Raw HTML is stripped (spec).

### Settings

Back link "Dashboard" + title. Left nav 200–240 px (selected `navy`), content max 1120 px, sections as `surface` cards with 1 px row separators.

- General: Timezone select, Theme segmented (System, Light, Dark), Clock format (24-hour, 12-hour), Show seconds switch.
- Calendar sources: rows with 20 px colour swatch, label, masked mono URL (`…/private-••••••••/basic.ics`), status line (Test passed · N events in `role-green`, Last fetch failed: 404 in `role-red`), Test / Edit / Remove. Add source: Label, Secret address (mono), 8 colour swatches, Test, Save source, and the warning "Anyone with this address can read the calendar…".
- TickTick: Connected pill (`army-green`) with scope and expiry, Disconnect; App credentials row; **Matrix rules**: numbered rows in check order, quadrant swatch + name, Priority chips (multi-select), "+ Filter" menu (Lists any of…, Tags any of…, Due date: Any, Overdue, Today, Within N days, No date); Inbox switch. Not connected: grey pill + primary "Connect TickTick".
- Security: Require a password switch (off by default), password field disabled until on.
- Backup: Export (primary) with the secrets warning beside it (`role-amber-fill`, lock icon, the spec's exact sentence); Import: Choose file → errors list (red outline, each error with its JSON path, "Nothing was changed.") or preview (6 count tiles + credentials line) → confirm dialog → done banner (`army-green`). Safety snapshot switch; Restore last snapshot with the snapshot file name and time, same confirm dialog.
- Confirm dialog: "Replace current data?" / "This replaces all current dashboard data and secrets on the server." / "A safety snapshot is saved first. Other open devices will reload." / Cancel / Replace current data (red).

### Login

Centred 340 px column: lock tile + "Dashboard", Password (44 px, 16 px text so iOS does not zoom), primary Sign in full width, wrong password: field border and message "Wrong password. Try again." in `role-red`.

## 6. Interaction details

- Hover: icon buttons and agenda rows get `raised`. No hover-only information: every hover title also exists in the accessible name.
- Focus: 2 px `amber` ring, 2 px offset, on every interactive element.
- Motion: overlays fade and rise 4 px over 120 ms; drag lift 150 ms; no motion under `prefers-reduced-motion: reduce`. The clock ticks once a second without animation.
- Touch: icon buttons grow to 44 px under `pointer: coarse`; drag handles are the whole header on touch in Edit mode.

## 7. Accessibility checklist for the build

- Real `button`, `a href`, `input` + `label` everywhere; `aria-pressed` on toggles and segments, `aria-expanded` on menus and the Archived column, `role="switch"` on switches, `role="dialog"` / `alertdialog` with focus trap on dialogs.
- `role="status"` for the save indicator and toasts, `role="alert"` for errors.
- Icon-only buttons have `aria-label` ("Hide Calendar", "Collapse Tasks", "Close ideas.md").
- Checkbox labels include the task title ("Complete Reorder qPCR primers").
- Contrast as measured in section 3; `disabled` is never the only carrier of information.

## 8. Open points

1. The Quick links badge uses the `note-*` fills as optional link colours, so a link colour is one of the same 8 names. The spec allows any colour; restricting to 8 keeps contrast safe.
2. Edit mode shows grid guides as full-height column bands; react-grid-layout has no built-in guides, so this is a small absolutely positioned layer behind the grid.
