const dayFormat = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" });

/** A calendar date such as 2027-01-04, which has no time zone. */
export const formatDay = (value: string) => dayFormat.format(new Date(`${value}T00:00:00Z`));
