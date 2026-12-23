import type { Metadata } from "next";
import { eq, sql } from "drizzle-orm";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Notice, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { aiSettings } from "@/db/schema";
import { requireOwner } from "@/lib/access";
import { env } from "@/lib/env";
import { SettingsTabs } from "../tabs";
import { setAssistant } from "./actions";

export const metadata: Metadata = { title: "AI assistant" };

export default async function AssistantPage({ params }: PageProps<"/i/[slug]/settings/assistant">) {
  const { slug } = await params;
  const { user, institute } = await requireOwner(slug);
  const { ANTHROPIC_API_KEY, AI_CHECKS_PER_MONTH } = env();
  const { isOn, used } = await asUser(user.id, async (tx) => {
    const [settings] = await tx.select().from(aiSettings).where(eq(aiSettings.instituteId, institute.id));
    const { rows } = await tx.execute<{ used: number }>(sql`select ai_checks_used(${institute.id}) as used`);
    return { isOn: settings?.isOn ?? false, used: rows[0].used };
  });

  return (
    <>
      <PageTitle title="Settings" />
      <SettingsTabs slug={slug} current="assistant" />
      <Card className="max-w-2xl space-y-4">
        <h2 className="flex flex-wrap items-center gap-2 text-lg font-bold">
          AI assistant for teachers <Badge muted={!isOn}>{isOn ? "On" : "Off"}</Badge>
        </h2>
        <p className="text-stone-700">
          A teacher can ask it to read a student&apos;s work, also handwriting on photos. It suggests marks and comments. The teacher checks
          them, changes them if needed, and returns the work. Only where a teacher turns it on for an assignment does work go back without them.
          It can also draft questions for quizzes, and the teacher picks the good ones.
        </p>
        <h3 className="font-semibold">Before you turn it on</h3>
        <ul className="list-disc space-y-1.5 pl-5 text-stone-700">
          <li>The task, the marking guide and the student&apos;s answer and files, or what a teacher writes when asking for questions, are sent to Anthropic, the company that makes the assistant Claude.</li>
          <li>We do not send the student&apos;s name. A name written on the work itself is still visible in it.</li>
          <li>Tell your students, and the parents of students under 18, that you use it.</li>
          <li>It can be wrong, so teachers must read the work before they return it.</li>
        </ul>
        {!ANTHROPIC_API_KEY && !isOn ? (
          <Notice tone="info">Inveon has not set up the assistant on this site yet, so it cannot be turned on.</Notice>
        ) : (
          <>
            <p className="tabular-nums">Used this month: {used} of {AI_CHECKS_PER_MONTH} times</p>
            <ActionForm action={setAssistant.bind(null, slug, !isOn)} submit={isOn ? "Turn off" : "Turn on"} variant={isOn ? "secondary" : "primary"} />
          </>
        )}
      </Card>
    </>
  );
}
