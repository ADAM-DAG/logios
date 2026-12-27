import { Keyboard } from "lucide-react";
import { useState } from "react";
import { Button } from "@/ui";
import { macApp } from "@/lib/services";
import { machineBridge } from "./Machines";

export function MacSettingsLink() {
  const [unavailable, setUnavailable] = useState(false);
  if (!macApp) return null;
  async function open() {
    try {
      const result = await machineBridge()?.postMessage({
        action: "macShortcuts",
        value: "",
      });
      setUnavailable(result?.state !== "opened");
    } catch {
      setUnavailable(true);
    }
  }
  return unavailable ? (
    <span className="text-sm text-t2">Open Logios → Settings… (⌘,)</span>
  ) : (
    <Button size="md" variant="soft" onClick={open}>
      <Keyboard size={16} /> Mac shortcuts
    </Button>
  );
}
