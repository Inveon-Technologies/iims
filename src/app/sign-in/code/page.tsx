import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CodeForm } from "@/components/auth-forms";
import { AuthShell } from "@/components/auth-shell";
import { getUser } from "@/lib/access";
import { safePath } from "@/lib/paths";

export const metadata: Metadata = { title: "Enter your code" };

export default async function CodePage({ searchParams }: PageProps<"/sign-in/code">) {
  const target = safePath((await searchParams).next);
  if (await getUser()) redirect(target);
  return (
    <AuthShell title="Enter your code">
      <CodeForm next={target} />
    </AuthShell>
  );
}
