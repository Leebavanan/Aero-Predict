import { BrainCircuit, Cpu, LayoutDashboard, Radar, SlidersHorizontal, Wrench } from "lucide-react";

export const NAV_GROUPS = [
  {
    label: "Daily view",
    items: [
      { to: "/", label: "Overview", icon: LayoutDashboard, end: true },
      { to: "/engines", label: "Engines", icon: Radar },
      { to: "/maintenance", label: "Maintenance", icon: Wrench },
    ],
  },
  {
    label: "Explore",
    items: [
      { to: "/scenario", label: "What-if lab", icon: SlidersHorizontal },
      { to: "/twin", label: "Digital twin", icon: Cpu },
      { to: "/model", label: "How it works", icon: BrainCircuit },
    ],
  },
];

export function resolvePageLabel(pathname) {
  if (pathname === "/") return "Overview";
  if (pathname === "/engines") return "Engines";
  if (pathname.startsWith("/engines/")) return "Engine details";
  if (pathname === "/maintenance") return "Maintenance";
  if (pathname === "/scenario") return "What-if lab";
  if (pathname === "/twin") return "Digital twin";
  if (pathname === "/model") return "How it works";
  return "Page not found";
}
