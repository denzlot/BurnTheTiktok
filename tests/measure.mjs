import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

// Only run against the mock XPI and test-only local React/Draft.js fixture.
export async function measure({driver,harness,open,click,events}) {
  const automatic = process.argv.includes('--auto');
  const pid = (await driver.getCapabilities()).get('moz:processID');
  assert.ok(Number.isInteger(pid) && pid>0);
  const proc = spawn('pwsh.exe',['-NoProfile','-NonInteractive','-File','tests/measure-firefox.ps1',String(pid)],
    {windowsHide:true,stdio:['ignore','pipe','inherit']});
  const samples = [], results = [];
  proc.on('error', e=>console.error(e.message));
  const reader = createInterface({input:proc.stdout});
  reader.on('line',line=>samples.push(JSON.parse(line)));
  const last = ()=>samples.at(-1);
  const avg = (arr,key)=>arr.reduce((v,r)=>v+r[key],0)/arr.length;
  const cpu = (a,b)=>100000*(b.cpu-a.cpu)/(b.t-a.t)/a.cores;
  const round = n=>Math.round(n*100)/100;
  const owner='9999999';
  const friends=['Алексей','Даша','Михаил'].map((name,i)=>({name,id:'0:1:'+owner+':'+(1234500+i)}));
  try {
    if (!automatic) {
      await harness({state:{owner,friends}});
      await open('popup');
    }
    await sleep(3500);
    assert.ok(last()?.n>1,'Expected the disposable browser and its child processes');
    console.log('Sampling Firefox on '+last().cores+' logical processors');
    for(let i=0;i<3;i++) {
      if (automatic) await harness({state:{owner,friends,auto:friends.map(friend=>friend.id)}});
      const idle=samples.length;
      await sleep(4000);
      const before=samples.slice(idle);
      const previous=await harness({tabs:true});
      assert.equal(previous,0);
      events.length=0;
      const t0=Date.now();
      if (automatic) await harness({message:{kind:'testStartup'}});
      else await click('#send');
      await sleep(1200);
      assert.equal(await harness({tabs:true}),2);
      const complete=await harness({untilIdle:true});
      assert.equal(complete,true);
      const t1=Date.now();
      assert.equal(await harness({tabs:true}),0);
      assert.equal(events.length,3);
      assert.ok(events.every(e=>e.hidden));
      const active=samples.filter(row=>row.t>=t0 && row.t<=t1);
      await sleep(5500);
      const after=samples.filter(row=>row.t>t1+4000);
      const cpuIdle=cpu(before[0],before.at(-1));
      const cpuBusy=cpu(before.at(-1),active.at(-1));
      const data={ms:t1-t0, samples:active.length, tabs:[previous,2,0],
        idleCpu:round(cpuIdle), activeCpu:round(cpuBusy), cpuAfter:round(cpu(after[0],after.at(-1))),
        idleProcesses:before.at(-1).n, peakProcesses:Math.max(...active.map(r=>r.n))};
      for(const key of ['private','working']) {
        const base=avg(before,key);
        data[key]={baseline:round(base),avgDelta:round(avg(active,key)-base),
          peakDelta:round(Math.max(...active.map(r=>r[key]))-base),after5sDelta:round(avg(after,key)-base)};
      }
      console.log(JSON.stringify(data));
      results.push(data);
    }
    await writeFile(automatic ? '.cache/firefox-auto-load.json' : '.cache/firefox-load.json',JSON.stringify({results,samples},null,2));
  } finally { reader.close();proc.kill(); }
}
