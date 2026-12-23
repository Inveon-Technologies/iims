import type { Metadata } from "next";
import { and, desc, eq } from "drizzle-orm";
import { ActionForm, FormCheckbox, FormField, FormSelect, FormTextArea, RowForm } from "@/components/action-form";
import { PAGE_SIZE, Pages, readPage } from "@/components/list-tools";
import { MarkRead, NewBadge } from "@/components/read-marks";
import { Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { batches, branches, notices } from "@/db/schema";
import { requireInstitute } from "@/lib/access";
import { audienceLabels, countUnread, loadPlaces } from "@/lib/notices";
import { markRead, removeNotice, writeNotice } from "./actions";

export const metadata: Metadata = { title: "Notices" };

export default async function NoticesPage({ params, searchParams }: PageProps<"/i/[slug]/notices">) {
  const { slug } = await params;
  const { user, institute, isOwner, isStaff, canManageBranch } = await requireInstitute(slug);
  const page = readPage((await searchParams).page);
  const { rows, unread, places } = await asUser(user.id, async (tx) => ({
    rows: await tx
      .select({ notice: notices, branch: branches.name, batch: batches.name })
      .from(notices)
      .leftJoin(branches, eq(branches.id, notices.branchId))
      .leftJoin(batches, eq(batches.id, notices.batchId))
      .where(and(eq(notices.instituteId, institute.id), eq(notices.isActive, true)))
      .orderBy(desc(notices.createdAt), notices.id)
      .limit(PAGE_SIZE + 1)
      .offset((page - 1) * PAGE_SIZE),
    unread: await countUnread(tx, institute.id),
    places: isStaff ? await loadPlaces(tx, institute.id, canManageBranch) : null,
  }));
  const canWrite = places !== null && (isOwner || places.branchList.length + places.batchList.length > 0);
  const batchIds = new Set(places?.batchList.map(({ id }) => id));
  const time = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: institute.timezone });
  // The newest ones from other people are the ones not read yet.
  const fresh = new Set(page === 1 ? rows.filter(({ notice }) => notice.createdBy !== user.id).slice(0, unread).map(({ notice }) => notice.id) : []);

  return (
    <>
      <PageTitle title="Notices" />
      {unread > 0 && <MarkRead action={markRead.bind(null, slug)} />}
      <div className={`grid items-start gap-6 ${canWrite ? "lg:grid-cols-[3fr_2fr]" : "max-w-3xl"}`}>
        <div className="space-y-4">
          {rows.length === 0 && <Card>No notices yet.</Card>}
          {rows.slice(0, PAGE_SIZE).map(({ notice, branch, batch }) => {
            const mine = isOwner || (notice.batchId ? batchIds.has(notice.batchId) : notice.branchId !== null && canManageBranch(notice.branchId));
            return (
              <Card key={notice.id}>
                <article>
                  <h2 className="flex flex-wrap items-center gap-2 text-lg font-bold break-words">{notice.title} <NewBadge isNew={fresh.has(notice.id)} /></h2>
                  <p className="text-sm text-stone-600">
                    {notice.createdByName}, {time.format(notice.createdAt)}. For {batch ?? branch ?? "the whole institute"}
                    {isStaff && notice.audience !== "everyone" && ` (${audienceLabels[notice.audience].toLowerCase()})`}
                    {isStaff && notice.byEmail && ", also by email"}
                  </p>
                  <p className="mt-3 break-words whitespace-pre-wrap">{notice.body}</p>
                </article>
                {mine && <RowForm action={removeNotice.bind(null, slug, notice.id)} submit="Remove" label={`Remove the notice ${notice.title}`} />}
              </Card>
            );
          })}
          <Pages page={page} hasMore={rows.length > PAGE_SIZE} />
        </div>
        {canWrite && (
          <Card>
            <h2 className="mb-4 text-lg font-bold">Write a notice</h2>
            <ActionForm action={writeNotice.bind(null, slug)} submit="Send notice">
              <FormField label="Title" name="title" required maxLength={150} />
              <FormTextArea label="Text" name="body" required maxLength={4000} rows={6} />
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                <FormSelect label="Where" name="place">
                  {isOwner && <option value="all">Whole institute</option>}
                  {places.branchList.length > 0 && (
                    <optgroup label="Branch">{places.branchList.map(({ id, name }) => <option key={id} value={`branch:${id}`}>{name}</option>)}</optgroup>
                  )}
                  {places.batchList.length > 0 && (
                    <optgroup label="Batch">{places.batchList.map(({ id, name }) => <option key={id} value={`batch:${id}`}>{name}</option>)}</optgroup>
                  )}
                </FormSelect>
                <FormSelect label="Who" name="audience" defaultValue="everyone">
                  {Object.entries(audienceLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </FormSelect>
              </div>
              <FormCheckbox label="Send it to the students by email too" name="byEmail" />
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
