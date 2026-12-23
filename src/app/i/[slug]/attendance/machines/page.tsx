import type { Metadata } from "next";
import { and, asc, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { ActionForm, FormField, FormSelect } from "@/components/action-form";
import { Badge, ButtonLink, Card, PageTitle, RowButton } from "@/components/ui";
import { asUser } from "@/db";
import { branches, machineNumbers, machinePunches, machines, memberDirectory } from "@/db/schema";
import { requireManager } from "@/lib/access";
import { env } from "@/lib/env";
import { isConnected, resultLabels } from "@/lib/machines";
import { roleLabels } from "@/lib/roles";
import { addMachine, removeNumber, setMachineActive, setNumber } from "./actions";

export const metadata: Metadata = { title: "Fingerprint machines" };

export default async function MachinesPage({ params }: PageProps<"/i/[slug]/attendance/machines">) {
  const { slug } = await params;
  const { user, institute, isOwner, adminBranchIds } = await requireManager(slug);
  const { branchList, list, people, numbers, latest } = await asUser(user.id, async (tx) => {
    const branchList = (
      await tx.select({ id: branches.id, name: branches.name, isActive: branches.isActive }).from(branches)
        .where(eq(branches.instituteId, institute.id)).orderBy(asc(branches.name))
    ).filter((branch) => isOwner || adminBranchIds.includes(branch.id));
    return {
      branchList,
      list: await tx.select().from(machines).where(eq(machines.instituteId, institute.id)).orderBy(asc(machines.name)),
      people: await tx
        .select({ id: memberDirectory.id, name: memberDirectory.name, role: memberDirectory.role, branchId: memberDirectory.branchId })
        .from(memberDirectory)
        .where(
          and(
            eq(memberDirectory.instituteId, institute.id), eq(memberDirectory.status, "active"), isNotNull(memberDirectory.branchId),
            inArray(memberDirectory.branchId, branchList.map((branch) => branch.id)),
          ),
        )
        .orderBy(asc(memberDirectory.name)),
      numbers: await tx.select().from(machineNumbers).where(eq(machineNumbers.instituteId, institute.id)).orderBy(asc(machineNumbers.name)),
      latest: await tx.select().from(machinePunches).where(eq(machinePunches.instituteId, institute.id)).orderBy(desc(machinePunches.id)).limit(30),
    };
  });
  const branchName = new Map(branchList.map((branch) => [branch.id, branch.name]));
  const machineName = new Map(list.map((machine) => [machine.id, machine.name]));
  const holder = new Map(numbers.map((person) => [`${person.branchId} ${person.number}`, person.name]));
  const linked = new Set(numbers.map((person) => person.membershipId));
  const free = people.filter((person) => !linked.has(person.id));
  const open = branchList.filter((branch) => branch.isActive);
  const time = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: institute.timezone });
  const site = new URL(env().APP_URL);
  const now = new Date();

  return (
    <>
      <PageTitle title="Fingerprint machines">
        <ButtonLink href={`/i/${slug}/attendance`} variant="secondary">Back to attendance</ButtonLink>
      </PageTitle>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <Card>
            <h2 className="text-lg font-bold">Machines</h2>
            {list.length === 0 && <p className="mt-2 text-stone-700">No machine yet. Add the first one below.</p>}
            <ul className="divide-y divide-stone-200">
              {list.map((machine) => (
                <li key={machine.id} className="py-3">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{machine.name}</span>
                    {!machine.isActive ? <Badge muted>Turned off</Badge> : isConnected(machine.lastSeenAt, now) ? <Badge>Connected</Badge> : <Badge tone="alert">Not connected</Badge>}
                  </p>
                  <p className="text-sm break-words text-stone-600">
                    {branchName.get(machine.branchId)}, serial number {machine.serial}.{" "}
                    {machine.lastSeenAt ? `Last heard on ${time.format(machine.lastSeenAt)}.` : "Never heard from."}
                  </p>
                  <form action={setMachineActive.bind(null, slug, machine.id, !machine.isActive)}>
                    <RowButton aria-label={`${machine.isActive ? "Turn off" : "Turn on"} ${machine.name}`}>{machine.isActive ? "Turn off" : "Turn on"}</RowButton>
                  </form>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <h2 className="mb-4 text-lg font-bold">Add a machine</h2>
            <ActionForm action={addMachine.bind(null, slug)} submit="Add machine">
              <FormField label="Name" name="name" required maxLength={60} placeholder="Front door" />
              <FormField label="Serial number" name="serial" required maxLength={40} hint="On the back of the machine, or in its menu under System info" />
              <FormSelect label="Branch" name="branchId" required>
                {open.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
              </FormSelect>
            </ActionForm>
          </Card>
          <Card>
            <h2 className="text-lg font-bold">On the machine</h2>
            <p className="mt-2 text-stone-700">This works with machines of ZKTeco, eSSL and others that have a menu called ADMS or Cloud server.</p>
            <ol className="mt-3 list-decimal space-y-2 pl-5">
              <li>Connect the machine to the internet, and set its date and time.</li>
              <li>
                Open Comm. settings, then Cloud server settings (or ADMS). Enter the server address <strong className="break-all">{site.hostname}</strong> and
                the port <strong>{site.protocol === "https:" ? "80" : site.port || "80"}</strong>. Leave HTTPS off. If the machine offers HTTPS, turn it on and use the port 443.
              </li>
              <li>Add each person on the machine with their finger. Enter the number it gives them here.</li>
            </ol>
            <p className="mt-3 text-stone-700">The fingerprints stay inside the machine. Only the number and the time come here, and they wait for approval like a scan.</p>
          </Card>
        </div>
        <div className="space-y-6">
          <Card>
            <h2 className="mb-4 text-lg font-bold">Give a person their number</h2>
            {free.length === 0 ? (
              <p className="text-stone-700">Everyone has a number.</p>
            ) : (
              <ActionForm action={setNumber.bind(null, slug)} submit="Save number">
                <FormSelect label="Person" name="membershipId" required>
                  {free.map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.name} ({roleLabels[person.role]}{branchList.length > 1 && `, ${branchName.get(person.branchId!)}`})
                    </option>
                  ))}
                </FormSelect>
                <FormField label="Number on the machine" name="number" required maxLength={24} inputMode="numeric" />
              </ActionForm>
            )}
          </Card>
          <Card>
            <h2 className="text-lg font-bold">People with a number</h2>
            {numbers.length === 0 && <p className="mt-2 text-stone-700">Nobody yet.</p>}
            <ul className="divide-y divide-stone-200">
              {numbers.map((person) => (
                <li key={person.id} className="flex flex-wrap items-center justify-between gap-2 py-1">
                  <span>{person.name}, <span className="tabular-nums">{person.number}</span></span>
                  <form action={removeNumber.bind(null, slug, person.membershipId)}>
                    <RowButton aria-label={`Remove the number of ${person.name}`}>Remove</RowButton>
                  </form>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <h2 className="text-lg font-bold">Last times from the machines</h2>
            <p className="mt-1 text-sm text-stone-600">Compare one with your watch to check the clock of the machine.</p>
            {latest.length === 0 && <p className="mt-2 text-stone-700">Nothing has arrived yet.</p>}
            <ul className="divide-y divide-stone-200">
              {latest.map((punch) => (
                <li key={punch.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <span>
                    {holder.get(`${punch.branchId} ${punch.number}`) ?? `Number ${punch.number}`}
                    <span className="block text-sm text-stone-600">{time.format(punch.punchedAt)}, {machineName.get(punch.machineId)}</span>
                  </span>
                  <Badge muted={punch.result === "recorded" || punch.result === "repeat"} tone={punch.result === "unknown" || punch.result === "clock" ? "alert" : undefined}>
                    {resultLabels[punch.result]}
                  </Badge>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
