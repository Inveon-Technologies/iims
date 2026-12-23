"use client";

import { useContext, useState } from "react";
import type { MemberRole, StaffArea } from "@/db/schema";
import { areaLabels, areas, roleLabels } from "@/lib/roles";
import { FieldError, FormField, FormSelect, StateContext } from "./action-form";

/** Tick boxes for the areas of work. A rejected form returns the ticked ones as one comma-separated value. */
export function AreaFields({ legend, chosen = [] }: { legend: string; chosen?: StaffArea[] }) {
  const { values } = useContext(StateContext);
  const ticked = values?.areas === undefined ? chosen : values.areas.split(",");
  return (
    <fieldset key={ticked.join()}>
      <legend className="mb-1 text-sm font-medium">{legend}</legend>
      <div className="grid gap-x-6 sm:grid-cols-2">
        {areas.map((area) => (
          <label key={area} className="flex min-h-11 items-start gap-2.5 py-2">
            <input type="checkbox" name="areas" value={area} defaultChecked={ticked.includes(area)} className="mt-0.5 size-5 shrink-0 accent-teal-700" />
            <span>
              {areaLabels[area].name}
              <span className="block text-sm text-stone-600">{areaLabels[area].text}</span>
            </span>
          </label>
        ))}
      </div>
      <FieldError name="areas" />
    </fieldset>
  );
}

export function InviteFields({ roles, branches, everywhere }: {
  roles: MemberRole[]; branches: { id: string; name: string }[]; everywhere: boolean;
}) {
  const { values } = useContext(StateContext);
  const [role, setRole] = useState(values?.role ?? "teacher");
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        <FormField label="Email" name="email" type="email" required />
        <FormSelect label="Role" name="role" required defaultValue="teacher" onChange={(event) => setRole(event.target.value)}>
          {roles.map((item) => <option key={item} value={item}>{roleLabels[item]}</option>)}
        </FormSelect>
        <FormSelect label="Branch" name="branchId" defaultValue={branches[0].id}>
          {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
          {everywhere && role === "team" && <option value="">All branches</option>}
        </FormSelect>
      </div>
      {role === "team" && <AreaFields legend="What will they do?" />}
    </>
  );
}
