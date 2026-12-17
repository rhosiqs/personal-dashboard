import { clampFontScale, type Settings, type Widget } from "@pd/shared";

/** A widget's own text size relative to the global one (1 = follow global). Kept in widget.config.fontScale. */
export function widgetFontScale(widget: Widget) {
  return clampFontScale(widget.config.fontScale, 1);
}
/** Effective multiplier for a widget's content: global × widget, kept inside 0.5–3. */
export function effectiveFontScale(widget: Widget, settings: Settings) {
  const g = clampFontScale(settings.display?.fontScale, 1);
  return Math.min(3, Math.max(0.5, Math.round(g * widgetFontScale(widget) * 100) / 100));
}
export const pct = (n: number) => `${Math.round(n * 100)}%`;
