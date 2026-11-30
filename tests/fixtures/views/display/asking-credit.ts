import type { DisplayView } from "../../../../src/shared/protocol.ts";
import { VENUE, chips, lines, night, question, roundInfo, displayBase } from "../_data.ts";

// An imported Open Trivia DB question: the credit line sits small under the question (Cas, 2026-11-30).
export default {
  phase: "asking", venue: VENUE, night: night({ round: roundInfo(2), started: true, credits: ["Open Trivia DB (CC BY-SA 4.0)"] }), flash: null,
  ...displayBase(),
  teams: chips(6, [1]),
  question: question(2, { credit: "Open Trivia DB (CC BY-SA 4.0)" }),
  lines: lines({ question: "Round 3. Heads together." }),
} satisfies DisplayView;
