import { Briefcase, House, MessagesSquare, Settings, Workflow } from "lucide-react";
import type { ComponentType, SVGProps } from "react";
import { KnowledgeIcon } from "./icons";

export interface NavItem {
  href: string;
  label: string;
  /** Shorter label for the phone tab bar. */
  shortLabel?: string;
  icon: ComponentType<SVGProps<SVGSVGElement> & { size?: number }>;
}

export const NAV: NavItem[] = [
  { href: "/", label: "Home", icon: House },
  { href: "/threads", label: "Threads", icon: MessagesSquare },
  { href: "/workflow", label: "Workflow", icon: Workflow },
  { href: "/knowledge", label: "Knowledge", icon: KnowledgeIcon },
  { href: "/businesses", label: "Businesses", shortLabel: "Business", icon: Briefcase },
  { href: "/settings", label: "Settings", icon: Settings },
];

export const isActive = (href: string, pathname: string) =>
  href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/");
