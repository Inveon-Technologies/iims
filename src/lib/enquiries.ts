import type { CallOutcome, EnquirySource, EnquiryStatus } from "@/db/schema";

export const sourceLabels: Record<EnquirySource, string> = {
  walk_in: "Walk-in",
  phone: "Phone call",
  online_form: "Online form",
  qr_code: "QR code",
  facebook: "Facebook",
  instagram: "Instagram",
  whatsapp: "WhatsApp",
  referral: "Referral",
  other: "Other",
};
/** What staff can choose. The others are set by the form and by connected accounts. */
export const manualSources = ["walk_in", "phone", "referral", "other"] as const;

export const staffOffersLabel = "Agreed to get offers by email and WhatsApp";

export const statusLabels: Record<EnquiryStatus, string> = { open: "Open", admitted: "Admitted", lost: "Not joining" };

export const outcomeLabels: Record<CallOutcome, string> = {
  interested: "Interested",
  call_later: "Asked to call later",
  no_answer: "No answer",
  not_interested: "Not interested",
};

/** The part of a phone number that is the same however it is written. */
export const phoneKey = (phone: string) => phone.replace(/\D/g, "").slice(-10);

/** The digits to look for when someone types part of a number, perhaps with its leading zero. */
export const phoneSearch = (text: string) => phoneKey(text).replace(/^0+/, "");
