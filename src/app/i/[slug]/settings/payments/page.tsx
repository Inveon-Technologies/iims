import type { Metadata } from "next";
import { eq, sql } from "drizzle-orm";
import { ActionForm, FormField } from "@/components/action-form";
import { Badge, Card, Notice, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { paymentSettings } from "@/db/schema";
import { requireOwner } from "@/lib/access";
import { SettingsTabs } from "../tabs";
import { connectPayments, disconnectPayments } from "./actions";

export const metadata: Metadata = { title: "Online payment" };

export default async function PaymentSettingsPage({ params }: PageProps<"/i/[slug]/settings/payments">) {
  const { slug } = await params;
  const { user, institute } = await requireOwner(slug);
  const { keyId, open } = await asUser(user.id, async (tx) => {
    const [settings] = await tx.select().from(paymentSettings).where(eq(paymentSettings.instituteId, institute.id));
    const { rows } = await tx.execute<{ open: number }>(sql`
      select count(*)::int as open from online_payments
      where institute_id = ${institute.id} and purpose <> 'subscription' and status = 'open' and expires_at > now()`);
    return { keyId: settings?.keyId ?? null, open: rows[0].open };
  });

  return (
    <>
      <PageTitle title="Settings" />
      <SettingsTabs slug={slug} current="payments" />
      <Card className="max-w-2xl">
        <h2 className="mb-1 flex flex-wrap items-center gap-2 text-lg font-bold">
          Razorpay <Badge muted={!keyId}>{keyId ? "On" : "Off"}</Badge>
        </h2>
        <p className="mb-4 text-stone-700">
          Students pay their fees by UPI, card or net banking, and the receipt is made by itself. The money goes straight into
          your institute&apos;s own Razorpay account. Razorpay charges you its fee for each payment.
        </p>
        {keyId?.startsWith("rzp_test_") && (
          <div className="mb-4">
            <Notice tone="info">
              These are test keys, so no real money moves. Students do not see the button yet. You can try it from a
              student&apos;s fees page, and cancel the receipt afterwards.
            </Notice>
          </div>
        )}
        <details className="mb-4" open={!keyId}>
          <summary className="min-h-11 cursor-pointer py-2 font-medium">How to set it up</summary>
          <ol className="list-decimal space-y-2 pl-5 text-stone-700">
            <li>Open an account at razorpay.com in the name of your institute, and finish its checks.</li>
            <li>In the Razorpay dashboard, open Account and Settings, then API keys, and generate a key in live mode.</li>
            <li>Copy the key ID and the key secret here. Razorpay shows the secret only once.</li>
          </ol>
        </details>
        {open > 0 && (
          <div className="mb-4">
            <Notice tone="info">
              {open === 1 ? "1 payment link is" : `${open} payment links are`} still open. If you change to another Razorpay
              account or turn this off now, look in the old account for payments that come in through them.
            </Notice>
          </div>
        )}
        <ActionForm action={connectPayments.bind(null, slug)} submit="Save keys">
          <FormField label="Key ID" name="keyId" required autoComplete="off" defaultValue={keyId ?? ""} />
          <FormField
            label="Key secret"
            name="secret"
            type="password"
            autoComplete="off"
            hint={keyId ? "Saved, and not shown again. Enter it again only to change the keys." : "It is stored encrypted and not shown again."}
          />
        </ActionForm>
        {keyId && (
          <div className="mt-6 border-t border-stone-200 pt-6">
            <ActionForm action={disconnectPayments.bind(null, slug)} submit="Turn off online payment" />
          </div>
        )}
      </Card>
    </>
  );
}
