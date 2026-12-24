import Link from "next/link";
import { basePath, type Area } from "@/features/questions/labels";

const tabs = { excel: ["Excel", "/upload"], paper: ["Word or PDF", "/upload/paper"], ai: ["Draft with AI", "/upload/ai"] } as const;

export function AddTabs({ area, here }: { area: Area; here: keyof typeof tabs }) {
  return (
    <nav aria-label="Ways to add questions" className="flex flex-wrap gap-2">
      {Object.entries(tabs).map(([key, [name, path]]) => (
        <Link key={key} href={basePath[area] + path} aria-current={key === here} className="rounded-md border border-line bg-white px-4 py-2 hover:border-brand aria-[current=true]:border-brand aria-[current=true]:bg-tint aria-[current=true]:font-medium">{name}</Link>
      ))}
    </nav>
  );
}
