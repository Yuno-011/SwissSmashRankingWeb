// Interactive terminal prompts used by the CLI scripts.
import { createInterface } from "node:readline/promises";
import { parseSelection } from "./select";
import type { EventChoice } from "./importTournament";

/**
 * Shared readline interface, created on first use.
 */
let rl: ReturnType<typeof createInterface> | null = null;

/**
 * Returns the shared terminal interface.
 *
 * @throws if the process is not attached to a terminal
 */
function readline() {
  if (!process.stdin.isTTY) throw new Error("This command asks questions: run it in a terminal (or pass explicit options).");
  return (rl ??= createInterface({ input: process.stdin, output: process.stdout }));
}

/**
 * Asks a free-form question in the terminal.
 *
 * @param question - text shown to the user
 * @returns the typed answer
 */
export async function ask(question: string): Promise<string> {
  return readline().question(question);
}

/**
 * Asks until the answer is a valid selection (see parseSelection).
 *
 * @param question - text shown to the user
 * @param count - number of selectable items, numbered 1..count
 * @param defaults - 0-based indexes selected when the user just presses Enter
 * @returns the chosen 0-based indexes
 */
export async function askSelection(question: string, count: number, defaults: number[]): Promise<number[]> {
  for (;;) {
    const picked = parseSelection(await ask(question), count, defaults);
    if (picked) return picked;
    console.log("Invalid answer, try again.");
  }
}

/**
 * Lists the Ultimate Singles events of a tournament and asks which to import.
 * The default answer is the events already imported, otherwise the biggest event.
 *
 * @param tournamentName - shown in the question
 * @param options - the candidate events
 * @returns start.gg ids of the chosen events
 */
export async function chooseEventsInteractive(tournamentName: string, options: EventChoice[]): Promise<number[]> {
  // Default: events already imported, otherwise the biggest one (usually the main bracket).
  let defaults = options.map((o, i) => (o.imported ? i : -1)).filter((i) => i >= 0);
  if (!defaults.length) {
    const biggest = options.reduce((best, o, i) => ((o.entrants ?? 0) > (options[best].entrants ?? 0) ? i : best), 0);
    defaults = [biggest];
  }
  console.log(`\n"${tournamentName}" has ${options.length} Ultimate Singles events:`);
  options.forEach((o, i) => console.log(`  ${i + 1}) ${o.name} (${o.entrants ?? "?"} entrants)${o.imported ? "  [already imported]" : ""}`));
  const picked = await askSelection(
    `Import which events? numbers like 1,2 | a = all | n = none | Enter = ${defaults.map((d) => d + 1).join(",")} > `, options.length, defaults);
  return picked.map((i) => options[i].id);
}

/**
 * Closes the terminal interface so the process can exit.
 */
export function closePrompt() {
  rl?.close();
  rl = null;
}
