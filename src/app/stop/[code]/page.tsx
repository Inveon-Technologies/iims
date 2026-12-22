import type { Metadata } from "next";
import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { notFound } from "next/navigation";
import { Button, Card, Mark } from "@/components/ui";
import { asVisitor } from "@/db";

export const metadata: Metadata = { title: "Offers", robots: { index: false } };

async function stop(code: string) {
  "use server";
  await asVisitor((tx) => tx.execute(sql`select stop_offers(${code})`));
  revalidatePath("/stop/[code]", "page");
}

/** Opened from the link in an offer. It asks first, because mail programs open links by themselves. */
export default async function StopPage({ params }: PageProps<"/stop/[code]">) {
  const { code } = await params;
  const { rows } = await asVisitor((tx) =>
    tx.execute<{ institute_name: string; brand_color: string; offers_ok: boolean }>(sql`select * from get_offer_choice(${code})`),
  );
  const choice = rows[0];
  if (!choice) notFound();
  return (
    <main className="mx-auto w-full max-w-xl px-4 py-12">
      <Card className="space-y-4">
        <p className="flex items-center gap-3 text-lg font-bold">
          <Mark name={choice.institute_name} color={choice.brand_color} /> {choice.institute_name}
        </p>
        {choice.offers_ok ? (
          <>
            <h1 className="text-2xl font-bold">Stop getting offers?</h1>
            <p>You will get no more offers from {choice.institute_name}. They can still call you about your enquiry.</p>
            <form action={stop.bind(null, code)}><Button>Stop offers</Button></form>
          </>
        ) : (
          <>
            <h1 className="text-2xl font-bold">You get no more offers</h1>
            <p>{choice.institute_name} will not send you offers. You can close this page.</p>
          </>
        )}
      </Card>
    </main>
  );
}
