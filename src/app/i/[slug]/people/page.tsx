import type { Metadata } from "next";
import { and, eq, gt, isNull } from "drizzle-orm";
import { ActionForm, RowForm } from "@/components/action-form";
import { AreaFields, InviteFields } from "@/components/people-fields";
import { Badge, Card, Notice, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { branches, invitations, memberDirectory, memberPhones, type MemberRole, type StaffArea } from "@/db/schema";
import { requireManager } from "@/lib/access";
import { areaLabels, roleLabels } from "@/lib/roles";
import { forgetPhone } from "../attendance/actions";
import { cancelInvitation, invitePerson, setAreas, setMemberStatus } from "./actions";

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
        areas: invitations.areas,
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
  const place = (branchId: string | null) => (branchId ? branchName.get(branchId) : "all branches");
  const work = (list: StaffArea[]) => list.length > 0 && `${list.map((area) => areaLabels[area].name).join(", ")}. `;
  const manages = (branchId: string | null, role: MemberRole) =>
    role !== "owner" &&
    (isOwner || (role !== "branch_admin" && branchId !== null && adminBranchIds.includes(branchId)));
  const inviteBranches = branchList.filter(
    (branch) => branch.isActive && (isOwner || adminBranchIds.includes(branch.id)),
  );
  const inviteRoles: MemberRole[] = isOwner ? ["branch_admin", "team", "teacher", "student"] : ["team", "teacher", "student"];
  const day = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: institute.timezone });

  return (
    <>
      <PageTitle title="People" />
      <Card>
        <h2 className="mb-4 text-lg font-bold">Invite someone</h2>
        {inviteBranches.length === 0 ? (
          <Notice tone="info">Add a branch first. Everyone you invite belongs to a branch.</Notice>
        ) : (
          <ActionForm action={invitePerson.bind(null, slug)} submit="Send invitation">
            <InviteFields roles={inviteRoles} branches={inviteBranches.map(({ id, name }) => ({ id, name }))} everywhere={isOwner} />
          </ActionForm>
        )}
      </Card>

      {open.length > 0 && (
        <Card className="mt-6">
          <h2 className="mb-2 text-lg font-bold">Waiting to join</h2>
          <ul className="divide-y divide-stone-200">
            {open.map((invitation) => (
              <li key={invitation.id} className="flex flex-wrap items-center justify-between gap-x-4 py-2">
                <div>
                  <p className="break-all">{invitation.email}</p>
                  <p className="text-sm text-stone-600">
                    {roleLabels[invitation.role]}, {place(invitation.branchId)}. {work(invitation.areas)}
                    Expires {day.format(invitation.expiresAt)}.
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
        <h2 className="mb-2 text-lg font-bold">Members</h2>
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
                  {person.role !== "owner" && `, ${place(person.branchId)}`}
                </p>
                {person.areas.length > 0 && <p className="text-sm text-stone-600">{person.role === "teacher" && "Also: "}{work(person.areas)}</p>}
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
                  <RowForm
                    action={setMemberStatus.bind(null, slug, person.id, person.status === "active" ? "suspended" : "active")}
                    submit={person.status === "active" ? "Stop access" : "Restore access"}
                    label={`${person.status === "active" ? "Stop" : "Restore"} access for ${person.name}`}
                  />
                </div>
              )}
              {person.userId !== user.id && person.status === "active" && ["team", "teacher"].includes(person.role) && manages(person.branchId, person.role) && (
                <details className="w-full">
                  <summary className="cursor-pointer py-2.5 text-sm text-teal-800 underline" aria-label={`Change what ${person.name} does`}>
                    {person.role === "team" ? "Change their work" : "Give more to do"}
                  </summary>
                  <div className="pb-3">
                    <ActionForm action={setAreas.bind(null, slug, person.id)} submit="Save" variant="secondary">
                      <AreaFields legend={person.role === "team" ? "What do they do?" : "What do they do beside their own classes?"} chosen={person.areas} />
                    </ActionForm>
                  </div>
                </details>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
