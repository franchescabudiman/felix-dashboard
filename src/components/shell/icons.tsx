import type { SVGProps } from "react";

const base = {
  width: 18,
  height: 18,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

/** Agent: task lines with a status dot (matches the mockup glyph). */
export function AgentIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base} {...props}>
      <path d="M4 6.5h13" />
      <path d="M4 11.5h8.5" />
      <path d="M4 16.5h5.5" />
      <circle cx="16.5" cy="16" r="2.4" />
    </svg>
  );
}

/** Knowledge: three linked nodes. */
export function KnowledgeIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base} {...props}>
      <circle cx="5.5" cy="5.5" r="2" />
      <circle cx="18.5" cy="5.5" r="2" />
      <circle cx="12" cy="19" r="2" />
      <path d="M7 7l5 5.2M17 7l-5 5.2M12 12.2V17" />
    </svg>
  );
}
