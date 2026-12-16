import test from 'node:test';
import assert from 'node:assert/strict';
import {followup} from './stockFollowup.ts';

test('forecast review excludes partial sessions, holidays and unavailable or not-yet-closed observations',()=>{
  const record={createdAt:'2026-12-15T13:30:00+08:00',horizon:'SHORT_1_5D'} as const;
  const calendar=new Map([15,16,17,18,19,20,21,22].map(d=>['2026-12-'+d,d===19||d===20?0:1]));
  const prices=new Map([['2026-12-16',10],['2026-12-22',12]]);
  const now=Date.parse('2026-12-22T14:52:00+08:00');
  const results=followup(record,calendar,prices,now);
  assert.deepEqual(results.map(x=>x.date),['2026-12-16','2026-12-18','2026-12-22']);
  assert.deepEqual(results.map(x=>x.status),['已收盘','行情缺失','待观察']);
  assert.deepEqual(results.map(x=>x.close),[10,null,null]);
  calendar.delete('2026-12-17');
  assert.equal(followup(record,calendar,prices,now)[1].status,'日历缺失');
  assert.equal(followup({...record,createdAt:'2026-12-15T09:14:59+08:00'},calendar,prices,now)[0].date,'2026-12-15');
});
