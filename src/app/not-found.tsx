import { AuthShell } from "@/components/auth-shell";
import { ButtonLink } from "@/components/ui";

export default function NotFound() {
  return (
    <AuthShell title="Page not found">
      <p className="mb-6">This page does not exist, or your account cannot open it.</p>
      <ButtonLink href="/">Go to your institutes</ButtonLink>
    </AuthShell>
  );
}
