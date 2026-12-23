/** Small goals for students. Like points, they are worked out from what really happened. */
export type BadgeFacts = { classes: number; attendance: { present: number; total: number }; onTime: number; percents: number[]; points: number };

const share = ({ present, total }: BadgeFacts["attendance"]) => (total === 0 ? 0 : present / total);

const goals: { name: string; text: string; need: number; have: (facts: BadgeFacts) => number }[] = [
  { name: "First class", text: "Attend a class", need: 1, have: ({ classes }) => classes },
  { name: "Regular", text: "Attend 25 classes", need: 25, have: ({ classes }) => classes },
  { name: "Always there", text: "Attend 100 classes", need: 100, have: ({ classes }) => classes },
  // Counts only while attendance stays high, so it can also be lost.
  { name: "Hardly ever absent", text: "20 classes with 95% attendance", need: 20, have: ({ attendance }) => (share(attendance) >= 0.95 || attendance.total < 20 ? attendance.present : Math.min(attendance.present, 19)) },
  { name: "On time", text: "Hand in 10 assignments on time", need: 10, have: ({ onTime }) => onTime },
  { name: "Full marks", text: "Get full marks once", need: 1, have: ({ percents }) => percents.filter((percent) => percent >= 100).length },
  { name: "High five", text: "Get 90% or more 5 times", need: 5, have: ({ percents }) => percents.filter((percent) => percent >= 90).length },
  { name: "500 points", text: "Earn 500 points", need: 500, have: ({ points }) => points },
  { name: "2,000 points", text: "Earn 2,000 points", need: 2000, have: ({ points }) => points },
];

export const earnedBadges = (facts: BadgeFacts) =>
  goals.map(({ name, text, need, have }) => ({ name, text, need, have: Math.min(need, Math.floor(have(facts))), earned: have(facts) >= need }));
