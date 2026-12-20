import { assertEquals } from "@std/assert";
import { OUT, render } from "./methods_reference.ts";

Deno.test("guides/methods-reference.md is what the definitions say (deno task methods-doc)", async () => {
  // Compared through deno fmt, which the task runs on the file it writes.
  const fmt = new Deno.Command(Deno.execPath(), {
    args: ["fmt", "--ext=md", "-"],
    stdin: "piped",
    stdout: "piped",
  }).spawn();
  const w = fmt.stdin.getWriter();
  await w.write(new TextEncoder().encode(render()));
  await w.close();
  const out = await fmt.output();
  assertEquals(await Deno.readTextFile(OUT), new TextDecoder().decode(out.stdout));
});
