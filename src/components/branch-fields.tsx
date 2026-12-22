"use client";

import { useRef, useState } from "react";
import { FormField } from "./action-form";
import { Button } from "./ui";

export type BranchValues = {
  name: string;
  code: string;
  phone: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  attendanceRadiusM: number;
};

export function BranchFields({ branch }: { branch?: BranchValues }) {
  const location = useRef<HTMLDivElement>(null);
  const [message, setMessage] = useState("");

  function fillLocation() {
    setMessage("Finding your location…");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const set = (name: string, value: number) => {
          const input = location.current?.querySelector<HTMLInputElement>(`[name=${name}]`);
          if (input) input.value = value.toFixed(6);
        };
        set("latitude", coords.latitude);
        set("longitude", coords.longitude);
        setMessage(`Location filled in. Your device is accurate to about ${Math.round(coords.accuracy)} metres.`);
      },
      () => setMessage("Your device did not share its location. You can type the numbers instead."),
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  }

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Branch name" name="name" required maxLength={120} defaultValue={branch?.name} />
        <FormField
          label="Short code"
          name="code"
          required
          maxLength={12}
          defaultValue={branch?.code}
          hint="For example PUNE-1"
        />
        <FormField label="Phone" name="phone" type="tel" defaultValue={branch?.phone ?? ""} />
        <FormField label="Address" name="address" maxLength={500} defaultValue={branch?.address ?? ""} />
      </div>
      <fieldset className="rounded-md border border-stone-200 p-4">
        <legend className="px-1 text-sm font-medium">Attendance location</legend>
        <p className="mb-4 text-sm text-stone-600">
          Students will need to be near this point to mark attendance. You can set it later.
        </p>
        <div ref={location} className="grid gap-4 sm:grid-cols-3">
          <FormField label="Latitude" name="latitude" inputMode="text" defaultValue={branch?.latitude ?? ""} />
          <FormField label="Longitude" name="longitude" inputMode="text" defaultValue={branch?.longitude ?? ""} />
          <FormField
            label="Allowed distance (metres)"
            name="attendanceRadiusM"
            type="number"
            min={20}
            max={5000}
            required
            defaultValue={branch?.attendanceRadiusM ?? 100}
          />
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button type="button" variant="secondary" onClick={fillLocation}>
            Use my current location
          </Button>
          <span role="status" className="text-sm text-stone-600">
            {message}
          </span>
        </div>
      </fieldset>
    </>
  );
}
