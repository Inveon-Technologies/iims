import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { ActionForm, FormCheckbox, FormField } from "@/components/action-form";
import { Badge, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { messageSettings } from "@/db/schema";
import { requireOwner } from "@/lib/access";
import { feeDayChoices } from "@/lib/forms";
import { templates } from "@/lib/message-text";
import { connectWhatsapp, disconnectWhatsapp, saveReminders, sendTest } from "../actions";
import { MessageTabs } from "../tabs";

export const metadata: Metadata = { title: "Reminder settings" };

export default async function ReminderSettingsPage({ params }: PageProps<"/i/[slug]/messages/settings">) {
  const { slug } = await params;
  const { user, institute } = await requireOwner(slug);
  const [settings] = await asUser(user.id, (tx) =>
    tx.select().from(messageSettings).where(eq(messageSettings.instituteId, institute.id)),
  );
  const connected = Boolean(settings?.whatsappPhoneId);

  return (
    <>
      <PageTitle title="Messages" />
      <MessageTabs slug={slug} current="settings" />
      <div className="max-w-2xl space-y-6">
        <Card>
          <h2 className="mb-1 text-lg font-bold">Reminders</h2>
          <p className="mb-4 text-stone-700">
            Nothing is sent until you turn it on here. Messages for today can go out as soon as you save.
          </p>
          <ActionForm action={saveReminders.bind(null, slug)} submit="Save reminders">
            <fieldset>
              <legend className="text-sm font-medium">Remind students of unpaid fees</legend>
              <div className="grid sm:grid-cols-2">
                {feeDayChoices.map(({ day, label }) => (
                  // The key makes React keep the saved choice after the browser resets the form.
                  <label key={`${day} ${settings?.feeDays.includes(day)}`} className="flex min-h-11 items-center gap-2">
                    <input
                      type="checkbox"
                      name="feeDays"
                      value={day}
                      defaultChecked={settings?.feeDays.includes(day)}
                      className="size-5 accent-teal-700"
                    />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="text-sm font-medium">Other messages</legend>
              <FormCheckbox
                label="Tell absent students, 15 minutes after the teacher finishes attendance"
                name="missedClass"
                defaultChecked={settings?.missedClass}
              />
              <FormCheckbox
                label="Email branch admins the number of enquiries to call each day"
                name="callList"
                defaultChecked={settings?.callList}
              />
              <FormCheckbox
                label="Email students a receipt for each payment and refund. Online payments always get one"
                name="receipts"
                defaultChecked={settings?.receipts}
              />
            </fieldset>
            <FormField
              label="Time for fee reminders and calls"
              name="sendAt"
              type="time"
              required
              min="08:00"
              max="20:00"
              defaultValue={(settings?.sendAt ?? "09:00").slice(0, 5)}
            />
          </ActionForm>
        </Card>
        <Card>
          <h2 className="mb-1 text-lg font-bold">Email</h2>
          <p className="mb-4 text-stone-700">Emails show {institute.name} as the sender. See how one looks:</p>
          <ActionForm action={sendTest.bind(null, slug, "email")} submit="Email me a test" />
        </Card>
        <Card>
          <h2 className="mb-1 flex flex-wrap items-center gap-2 text-lg font-bold">
            WhatsApp <Badge muted={!connected}>{connected ? "Connected" : "Not connected"}</Badge>
          </h2>
          <p className="mb-4 text-stone-700">
            Messages come from your institute&apos;s own WhatsApp Business number, and Meta charges you for them. They go only
            to students marked as having agreed.
          </p>
          <details className="mb-4" open={!connected}>
            <summary className="min-h-11 cursor-pointer py-2 font-medium">How to set it up</summary>
            <ol className="list-decimal space-y-3 pl-5 text-stone-700">
              <li>Add your number to the WhatsApp Business Platform in your Meta Business account.</li>
              <li>
                In WhatsApp Manager, create these texts with named variables. Choose the category Marketing for the offer and Utility for the others, and copy the name
                and words exactly:
                {Object.values(templates).map(({ name, text }) => (
                  <span key={name} className="mt-2 block rounded-md bg-stone-100 p-3 text-sm">
                    <span className="block font-mono font-medium select-all">{name}</span>
                    <span className="block break-words select-all">{text}</span>
                  </span>
                ))}
              </li>
              <li>Create a permanent access token for a system user who may send WhatsApp messages.</li>
              <li>Enter the details here when Meta has approved the texts.</li>
            </ol>
          </details>
          <ActionForm action={connectWhatsapp.bind(null, slug)} submit="Save WhatsApp">
            <FormField label="Phone number ID" name="phoneId" required inputMode="numeric" defaultValue={settings?.whatsappPhoneId ?? ""} />
            <FormField
              label="Access token"
              name="token"
              type="password"
              autoComplete="off"
              hint={connected ? "Saved, and not shown again. Leave this empty to keep it." : "It is stored encrypted and not shown again."}
            />
            <FormField
              label="Language of the texts"
              name="language"
              required
              maxLength={6}
              defaultValue={settings?.whatsappLanguage ?? "en"}
              hint="The code of the language you chose, such as en or en_US"
            />
          </ActionForm>
          {connected && (
            <div className="mt-6 space-y-6 border-t border-stone-200 pt-6">
              <ActionForm action={sendTest.bind(null, slug, "whatsapp")} submit="Send a test on WhatsApp">
                <FormField label="Your WhatsApp number" name="phone" type="tel" required maxLength={20} />
              </ActionForm>
              <ActionForm action={disconnectWhatsapp.bind(null, slug)} submit="Disconnect WhatsApp" />
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
