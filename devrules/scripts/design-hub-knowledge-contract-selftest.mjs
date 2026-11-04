import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DesignKnowledgeContractError,
  validateDesignKnowledgeContract,
} from './devrules-lib/design-hub/knowledge-contract.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const cases=[
 ['knowledge-registry','design-hub/knowledge-registry.json'],
 ['ontology-crosswalk','design-hub/ontology-crosswalk.json'],
 ['knowledge-query','templates/design-hub/knowledge-query.template.json'],
 ['project-knowledge-context','templates/design-hub/project-knowledge-context.template.json'],
 ['knowledge-retrieval-receipt','templates/design-hub/knowledge-retrieval-receipt.template.json'],
 ['source-freshness-report','templates/design-hub/source-freshness-report.template.json'],
 ['clean-room-observation','templates/design-hub/clean-room-observation.template.json'],
 ['clean-room-author-brief','templates/design-hub/clean-room-author-brief.template.json'],
];
const loaded=new Map();
for(const [kind,relative] of cases){const value=JSON.parse(await fs.readFile(path.join(root,relative),'utf8'));loaded.set(kind,value);assert.equal(validateDesignKnowledgeContract(kind,value).status,'valid',kind);}
const unknown=structuredClone(loaded.get('knowledge-query'));unknown.unreviewed=true;
assert.throws(()=>validateDesignKnowledgeContract('knowledge-query',unknown),(e)=>e instanceof DesignKnowledgeContractError&&e.code==='unknown-field');
const sourceLeak=structuredClone(loaded.get('clean-room-observation'));sourceLeak.portableMechanisms[0].description='See https://example.invalid/source';
assert.throws(()=>validateDesignKnowledgeContract('clean-room-observation',sourceLeak),/source-identity-leak/);
const mechanismLeak=structuredClone(loaded.get('knowledge-retrieval-receipt'));mechanismLeak.results[0].kind='source-metadata';mechanismLeak.results[0].mechanisms=['copied-brand-identity'];
assert.throws(()=>validateDesignKnowledgeContract('knowledge-retrieval-receipt',mechanismLeak),/source-metadata-mechanism-leak/);
const partial=structuredClone(loaded.get('knowledge-query'));partial.context.projectRef='project-1234567890abcdef';
assert.throws(()=>validateDesignKnowledgeContract('knowledge-query',partial),/authority-binding-incomplete/);
console.log('design-hub knowledge contract selftest: PASS');
