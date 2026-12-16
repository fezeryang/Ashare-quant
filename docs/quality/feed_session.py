"""Read one real Shanghai trading day from the workstation journal. No network or writes to the DB."""
import argparse
import json
import math
import sqlite3
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SH = timezone(timedelta(hours=8))


def timestamp(value):
    return datetime.fromisoformat(value.replace('Z', '+00:00')).astimezone(SH)


def seconds(a, b):
    return round((timestamp(b) - timestamp(a)).total_seconds(), 3)


def stats(values):
    data = sorted(x for x in values if x is not None)
    if not data:
        return {'n': 0}
    return dict(n=len(data), min=data[0], p50=data[math.ceil(.50*len(data))-1],
                p95=data[math.ceil(.95*len(data))-1], max=data[-1])


def read_day(day, through):
    # A single read transaction keeps both tables at the same publication boundary.
    db = sqlite3.connect((ROOT/'data/market-feed.sqlite').as_uri()+'?mode=ro', uri=True)
    db.row_factory = sqlite3.Row
    try:
        db.execute('begin')
        batches = [dict(row) for row in db.execute(
            "select * from batches where date(at,'+8 hours')=? and (? is null or seq<=?) order by seq",
            (day, through, through))]
        if not batches:
            raise SystemExit('No recorded batches for this day')
        by_seq = {b['seq']: b for b in batches}
        if db.execute("select 1 from sqlite_master where type='table' and name='source_batches'").fetchone():
            for seq, source, detail in db.execute(
                    'select seq,source,detail from source_batches where seq between ? and ?',
                    (batches[0]['seq'], batches[-1]['seq'])):
                if seq in by_seq:
                    by_seq[seq].setdefault('sources', {})[source] = json.loads(detail)
        for b in batches:
            b['local'] = timestamp(b['at']).isoformat(timespec='milliseconds')
        return batches
    finally:
        db.close()


def outages(rows, key):
    # Both times are observed completions, not inferred outage onsets.
    def event(row):
        if not row or not row[key]:
            return None
        if key == 'valid':
            return row['latest']
        return row.get('sources', {}).get('rt_idx_k', {}).get('latest')

    result = []
    i = 0
    while i < len(rows):
        if rows[i][key]:
            i += 1
            continue
        start = i
        while i < len(rows) and not rows[i][key]:
            i += 1
        first = rows[start]
        recovery = rows[i] if i < len(rows) else None
        prior_time = event(rows[start-1]) if start else None
        resumed_time = event(recovery)
        result.append(dict(first=first['seq'], at=first['local'], failures=i-start,
                           recovered=recovery['seq'] if recovery else None,
                           recoveredAt=recovery['local'] if recovery else None,
                           validAfter=recovery[key] if recovery else None,
                           lastSource=prior_time, resumedSource=resumed_time,
                           advanced=resumed_time>prior_time if resumed_time and prior_time else None,
                           recoverySec=seconds(first['at'], recovery['at']) if recovery else None,
                           goodGapSec=seconds(rows[start-1]['at'], recovery['at']) if start and recovery else None))
    return result


def source_stats(rows, key):
    src = [r['sources'][key] for r in rows if key in r.get('sources', {})]
    valid = [s for s in src if s['valid']]
    result = dict(batches=len(src), usable=len(valid),
                failed=Counter(s.get('error', 'unknown') for s in src if not s['valid']),
                  valid=stats(s['valid'] for s in valid),
                  requestMs=stats(s.get('requestMs') for s in src),
                  failedElapsedMs=stats(s.get('elapsedMs') for s in src if not s['valid']),
                  latestAge=stats(s['lagSeconds'] for s in valid),
                  medianAge=stats(s['medianLag'] for s in valid),
                  p95Age=stats(s['p95Lag'] for s in valid),
                  expired=stats(s.get('expired') for s in src),
                  matched=stats(s.get('matched') for s in src),
                  returned=stats(s.get('returned') for s in src),
                  afterParseLoss=stats(s['parsed']-s['valid'] for s in src if 'parsed' in s))
    if key == 'rt_idx_k':
        result['rawChecked'] = sum('absentIndices' in s for s in src)
        result['absent'] = Counter(symbol for s in src for symbol in s.get('absentIndices', []))
    return result


def summary(rows):
    if not rows:
        return {'n': 0}
    good = [b for b in rows if b['valid']]
    pairs = list(zip(rows, rows[1:]))
    return dict(n=len(rows), first=rows[0]['seq'], last=rows[-1]['seq'],
                start=rows[0]['local'], end=rows[-1]['local'],
                states=Counter(b['state'] for b in rows),
                intervalSec=stats(seconds(a['at'], b['at']) for a, b in pairs),
                startIntervalSec=stats(seconds(a['sources']['rt_k']['startedAt'], b['sources']['rt_k']['startedAt'])
                                       for a, b in pairs if all(r.get('sources', {}).get('rt_k', {}).get('startedAt')
                                                                for r in (a, b))),
                stocks=len(good), breadth=sum(b['valid'] >= b['total']*.9 for b in good if b['total']),
                stockCoverage=stats(b['valid'] for b in good),
                indices=Counter(b['indices'] for b in rows),
                bothEmpty=sum(not b['indices'] and not b['valid'] for b in rows),
                latestAge=stats(b['lag_seconds'] for b in good),
                stockErrors=Counter(b['error'] or 'unknown' for b in rows if not b['valid']),
                missingSeq=[b['seq'] for a, b in pairs if b['seq'] != a['seq']+1],
                rt_k=source_stats(rows, 'rt_k'), rt_idx_k=source_stats(rows, 'rt_idx_k'))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('day', type=date.fromisoformat)
    parser.add_argument('--through', type=int, help='Last included batch, for reproducible checks')
    parser.add_argument('--restart-after', action='append', type=int, default=[], help='Last seq before a known restart')
    parser.add_argument('--out', type=Path, required=True, help='New local evidence directory')
    args = parser.parse_args()
    rows = read_day(args.day.isoformat(), args.through)
    report = dict(day=str(args.day), timezone='Asia/Shanghai', through=rows[-1]['seq'],
                  restartAfter=args.restart_after, journalRows=len(rows), sessions={})
    episodes = {}
    for name, start, end in [('am', '09:30', '11:30'), ('pm', '13:00', '15:00')]:
        session = [b for b in rows if start <= b['local'][11:16] < end]
        report['sessions'][name] = summary(session)
        # A scheduled restart must not be counted as a natural recovery.
        segments = {}
        for row in session:
            part = sum(row['seq'] > n for n in args.restart_after)
            segments.setdefault(part, []).append(row)
        for i, segment in enumerate(segments.values()):
            label = f'{name}-{i+1}'
            if len(segments)>1:
                report['sessions'][label] = summary(segment)
            metrics = report['sessions'].get(label, report['sessions'][name])
            episodes[label] = {}
            for source, field in [('rt_k', 'valid'), ('rt_idx_k', 'indices')]:
                events = outages(segment, field)
                episodes[label][source] = events
                metrics[source]['outages'] = dict(
                    count=len(events), recoverySec=stats(e['recoverySec'] for e in events),
                    advanced=sum(e['advanced'] is True for e in events),
                    notAdvanced=sum(e['advanced'] is False for e in events),
                    goodGapSec=stats(e['goodGapSec'] for e in events))
    report['outside'] = len(rows)-sum(report['sessions'][s]['n'] for s in ('am','pm'))
    args.out.mkdir(parents=True, exist_ok=False)
    with (args.out/'batches.jsonl').open('w', encoding='utf8') as f:
        for row in rows:
            print(json.dumps(row, ensure_ascii=False), file=f)
    for file, data in [('summary', report), ('outages', episodes)]:
        (args.out/(file+'.json')).write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf8')
    print(args.out, report['day'], report['journalRows'], 'through', report['through'])


if __name__ == '__main__':
    main()
