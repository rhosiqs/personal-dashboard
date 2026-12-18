import "./zod-setup";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { installWheelScrollGuard } from "./lib/wheelScroll";
import "./styles/tokens.css";
import "./styles/app.css";
import "./styles/widgets.css";
import { App } from "./app/App";

installWheelScrollGuard();
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
