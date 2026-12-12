/** Two-tone heading used across the prototype ("You are also Like Products"). */
export function SectionTitle({ plain, accent, as: Tag = "h2", className = "" }: { plain: string; accent: string; as?: "h1" | "h2"; className?: string }) {
  return (
    <Tag className={`text-3xl font-semibold tracking-tight md:text-4xl ${className}`}>
      {plain} <span className="text-brand">{accent}</span>
    </Tag>
  );
}
