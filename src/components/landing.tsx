import { CalendarCheck, GraduationCap, IndianRupee, ListChecks, PhoneCall, Video } from "lucide-react";
import { CampusArt } from "./campus-art";
import { ButtonLink } from "./ui";

const parts = [
  { icon: PhoneCall, title: "Enquiries and admissions", text: "Share a form by link or QR code. Every enquiry lands in one list, with the day to call back." },
  { icon: IndianRupee, title: "Fees and receipts", text: "Set instalments, take payment online or in cash, and see what is overdue in each branch." },
  { icon: CalendarCheck, title: "Attendance people trust", text: "Students confirm with a selfie, fingerprint or QR code at the branch. The teacher approves." },
  { icon: Video, title: "Live classes", text: "Join by Zoom or Google Meet, ask questions, and watch the recording later." },
  { icon: ListChecks, title: "Assignments, quizzes and exams", text: "Set the work, mark it, and release the results when you are ready." },
  { icon: GraduationCap, title: "Progress and certificates", text: "Students follow their marks and points. Anyone can check a certificate by its QR code." },
];

export function Landing() {
  return (
    <>
      <div className="relative isolate overflow-hidden bg-pine-900 text-white">
        <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
          <p className="text-lg leading-tight font-bold">
            IIMS <span className="block text-xs font-normal text-stone-100 sm:text-sm">Inveon Institute Management System</span>
          </p>
          <ButtonLink href="/sign-in" variant="secondary">Sign in</ButtonLink>
        </header>
        <div className="mx-auto max-w-6xl px-4 pt-10 pb-72 sm:px-6 sm:pt-16 lg:pb-60">
          <h1 className="max-w-2xl text-4xl leading-[1.05] font-bold tracking-tight sm:text-5xl lg:max-w-lg">Run every branch of your institute in one place</h1>
          <p className="mt-5 max-w-lg text-lg text-stone-100 lg:max-w-md">From the first enquiry to the certificate: admissions, fees, attendance, classes and exams.</p>
          <ButtonLink href="/sign-up" className="mt-8 min-h-12 bg-marigold-500! px-6 text-base! text-pine-950! hover:bg-marigold-200!">Create an account</ButtonLink>
        </div>
        <CampusArt className="absolute inset-x-0 bottom-0 -z-10 h-72 w-full lg:left-auto lg:h-full lg:w-[58%] lg:[mask-image:linear-gradient(to_right,transparent,black_18%)]" />
      </div>
      <main className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20">
        <h2 className="max-w-xl text-3xl font-bold tracking-tight">One system for the owner, the branch, the teacher and the student</h2>
        <ul className="mt-10 grid gap-x-10 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
          {parts.map(({ icon: Icon, title, text }) => (
            <li key={title}>
              <Icon aria-hidden className="size-7 text-teal-700" strokeWidth={1.75} />
              <h3 className="mt-3 text-lg font-bold">{title}</h3>
              <p className="mt-1 text-stone-600">{text}</p>
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}
