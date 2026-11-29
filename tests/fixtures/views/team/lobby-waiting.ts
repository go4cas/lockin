import type { TeamView } from "../../../../src/shared/protocol.ts";
import { VENUE, lines, night, teamBase } from "../_data.ts";

// H-37: a team that joined while the venue asks the host first. It sees what an unbound phone
// sees (SA-07), plus its own name: no room code, team names or rejoin code until it is let in.
export default {
  phase: "lobby", venue: VENUE,
  night: {
    ...night(), id: "", roomCode: "", joinUrl: "", quizTitle: "", plannedStart: null, holdingFrom: null, holdingPanels: [], prizes: [],
    roundCount: 0, round: null, joker: false, lockMode: "question", teamCount: 0, started: false,
  },
  flash: null,
  ...teamBase(),
  self: { id: "t-quizzar1", name: "Quizzards", colour: 3, rejoinCode: "", jokerRound: null, jokerAvailable: false, inSuddenDeath: false, waiting: true },
  teams: [],
  lines: lines({ lobby: "Name your team. Choose wisely, it goes on the telly." }),
} satisfies TeamView;
