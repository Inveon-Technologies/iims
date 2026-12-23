import type { Metadata } from "next";
import { sql } from "drizzle-orm";
import { AuthShell } from "@/components/auth-shell";
import { ButtonLink } from "@/components/ui";
import { asVisitor } from "@/db";
import type { OnlineStatus } from "@/db/schema";
import { getUser, requireId } from "@/lib/access";
import { formatMoney } from "@/lib/money";
import { checkPayment } from "@/lib/online-payments";
import { notFound } from "next/navigation";
import { CheckAgain } from "./check-again";

export const metadata: Metadata = { title: "Payment", robots: { index: false }, referrer: "no-referrer" };

type Result = { status: OnlineStatus; purpose: "fee" | "subscription" | "course"; amount: string; institute: string; slug: string; url: string | null };

/**
 * Where Razorpay sends people after they pay. It also adds details to the address, which are not
 * used: only Razorpay's own answer counts. A parent can see this page without a login.
 */
export default async function PayPage({ params }: PageProps<"/pay/[id]">) {
  const { id } = await params;
  requireId(id);
  await checkPayment(id);
  const [result] = await asVisitor(
    async (tx) => (await tx.execute<Result>(sql`select * from online_payment_result(${id})`)).rows,
  );
  if (!result) notFound();
  const amount = formatMoney(Number(result.amount));
  const paid = result.status === "paid";
  const [path, label] = {
    fee: ["/fees", "Go to fees"],
    subscription: ["/subscription", "Go to the subscription"],
    course: ["", "Start learning"],
  }[result.purpose];
  // Who buys a course gets into the institute only once it is paid.
  const back = (await getUser()) && (
    result.purpose === "course" && !paid
      ? <ButtonLink href={`/learn/${result.slug}`} variant="secondary">Back to the courses</ButtonLink>
      : <ButtonLink href={`/i/${result.slug}${path}`} variant={result.purpose === "course" ? "primary" : "secondary"}>{label}</ButtonLink>
  );

  if (paid) {
    return (
      <AuthShell title="Payment received">
        <p className="mb-6">
          {result.purpose === "course"
            ? `Thank you. ${result.institute} has received your payment of ${amount}, and your place is ready. The receipt is on the Fees page. If you cannot open the course, call the institute.`
            : result.purpose === "fee"
            ? `Thank you. ${result.institute} has received your payment of ${amount}.`
            : `Thank you. Your payment of ${amount} is received, and the subscription of ${result.institute} is active.`}
        </p>
        {back}
      </AuthShell>
    );
  }
  if (result.status === "closed") {
    return (
      <AuthShell title="This payment link is closed">
        <p className="mb-6">Nothing was paid with it. To pay {result.institute}, open a new link.</p>
        {back}
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Payment not confirmed yet">
      <p className="mb-6">
        We are waiting to hear about your payment of {amount} to {result.institute}. This page looks again by itself. If money
        has left your account, do not pay again. The receipt follows as soon as the payment is confirmed.
      </p>
      <div className="flex flex-wrap gap-3">
        {result.url && <ButtonLink href={result.url}>I have not paid yet</ButtonLink>}
        {back}
      </div>
      <CheckAgain />
    </AuthShell>
  );
}
