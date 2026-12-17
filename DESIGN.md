# Personal Dashboard v1: design handoff

This file is the design half of the build input. `SPEC.md` (sections 1 to 8 of the spec doc) says what the app does; this file says how it looks. Where the two disagree on behaviour, `SPEC.md` wins. Where they disagree on looks, this file wins.

- Spec doc: "Personal Dashboard v1: Spec and Build Prompts" (Claude Doc)
- Design system: **composed** (from Photographer Cam). Its tokens are used unchanged; everything marked *new* below extends it.

All UI text is English. The prototype uses realistic mock data only.

## 1. What is on the canvas

| Artboard | What it shows | Interactive |
| --- | --- | --- |
| Desktop · free layout · dark | The whole dashboard at 1440 px: header, all 11 widgets (Quick links hidden by default), edit mode, Add widget menu, event popover, task views, new task form, notebook tabs and preview, archived column | Yes: Edit layout toggle, hide and re-show widgets, Agenda / Day / Week, Matrix / By due date / By priority, Show completed today, New task, notebook tabs, Markdown preview, Archived expand, sticky note bring-to-front, full screen on every widget (Esc exits), drag to move and resize with smart guides in Edit layout, Notebook word wrap, Timer, Stopwatch with laps, Journal add / copy / download, Month calendar (prev / next / Today, click a day for its events). Tweaks: `theme`, `offline`, `bp`, `demoGuides`, `fullscreen` |
| Edit layout · dragging Sticky notes | Desktop in Edit layout, frozen mid-drag: guide lines, 16 px gap labels with the equal-spacing mark, position and size readout | Yes |
| Full screen · Notebook | Notebook filling the window, file list shown, long line wrapped | Yes |
| Tablet · 6 columns · dark | Same component at 834 px with the `md` stacked layout | Yes |
| Phone · 1 column · light | Same component at 390 px with the `sm` stacked layout, light theme | Yes |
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

### Smart-guide colour (*new*, round 3)

| Token | Dark | Light | Use |
| --- | --- | --- | --- |
| `--guide` | #FF5C8A | #D81B60 | Guide lines, dashed gap lines and gap-label fill while dragging in Edit layout. Exists only during a drag, so it never competes with `amber` |
| `--guide-ink` | #0B0B0C | #FFFFFF | Text on the gap labels and the position readout |

A pink-red was chosen because the board already uses amber (active), red (errors), blue, green and orange (categories); the guide must not read as any of them. A drag that would overlap another widget turns the readout and the widget outline `role-red` instead.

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

### Layout model

The owner asked for PowerPoint-style placement: every widget can be moved and resized freely, and alignment comes from smart guides instead of a column grid. That changes the layout model from react-grid-layout to two modes.

| Breakpoint | Width | Mode | Stored per widget | Gap | Container padding |
| --- | --- | --- | --- | --- | --- |
| `lg` | ≥ 1000 px | **Free layout.** Absolutely positioned boxes on a board | `x`, `w` as fractions of board width (0–1); `y`, `h` in px | Snap to 16 | 24 |
| `md` | 641–999 px | **Stack.** 6-column grid, widgets in order, two short widgets may pair side by side | `order`, `h` in px or `auto`, `half` (true for a 3-column widget) | 16 | 20 |
| `sm` | ≤ 640 px | **Stack.** One column in order | `order`, `h` in px or `auto` | 12 | 12 |

Why fractions for x and w: the board is 1392 px wide at 1440, but a 1280 px laptop should show the same arrangement narrower, not clipped. Heights stay in px because content (lists, code) needs fixed heights. Content max width 1440 px, centred. Header: 1 px bottom line, 12/24 padding, wraps on phone.

The `lg` free layout and the `md`/`sm` stacks are stored separately (`layouts.lg`, `layouts.md`, `layouts.sm`). Rearranging on desktop never reorders the phone. On first run the stack order is derived from the desktop layout (top to bottom, then left to right) and kept once edited.

Widgets never overlap: a drop that would overlap is refused (red outline and readout during the drag, snaps back on release). Board height = lowest widget bottom; in Edit layout it gets 240 px of extra empty space so a widget can be dragged below the others.

### Default layouts

**`lg`** (px at the 1440 reference, board 1392 wide; store x and w ÷ 1392). **Quick links is hidden by default** (round 4); Month takes its place, and Quick links comes back from Add widget into the first free spot, at its last saved size. Sticky notes are the largest widget in the first screen; Calendar, Tasks and Project status were shrunk in round 3.

| Widget | x | y | w | h |
| --- | --- | --- | --- | --- |
| Clock | 0 | 0 | 320 | 216 |
| Month | 0 | 232 | 320 | 304 |
| Quick links | hidden | | 320 | 304 |
| Sticky notes | 336 | 0 | 640 | 536 |
| Calendar | 992 | 0 | 400 | 536 |
| Notebook | 0 | 552 | 760 | 480 |
| Tasks | 776 | 552 | 616 | 480 |
| Journal | 0 | 1048 | 480 | 360 |
| Timer | 496 | 1048 | 264 | 168 |
| Stopwatch | 496 | 1232 | 264 | 176 |
| Project status | 776 | 1048 | 616 | 360 |

Columns line up on purpose: Notebook and the Journal + Timer column both end at 760; Tasks and Project status share x 776 and w 616.

**`md` and `sm`** (order, height; `auto` = as tall as the content, so the page scrolls instead of the widget; `md` half = 3 of 6 columns):

| Order | `md` | `sm` |
| --- | --- | --- |
| 1 | Clock, half, auto · Month, half, auto | Clock, auto |
| 1b | (Quick links, hidden) | Month, auto · (Quick links, hidden) |
| 2 | Sticky notes, 424 | Sticky notes, 492 |
| 3 | Calendar, 424 | Calendar, 408 |
| 4 | Timer, half, auto · Stopwatch, half, auto | Timer, auto |
| 5 | Notebook, 496 | Stopwatch, auto |
| 6 | Tasks, auto | Quick links, auto |
| 7 | Journal, 424 | Journal, 408 |
| 8 | Project status, auto | Notebook, 576 |
| 9 | | Tasks, auto |
| 10 | | Project status, auto |

Only Sticky notes (a board), Calendar (an endless agenda), Notebook (a file) and Journal (grows daily) keep a fixed height on tablet and phone. A user-set height in Edit layout replaces `auto`.

Sticky notes stay in the first screen at every breakpoint (no scrolling on a 1440×900 laptop, an 834×1194 tablet or a 390×844 phone).

### Minimum sizes and how content adapts

`lg` minimums are in px; `md`/`sm` minimum height is the px value rounded up to rows.

| Widget | min w × h (px) | Below a threshold |
| --- | --- | --- |
| Month | 240 × 240 | Day cells keep 28 px minimum; below w 280 the weekday header shows one letter |
| Clock | 240 × 176 | Below w 300: time 40, seconds 20, date short ("Thu 17 Dec"), drops "Next" |
| Quick links | 240 × 176 | Below w 240: badge grid, title in `title` attribute and accessible name |
| Sticky notes | 320 × 256 | Board keeps note positions; notes past the edge are clamped into view on render, not moved in data |
| Calendar | 320 × 320 | Week view shows the 7-day strip below w 640 and the time grid at w ≥ 640 |
| Tasks | 400 × 320 | Matrix 2×2 plus a 160 px Unsorted column needs w ≥ 560 and h ≥ 400. Below that: quadrant tabs above one list. On `sm` the quadrants stack, Unsorted last |
| Notebook | 400 × 280 | File list (176 px) hides below w 560; files open from a menu on the first tab |
| Journal | 320 × 240 | Composer stays; entries scroll |
| Timer | 240 × 160 | Presets collapse into a menu below w 240 |
| Stopwatch | 240 × 160 | Shows the latest lap only when the widget is under 220 px tall; all laps in full screen |
| Project status | 400 × 240 | Board with 3 equal columns and a 120 px collapsed Archived column; below w 400 the compact list |

## 5. Components

### Shell

- **Header**: title "Dashboard" (`title`), save indicator, Add widget (Edit mode only), Edit layout switch button, Settings icon link.
- **Save indicator** (`role="status"`): Saved (`check` icon, `text-muted`), Saving… (spinner, `text-secondary`), Offline · retrying in N s (`alert` icon, `role-red`, 600). Never colour alone.
- **Edit layout** button: a `button` with `aria-pressed`, a 28×16 switch inside (track `line` off, `amber` on; thumb `ink`), label "Edit layout" ("Edit" on phone).
- **Add widget** menu: 248 px popover, `label` "Hidden widgets", one row per hidden widget with "Show" in `amber`; empty text "All widgets are on the board. Hide one with its eye button to see it here."
- **Edit mode**: widget borders turn dashed `text-muted`; each widget shows a grip (drag handle, left of the icon), an eye-off hide button (replaces settings, full screen and collapse), a 24 px resize corner bottom-right. On `lg` the whole header is the drag handle (buttons inside it are not); on `md`/`sm` the grip reorders and the corner changes height only. There are no column bands any more; alignment help is the smart guides (section 6). Normal mode shows none of this.

### Widget frame

- `surface`, 1 px `line`, `radius-lg`, overflow hidden.
- Header 44 px: [grip in edit] · module icon (`text-muted`) · title (`widget-title`, ellipsis; editable in widget settings) · module actions · settings (`sliders`) · full screen (`maximize`, becomes `minimize` while full) · collapse (`chevron-up`; `chevron-down` when collapsed).
- **Full screen** (every widget): the widget fills the window, no radius or border, above everything (z 1000), page scroll locked. Esc, the minimize button or the browser Back gesture exits. Entering full screen leaves Edit layout. Content uses the space: Notebook shows its file list, Tasks the full Matrix, Timer digits 160 px, Stopwatch 120 px with every lap, Project status the 4-column board. Full screen is view state only; it is not saved in the layout.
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

Hours and minutes in the `clock` style (56/60 mono 500). **Seconds are half size** (28 px, `text-secondary`, baseline-aligned) so they never compete with the minutes; full date in `text-secondary`; "NOW" `label` in `amber`, event title, "until 15:00" in mono; 4 px progress bar (`raised` track, `amber` fill, `role="progressbar"`); "Next: Seminar in 1 h 34 min" in `caption`. No events left: "No more events today" in `text-muted`.

### Month (*new*, round 4)

A month grid next to the agenda-style Calendar. Same iCal sources and cache as Calendar; no separate data.

- Top row: "December 2026" (mono 13 600), Today button, previous / next month.
- Grid: Monday first (weekday `label`s), 5 or 6 week rows filling the widget height. Day number mono 12; days outside the month in `text-muted`. **Today** = `navy` fill. **Selected day** = 2 px `amber` outline (only one, defaults to today). Under each number up to 3 dots (4 px) in the source colours of that day's events.
- Bottom line: "Today  3 events · Final exam week, Lab meeting, …" for the selected day, ellipsis.
- Click a day: selects it and opens a popover inside the widget with that day's events (mono time, title, source dot and name), "No events." when empty; Esc or × closes. The event rows open the same read-only event detail as Calendar.
- Keyboard: `role="grid"`, arrow keys move the selected day, Enter opens the popover, PageUp / PageDown change month, Home jumps to today.
- Full screen: cells grow and list event titles (up to 3, then "+2 more") instead of dots.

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

Board: four columns (`ink` panels with role-fill header bands, dot, name, mono count); Archived is a collapsed column (120 px on desktop, 180 px elsewhere) with a "+" toggle and "Collapsed. Open to see stopped projects." Cards: name 13/18 600, description 12/16 `text-secondary` (Markdown), tags as `raised` pills, repo link with external-link icon (underlined, `text-secondary`), "Updated …" right-aligned in `text-muted`. List view: groups by status in the order In progress, Queued, Done, Archived; rows = name · description · first tag · updated.

### Notebook

File list 176 px (`label` "FILES" + new-file button; mono 12 px rows, selected = `navy`). Tabs 34 px on `ink`; active tab `surface`; unsaved dot 7 px `text-secondary`; close button. Editor on `ink`, mono 12/20, gutter 40 px `text-muted`. Syntax colours: `syntax-keyword`, `-string`, `-number`, `-function`, `-comment` (italic). Status bar 24 px mono 11: language · Spaces: 4 · Wrap: on/off · Ln, Col · save state.

**Word wrap, on by default.** Long lines wrap inside the editor (`white-space: pre-wrap`, break anywhere), so there is no horizontal scrollbar. The continuation lines have no line number; the gutter shows the number on the first visual line only. The `wrap` header button toggles it (`aria-pressed`, `amber` when on); the setting is per file type and saved in `settings.json` (`notebook.wrap`, default `true`). With wrap off, the editor scrolls sideways as before. Find bar under the tabs: Find (2 px `amber` border while focused), "1 of 1", Replace, Replace / All, Aa, .*, close. Matches highlighted with `amber` fill and `ink` text; current line `navy`. `.md` files get Source / Split / Preview segmented in the tab row.

### Journal (*new*)

Free-form daily log. The owner moves entries into Obsidian by hand, so the widget's job is fast capture and a clean Markdown export.

- Date row: previous / next day, date in mono, and at right "3 entries · 2026-12-17.md" (`caption`). After an export it says "Copied 3 entries as Markdown" or "Downloaded 2026-12-17.md" in `amber` for 3 s.
- Entries: mono time (11 px, `text-muted`, 38 px column) + body 13/20 rendered as Markdown (same rules as Sticky notes). Click an entry to edit it in place (mono source, Done).
- Composer: 2-line mono textarea "Write anything. Markdown works." + Add. Cmd/Ctrl+Enter adds. The entry is stamped with the current time in the dashboard timezone.
- Header actions: **Copy as Markdown** and **Download .md**. Format, one file per day, ready for an Obsidian daily-notes folder:

```markdown
# 2026-12-17

## 08:40
Slept badly. Coffee **before** the 9:00 meeting was a mistake.

## 11:15
Idea: plot RIN against extraction date…
```

- Storage: `data/journal/YYYY-MM-DD.md` on the server in exactly this format, so the data folder itself can be synced or copied into a vault. No delete-after-export; the owner deletes old days by hand if wanted.

### Timer (*new*)

- Countdown `mm:ss` in mono 40 (160 in full screen); minutes and seconds equal size here, because a countdown's seconds matter. `label` status at right: PAUSED (`text-muted`), RUNNING (`amber`).
- 4 px progress bar, elapsed share, `amber` fill.
- Presets 5 m / 15 m / 25 m (chips, selected `aria-pressed`), click the digits to type a custom time, reset (`undo` icon), primary Start / Pause.
- **Done**: the body fills `amber` with `ink` text, status "TIME'S UP", button "Restart"; a short chime plays once (setting: Sound on/off), a browser notification is sent if permission was granted, and a toast "Timer done: 25 min" appears even when the widget is off screen. Stays in this state until Restart or reset.
- **Running state lives on the server** (decided): `end_at` timestamp, or `remaining_ms` when paused, so a refresh or a second device shows the same countdown and the alert still fires on the open device.

### Stopwatch (*new*)

- Elapsed `hh:mm:ss` in mono 34 with **tenths smaller** (18, `text-secondary`); 120/60 in full screen.
- Lap list under it, newest first: "Lap 2 · 04:51.7 (split) · 00:10:04.1 (total)", mono 11.
- Lap (enabled only while running), reset, primary Start / Pause.
- Server-side state like Timer (decided): `started_at`, `accumulated_ms`, `laps[]`, so it keeps counting across refreshes and devices.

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

### Scrolling inside widgets (round 3)

Rule: a widget should not grow its own scrollbars; the page scrolls instead.

- **One scroll area per widget at most.** Task quadrants and Project status columns no longer scroll on their own; the whole Matrix or board scrolls as one. Quick links, Clock, Timer and Stopwatch are sized so the default content fits with no scroll at all.
- On `md` and `sm`, widgets whose content is a list (Clock, Quick links, Timer, Stopwatch, Tasks, Project status) take their content height (`auto`), so nothing scrolls inside them.
- What still scrolls inside: Calendar agenda, Notebook code, Journal entries, Sticky notes when notes go past the board, and any widget the user shrank below its content on desktop. Full screen removes the need in all of them.
- **Thin overlay scrollbar** wherever one remains: 6 px, transparent track, `line`-colour thumb with 3 px radius, **hidden until the pointer is over the widget or focus is inside it** (and while scrolling). CSS: `scrollbar-width: thin; scrollbar-color: transparent transparent`, switching to `var(--line) transparent` on `.widget:hover` / `:focus-within`; the `::-webkit-scrollbar` rules give Safari the same 6 px look. On touch devices the system overlay scrollbar is used as is.

### Free layout: drag, resize and smart guides (`lg`)

Works like object alignment in PowerPoint:

- **Move**: drag the header in Edit layout. **Resize**: drag the bottom-right corner (right and bottom edges move; minimum sizes from section 4 apply).
- **Snap targets**, checked on every pointer move, threshold 6 px on screen:
  - other widgets' left, centre and right edges (x) and top, middle and bottom edges (y);
  - the board's left edge, centre and right edge;
  - **16 px gap** positions next to every other widget (left − 16, right + 16, top − 16, bottom + 16);
  - **equal spacing**: when a widget sits between two neighbours on one axis, the position where both gaps are equal.
- The nearest target on each axis wins; x and y snap independently. Hold **Alt** to move without snapping.
- **Guides shown while dragging**, in `--guide`, 1 px:
  - a line for each matched edge or centre, spanning both widgets it aligns (full board height for board edges);
  - dashed gap lines to the nearest neighbour on each side (when ≤ 120 px) with a mono label of the distance; equal gaps get "=" after the number, as in PowerPoint's equal-spacing marker;
  - a readout chip at the widget's bottom-left: "x 336  y 0 · 640 × 536" (px at the current width).
- The dragged widget lifts (overlay shadow, z above others). Overlap → readout and outline turn `role-red` ("Overlaps a widget · release to cancel"), and release puts the widget back.
- Release saves (Saving… → Saved). Keyboard alternative: focus a widget's grip, arrow keys move 16 px (Shift: 1 px), Alt+arrows resize; the same snapping applies and an `aria-live` message reads the new position.
- Implementation note: this replaces react-grid-layout on `lg`. A small pointer-events module (or `react-moveable`, which ships snapping guidelines) is enough; positions are plain numbers in `layouts.lg`.

### Stack layout (`md`, `sm`)

Tablets and phones are too narrow for free placement to stay usable, and touch dragging next to scrolling misfires. So in Edit layout: drag the grip (whole header on touch) to reorder, drag the bottom edge to change height in 72 px rows, and on `md` the widget menu has "Half width" so two short widgets (Clock, Quick links, Timer, Stopwatch) can pair. No smart guides there; the order is the alignment. Full screen works the same on every breakpoint.

## 7. Accessibility checklist for the build

- Real `button`, `a href`, `input` + `label` everywhere; `aria-pressed` on toggles and segments, `aria-expanded` on menus and the Archived column, `role="switch"` on switches, `role="dialog"` / `alertdialog` with focus trap on dialogs.
- `role="status"` for the save indicator and toasts, `role="alert"` for errors.
- Icon-only buttons have `aria-label` ("Hide Calendar", "Collapse Tasks", "Close ideas.md").
- Checkbox labels include the task title ("Complete Reorder qPCR primers").
- Contrast as measured in section 3; `disabled` is never the only carrier of information.

## 8. Open points

1. The Quick links badge uses the `note-*` fills as optional link colours, so a link colour is one of the same 8 names. The spec allows any colour; restricting to 8 keeps contrast safe.
2. **SPEC changes needed before the build** (round 3). SPEC §2.1 and §3 still describe react-grid-layout and grid-unit layouts. They need: `layouts.lg` as `{x, y, w, h}` with x/w as fractions and y/h in px; `layouts.md` / `layouts.sm` as `{order, h, half}`; four new widget types (`month`, `journal`, `timer`, `stopwatch`), Quick links hidden in the default layout, with their data (`data/journal/*.md`, timer and stopwatch state in `widgets.json`); `notebook.wrap` in settings. the spec doc is the place to change it; this file only shows how it looks.
3. **Decided in round 4: everything is stored on the server**, Timer and Stopwatch state included. No widget keeps state only in the browser; `localStorage` may cache for speed but the server copy wins. View-only state (full screen, open popovers, Month's selected day and visible month) is the only exception.
