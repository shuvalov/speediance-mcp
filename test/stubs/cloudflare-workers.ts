/** Test-only stub for the `cloudflare:workers` runtime module (Node/Vitest cannot load it). */
export class WorkerEntrypoint<Env = unknown> {
  constructor(
    protected ctx: ExecutionContext,
    protected env: Env,
  ) {}
}
