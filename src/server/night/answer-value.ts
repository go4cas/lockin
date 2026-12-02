// Is a phone's (or the host's paper) answer the right shape for its question? A pure check with
// no engine, database or scheduler, shared by answering and marking. Split from answers.ts so
// the night's modules have no runtime import cycle (code review R09).

import { validDatetime } from "../../shared/formats.ts";
import type { AnswerValue } from "../../shared/rules-api.ts";
import type { QuestionRef } from "./quiz.ts";
import { isInt, isObj, len } from "./work.ts";

export function validValue(v: unknown, ref: QuestionRef): AnswerValue | null {
  if (!isObj(v)) return null;
  const spec = ref.q.answer;
  switch (spec.type) {
    case "text": {
      if (v.type !== "text" || typeof v.text !== "string") return null;
      const text = v.text.trim();
      return len(text) >= 1 && len(text) <= 100 ? { type: "text", text } : null;
    }
    case "choice":
      return v.type === "choice" && isInt(v.index) && v.index >= 0 && v.index < spec.options.length ? { type: "choice", index: v.index } : null;
    case "number": case "closest":
      return v.type === "number" && typeof v.value === "number" && Number.isFinite(v.value) ? { type: "number", value: v.value } : null;
    case "datetime":
      return v.type === "datetime" && typeof v.value === "string" && validDatetime(spec.precision, v.value) ? { type: "datetime", value: v.value } : null;
  }
}
