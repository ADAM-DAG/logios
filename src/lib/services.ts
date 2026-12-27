import {
  AudioLines,
  ListTodo,
  Activity,
  DatabaseBackup,
  Server,
  Plug,
  GitBranch,
  Boxes,
  GitPullRequest,
  House,
  ListChecks,
  Mail,
  MessageCircle,
  Network,
} from "lucide-react";
export const macApp = import.meta.env.MODE === "mac-beta" && navigator.userAgent.includes("LogiosMac/1");
export const linuxBeta = import.meta.env.MODE === "linux-beta";
export const dashboardBeta = linuxBeta || import.meta.env.MODE === "mac-beta";
export const icons: Record<string, typeof Mail> = {
  enkrio: ListTodo,
  custom: Plug,
  kuma: Activity,
  restic: DatabaseBackup,
  proxmox: Server,
  gitea: GitBranch,
  mail: Mail,
  github: GitPullRequest,
  vikunja: ListChecks,
  homeassistant: House,
  hermes: MessageCircle,
  chatgpt: MessageCircle,
  ollama: Boxes,
  compatible: Boxes,
  n8n: Network,
  speech: AudioLines,
};
export type AssistantRequest = { goal?: string; model?: string };
export function setupWithAI(request: AssistantRequest = {}) {
  window.dispatchEvent(new CustomEvent("logios:assist", { detail: request }));
}
export function settings(section = "") {
  const target = "#services" + (section ? "/" + section : "");
  if (location.hash !== target) location.hash = target;
  else window.dispatchEvent(new Event("logios:settings"));
}
export function selectedSection() {
  return location.hash.match(/^#services\/([a-z0-9-]+)$/)?.[1];
}
