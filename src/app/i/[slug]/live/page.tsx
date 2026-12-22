import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { PAGE_SIZE, Pages, readPage, Tabs } from "@/components/list-tools";
import { LiveClassList } from "@/components/live-class-list";
import { Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { liveClasses } from "@/db/schema";
import { requireInstitute } from "@/lib/access";
import { loadLiveClasses } from "@/lib/live-classes";

export const metadata: Metadata = { title: "Classes" };

export default async function LiveClassesPage({ params, searchParams }: PageProps<"/i/[slug]/live">) {
  const { slug } = await params;
  const { user, institute, isStaff } = await requireInstitute(slug);
  const query = await searchParams;
  const page = readPage(query.page);
  const earlier = query.show === "earlier";
  const rows = await asUser(user.id, (tx) =>
    loadLiveClasses(tx, eq(liveClasses.instituteId, institute.id), !earlier, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE),
  );
  const base = `/i/${slug}/live`;
  return (
    <>
      <PageTitle title="Classes" />
      <Tabs
        label="Which classes"
        items={[
          { href: base, label: "Coming", current: !earlier },
          { href: `${base}?show=earlier`, label: "Earlier and recordings", current: earlier },
        ]}
      />
      <Card>
        {rows.length === 0 && (
          <p>{earlier ? "No earlier classes yet." : isStaff ? "No classes planned. Open a batch to plan one." : "No classes planned for you yet."}</p>
        )}
        <LiveClassList slug={slug} rows={rows.slice(0, PAGE_SIZE)} timezone={institute.timezone} showBatch />
      </Card>
      <Pages page={page} hasMore={rows.length > PAGE_SIZE} query={earlier ? { show: "earlier" } : {}} />
    </>
  );
}
