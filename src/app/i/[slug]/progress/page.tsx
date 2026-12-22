import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProgressReport } from "@/components/progress-report";
import { PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { requireInstitute } from "@/lib/access";
import { loadStudentProgress, ownStudentIds } from "@/lib/progress";

export const metadata: Metadata = { title: "My progress" };

export default async function ProgressPage({ params }: PageProps<"/i/[slug]/progress">) {
  const { slug } = await params;
  const { user, institute, roles } = await requireInstitute(slug);
  if (!roles.includes("student")) notFound();
  const progress = await asUser(user.id, async (tx) =>
    loadStudentProgress(tx, institute.id, await ownStudentIds(tx, institute.id, user.id), institute.timezone),
  );
  return (
    <>
      <PageTitle title="My progress" />
      <ProgressReport slug={slug} progress={progress} timezone={institute.timezone} />
    </>
  );
}
