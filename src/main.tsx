import { createRoot } from "react-dom/client";
import { Setup } from "./app/Setup";
import "./styles.css";

// Visual treatment only. Native capabilities are checked by the Mac app.
if (/Logios(Mac|Server)\/1\b/.test(navigator.userAgent)) {
  document.documentElement.dataset.logiosMac = "";
}

createRoot(document.getElementById("root")!).render(<Setup />);
