import type { Metadata } from "next";
import { and, eq, gt, isNull } from "drizzle-orm";
import { ActionForm, FormField, FormSelect } from "@/components/action-form";
import { Badge, Card, Notice, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { branches, invitations, memberDirectory, memberPhones, type MemberRole } from "@/db/schema";
import { requireManager } from "@/lib/access";
import { roleLabels } from "@/lib/roles";
import { forgetPhone } from "../attendance/actions";
import { cancelInvitation, invitePerson, setMemberStatus } from "./actions";

export const metadata: Metadata = { title: "People" };

const rowButton = "min-h-11 text-sm text-teal-800 underline";

export default async function PeoplePage({ params }: PageProps<"/i/[slug]/people">) {
  const { slug } = await params;
  const { user, institute, isOwner, adminBranchIds } = await requireManager(slug);

  const { people, open, branchList, phones } = await asUser(user.id, async (tx) => ({
    people: await tx
      .select()
      .from(memberDirectory)
      .where(eq(memberDirectory.instituteId, institute.id))
      .orderBy(memberDirectory.role, memberDirectory.name),
    phones: new Set(
      (
        await tx
          .select({ id: memberPhones.membershipId })
          .from(memberPhones)
          .where(and(eq(memberPhones.instituteId, institute.id), eq(memberPhones.isActive, true)))
      ).map((phone) => phone.id),
    ),
    open: await tx
      .select({
        id: invitations.id,
        email: invitations.email,
        role: invitations.role,
        branchId: invitations.branchId,
        expiresAt: invitations.expiresAt,
      })
      .from(invitations)
      .where(
        and(
          eq(invitations.instituteId, institute.id),
          isNull(invitations.acceptedAt),
          isNull(invitations.revokedAt),
          gt(invitations.expiresAt, new Date()),
        ),
      )
      .orderBy(invitations.createdAt),
    branchList: await tx
      .select({ id: branches.id, name: branches.name, isActive: branches.isActive })
      .from(branches)
      .where(eq(branches.instituteId, institute.id))
      .orderBy(branches.name),
  }));

  const branchName = new Map(branchList.map((branch) => [branch.id, branch.name]));
  const manages = (branchId: string | null, role: MemberRole) =>
    role !== "owner" &&
    (isOwner || (role !== "branch_admin" && branchId !== null && adminBranchIds.includes(branchId)));
  const inviteBranches = branchList.filter(
    (branch) => branch.isActive && (isOwner || adminBranchIds.includes(branch.id)),
  );
  const inviteRoles: MemberRole[] = isOwner ? ["branch_admin", "teacher", "student"] : ["teacher", "student"];
  const day = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: institute.timezone });

  return (
    <>
      <PageTitle title="People" />
      <Card>
        <h2 className="mb-4 font-semibold">Invite someone</h2>
        {inviteBranches.length === 0 ? (
          <Notice tone="info">Add a branch first. Everyone you invite belongs to a branch.</Notice>
        ) : (
          <ActionForm action={invitePerson.bind(null, slug)} submit="Send invitation">
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField label="Email" name="email" type="email" required />
              <FormSelect label="Role" name="role" required defaultValue="teacher">
                {inviteRoles.map((role) => (
                  <option key={role} value={role}>
                    {roleLabels[role]}
                  </option>
                ))}
              </FormSelect>
              <FormSelect label="Branch" name="branchId" required defaultValue={inviteBranches[0].id}>
                {inviteBranches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </FormSelect>
            </div>
          </ActionForm>
        )}
      </Card>

      {open.length > 0 && (
        <Card className="mt-6">
          <h2 className="mb-2 font-semibold">Waiting to join</h2>
          <ul className="divide-y divide-stone-200">
            {open.map((invitation) => (
              <li key={invitation.id} className="flex flex-wrap items-center justify-between gap-x-4 py-2">
                <div>
                  <p className="break-all">{invitation.email}</p>
                  <p className="text-sm text-stone-600">
                    {roleLabels[invitation.role]}, {branchName.get(invitation.branchId)}. Expires{" "}
                    {day.format(invitation.expiresAt)}.
                  </p>
                </div>
                {manages(invitation.branchId, invitation.role) && (
                  <form action={cancelInvitation.bind(null, slug, invitation.id)}>
                    <button className={rowButton} aria-label={`Cancel invitation for ${invitation.email}`}>
                      Cancel
                    </button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="mt-6">
        <h2 className="mb-2 font-semibold">Members</h2>
        <ul className="divide-y divide-stone-200">
          {people.map((person) => (
            <li key={person.id} className="flex flex-wrap items-center justify-between gap-x-4 py-2">
              <div>
                <p>
                  {person.name} <Badge>{roleLabels[person.role]}</Badge>{" "}
                  {person.status === "suspended" && <Badge muted>Access stopped</Badge>}
                </p>
                <p className="text-sm break-all text-stone-600">
                  {person.email}
                  {person.branchId && `, ${branchName.get(person.branchId)}`}
                </p>
              </div>
              {person.userId !== user.id && manages(person.branchId, person.role) && (
                <div className="flex flex-wrap gap-x-5">
                  {phones.has(person.id) && (
                    <form action={forgetPhone.bind(null, slug, person.id)}>
                      <button className={rowButton} aria-label={`Allow a new phone for ${person.name}`}>
                        Allow a new phone
                      </button>
                    </form>
                  )}
                  <form
                    action={setMemberStatus.bind(
                      null,
                      slug,
                      person.id,
                      person.status === "active" ? "suspended" : "active",
                    )}
                  >
                    <button
                      className={rowButton}
                      aria-label={`${person.status === "active" ? "Stop" : "Restore"} access for ${person.name}`}
                    >
                      {person.status === "active" ? "Stop access" : "Restore access"}
                    </button>
                  </form>
                </div>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
