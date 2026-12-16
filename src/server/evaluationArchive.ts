import {createHash} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import {evaluationVersion, evaluateClose, type EvaluationRow} from '../core/predictionEvaluation.ts';

export const fingerprint = (value:unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function hasTable(db:DatabaseSync, name:string) {
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
}

function lock(db:DatabaseSync, table:string, keys:string[], mutableLink=false) {
  const match=keys.map(k => k+'=NEW.'+k).join(' AND ');
  // The thesis pointer is an annotation. The source payload remains frozen.
  const fields=mutableLink ? ' OF forecast_id,symbol,trade_date,horizon,model,payload_json,created_at' : '';
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS review_lock_${table}_update BEFORE UPDATE${fields} ON ${table}
      BEGIN SELECT RAISE(ABORT,'immutable prediction'); END;
    CREATE TRIGGER IF NOT EXISTS review_lock_${table}_delete BEFORE DELETE ON ${table}
      BEGIN SELECT RAISE(ABORT,'immutable prediction'); END;
    CREATE TRIGGER IF NOT EXISTS review_lock_${table}_replace BEFORE INSERT ON ${table}
      WHEN EXISTS (SELECT 1 FROM ${table} WHERE ${match})
      BEGIN SELECT RAISE(ABORT,'immutable prediction'); END;`);
}

export function installEvaluationArchive(main:DatabaseSync, radar:DatabaseSync) {
  main.exec(`CREATE TABLE IF NOT EXISTS ai_close_evaluations (
    forecast_id TEXT NOT NULL REFERENCES stock_ai_forecasts(forecast_id), n INTEGER NOT NULL,
    evidence_json TEXT NOT NULL, PRIMARY KEY(forecast_id,n))`);
  radar.exec(`CREATE TABLE IF NOT EXISTS radar_close_evidence (
    prediction_id TEXT PRIMARY KEY REFERENCES radar_prediction_outcomes(prediction_id),
    evidence_json TEXT NOT NULL)`);
  lock(main,'ai_close_evaluations',['forecast_id','n']);
  lock(main,'stock_ai_forecasts',['forecast_id'],true);
  lock(radar,'radar_close_evidence',['prediction_id']);
  lock(radar,'radar_prediction_outcomes',['prediction_id']);
  lock(radar,'radar_predictions',['prediction_id']);
}

export type CloseEvidence = {
  date:string; close:number; receivedAt:string; source:string; origin:string;
  open:number; high:number; low:number; volumeLots:number;
};
export type SavedObservation = {
  version: string; issuedHash: string; sessions: string[]; prices: CloseEvidence[];
  evaluatedAt:string; digest:string;
};

export function makeObservation(row:EvaluationRow, sessions:string[], prices:CloseEvidence[], now:number):SavedObservation {
  const frozen={version:evaluationVersion,issuedHash:row.hash,sessions,prices,evaluatedAt:new Date(now).toISOString()};
  return {...frozen,digest:fingerprint(frozen)};
}

export function verifyObservation(raw:string,row:EvaluationRow) {
  const saved=JSON.parse(raw) as SavedObservation;
  const {digest,...frozen}=saved;
  if (digest!==fingerprint(frozen) || saved.issuedHash!==row.hash || saved.version!==evaluationVersion ||
      saved.sessions.length!==row.n || !saved.prices.length) throw Error('评价证据不一致');
  return saved;
}

export function saveObservation(db:DatabaseSync,row:EvaluationRow,record:SavedObservation) {
  if (row.source==='AI') {
    db.prepare('INSERT INTO ai_close_evaluations VALUES (?,?,?)').run(row.id,row.n,JSON.stringify(record));
    return;
  }
  if (row.rule?.source!=='RADAR' || row.base===null) throw Error('雷达证据缺失');
  const last=record.prices.at(-1)!;
  const result=evaluateClose(row.rule,row.base,last.close);
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('INSERT INTO radar_prediction_outcomes VALUES (?,?,?,?,?,?,?)').run(
      row.id,record.evaluatedAt,last.date,result.actualPct,result.actualClass!,JSON.stringify(row.rule.weights),result.brier!);
    db.prepare('INSERT INTO radar_close_evidence VALUES (?,?)').run(row.id,JSON.stringify(record));
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
