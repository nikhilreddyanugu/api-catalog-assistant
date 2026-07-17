import { buildContext } from "../context";
import { runAgent } from "../agent/loop";

/** Tiny CLI: `npm run ask "Which payment APIs are production-ready?"` */
async function main() {
  const question = process.argv.slice(2).join(" ").trim();
  if (!question) {
    console.error('Usage: npm run ask "your question"');
    process.exit(1);
  }
  const ctx = buildContext();
  const res = await runAgent(question, ctx);
  console.log(`\n[mode: ${res.mode}]\n`);
  console.log(res.answer);
  if (res.citations.length) {
    console.log("\nCitations:");
    for (const c of res.citations) {
      console.log("  - " + (c.kind === "rule" ? `rule ${c.id}` : c.kind === "api" ? `api ${c.name}` : `spec ${c.file}`));
    }
  }
  console.log("\nTools called: " + (res.trace.map((t) => t.name).join(", ") || "(none)"));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
