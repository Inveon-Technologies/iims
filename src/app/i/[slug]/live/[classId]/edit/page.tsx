import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ActionForm, RowForm } from "@/components/action-form";
import { LiveClassFields } from "@/components/live-class-fields";
import { Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { liveClasses, liveClassLinks } from "@/db/schema";
import { requireId, requireStaff } from "@/lib/access";
import { splitMoment } from "@/lib/assignments";
import { setClassActive, updateClass } from "../../actions";

export const metadata: Metadata = { title: "Edit class" };

export default async function EditLiveClassPage({ params }: PageProps<"/i/[slug]/live/[classId]/edit">) {
  const { slug, classId } = await params;
  const { user, institute, canManageBranch, teacherBranchIds } = await requireStaff(slug);
  requireId(classId);
  const [found] = await asUser(user.id, (tx) =>
    tx
      .select({ lesson: liveClasses, link: liveClassLinks.link })
      .from(liveClasses)
      .leftJoin(liveClassLinks, eq(liveClassLinks.classId, liveClasses.id))
      .where(and(eq(liveClasses.id, classId), eq(liveClasses.instituteId, institute.id))),
  );
  if (!found || !(canManageBranch(found.lesson.branchId) || teacherBranchIds.includes(found.lesson.branchId))) notFound();
  const { lesson, link } = found;
  const start = splitMoment(lesson.startsAt, institute.timezone);
  return (
    <>
      <PageTitle title={`Edit ${lesson.name}`} />
      <Card>
        <ActionForm action={updateClass.bind(null, slug, lesson.id)} submit="Save changes">
          <LiveClassFields
            values={{ ...lesson, link, day: start.day, startTime: start.time, endTime: splitMoment(lesson.endsAt, institute.timezone).time }}
          />
        </ActionForm>
      </Card>
      <Card className="mt-6">
        <p className="text-sm text-stone-600">{lesson.isActive ? "Students no longer see a cancelled class." : "This class is cancelled. Students cannot see it."}</p>
        <RowForm
          action={setClassActive.bind(null, slug, lesson.id, !lesson.isActive)}
          submit={lesson.isActive ? "Cancel class" : "Bring back"} label={`${lesson.isActive ? "Cancel" : "Bring back"} ${lesson.name}`}
        />
      </Card>
    </>
  );
}
