import type { Metadata } from "next";
import { ActionForm, RowForm } from "@/components/action-form";
import { AuthShell } from "@/components/auth-shell";
import { TurnOffTwoStep, TurnOnTwoStep } from "@/components/two-step";
import { Badge, ButtonLink, Card, Notice } from "@/components/ui";
import { requireUser } from "@/lib/access";
import { hasPassword, loadDevices } from "@/lib/devices";
import { signOutDevice, signOutOthers } from "./actions";

export const metadata: Metadata = { title: "Sign-in and data" };

export default async function SecurityPage({ searchParams }: PageProps<"/account/security">) {
  const user = await requireUser();
  const { needed } = await searchParams;
  const devices = await loadDevices(user.id);
  const withPassword = await hasPassword(user.id);
  const day = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });
  return (
    <AuthShell title="Sign-in and data">
      <div className="space-y-6">
        {needed && !user.twoFactorEnabled && withPassword && (
          <Notice tone="info">Your institute asks everyone who runs it to sign in with two steps. Turn it on below to go on.</Notice>
        )}
        <Card>
          <h2 className="mb-2 flex items-center gap-2 text-lg font-bold">Sign in with two steps {user.twoFactorEnabled && <Badge>On</Badge>}</h2>
          {!withPassword ? (
            <p>You sign in with Google. You can turn on a second step in your Google account.</p>
          ) : user.twoFactorEnabled ? (
            <>
              <p className="mb-2">After your password we ask for a code from your phone.</p>
              <TurnOffTwoStep />
            </>
          ) : (
            <>
              <p className="mb-4">After your password we ask for a code from your phone. Someone who learns your password still cannot get in.</p>
              <TurnOnTwoStep />
            </>
          )}
        </Card>
        <Card>
          <h2 className="mb-2 text-lg font-bold">Where you are signed in</h2>
          <ul className="mb-4 divide-y divide-stone-200">
            {devices.map((device) => (
              <li key={device.id} className="flex min-h-11 items-center justify-between gap-4 py-2">
                <div>
                  <p>{device.name} {device.isHere && <Badge>This device</Badge>}</p>
                  <p className="text-sm text-stone-600">Since {day.format(device.createdAt)}</p>
                </div>
                {!device.isHere && <RowForm action={signOutDevice.bind(null, device.id)} submit="Sign out" label={`Sign out ${device.name}`} />}
              </li>
            ))}
          </ul>
          {devices.length > 1 && <ActionForm action={signOutOthers} submit="Sign out everywhere else" variant="secondary" />}
        </Card>
        <Card>
          <h2 className="mb-2 text-lg font-bold">Your data</h2>
          <p className="mb-4">One file with what we keep about you: your details, attendance, work, marks, fees and salary.</p>
          <a href="/account/data" download className="inline-flex min-h-11 items-center font-medium text-teal-800 underline">Download my data</a>
        </Card>
        <ButtonLink href="/" variant="secondary">Your institutes</ButtonLink>
      </div>
    </AuthShell>
  );
}
