import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PublicShell } from "@/components/public-shell";
import { Card } from "@/components/ui";
import { findShop } from "@/lib/course-shop";
import { formatMoney } from "@/lib/money";
import { formatDay, formatDays, formatTimes } from "@/lib/teaching";

export async function generateMetadata({ params }: PageProps<"/learn/[slug]">): Promise<Metadata> {
  const shop = await findShop((await params).slug);
  return { title: shop ? `Courses of ${shop.institute_name}` : "Institute not found" };
}

export default async function ShopPage({ params }: PageProps<"/learn/[slug]">) {
  const { slug } = await params;
  const shop = await findShop(slug);
  if (!shop) notFound();
  return (
    <PublicShell form={shop} title="Our courses">
      {shop.courses.length === 0 && (
        <Card>
          <p>No course can be bought online right now.{shop.phone && ` Call us on ${shop.phone}.`}</p>
        </Card>
      )}
      <ul className="space-y-4">
        {shop.courses.map((course) => (
          <li key={course.code}>
            <Card>
              <h2 className="text-xl font-bold">
                <Link href={`/learn/${slug}/${course.code}`} className="underline">{course.course}</Link>
              </h2>
              <p className="mt-1 text-stone-700">
                {course.online ? "Online" : course.branch}. {formatDays(course.weekdays)}, {formatTimes({ startsAt: course.starts_at, endsAt: course.ends_at })}
              </p>
              <p className="mt-3 flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-xl font-bold tabular-nums">{formatMoney(course.price)}</span>
                <span className="text-sm text-stone-600">{course.left === 0 ? "Full" : `From ${formatDay(course.starts_on)}`}</span>
              </p>
            </Card>
          </li>
        ))}
      </ul>
    </PublicShell>
  );
}
