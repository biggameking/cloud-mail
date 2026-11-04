#!/usr/bin/env node
import assert from 'node:assert/strict';
import {digestObject} from './contract.mjs';
import {createPrivateCatalogEntry} from './private-catalog.mjs';
import {createLifecycleObservationEvent,validateLifecycleObservationEvent,createLifecycleObservationLog,validateLifecycleObservationLog,lifecycleEventDigest,lifecycleLogDigest,compareObservedSourceSet,validateSourceDriftObservation} from './lifecycle-observation.mjs';
const D = (value) => digestObject(value);

function sourceSet(contentDigest = D('source-v1'), rightsClass = 'openly-licensed') {
  return {
    schemaVersion: 1,
    sourceSetId: 'source-set:bounded-admission',
    portable: true,
    rawBytesEmbedded: false,
    sources: [{
      sourceId: 'source:book',
      contentDigest,
      mediaType: 'text/markdown',
      acquisitionMethod: 'supplied-local',
      rightsClass,
      confidentialityClass: 'public',
      egressPolicy: 'explicit-provider-only',
      status: 'ready',
      portableRef: 'sources/book.md',
      observedDate: '2026-09-01',
    }],
  };
}

function candidateEntry() {
  return createPrivateCatalogEntry({
    entryId: 'private-entry:bounded-admission',
    title: 'Bounded Admission',
    classification: 'private',
    sourceSetId: 'source-set:bounded-admission',
    sourceDigests: [D('source-v1')],
    sourcePolicies: [{
      sourceId: 'source:book',
      rightsClass: 'openly-licensed',
      confidentialityClass: 'public',
      egressPolicy: 'explicit-provider-only',
    }],
    acquisitionRecordDigests: [D('acquisition')],
    knowledgeIrId: D('ir'),
    candidateId: D('candidate'),
    candidateBundleId: D('bundle'),
    evaluationId: D('evaluation'),
    formationOutcome: 'GENERALIZED_OPERATIONAL_CANDIDATE',
    state: 'candidate-reviewed',
    contentLocator: 'private-candidate:bounded-admission/current',
    targetTasks: ['Bound overloaded work admission.'],
    tags: ['admission-control', 'capacity'],
    evidenceRefs: ['review:p8-candidate'],
  });
}

const entry=candidateEntry();
const event=createLifecycleObservationEvent({entry,eventId:'lifecycle-event:fixture',eventType:'source-observed',observedAt:'2026-09-01T10:10:00Z',actor:'system:test',details:{status:'unchanged',sourceSetId:entry.sourceSetId,sourceSnapshotDigest:D('snapshot')},evidenceRefs:['test:fixture']});
assert.deepEqual(validateLifecycleObservationEvent(event),[]);
for(const value of [null,true,42,'event',[]]) {
  const log=structuredClone(createLifecycleObservationLog());log.events=[value];log.revision=2;log.logDigest=lifecycleLogDigest(log);
  const issues=validateLifecycleObservationLog(log);assert.match(issues.join('\n'),/events\[0\].*must be an object/);
  assert.throws(()=>createLifecycleObservationLog({events:[value]}),/invalid lifecycle observation log/);
}
for(const eventType of ['constructor','toString','__proto__']) {
  const value=structuredClone(event);value.eventType=eventType;value.eventDigest=lifecycleEventDigest(value);
  assert.match(validateLifecycleObservationEvent(value).join('\n'),/eventType is unsupported/);
}
for(const key of ['entryId','candidateId','candidateBundleId','entryDigest','previousEventDigest','actor','eventId']) {
  for(const value of [12,true,[event[key] ?? D('previous')]]) {
    const input=structuredClone(event);input[key]=value;input.eventDigest=lifecycleEventDigest(input);
    assert.match(validateLifecycleObservationEvent(input).join('\n'),new RegExp(key));
  }
}
for(const value of [12,true,['lifecycle-log:fixture']]) {
 const log=structuredClone(createLifecycleObservationLog());log.logId=value;log.logDigest=lifecycleLogDigest(log);
 assert.match(validateLifecycleObservationLog(log).join('\n'),/logId is invalid/);
}
const drift=compareObservedSourceSet(entry,sourceSet());assert.deepEqual(validateSourceDriftObservation(drift),[]);
for(const key of ['entryId','expectedSourceSetId','observedSourceSetId','entryDigest','sourceSnapshotDigest']) {
  for(const value of [12,true,[drift[key]]]) {
    const record=structuredClone(drift);record[key]=value;const {observationDigest,...core}=record;record.observationDigest=D(core);
    assert.match(validateSourceDriftObservation(record).join('\n'),new RegExp(key));
  }
}
for(const key of ['missingSourceIds','addedSourceIds','policyChangedSourceIds']) {
  for(const value of [[12],[true],[['source:book']]]) {
    const record=structuredClone(drift);record[key]=value;record.status='drift-detected';const {observationDigest,...core}=record;record.observationDigest=D(core);
    assert.match(validateSourceDriftObservation(record).join('\n'),new RegExp(key));
  }
}
const goodLog=createLifecycleObservationLog({events:[event]});
assert.deepEqual(validateLifecycleObservationLog(goodLog),[]);assert.equal(goodLog.events[0].previousEventDigest,null);
const changed=compareObservedSourceSet(entry,sourceSet(D('changed')));assert.equal(changed.status,'drift-detected');assert.deepEqual(validateSourceDriftObservation(changed),[]);
assert.ok(Object.values(event.authority).every(v=>v===false));assert.ok(Object.values(goodLog.authority).every(v=>v===false));
console.log('lifecycle observation boundary selftest: ok');
