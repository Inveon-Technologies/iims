import type { Metadata } from "next";
import { sql } from "drizzle-orm";
import { notFound } from "next/navigation";
import { cache } from "react";
import { renderSVG } from "uqr";
import { PrintButton } from "@/components/print-button";
import { Notice } from "@/components/ui";
import { asVisitor } from "@/db";
import { env } from "@/lib/env";
import { formatDay } from "@/lib/teaching";

type Certificate = {
  number: string; name: string; course_name: string; institute_name: string; branch_name: string;
  brand_color: string; issued_on: string; is_cancelled: boolean;
};

const find = cache(async (code: string) => {
  const { rows } = await asVisitor((tx) =>
    tx.execute<Certificate>(sql`select number, name, course_name, institute_name, branch_name, brand_color, issued_on::text, is_cancelled from get_certificate(${code})`),
  );
  return rows[0] ?? null;
});

export async function generateMetadata({ params }: PageProps<"/certificate/[code]">): Promise<Metadata> {
  const found = await find((await params).code);
  return { title: found ? `Certificate ${found.number}` : "Certificate not found", robots: { index: false } };
}

/** Open to anyone with the link, so that a certificate can be shared and checked. */
export default async function CertificatePage({ params }: PageProps<"/certificate/[code]">) {
  const { code } = await params;
  const found = await find(code);
  if (!found) notFound();
  return (
    <main className="mx-auto w-full max-w-4xl space-y-6 px-4 py-8 print:max-w-none print:space-y-0 print:p-0">
      {/* One page of A4 on its side, whatever the printer is set to. */}
      <style>{"@page { size: A4 landscape; margin: 12mm }"}</style>
      <div className="print:hidden">
        {found.is_cancelled ? (
          <Notice tone="error">{found.institute_name} has cancelled this certificate. It is not valid.</Notice>
        ) : (
          <Notice tone="success">This certificate is valid. {found.institute_name} gave it on {formatDay(found.issued_on)}.</Notice>
        )}
      </div>
      <article
        className="border-8 border-double border-(--brand) bg-white px-6 py-10 text-center sm:px-14 sm:py-14 print:flex print:h-[180mm] print:flex-col print:justify-center"
        style={{ "--brand": found.brand_color } as React.CSSProperties}
      >
        <p className="text-xl font-semibold break-words">{found.institute_name}</p>
        <p className="text-stone-600">{found.branch_name}</p>
        <h1 className="mt-8 text-3xl font-semibold tracking-tight sm:text-4xl">Certificate of completion</h1>
        <p className="mt-8 text-stone-600">This is to certify that</p>
        <p className="mt-2 text-3xl font-semibold break-words">{found.name}</p>
        <p className="mt-4 text-stone-600">has completed the course</p>
        <p className="mt-2 text-2xl font-medium break-words">{found.course_name}</p>
        {found.is_cancelled && <p className="mt-6 text-2xl font-bold text-red-700">CANCELLED</p>}
        <div className="mt-10 flex items-end justify-between gap-6 text-left text-sm">
          <dl className="space-y-1">
            <div><dt className="inline text-stone-600">Date: </dt><dd className="inline font-medium">{formatDay(found.issued_on)}</dd></div>
            <div><dt className="inline text-stone-600">Number: </dt><dd className="inline font-medium tabular-nums">{found.number}</dd></div>
          </dl>
          <div className="text-center">
            <div
              role="img" aria-label="QR code that opens this certificate online" className="mx-auto w-24"
              // The code is drawn from our own link, so it holds nothing typed by anyone.
              dangerouslySetInnerHTML={{ __html: renderSVG(`${env().APP_URL}/certificate/${encodeURIComponent(code)}`, { border: 0 }) }}
            />
            <p className="mt-1 text-xs text-stone-600">Scan to check</p>
          </div>
        </div>
      </article>
      <div className="print:hidden">
        <PrintButton>Print or save as PDF</PrintButton>
      </div>
    </main>
  );
}
