/** Stop a stuck prose stream. Ignore isolated stutters, punctuation and short drills. */
export function repeatsPhrase(reply: string, request: string): boolean {
  if (reply.length < 12) return false;
  const text = reply.slice(-768).replace(/\s+/gu, '');
  // Some Cantonese outputs get stuck on a single sentence-final particle.
  // Check the whole streamed chunk, including runs followed by punctuation.
  let source: string | undefined;
  for (const run of text.matchAll(/(\p{Script=Han})\1{11,}/gu)) {
    source ??= request.replace(/\s+/gu, '');
    if (!source.includes(run[0])) return true;
  }
  if (text.length < 40) return false;
  for (const run of text.matchAll(/(.{8,64}?)\1{4}/gu)) {
    if (!/\p{L}/u.test(run[0])) continue;
    source ??= request.replace(/\s+/gu, '');
    if (!source.includes(run[0])) return true;
  }
  return false;
}
