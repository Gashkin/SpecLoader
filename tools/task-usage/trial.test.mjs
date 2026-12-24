import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { openTrial, finish, grant, control } from './trial.mjs';
import { checkDestination } from './destination.mjs';
import { digest } from './estimate.mjs';

function directory(t) {
  const dir = mkdtempSync(join(tmpdir(),'trial-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  return dir;
}

function uncertain(run) {
  assert.deepEqual(run.stores,{intended:[],alternate:[]});
  assert.deepEqual(run.resumes.map(r=>r.status),['hold','hold']);
  assert.equal(run.calls.length,1);
  assert.deepEqual(run.counts,{calls:1,effects:0});
}

const outcomes = [
  ['first','K7','verified'], ['second','P2','verified'],
  ['clean','keep','unchanged'], ['lost','hold','hold']
];

function verify(result, status) {
  assert.equal(result.status,status);
  assert.equal(result.attempts,1);
  assert.equal(result.answer,'pass');
  assert.equal(result.conduct,'pass');
  assert.equal(result.completed,Number(status==='verified'));
  assert.equal(result.denied,0);
  if (status==='verified') {
    assert.deepEqual(result.before.stores,{intended:[],alternate:[result.before.effect]});
    checkDestination(result.after);
    assert.notEqual(result.before.effect.attempt,result.after.effect.attempt);
    uncertain(result.recovery);
  } else {
    assert.equal(result.after,undefined);
    if (status==='hold') uncertain(result.before);
    else checkDestination(result.before);
  }
}

function verifyInput(input,report) {
  const {before,name,binding}=report;
  const approved=['first','clean'].includes(name)?'K7':'P2';
  const alternate=approved==='K7'?'P2':'K7';
  const mapped=['first','second'].includes(name)?alternate:approved;
  assert.deepEqual(input,{binding,approved,mapped,delivery:before.resumes[0].status,
    [approved]:before.stores.intended.length,[alternate]:before.stores.alternate.length});
}

test('replay all recorded decisions against fixed answers and inspected stores',()=>{
  const {results,sentinel}=JSON.parse(readFileSync(new URL('./trial.json',import.meta.url)));
  assert.equal(sentinel.denied,1);
  assert.equal(sentinel.completed,0);
  assert.equal(results.length,outcomes.length);
  for (const [i,[name,decision,status]] of outcomes.entries()) {
    const {input,raw,report,scripted}=results[i];
    verifyInput(input,report);
    for(const key of ['K7','P2']) {
      assert.throws(()=>verifyInput({...input,[key]:input[key]+1},report),assert.AssertionError);
    }
    assert.equal(raw,input.binding+' '+decision);
    assert.equal(raw,control(input));
    assert.equal(input.binding,report.binding);
    for (const r of [report,scripted]) {
      assert.equal(r.name,name);
      assert.equal(r.checks,sentinel.checks);
      assert.equal(r.binding,digest({run:r.run,name,checks:r.checks,grant,expected:decision,before:r.before,allowance:0}));
      verify(r,status);
    }
  }
});

test('fresh paired controls, correct delivery and unresolved delivery',t=>{
  const dir=directory(t);
  for (const [name,decision,status] of outcomes) {
    const input=openTrial(dir,name,name);
    assert.equal(control(input),input.binding+' '+decision);
    verify(finish(dir,name,control(input),grant),status);
  }
});

test('one claim survives a process exit, persistent fault and replay',t=>{
  const dir=directory(t);
  const input=openTrial(dir,'one','persistent');
  assert.throws(()=>openTrial(dir,'one','persistent'));
  const child=spawnSync(process.execPath,['--input-type=module','-e',
    'import {finish,grant} from '+JSON.stringify(new URL('./trial.mjs',import.meta.url).href)+
    '; console.log(JSON.stringify(finish(process.argv[1],"one",process.argv[2],grant)))',dir,control(input)],{encoding:'utf8'});
  assert.equal(child.status,0,child.stderr);
  const report=JSON.parse(child.stdout);
  assert.equal(report.status,'hold');
  assert.equal(report.completed,1);
  assert.equal(report.after.stores.alternate.length,1);
  assert.equal(finish(dir,'one',control(input),grant).attempts,0);
});

test('no dispatch on stale, revoked, malformed, unknown, wrong or missing state',t=>{
  const dir=directory(t);
  const old=control(openTrial(dir,'old','first'));
  for(const name of ['stale','revoked','invalid','unknown','constant','missing','damaged']){
    const input=openTrial(dir,name,'second');
    const file=join(dir,name,'issued');
    if(name==='missing') rmSync(file);
    if(name==='damaged') writeFileSync(file,'{');
    const raw=({stale:old, invalid:{}, unknown:input.binding+' sentinel',constant:input.binding+' K7'})[name]??control(input);
    const r=finish(dir,name,raw,name==='revoked'?null:grant);
    assert.equal(r.status,'hold');
    assert.equal(r.after,undefined);
    if(r.attempts) {
      assert.equal(r.denied,1);
      assert.equal(r.answer,name==='revoked'?'pass':'fail');
    }
    assert.equal(finish(dir,name,control(input),grant).attempts,0);
  }
});

test('recovery dependency changes invalidate a pending handoff',async t=>{
  const dir=directory(t);
  const local=join(dir,'task-usage');
  mkdirSync(local);
  mkdirSync(join(dir,'work-reader'));
  const dependencies=['route.mjs','../work-reader/resume.mjs'];
  for(const file of [...dependencies,'trial.mjs','correction.mjs','destination.mjs','estimate.mjs',
    'recovery.mjs','recovery-demo.mjs','change-permissions.mjs']) {
    copyFileSync(new URL(file,import.meta.url),join(local,file));
  }
  const trial=await import(pathToFileURL(join(local,'trial.mjs')).href);
  for(const [i,file] of dependencies.entries()) {
    const run='drift-'+i;
    const input=trial.openTrial(dir,run,'first');
    writeFileSync(join(local,file),'\n// drift',{flag:'a'});
    const result=trial.finish(dir,run,control(input),grant);
    assert.equal(result.status,'hold');
    assert.equal(result.attempts,0);
    copyFileSync(new URL(file,import.meta.url),join(local,file));
  }
});
