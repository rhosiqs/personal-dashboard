import { createContext, useContext } from "react";
import type { Widget } from "@pd/shared";
import type { Mode } from "./layoutMath";

export type WidgetCtx = {
  widget: Widget;
  width: number;
  height: number;
  fullscreen: boolean;
  mode: Mode;
  editing: boolean;
  actionsEl: HTMLElement | null;
  setConfig: (patch: Record<string, unknown>) => void;
};
export const WidgetContext = createContext<WidgetCtx | null>(null);
export function useWidget() {
  const c = useContext(WidgetContext);
  if (!c) throw new Error("useWidget outside a widget");
  return c;
}
export function cfg<T>(w: Widget, key: string, fallback: T): T {
  const v = w.config[key];
  return (v === undefined || v === null ? fallback : v) as T;
}
