import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import { ActionForm, FormField, FormSelect } from "@/components/action-form";
import { Badge, Button, Card, Notice, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { leadAccounts, leadHooks, leadSecrets } from "@/db/schema";
import { requireOwner } from "@/lib/access";
import { loadChoices, type Choice } from "@/lib/choices";
import { env } from "@/lib/env";
import { SettingsTabs } from "../tabs";
import { addNumber, addPage, moveAccount, saveAppSecret, setAccountActive } from "./actions";

export const metadata: Metadata = { title: "Facebook and WhatsApp leads" };

const permissions = ["leads_retrieval", "pages_manage_metadata", "pages_show_list", "pages_read_engagement", "ads_management"];

export default async function LeadSettingsPage({ params }: PageProps<"/i/[slug]/settings/leads">) {
  const { slug } = await params;
  const access = await requireOwner(slug);
  const { user, institute } = access;
  const { hook, hasSecret, accounts, branchList, courseList } = await asUser(user.id, async (tx) => ({
    hook: (await tx.select().from(leadHooks).where(eq(leadHooks.instituteId, institute.id)))[0],
    hasSecret: (await tx.select({ id: leadSecrets.instituteId }).from(leadSecrets).where(eq(leadSecrets.instituteId, institute.id))).length > 0,
    accounts: await tx.select().from(leadAccounts).where(eq(leadAccounts.instituteId, institute.id)).orderBy(asc(leadAccounts.createdAt)),
    ...(await loadChoices(tx, access)),
  }));
  const time = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: institute.timezone });
  const isReady = Boolean(hook && hasSecret);

  return (
    <>
      <PageTitle title="Settings" />
      <SettingsTabs slug={slug} current="leads" />
      <div className="max-w-2xl space-y-6">
        <Card>
          <h2 className="mb-1 text-lg font-bold">Leads that arrive by themselves</h2>
          <p className="text-stone-700">
            When someone fills in a lead form in your Facebook or Instagram ads, or writes to your WhatsApp Business number for the first
            time, an enquiry is added and is due for a call the same day. You connect your own Meta app, so the leads stay yours.
          </p>
        </Card>

        {accounts.length > 0 && (
          <Card>
            <h2 className="mb-2 text-lg font-bold">Connected</h2>
            <ul className="divide-y divide-stone-200">
              {accounts.map((account) => (
                <li key={account.id} className="py-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-medium">{account.name} {!account.isActive && <Badge muted>Off</Badge>}</p>
                      <p className="text-sm text-stone-600">
                        {account.channel === "page" ? "Facebook and Instagram" : "WhatsApp"}.{" "}
                        {account.lastLeadAt ? `Last lead ${time.format(account.lastLeadAt)}` : "No lead yet"}
                      </p>
                    </div>
                    <form action={setAccountActive.bind(null, slug, account.id, !account.isActive)}>
                      <Button variant="secondary" aria-label={`${account.isActive ? "Turn off" : "Turn on"} ${account.name}`}>{account.isActive ? "Turn off" : "Turn on"}</Button>
                    </form>
                  </div>
                  <details>
                    <summary className="flex min-h-11 cursor-pointer items-center text-sm text-teal-800">Change where the leads go</summary>
                    <ActionForm action={moveAccount.bind(null, slug, account.id)} submit="Save" variant="secondary">
                      <Place branches={branchList} courses={courseList} branchId={account.branchId} courseId={account.courseId} />
                    </ActionForm>
                  </details>
                </li>
              ))}
            </ul>
          </Card>
        )}

        <Card>
          <h2 className="mb-1 flex flex-wrap items-center gap-2 text-lg font-bold">
            Step 1: your Meta app <Badge muted={!isReady}>{isReady ? "Saved" : "Not set up"}</Badge>
          </h2>
          <ol className="mb-4 list-decimal space-y-2 pl-5 text-stone-700">
            <li>Open developers.facebook.com, sign in with the account that manages your page, and create an app of the type Business.</li>
            <li>In the app, open App settings, then Basic. Copy the app secret here.</li>
          </ol>
          <ActionForm action={saveAppSecret.bind(null, slug)} submit="Save app secret">
            <FormField
              label="App secret" name="secret" type="password" required autoComplete="off"
              hint={hasSecret ? "Saved, and not shown again. Enter it again only to change it." : "It is stored encrypted and not shown again."}
            />
          </ActionForm>
          {hook && (
            <div className="mt-6 border-t border-stone-200 pt-4">
              <p className="mb-3 text-stone-700">
                In the app, open Webhooks. Enter these two for the object Page and choose the field <b>leadgen</b>. For WhatsApp, enter them
                again for the object WhatsApp Business Account and choose the field <b>messages</b>. Then switch the app to live.
              </p>
              <dl className="space-y-3 text-sm">
                <div><dt className="font-semibold">Callback URL</dt><dd className="font-mono break-all select-all">{`${env().APP_URL}/api/leads/${hook.code}`}</dd></div>
                <div><dt className="font-semibold">Verify token</dt><dd className="font-mono break-all select-all">{hook.verifyToken}</dd></div>
              </dl>
            </div>
          )}
        </Card>

        {isReady && branchList.length === 0 && <Notice tone="info">Add a branch first. Every page and number sends its leads to one branch.</Notice>}
        {isReady && branchList.length > 0 && (
          <>
            <Card>
              <h2 className="mb-1 text-lg font-bold">Step 2: Facebook and Instagram</h2>
              <p className="mb-4 text-stone-700">
                Instagram ads send their leads through the Facebook page they belong to, so you connect only the page. The access token comes
                from a system user in Meta Business Settings who may manage the page, with these permissions:{" "}
                <span className="font-mono text-sm break-words">{permissions.join(", ")}</span>.
              </p>
              <ActionForm action={addPage.bind(null, slug)} submit="Connect page">
                <FormField label="Page ID" name="pageId" required inputMode="numeric" hint="On Facebook: your page, About, Page transparency" />
                <FormField label="Access token" name="token" type="password" required autoComplete="off" hint="It is stored encrypted and not shown again." />
                <Place branches={branchList} courses={courseList} />
              </ActionForm>
            </Card>
            <Card>
              <h2 className="mb-1 text-lg font-bold">Step 3: WhatsApp</h2>
              <p className="mb-4 text-stone-700">
                Only the first message of someone new becomes an enquiry. Messages from your students are left out, and a person who writes STOP
                gets no more offers. This works with a number on the WhatsApp Business Platform. You answer in the tool you use with it.
              </p>
              <ActionForm action={addNumber.bind(null, slug)} submit="Connect number">
                <FormField label="Name" name="name" required maxLength={120} hint="Only you see this. For example Pune WhatsApp" />
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField label="Phone number ID" name="phoneId" required inputMode="numeric" hint="In the app: WhatsApp, API setup" />
                  <FormField label="WhatsApp Business Account ID" name="accountId" required inputMode="numeric" hint="On the same screen" />
                </div>
                <FormField label="Access token" name="token" type="password" required autoComplete="off" hint="Used once to connect the number. It is not stored." />
                <Place branches={branchList} courses={courseList} />
              </ActionForm>
            </Card>
          </>
        )}
      </div>
    </>
  );
}

function Place({ branches, courses, branchId, courseId }: { branches: Choice[]; courses: Choice[]; branchId?: string; courseId?: string | null }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <FormSelect label="Leads go to" name="branchId" required defaultValue={branchId ?? branches[0]?.id}>
        {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
      </FormSelect>
      <FormSelect label="Course" name="courseId" defaultValue={courseId ?? ""}>
        <option value="">Not decided yet</option>
        {courses.map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
      </FormSelect>
    </div>
  );
}
