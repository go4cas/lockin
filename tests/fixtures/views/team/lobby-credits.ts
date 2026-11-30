import type { TeamView } from "../../../../src/shared/protocol.ts";
import { NOW, VENUE, chips, lines, night, question, roundInfo, standings, suddenDeath, timer , displayBase, teamBase } from "../_data.ts";

// The lobby of a night with imported Open Trivia DB questions: their credit under "Powered by Lock-In" (Cas, 2026-11-30).
export default {
  phase: "lobby", venue: VENUE, night: night({ credits: ["Open Trivia DB (CC BY-SA 4.0)"] }), flash: null,
  ...teamBase(), self: { id: "t-team0002", name: "Les Quizerables", colour: 2, rejoinCode: "K7PX3M", jokerRound: null, jokerAvailable: true, inSuddenDeath: false },
  teams: chips(6),
  lines: lines({ lobby: "Grab a drink. Pick a silly name." }),
} satisfies TeamView;
