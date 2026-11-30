import Link from "next/link";

export default function Home() {
  return (
    <main className="m-auto flex w-full max-w-sm flex-col gap-4 p-6">
      <h1 className="text-3xl font-semibold">See Decide Act</h1>
      <p className="text-muted">この端末の役割を選んでください。</p>
      <Link href="/eye" className="btn">眼（iPhone）</Link>
      <Link href="/console" className="btn-quiet text-center">脳（Mac）</Link>
    </main>
  );
}
