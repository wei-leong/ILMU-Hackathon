/**
 * Cloudflare Worker entry — stub during Milestone 3.
 * Milestone 4 implements fetch routing (auth, reads, atomic writes) and the
 * scheduled health ping.
 */

export interface WorkerEnv {
  BOKLI_DB: D1Database;
  [key: string]: unknown;
}

const worker = {
  async fetch(): Promise<Response> {
    return new Response(JSON.stringify({ code: "mutationNotSupported" }), {
      status: 405,
      headers: { "Content-Type": "application/json" },
    });
  },
};

export default worker;
