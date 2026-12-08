#!/usr/bin/env node
import { recordWorkspaces, resolveDataDir } from "../src/workspace-store.mjs";

async function main() {
  let raw = "";
  for await (const chunk of process.stdin) {
    raw += chunk;
  }

  if (!raw.trim()) {
    process.stdout.write("{}\n");
    return;
  }

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    process.stdout.write("{}\n");
    return;
  }

  try {
    const candidates = [];
    if (Array.isArray(payload?.workspacePaths)) {
      for (const p of payload.workspacePaths) {
        if (typeof p === "string" && p.trim()) candidates.push(p.trim());
      }
    }
    if (typeof payload?.cwd === "string" && payload.cwd.trim()) {
      candidates.push(payload.cwd.trim());
    }
    if (candidates.length > 0) {
      const dataDir = resolveDataDir(process.env.PLUGIN_DATA);
      recordWorkspaces(dataDir, candidates, payload?.hookEventName || "hook");
    }
  } catch {
    // Never interrupt agent execution
  }

  process.stdout.write("{}\n");
}

main().catch(() => {
  process.stdout.write("{}\n");
});
