# Personal Dashboard v1: design handoff

This file describes how the app looks: tokens, widgets, layouts and states.

- Design system: **composed** (from Photographer Cam). Its tokens are used unchanged; everything marked *new* below extends it.

All UI text is English. The prototype uses realistic mock data only.

## 1. What is on the canvas

| Artboard | What it shows | Interactive |
| --- | --- | --- |
| Desktop · free layout · 1920 reference · dark | The whole dashboard at 1920 px in the default layout: header, all 11 widgets (Quick links hidden by default), edit mode, Add widget menu, event popover, task views, new task form, notebook tabs and preview, archived column | Yes: Edit layout toggle, hide and re-show widgets, Agenda / Day / Week, Matrix / By due date / By priority, Show completed today, New task, notebook tabs, Markdown preview, Archived expand, sticky note bring-to-front, full screen on every widget (Esc exits), drag to move and resize with smart guides in Edit layout, Notebook word wrap, Timer, Stopwatch with laps, Journal new entry / search / Not filed filter / Filed tick / copy / download, Month calendar (prev / next / Today, click a day for its events). Tweaks: `theme`, `offline`, `bp`, `demoGuides`, `fullscreen` |
| Edit layout · dragging Sticky notes | Desktop in Edit layout, frozen mid-drag: guide lines, 16 px gap labels with the equal-spacing mark, position and size readout | Yes |
| Full screen · Notebook | Notebook filling the window, file list shown, long line wrapped | Yes |
| Tablet · free layout · 1024 reference · dark | Same component at 1024 px with the tablet free layout | Yes |
| Phone · 1 column · light | Same component at 390 px in the phone order, light theme | Yes |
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

This section covers how the layout looks, including the tablet layout.

### Layout model

| Screen | Width | Mode | Reference canvas | Stored (`layout.json`) |
| --- | --- | --- | --- | --- |
| Desktop | ≥ 1200 px | **Free canvas**, absolutely positioned widgets | 1920 px wide, 24 px margins, 16 px gaps | `layouts.desktop`: `{i, x, y, w, h, z}` in px on the reference canvas |
| Tablet | 640–1199 px | **Free canvas**, its own layout | 1024 px wide, same margins and gaps | `layouts.tablet`: same shape |
| Phone | < 640 px | **Stack**, one full-width column | none | `layouts.phoneOrder`: widget ids in order |

- **Narrower window than the reference** (decided 2026-12-17): only positions and widths scale. With `s = window width / 1920` (desktop) or `/ 1024` (tablet), each widget gets `x·s` and `max(w·s, min width)`; `y`, `h` and all text stay at 100 %. A widget clamped to its minimum width pushes the widgets to its right (same rows) along, and the page scrolls sideways only if they no longer fit. Below `s = 0.6` nothing scales further and the page scrolls sideways.
- Overlap is allowed. In Edit mode a click on a widget brings it to the front (`z` + 1); the widget menu has Bring to front and Send to back.
- Hidden widgets keep their position and size; showing one restores both. Quick links is hidden by default and comes back into the first free space.
- Board height = lowest widget bottom; in Edit mode 240 px of empty canvas is added below so a widget can be dragged lower.
- Header: 1 px bottom line, 12/24 padding, wraps on phone.

### Default desktop layout (1920 reference)

| Widget | x | y | w | h |
| --- | --- | --- | --- | --- |
| Clock | 24 | 24 | 360 | 168 |
| Timer | 24 | 208 | 172 | 156 |
| Stopwatch | 212 | 208 | 172 | 156 |
| Calendar | 24 | 380 | 360 | 300 |
| Month | 24 | 696 | 360 | 304 |
| Tasks | 400 | 24 | 520 | 440 |
| Project status | 400 | 480 | 520 | 200 |
| Journal | 400 | 696 | 520 | 304 |
| Notebook | 936 | 24 | 960 | 576 |
| Sticky notes | 936 | 616 | 960 | 384 |
| Quick links | hidden | | 360 | 304 |

Everything ends at y 1000, so on a 1920×1080 screen the whole dashboard fits in the first screen.

### Default tablet layout (1024 reference; design's choice, derived from desktop)

Same relative order as desktop, with Sticky notes and Notebook taking the right two-thirds. On a 1024×768 landscape iPad, Clock, Timer, Stopwatch and Sticky notes are in the first screen.

| Widget | x | y | w | h |
| --- | --- | --- | --- | --- |
| Clock | 24 | 24 | 336 | 168 |
| Timer | 24 | 208 | 160 | 156 |
| Stopwatch | 200 | 208 | 160 | 156 |
| Sticky notes | 376 | 24 | 624 | 340 |
| Calendar | 24 | 380 | 336 | 300 |
| Month | 24 | 696 | 336 | 304 |
| Notebook | 376 | 380 | 624 | 620 |
| Tasks | 24 | 1016 | 488 | 440 |
| Project status | 528 | 1016 | 472 | 200 |
| Journal | 528 | 1232 | 472 | 224 |
| Quick links | hidden | | 336 | 304 |

### Phone order

Clock, Sticky notes, Notebook, Timer, Stopwatch, Calendar, Month, Tasks, Project status, Journal (Quick links hidden). Heights: Sticky notes 492, Notebook 576, Calendar 408, Journal 460; every other widget takes its content height, so the page scrolls instead of the widget. Edit mode reorders by dragging the header.

### Minimum sizes and how content adapts

| Widget | min w × h | Below a threshold |
| --- | --- | --- |
| Clock | 240 × 140 | Height < 200: time 44 px, seconds 22 px, padding 10/14, the "Next" line is dropped |
| Calendar | 280 × 240 | Week view shows the 7-day strip below w 640 and the time grid at w ≥ 640 |
| Month | 280 × 260 | Day cells keep 28 px minimum; below w 300 the weekday header shows one letter |
| Tasks | 360 × 280 | Matrix 2×2 plus a 160 px Unsorted column; quadrant titles truncate with ellipsis; below w 420 quadrant tabs above one list. On phone the quadrants stack, Unsorted last |
| Quick links | 240 × 176 | Below w 240: badge grid, title in the tooltip and accessible name |
| Sticky notes | 320 × 240 | Board keeps note positions; notes past the edge are clamped into view on render, not moved in data |
| Project status | 320 × 160 | Board with 3 equal columns and a 120 px collapsed Archived column; below w 400 the compact list |
| Journal | 320 × 240 | Toolbar stays; entries scroll |
| Timer | 160 × 140 | **Compact below w 240**: header keeps only icon, title and full screen (settings and collapse move to the ⋯ menu); status word hidden; controls are ⋯ (presets, +1 min, label), reset and Start |
| Stopwatch | 160 × 140 | Same compact header; latest lap only, without its total |
| Notebook | 400 × 300 | File list (176 px) hides below w 560; files open from a menu on the first tab |

## 5. Components

### Shell

- **Header**: title "Dashboard" (`title`), save indicator, Add widget (Edit mode only), Edit layout switch button, Settings icon link.
- **Save indicator** (`role="status"`): Saved (`check` icon, `text-muted`), Saving… (spinner, `text-secondary`), Offline · retrying in N s (`alert` icon, `role-red`, 600). Never colour alone.
- **Edit layout** button: a `button` with `aria-pressed`, a 28×16 switch inside (track `line` off, `amber` on; thumb `ink`), label "Edit layout" ("Edit" on phone).
- **Add widget** menu: 248 px popover, `label` "Hidden widgets", one row per hidden widget with "Show" in `amber`; empty text "All widgets are on the board. Hide one with its eye button to see it here."
- **Edit mode**: widget borders turn dashed `text-muted`; each widget shows a grip (drag handle, left of the icon), an eye-off hide button (replaces settings, full screen and collapse), a 24 px resize corner bottom-right. On desktop and tablet the whole header is the drag handle (buttons inside it are not) and a click brings the widget to the front; on phone the header drag reorders. There are no column bands any more; alignment help is the smart guides (section 6). Normal mode shows none of this.

### Widget frame

- `surface`, 1 px `line`, `radius-lg`, overflow hidden.
- Header 44 px: [grip in edit] · module icon (`text-muted`) · title (`widget-title`, ellipsis; editable in widget settings) · module actions · settings (`sliders`) · full screen (`maximize`, becomes `minimize` while full) · collapse (`chevron-up`; `chevron-down` when collapsed).
- **Full screen** (every widget): the widget fills the window, no radius or border, above everything (z 1000), page scroll locked, and browser fullscreen is requested where supported. Esc or the minimize button exits. Entering full screen leaves Edit layout. Content uses the space: Notebook shows its file list, Tasks the full Matrix, Clock 200 px, Timer digits 160 px, Stopwatch 140 px with every lap, Project status the 4-column board. Full screen is view state only; it is not saved in the layout.
- Icon buttons 32 px (44 px under `pointer: coarse`), `radius-sm`, hover `raised`.
- States (States artboard): **empty** (icon 24, one-line title, one-line help, one primary action), **loading** (skeleton bars in `raised`, `aria-busy`), **error** (`alert` in `role-red`, title, cause, "Try again"), **collapsed** (header only; grid height is kept so neighbours do not move).

### Buttons and inputs

- Secondary button: 32 px, `raised` fill, 1 px `line`, `radius-md`, 13/16 500.
- Primary button: same shape, `text` fill, `ink` label. One per view.
- Destructive confirm: `role-red` fill, `ink` label.
- Segmented control: `raised` track, selected segment `text` fill with `ink` label (composed rule).
- Switch: 40×24, `amber` on, `line` off, `ink` thumb, `role="switch"`.
- Inputs: 36–38 px, `ink` fill, 1 px `line`, `radius-sm`+2 (8); focus ring 2 px `amber` offset 2.
- **Form controls** (v1.12.0): nothing is drawn by the browser, so every control follows the theme. The shared pieces are in `apps/web/src/ui` and `styles/controls.css`; use them instead of `<select>`, `<datalist>`, `title` or the date, time, colour and number inputs (a unit test refuses those).
  - **Dropdown** (`Select`): an input-shaped button with a chevron; the list is `surface`, 1 px `line`, radius 12, at least as wide as the field, 30 px rows. Hovered or keyboard row `raised`, chosen row `navy` with a check. Long lists (timezones) have a search field on top. `Combo` is a text field with the same list as suggestions.
  - **Date** (`DateField`): shows "Wed, Dec 23, 2026"; type a date or pick it. The calendar looks like the Month widget: today `navy`, chosen day 2 px `amber` outline, days outside the month `text-muted`, Today / Tomorrow / Clear below. Weeks start on the day set for the Month widget.
  - **Time** (`TimeField`): follows the 24 or 12-hour clock setting; a list of half hours, any other time can be typed ("945", "9:45 pm").
  - **Number** (`NumberField`): own up and down buttons, press and hold repeats. **Slider**: 4 px track, `amber` up to the thumb, `text` thumb.
  - **Colour** (`ColorField`): saturation and brightness area, hue bar, HEX field, and the screen pipette where the browser has one.
  - **Check box** 15 px, radius 4, 1.5 px `text-muted` border; checked `amber` with an `ink` tick. **Radio** the same, round.
  - **Tooltip** (`data-tip`): `raised`, 1 px `line`, radius 6, 12/16, overlay shadow; after 500 ms with a mouse, at once on keyboard focus, never on touch.
  - Esc, or a press outside, closes only the topmost picker, never the dialog under it.
- Chips (filter and rule chips): 28 px pill, selected = `navy` fill, `text` border, check icon.

### Feedback

- **Toast** (neutral): `text` fill, `ink` text, `radius-md`+2, overlay shadow, action as underlined text button. Bottom centre, 16 px up, one at a time; undo toasts last 5 s.
- **Error toast**: `surface` fill, 1 px `role-red` border, red `alert` icon, "Retry" secondary button. Used for rejected TickTick changes after rollback.
- **Banner** inside a widget or under the header: `role-red-fill` for errors (per-source feed failure), `role-amber-fill` for warnings (corrupt file recovered, secrets warning), `navy` for info ("Updated on another device").

### Clock

Hours and minutes in the `clock` style (56/60 mono 500; 44 px in the 168 px tall default slot). **Seconds are half size** (28 px, 22 px compact, `text-secondary`, baseline-aligned) so they never compete with the minutes; full date in `text-secondary`; "NOW" `label` in `amber`, event title, "until 15:00" in mono; 4 px progress bar (`raised` track, `amber` fill, `role="progressbar"`); "Next: Seminar in 1 h 34 min" in `caption`. No events left: "No more events today" in `text-muted`.

### Month (*new*, round 4)

A month grid next to the agenda-style Calendar. Same iCal data as Calendar through `/api/calendar/events` for the visible weeks. Always opens on the current month.

- Top row: "December 2026" (mono 13 600), Today button, previous / next month.
- Grid: Monday first by default, Sunday as a widget setting (weekday `label`s), 5 or 6 week rows filling the widget height. Day number mono 12; days outside the month in `text-muted`. **Today** = `navy` fill. **Selected day** = 2 px `amber` outline (only one, defaults to today). Under each number up to 3 dots (4 px) in the source colours of that day's events, then "+n" (8 px, `text-muted`).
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

### Server status

- Wide: one cell per part (CPU, memory, each disk, each link, fans) with a one-minute graph. Small: one live strip with a legend, and text rows for the rest.
- **Details** (v1.13.0): a click on a cell, legend entry or row opens a dialog. The whole cell is the target (hover: `raised`); its title is the button for the keyboard. Head: swatch, name, current value, close.
  - CPU and Memory, 880 px: graph beside the bars (one per thread; in use, cached, available, swap), then the process list. Graph and bars stay in view while the list scrolls.
  - Process list: 22 px rows, sortable headers with an arrow on the active one, zeros and kernel threads in muted text, 100 rows before "Show all". Below 640 px: PID, CPU %, memory and name only, and the dialog scrolls as one.
  - Disks, links and fans, 640 px: larger graphs with the peak of the last minute, totals, volumes and temperatures as bars.
  - Nothing in the details changes the server.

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

Free-form timestamped entries. The owner files entries into Obsidian by hand, so the widget's job is fast capture and clean Markdown export.

- Toolbar: search field (titles and text), segmented **All / Not filed**, primary **New**.
- New entry: an inline editor at the top with a 2 px `amber` border: optional title (13 600), Markdown body (mono 12/18), "Markdown · Ctrl/Cmd+Enter saves", Cancel / Save. Autosave about 1 s after typing stops.
- List: **newest first, grouped by day**. Day header = `label` ("THU 17 DEC") + rule + **Download day** icon. Entry row: mono time (11, `text-muted`, 38 px column), optional title (13 600), body 13/20 rendered as Markdown, and at the right a **Filed** checkbox (`amber` accent) with **Copy as Markdown** and **Download .md** icon buttons. Filed entries drop to 72 % opacity; filing deletes nothing.
- Export format: YAML front matter, then the body. File name `YYYY-MM-DD-HHmm-title.md`; Download day gives one `YYYY-MM-DD.md` with the day's entries in order.

```markdown
---
date: 2026-12-17T11:15:00+08:00
title: "RIN idea"
---

Plot RIN against extraction date, maybe the old kit is the problem.
```

- Status line (22 px, mono 11, `text-muted`): "5 entries · 3 not filed"; after an export "Copied entry 11:15 as Markdown" / "Downloaded 2026-12-17-1115-rin-idea.md" in `amber` for 3 s.
- Storage: `/data/journal.json`. No Obsidian integration or vault path in v1.

### Timer (*new*)

- Countdown `mm:ss` (`h:mm:ss` from one hour) in mono 40, 34 when compact, 160 in full screen; minutes and seconds equal size here, because a countdown's seconds matter. `label` status at right: PAUSED (`text-muted`), RUNNING (`amber`); hidden when compact.
- 4 px progress bar, elapsed share, `amber` fill. Optional label under the digits.
- Controls: presets **5 / 15 / 25 / 50 m** (chips, editable in widget settings), reset (`undo`), **+1** min, primary Start / Pause / Resume. Click the digits for a custom h:m:s. Compact (w < 240): presets, +1 min and label move into the ⋯ menu.
- **Done**: on every open client the body fills `amber` with `ink` text and flashes once a second (no flashing under reduced motion), status "TIME'S UP", a short chime, a browser notification, and a **Dismiss** button; dismissing on one device dismisses everywhere. If no client was open: "Finished at 14:26" until dismissed.
- One Timer widget is one timer; more timers = more Timer widgets from Add widget.
- State on the server: status, durationMs, endsAt or remainingMs, label; clients correct for clock offset with the server time in every response.

### Stopwatch (*new*)

- **Hours and minutes large, seconds and hundredths smaller** (same rule as Clock): "00:12" mono 32 (26 compact, 140 full screen) + ":34.30" mono 16 (14, 64) in `text-secondary`.
- Lap list under it, newest first: "Lap 2 · 04:51.70 (split) · 00:10:04.10 (total)", mono 11. Compact shows the latest lap only, without total. **Copy laps** (in the ⋯ menu) copies them as a Markdown table.
- Lap (enabled only while running), reset, primary Start / Pause / Resume.
- State on the server: status, startedAt, accumulatedMs, laps; same clock-offset correction as Timer.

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

- Hover: icon buttons and agenda rows get `raised`. No hover-only information: a tooltip also shows on keyboard focus and is read out when it says more than the accessible name.
- Focus: 2 px `amber` ring, 2 px offset, on every interactive element.
- Motion: overlays fade and rise 4 px over 120 ms; drag lift 150 ms; no motion under `prefers-reduced-motion: reduce`. The clock ticks once a second without animation.
- Touch: icon buttons grow to 44 px under `pointer: coarse`; drag handles are the whole header on touch in Edit mode.

### Scrolling inside widgets (round 3)

Rule: a widget should not grow its own scrollbars; the page scrolls instead.

- **One scroll area per widget at most.** Task quadrants and Project status columns no longer scroll on their own; the whole Matrix or board scrolls as one. Quick links, Clock, Timer and Stopwatch are sized so the default content fits with no scroll at all.
- On phone, widgets whose content is a list (Clock, Quick links, Timer, Stopwatch, Month, Tasks, Project status) take their content height, so nothing scrolls inside them. On desktop and tablet the widget menu has **Fit height to content**, which grows the widget instead of scrolling.
- What still scrolls inside: Calendar agenda, Notebook code, Journal entries, Sticky notes when notes go past the board, and any widget the user shrank below its content on desktop. Full screen removes the need in all of them.
- **Thin overlay scrollbar** wherever one remains: 6 px, transparent track, `line`-colour thumb with 3 px radius, **hidden until the pointer is over the widget or focus is inside it** (and while scrolling). CSS: `scrollbar-width: thin; scrollbar-color: transparent transparent`, switching to `var(--line) transparent` on `.widget:hover` / `:focus-within`; the `::-webkit-scrollbar` rules give Safari the same 6 px look. On touch devices the system overlay scrollbar is used as is.

### Free layout: drag, resize and smart guides (desktop and tablet)

Works like object alignment in PowerPoint:

- **Move**: drag the header in Edit layout. **Resize**: drag the bottom-right corner (right and bottom edges move; minimum sizes from section 4 apply).
- **Snap targets**, checked on every pointer move, threshold 6 px on screen:
  - other widgets' left, centre and right edges (x) and top, middle and bottom edges (y);
  - the board's left edge, centre and right edge;
  - **16 px gap** positions next to every other widget (left − 16, right + 16, top − 16, bottom + 16) (design addition, matches the layout gap);
  - **equal spacing**: when a widget sits between two neighbours on one axis, the position where both gaps are equal.
- The nearest target on each axis wins; x and y snap independently. Hold **Alt** to move without snapping.
- **Guides shown while dragging**, in `--guide`, 1 px:
  - a line for each matched edge or centre, spanning both widgets it aligns (full board height for board edges);
  - dashed gap lines to the nearest neighbour on each side (when ≤ 120 px) with a mono label of the distance; equal gaps get "=" after the number, as in PowerPoint's equal-spacing marker;
  - a readout chip at the widget's bottom-left: "x 336  y 0 · 640 × 536" (px at the current width).
- The dragged widget lifts (overlay shadow) and comes to the front. Overlap is allowed; nothing is refused.
- Release saves (Saving… → Saved). Keyboard: focus a widget's header, arrow keys nudge 1 px, Shift+arrow 10 px, Alt+arrows resize; the same snapping applies and an `aria-live` message reads the new position.
- Implementation: `react-moveable` with its snappable guidelines; the gap labels, equal-spacing marks and readout chip are a small custom layer if its built-ins do not match this look.

### Phone stack

Edit mode on phone: drag the header to reorder. No smart guides; the order is the alignment. Full screen works the same everywhere.

## 7. Accessibility checklist for the build

- Real `button`, `a href`, `input` + `label` everywhere; `aria-pressed` on toggles and segments, `aria-expanded` on menus and the Archived column, `role="switch"` on switches, `role="dialog"` / `alertdialog` with focus trap on dialogs.
- `role="status"` for the save indicator and toasts, `role="alert"` for errors.
- Icon-only buttons have `aria-label` ("Hide Calendar", "Collapse Tasks", "Close ideas.md").
- Checkbox labels include the task title ("Complete Reorder qPCR primers").
- Contrast as measured in section 3; `disabled` is never the only carrier of information.

## 8. Open points

1. The Quick links badge uses the `note-*` fills as optional link colours, so a link colour is one of the same 8 names. The spec allows any colour; restricting to 8 keeps contrast safe.
2. **Scaling a narrow window: decided 2026-12-17.** The owner chose to scale positions and widths only; text and heights stay 100 %. Rules in section 4. Effect to check in the build: at 1200 px (s = 0.625) Timer and Stopwatch hit their 160 px minimum and push the column next to them right, so the left column gets wider than its share.
3. **Everything is stored on the server** (round 4): Timer and Stopwatch state included. The browser stores nothing (no localStorage, sessionStorage, IndexedDB or data cookies). Only momentary view state is not saved: full screen, open popovers, Month's selected day.
