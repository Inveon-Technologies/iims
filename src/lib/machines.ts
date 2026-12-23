import type { MachineResult } from "@/db/schema";

/**
 * What fingerprint machines of ZKTeco, eSSL and others that share their "ADMS" or "cloud server"
 * setting say and expect. The maker publishes no full description, so this accepts anything that
 * can be read and ignores the rest.
 */
export type MachinePunch = { number: string; at: string };

const LINE = /^\s*([A-Za-z0-9]{1,24})\t(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d)(?:\t|\s*$)/;

/** One punch a line: number, local time, then details that differ from machine to machine. */
export function readPunches(body: string) {
  const lines = body.split(/\r?\n/).filter((line) => line.trim() !== "");
  const punches: MachinePunch[] = [];
  for (const line of lines) {
    const match = LINE.exec(line);
    if (!match) continue;
    const [, number, year, month, day, hour, minute, second] = match;
    const iso = `${year}-${month}-${day}T${hour}:${minute}:${second}`;
    const date = new Date(`${iso}.000Z`);
    // A machine with an empty battery sends days that do not exist.
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 19) !== iso) continue;
    punches.push({ number, at: iso.replace("T", " ") });
  }
  return { count: lines.length, punches };
}

/**
 * The first answer to a machine: send new times at once, and do not encrypt.
 * It names no time zone on purpose. Machines read whole hours only, which puts India half an hour
 * off, so the clock is set on the machine.
 */
export const welcome = (serial: string) =>
  [
    `GET OPTION FROM: ${serial}`,
    "ATTLOGStamp=None",
    "OPERLOGStamp=9999",
    "ATTPHOTOStamp=None",
    "ErrorDelay=30",
    "Delay=10",
    "TransTimes=00:00;14:05",
    "TransInterval=1",
    "TransFlag=TransData AttLog",
    "Realtime=1",
    "Encrypt=None",
  ].join("\n") + "\n";

export const resultLabels: Record<MachineResult, string> = {
  recorded: "Recorded",
  unknown: "Number not known",
  repeat: "Pressed twice",
  no_class: "No open class",
  clock: "Clock is wrong",
};

/** Machines ask for news every few seconds, so ten quiet minutes mean a problem. */
export const isConnected = (lastSeenAt: Date | null, now: Date) => !!lastSeenAt && now.getTime() - lastSeenAt.getTime() < 10 * 60_000;
