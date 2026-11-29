import type { DisplayView } from "../../../../src/shared/protocol.ts";
import { NOW, VENUE, chips, lines, night, question, roundInfo, standings, suddenDeath, timer , displayBase, teamBase } from "../_data.ts";

// Holding page (T-12): planned start in 25 minutes, every panel on.
export default {
  phase: "lobby", venue: VENUE, night: night({
    plannedStart: NOW + 25 * 60_000, holdingFrom: NOW - 5 * 60_000, teamCount: 12,
    // H-21: the hall of fame panel.
    fame: {
      mostWins: [{ name: "Quizteama Aguilera", wins: 4 }, { name: "Agatha Quiztie", wins: 3 }, { name: "Les Quizerables", wins: 2 }, { name: "Quiz Khalifa", wins: 1 }, { name: "Pub Fiction", wins: 1 }],
      recent: [{ date: NOW - 7 * 86_400_000, winners: ["Quizteama Aguilera"] }, { date: NOW - 14 * 86_400_000, winners: ["Agatha Quiztie", "Pub Fiction"] }, { date: NOW - 21 * 86_400_000, winners: ["Les Quizerables"] }],
    },
  }),
  flash: null,
  ...displayBase(),
  teams: chips(12),
  lines: lines({ lobby: "12 teams in. Room for more." }),
} satisfies DisplayView;
