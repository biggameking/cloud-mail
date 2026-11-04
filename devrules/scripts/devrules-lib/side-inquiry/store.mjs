import {
  cloneFrozenSideInquiry,
  createSideInquirySnapshot,
  resolveSideInquiryModel,
} from './contract.mjs';
import {
  abortSideInquiryThread,
  createSideInquiryThread,
  staleSideInquiryThread,
} from './thread.mjs';

export function createSideInquiryStore(options = {}) {
  const records = new Map();
  let activeThreadId = null;

  function create(input = {}) {
    if (activeThreadId) {
      const current = records.get(activeThreadId);
      if (current && ['open', 'idle', 'running'].includes(current.thread.status)) {
        throw new Error(`an active side inquiry already exists: ${activeThreadId}`);
      }
    }
    const snapshot = input.snapshot || createSideInquirySnapshot(input.context);
    const modelSelection = input.modelSelection || resolveSideInquiryModel(input.model || {});
    const thread = createSideInquiryThread({ ...input, snapshot, modelSelection });
    records.set(thread.threadId, { snapshot, thread });
    activeThreadId = thread.threadId;
    return thread;
  }

  function get(threadId = activeThreadId) {
    const record = records.get(threadId);
    return record ? record.thread : null;
  }

  function getSnapshot(threadId = activeThreadId) {
    const record = records.get(threadId);
    return record ? record.snapshot : null;
  }

  function replace(thread) {
    const record = records.get(thread?.threadId);
    if (!record) throw new Error(`unknown side inquiry thread: ${thread?.threadId || 'missing'}`);
    record.thread = cloneFrozenSideInquiry(thread);
    return record.thread;
  }

  function abort(reason = 'aborted by user') {
    const current = get();
    if (!current) return null;
    if (['open', 'idle', 'running'].includes(current.status)) replace(abortSideInquiryThread(current, { reason }));
    return get();
  }

  function stale(reason = 'source session or branch was replaced') {
    const current = get();
    if (!current) return null;
    replace(staleSideInquiryThread(current, { reason }));
    return get();
  }

  function clear(reason = 'ephemeral session cleared') {
    const current = get();
    if (current && ['open', 'idle', 'running'].includes(current.status)) {
      replace(staleSideInquiryThread(current, { reason }));
    }
    records.clear();
    activeThreadId = null;
  }

  return Object.freeze({
    create,
    get,
    getSnapshot,
    replace,
    abort,
    stale,
    clear,
    size: () => records.size,
    activeThreadId: () => activeThreadId,
  });
}
