import { Criterion, Story } from "../_meta.ts";
import { access, owner } from "./product.ts";

export const use_tools = new Story({
  summary: "Use a configured upstream tool by its original name on the same MCP endpoint as the host tools.",
  of: access, user: owner, want: "Use one familiar tool catalogue without a second client connection.",
  so_that: "I can call an optional external tool and see its result without treating an uncertain call as safe to retry.",
});

export const catalogue = new Criterion({
  summary: "A missing configuration adds no upstream; enabled services must list successfully and their original tool names must register without collisions.",
  of: use_tools, tests: [
    "test/upstream-config.test.ts::missing upstreams file means no upstreams",
    "test/upstream-config.test.ts::loads named upstreams with a global timeout",
    "test/upstream-proxy.test.ts::startup fails when an upstream is unreachable",
    "test/upstream-proxy.test.ts::createApp refuses to start when a proxied tool collides with a built-in tool",
  ],
});
export const delivery = new Criterion({
  summary: "Forward calls and tool error results; a timed-out or disconnected call is not retried on the caller's behalf.",
  of: use_tools, tests: [
    "test/upstream-proxy.test.ts::proxied tools are listed with their schema and annotations and forwarded",
    "test/upstream-proxy.test.ts::upstream tool errors pass through as isError results",
    "test/upstream-proxy.test.ts::a slow upstream call times out without retrying",
    "test/upstream-proxy.test.ts::reconnects on the next call after the upstream restarts, without replaying the failed call",
  ],
});
