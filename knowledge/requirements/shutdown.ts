import { Criterion, Story } from "../_meta.ts";
import { access, owner } from "./product.ts";

export const finish_work = new Story({
  summary: "Know whether an admitted tool completed when the service stops normally.",
  of: access, user: owner, want: "Get the actual result of work that finishes in time and an interruption instead of a false success for overdue cancellable work.",
  so_that: "I can distinguish a completed action from one that needs inspection before retrying.",
});

export const admission = new Criterion({
  summary: "During orderly shutdown new calls cannot start, and a short admitted call can return normally before the full grace window elapses.",
  of: finish_work, tests: [
    "test/runtime-lifecycle.test.ts::invocation gate lets admitted work finish but rejects work admitted after close",
    "test/shutdown-process.test.ts::SIGTERM lets an active tool finish normally inside the three-second grace window",
    "test/shutdown-process.test.ts::SIGTERM interrupts overdue tools, rejects new work, and exits cleanly",
  ],
});

export const interruption = new Criterion({
  summary: "Interrupting overdue cancellable work overrides even a successful child exit without converting other admitted work into a shutdown error.",
  of: finish_work, tests: [
    "test/shutdown-process.test.ts::SIGTERM interrupts overdue tools, rejects new work, and exits cleanly",
    "test/runtime-lifecycle.test.ts::shutdown interruption marks only cancellable work and still waits for the other invocation",
  ],
});
