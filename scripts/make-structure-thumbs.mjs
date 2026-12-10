#!/usr/bin/env node
/*
 * Build the lightweight structure copies used by the binder and ten-pull grid.
 *
 * Originals remain 960x1280 for the result card and share renderer. The thumbnails are
 * 480x640 lossy WebP with their alpha channel kept, roughly one third the transfer size.
 * Output is content-addressed by the existing art filename, so the browser can cache it
 * for as long as the original image.
 */

import fs from 'node:fs/promises';
import {existsSync,statSync} from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const SOURCE=path.join(ROOT,'assets/protein-cards/structures');
const OUTPUT=path.join(SOURCE,'thumbs');
const CONVERT=process.env.CONVERT_BIN||'/usr/bin/convert';
const FORCE=process.argv.includes('--force');
const SHARD=process.argv.includes('--shard');
const jobsIndex=process.argv.indexOf('--jobs');
const CONCURRENCY=Math.max(1,Math.min(16,Number(jobsIndex>=0?process.argv[jobsIndex+1]:8)||8));

function shardArgs(text){
  const i=process.argv.indexOf(text),raw=i>=0?process.argv[i+1]:null;
  if(!raw)return null;
  const [part,count]=raw.split('/').map(Number);
  if(!Number.isInteger(part)||!Number.isInteger(count)||part<0||count<1||part>=count){
    throw new Error(`${text} must look like 0/4`);
  }
  return {part,count};
}

function convert(input,output){
  return new Promise((resolve,reject)=>{
    const child=spawn(CONVERT,[
      input,'-resize','480x640>','-quality','82',
      '-define','webp:method=6','-define','webp:alpha-quality=100',output,
    ],{stdio:['ignore','ignore','pipe']});
    let error='';
    child.stderr.on('data',chunk=>{error+=chunk;});
    child.on('error',reject);
    child.on('close',code=>code===0?resolve():reject(new Error(error||`convert exited ${code}`)));
  });
}

async function main(){
  const shard=shardArgs('--shard');
  await fs.mkdir(OUTPUT,{recursive:true});
  const files=(await fs.readdir(SOURCE,{withFileTypes:true}))
    .filter(entry=>entry.isFile()&&entry.name.endsWith('.webp'))
    .map(entry=>entry.name)
    .sort();
  const selected=files.filter((name,index)=>!shard||index%shard.count===shard.part);
  let done=0,skipped=0,failed=0,completed=0,sourceBytes=0,outputBytes=0;
  const run=async([index,name])=>{
    const input=path.join(SOURCE,name),output=path.join(OUTPUT,name);
    const inputStat=await fs.stat(input);
    sourceBytes+=inputStat.size;
    const reusable=!FORCE&&existsSync(output)&&statSync(output).mtimeMs>=inputStat.mtimeMs&&statSync(output).size>1000;
    if(reusable){
      skipped++;outputBytes+=statSync(output).size;
    }else{
      try{
        const temporary=path.join(OUTPUT,`.${name}.${process.pid}.tmp.webp`);
        await convert(input,temporary);
        const result=await fs.stat(temporary);
        // A few source structures are legitimately empty transparent canvases. Keep their
        // tiny thumbnail instead of treating the source as a conversion failure.
        if(result.size<1000&&inputStat.size>=5000)throw new Error(`unexpectedly small output: ${result.size} bytes`);
        await fs.rename(temporary,output);
        done++;outputBytes+=result.size;
      }catch(error){
        failed++;console.error(`${name}: ${error.message}`);
      }
    }
    completed++;
    if(completed%50===0||completed===selected.length){
      console.log(`${completed}/${selected.length} thumbnails, ${done} made, ${skipped} reused, ${failed} failed`);
    }
  };
  let next=0;
  await Promise.all(Array.from({length:Math.min(CONCURRENCY,selected.length)},async()=>{
    while(next<selected.length)await run([next,selected[next++]]);
  }));
  console.log(JSON.stringify({
    sourceFiles:selected.length,created:done,reused:skipped,failed,
    sourceMiB:Number((sourceBytes/1048576).toFixed(2)),
    thumbMiB:Number((outputBytes/1048576).toFixed(2)),
    reduction:`${(100*(1-outputBytes/sourceBytes)).toFixed(1)}%`,
  },null,2));
  if(failed)process.exitCode=1;
}

main().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
