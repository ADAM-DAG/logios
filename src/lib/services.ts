import {
  AudioLines,
  Boxes,
  GitPullRequest,
  House,
  ListChecks,
  Mail,
  MessageCircle,
  Network,
} from "lucide-react";
export const icons: Record<string, typeof Mail> = {
  mail: Mail,
  github: GitPullRequest,
  vikunja: ListChecks,
  homeassistant: House,
  hermes: MessageCircle,
  ollama: Boxes,
  compatible: Boxes,
  n8n: Network,
  speech: AudioLines,
};
export function settings(section = "") {
  location.hash = "services" + (section ? "/" + section : "");
  location.reload();
}
export const selectedSection = location.hash.match(
  /^#services\/([a-z]+)$/,
)?.[1];
