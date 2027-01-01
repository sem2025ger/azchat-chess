"""Generate a bounded, attributed offline broadcast corpus; data CC BY-SA 4.0.
Usage: python tmp/scripts/build-opening-corpus.py source/2026-*.pgn.zst
Place official sha256sums.txt in the source directory. Use chronological, verified 2026 monthly archives.
"""
import sys, io, re, json, gzip, hashlib, collections
from pathlib import Path
import chess, chess.pgn, zstandard
MIN_RATING=2400
MAX_PLIES=40
seen=set(); signatures=set(); collisions=set(); games=[]; report=collections.Counter(); by_month={}; details=[]; source_hashes={}
def month_of(f):
    m=re.fullmatch(r"(?:lichess_db_broadcast_)?(2026-(?:0[1-9]|1[0-2]))\.pgn\.zst",Path(f).name)
    if not m:raise ValueError("expected an official 2026 archive name")
    return m.group(1)
def source_url(f):return "https://database.lichess.org/broadcast/lichess_db_broadcast_"+month_of(f)+".pgn.zst"
def key(fen):
    f=' '.join(fen.split()[:4])
    collisions.add(f)
    return f
def entries(path):
    with open(path,'rb') as raw, zstandard.ZstdDecompressor().stream_reader(raw) as stream, io.TextIOWrapper(stream,encoding='utf-8',errors='strict') as lines:
        cur=[]
        for line in lines:
            if line.startswith('[Event "') and cur:
                yield ''.join(cur);cur=[]
            cur.append(line)
        if cur:yield ''.join(cur)
for file in sorted(sys.argv[1:],key=month_of):
    url=source_url(file)
    checks=dict((line.split()[1].lstrip("*"),line.split()[0]) for line in (Path(file).parent/"sha256sums.txt").read_text().splitlines() if len(line.split())==2)
    checksum=hashlib.sha256(Path(file).read_bytes()).hexdigest()
    if checksum!=checks.get(url.rsplit("/",1)[1]):raise ValueError("source checksum mismatch: "+file)
    if url in source_hashes:raise ValueError("duplicate source month: "+file)
    source_hashes[url]=checksum
    prior=len(games)
    for pgn in entries(file):
        report['source_records']+=1
        h=dict(re.findall(r'^\[(\w+) "([^"\n]*)"\]',pgn,re.M))
        try: wr,br=int(h.get('WhiteElo','0')),int(h.get('BlackElo','0'))
        except ValueError: continue
        if min(wr,br)<MIN_RATING or h.get('Result') not in ('1-0','1/2-1/2','0-1') or h.get('Variant','Standard')!='Standard' or h.get('FEN'):continue
        # Exclude engine tournaments and unknown identities: both players must have a published FIDE ID.
        if not all(re.fullmatch(r'[1-9]\d{3,}',h.get(k,'')) for k in ('WhiteFideId','BlackFideId')):report['no_fide_ids']+=1;continue
        report['eligible']+=1
        if not re.fullmatch(r'2026\.(?:0[1-9]|1[0-2])\.(?:0[1-9]|[12][0-9]|3[01])', h.get('Date','')):
            report['outside_year_or_unknown_date']+=1;continue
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
        if len(san)==1:report['one_ply']+=1;details.append(['one_ply',url,h.get('Event','')]);continue
        sig=(h['WhiteFideId'],h['BlackFideId'],h['Date'],h['Result'],' '.join(san))
        if sig in signatures:report['duplicate_game']+=1;details.append(['duplicate_game',url,h.get('Event','')]);continue
        signatures.add(sig)
        seen.add(url)
        games.append([url,h['White'],h['Black'],wr,br,h.get('Date','????.??.??'),h.get('Event',''),h['Result'],' '.join(san),'|'+'|'.join(pos)+'|',h['WhiteFideId'],h['BlackFideId']])
    by_month[month_of(file)]=len(games)-prior
    print(file,report, 'games',len(games),flush=True)
games.sort(key=lambda g:(g[5],g[0]),reverse=True)
out={'version':1,'sources':list(source_hashes),'license':'https://creativecommons.org/licenses/by-sa/4.0/','minRating':MIN_RATING,'maxPlies':MAX_PLIES,'games':games}
from pathlib import Path
root=Path('tmp/public/opening-tree');root.mkdir(parents=True,exist_ok=True)
for old in root.glob('corpus-*.json.gz'):old.unlink()
manifest={k:v for k,v in out.items() if k!='games'}
manifest.update({'count':len(games),'sourceRecords':report['source_records'],'indexedPositions':len(collisions),'excludedNoMoves':report['no_moves'],'excludedWithoutFideIds':report['no_fide_ids'],'requiresFideIds':True,'files':[],'months':by_month,'excludedOnePly':report['one_ply'],'excludedDuplicateGames':report['duplicate_game'],'excludedOutsideYearOrUnknownDate':report['outside_year_or_unknown_date'],'excludedInvalid':report['invalid']})
for start in range(0,len(games),450):
    name=f'corpus-{start//450+1:02d}.json.gz'
    raw=json.dumps(games[start:start+450],ensure_ascii=False,separators=(',',':')).encode()
    payload=gzip.compress(raw,compresslevel=9,mtime=0)
    (root/name).write_bytes(payload)
    manifest['files'].append({'name':name,'sha256':hashlib.sha256(payload).hexdigest(),'count':len(games[start:start+450])})
    print(name,len(payload),flush=True)
manifest['gamesByDateMonth']=dict(sorted(collections.Counter(g[5][:7].replace('.','-') for g in games).items()))
manifest['sourceSha256']=source_hashes
(root/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n')
print('report',dict(report),'games',len(games),'positions',len(collisions),flush=True)

Path("excluded-review.json").write_text(json.dumps(details,ensure_ascii=False,indent=2))
