import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-md space-y-3 px-4 py-20">
      <h1>Page not found</h1>
      <p>The address may be wrong, or the item was removed.</p>
      <Link href="/" className="link">Go to your home page</Link>
    </main>
  );
}
