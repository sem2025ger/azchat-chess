"""Generate a bounded, attributed offline broadcast corpus; data CC BY-SA 4.0.
Usage: python build_corpus.py october.pgn.zst november.pgn.zst
"""
import sys, io, re, json, gzip, hashlib, collections
import chess, chess.pgn, zstandard
MIN_RATING=2400
MAX_PLIES=40
seen=set(); collisions={}; games=[]; report=collections.Counter()
def key(fen):
    f=' '.join(fen.split()[:4])
    collisions[f]=f
    return f
def entries(path):
    with open(path,'rb') as raw, zstandard.ZstdDecompressor().stream_reader(raw) as stream, io.TextIOWrapper(stream,encoding='utf-8',errors='strict') as lines:
        cur=[]
        for line in lines:
            if line.startswith('[Event "') and cur:
                yield ''.join(cur);cur=[]
            cur.append(line)
        if cur:yield ''.join(cur)
for file in sys.argv[1:]:
    for pgn in entries(file):
        report['source_records']+=1
        h=dict(re.findall(r'^\[(\w+) "([^"\n]*)"\]',pgn,re.M))
        try: wr,br=int(h.get('WhiteElo','0')),int(h.get('BlackElo','0'))
        except ValueError: continue
        if min(wr,br)<MIN_RATING or h.get('Result') not in ('1-0','1/2-1/2','0-1') or h.get('Variant','Standard')!='Standard' or h.get('FEN'):continue
        # Exclude engine tournaments and unknown identities: both players must have a published FIDE ID.
        if not all(re.fullmatch(r'[1-9]\d{3,}',h.get(k,'')) for k in ('WhiteFideId','BlackFideId')):report['no_fide_ids']+=1;continue
        report['eligible']+=1
        url=h.get('GameURL','')
        if not re.fullmatch(r'https://lichess\.org/broadcast/[^\s]+',url):report['missing_url']+=1;continue
        if url in seen:report['duplicates']+=1;continue
        g=chess.pgn.read_game(io.StringIO(pgn))
        if g is None or g.errors:report['invalid']+=1;continue
        board=g.board(); san=[]; pos=[key(board.fen(en_passant='legal'))]
        for i,m in enumerate(g.mainline_moves()):
            san.append(board.san(m));board.push(m)
            if i<MAX_PLIES:pos.append(key(board.fen(en_passant='legal')))
        if not san:report['no_moves']+=1;continue
        seen.add(url)
        games.append([url,h['White'],h['Black'],wr,br,h.get('Date','????.??.??'),h.get('Event',''),h['Result'],' '.join(san),'|'+'|'.join(pos)+'|',h['WhiteFideId'],h['BlackFideId']])
    print(file,report, 'games',len(games),flush=True)
games.sort(key=lambda g:(g[5],g[0]),reverse=True)
out={'version':1,'sources':['https://database.lichess.org/broadcast/lichess_db_broadcast_2026-10.pgn.zst','https://database.lichess.org/broadcast/lichess_db_broadcast_2026-11.pgn.zst'],'license':'https://creativecommons.org/licenses/by-sa/4.0/','minRating':MIN_RATING,'maxPlies':MAX_PLIES,'games':games}
from pathlib import Path
root=Path('tmp/public/opening-tree');root.mkdir(parents=True,exist_ok=True)
for old in root.glob('corpus-*.json.gz'):old.unlink()
manifest={k:v for k,v in out.items() if k!='games'}
manifest.update({'count':len(games),'sourceRecords':report['source_records'],'indexedPositions':len(collisions),'excludedNoMoves':report['no_moves'],'excludedWithoutFideIds':report['no_fide_ids'],'requiresFideIds':True,'files':[]})
for start in range(0,len(games),450):
    name=f'corpus-{start//450+1:02d}.json.gz'
    raw=json.dumps(games[start:start+450],ensure_ascii=False,separators=(',',':')).encode()
    payload=gzip.compress(raw,compresslevel=9,mtime=0)
    (root/name).write_bytes(payload)
    manifest['files'].append({'name':name,'sha256':hashlib.sha256(payload).hexdigest(),'count':len(games[start:start+450])})
    print(name,len(payload),flush=True)
(root/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n')
print('report',dict(report),'games',len(games),'positions',len(collisions),flush=True)
