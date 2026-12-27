// Downloads one file and tries again when the server or the network fails for a moment.
export const WAITS_MS = [1000, 3000, 9000];
export const ATTEMPT_TIMEOUT_MS = 10000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const isTemporary = (status) => status === 429 || (status >= 500 && status <= 599);

/** fetch() says only "fetch failed"; its cause says why (ECONNRESET, ENOTFOUND, ...). */
export const explain = (err) => {
  const cause = err.cause?.code ?? err.cause?.message;
  return cause ? `${err.message}: ${cause}` : err.message;
};

/**
 * Returns { status, body }; body is null when the answer is not ok. Worst case per file: 4 tries of 10 s and
 * 13 s of waiting. Throws only when the last try got no complete answer.
 */
export async function download(url, { fetch = globalThis.fetch, wait = sleep, log = console.warn } = {}) {
  for (let attempt = 0; ; attempt += 1) {
    const last = attempt === WAITS_MS.length;
    let reason;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS) });
      if (res.ok) return { status: res.status, body: Buffer.from(await res.arrayBuffer()) };
      await res.body?.cancel().catch(() => {});
      if (last || !isTemporary(res.status)) return { status: res.status, body: null };
      reason = `HTTP ${res.status}`;
    } catch (err) {
      if (last) throw err;
      reason = explain(err);
    }
    log(`retry in ${WAITS_MS[attempt] / 1000} s (${reason}): ${url}`);
    await wait(WAITS_MS[attempt]);
  }
}
