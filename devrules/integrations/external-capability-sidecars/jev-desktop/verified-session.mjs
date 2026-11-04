/** Optional adapter over the already-adopted Jev Desktop createSession factory.
 * No imports, credentials, transport, installation, target creation or dispatch.
 * The existing source/adoption owner supplies the verified upstream factory.
 */
export function createVerifiedDesktopSession(createSession, input) {
  if (typeof createSession !== 'function' || !input || typeof input !== 'object'
    || typeof input.verify !== 'function' || typeof input.client !== 'function'
    || typeof input.scopeCheck !== 'function'
    || typeof input.target?.getAXState !== 'function') throw new Error('INVALID_VERIFIED_SESSION');
  for (const field of ['minConfidence', 'minProbability']) {
    const value = input[field];
    if (value !== undefined && (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1)) {
      throw new Error('INVALID_VERIFIED_SESSION_THRESHOLD');
    }
  }
  const { verify: verifyResult, scopeCheck, client, target, guardMode } = input;
  if (scopeCheck !== undefined && typeof scopeCheck !== 'function') throw new Error('INVALID_SCOPE_CHECK');
  let cancelled = false, issue = null, inspectionRequired = false, inspectionReason = null;
  let forwardedClientCalls = 0, completionReads = 0, last = null;
  const fail = reason => { issue = reason; throw new Error('LOCAL_VERIFICATION_GUARD_FAILED'); };
  const scopeResult = value => {
    if (typeof value !== 'boolean') return fail('scope-result-not-boolean');
    if (!value) issue = 'scope-changed';
    return !cancelled && !issue && value;
  };
  // Preserve upstream's sync-only scoped-guard contract rather than converting
  // all callbacks into promises. Strict mode may use an asynchronous scope check.
  function inScope(raw) {
    if (cancelled || issue) return false;
    if (!scopeCheck) return true;
    let value;
    try { value = scopeCheck(raw); } catch { return fail('scope-check-failed'); }
    if (value && typeof value.then === 'function') {
      if (guardMode === 'scoped') {
        Promise.resolve(value).catch(() => {});
        return fail('scoped-check-not-synchronous');
      }
      return Promise.resolve(value).then(scopeResult, () => fail('scope-check-failed'));
    }
    return scopeResult(value);
  }
  async function verify(raw) {
    if (!await inScope(raw) || cancelled) return false;
    let value;
    try { value = await verifyResult(raw); } catch { return fail('verification-failed'); }
    if (cancelled) return false;
    if (typeof value !== 'boolean') return fail('verification-result-not-boolean');
    if (!value || !await inScope(raw) || cancelled) return false;
    // Reobserve only a proposed completion, not every action. The raw tree stays
    // local. Exact equality intentionally prefers inspection over a stale DONE.
    let fresh;
    completionReads++;
    try { fresh = await target.getAXState({ disableDiffing: true, emit: false }); }
    catch { return fail('completion-observation-failed'); }
    if (cancelled) return false;
    if (typeof fresh !== 'string' || fresh !== raw) return fail('completion-evidence-changed');
    return await inScope(fresh) && !cancelled;
  }
  const session = createSession({ ...input, scopeCheck: inScope, verify,
    client(...args) {
      if (cancelled || issue) throw new Error('LOCAL_VERIFICATION_GUARD_STOPPED');
      forwardedClientCalls++;
      return client(...args);
    } });
  if (!session || ['run', 'cancel', 'status', 'latestState'].some(key => typeof session[key] !== 'function')) {
    throw new Error('INVALID_UPSTREAM_SESSION_INTERFACE');
  }
  function protect(result) {
    if (result.status === 'needs_inspection' || (issue && issue !== 'scope-changed' && result.mutationCount > 0)
      || (cancelled && result.trace?.some(entry => entry.mutationCount > 0 && entry.changed === null))) {
      inspectionRequired = true;
      inspectionReason ||= issue || result.reason || 'cancelled-with-unresolved-action';
    }
    let status = inspectionRequired ? 'needs_inspection' : result.status;
    // An uncertain/partial action must not be hidden behind ordinary cancellation.
    if (status !== 'needs_inspection') {
      if (cancelled) status = 'cancelled';
      else if (issue === 'scope-changed') status = 'scope_changed';
      else if (issue) status = result.mutationCount > 0 ? 'needs_inspection' : 'error';
    }
    last = { ...result, status,
      ...(status !== 'done' ? { verified: false } : {}),
      ...(inspectionRequired ? { reason: inspectionReason } : issue ? { reason: issue } : {}),
      verificationGuard: { cancelled, forwardedClientCalls, completionReads } };
    // Returned reports cannot mutate the guard's private lifecycle state.
    return { ...last, verificationGuard: { ...last.verificationGuard } };
  }
  return {
    async run(options) {
      if (cancelled || issue || last?.status === 'done') return protect(last || session.status());
      return protect(await session.run(options));
    },
    cancel() { cancelled = true; return protect(session.cancel()); },
    status() { return protect(last || session.status()); },
    latestState() { return session.latestState(); },
  };
}
