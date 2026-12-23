import { env } from "@/lib/env";

/** Lets Android open links to this site in our app. */
export function GET() {
  const { ANDROID_CERTIFICATES, APP_ID } = env();
  if (!ANDROID_CERTIFICATES) return new Response(null, { status: 404 });
  return Response.json([
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app", package_name: APP_ID,
        sha256_cert_fingerprints: ANDROID_CERTIFICATES.split(",").map((certificate) => certificate.trim()),
      },
    },
  ]);
}
export const dynamic = "force-dynamic";
