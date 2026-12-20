import type { McpServer } from "@modelcontextprotocol/server";
import type { SpeedianceClient } from "../speediance-client.js";
import { registerExerciseTools } from "./exercises.js";
import { registerSessionTools } from "./sessions.js";
import { registerWorkoutTools } from "./workouts.js";

export function registerAllTools(server: McpServer, client: SpeedianceClient): void {
  registerSessionTools(server, client);
  registerExerciseTools(server, client);
  registerWorkoutTools(server, client);
}
