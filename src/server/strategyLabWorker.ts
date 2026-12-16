import {parentPort,workerData} from 'node:worker_threads';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {runStrategyStudy,labVersion,type LabConfig,type LabResult} from '../core/strategyLab.ts';
import {loadStudyDay,type LabListing} from './strategyHistory.ts';

const {path,dates,listings,config}=workerData as {path:string;dates:string[];listings:LabListing[];config:LabConfig};
const db=new DatabaseSync(path,{readOnly:true});
try{
  db.exec('BEGIN');
  const source=db.prepare('SELECT s.hash,s.received,b.open,b.close,b.preClose FROM sessions s LEFT JOIN benchmark b ON b.day=s.day WHERE s.day=?');
  const evidence=dates.map(date=>source.get(date)!);
  const fingerprint=createHash('sha256').update(JSON.stringify({labVersion,dates,listings,config,evidence})).digest('hex');
  const ranges=runStrategyStudy(listings,dates,date=>loadStudyDay(db,date),config);
  const result:LabResult={config,fingerprint,ranges,calendar:dates,directory:listings.length,version:labVersion,at:new Date().toISOString(),
    received:evidence.map(row=>String(row.received)).sort().at(-1)!};
  parentPort!.postMessage(result);
}finally{db.close()}
