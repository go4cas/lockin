import type { DisplayView } from "../../../../src/shared/protocol.ts";
import { NOW, VENUE, chips, lines, night, roundInfo, standings, displayBase } from "../_data.ts";

// Halftime with the venue's "also show the panels at halftime" on (H-17 halftime, Cas 2026-12-01):
// the standings take turns with the install, poster, prizes and hall of fame panels.
export default {
  phase: "halftime", venue: VENUE, night: night({
    round: roundInfo(2), started: true, halftimePanels: true,
    fame: {
      mostWins: [{ name: "Quizteama Aguilera", wins: 4 }, { name: "Agatha Quiztie", wins: 3 }, { name: "Les Quizerables", wins: 2 }, { name: "Quiz Khalifa", wins: 1 }, { name: "Pub Fiction", wins: 1 }],
      recent: [{ date: NOW - 7 * 86_400_000, winners: ["Quizteama Aguilera"] }, { date: NOW - 14 * 86_400_000, winners: ["Agatha Quiztie", "Pub Fiction"] }, { date: NOW - 21 * 86_400_000, winners: ["Les Quizerables"] }],
    },
  }), flash: null,
  ...displayBase(),
  teams: chips(6),
  standings: standings(6),
  lines: lines({ halftime: "Halftime. Bar's open, brains are closed." }),
} satisfies DisplayView;
